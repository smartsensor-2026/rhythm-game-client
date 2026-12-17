import type { CSSProperties, ReactNode } from 'react';
import type { BridgeStatus } from '../hooks/useWebRTCBridge';

interface AppShellProps {
  status: BridgeStatus;
  children: ReactNode;
}

export function AppShell({ status, children }: AppShellProps) {
  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <h1 style={styles.title}>FORTRESS TANK GAME</h1>
        <span style={{ ...styles.badge, backgroundColor: statusColor(status) }}>
          {status.toUpperCase()}
        </span>
      </header>
      {children}
    </div>
  );
}

function statusColor(status: BridgeStatus) {
  switch (status) {
    case 'connected':
      return '#16a34a';
    case 'connecting':
      return '#ca8a04';
    case 'error':
      return '#dc2626';
    default:
      return '#475569';
  }
}

const styles: Record<string, CSSProperties> = {
  container: {
    minHeight: '100dvh',
    backgroundColor: '#0f172a',
    color: '#f8fafc',
    fontFamily: 'system-ui, -apple-system, sans-serif',
    padding: '20px',
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
    maxWidth: '480px',
    margin: '0 auto',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { fontSize: '18px', fontWeight: 700, margin: 0 },
  badge: {
    fontSize: '12px',
    fontWeight: 700,
    padding: '4px 10px',
    borderRadius: '999px',
  },
};
