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
import { AppShell } from './components/AppShell';
import { ConnectionScreen } from './features/connection/ConnectionScreen';
import { GameScreen } from './features/game/GameScreen';
import { useBotTurn } from './features/game/bot/useBotTurn';
import type { GameCommand, GameMode } from './features/game/types';
import { MonitoringScreen } from './features/monitoring/MonitoringScreen';
import type { PacketLog } from './features/monitoring/types';

export default function App() {
  const [roomInput, setRoomInput] = useState('');
  const [gameMode, setGameMode] = useState<GameMode>('versus-player');
  const [combo, setCombo] = useState(0);
  const [currentPins, setCurrentPins] = useState<PinStateMap>({});
  const [matchState, setMatchState] = useState<MatchState | null>(null);
  const [lastGameEvent, setLastGameEvent] = useState<GameEvent | null>(null);
  const [gameError, setGameError] = useState<string | null>(null);
  const [lastFlash, setLastFlash] = useState<string | null>(null);
  const [logs, setLogs] = useState<PacketLog[]>([]);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const prevPinsRef = useRef<PinStateMap | null>(null);
  const lastTriggerTsRef = useRef<number | null>(null);
  const logIdRef = useRef(0);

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
        return false;
      }
      return true;
    },
    [send]
  );

  useBotTurn({
    enabled: status === 'connected',
    gameMode,
    matchState,
    sendCommand: sendGameCommand,
  });

  useEffect(() => {
    if (status !== 'connected' || matchState?.status !== 'player_turn') return;
    if (gameMode === 'versus-bot' && matchState.active_player === 'P2') return;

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
  }, [gameMode, matchState, sendGameCommand, status]);

  const handleConnect = useCallback((roomCode: string) => {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioContext();
    }
    audioCtxRef.current.resume();
    setMatchState(null);
    setLastGameEvent(null);
    setGameError(null);
    connect(roomCode);
  }, [connect]);

  return (
    <AppShell status={status}>
      {status !== 'connected' ? (
        <ConnectionScreen
          roomInput={roomInput}
          gameMode={gameMode}
          onRoomInputChange={setRoomInput}
          onGameModeChange={setGameMode}
          onConnect={handleConnect}
          isConnecting={status === 'connecting'}
          error={error}
        />
      ) : matchState ? (
        <GameScreen
          gameMode={gameMode}
          matchState={matchState}
          lastGameEvent={lastGameEvent}
          gameError={gameError}
          onDisconnect={disconnect}
        />
      ) : (
        <MonitoringScreen
          combo={combo}
          currentPins={currentPins}
          lastFlash={lastFlash}
          logs={logs}
          onReset={() => {
            setCombo(0);
            setLogs([]);
            lastTriggerTsRef.current = null;
          }}
          onTestCommand={() => send('PING', 'reliable')}
          onDisconnect={disconnect}
        />
      )}
    </AppShell>
  );
}
