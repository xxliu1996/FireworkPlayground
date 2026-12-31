import type { RGB, SparkStyle } from '../render/SparkSystem';
import { onSphere, pick, rand, range } from '../core/random';
import type { P3, World } from './world';

export const RED: RGB = [5, 0.45, 0.3], GOLD: RGB = [4.6, 2.3, 0.55], GREEN: RGB = [0.5, 4, 0.9],
  BLUE: RGB = [0.5, 1.1, 5.5], PURPLE: RGB = [3.2, 0.6, 5], SILVER: RGB = [3.6, 3.7, 4.2], PINK: RGB = [5, 1, 2.4], CYAN: RGB = [0.5, 3.4, 4];
const COLORS = [RED, GOLD, GREEN, BLUE, PURPLE, PINK, CYAN];
const EMBER: RGB = [1.6, 0.42, 0.06];

export type BurstKind = 'peony' | 'chrysanthemum' | 'willow' | 'ring' | 'crackle' | 'palm';
export const BURSTS: BurstKind[] = ['peony', 'chrysanthemum', 'willow', 'ring', 'crackle', 'palm'];

const ember = (from: RGB, life: number): SparkStyle =>
  ({ life, drag: 1.6, size: 0.05, trail: 0.03, grav: 0.18, flicker: 0.65, from, to: EMBER });

/** 高空绽放。scale 1 约为半径 10 米 */
export function burst(w: World, p: P3, kind: BurstKind = pick(BURSTS), scale = 1, volume = 1) {
  const c = pick(COLORS);
  let c2 = pick(COLORS);
  if (c2 === c) c2 = SILVER;
  const star = (o: Partial<SparkStyle>): SparkStyle =>
    ({ life: 1.9, drag: 2.1, size: 0.16, trail: 0.15, grav: 0.35, flicker: 0, from: c, to: c2, ...o });
  const shell = (n: number, speed: number, s: SparkStyle, each?: (v: [number, number, number], life: number) => void) => {
    for (let i = 0; i < n; i++) {
      const d = onSphere(), sp = speed * scale * range(0.92, 1.05);
      const v: [number, number, number] = [d[0] * sp, d[1] * sp, d[2] * sp];
      const life = w.sparks.emit(p, v[0], v[1], v[2], s, 0, range(0.82, 1.08), Math.sqrt(scale));
      each?.(v, life);
    }
  };

  switch (kind) {
    case 'peony':
      shell(270, 23, star({}));
      shell(90, 11, star({ from: SILVER, to: c2, life: 1.5 }));
      break;
    case 'chrysanthemum': {
      const s = star({ trail: 0.34, life: 2.1, size: 0.11, to: GOLD });
      shell(210, 24, s, (v, l) => w.sparks.embers(p, ...v, s, ember(c, 0.45), 7, l));
      break;
    }
    case 'willow': {
      const s = star({ from: GOLD, to: [2.6, 1, 0.2], life: 3.6, drag: 1.25, grav: 0.55, trail: 0.3, size: 0.1 });
      shell(110, 14, s, (v, l) => w.sparks.embers(p, ...v, s, ember([3, 1.3, 0.25], 1), 26, l));
      break;
    }
    case 'ring': {
      const a = onSphere(), n = Math.hypot(a[0], a[2]) || 1;
      const u = [a[2] / n, 0, -a[0] / n] as const;
      const v = [a[1] * u[2], a[2] * u[0] - a[0] * u[2], -a[1] * u[0]] as const;
      for (let i = 0; i < 90; i++) {
        const t = (i / 90) * Math.PI * 2, s = 25 * scale, x = Math.cos(t) * s, y = Math.sin(t) * s;
        w.sparks.emit(p, u[0] * x + v[0] * y, v[1] * y, u[2] * x + v[2] * y, star({ to: c }), 0, 1, Math.sqrt(scale));
      }
      shell(120, 11, star({ from: c2, to: c2 }));
      break;
    }
    case 'crackle': {
      const s = star({ from: GOLD, to: SILVER, life: 1.5, trail: 0.2 });
      const spark = ember(SILVER, 0.28);
      shell(170, 21, s, (v, l) => {
        const q = { x: p.x + (v[0] / s.drag) * 0.96, y: p.y + (v[1] / s.drag) * 0.96 - 1.6, z: p.z + (v[2] / s.drag) * 0.96 };
        const t = l * range(0.85, 1.25);
        for (let i = 0; i < 6; i++) { const d = onSphere(); w.sparks.emit(q, d[0] * 4, d[1] * 4, d[2] * 4, { ...spark, size: 0.08 }, t); }
      });
      w.after(1.25, () => w.sound.play('crackle', p, { gain: 1.3 * volume }));
      break;
    }
    case 'palm': {
      const s = star({ from: GOLD, to: c2, life: 2.5, drag: 1.3, size: 0.2, trail: 0.3, grav: 0.6 });
      shell(26, 15, s, (v, l) => w.sparks.embers(p, ...v, s, { ...ember(GOLD, 0.8), size: 0.08 }, 60, l));
      break;
    }
  }
  w.sparks.emit(p, 0, 0, 0, { life: 0.14, drag: 1, size: 2.2 * scale, trail: 0, grav: 0, flicker: 0, from: [5, 4.6, 4], to: c });
  w.lights.flash(w.time, p, c, 360 * scale, 2.6, true);
  for (let i = 0; i < 5; i++) w.smoke.puff({ x: p.x + range(-2, 2), y: p.y + range(-2, 2), z: p.z + range(-2, 2) }, { size: 1.5, grow: 6 * scale, life: 5, alpha: 0.06, speed: 2, up: 0 });
  w.sound.play('boom', p, { gain: 2 * volume, rate: 1.1 - 0.25 * scale, priority: volume >= 1 });
}

/** 地面小爆炸：摔炮、鞭炮单响 */
export function snap(w: World, p: P3, power = 1) {
  const s: SparkStyle = { life: 0.28, drag: 5, size: 0.014, trail: 0.03, grav: 0.8, flicker: 0.3, from: [6, 4.4, 2.2], to: [3, 0.8, 0.1], ground: true };
  const n = Math.round(16 * power);
  for (let i = 0; i < n; i++) {
    const d = onSphere(), v = range(3, 9) * Math.sqrt(power);
    w.sparks.emit(p, d[0] * v, Math.abs(d[1]) * v * 0.9 + 0.5, d[2] * v, s, 0, range(0.5, 1.2));
  }
  w.sparks.emit(p, 0, 0, 0, { life: 0.07, drag: 1, size: 0.17 * power, trail: 0, grav: 0, flicker: 0, from: [6, 5, 3.5], to: [4, 2, 0.6] });
  w.smoke.puff(p, { size: 0.06, grow: 0.55 * power, life: 2.4, alpha: 0.24 + rand() * 0.1 });
}
