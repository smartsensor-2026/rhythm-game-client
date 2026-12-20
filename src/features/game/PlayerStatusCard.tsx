import type { CSSProperties } from 'react';
import type { PlayerGameState, PlayerId } from '../../utils/GameProtocol';
import { MAX_ITEMS } from '../../utils/GameProtocol';
import { ITEM_INFO } from './items';

interface PlayerStatusCardProps {
  playerId: PlayerId;
  playerState: PlayerGameState;
  isActive: boolean;
  isBot: boolean;
  botLabel?: string;
}

const MAX_HP = 100;
const MAX_POWER = 100;
const MOVE_BUDGET = 120;

function hpColor(hp: number): string {
  if (hp > 60) return '#22c55e';
  if (hp > 30) return '#eab308';
  return '#ef4444';
}

function Gauge({
  label,
  value,
  max,
  color,
  text,
  testId,
}: {
  label: string;
  value: number;
  max: number;
  color: string;
  text: string;
  testId: string;
}) {
  const percent = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div style={styles.gaugeRow} data-testid={testId}>
      <span style={styles.gaugeLabel}>{label}</span>
      <div
        style={styles.gaugeTrack}
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
      >
        <div
          style={{
            ...styles.gaugeFill,
            width: `${percent}%`,
            backgroundColor: color,
          }}
        />
      </div>
      <span style={styles.gaugeValue}>{text}</span>
    </div>
  );
}

export function PlayerStatusCard({
  playerId,
  playerState,
  isActive,
  isBot,
  botLabel,
}: PlayerStatusCardProps) {
  const items = playerState.items ?? [];
  const boosted = !!playerState.boost;
  return (
    <div
      style={{
        ...styles.card,
        borderColor: isActive ? '#38bdf8' : '#334155',
        boxShadow: isActive ? '0 0 0 3px rgba(56, 189, 248, 0.25)' : 'none',
      }}
      data-testid={`player-${playerId}`}
    >
      <div style={styles.header}>
        <span style={{ ...styles.name, color: playerId === 'P1' ? '#38bdf8' : '#f87171' }}>
          <span>{isBot ? `${playerId} (봇)` : playerId}</span>
          {isBot && botLabel && <span style={styles.botLevel}>{botLabel}</span>}
        </span>
        {isActive && <span style={styles.turnBadge}>현재 턴</span>}
      </div>

      <Gauge
        label="체력"
        value={playerState.hp}
        max={MAX_HP}
        color={hpColor(playerState.hp)}
        text={`${playerState.hp} HP`}
        testId={`hp-gauge-${playerId}`}
      />
      <Gauge
        label="세기"
        value={playerState.power}
        max={MAX_POWER}
        color={boosted ? '#f97316' : '#a78bfa'}
        text={boosted ? `${playerState.power}% ×1.5` : `${playerState.power}%`}
        testId={`power-gauge-${playerId}`}
      />
      <Gauge
        label="이동"
        value={playerState.move_remaining}
        max={MOVE_BUDGET}
        color="#38bdf8"
        text={`${playerState.move_remaining}`}
        testId={`move-gauge-${playerId}`}
      />

      <div style={styles.footer}>
        <span style={styles.detail}>
          각도 {playerState.angle}° · 점프 {playerState.jump_available ? '가능' : '사용'}
        </span>
        <div style={styles.effects}>
          {playerState.shield && <span style={{ ...styles.effect, color: '#38bdf8' }}>🛡️ 방패</span>}
          {boosted && <span style={{ ...styles.effect, color: '#f97316' }}>🚀 증강</span>}
        </div>
      </div>

      <div style={styles.itemRow} data-testid={`items-${playerId}`}>
        {Array.from({ length: MAX_ITEMS }, (_, index) => {
          const item = items[index];
          const info = item ? ITEM_INFO[item] : null;
          return (
            <div
              key={index}
              style={{
                ...styles.itemSlot,
                borderColor: info ? info.color : '#334155',
                opacity: info ? 1 : 0.45,
              }}
              title={info ? info.name : '빈 칸'}
            >
              {info ? (
                <>
                  <span style={styles.itemIcon}>{info.icon}</span>
                  <span style={styles.itemName}>
                    {index === 0 ? '다음: ' : ''}
                    {info.name}
                  </span>
                </>
              ) : (
                <span style={styles.itemName}>빈 칸</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  card: {
    border: '2px solid #334155',
    borderRadius: '12px',
    padding: '12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '7px',
    transition: 'border-color 0.2s, box-shadow 0.2s',
  },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  name: { fontSize: '15px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '6px' },
  botLevel: {
    fontSize: '11px',
    fontWeight: 700,
    color: '#fbbf24',
    border: '1px solid #fbbf24',
    borderRadius: '999px',
    padding: '0 6px',
  },
  turnBadge: {
    fontSize: '11px',
    fontWeight: 800,
    color: '#0f172a',
    backgroundColor: '#38bdf8',
    borderRadius: '999px',
    padding: '2px 8px',
  },
  gaugeRow: { display: 'flex', alignItems: 'center', gap: '8px' },
  gaugeLabel: { width: '30px', flexShrink: 0, fontSize: '12px', color: '#94a3b8', fontWeight: 700 },
  gaugeTrack: {
    flex: 1,
    height: '12px',
    backgroundColor: '#0f172a',
    border: '1px solid #334155',
    borderRadius: '999px',
    overflow: 'hidden',
  },
  gaugeFill: { height: '100%', borderRadius: '999px', transition: 'width 0.25s ease-out' },
  gaugeValue: {
    minWidth: '58px',
    textAlign: 'right',
    fontSize: '12px',
    fontWeight: 800,
    color: '#e2e8f0',
    fontVariantNumeric: 'tabular-nums',
  },
  footer: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' },
  detail: { fontSize: '12px', color: '#94a3b8' },
  effects: { display: 'flex', gap: '6px' },
  effect: { fontSize: '12px', fontWeight: 800 },
  itemRow: { display: 'grid', gridTemplateColumns: `repeat(${MAX_ITEMS}, minmax(0, 1fr))`, gap: '6px' },
  itemSlot: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '4px',
    minHeight: '30px',
    border: '1px dashed #334155',
    borderRadius: '8px',
    backgroundColor: '#0f172a',
  },
  itemIcon: { fontSize: '15px' },
  itemName: { fontSize: '12px', color: '#e2e8f0', fontWeight: 700 },
};
