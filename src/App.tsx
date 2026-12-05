import { useCallback, useEffect, useRef, useState } from 'react';
import { useWebRTCBridge } from './hooks/useWebRTCBridge';

interface HitLog {
  id: number;
  boardTs: number;
  intervalMs: number | null;
  judgement: 'PERFECT' | 'GREAT' | 'GOOD';
}

export default function App() {
  const [roomInput, setRoomInput] = useState('');
  const [combo, setCombo] = useState(0);
  const [lastFlash, setLastFlash] = useState<string | null>(null);
  const [logs, setLogs] = useState<HitLog[]>([]);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastBoardTsRef = useRef<number | null>(null);
  const hitIdRef = useRef(0);

  // 모바일 브라우저 오디오 잠금 해제 및 초저지연 신디사이저 타격음
  const playHitSound = useCallback(() => {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioContext();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === 'suspended') {
      ctx.resume();
    }

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.08);

    gain.gain.setValueAtTime(0.7, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.09);
  }, []);

  const handleIncoming = useCallback(
    (data: string, channel: 'fast' | 'reliable') => {
      if (channel === 'fast' && data.startsWith('H:')) {
        playHitSound();

        const boardTs = Number(data.slice(2));
        const prevTs = lastBoardTsRef.current;
        const intervalMs = prevTs !== null ? boardTs - prevTs : null;
        lastBoardTsRef.current = boardTs;

        // 간이 박자 판정 (데모용: 120 BPM = 500ms 기준 오차)
        let judgement: HitLog['judgement'] = 'PERFECT';
        if (intervalMs !== null) {
          const beatDiff = Math.abs((intervalMs % 500) - 250);
          const offBeat = 250 - beatDiff; // 0에 가까울수록 정박
          if (offBeat > 80) judgement = 'GOOD';
          else if (offBeat > 35) judgement = 'GREAT';
        }

        setCombo((c) => c + 1);
        setLastFlash(judgement);
        setLogs((prev) => [
          { id: ++hitIdRef.current, boardTs, intervalMs, judgement },
          ...prev.slice(0, 14),
        ]);
      }
    },
    [playHitSound]
  );

  const { status, error, connect, disconnect, send } = useWebRTCBridge({
    signalingUrl: '/api/signal',
    onMessage: handleIncoming,
  });

  useEffect(() => {
    if (!lastFlash) return;
    const t = setTimeout(() => setLastFlash(null), 150);
    return () => clearTimeout(t);
  }, [lastFlash]);

  const handleConnect = (e: React.FormEvent) => {
    e.preventDefault();
    // 사용자 제스처 시점에 AudioContext 미리 활성화
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioContext();
    }
    audioCtxRef.current.resume();
    connect(roomInput);
  };

  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <h1 style={styles.title}>UNO Q RHYTHM P2P</h1>
        <span style={{ ...styles.badge, backgroundColor: statusColor(status) }}>
          {status.toUpperCase()}
        </span>
      </header>

      {status !== 'connected' ? (
        <form onSubmit={handleConnect} style={styles.card}>
          <label style={styles.label}>LED 매트릭스 2글자 방 코드</label>
          <div style={styles.row}>
            <input
              type="text"
              maxLength={2}
              value={roomInput}
              onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
              placeholder="MJ"
              style={styles.input}
              autoCapitalize="characters"
            />
            <button
              type="submit"
              disabled={roomInput.trim().length !== 2 || status === 'connecting'}
              style={styles.button}
            >
              {status === 'connecting' ? '연결 중...' : 'P2P 연결'}
            </button>
          </div>
          {error && <p style={styles.error}>{error}</p>}
        </form>
      ) : (
        <>
          <div
            style={{
              ...styles.hitZone,
              transform: lastFlash ? 'scale(1.03)' : 'scale(1)',
              borderColor: lastFlash ? '#38bdf8' : '#334155',
            }}
          >
            <div style={styles.comboLabel}>COMBO</div>
            <div style={styles.comboValue}>{combo}</div>
            <div style={styles.judgeText}>{lastFlash ?? 'READY'}</div>
          </div>

          <div style={styles.controls}>
            <button
              onClick={() => {
                setCombo(0);
                setLogs([]);
                lastBoardTsRef.current = null;
              }}
              style={styles.subButton}
            >
              콤보 초기화
            </button>
            <button
              onClick={() => send('PING', 'reliable')}
              style={styles.subButton}
            >
              MCU 명령 테스트
            </button>
            <button onClick={disconnect} style={styles.dangerButton}>
              연결 해제
            </button>
          </div>

          <div style={styles.logBox}>
            <div style={styles.logHeader}>수신 패킷 로그 (UDP Fast Channel)</div>
            {logs.length === 0 ? (
              <div style={styles.emptyLog}>충격 센서를 두드려 보세요...</div>
            ) : (
              logs.map((item) => (
                <div key={item.id} style={styles.logRow}>
                  <span>#{item.id}</span>
                  <span>{item.judgement}</span>
                  <span>
                    {item.intervalMs !== null ? `+${item.intervalMs}ms` : 'FIRST HIT'}
                  </span>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}

function statusColor(status: string) {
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

const styles: Record<string, React.CSSProperties> = {
  container: {
    minHeight: '100dvh',
    backgroundColor: '#0f172a',
    color: '#f8fafc',
    fontFamily: 'system-ui, -apple-system, sans-serif',
    padding: '20px',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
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
  card: {
    backgroundColor: '#1e293b',
    padding: '20px',
    borderRadius: '12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  label: { fontSize: '14px', color: '#94a3b8' },
  row: { display: 'flex', gap: '10px' },
  input: {
    flex: 1,
    fontSize: '28px',
    fontWeight: 800,
    textAlign: 'center',
    letterSpacing: '0.2em',
    padding: '10px',
    borderRadius: '8px',
    border: '1px solid #334155',
    backgroundColor: '#0f172a',
    color: '#fff',
  },
  button: {
    padding: '0 20px',
    fontSize: '16px',
    fontWeight: 700,
    borderRadius: '8px',
    border: 'none',
    backgroundColor: '#38bdf8',
    color: '#0f172a',
    cursor: 'pointer',
  },
  error: { color: '#f87171', fontSize: '13px', margin: 0 },
  hitZone: {
    backgroundColor: '#1e293b',
    border: '2px solid #334155',
    borderRadius: '16px',
    padding: '32px 20px',
    textAlign: 'center',
    transition: 'transform 0.06s ease-out, border-color 0.06s ease-out',
  },
  comboLabel: { fontSize: '12px', color: '#94a3b8', letterSpacing: '0.15em' },
  comboValue: { fontSize: '64px', fontWeight: 900, lineHeight: 1.1 },
  judgeText: {
    marginTop: '8px',
    fontSize: '18px',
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
  logBox: {
    flex: 1,
    backgroundColor: '#1e293b',
    borderRadius: '12px',
    padding: '14px',
    fontSize: '13px',
    fontFamily: 'monospace',
    overflowY: 'auto',
  },
  logHeader: { color: '#94a3b8', marginBottom: '8px', fontWeight: 700 },
  emptyLog: { color: '#64748b', padding: '16px 0', textAlign: 'center' },
  logRow: {
    display: 'flex',
    justifyContent: 'space-between',
    padding: '6px 0',
    borderBottom: '1px solid #0f172a',
  },
};