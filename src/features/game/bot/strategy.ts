import type { MatchState } from '../../../utils/GameProtocol';
import type { GameCommand } from '../types';

const GRAVITY = 0.8;
const BASE_SPEED = 8;
const SPEED_PER_POWER = 0.12;
// These offsets mirror the tank and projectile launch geometry in the Python engine.
const TANK_HALF_WIDTH = 12;
const MUZZLE_OFFSET = 14;

export function chooseBotTurnCommands(state: MatchState): GameCommand[] {
  const shooter = state.players.P2;
  const target = state.players.P1;
  const horizontalDistance = Math.max(
    1,
    Math.abs(target.x - shooter.x) - TANK_HALF_WIDTH - MUZZLE_OFFSET
  );
  const verticalRise = shooter.y + 4 - (target.y + 8);
  const targetAngle = Math.max(
    -45,
    Math.min(
      90,
      Math.round(45 + (Math.atan2(verticalRise, horizontalDistance) * 180) / Math.PI)
    )
  );
  const angleRadians = (targetAngle * Math.PI) / 180;
  // Estimate required speed with a continuous ballistic arc.
  // Intermediate terrain is not simulated.
  const denominator =
    2 *
    Math.cos(angleRadians) ** 2 *
    (horizontalDistance * Math.tan(angleRadians) - verticalRise);
  const estimatedSpeed =
    denominator > 0
      ? Math.sqrt((GRAVITY * horizontalDistance ** 2) / denominator)
      : BASE_SPEED + SPEED_PER_POWER * 100;
  const targetPower = Math.max(
    0,
    Math.min(
      100,
      Math.round((estimatedSpeed - BASE_SPEED) / SPEED_PER_POWER)
    )
  );
  const commands: GameCommand[] = [];

  if (shooter.angle !== targetAngle) {
    commands.push({
      action: 'aim',
      delta: targetAngle - shooter.angle,
    });
  }
  if (shooter.power !== targetPower) {
    commands.push({
      action: 'power',
      delta: targetPower - shooter.power,
    });
  }
  commands.push({ action: 'fire' });

  return commands;
}
