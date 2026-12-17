import type { CSSProperties } from 'react';
import type { GameEvent, MatchState, PlayerId } from '../../utils/GameProtocol';
import type { GameMode } from './types';
import { GameCanvas } from './GameCanvas';
import { PlayerStatusCard } from './PlayerStatusCard';

interface GameScreenProps {
  gameMode: GameMode;
  matchState: MatchState;
  lastGameEvent: GameEvent | null;
  gameError: string | null;
  onDisconnect: () => void;
}

export function GameScreen({
  gameMode,
  matchState,
  lastGameEvent,
  gameError,
  onDisconnect,
}: GameScreenProps) {
  return (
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
        <GameCanvas
          matchState={matchState}
          lastGameEvent={lastGameEvent}
        />
        <div style={styles.playersGrid}>
          {(['P1', 'P2'] as const).map((playerId: PlayerId) => {
            const playerState = matchState.players[playerId];
            const isActive =
              matchState.status === 'player_turn' &&
              matchState.active_player === playerId;
            return (
              <PlayerStatusCard
                key={playerId}
                playerId={playerId}
                playerState={playerState}
                isActive={isActive}
                isBot={gameMode === 'versus-bot' && playerId === 'P2'}
              />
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
          {gameMode === 'versus-bot'
            ? 'P2는 봇이 조작합니다 · 조이스틱 X: 이동 · 조이스틱 Y: 조준 · A2: 세기 · D3: 점프 · 충격 센서: 발사'
            : '조이스틱 X: 이동 · 조이스틱 Y: 조준 · A2: 세기 · D3: 점프 · 충격 센서: 발사'}
        </p>
      </section>
      <div style={styles.controls}>
        <button onClick={onDisconnect} style={styles.dangerButton}>
          연결 해제
        </button>
      </div>
    </>
  );
}

const styles: Record<string, CSSProperties> = {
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
  playersGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: '12px',
  },
  lastShot: { color: '#cbd5e1', fontSize: '14px' },
  error: { color: '#f87171', fontSize: '13px', margin: 0 },
  controlHint: { color: '#94a3b8', fontSize: '12px' },
  controls: { display: 'flex', gap: '8px' },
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
