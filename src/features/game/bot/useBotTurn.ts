import { useEffect, useRef } from 'react';
import type { MatchState } from '../../../utils/GameProtocol';
import { chooseBotTurnCommands } from './strategy';
import { shotDurationMs } from '../timing';
import type { GameEvent } from '../../../utils/GameProtocol';
import type { GameCommand, GameMode } from '../types';

interface UseBotTurnOptions {
  enabled: boolean;
  gameMode: GameMode;
  matchState: MatchState | null;
  lastGameEvent: GameEvent | null;
  sendCommand: (command: GameCommand) => boolean;
}

export function useBotTurn({
  enabled,
  gameMode,
  matchState,
  lastGameEvent,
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

    // 상대 포탄이 터진 뒤에 움직인다
    const timer = window.setTimeout(() => {
      handledTurn.current = matchState.turn;
      console.info(`[Bot] Auto-playing P2 turn ${matchState.turn}.`);
      for (const command of chooseBotTurnCommands(matchState)) {
        if (!sendCommand(command)) break;
      }
    }, shotDurationMs(lastGameEvent) + 200);
    return () => window.clearTimeout(timer);
  }, [enabled, gameMode, lastGameEvent, matchState, sendCommand]);
}
