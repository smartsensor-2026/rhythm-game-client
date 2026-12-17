import type { CSSProperties } from 'react';
import type { PacketLog as PacketLogEntry } from './types';

interface PacketLogProps {
  logs: PacketLogEntry[];
}

export function PacketLog({ logs }: PacketLogProps) {
  return (
    <div style={styles.box}>
      <div style={styles.header}>수신 JSON 로그 (UDP Fast Channel)</div>
      {logs.length === 0 ? (
        <div style={styles.empty}>수신된 JSON 패킷이 없습니다...</div>
      ) : (
        logs.map((item) => (
          <div
            key={item.id}
            style={{
              ...styles.row,
              color: item.triggeredPins.length > 0 ? '#38bdf8' : '#cbd5e1',
            }}
          >
            <span style={styles.id}>#{item.id}</span>
            <span style={styles.json}>{item.rawJson}</span>
            <span style={styles.time}>
              {item.intervalMs !== null ? `+${item.intervalMs}ms` : 'INIT'}
            </span>
          </div>
        ))
      )}
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  box: {
    flex: 1,
    backgroundColor: '#1e293b',
    borderRadius: '12px',
    padding: '14px',
    fontSize: '12px',
    fontFamily: 'monospace',
    overflowY: 'auto',
  },
  header: { color: '#94a3b8', marginBottom: '8px', fontWeight: 700 },
  empty: {
    gridColumn: '1 / -1',
    color: '#64748b',
    padding: '12px 0',
    textAlign: 'center',
  },
  row: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: '8px',
    padding: '6px 0',
    borderBottom: '1px solid #0f172a',
  },
  id: { color: '#64748b', flexShrink: 0 },
  json: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  time: { color: '#64748b', flexShrink: 0 },
};
