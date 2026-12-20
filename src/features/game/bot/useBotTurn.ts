import { useEffect, useRef } from 'react';
import type { MatchState } from '../../../utils/GameProtocol';
import { chooseBotTurnCommands } from './strategy';
import { shotDurationMs } from '../timing';
import type { GameEvent } from '../../../utils/GameProtocol';
import type { BotDifficulty, GameCommand, GameMode } from '../types';

interface UseBotTurnOptions {
  enabled: boolean;
  gameMode: GameMode;
  difficulty: BotDifficulty;
  matchState: MatchState | null;
  lastGameEvent: GameEvent | null;
  sendCommand: (command: GameCommand) => boolean;
}

export function useBotTurn({
  enabled,
  gameMode,
  difficulty,
  matchState,
  lastGameEvent,
  sendCommand,
}: UseBotTurnOptions) {
  const handledTurn = useRef<number | null>(null);
  // 조준 명령을 보내면 상태가 바뀌어 아래 effect가 다시 실행되므로,
  // 발사 타이머는 effect 정리 함수와 따로 관리한다
  const fireTimerRef = useRef(0);
  useEffect(() => () => window.clearTimeout(fireTimerRef.current), []);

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
      console.info(`[Bot] Auto-playing P2 turn ${matchState.turn} (${difficulty}).`);
      const commands = chooseBotTurnCommands(matchState, difficulty);
      // 사람처럼 보이도록 조준한 뒤 잠깐 멈췄다가 쏜다 (어려움은 바로)
      const fireDelay = difficulty === 'hard' ? 0 : 700;
      const fire = commands.pop();
      for (const command of commands) {
        if (!sendCommand(command)) return;
      }
      if (fire) {
        window.clearTimeout(fireTimerRef.current);
        if (fireDelay) fireTimerRef.current = window.setTimeout(() => sendCommand(fire), fireDelay);
        else sendCommand(fire);
      }
    }, shotDurationMs(lastGameEvent) + 200);
    return () => window.clearTimeout(timer);
  }, [difficulty, enabled, gameMode, lastGameEvent, matchState, sendCommand]);
}
