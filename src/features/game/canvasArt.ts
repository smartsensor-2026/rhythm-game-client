// 전장 그림: 하늘 배경, 지형, 탱크, 폭발 효과, 떠오르는 글자
// GameCanvas.tsx의 그리기 루프에서 매 프레임 호출한다.
import type { PlayerGameState as PlayerState, PlayerId, ShotResolvedEvent } from '../../utils/GameProtocol';

export const ART = {
  width: 640,
  height: 480,
  tankWidth: 24,
  tankHeight: 16,
  blastRadius: 48,
  waterY: 452,
} as const;

type Ctx = CanvasRenderingContext2D;

// 매번 같은 값이 나오는 난수 (별·풀 위치가 프레임마다 바뀌지 않게)
function seeded(n: number): number {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

// ===== 4. 하늘 배경 =====
let backgroundCache: HTMLCanvasElement | null = null;

function drawRidge(g: Ctx, base: number, amp: number, seed: number, color: string) {
  g.beginPath();
  g.moveTo(0, ART.height);
  for (let x = 0; x <= ART.width; x += 4) {
    const wave =
      0.55 * Math.sin(x / 97 + seed) +
      0.3 * Math.sin(x / 43 + seed * 2.1) +
      0.15 * Math.sin(x / 17 + seed * 3.7);
    g.lineTo(x, base - amp * (0.5 + 0.5 * wave));
  }
  g.lineTo(ART.width, ART.height);
  g.closePath();
  g.fillStyle = color;
  g.fill();
}

// 움직이지 않는 부분(하늘색, 별, 달, 먼 산)은 한 번만 그려 두고 재사용한다
function getBackground(): HTMLCanvasElement | null {
  if (backgroundCache) return backgroundCache;
  const canvas = document.createElement('canvas');
  canvas.width = ART.width * 2; // 선명하게 2배로 그려 둔다
  canvas.height = ART.height * 2;
  const g = canvas.getContext('2d');
  if (!g) return null;
  g.scale(2, 2);

  const sky = g.createLinearGradient(0, 0, 0, ART.height);
  sky.addColorStop(0, '#060a1c');
  sky.addColorStop(0.45, '#14214a');
  sky.addColorStop(0.78, '#352a5c');
  sky.addColorStop(1, '#5a3358');
  g.fillStyle = sky;
  g.fillRect(0, 0, ART.width, ART.height);

  for (let i = 0; i < 80; i += 1) {
    const x = seeded(i) * ART.width;
    const y = seeded(i + 100) * ART.height * 0.55;
    const big = seeded(i + 200) < 0.12;
    g.globalAlpha = 0.35 + 0.6 * seeded(i + 300);
    g.fillStyle = '#e2e8f0';
    g.fillRect(x, y, big ? 2 : 1, big ? 2 : 1);
  }
  g.globalAlpha = 1;

  const moonX = 548;
  const moonY = 78;
  const glow = g.createRadialGradient(moonX, moonY, 10, moonX, moonY, 60);
  glow.addColorStop(0, 'rgba(226, 232, 240, 0.35)');
  glow.addColorStop(1, 'rgba(226, 232, 240, 0)');
  g.fillStyle = glow;
  g.fillRect(moonX - 60, moonY - 60, 120, 120);
  g.beginPath();
  g.arc(moonX, moonY, 17, 0, Math.PI * 2);
  g.fillStyle = '#f1f5f9';
  g.fill();
  g.beginPath(); // 초승달처럼 보이게 한쪽을 가린다
  g.arc(moonX + 7, moonY - 4, 15, 0, Math.PI * 2);
  g.fillStyle = 'rgba(20, 33, 74, 0.55)';
  g.fill();

  drawRidge(g, 300, 90, 1.3, '#1c1a45');
  drawRidge(g, 350, 70, 4.2, '#272152');
  backgroundCache = canvas;
  return canvas;
}

const CLOUDS = [
  { y: 96, speed: 0.006, scale: 1, offset: 40 },
  { y: 150, speed: 0.0042, scale: 0.75, offset: 300 },
  { y: 62, speed: 0.0085, scale: 0.6, offset: 520 },
] as const;

function drawClouds(ctx: Ctx, now: number) {
  const span = ART.width + 180;
  ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
  CLOUDS.forEach((cloud) => {
    const x = ((cloud.offset + now * cloud.speed) % span) - 90;
    const s = cloud.scale;
    ctx.beginPath();
    ctx.ellipse(x, cloud.y, 46 * s, 13 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(x - 26 * s, cloud.y + 4 * s, 26 * s, 9 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 22 * s, cloud.y - 7 * s, 28 * s, 12 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  });
}

export function drawBackground(ctx: Ctx, now: number) {
  const background = getBackground();
  if (background) {
    ctx.drawImage(background, 0, 0, ART.width, ART.height);
  } else {
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, ART.width, ART.height);
  }
  drawClouds(ctx, now);
}

// ===== 지형과 물 =====
export function drawTerrain(ctx: Ctx, terrain: number[][]) {
  const soil = ctx.createLinearGradient(0, 220, 0, ART.height);
  soil.addColorStop(0, '#9a6532');
  soil.addColorStop(1, '#4a2c14');
  terrain.forEach((column, x) => {
    for (let i = 0; i < column.length; i += 2) {
      const top = column[i];
      const bottom = column[i + 1];
      const height = bottom - top;
      ctx.fillStyle = soil;
      ctx.fillRect(x, top, 1, height);
      if (bottom < ART.waterY && height > 6) {
        ctx.fillStyle = '#2b1a0c'; // 떠 있는 섬의 아랫면 그림자
        ctx.fillRect(x, bottom - 2, 1, 2);
      }
      ctx.fillStyle = '#4ade80'; // 윗면 잔디
      ctx.fillRect(x, top, 1, Math.min(3, height));
      if (height > 4) {
        ctx.fillStyle = '#15803d';
        ctx.fillRect(x, top + 3, 1, 1);
      }
      if (seeded(x * 3 + i) < 0.28) {
        ctx.fillStyle = '#86efac'; // 풀잎
        ctx.fillRect(x, top - (seeded(x + 7) < 0.5 ? 2 : 3), 1, 3);
      }
    }
  });
}

export function drawWater(ctx: Ctx) {
  const water = ctx.createLinearGradient(0, ART.waterY, 0, ART.height);
  water.addColorStop(0, 'rgba(59, 130, 246, 0.8)');
  water.addColorStop(1, 'rgba(30, 58, 138, 0.95)');
  ctx.fillStyle = water;
  ctx.fillRect(0, ART.waterY, ART.width, ART.height - ART.waterY);
  ctx.fillStyle = 'rgba(191, 219, 254, 0.55)';
  ctx.fillRect(0, ART.waterY, ART.width, 1);
}

// ===== 1. 탱크 =====
const TEAM: Record<PlayerId, { body: string; dark: string; light: string }> = {
  P1: { body: '#38bdf8', dark: '#0369a1', light: '#bae6fd' },
  P2: { body: '#f87171', dark: '#b91c1c', light: '#fecaca' },
};

function groundAt(column: number[] | undefined, fromY: number): number | null {
  if (!column) return null;
  for (let i = 0; i < column.length; i += 2) {
    if (column[i + 1] > fromY) return Math.max(column[i], fromY);
  }
  return null;
}

// 탱크 아래 땅의 기울기 (라디안). 공중이거나 땅이 없으면 0
export function terrainTilt(terrain: number[][], x: number, footY: number): number {
  const at = (dx: number) => {
    const column = Math.max(0, Math.min(terrain.length - 1, Math.round(x + dx)));
    return groundAt(terrain[column], Math.max(0, Math.round(footY - 8)));
  };
  const left = at(-9);
  const right = at(9);
  if (left === null || right === null) return 0;
  if (Math.abs(left - footY) > 10 || Math.abs(right - footY) > 10) return 0;
  return Math.max(-0.45, Math.min(0.45, Math.atan2(right - left, 18)));
}

function roundedRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const TURRET_Y = 11; // 발밑에서 포탑 중심까지 높이 (포탄이 나가는 높이와 맞춤)

export function drawTank(ctx: Ctx, id: PlayerId, player: PlayerState, tilt: number) {
  const team = TEAM[id];
  const footY = player.y + ART.tankHeight;
  const facing = player.facing;

  // 포신: 조준 각도는 땅 기울기와 상관없는 실제 각도
  const pivotX = player.x + TURRET_Y * Math.sin(tilt);
  const pivotY = footY - TURRET_Y * Math.cos(tilt);
  const radians = (player.angle * Math.PI) / 180;
  const dirX = facing * Math.cos(radians);
  const dirY = -Math.sin(radians);
  const tipX = pivotX + dirX * 17;
  const tipY = pivotY + dirY * 17;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(pivotX + dirX * 3, pivotY + dirY * 3);
  ctx.lineTo(tipX, tipY);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = player.boost ? 7 : 6;
  ctx.stroke();
  if (player.boost) {
    ctx.shadowColor = '#f97316';
    ctx.shadowBlur = 10;
  }
  ctx.strokeStyle = player.boost ? '#fb923c' : '#e2e8f0';
  ctx.lineWidth = player.boost ? 4 : 3.5;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.lineCap = 'butt';

  // 몸통은 땅 기울기만큼 돌려서 그린다
  ctx.save();
  ctx.translate(player.x, footY);
  ctx.rotate(tilt);

  // 안테나 (포신 반대쪽)
  ctx.beginPath();
  ctx.moveTo(-facing * 6, -13);
  ctx.lineTo(-facing * 9, -23);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = team.light;
  ctx.fillRect(-facing * 9 - 1, -25, 2, 2);

  // 포탑
  ctx.beginPath();
  ctx.arc(0, -TURRET_Y, 6.5, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = team.dark;
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = team.light;
  ctx.fillRect(-2, -TURRET_Y - 5, 4, 2); // 해치

  // 차체
  ctx.beginPath();
  ctx.moveTo(-12, -6);
  ctx.lineTo(-9, -TURRET_Y);
  ctx.lineTo(9, -TURRET_Y);
  ctx.lineTo(12, -6);
  ctx.closePath();
  const hull = ctx.createLinearGradient(0, -TURRET_Y, 0, -6);
  hull.addColorStop(0, team.light);
  hull.addColorStop(0.35, team.body);
  hull.addColorStop(1, team.dark);
  ctx.fillStyle = hull;
  ctx.fill();
  ctx.stroke();

  // 궤도와 바퀴
  roundedRect(ctx, -12.5, -6.5, 25, 6.5, 3.2);
  ctx.fillStyle = '#1f2937';
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#64748b';
  [-8.5, -3, 3, 8.5].forEach((wheelX) => {
    ctx.beginPath();
    ctx.arc(wheelX, -3.2, 2.1, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();
}

export function drawShield(ctx: Ctx, player: PlayerState, now: number) {
  const centerY = player.y + ART.tankHeight - 9;
  const pulse = 0.55 + 0.25 * Math.sin(now / 180);
  ctx.beginPath();
  ctx.arc(player.x, centerY, 22, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(56, 189, 248, ${pulse})`;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
  ctx.fill();
}

export function drawHpBar(ctx: Ctx, player: PlayerState) {
  const barWidth = 30;
  const barY = player.y - 16;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.fillRect(player.x - barWidth / 2 - 1, barY - 1, barWidth + 2, 6);
  ctx.fillStyle = player.hp > 60 ? '#22c55e' : player.hp > 30 ? '#eab308' : '#ef4444';
  ctx.fillRect(player.x - barWidth / 2, barY, (barWidth * player.hp) / 100, 4);
}

// ===== 날아가는 포탄 =====
export function drawShell(ctx: Ctx, trace: [number, number][], frame: number) {
  const index = Math.floor(frame);
  const [x0, y0] = trace[index];
  const [x1, y1] = trace[index + 1];
  const t = frame - index;
  const x = x0 + (x1 - x0) * t;
  const y = y0 + (y1 - y0) * t;

  // 연기 꼬리: 지나온 길을 따라 점점 흐려진다
  const tail = trace.slice(Math.max(0, index - 14), index + 1);
  tail.forEach(([tx, ty], i) => {
    const fade = (i + 1) / tail.length;
    ctx.beginPath();
    ctx.arc(tx, ty, 1.5 + 2.5 * (1 - fade), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(203, 213, 225, ${0.35 * fade})`;
    ctx.fill();
  });
  ctx.beginPath();
  tail.slice(-6).forEach(([tx, ty], i) => (i === 0 ? ctx.moveTo(tx, ty) : ctx.lineTo(tx, ty)));
  ctx.lineTo(x, y);
  ctx.strokeStyle = 'rgba(253, 224, 71, 0.7)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.shadowColor = '#facc15';
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.arc(x, y, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = '#fef08a';
  ctx.fill();
  ctx.shadowBlur = 0;
}

// ===== 2. 폭발 =====
interface Particle {
  x: number;
  y: number;
  vx: number; // px/ms
  vy: number;
  gravity: number; // px/ms²
  born: number;
  life: number;
  size: number;
  grow: number; // 수명이 끝날 때 크기 배율
  color: string;
  kind: 'spark' | 'chunk' | 'smoke';
}

interface Blast {
  x: number;
  y: number;
  start: number;
  scale: number;
  water: boolean;
}

interface Shake {
  start: number;
  strength: number;
}

const SPARK_COLORS = ['#fef3c7', '#fde047', '#fb923c', '#f97316'] as const;
const DIRT_COLORS = ['#9a6532', '#6b4220', '#4a2c14', '#4ade80'] as const;
const WATER_COLORS = ['#dbeafe', '#93c5fd', '#60a5fa'] as const;
const BLAST_MS = 450;
const SHAKE_MS = 380;

export class EffectLayer {
  private particles: Particle[] = [];
  private blasts: Blast[] = [];
  private texts: FloatText[] = [];
  private shake: Shake | null = null;
  private readonly calm: boolean;

  constructor() {
    // 움직임 줄이기 설정을 켠 사람에게는 화면 흔들림을 끈다
    this.calm =
      typeof window !== 'undefined' &&
      !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  explode(event: ShotResolvedEvent, now: number) {
    if (!event.impact) return;
    const [x, y] = event.impact;
    const water = y >= ART.waterY - 2;
    const direct = event.impact_type === 'P1' || event.impact_type === 'P2';
    const scale = event.boosted ? 1.3 : 1;
    this.blasts.push({ x, y, start: now, scale, water });

    const sparkCount = Math.round((water ? 26 : 24) * scale);
    for (let i = 0; i < sparkCount; i += 1) {
      const angle = rand(-Math.PI * 0.95, -Math.PI * 0.05);
      const speed = rand(0.08, 0.34) * scale;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed * (water ? 1.5 : 1),
        gravity: water ? 0.0011 : 0.0007,
        born: now,
        life: rand(380, 760),
        size: rand(1.2, 2.8),
        grow: 0.4,
        color: pick(water ? WATER_COLORS : SPARK_COLORS),
        kind: 'spark',
      });
    }
    if (!water) {
      for (let i = 0; i < 14; i += 1) {
        const angle = rand(-Math.PI * 0.9, -Math.PI * 0.1);
        const speed = rand(0.1, 0.3) * scale;
        this.particles.push({
          x: x + rand(-6, 6),
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          gravity: 0.0009,
          born: now,
          life: rand(700, 1100),
          size: rand(2, 4),
          grow: 1,
          color: pick(DIRT_COLORS),
          kind: 'chunk',
        });
      }
    }
    for (let i = 0; i < (water ? 4 : 8); i += 1) {
      this.particles.push({
        x: x + rand(-14, 14) * scale,
        y: y - rand(0, 10),
        vx: rand(-0.012, 0.012),
        vy: rand(-0.035, -0.014),
        gravity: 0,
        born: now + rand(60, 200),
        life: rand(1200, 1900),
        size: rand(7, 12) * scale,
        grow: 2.6,
        color: water ? '203, 213, 225' : '100, 116, 139',
        kind: 'smoke',
      });
    }

    const hurt = event.damage.P1 > 0 || event.damage.P2 > 0;
    if (!this.calm) {
      this.shake = {
        start: now,
        strength: (direct ? 6 : hurt ? 4 : 2.5) * scale,
      };
    }
  }

  // 화면 흔들림 (그리기 전에 이만큼 옮긴다)
  shakeOffset(now: number): [number, number] {
    if (!this.shake) return [0, 0];
    const progress = (now - this.shake.start) / SHAKE_MS;
    if (progress >= 1) {
      this.shake = null;
      return [0, 0];
    }
    const amount = this.shake.strength * (1 - progress) * (1 - progress);
    return [rand(-amount, amount), rand(-amount, amount)];
  }

  addText(text: FloatText) {
    this.texts.push(text);
  }

  draw(ctx: Ctx, now: number, anchor: (id: PlayerId) => [number, number]) {
    this.blasts = this.blasts.filter((blast) => now - blast.start < BLAST_MS);
    this.blasts.forEach((blast) => drawBlast(ctx, blast, now));

    this.particles = this.particles.filter((p) => now - p.born < p.life);
    this.particles.forEach((p) => {
      const age = now - p.born;
      if (age < 0) return;
      const progress = age / p.life;
      const x = p.x + p.vx * age;
      const y = p.y + p.vy * age + 0.5 * p.gravity * age * age;
      if (y > ART.height + 10) return;
      const size = p.size * (1 + (p.grow - 1) * progress);
      if (p.kind === 'smoke') {
        ctx.beginPath();
        ctx.arc(x, y, size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${p.color}, ${0.32 * (1 - progress)})`;
        ctx.fill();
      } else if (p.kind === 'chunk') {
        ctx.globalAlpha = 1 - progress * progress;
        ctx.fillStyle = p.color;
        ctx.fillRect(x - size / 2, y - size / 2, size, size);
        ctx.globalAlpha = 1;
      } else {
        ctx.globalAlpha = 1 - progress;
        ctx.beginPath();
        ctx.arc(x, y, size, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    });

    this.texts = this.texts.filter((text) => now - text.start < text.life);
    this.texts.forEach((text) => drawFloatText(ctx, text, now, anchor));
  }
}

function drawBlast(ctx: Ctx, blast: Blast, now: number) {
  const age = (now - blast.start) / BLAST_MS;
  const radius = ART.blastRadius * blast.scale;

  // 처음 0.1초 번쩍임
  const flash = 1 - (now - blast.start) / 90;
  if (flash > 0 && !blast.water) {
    ctx.beginPath();
    ctx.arc(blast.x, blast.y, radius * 0.55, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 255, 255, ${0.85 * flash})`;
    ctx.fill();
  }

  // 퍼지는 충격파 고리
  ctx.beginPath();
  ctx.arc(blast.x, blast.y, radius * (0.4 + 0.9 * age), 0, Math.PI * 2);
  ctx.strokeStyle = blast.water
    ? `rgba(191, 219, 254, ${0.6 * (1 - age)})`
    : `rgba(254, 215, 170, ${0.5 * (1 - age)})`;
  ctx.lineWidth = 2;
  ctx.stroke();

  if (blast.water) return;

  // 불덩어리: 가운데는 밝은 노랑, 바깥은 주황
  const fire = radius * (0.3 + 0.7 * age);
  const alpha = 1 - age;
  const gradient = ctx.createRadialGradient(blast.x, blast.y, 0, blast.x, blast.y, fire);
  gradient.addColorStop(0, `rgba(254, 243, 199, ${alpha})`);
  gradient.addColorStop(0.35, `rgba(253, 186, 116, ${alpha})`);
  gradient.addColorStop(0.75, `rgba(234, 88, 12, ${0.75 * alpha})`);
  gradient.addColorStop(1, 'rgba(234, 88, 12, 0)');
  ctx.beginPath();
  ctx.arc(blast.x, blast.y, fire, 0, Math.PI * 2);
  ctx.fillStyle = gradient;
  ctx.fill();
}

// ===== 3. 데미지 숫자 =====
export interface FloatText {
  text: string;
  color: string;
  size: number;
  start: number;
  life: number;
  at: PlayerId | [number, number];
}

function drawFloatText(
  ctx: Ctx,
  text: FloatText,
  now: number,
  anchor: (id: PlayerId) => [number, number]
) {
  const progress = (now - text.start) / text.life;
  if (progress < 0) return;
  const [baseX, baseY] = typeof text.at === 'string' ? anchor(text.at) : text.at;
  const rise = 30 * (1 - (1 - progress) * (1 - progress));
  const pop = progress < 0.12 ? 0.6 + (progress / 0.12) * 0.55 : Math.max(1, 1.15 - (progress - 0.12));
  const alpha = progress < 0.7 ? 1 : (1 - progress) / 0.3;
  ctx.save();
  ctx.globalAlpha = Math.max(0, alpha);
  ctx.font = `900 ${Math.round(text.size * pop)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.strokeText(text.text, baseX, baseY - rise);
  ctx.fillStyle = text.color;
  ctx.fillText(text.text, baseX, baseY - rise);
  ctx.restore();
}

// 포탄이 터지는 순간 띄울 글자들
export function shotTexts(event: ShotResolvedEvent, now: number): FloatText[] {
  const texts: FloatText[] = [];
  const shielded = event.shielded ?? [];
  (['P1', 'P2'] as const).forEach((id) => {
    const damage = event.damage[id];
    if (shielded.includes(id)) {
      texts.push({ text: '막음!', color: '#7dd3fc', size: 17, start: now, life: 1300, at: id });
    } else if (damage > 0) {
      texts.push({
        text: event.boosted ? `-${damage}!` : `-${damage}`,
        color: event.boosted ? '#fb923c' : '#f87171',
        size: event.boosted ? 26 : 21,
        start: now,
        life: 1400,
        at: id,
      });
    }
  });
  if (texts.length === 0 && event.impact) {
    texts.push({
      text: '빗나감',
      color: '#cbd5e1',
      size: 14,
      start: now,
      life: 1000,
      at: [event.impact[0], event.impact[1] - 18],
    });
  }
  return texts;
}
