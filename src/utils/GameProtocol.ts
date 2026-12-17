export type PlayerId = 'P1' | 'P2';
export type ShotOutcome = 'hit' | 'miss';

export interface PlayerGameState {
  hp: number;
}

export interface MatchState {
  status: 'playing' | 'finished';
  turn: number;
  active_player: PlayerId | null;
  players: Record<PlayerId, PlayerGameState>;
  winner: PlayerId | null;
}

export interface ShotResolvedEvent {
  type: 'shot_resolved';
  turn: number;
  actor: PlayerId;
  outcome: ShotOutcome;
  target: PlayerId;
  target_hp: number;
  winner: PlayerId | null;
}

export interface GameStateMessage {
  type: 'game_state';
  state: MatchState;
  event: ShotResolvedEvent | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPlayerId(value: unknown): value is PlayerId {
  return value === 'P1' || value === 'P2';
}

function isOptionalPlayerId(value: unknown): value is PlayerId | null {
  return value === null || isPlayerId(value);
}

function isShotEvent(value: unknown): value is ShotResolvedEvent {
  if (!isRecord(value)) return false;

  return (
    value.type === 'shot_resolved' &&
    Number.isInteger(value.turn) &&
    typeof value.turn === 'number' &&
    isPlayerId(value.actor) &&
    (value.outcome === 'hit' || value.outcome === 'miss') &&
    isPlayerId(value.target) &&
    Number.isInteger(value.target_hp) &&
    typeof value.target_hp === 'number' &&
    isOptionalPlayerId(value.winner)
  );
}

export function parseGameStateMessage(raw: string): GameStateMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isRecord(parsed) || parsed.type !== 'game_state') return null;

  const state = parsed.state;
  if (!isRecord(state) || !isRecord(state.players)) return null;
  const playerOne = state.players.P1;
  const playerTwo = state.players.P2;
  if (!isRecord(playerOne) || !isRecord(playerTwo)) return null;

  if (
    (state.status !== 'playing' && state.status !== 'finished') ||
    typeof state.turn !== 'number' ||
    !Number.isInteger(state.turn) ||
    state.turn < 1 ||
    !(isPlayerId(state.active_player) || state.active_player === null) ||
    !(isPlayerId(state.winner) || state.winner === null) ||
    typeof playerOne.hp !== 'number' ||
    !Number.isInteger(playerOne.hp) ||
    playerOne.hp < 0 ||
    playerOne.hp > 3 ||
    typeof playerTwo.hp !== 'number' ||
    !Number.isInteger(playerTwo.hp) ||
    playerTwo.hp < 0 ||
    playerTwo.hp > 3
  ) {
    return null;
  }

  const event = parsed.event;
  if (event !== null && !isShotEvent(event)) return null;

  return {
    type: 'game_state',
    state: {
      status: state.status,
      turn: state.turn,
      active_player: state.active_player,
      players: {
        P1: { hp: playerOne.hp },
        P2: { hp: playerTwo.hp },
      },
      winner: state.winner,
    },
    event,
  };
}
