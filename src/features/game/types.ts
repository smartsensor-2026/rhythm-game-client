export type GameMode = 'versus-player' | 'versus-bot' | 'versus-arduino';

export type GameCommand =
  | { action: 'move' | 'jump'; direction: -1 | 1 }
  | { action: 'aim' | 'power'; delta: number }
  | { action: 'fire' }
  | { action: 'item' }
  | { action: 'restart' };

export type BotDifficulty = 'easy' | 'normal' | 'hard';

export type PeerKind = 'arduino' | 'browser';
export type PeerRole = 'P1' | 'P2' | 'spectator';

export interface LobbyPeer {
  peer_id: string;
  kind: PeerKind;
  role: PeerRole;
}

export interface LobbyState {
  phase: 'lobby' | 'playing';
  game_mode: GameMode;
  peers: LobbyPeer[];
}

export interface LobbyRoomSummary {
  room_id: string;
  game_mode: GameMode;
  status: 'waiting' | 'playing';
  player_count: number;
  updated_at: number;
}
