import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import type { GameEvent, MatchState, PlayerId } from '../../utils/GameProtocol';

interface GameCanvasProps {
  matchState: MatchState;
  lastGameEvent: GameEvent | null;
}

export function GameCanvas({ matchState, lastGameEvent }: GameCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previousMatchStateRef = useRef<MatchState | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    const canvas = canvasRef.current;
    const context = canvas.getContext('2d');
    if (!context) return;

    const previousMatchState = previousMatchStateRef.current;
    previousMatchStateRef.current = matchState;
    const event = lastGameEvent;
    const playerId = matchState.active_player;
    const player = playerId ? matchState.players[playerId] : null;
    if (!player?.airborne || !playerId) {
      drawScene(context, matchState, event);
      return;
    }

    const startedAt = performance.now();
    const previousPlayer = previousMatchState?.players[playerId];
    const startX = previousPlayer?.airborne ? previousPlayer.x : player.x;
    const progressAtUpdate = player.jump_progress;
    const originSurfaceY =
      player.y +
      CANVAS.tankHeight +
      4 *
        CANVAS.jumpHeight *
        progressAtUpdate *
        (1 - progressAtUpdate);
    let frameId = 0;
    const drawJumpFrame = (now: number) => {
      const elapsed = now - startedAt;
      const progress = Math.min(
        progressAtUpdate + elapsed / CANVAS.jumpDurationMs,
        1
      );
      const moveProgress = Math.min(
        elapsed / CANVAS.moveAnimationMs,
        1
      );
      const x = startX + (player.x - startX) * moveProgress;
      const terrainX = Math.max(0, Math.min(
        matchState.terrain.length - 1,
        Math.round(x)
      ));
      const lift = 4 * CANVAS.jumpHeight * progress * (1 - progress);
      const y = progress < 1
        ? originSurfaceY - CANVAS.tankHeight - lift
        : matchState.terrain[terrainX] - CANVAS.tankHeight;
      drawScene(context, matchState, event, {
        playerId,
        x,
        y,
      });
      if (progress < 1 || moveProgress < 1) {
        frameId = requestAnimationFrame(drawJumpFrame);
      }
    };

    frameId = requestAnimationFrame(drawJumpFrame);
    return () => cancelAnimationFrame(frameId);
  }, [lastGameEvent, matchState]);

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

interface AnimatedPlayer {
  playerId: PlayerId;
  x: number;
  y: number;
}

function drawScene(
  context: CanvasRenderingContext2D,
  matchState: MatchState,
  lastGameEvent: GameEvent | null,
  animatedPlayer?: AnimatedPlayer
) {
  context.clearRect(0, 0, CANVAS.width, CANVAS.height);
  context.fillStyle = '#0b1220';
  context.fillRect(0, 0, CANVAS.width, CANVAS.height);

  context.beginPath();
  context.moveTo(0, CANVAS.height);
  for (let x = 0; x < matchState.terrain.length; x++) {
    context.lineTo(x, matchState.terrain[x]);
  }
  context.lineTo(CANVAS.width - 1, CANVAS.height);
  context.closePath();
  context.fillStyle = '#475569';
  context.fill();

  if (lastGameEvent?.type === 'shot_resolved') {
    context.beginPath();
    lastGameEvent.trace.forEach(([x, y], index) => {
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.strokeStyle = '#facc15';
    context.lineWidth = 2;
    context.stroke();

    if (lastGameEvent.impact) {
      context.beginPath();
      context.arc(
        lastGameEvent.impact[0],
        lastGameEvent.impact[1],
        CANVAS.blastRadius,
        0,
        Math.PI * 2
      );
      context.fillStyle = 'rgba(249, 115, 22, 0.22)';
      context.fill();
    }
  }

  (['P1', 'P2'] as const).forEach((playerId) => {
    const player = matchState.players[playerId];
    const position = animatedPlayer?.playerId === playerId
      ? animatedPlayer
      : player;
    const centerY = position.y + CANVAS.tankHeight / 2;
    context.fillStyle = playerId === 'P1' ? '#38bdf8' : '#f87171';
    context.fillRect(
      position.x - CANVAS.tankWidth / 2,
      position.y,
      CANVAS.tankWidth,
      CANVAS.tankHeight
    );
    context.beginPath();
    context.moveTo(position.x, centerY);
    context.lineTo(
      position.x +
        player.facing * Math.cos((player.angle * Math.PI) / 180) * 22,
      centerY - Math.sin((player.angle * Math.PI) / 180) * 22
    );
    context.strokeStyle = '#f8fafc';
    context.lineWidth = 4;
    context.stroke();
  });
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
  jumpHeight: 40,
  jumpDurationMs: 700,
  moveAnimationMs: 100,
} as const;
