import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import type { GameEvent, ItemType, MatchState, PlayerId, SupplyCrate } from '../../utils/GameProtocol';
import { EXPLOSION_MS, FRAME_MS, shotDurationMs } from './timing';

interface GameCanvasProps {
  matchState: MatchState;
  lastGameEvent: GameEvent | null;
}

const JUMP_DURATION_MS = 700;
const SMOOTH_MS = 60;
const WATER_Y = 452;
const JUMP_HEIGHT = 40;

function groundBelow(column: number[], footY: number): number {
  for (let i = 0; i < column.length; i += 2) {
    const top = column[i];
    const bottom = column[i + 1];
    if (bottom > footY) {
      return Math.max(top, footY);
    }
  }
  return CANVAS.height;
}

// ===== 보급 =====
const PLANE_Y = 46;
const PLANE_MS = 1800; // 비행기가 화면을 가로지르는 시간
const PLANE_FROM = -70;
const PLANE_TO = 710;
const FALL_SPEED = 0.16; // 낙하산 상자가 내려오는 속도 (px/ms)
const CRATE_SIZE = 14;
const CRATE_COLORS: Record<ItemType, string> = {
  shield: '#38bdf8',
  heal: '#22c55e',
  boost: '#f97316',
};
const CRATE_LETTERS: Record<ItemType, string> = { shield: 'S', heal: '+', boost: 'B' };

interface SupplyAnimation {
  crate: SupplyCrate;
  start: number;
  releaseAt: number;
  landAt: number;
}

function planeXAt(elapsed: number): number {
  return PLANE_FROM + ((PLANE_TO - PLANE_FROM) * elapsed) / PLANE_MS;
}

function createSupplyAnimation(crate: SupplyCrate, start: number): SupplyAnimation {
  const releaseAt = start + ((crate.x - PLANE_FROM) / (PLANE_TO - PLANE_FROM)) * PLANE_MS;
  const fallDistance = Math.max(0, crate.y - CRATE_SIZE - PLANE_Y);
  return { crate, start, releaseAt, landAt: releaseAt + fallDistance / FALL_SPEED };
}

function drawCrate(context: CanvasRenderingContext2D, crate: SupplyCrate, bottomY: number) {
  const left = crate.x - CRATE_SIZE / 2;
  const top = bottomY - CRATE_SIZE;
  context.fillStyle = '#78350f';
  context.fillRect(left - 1, top - 1, CRATE_SIZE + 2, CRATE_SIZE + 2);
  context.fillStyle = CRATE_COLORS[crate.item];
  context.fillRect(left, top, CRATE_SIZE, CRATE_SIZE);
  context.fillStyle = '#0f172a';
  context.font = 'bold 11px sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(CRATE_LETTERS[crate.item], crate.x, top + CRATE_SIZE / 2 + 1);
}

function drawParachute(context: CanvasRenderingContext2D, x: number, crateTop: number) {
  const canopyY = crateTop - 18;
  context.beginPath();
  context.arc(x, canopyY, 13, Math.PI, 0);
  context.fillStyle = '#f8fafc';
  context.fill();
  context.strokeStyle = '#cbd5e1';
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(x - 13, canopyY);
  context.lineTo(x - CRATE_SIZE / 2, crateTop);
  context.moveTo(x + 13, canopyY);
  context.lineTo(x + CRATE_SIZE / 2, crateTop);
  context.moveTo(x, canopyY);
  context.lineTo(x, crateTop);
  context.stroke();
}

function drawPlane(context: CanvasRenderingContext2D, x: number) {
  const y = PLANE_Y;
  context.fillStyle = '#e2e8f0';
  context.beginPath(); // 몸통
  context.ellipse(x, y, 30, 7, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = '#94a3b8';
  context.beginPath(); // 날개
  context.moveTo(x - 4, y);
  context.lineTo(x - 16, y + 16);
  context.lineTo(x + 6, y + 16);
  context.lineTo(x + 10, y);
  context.fill();
  context.beginPath(); // 꼬리
  context.moveTo(x - 24, y - 2);
  context.lineTo(x - 32, y - 14);
  context.lineTo(x - 22, y - 14);
  context.lineTo(x - 16, y - 2);
  context.fill();
  context.fillStyle = '#38bdf8';
  context.fillRect(x + 14, y - 4, 8, 4); // 조종석 창
}

function drawSupplyAnimation(context: CanvasRenderingContext2D, anim: SupplyAnimation, now: number) {
  const elapsed = now - anim.start;
  if (elapsed < 0) return;
  if (elapsed <= PLANE_MS) drawPlane(context, planeXAt(elapsed));
  if (now >= anim.releaseAt && now < anim.landAt) {
    const bottom = PLANE_Y + CRATE_SIZE + (now - anim.releaseAt) * FALL_SPEED;
    drawParachute(context, anim.crate.x, bottom - CRATE_SIZE);
    drawCrate(context, anim.crate, bottom);
  }
}

function drawScene(
  context: CanvasRenderingContext2D,
  matchState: MatchState,
  hiddenCrateIds: Set<number> = new Set(),
  now = 0
) {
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

  (matchState.crates ?? []).forEach((crate) => {
    if (!hiddenCrateIds.has(crate.id)) drawCrate(context, crate, crate.y);
  });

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
    context.strokeStyle = player.boost ? '#f97316' : '#f8fafc'; // 증강되면 포신이 주황색
    context.lineWidth = player.boost ? 5 : 4;
    context.stroke();

    if (player.shield) {
      const pulse = 0.55 + 0.25 * Math.sin(now / 180);
      context.beginPath();
      context.arc(player.x, centerY, 21, 0, Math.PI * 2);
      context.strokeStyle = `rgba(56, 189, 248, ${pulse})`;
      context.lineWidth = 3;
      context.stroke();
      context.fillStyle = 'rgba(56, 189, 248, 0.12)';
      context.fill();
    }

    // 탱크 위 체력 막대
    const barWidth = 30;
    const barY = player.y - 12;
    context.fillStyle = 'rgba(15, 23, 42, 0.85)';
    context.fillRect(player.x - barWidth / 2 - 1, barY - 1, barWidth + 2, 6);
    context.fillStyle = player.hp > 60 ? '#22c55e' : player.hp > 30 ? '#eab308' : '#ef4444';
    context.fillRect(player.x - barWidth / 2, barY, (barWidth * player.hp) / 100, 4);
  });
}

export function GameCanvas({ matchState, lastGameEvent }: GameCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // 그리기 루프가 읽는 최신 값들
  const latestRef = useRef({ matchState, lastGameEvent });
  const shownRef = useRef(matchState); // 포탄이 날아가는 동안은 발사 전 화면 유지
  const seenShotRef = useRef<GameEvent | null>(null);
  const shotRef = useRef<{ trace: [number, number][]; impact: [number, number] | null; start: number } | null>(null);
  const seenSupplyRef = useRef<GameEvent | null>(null);
  const supplyAnimsRef = useRef<SupplyAnimation[]>([]);
  const jumpTrackRef = useRef<Record<PlayerId, { startedAt: number; progressAtUpdate: number; originSurfaceY: number } | null>>({
    P1: null,
    P2: null,
  });

  useEffect(() => {
    latestRef.current = { matchState, lastGameEvent };
    const now = performance.now();
    (['P1', 'P2'] as const).forEach((id) => {
      const player = matchState.players[id];
      if (player.airborne) {
        const progressAtUpdate = player.jump_progress;
        const originSurfaceY =
          player.y +
          CANVAS.tankHeight +
          4 * JUMP_HEIGHT * progressAtUpdate * (1 - progressAtUpdate);
        jumpTrackRef.current[id] = {
          startedAt: now,
          progressAtUpdate,
          originSurfaceY,
        };
      } else {
        jumpTrackRef.current[id] = null;
      }
    });
    if (lastGameEvent?.type === 'shot_resolved' && seenShotRef.current !== lastGameEvent) {
      seenShotRef.current = lastGameEvent;
      shotRef.current = { trace: lastGameEvent.trace, impact: lastGameEvent.impact, start: now };
    }
    // 보급: 포탄이 터진 뒤 비행기가 지나가며 상자를 떨어뜨린다
    if (
      lastGameEvent?.type === 'shot_resolved' &&
      lastGameEvent.supply_drop &&
      seenSupplyRef.current !== lastGameEvent
    ) {
      seenSupplyRef.current = lastGameEvent;
      supplyAnimsRef.current = [
        ...supplyAnimsRef.current,
        createSupplyAnimation(lastGameEvent.supply_drop, now + shotDurationMs(lastGameEvent)),
      ];
    }
  }, [lastGameEvent, matchState]);

  useEffect(() => {
    const context = canvasRef.current?.getContext('2d');
    if (!context) return;
    let frameId = 0;
    let lastTime = 0;
    const smoothX: Record<PlayerId, number> = { P1: NaN, P2: NaN };
    const smoothY: Record<PlayerId, number> = { P1: NaN, P2: NaN };

    const draw = (now: number) => {
      const shot = shotRef.current;
      const frame = shot ? Math.max(0, (now - shot.start) / FRAME_MS) : 0;
      const flying = !!shot && frame < shot.trace.length - 1;
      if (!flying) shownRef.current = latestRef.current.matchState;
      const blend = 1 - Math.exp(-(now - lastTime) / SMOOTH_MS);
      lastTime = now;
      let scene = shownRef.current;
      (['P1', 'P2'] as const).forEach((id) => {
        const tank = scene.players[id];
        const previous = smoothX[id];
        smoothX[id] = Number.isNaN(previous) || Math.abs(tank.x - previous) > 40
          ? tank.x
          : previous + (tank.x - previous) * blend;
        const jumpTrack = jumpTrackRef.current[id];
        let targetY = tank.y;
        if (tank.airborne && jumpTrack) {
          const progress = Math.min(
            jumpTrack.progressAtUpdate + (now - jumpTrack.startedAt) / JUMP_DURATION_MS,
            1
          );
          const lift = 4 * JUMP_HEIGHT * progress * (1 - progress);
          const terrainX = Math.max(0, Math.min(scene.terrain.length - 1, Math.round(smoothX[id])));
          const footY = jumpTrack.originSurfaceY - lift;
          const surfaceY = groundBelow(scene.terrain[terrainX], Math.max(0, Math.round(footY)));
          targetY = progress < 1 ? Math.min(footY, surfaceY) - CANVAS.tankHeight : surfaceY - CANVAS.tankHeight;
        }
        const previousY = smoothY[id];
        smoothY[id] = tank.airborne || Number.isNaN(previousY) || Math.abs(tank.x - previous) > 40
          ? targetY
          : previousY + (targetY - previousY) * blend;
        scene = {
          ...scene,
          players: {
            ...scene.players,
            [id]: { ...tank, x: smoothX[id], y: smoothY[id] },
          },
        };
      });
      supplyAnimsRef.current = supplyAnimsRef.current.filter(
        (anim) => now < anim.landAt || now - anim.start < PLANE_MS
      );
      const hidden = new Set(
        supplyAnimsRef.current.filter((anim) => now < anim.landAt).map((anim) => anim.crate.id)
      );
      drawScene(context, scene, hidden, now);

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
      supplyAnimsRef.current.forEach((anim) => drawSupplyAnimation(context, anim, now));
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
