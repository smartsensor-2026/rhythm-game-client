import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import type { GameEvent, MatchState, PlayerId } from '../../utils/GameProtocol';
import type { GameCommand, GameMode } from './types';
import { GameCanvas } from './GameCanvas';
import { PlayerStatusCard } from './PlayerStatusCard';
import { shotDurationMs } from './timing';

interface GameScreenProps {
  gameMode: GameMode;
  matchState: MatchState;
  lastGameEvent: GameEvent | null;
  gameError: string | null;
  onDisconnect: () => void;
  sendCommand: (command: GameCommand) => boolean;
}

export function GameScreen({
  gameMode,
  matchState,
  lastGameEvent,
  gameError,
  onDisconnect,
  sendCommand,
}: GameScreenProps) {
  const matchRef = useRef(matchState);
  useEffect(() => {
    matchRef.current = matchState;
  }, [matchState]);

  // 포탄이 날아가는 동안은 입력을 막고, 누르고 있던 키도 끊는다
  const lockedUntilRef = useRef(0);
  const stopKeysRef = useRef(() => {});
  useEffect(() => {
    const duration = shotDurationMs(lastGameEvent);
    if (!duration) return;
    lockedUntilRef.current = performance.now() + duration;
    stopKeysRef.current();
  }, [lastGameEvent]);

  useEffect(() => {
    // 운영체제의 키 반복 대신 직접 일정한 간격으로 보낸다
    const held = new Map<string, number>();
    const stop = (code: string) => {
      window.clearInterval(held.get(code));
      held.delete(code);
    };
    const stopAll = () => [...held.keys()].forEach(stop);
    stopKeysRef.current = stopAll;

    const onKeyDown = (event: KeyboardEvent) => {
      const command = KEY_COMMANDS[event.code];
      if (!command) return;
      event.preventDefault();
      if (event.repeat || held.has(event.code)) return;
      if (command.action !== 'restart' && performance.now() < lockedUntilRef.current) return;
      if (command.action === 'jump') {
        const active = matchRef.current.active_player;
        if (active) sendCommand({ action: 'jump', direction: matchRef.current.players[active].facing });
        return;
      }
      sendCommand(command);
      if (command.action !== 'fire' && command.action !== 'restart') {
        held.set(event.code, window.setInterval(() => sendCommand(command), REPEAT_MS));
      }
    };
    const onKeyUp = (event: KeyboardEvent) => stop(event.code);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', stopAll);
    return () => {
      stopAll();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', stopAll);
    };
  }, [sendCommand]);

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
        <p style={styles.controlHint}>키보드: A/D 이동 · W/S 각도 · Q/E 세기 · J 점프 · Space 발사 · R 다시 하기</p>
        <p style={styles.controlHint}>
          {gameMode === 'versus-bot'
            ? 'P2는 봇이 조작합니다 · 조이스틱 X: 이동 · 조이스틱 Y: 조준 · 엔코더 회전: 세기 · D3: 점프 · 엔코더 누름: 발사'
            : '조이스틱 X: 이동 · 조이스틱 Y: 조준 · 엔코더 회전: 세기 · D3: 점프 · 엔코더 누름: 발사'}
        </p>
      </section>
      <div style={styles.controls}>
        <button
          onClick={(event) => {
            event.currentTarget.blur(); // Space 발사가 버튼을 다시 누르지 않게
            sendCommand({ action: 'restart' });
          }}
          style={styles.restartButton}
        >
          다시 하기
        </button>
        <button onClick={onDisconnect} style={styles.dangerButton}>
          연결 해제
        </button>
      </div>
    </>
  );
}

const REPEAT_MS = 60; // 누르고 있을 때 명령 간격 (작을수록 빠름)

const KEY_COMMANDS: Record<string, GameCommand> = {
  KeyA: { action: 'move', direction: -1 },
  KeyD: { action: 'move', direction: 1 },
  KeyW: { action: 'aim', delta: 2 },
  KeyS: { action: 'aim', delta: -2 },
  KeyE: { action: 'power', delta: 5 },
  KeyQ: { action: 'power', delta: -5 },
  KeyJ: { action: 'jump', direction: 1 },
  Space: { action: 'fire' },
  KeyR: { action: 'restart' },
};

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
  restartButton: {
    padding: '10px 14px',
    fontSize: '13px',
    fontWeight: 600,
    borderRadius: '8px',
    border: 'none',
    backgroundColor: '#38bdf8',
    color: '#0f172a',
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
