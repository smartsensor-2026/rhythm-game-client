import type { GameEvent } from '../../utils/GameProtocol';

export const FRAME_MS = 40; // 궤적 좌표 한 칸을 지나는 시간 (클수록 느리게)
export const EXPLOSION_MS = 450;

// 포탄이 날아가 터질 때까지 걸리는 시간. 발사가 아니면 0
export function shotDurationMs(event: GameEvent | null): number {
  if (event?.type !== 'shot_resolved') return 0;
  return (event.trace.length - 1) * FRAME_MS + EXPLOSION_MS;
}
