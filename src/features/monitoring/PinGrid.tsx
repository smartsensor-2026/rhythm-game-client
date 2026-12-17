import type { CSSProperties } from 'react';
import type { PinStateMap } from '../../utils/PinParser';

interface PinGridProps {
  currentPins: PinStateMap;
}

export function PinGrid({ currentPins }: PinGridProps) {
  if (Object.entries(currentPins).length === 0) {
    return <div style={styles.empty}>핀 데이터 대기 중...</div>;
  }

  return (
    <div style={styles.grid}>
      {Object.entries(currentPins).map(([pin, value]) => {
        const isLow = pin.startsWith('D') && value === 0;
        return (
          <div
            key={pin}
            style={{
              ...styles.card,
              borderColor: isLow ? '#38bdf8' : '#334155',
              backgroundColor: isLow ? '#0c4a6e' : '#1e293b',
            }}
          >
            <div style={styles.name}>{pin}</div>
            <div style={styles.value}>{value}</div>
          </div>
        );
      })}
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    gap: '8px',
  },
  empty: {
    gridColumn: '1 / -1',
    color: '#64748b',
    padding: '12px 0',
    textAlign: 'center',
  },
  card: {
    border: '1px solid #334155',
    borderRadius: '10px',
    padding: '10px',
    textAlign: 'center',
    transition: 'background-color 0.1s ease, border-color 0.1s ease',
  },
  name: { fontSize: '12px', fontWeight: 700, color: '#94a3b8' },
  value: {
    fontSize: '20px',
    fontWeight: 800,
    fontFamily: 'monospace',
    marginTop: '2px',
  },
};
