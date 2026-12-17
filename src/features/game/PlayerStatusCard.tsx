import type { CSSProperties } from 'react';
import type {
  PlayerGameState,
  PlayerId,
} from '../../utils/GameProtocol';

interface PlayerStatusCardProps {
  playerId: PlayerId;
  playerState: PlayerGameState;
  isActive: boolean;
  isBot: boolean;
}

export function PlayerStatusCard({
  playerId,
  playerState,
  isActive,
  isBot,
}: PlayerStatusCardProps) {
  return (
    <div
      style={{
        ...styles.card,
        borderColor: isActive ? '#38bdf8' : '#334155',
      }}
      data-testid={`player-${playerId}`}
    >
      <div style={styles.name}>{isBot ? `${playerId} (봇)` : playerId}</div>
      <div style={styles.hp}>
        {playerState.hp}
        <span style={styles.hpLabel}> HP</span>
      </div>
      {isActive && (
        <>
          <div style={styles.activeLabel}>
            현재 턴 · 각도 {playerState.angle}도 · 세기 {playerState.power}%
          </div>
          <div style={styles.activeLabel} data-testid="movement-status">
            이동 {playerState.move_remaining}px · 점프{' '}
            {playerState.jump_available ? '가능' : '사용 완료'}
          </div>
        </>
      )}
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  card: {
    minHeight: '112px',
    border: '2px solid #334155',
    borderRadius: '12px',
    padding: '14px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '4px',
  },
  name: { fontSize: '15px', fontWeight: 700, color: '#94a3b8' },
  hp: { fontSize: '36px', fontWeight: 900, lineHeight: 1.1 },
  hpLabel: { fontSize: '14px', color: '#94a3b8' },
  activeLabel: { fontSize: '12px', color: '#38bdf8', fontWeight: 700 },
};
