export type GameMode = 'versus-player' | 'versus-bot';

export type GameCommand =
  | { action: 'move' | 'jump'; direction: -1 | 1 }
  | { action: 'aim' | 'power'; delta: number }
  | { action: 'fire' };
