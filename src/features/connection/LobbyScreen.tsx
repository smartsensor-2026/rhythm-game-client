import type { CSSProperties } from 'react';
import type { GameMode, LobbyState } from '../game/types';

interface LobbyScreenProps {
  lobbyState: LobbyState;
  gameMode: GameMode;
  onGameModeChange: (gameMode: GameMode) => void;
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
  onGameModeChange,
  onStartMatch,
  onDisconnect,
}: LobbyScreenProps) {
  return (
    <section style={styles.card} data-testid="lobby-screen">
      <div style={styles.header}>
        <h2 style={styles.title}>게임 로비</h2>
        <span style={styles.badge}>
          {lobbyState.phase === 'playing' ? '진행 중' : '대기 중'}
        </span>
      </div>

      <fieldset style={styles.modeSelector}>
        <legend style={styles.label}>게임 모드</legend>
        {(Object.keys(MODE_LABELS) as GameMode[]).map((mode) => (
          <label key={mode} style={styles.modeOption}>
            <input
              type="radio"
              name="lobby-game-mode"
              value={mode}
              checked={gameMode === mode}
              onChange={() => onGameModeChange(mode)}
            />
            {MODE_LABELS[mode]}
          </label>
        ))}
      </fieldset>

      <div style={styles.peerList}>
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

      <div style={styles.actions}>
        <button onClick={onStartMatch} style={styles.primaryButton}>
          {lobbyState.phase === 'playing' ? '새 매치 시작' : '게임 시작'}
        </button>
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
