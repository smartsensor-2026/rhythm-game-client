import type { CSSProperties } from 'react';
import type { PinStateMap } from '../../utils/PinParser';
import type { PacketLog } from './types';
import { PacketLog as PacketLogView } from './PacketLog';
import { PinGrid } from './PinGrid';

interface MonitoringScreenProps {
  combo: number;
  currentPins: PinStateMap;
  lastFlash: string | null;
  logs: PacketLog[];
  onReset: () => void;
  onTestCommand: () => void;
  onDisconnect: () => void;
}

export function MonitoringScreen({
  combo,
  currentPins,
  lastFlash,
  logs,
  onReset,
  onTestCommand,
  onDisconnect,
}: MonitoringScreenProps) {
  return (
    <>
      <div
        style={{
          ...styles.hitZone,
          transform: lastFlash ? 'scale(1.02)' : 'scale(1)',
          borderColor: lastFlash ? '#38bdf8' : '#334155',
        }}
      >
        <div style={styles.comboLabel}>TRIGGER COUNT</div>
        <div style={styles.comboValue}>{combo}</div>
        <div style={styles.judgeText}>{lastFlash ?? 'MONITORING'}</div>
      </div>

      <PinGrid currentPins={currentPins} />

      <div style={styles.controls}>
        <button onClick={onReset} style={styles.subButton}>
          초기화
        </button>
        <button onClick={onTestCommand} style={styles.subButton}>
          MCU 명령 테스트
        </button>
        <button onClick={onDisconnect} style={styles.dangerButton}>
          연결 해제
        </button>
      </div>

      <PacketLogView logs={logs} />
    </>
  );
}

const styles: Record<string, CSSProperties> = {
  hitZone: {
    backgroundColor: '#1e293b',
    border: '2px solid #334155',
    borderRadius: '16px',
    padding: '20px',
    textAlign: 'center',
    transition: 'transform 0.06s ease-out, border-color 0.06s ease-out',
  },
  comboLabel: { fontSize: '12px', color: '#94a3b8', letterSpacing: '0.15em' },
  comboValue: { fontSize: '48px', fontWeight: 900, lineHeight: 1.1 },
  judgeText: {
    marginTop: '6px',
    fontSize: '15px',
    fontWeight: 700,
    color: '#38bdf8',
  },
  controls: { display: 'flex', gap: '8px' },
  subButton: {
    flex: 1,
    padding: '10px',
    fontSize: '13px',
    fontWeight: 600,
    borderRadius: '8px',
    border: '1px solid #334155',
    backgroundColor: '#1e293b',
    color: '#e2e8f0',
  },
  dangerButton: {
    padding: '10px 14px',
    fontSize: '13px',
    fontWeight: 600,
    borderRadius: '8px',
    border: 'none',
    backgroundColor: '#7f1d1d',
    color: '#fecaca',
  },
};
