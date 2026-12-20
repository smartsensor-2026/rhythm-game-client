import { useState, type CSSProperties } from 'react';
import type { BotDifficulty, GameMode, LobbyState } from '../game/types';
import { BOT_DIFFICULTY_LABELS } from '../game/bot/strategy';

interface LobbyScreenProps {
  lobbyState: LobbyState | null;
  gameMode: GameMode;
  botDifficulty: BotDifficulty;
  onBotDifficultyChange: (difficulty: BotDifficulty) => void;
  gameRoomCode: string | null;
  gameRoomConnectionStatus: 'connecting' | 'connected' | 'error' | null;
  isRoomHost: boolean;
  roomActionBusy: boolean;
  roomError: string | null;
  onGameModeChange: (gameMode: GameMode) => void;
  onCreateRoom: () => void;
  onJoinRoom: (roomCode: string) => void;
  onStartMatch: () => void;
  onDisconnect: () => void;
}

const MODE_LABELS: Record<GameMode, string> = {
  'versus-player': '핫시트 (1대 2인)',
  'versus-bot': '봇 대전',
  'versus-arduino': '멀티 아두이노 (2대)',
};

export function LobbyScreen({
  lobbyState,
  gameMode,
  botDifficulty,
  onBotDifficultyChange,
  gameRoomCode,
  gameRoomConnectionStatus,
  isRoomHost,
  roomActionBusy,
  roomError,
  onGameModeChange,
  onCreateRoom,
  onJoinRoom,
  onStartMatch,
  onDisconnect,
}: LobbyScreenProps) {
  const [joinCode, setJoinCode] = useState('');
  const lobbyPhase = lobbyState?.phase ?? 'lobby';

  if (!gameRoomCode) {
    return (
      <section style={styles.card} data-testid="lobby-room-selection">
        <h2 style={styles.title}>로비</h2>
        <p style={styles.label}>Arduino 컨트롤러가 연결됐어요. 방을 만들거나 P1 브라우저의 4자리 게임 방 코드로 들어오세요.</p>
        <button
          onClick={onCreateRoom}
          disabled={roomActionBusy}
          style={styles.primaryButton}
        >
          {roomActionBusy ? '처리 중...' : '방 만들기'}
        </button>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onJoinRoom(joinCode.trim().toUpperCase());
          }}
          style={styles.joinForm}
        >
          <input
            aria-label="게임 방 코드"
            data-testid="game-room-code-input"
            maxLength={4}
            value={joinCode}
            onChange={(event) => setJoinCode(event.target.value.toUpperCase())}
            placeholder="방 코드"
            style={styles.roomInput}
          />
          <button
            type="submit"
            disabled={roomActionBusy || joinCode.trim().length !== 4}
            style={styles.secondaryButton}
          >
            방 들어가기
          </button>
        </form>
        {roomError && <p style={styles.error}>{roomError}</p>}
        <button onClick={onDisconnect} style={styles.dangerButton}>
          컨트롤러 연결 해제
        </button>
      </section>
    );
  }

  return (
    <section style={styles.card} data-testid="lobby-screen">
      <div style={styles.header}>
        <h2 style={styles.title}>게임 로비</h2>
        <span style={styles.badge} data-testid="game-room-badge">
          방 {gameRoomCode} · {isRoomHost ? '방장' : '참가자'}
        </span>
      </div>
      <p style={styles.label}>
        {lobbyPhase === 'playing' ? '게임 진행 중' : 'Arduino 컨트롤러 연결됨 · 같은 방 참가자를 기다리는 중'}
      </p>
      {!isRoomHost && gameRoomConnectionStatus && (
        <p style={styles.label} data-testid="game-room-connection-status">
          {gameRoomConnectionStatus === 'connecting'
            ? 'P1 Arduino에 연결 중...'
            : gameRoomConnectionStatus === 'connected'
              ? 'P1 Arduino에 연결됐어요.'
              : 'P1 Arduino 연결에 실패했어요.'}
        </p>
      )}
      {roomError && <p style={styles.error}>{roomError}</p>}

      <fieldset style={styles.modeSelector}>
        <legend style={styles.label}>게임 모드</legend>
        {(Object.keys(MODE_LABELS) as GameMode[]).map((mode) => (
          <label key={mode} style={styles.modeOption}>
            <input
              type="radio"
              name="lobby-game-mode"
              value={mode}
              checked={gameMode === mode}
              disabled={!isRoomHost}
              onChange={() => onGameModeChange(mode)}
            />
            {MODE_LABELS[mode]}
          </label>
        ))}
      </fieldset>

      {gameMode === 'versus-bot' && isRoomHost && (
        <fieldset style={styles.modeSelector} data-testid="bot-difficulty">
          <legend style={styles.label}>봇 난이도</legend>
          {(Object.keys(BOT_DIFFICULTY_LABELS) as BotDifficulty[]).map((difficulty) => (
            <label key={difficulty} style={styles.modeOption}>
              <input
                type="radio"
                name="bot-difficulty"
                value={difficulty}
                checked={botDifficulty === difficulty}
                onChange={() => onBotDifficultyChange(difficulty)}
              />
              {BOT_DIFFICULTY_LABELS[difficulty]}
            </label>
          ))}
        </fieldset>
      )}

      {lobbyState && lobbyState.peers.length > 0 ? (
        <div style={styles.peerList} data-testid="peer-list">
          <p style={styles.label}>연결된 기기 ({lobbyState.peers.length})</p>
          {lobbyState.peers.map((peer) => (
            <div key={peer.peer_id} style={styles.peerRow}>
              <span>
                {peer.peer_id} ({peer.kind === 'arduino' ? 'Arduino' : 'Browser'})
              </span>
              <span style={styles.roleBadge}>{peer.role}</span>
            </div>
          ))}
        </div>
      ) : (
        <p style={styles.label} data-testid="peer-list-pending">
          연결 기기 정보를 불러오는 중...
        </p>
      )}

      <div style={styles.actions}>
        {isRoomHost && (
          <button onClick={onStartMatch} style={styles.primaryButton}>
            {lobbyPhase === 'playing' ? '새 매치 시작' : '게임 시작'}
          </button>
        )}
        <button onClick={onDisconnect} style={styles.dangerButton}>
          연결 해제
        </button>
      </div>
    </section>
  );
}

const styles: Record<string, CSSProperties> = {
  card: {
    backgroundColor: '#1e293b',
    border: '1px solid #334155',
    borderRadius: '14px',
    padding: '20px',
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
    color: '#e2e8f0',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { margin: 0, fontSize: '18px' },
  label: { margin: 0, fontSize: '13px', color: '#94a3b8' },
  badge: {
    fontSize: '12px',
    fontWeight: 700,
    padding: '4px 10px',
    borderRadius: '999px',
    backgroundColor: '#0f172a',
    color: '#38bdf8',
  },
  modeSelector: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '12px',
    border: '1px solid #334155',
    borderRadius: '8px',
    margin: 0,
    padding: '10px',
  },
  modeOption: { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '14px' },
  joinForm: { display: 'flex', gap: '8px' },
  roomInput: {
    flex: 1,
    minWidth: 0,
    padding: '10px',
    borderRadius: '8px',
    border: '1px solid #334155',
    backgroundColor: '#0f172a',
    color: '#fff',
    textAlign: 'center',
    letterSpacing: '0.2em',
    textTransform: 'uppercase',
  },
  peerList: { display: 'flex', flexDirection: 'column', gap: '8px' },
  peerRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#0f172a',
    padding: '8px 12px',
    borderRadius: '8px',
    fontSize: '14px',
  },
  roleBadge: {
    fontSize: '12px',
    fontWeight: 700,
    color: '#86efac',
  },
  actions: { display: 'flex', gap: '8px' },
  primaryButton: {
    flex: 1,
    padding: '10px 16px',
    fontSize: '15px',
    fontWeight: 700,
    borderRadius: '8px',
    border: 'none',
    backgroundColor: '#38bdf8',
    color: '#0f172a',
    cursor: 'pointer',
  },
  secondaryButton: {
    padding: '10px 16px',
    fontSize: '14px',
    fontWeight: 700,
    borderRadius: '8px',
    border: '1px solid #38bdf8',
    backgroundColor: 'transparent',
    color: '#7dd3fc',
    cursor: 'pointer',
  },
  error: { margin: 0, color: '#f87171', fontSize: '13px' },
  dangerButton: {
    padding: '10px 14px',
    fontSize: '13px',
    fontWeight: 600,
    borderRadius: '8px',
    border: 'none',
    backgroundColor: '#7f1d1d',
    color: '#fecaca',
    cursor: 'pointer',
  },
};
