import type { MatchState, PlayerGameState } from '../../../utils/GameProtocol';
import type { GameCommand } from '../types';

const WIDTH = 640;
const WATER_Y = 452;
const TANK_HALF_WIDTH = 12;
const TANK_HEIGHT = 16;
const MUZZLE_OFFSET = TANK_HALF_WIDTH + 2;
const BLAST_RADIUS = 48;
const MAX_DAMAGE = 40;
const GRAVITY = 0.8;
const BASE_SPEED = 8;
const SPEED_PER_POWER = 0.12;
const MAX_POWER = 100;
const MAX_PROJECTILE_FRAMES = 120;
const COARSE_ANGLE_STEP = 3;
const COARSE_POWER_STEP = 5;

interface ShotResult {
  targetDamage: number;
  selfDamage: number;
}

interface ShotCandidate extends ShotResult {
  angle: number;
  power: number;
  score: number;
}

export function chooseBotTurnCommands(state: MatchState): GameCommand[] {
  const shooter = state.players.P2;
  const target = state.players.P1;
  const coarseBest = findBestCandidate(state, shooter, target);
  const best = refineCandidate(state, shooter, target, coarseBest);
  const commands: GameCommand[] = [];

  if (shooter.angle !== best.angle) {
    commands.push({
      action: 'aim',
      delta: best.angle - shooter.angle,
    });
  }
  if (shooter.power !== best.power) {
    commands.push({
      action: 'power',
      delta: best.power - shooter.power,
    });
  }
  commands.push({ action: 'fire' });

  return commands;
}

function findBestCandidate(
  state: MatchState,
  shooter: PlayerGameState,
  target: PlayerGameState
): ShotCandidate {
  let best: ShotCandidate | null = null;

  for (let angle = -45; angle <= 90; angle += COARSE_ANGLE_STEP) {
    for (let power = 0; power <= MAX_POWER; power += COARSE_POWER_STEP) {
      best = selectBetterCandidate(
        best,
        evaluateCandidate(state, shooter, target, angle, power)
      );
    }
  }

  if (!best) throw new Error('Bot could not evaluate any shot candidates.');
  return best;
}

function refineCandidate(
  state: MatchState,
  shooter: PlayerGameState,
  target: PlayerGameState,
  coarseBest: ShotCandidate
): ShotCandidate {
  let best = coarseBest;
  const minAngle = Math.max(-45, coarseBest.angle - 2);
  const maxAngle = Math.min(90, coarseBest.angle + 2);
  const minPower = Math.max(0, coarseBest.power - 4);
  const maxPower = Math.min(MAX_POWER, coarseBest.power + 4);

  for (let angle = minAngle; angle <= maxAngle; angle++) {
    for (let power = minPower; power <= maxPower; power++) {
      best = selectBetterCandidate(
        best,
        evaluateCandidate(state, shooter, target, angle, power)
      );
    }
  }

  return best;
}

function selectBetterCandidate(
  current: ShotCandidate | null,
  candidate: ShotCandidate
): ShotCandidate {
  if (!current) return candidate;
  if (candidate.score !== current.score) {
    return candidate.score > current.score ? candidate : current;
  }
  if (candidate.targetDamage !== current.targetDamage) {
    return candidate.targetDamage > current.targetDamage ? candidate : current;
  }
  if (candidate.selfDamage !== current.selfDamage) {
    return candidate.selfDamage < current.selfDamage ? candidate : current;
  }

  const candidateAngleDistance = Math.abs(candidate.angle - 45);
  const currentAngleDistance = Math.abs(current.angle - 45);
  if (candidateAngleDistance !== currentAngleDistance) {
    return candidateAngleDistance < currentAngleDistance ? candidate : current;
  }
  return candidate.power < current.power ? candidate : current;
}

function evaluateCandidate(
  state: MatchState,
  shooter: PlayerGameState,
  target: PlayerGameState,
  angle: number,
  power: number
): ShotCandidate {
  const result = simulateShot(state, shooter, target, angle, power);
  return {
    angle,
    power,
    ...result,
    score: result.targetDamage - result.selfDamage * 1.25,
  };
}

function simulateShot(
  state: MatchState,
  shooter: PlayerGameState,
  target: PlayerGameState,
  angle: number,
  power: number
): ShotResult {
  const facing = shooter.facing;
  const radians = (angle * Math.PI) / 180;
  const speed = BASE_SPEED + SPEED_PER_POWER * power;
  const velocityX = speed * Math.cos(radians) * facing;
  let velocityY = -speed * Math.sin(radians);
  let x = shooter.x + facing * MUZZLE_OFFSET;
  let y = shooter.y + 4;

  for (let frame = 0; frame < MAX_PROJECTILE_FRAMES; frame++) {
    x += velocityX;
    y += velocityY;
    velocityY += GRAVITY;

    if (x < 0 || x >= WIDTH || y >= WATER_Y) {
      return { targetDamage: 0, selfDamage: 0 };
    }

    const terrainX = Math.max(0, Math.min(WIDTH - 1, Math.round(x)));
    const impact = isDirectHit(x, y, target)
      ? [Math.round(x), Math.round(y)] as const
      : isSolid(state.terrain[terrainX], y)
        ? [Math.round(x), Math.round(y)] as const
        : null;

    if (impact) {
      const directHit = isDirectHit(x, y, target);
      return {
        targetDamage: directHit
          ? MAX_DAMAGE
          : blastDamage(target, impact[0], impact[1]),
        selfDamage: blastDamage(shooter, impact[0], impact[1]),
      };
    }
  }

  return { targetDamage: 0, selfDamage: 0 };
}

function isSolid(column: number[], y: number): boolean {
  for (let i = 0; i < column.length; i += 2) {
    if (y >= column[i] && y < column[i + 1]) return true;
  }
  return false;
}

function isDirectHit(
  x: number,
  y: number,
  target: PlayerGameState
): boolean {
  return (
    x >= target.x - TANK_HALF_WIDTH &&
    x <= target.x + TANK_HALF_WIDTH &&
    y >= target.y &&
    y <= target.y + TANK_HEIGHT
  );
}

function blastDamage(
  player: PlayerGameState,
  impactX: number,
  impactY: number
): number {
  const distance = Math.hypot(
    player.x - impactX,
    player.y + TANK_HEIGHT / 2 - impactY
  );
  if (distance >= BLAST_RADIUS) return 0;
  return Math.trunc(MAX_DAMAGE * (1 - distance / BLAST_RADIUS));
}
