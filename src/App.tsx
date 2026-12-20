import { useCallback, useEffect, useRef, useState } from 'react';
import { useWebRTCBridge } from './hooks/useWebRTCBridge';
import {
  detectTriggeredPins,
  parsePinJson,
  type PinStateMap,
} from './utils/PinParser.ts';
import {
  parseGameErrorMessage,
  parseGameRoomStatusMessage,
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
import type { BotDifficulty, GameCommand, GameMode, LobbyState } from './features/game/types';
import { MonitoringScreen } from './features/monitoring/MonitoringScreen';
import type { PacketLog } from './features/monitoring/types';

const LOBBY_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const GAME_MODES = ['versus-player', 'versus-bot', 'versus-arduino'] as const;
const SIGNALING_API_ORIGIN = new URL(
  import.meta.env.VITE_SIGNALING_URL || '/api/signal',
  window.location.origin
).origin;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isGameMode(value: unknown): value is GameMode {
  return GAME_MODES.some((mode) => mode === value);
}

function randomLobbyCode() {
  const values = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(values, (value) => LOBBY_CODE_ALPHABET[value % LOBBY_CODE_ALPHABET.length]).join('');
}

const BOT_DIFFICULTY_KEY = 'tank.botDifficulty';

function loadBotDifficulty(): BotDifficulty {
  try {
    const saved = window.localStorage.getItem(BOT_DIFFICULTY_KEY);
    if (saved === 'easy' || saved === 'normal' || saved === 'hard') return saved;
  } catch {
    // 저장소를 못 쓰는 환경이면 기본값
  }
  return 'normal';
}

function getApiError(payload: Record<string, unknown>, fallback: string) {
  return typeof payload.error === 'string' ? payload.error : fallback;
}

export default function App() {
  const [roomInput, setRoomInput] = useState('');
  const [deviceRoomCode, setDeviceRoomCode] = useState<string | null>(null);
  const [gameMode, setGameMode] = useState<GameMode>('versus-player');
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>(loadBotDifficulty);
  const [gameRoomCode, setGameRoomCode] = useState<string | null>(null);
  const [gameRoomConnectionStatus, setGameRoomConnectionStatus] = useState<
    'connecting' | 'connected' | 'error' | null
  >(null);
  const [isRoomHost, setIsRoomHost] = useState(false);
  const [roomActionBusy, setRoomActionBusy] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);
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
  const latestStateSequenceRef = useRef(-1);
  const logIdRef = useRef(0);
  const configuredGameModeRef = useRef<GameMode | null>(null);
  const lobbyJoinSentRef = useRef(false);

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
      const gameRoomStatus = parseGameRoomStatusMessage(data);
      if (gameRoomStatus) {
        setGameRoomConnectionStatus(gameRoomStatus.status);
        setRoomError(gameRoomStatus.error ?? null);
        return;
      }

      const lobbyMessage = parseLobbyStateMessage(data);
      if (lobbyMessage) {
        if (lobbyMessage.sequence !== undefined) {
          if (lobbyMessage.sequence <= latestStateSequenceRef.current) return;
          latestStateSequenceRef.current = lobbyMessage.sequence;
        }
        console.info(
          `[WebRTC] Received lobby_state phase=${lobbyMessage.phase} sequence=${lobbyMessage.sequence ?? 'unknown'}`
        );
        setLobbyState({
          phase: lobbyMessage.phase,
          game_mode: lobbyMessage.game_mode,
          peers: lobbyMessage.peers,
        });
        setGameMode(lobbyMessage.game_mode);
        return;
      }
      if (data.includes('"type":"lobby_state"')) {
        console.error(`[WebRTC] Rejected lobby_state payload: ${data}`);
      }

      const gameMessage = parseGameStateMessage(data);
      if (gameMessage) {
        if (gameMessage.sequence !== undefined) {
          if (gameMessage.sequence <= latestStateSequenceRef.current) return;
          latestStateSequenceRef.current = gameMessage.sequence;
        }
        if (gameMessage.phase === 'playing') {
          setLobbyState((current) => ({
            phase: 'playing',
            game_mode: current?.game_mode ?? gameMode,
            peers: current?.peers ?? [],
          }));
        }
        if (gameMessage.event === null) {
          console.info(
            `[WebRTC] Received game_state phase=${gameMessage.phase ?? 'unknown'} sequence=${gameMessage.sequence ?? 'unknown'}`
          );
        }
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
    [gameMode, playHitSound]
  );

  const { status, error, connect, disconnect, send } = useWebRTCBridge({
    signalingUrl: import.meta.env.VITE_SIGNALING_URL || '/api/signal',
    onMessage: handleIncoming,
  });

  useEffect(() => {
    if (status !== 'connected') {
      lobbyJoinSentRef.current = false;
      return;
    }
    if (lobbyJoinSentRef.current) return;

    let retryTimer: number | undefined;
    const sendLobbyJoin = () => {
      const sent = send(
        JSON.stringify({
          type: 'lobby_join',
          kind: 'browser',
          preferred_role: 'spectator',
        }),
        'reliable'
      );
      if (sent) {
        lobbyJoinSentRef.current = true;
        if (retryTimer !== undefined) window.clearInterval(retryTimer);
      }
    };

    sendLobbyJoin();
    if (!lobbyJoinSentRef.current) {
      retryTimer = window.setInterval(sendLobbyJoin, 100);
    }
    return () => {
      if (retryTimer !== undefined) window.clearInterval(retryTimer);
    };
  }, [send, status]);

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

  const handleBotDifficultyChange = useCallback((difficulty: BotDifficulty) => {
    setBotDifficulty(difficulty);
    try {
      window.localStorage.setItem(BOT_DIFFICULTY_KEY, difficulty);
    } catch {
      // 저장 실패는 무시 (이번 접속 동안만 유지)
    }
  }, []);

  useBotTurn({
    enabled: status === 'connected' && isRoomHost,
    gameMode,
    difficulty: botDifficulty,
    matchState,
    lastGameEvent,
    sendCommand: sendGameCommand,
  });

  const handleConnect = useCallback((roomCode: string) => {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioContext();
    }
    audioCtxRef.current.resume();
    setLobbyState(null);
    setGameRoomCode(null);
    setGameRoomConnectionStatus(null);
    setIsRoomHost(false);
    setDeviceRoomCode(roomCode.trim().toUpperCase());
    setRoomError(null);
    latestStateSequenceRef.current = -1;
    setMatchState(null);
    setLastGameEvent(null);
    setGameError(null);
    connect(roomCode);
  }, [connect]);

  const handleCreateRoom = useCallback(async () => {
    if (!deviceRoomCode || !/^[A-Z0-9]{2}$/.test(deviceRoomCode)) {
      setRoomError('Arduino 연결 상태를 확인한 뒤 다시 시도해 주세요.');
      return;
    }
    setRoomActionBusy(true);
    setRoomError(null);
    try {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const roomId = randomLobbyCode();
        const response = await fetch(new URL('/api/lobby/rooms/create', SIGNALING_API_ORIGIN), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            roomId,
            gameMode,
            hostDeviceRoomId: deviceRoomCode,
          }),
        });
        const payload: unknown = await response.json();
        if (!isRecord(payload)) throw new Error('로비 서버 응답을 읽을 수 없습니다.');
        if (response.status === 409) continue;
        if (!response.ok) throw new Error(getApiError(payload, '방을 만들지 못했습니다.'));

        setGameRoomCode(roomId);
        setIsRoomHost(true);
        return;
      }
      throw new Error('사용 가능한 방 코드를 만들지 못했습니다. 다시 시도해 주세요.');
    } catch (error) {
      setRoomError(error instanceof Error ? error.message : '방을 만들지 못했습니다.');
    } finally {
      setRoomActionBusy(false);
    }
  }, [deviceRoomCode, gameMode]);

  const handleJoinRoom = useCallback(async (roomCode: string) => {
    const normalizedCode = roomCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{4}$/.test(normalizedCode)) {
      setRoomError('게임 방 코드는 영문 또는 숫자 4자리여야 합니다.');
      return;
    }
    setRoomActionBusy(true);
    setRoomError(null);
    try {
      const response = await fetch(
        new URL(`/api/lobby/rooms/${normalizedCode}/join`, SIGNALING_API_ORIGIN),
        { method: 'POST' }
      );
      const payload: unknown = await response.json();
      if (!isRecord(payload)) throw new Error('로비 서버 응답을 읽을 수 없습니다.');
      if (!response.ok) throw new Error(getApiError(payload, '방에 들어가지 못했습니다.'));
      if (!isGameMode(payload.game_mode)) {
        throw new Error('방의 게임 모드를 확인할 수 없습니다.');
      }
      if (
        typeof payload.host_device_room_id !== 'string' ||
        !/^[A-Z0-9]{2}$/.test(payload.host_device_room_id)
      ) {
        throw new Error('방장의 Arduino 연결 정보를 확인할 수 없습니다.');
      }
      const sent = send(
        JSON.stringify({
          type: 'game_room_join',
          host_device_room_id: payload.host_device_room_id,
        }),
        'reliable'
      );
      if (!sent) throw new Error('방장의 Arduino에 접속 정보를 전달하지 못했습니다.');

      setGameRoomCode(normalizedCode);
      setGameRoomConnectionStatus('connecting');
      setGameMode(payload.game_mode);
      setIsRoomHost(false);
    } catch (error) {
      setRoomError(error instanceof Error ? error.message : '방에 들어가지 못했습니다.');
    } finally {
      setRoomActionBusy(false);
    }
  }, [send]);

  useEffect(() => {
    if (status !== 'connected' || !gameRoomCode) return;
    let active = true;
    const heartbeat = async () => {
      try {
        const response = await fetch(
          new URL('/api/lobby/heartbeat', SIGNALING_API_ORIGIN),
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ roomId: gameRoomCode }),
          }
        );
        const payload: unknown = await response.json();
        if (!response.ok) {
          const message = isRecord(payload)
            ? getApiError(payload, '게임 방 연결을 갱신하지 못했습니다.')
            : '게임 방 연결을 갱신하지 못했습니다.';
          throw new Error(message);
        }
      } catch (error) {
        if (active) {
          setRoomError(error instanceof Error ? error.message : '게임 방 연결을 갱신하지 못했습니다.');
        }
      }
    };

    void heartbeat();
    const timer = window.setInterval(() => void heartbeat(), 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [gameRoomCode, status]);

  const handleLobbyModeChange = useCallback((nextMode: GameMode) => {
    setGameMode(nextMode);
    send(JSON.stringify({ type: 'lobby_settings', game_mode: nextMode }), 'reliable');
  }, [send]);

  const handleStartMatch = useCallback(() => {
    send(JSON.stringify({ type: 'lobby_start' }), 'reliable');
  }, [send]);

  const handleDisconnect = useCallback(() => {
    setGameRoomCode(null);
    setGameRoomConnectionStatus(null);
    setIsRoomHost(false);
    setDeviceRoomCode(null);
    setRoomError(null);
    disconnect();
  }, [disconnect]);

  return (
    <AppShell status={status}>
      {status !== 'connected' ? (
        <ConnectionScreen
          roomInput={roomInput}
          onRoomInputChange={setRoomInput}
          onConnect={handleConnect}
          isConnecting={status === 'connecting'}
          error={error}
        />
      ) : status === 'connected' &&
        (lobbyState?.phase === 'lobby' || (!lobbyState && !matchState)) ? (
        <LobbyScreen
          lobbyState={lobbyState}
          gameMode={gameMode}
          botDifficulty={botDifficulty}
          onBotDifficultyChange={handleBotDifficultyChange}
          gameRoomCode={gameRoomCode}
          gameRoomConnectionStatus={gameRoomConnectionStatus}
          isRoomHost={isRoomHost}
          roomActionBusy={roomActionBusy}
          roomError={roomError}
          onGameModeChange={handleLobbyModeChange}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onStartMatch={handleStartMatch}
          onDisconnect={handleDisconnect}
        />
      ) : matchState ? (
        <GameScreen
          gameMode={gameMode}
          botDifficulty={botDifficulty}
          matchState={matchState}
          lastGameEvent={lastGameEvent}
          gameError={gameError}
          onDisconnect={handleDisconnect}
          sendCommand={sendGameCommand}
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
          onDisconnect={handleDisconnect}
        />
      )}
    </AppShell>
  );
}
