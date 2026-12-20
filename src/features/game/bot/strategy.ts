import type { MatchState, PlayerGameState } from '../../../utils/GameProtocol';
import type { BotDifficulty, GameCommand } from '../types';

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

// 난이도별 실수 정도
//  - angleError / powerError: 가장 좋은 샷에서 벗어나는 정도 (표준편차)
//  - wildChance: 아예 엉뚱하게 쏘는 확률
//  - useItems: 아이템 사용 여부
export const BOT_DIFFICULTY_SETTINGS: Record<
  BotDifficulty,
  { angleError: number; powerError: number; wildChance: number; useItems: boolean }
> = {
  easy: { angleError: 8, powerError: 12, wildChance: 0.3, useItems: false },
  normal: { angleError: 3, powerError: 5, wildChance: 0.1, useItems: true },
  hard: { angleError: 0, powerError: 0, wildChance: 0, useItems: true },
};

export const BOT_DIFFICULTY_LABELS: Record<BotDifficulty, string> = {
  easy: '쉬움',
  normal: '보통',
  hard: '어려움',
};

// 평균 0, 표준편차 1인 난수 (Box-Muller)
function gaussian(random: () => number): number {
  const u = Math.max(random(), 1e-9);
  const v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

// 봇이 쓸 아이템 명령 (먼저 먹은 것부터만 쓸 수 있으므로 앞에서부터 판단)
function chooseItemCommands(shooter: PlayerGameState): GameCommand[] {
  const commands: GameCommand[] = [];
  let hp = shooter.hp;
  for (const item of shooter.items ?? []) {
    if (item === 'heal' && hp > 60) break; // 체력이 많으면 힐은 아껴 둔다
    commands.push({ action: 'item' });
    if (item === 'heal') hp = Math.min(100, hp + 40);
  }
  return commands;
}

export function chooseBotTurnCommands(
  state: MatchState,
  difficulty: BotDifficulty = 'hard',
  random: () => number = Math.random
): GameCommand[] {
  const shooter = state.players.P2;
  const target = state.players.P1;
  const settings = BOT_DIFFICULTY_SETTINGS[difficulty];
  const coarseBest = findBestCandidate(state, shooter, target);
  const exact = refineCandidate(state, shooter, target, coarseBest);
  const best = { angle: exact.angle, power: exact.power };

  if (random() < settings.wildChance) {
    best.angle = Math.round(15 + random() * 60);
    best.power = Math.round(40 + random() * 60);
  } else {
    best.angle = Math.round(best.angle + gaussian(random) * settings.angleError);
    best.power = Math.round(best.power + gaussian(random) * settings.powerError);
  }
  best.angle = clamp(best.angle, -45, 90);
  best.power = clamp(best.power, 0, MAX_POWER);

  const commands: GameCommand[] = settings.useItems ? chooseItemCommands(shooter) : [];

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
    // 보드(game_engine.py)와 똑같이 한 프레임을 잘게 나눠 검사한다.
    // 나누지 않으면 얇은 공중 섬을 뚫고 지나간다고 잘못 계산해서 빗나갔다.
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(velocityX), Math.abs(velocityY)) / 2));
    for (let step = 1; step <= steps; step++) {
      const pointX = x + (velocityX * step) / steps;
      const pointY = y + (velocityY * step) / steps;
      const roundedX = Math.round(pointX);
      if (roundedX < 0 || roundedX >= WIDTH || pointY >= WATER_Y) {
        return { targetDamage: 0, selfDamage: 0 };
      }
      const impact = [roundedX, Math.round(pointY)] as const;
      if (isDirectHit(pointX, pointY, target)) {
        return {
          targetDamage: MAX_DAMAGE,
          selfDamage: blastDamage(shooter, impact[0], impact[1]),
        };
      }
      if (isSolid(state.terrain[roundedX], pointY)) {
        return {
          targetDamage: blastDamage(target, impact[0], impact[1]),
          selfDamage: blastDamage(shooter, impact[0], impact[1]),
        };
      }
    }
    x += velocityX;
    y += velocityY;
    velocityY += GRAVITY;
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
