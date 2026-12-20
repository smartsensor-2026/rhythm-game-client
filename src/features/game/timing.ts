import type { GameEvent } from '../../utils/GameProtocol';

export const FRAME_MS = 40; // 궤적 좌표 한 칸을 지나는 시간 (클수록 느리게)
export const EXPLOSION_MS = 450;

// 포탄이 날아가 터질 때까지 걸리는 시간. 발사가 아니면 0
export function shotDurationMs(event: GameEvent | null): number {
  if (event?.type !== 'shot_resolved') return 0;
  return (event.trace.length - 1) * FRAME_MS + EXPLOSION_MS;
}

// 포탄이 날아가 땅이나 탱크에 닿는 순간까지의 시간 (이때 결과를 보여 준다)
export function impactDelayMs(event: GameEvent | null): number {
  if (event?.type !== 'shot_resolved') return 0;
  return Math.max(0, event.trace.length - 1) * FRAME_MS;
}
