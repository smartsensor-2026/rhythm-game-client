import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import type { GameEvent, MatchState } from '../../utils/GameProtocol';

interface GameCanvasProps {
  matchState: MatchState;
  lastGameEvent: GameEvent | null;
}

const FRAME_MS = 40; // 궤적 좌표 한 칸을 지나는 시간 (클수록 느리게)
const EXPLOSION_MS = 450;
const JUMP_MS = 500;
const SMOOTH_MS = 60;
const WATER_Y = 452;
const JUMP_HEIGHT = 40;

function drawScene(context: CanvasRenderingContext2D, matchState: MatchState) {
  context.clearRect(0, 0, CANVAS.width, CANVAS.height);
  context.fillStyle = '#0b1220';
  context.fillRect(0, 0, CANVAS.width, CANVAS.height);

  matchState.terrain.forEach((column, x) => {
    for (let i = 0; i < column.length; i += 2) {
      context.fillStyle = '#8b5a2b';
      context.fillRect(x, column[i], 1, column[i + 1] - column[i]);
      context.fillStyle = '#4ade80'; // 윗면 잔디
      context.fillRect(x, column[i], 1, Math.min(4, column[i + 1] - column[i]));
    }
  });
  context.fillStyle = 'rgba(37, 99, 235, 0.75)';
  context.fillRect(0, WATER_Y, CANVAS.width, CANVAS.height - WATER_Y);

  (['P1', 'P2'] as const).forEach((playerId) => {
    const player = matchState.players[playerId];
    const centerY = player.y + CANVAS.tankHeight / 2;
    context.fillStyle = playerId === 'P1' ? '#38bdf8' : '#f87171';
    context.fillRect(
      player.x - CANVAS.tankWidth / 2,
      player.y,
      CANVAS.tankWidth,
      CANVAS.tankHeight
    );
    context.beginPath();
    context.moveTo(player.x, centerY);
    context.lineTo(
      player.x +
        player.facing * Math.cos((player.angle * Math.PI) / 180) * 22,
      centerY - Math.sin((player.angle * Math.PI) / 180) * 22
    );
    context.strokeStyle = '#f8fafc';
    context.lineWidth = 4;
    context.stroke();
  });
}

export function GameCanvas({ matchState, lastGameEvent }: GameCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // 그리기 루프가 읽는 최신 값들
  const latestRef = useRef({ matchState, lastGameEvent });
  const shownRef = useRef(matchState); // 포탄이 날아가는 동안은 발사 전 화면 유지
  const seenShotRef = useRef<GameEvent | null>(null);
  const shotRef = useRef<{ trace: [number, number][]; impact: [number, number] | null; start: number } | null>(null);

  const jumpRef = useRef<{ actor: 'P1' | 'P2'; fromX: number; fromY: number; start: number } | null>(null);
  const seenJumpRef = useRef<GameEvent | null>(null);

  useEffect(() => {
    if (lastGameEvent?.type === 'jumped' && seenJumpRef.current !== lastGameEvent) {
      seenJumpRef.current = lastGameEvent;
      const before = latestRef.current.matchState.players[lastGameEvent.actor];
      jumpRef.current = { actor: lastGameEvent.actor, fromX: before.x, fromY: before.y, start: performance.now() };
    }
    latestRef.current = { matchState, lastGameEvent };
    if (lastGameEvent?.type === 'shot_resolved' && seenShotRef.current !== lastGameEvent) {
      seenShotRef.current = lastGameEvent;
      shotRef.current = { trace: lastGameEvent.trace, impact: lastGameEvent.impact, start: performance.now() };
    }
  }, [lastGameEvent, matchState]);

  useEffect(() => {
    const context = canvasRef.current?.getContext('2d');
    if (!context) return;
    let frameId = 0;
    let lastTime = 0;
    const smoothX = { ...{ P1: NaN, P2: NaN } }; // 화면에 그리는 탱크 위치
    const smoothY = { ...{ P1: NaN, P2: NaN } };

    const draw = (now: number) => {
      const shot = shotRef.current;
      const frame = shot ? Math.max(0, (now - shot.start) / FRAME_MS) : 0;
      const flying = !!shot && frame < shot.trace.length - 1;
      if (!flying) shownRef.current = latestRef.current.matchState;
      // 목표 위치를 부드럽게 따라가기
      const blend = 1 - Math.exp(-(now - lastTime) / SMOOTH_MS);
      lastTime = now;
      let scene = shownRef.current;
      (['P1', 'P2'] as const).forEach((id) => {
        const tank = scene.players[id];
        const previous = smoothX[id];
        // 처음이거나 새 게임처럼 크게 바뀌면 바로 이동
        smoothX[id] = Number.isNaN(previous) || Math.abs(tank.x - previous) > 40
          ? tank.x
          : previous + (tank.x - previous) * blend;
        const previousY = smoothY[id];
        smoothY[id] = Number.isNaN(previousY) || Math.abs(tank.x - previous) > 40
          ? tank.y
          : previousY + (tank.y - previousY) * blend;
        scene = {
          ...scene,
          players: {
            ...scene.players,
            [id]: { ...tank, x: smoothX[id], y: smoothY[id] },
          },
        };
      });
      const jump = jumpRef.current;
      const progress = jump ? (now - jump.start) / JUMP_MS : 1;
      if (jump && progress >= 0 && progress < 1) {
        const tank = scene.players[jump.actor];
        const lift = 4 * JUMP_HEIGHT * progress * (1 - progress);
        scene = {
          ...scene,
          players: {
            ...scene.players,
            [jump.actor]: {
              ...tank,
              x: jump.fromX + (tank.x - jump.fromX) * progress,
              y: jump.fromY + (tank.y - jump.fromY) * progress - lift,
            },
          },
        };
      }
      drawScene(context, scene);

      if (shot && flying) {
        const index = Math.floor(frame);
        const [x0, y0] = shot.trace[index];
        const [x1, y1] = shot.trace[index + 1];
        const t = frame - index;
        context.beginPath();
        shot.trace.slice(Math.max(0, index - 8), index + 1).forEach(([x, y], i) => {
          if (i === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        });
        context.strokeStyle = 'rgba(250, 204, 21, 0.5)';
        context.lineWidth = 3;
        context.stroke();
        context.beginPath();
        context.arc(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 5, 0, Math.PI * 2);
        context.fillStyle = '#fde047';
        context.fill();
      } else if (shot?.impact) {
        const age = (frame - (shot.trace.length - 1)) * FRAME_MS / EXPLOSION_MS;
        if (age < 1) {
          context.beginPath();
          context.arc(shot.impact[0], shot.impact[1], CANVAS.blastRadius * (0.3 + 0.7 * age), 0, Math.PI * 2);
          context.fillStyle = `rgba(249, 115, 22, ${0.8 * (1 - age)})`;
          context.fill();
        }
      }
      frameId = requestAnimationFrame(draw);
    };

    frameId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frameId);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={CANVAS.width}
      height={CANVAS.height}
      aria-label="파괴 가능한 지형의 탱크 전장"
      data-testid="game-canvas"
      style={styles.canvas}
    />
  );
}

const styles: Record<string, CSSProperties> = {
  canvas: {
    display: 'block',
    width: '100%',
    height: 'auto',
    borderRadius: '8px',
    border: '1px solid #475569',
    imageRendering: 'pixelated',
  },
};

const CANVAS = {
  width: 640,
  height: 480,
  tankWidth: 24,
  tankHeight: 16,
  blastRadius: 48,
} as const;
