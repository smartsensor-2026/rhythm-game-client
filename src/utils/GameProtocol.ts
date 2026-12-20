export type PlayerId = 'P1' | 'P2';

export type ItemType = 'shield' | 'heal' | 'boost';

export interface SupplyCrate {
  id: number;
  x: number;
  y: number; // 상자가 놓인 땅 높이 (상자 바닥)
  item: ItemType;
}

export interface PlayerGameState {
  x: number;
  y: number;
  facing: -1 | 1;
  hp: number;
  angle: number;
  power: number;
  move_remaining: number;
  jump_available: boolean;
  airborne: boolean;
  jump_progress: number;
  items?: ItemType[]; // 먼저 먹은 순서 (앞쪽이 다음에 사용)
  shield?: boolean;
  boost?: boolean;
}

export interface MatchState {
  status: 'player_turn' | 'game_over';
  turn: number;
  active_player: PlayerId | null;
  players: Record<PlayerId, PlayerGameState>;
  terrain: number[][]; // 가로 칸마다 [위, 아래, 위, 아래, ...]
  seed: number;
  winner: PlayerId | null;
  draw: boolean;
  crates?: SupplyCrate[];
  next_supply_turn?: number | null;
}

export interface PlayerActionEvent {
  type: 'moved' | 'jumped' | 'aim_changed' | 'power_changed';
  actor: PlayerId;
  distance?: number;
  move_remaining?: number;
  jump_available?: boolean;
  angle?: number;
  power?: number;
  picked?: ItemType[];
}

export interface ShotResolvedEvent {
  type: 'shot_resolved';
  turn: number;
  actor: PlayerId;
  impact: [number, number] | null;
  impact_type: PlayerId | 'terrain' | 'out_of_bounds';
  damage: Record<PlayerId, number>;
  winner: PlayerId | null;
  draw: boolean;
  trace: [number, number][];
  boosted?: boolean;
  shielded?: PlayerId[];
  supply_drop?: SupplyCrate | null;
}

export interface ItemUsedEvent {
  type: 'item_used';
  actor: PlayerId;
  item: ItemType;
  hp: number;
  shield: boolean;
  boost: boolean;
  items: ItemType[];
}

export type GameEvent = PlayerActionEvent | ShotResolvedEvent | ItemUsedEvent;

export interface GameStateMessage {
  type: 'game_state';
  phase?: 'lobby' | 'playing';
  sequence?: number;
  state: MatchState;
  event: GameEvent | null;
}

export interface GameErrorMessage {
  type: 'game_error';
  error: string;
}

export interface GameRoomStatusMessage {
  type: 'game_room_status';
  status: 'connecting' | 'connected' | 'error';
  error?: string;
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

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

export const ITEM_TYPES: readonly ItemType[] = ['shield', 'heal', 'boost'];
export const MAX_ITEMS = 2;
// 미사일 증강(+50%) 직격이면 60까지 나온다
const MAX_SHOT_DAMAGE = 60;

function isItemType(value: unknown): value is ItemType {
  return value === 'shield' || value === 'heal' || value === 'boost';
}

function isItemList(value: unknown): value is ItemType[] {
  return Array.isArray(value) && value.length <= MAX_ITEMS && value.every(isItemType);
}

function isSupplyCrate(value: unknown): value is SupplyCrate {
  return (
    isRecord(value) &&
    isIntegerInRange(value.id, 0, Number.MAX_SAFE_INTEGER) &&
    isIntegerInRange(value.x, 0, 639) &&
    isIntegerInRange(value.y, 0, 480) &&
    isItemType(value.item)
  );
}

// 예전 보드 펌웨어는 아이템 값을 보내지 않으므로, 있을 때만 검사한다
function optional(value: unknown, check: (value: unknown) => boolean): boolean {
  return value === undefined || check(value);
}

function isPlayerState(value: unknown): value is PlayerGameState {
  if (!isRecord(value)) return false;
  return (
    optional(value.items, isItemList) &&
    optional(value.shield, (v) => typeof v === 'boolean') &&
    optional(value.boost, (v) => typeof v === 'boolean') &&
    isIntegerInRange(value.x, 0, 639) &&
    isIntegerInRange(value.y, -80, 464) &&
    (value.facing === -1 || value.facing === 1) &&
    isIntegerInRange(value.hp, 0, 100) &&
    isIntegerInRange(value.angle, -45, 90) &&
    isIntegerInRange(value.power, 0, 100) &&
    isIntegerInRange(value.move_remaining, 0, 120) &&
    typeof value.jump_available === 'boolean' &&
    typeof value.airborne === 'boolean' &&
    typeof value.jump_progress === 'number' &&
    Number.isFinite(value.jump_progress) &&
    value.jump_progress >= 0 &&
    value.jump_progress <= 1
  );
}

function isCoordinates(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'number' &&
    Number.isFinite(value[0]) &&
    typeof value[1] === 'number' &&
    Number.isFinite(value[1])
  );
}

function isPlayerActionEvent(value: unknown): value is PlayerActionEvent {
  if (!isRecord(value) || !isPlayerId(value.actor)) return false;

  switch (value.type) {
    case 'moved':
      return (
        isIntegerInRange(value.distance, 0, 8) &&
        isIntegerInRange(value.move_remaining, 0, 120) &&
        optional(value.picked, (v) => Array.isArray(v) && v.every(isItemType))
      );
    case 'jumped':
      return (
        isIntegerInRange(value.distance, 0, 24) &&
        value.jump_available === false &&
        isIntegerInRange(value.move_remaining, 0, 120)
      );
    case 'aim_changed':
      return isIntegerInRange(value.angle, -45, 90);
    case 'power_changed':
      return isIntegerInRange(value.power, 0, 100);
    default:
      return false;
  }
}

function isShotResolvedEvent(
  value: unknown
): value is ShotResolvedEvent {
  if (
    !isRecord(value) ||
    value.type !== 'shot_resolved' ||
    !isPlayerId(value.actor)
  ) {
    return false;
  }
  const damage = value.damage;
  const trace = value.trace;

  return (
    Number.isInteger(value.turn) &&
    typeof value.turn === 'number' &&
    value.turn >= 1 &&
    (value.impact === null || isCoordinates(value.impact)) &&
    (isPlayerId(value.impact_type) ||
      value.impact_type === 'terrain' ||
      value.impact_type === 'out_of_bounds') &&
    isRecord(damage) &&
    isIntegerInRange(damage.P1, 0, MAX_SHOT_DAMAGE) &&
    isIntegerInRange(damage.P2, 0, MAX_SHOT_DAMAGE) &&
    optional(value.boosted, (v) => typeof v === 'boolean') &&
    optional(value.shielded, (v) => Array.isArray(v) && v.every(isPlayerId)) &&
    optional(value.supply_drop, (v) => v === null || isSupplyCrate(v)) &&
    isOptionalPlayerId(value.winner) &&
    typeof value.draw === 'boolean' &&
    Array.isArray(trace) &&
    trace.length <= 121 &&
    trace.every(isCoordinates)
  );
}

function isItemUsedEvent(value: unknown): value is ItemUsedEvent {
  return (
    isRecord(value) &&
    value.type === 'item_used' &&
    isPlayerId(value.actor) &&
    isItemType(value.item) &&
    isIntegerInRange(value.hp, 0, 100) &&
    typeof value.shield === 'boolean' &&
    typeof value.boost === 'boolean' &&
    isItemList(value.items)
  );
}

function isGameEvent(value: unknown): value is GameEvent {
  if (!isRecord(value)) return false;
  if (value.type === 'shot_resolved') return isShotResolvedEvent(value);
  if (value.type === 'item_used') return isItemUsedEvent(value);
  return isPlayerActionEvent(value);
}

function isMatchState(value: unknown): value is MatchState {
  if (!isRecord(value) || !isRecord(value.players)) return false;
  const playerOne = value.players.P1;
  const playerTwo = value.players.P2;
  if (!isPlayerState(playerOne) || !isPlayerState(playerTwo)) return false;

  if (
    (value.status !== 'player_turn' && value.status !== 'game_over') ||
    !Number.isInteger(value.turn) ||
    typeof value.turn !== 'number' ||
    value.turn < 1 ||
    !Array.isArray(value.terrain) ||
    value.terrain.length !== 640 ||
    !value.terrain.every(
      (column) =>
        Array.isArray(column) &&
        column.length % 2 === 0 &&
        column.every((edge) => isIntegerInRange(edge, 0, 480))
    ) ||
    !Number.isInteger(value.seed) ||
    typeof value.seed !== 'number' ||
    !isOptionalPlayerId(value.winner) ||
    typeof value.draw !== 'boolean' ||
    !optional(value.crates, (v) => Array.isArray(v) && v.every(isSupplyCrate)) ||
    !optional(value.next_supply_turn, (v) => v === null || isIntegerInRange(v, 1, Number.MAX_SAFE_INTEGER))
  ) {
    return false;
  }

  if (value.status === 'player_turn') {
    return (
      isPlayerId(value.active_player) &&
      value.winner === null &&
      !value.draw &&
      playerOne.hp > 0 &&
      playerTwo.hp > 0
    );
  }

  return (
    value.active_player === null &&
    ((value.draw &&
      value.winner === null &&
      playerOne.hp === 0 &&
      playerTwo.hp === 0) ||
      (value.winner === 'P1' &&
        playerOne.hp > 0 &&
        playerTwo.hp === 0) ||
      (value.winner === 'P2' &&
        playerTwo.hp > 0 &&
        playerOne.hp === 0))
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
  if (!isMatchState(parsed.state)) return null;
  if (parsed.event !== null && !isGameEvent(parsed.event)) return null;
  if (
    parsed.phase !== undefined &&
    parsed.phase !== 'lobby' &&
    parsed.phase !== 'playing'
  ) {
    return null;
  }
  if (
    parsed.sequence !== undefined &&
    (typeof parsed.sequence !== 'number' ||
      !Number.isSafeInteger(parsed.sequence) ||
      parsed.sequence < 0)
  ) {
    return null;
  }

  return {
    type: 'game_state',
    phase: parsed.phase,
    sequence: parsed.sequence,
    state: parsed.state,
    event: parsed.event,
  };
}

export function parseGameRoomStatusMessage(raw: string): GameRoomStatusMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (
    !isRecord(parsed) ||
    parsed.type !== 'game_room_status' ||
    (parsed.status !== 'connecting' &&
      parsed.status !== 'connected' &&
      parsed.status !== 'error') ||
    (parsed.error !== undefined && typeof parsed.error !== 'string')
  ) {
    return null;
  }
  return {
    type: 'game_room_status',
    status: parsed.status,
    ...(typeof parsed.error === 'string' ? { error: parsed.error } : {}),
  };
}

export function parseGameErrorMessage(raw: string): GameErrorMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (
    !isRecord(parsed) ||
    parsed.type !== 'game_error' ||
    typeof parsed.error !== 'string'
  ) {
    return null;
  }
  return { type: 'game_error', error: parsed.error };
}

export interface LobbyStateMessage {
  type: 'lobby_state';
  phase: 'lobby' | 'playing';
  sequence?: number;
  game_mode: 'versus-player' | 'versus-bot' | 'versus-arduino';
  peers: Array<{
    peer_id: string;
    kind: 'arduino' | 'browser';
    role: 'P1' | 'P2' | 'spectator';
  }>;
}

function isGameMode(
  value: unknown
): value is 'versus-player' | 'versus-bot' | 'versus-arduino' {
  return (
    value === 'versus-player' ||
    value === 'versus-bot' ||
    value === 'versus-arduino'
  );
}

function isLobbyPeer(
  value: unknown
): value is LobbyStateMessage['peers'][number] {
  if (!isRecord(value)) return false;
  return (
    typeof value.peer_id === 'string' &&
    (value.kind === 'arduino' || value.kind === 'browser') &&
    (value.role === 'P1' || value.role === 'P2' || value.role === 'spectator')
  );
}

export function parseLobbyStateMessage(raw: string): LobbyStateMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isRecord(parsed) || parsed.type !== 'lobby_state') return null;
  if (parsed.phase !== 'lobby' && parsed.phase !== 'playing') return null;
  if (!isGameMode(parsed.game_mode)) return null;
  if (
    parsed.sequence !== undefined &&
    (typeof parsed.sequence !== 'number' ||
      !Number.isSafeInteger(parsed.sequence) ||
      parsed.sequence < 0)
  ) {
    return null;
  }
  if (!Array.isArray(parsed.peers) || !parsed.peers.every(isLobbyPeer)) {
    return null;
  }

  return {
    type: 'lobby_state',
    phase: parsed.phase,
    sequence: parsed.sequence,
    game_mode: parsed.game_mode,
    peers: parsed.peers,
  };
}
