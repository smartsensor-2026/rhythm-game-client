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
  parseLobbyStateMessage,
  type GameEvent,
  type MatchState,
} from './utils/GameProtocol.ts';
import { AppShell } from './components/AppShell';
import { ConnectionScreen } from './features/connection/ConnectionScreen';
import { LobbyScreen } from './features/connection/LobbyScreen';
import { GameScreen } from './features/game/GameScreen';
import { useBotTurn } from './features/game/bot/useBotTurn';
import type { GameCommand, GameMode, LobbyState } from './features/game/types';
import { MonitoringScreen } from './features/monitoring/MonitoringScreen';
import type { PacketLog } from './features/monitoring/types';

export default function App() {
  const [roomInput, setRoomInput] = useState('');
  const [gameMode, setGameMode] = useState<GameMode>('versus-player');
  const [combo, setCombo] = useState(0);
  const [currentPins, setCurrentPins] = useState<PinStateMap>({});
  const [lobbyState, setLobbyState] = useState<LobbyState | null>(null);
  const [matchState, setMatchState] = useState<MatchState | null>(null);
  const [lastGameEvent, setLastGameEvent] = useState<GameEvent | null>(null);
  const [gameError, setGameError] = useState<string | null>(null);
  const [lastFlash, setLastFlash] = useState<string | null>(null);
  const [logs, setLogs] = useState<PacketLog[]>([]);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const prevPinsRef = useRef<PinStateMap | null>(null);
  const lastTriggerTsRef = useRef<number | null>(null);
  const logIdRef = useRef(0);
  const configuredGameModeRef = useRef<GameMode | null>(null);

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
      const lobbyMessage = parseLobbyStateMessage(data);
      if (lobbyMessage) {
        setLobbyState({
          phase: lobbyMessage.phase,
          game_mode: lobbyMessage.game_mode,
          peers: lobbyMessage.peers,
        });
        setGameMode(lobbyMessage.game_mode);
        return;
      }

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

  useEffect(() => {
    if (status !== 'connected') {
      configuredGameModeRef.current = null;
      return;
    }
    if (!matchState || configuredGameModeRef.current === gameMode) return;

    const sent = send(
      JSON.stringify({ type: 'game_settings', game_mode: gameMode }),
      'reliable'
    );
    if (sent) {
      configuredGameModeRef.current = gameMode;
    } else {
      console.error('[Game] Failed to send game mode settings.');
    }
  }, [gameMode, matchState, send, status]);

  useBotTurn({
    enabled: status === 'connected',
    gameMode,
    matchState,
    sendCommand: sendGameCommand,
  });

  const handleConnect = useCallback((roomCode: string) => {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioContext();
    }
    audioCtxRef.current.resume();
    setLobbyState(null);
    setMatchState(null);
    setLastGameEvent(null);
    setGameError(null);
    connect(roomCode);
  }, [connect]);

  const handleLobbyModeChange = useCallback((nextMode: GameMode) => {
    setGameMode(nextMode);
    send(JSON.stringify({ type: 'lobby_settings', game_mode: nextMode }), 'reliable');
    configuredGameModeRef.current = nextMode;
  }, [send]);

  const handleStartMatch = useCallback(() => {
    send(JSON.stringify({ type: 'lobby_start' }), 'reliable');
  }, [send]);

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
      ) : lobbyState && lobbyState.phase === 'lobby' ? (
        <LobbyScreen
          lobbyState={lobbyState}
          gameMode={gameMode}
          onGameModeChange={handleLobbyModeChange}
          onStartMatch={handleStartMatch}
          onDisconnect={disconnect}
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
