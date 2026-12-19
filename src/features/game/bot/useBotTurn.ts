import { useEffect, useRef } from 'react';
import type { MatchState } from '../../../utils/GameProtocol';
import { chooseBotTurnCommands } from './strategy';
import type { GameCommand, GameMode } from '../types';

interface UseBotTurnOptions {
  enabled: boolean;
  gameMode: GameMode;
  matchState: MatchState | null;
  sendCommand: (command: GameCommand) => boolean;
}

export function useBotTurn({
  enabled,
  gameMode,
  matchState,
  sendCommand,
}: UseBotTurnOptions) {
  const handledTurn = useRef<number | null>(null);

  useEffect(() => {
    if (
      !enabled ||
      gameMode !== 'versus-bot' ||
      matchState?.status !== 'player_turn' ||
      matchState.active_player !== 'P2'
    ) {
      handledTurn.current = null;
      return;
    }

    if (handledTurn.current === matchState.turn) return;
    handledTurn.current = matchState.turn;

    console.info(`[Bot] Auto-playing P2 turn ${matchState.turn}.`);
    for (const command of chooseBotTurnCommands(matchState)) {
      if (!sendCommand(command)) break;
    }
  }, [enabled, gameMode, matchState, sendCommand]);
}
