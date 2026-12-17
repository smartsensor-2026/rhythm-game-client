import { useCallback, useEffect, useRef, useState } from 'react';
import { useWebRTCBridge } from './hooks/useWebRTCBridge';
import {
  detectTriggeredPins,
  parsePinJson,
  type PinStateMap,
} from './utils/PinParser.ts';
import {
  parseGameErrorMessage,
  parseGameStateMessage,
  type GameEvent,
  type MatchState,
} from './utils/GameProtocol.ts';

type GameCommand =
  | { action: 'move' | 'jump'; direction: -1 | 1 }
  | { action: 'aim' | 'power'; delta: number }
  | { action: 'fire' };

interface PacketLog {
  id: number;
  receivedAt: number;
  intervalMs: number | null;
  rawJson: string;
  triggeredPins: string[];
}

export default function App() {
  const [roomInput, setRoomInput] = useState('');
  const [combo, setCombo] = useState(0);
  const [currentPins, setCurrentPins] = useState<PinStateMap>({});
  const [matchState, setMatchState] = useState<MatchState | null>(null);
  const [lastGameEvent, setLastGameEvent] = useState<GameEvent | null>(null);
  const [gameError, setGameError] = useState<string | null>(null);
  const [lastFlash, setLastFlash] = useState<string | null>(null);
  const [logs, setLogs] = useState<PacketLog[]>([]);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevPinsRef = useRef<PinStateMap | null>(null);
  const lastTriggerTsRef = useRef<number | null>(null);
  const logIdRef = useRef(0);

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
      const gameMessage = parseGameStateMessage(data);
      if (gameMessage) {
        setMatchState(gameMessage.state);
        setLastGameEvent(gameMessage.event);
        setGameError(null);
        return;
      }

      const errorMessage = parseGameErrorMessage(data);
      if (errorMessage) {
        setGameError(errorMessage.error);
        return;
      }

      if (channel !== 'fast') return;

      const parsed = parsePinJson(data);
      if (!parsed) return;

      const now = Date.now();
      const triggeredPins = detectTriggeredPins(prevPinsRef.current, parsed);

      prevPinsRef.current = parsed;
      setCurrentPins(parsed);

      // 디지털 핀이 1 -> 0으로 떨어진 순간 타격 처리
      if (triggeredPins.length > 0) {
        playHitSound();
        setCombo((c) => c + 1);
        setLastFlash(`HIT (${triggeredPins.join(', ')})`);
      }

      const prevTs = lastTriggerTsRef.current;
      const intervalMs = prevTs !== null ? now - prevTs : null;
      lastTriggerTsRef.current = now;

      setLogs((prev) => [
        {
          id: ++logIdRef.current,
          receivedAt: now,
          intervalMs,
          rawJson: data,
          triggeredPins,
        },
        ...prev.slice(0, 19),
      ]);
    },
    [playHitSound]
  );

  const { status, error, connect, disconnect, send } = useWebRTCBridge({
    signalingUrl: import.meta.env.VITE_SIGNALING_URL || '/api/signal',
    onMessage: handleIncoming,
  });

  const sendGameCommand = useCallback(
    (command: GameCommand) => {
      if (!send(JSON.stringify({ type: 'game_command', ...command }), 'reliable')) {
        setGameError('게임 명령을 장치에 전송하지 못했습니다.');
      }
    },
    [send]
  );

  useEffect(() => {
    if (status !== 'connected' || matchState?.status !== 'player_turn') return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable ||
          ['INPUT', 'TEXTAREA', 'BUTTON'].includes(event.target.tagName))
      ) {
        return;
      }

      let command: GameCommand | null = null;
      switch (event.key.toLowerCase()) {
        case 'arrowleft':
          command = { action: 'move', direction: -1 };
          break;
        case 'arrowright':
          command = { action: 'move', direction: 1 };
          break;
        case ' ':
          if (matchState.active_player) {
            command = {
              action: 'jump',
              direction: matchState.players[matchState.active_player].facing,
            };
          }
          break;
        case 'a':
          command = { action: 'aim', delta: -1 };
          break;
        case 'd':
          command = { action: 'aim', delta: 1 };
          break;
        case 'w':
          command = { action: 'power', delta: 5 };
          break;
        case 's':
          command = { action: 'power', delta: -5 };
          break;
        case 'enter':
          command = { action: 'fire' };
          break;
      }

      if (command) {
        event.preventDefault();
        sendGameCommand(command);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [matchState, sendGameCommand, status]);

  useEffect(() => {
    if (!matchState || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const context = canvas.getContext('2d');
    if (!context) return;

    context.clearRect(0, 0, GameCanvas.width, GameCanvas.height);
    context.fillStyle = '#0b1220';
    context.fillRect(0, 0, GameCanvas.width, GameCanvas.height);

    context.beginPath();
    context.moveTo(0, GameCanvas.height);
    for (let x = 0; x < matchState.terrain.length; x++) {
      context.lineTo(x, matchState.terrain[x]);
    }
    context.lineTo(GameCanvas.width - 1, GameCanvas.height);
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
          GameCanvas.blastRadius,
          0,
          Math.PI * 2
        );
        context.fillStyle = 'rgba(249, 115, 22, 0.22)';
        context.fill();
      }
    }

    (['P1', 'P2'] as const).forEach((playerId) => {
      const player = matchState.players[playerId];
      const centerY = player.y + GameCanvas.tankHeight / 2;
      context.fillStyle = playerId === 'P1' ? '#38bdf8' : '#f87171';
      context.fillRect(
        player.x - GameCanvas.tankWidth / 2,
        player.y,
        GameCanvas.tankWidth,
        GameCanvas.tankHeight
      );
      context.beginPath();
      context.moveTo(player.x, centerY);
      context.lineTo(
        player.x +
          player.facing * Math.cos((player.angle * Math.PI) / 180) * 22,
        centerY - Math.sin((player.angle * Math.PI) / 180) * 22
      );
      context.strokeStyle = '#f8fafc';
      context.lineWidth = 4;
      context.stroke();
    });
  }, [lastGameEvent, matchState]);

  useEffect(() => {
    if (!lastFlash) return;
    const t = setTimeout(() => setLastFlash(null), 150);
    return () => clearTimeout(t);
  }, [lastFlash]);

  const handleConnect = (e: React.FormEvent) => {
    e.preventDefault();
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioContext();
    }
    audioCtxRef.current.resume();
    setMatchState(null);
    setLastGameEvent(null);
    setGameError(null);
    connect(roomInput);
  };

  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <h1 style={styles.title}>FORTRESS TANK GAME</h1>
        <span style={{ ...styles.badge, backgroundColor: statusColor(status) }}>
          {status.toUpperCase()}
        </span>
      </header>

      {status !== 'connected' ? (
        <form onSubmit={handleConnect} style={styles.card}>
          <label htmlFor="room-code" style={styles.label}>
            LED 매트릭스 2글자 방 코드
          </label>
          <div style={styles.row}>
            <input
              id="room-code"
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
          {error && <><p style={styles.error}>{error.message}</p><p>{error.detail}</p></>}
        </form>
      ) : matchState ? (
        <>
          <section style={styles.gameCard} data-testid="game-board">
            <h2 style={styles.gameTitle}>탱크 대전</h2>
            <p
              style={{
                ...styles.matchStatus,
                color: matchState.status === 'game_over' ? '#86efac' : '#f8fafc',
              }}
              data-testid="match-status"
              aria-live="polite"
            >
              {matchState.status === 'game_over'
                ? matchState.draw
                  ? '무승부'
                  : `${matchState.winner} 승리`
                : `턴 ${matchState.turn} · ${matchState.active_player} 차례`}
            </p>
            <canvas
              ref={canvasRef}
              width={GameCanvas.width}
              height={GameCanvas.height}
              aria-label="파괴 가능한 지형의 탱크 전장"
              data-testid="game-canvas"
              style={styles.gameCanvas}
            />
            <div style={styles.playersGrid}>
              {(['P1', 'P2'] as const).map((player) => {
                const playerState = matchState.players[player];
                const isActive =
                  matchState.status === 'player_turn' &&
                  matchState.active_player === player;
                return (
                  <div
                    key={player}
                    style={{
                      ...styles.playerCard,
                      borderColor: isActive ? '#38bdf8' : '#334155',
                    }}
                    data-testid={`player-${player}`}
                  >
                    <div style={styles.playerName}>{player}</div>
                    <div style={styles.hpValue}>
                      {playerState.hp}
                      <span style={styles.hpLabel}> HP</span>
                    </div>
                    {isActive && (
                      <div style={styles.activeLabel}>
                        현재 턴 · 각도 {playerState.angle}도 · 세기 {playerState.power}%
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {lastGameEvent && (
              <p data-testid="last-shot" style={styles.lastShot}>
                {lastGameEvent.type === 'shot_resolved'
                  ? `${lastGameEvent.actor} 발사 · ${lastGameEvent.impact_type === 'out_of_bounds' ? '빗나감' : '충돌'}`
                  : `${lastGameEvent.actor} 행동: ${lastGameEvent.type}`}
              </p>
            )}
            {gameError && <p role="alert" style={styles.error}>{gameError}</p>}
            <p style={styles.controlHint}>
              ←/→ 이동 · Space 점프 · A/D 각도 · W/S 세기 · Enter 발사
            </p>
          </section>
          <div style={styles.controls}>
            <button onClick={disconnect} style={styles.dangerButton}>
              연결 해제
            </button>
          </div>
        </>
      ) : (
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

          {/* 실시간 핀별 상태 그리드 */}
          <div style={styles.pinGrid}>
            {Object.entries(currentPins).length === 0 ? (
              <div style={styles.emptyLog}>핀 데이터 대기 중...</div>
            ) : (
              Object.entries(currentPins).map(([pin, value]) => {
                const isLow = pin.startsWith('D') && value === 0;
                return (
                  <div
                    key={pin}
                    style={{
                      ...styles.pinCard,
                      borderColor: isLow ? '#38bdf8' : '#334155',
                      backgroundColor: isLow ? '#0c4a6e' : '#1e293b',
                    }}
                  >
                    <div style={styles.pinName}>{pin}</div>
                    <div style={styles.pinVal}>{value}</div>
                  </div>
                );
              })
            )}
          </div>

          <div style={styles.controls}>
            <button
              onClick={() => {
                setCombo(0);
                setLogs([]);
                lastTriggerTsRef.current = null;
              }}
              style={styles.subButton}
            >
              초기화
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

          {/* 원시 JSON 스트림 로그 */}
          <div style={styles.logBox}>
            <div style={styles.logHeader}>수신 JSON 로그 (UDP Fast Channel)</div>
            {logs.length === 0 ? (
              <div style={styles.emptyLog}>수신된 JSON 패킷이 없습니다...</div>
            ) : (
              logs.map((item) => (
                <div
                  key={item.id}
                  style={{
                    ...styles.logRow,
                    color: item.triggeredPins.length > 0 ? '#38bdf8' : '#cbd5e1',
                  }}
                >
                  <span style={styles.logId}>#{item.id}</span>
                  <span style={styles.logJson}>{item.rawJson}</span>
                  <span style={styles.logTime}>
                    {item.intervalMs !== null ? `+${item.intervalMs}ms` : 'INIT'}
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
  gameCard: {
    backgroundColor: '#1e293b',
    border: '1px solid #334155',
    borderRadius: '16px',
    padding: '22px',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  },
  gameTitle: { margin: 0, color: '#94a3b8', fontSize: '16px' },
  matchStatus: { fontSize: '24px', fontWeight: 800 },
  gameCanvas: {
    display: 'block',
    width: '100%',
    height: 'auto',
    borderRadius: '8px',
    border: '1px solid #475569',
    imageRendering: 'pixelated',
  },
  playersGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: '12px',
  },
  playerCard: {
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
  playerName: { fontSize: '15px', fontWeight: 700, color: '#94a3b8' },
  hpValue: { fontSize: '36px', fontWeight: 900, lineHeight: 1.1 },
  hpLabel: { fontSize: '14px', color: '#94a3b8' },
  activeLabel: { fontSize: '12px', color: '#38bdf8', fontWeight: 700 },
  lastShot: { color: '#cbd5e1', fontSize: '14px' },
  controlHint: { color: '#94a3b8', fontSize: '12px' },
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
  pinGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    gap: '8px',
  },
  pinCard: {
    border: '1px solid #334155',
    borderRadius: '10px',
    padding: '10px',
    textAlign: 'center',
    transition: 'background-color 0.1s ease, border-color 0.1s ease',
  },
  pinName: {
    fontSize: '12px',
    fontWeight: 700,
    color: '#94a3b8',
  },
  pinVal: {
    fontSize: '20px',
    fontWeight: 800,
    fontFamily: 'monospace',
    marginTop: '2px',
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
    fontSize: '12px',
    fontFamily: 'monospace',
    overflowY: 'auto',
  },
  logHeader: { color: '#94a3b8', marginBottom: '8px', fontWeight: 700 },
  emptyLog: {
    gridColumn: '1 / -1',
    color: '#64748b',
    padding: '12px 0',
    textAlign: 'center',
  },
  logRow: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: '8px',
    padding: '6px 0',
    borderBottom: '1px solid #0f172a',
  },
  logId: { color: '#64748b', flexShrink: 0 },
  logJson: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  logTime: { color: '#64748b', flexShrink: 0 },
};

const GameCanvas = {
  width: 640,
  height: 480,
  tankWidth: 24,
  tankHeight: 16,
  blastRadius: 48,
} as const;