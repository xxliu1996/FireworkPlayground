import type { RGB, SparkStyle } from '../render/SparkSystem';
import { onSphere, pick, rand, range } from '../core/random';
import { positionAt } from '../sim/ballistics';
import { groundHeight } from '../render/terrain';
import type { P3, World } from './world';

export const RED: RGB = [5, 0.45, 0.3], GOLD: RGB = [4.6, 2.3, 0.55], GREEN: RGB = [0.5, 4, 0.9],
  BLUE: RGB = [0.5, 1.1, 5.5], PURPLE: RGB = [3.2, 0.6, 5], SILVER: RGB = [3.6, 3.7, 4.2], PINK: RGB = [5, 1, 2.4], CYAN: RGB = [0.5, 3.4, 4];
const COLORS = [RED, GOLD, GREEN, BLUE, PURPLE, PINK, CYAN];
const EMBER: RGB = [1.6, 0.42, 0.06];

export type BurstKind = 'peony' | 'chrysanthemum' | 'willow' | 'strobe' | 'crackle' | 'palm' | 'crossette';
export const BURSTS: BurstKind[] = ['peony', 'chrysanthemum', 'willow', 'strobe', 'crackle', 'palm', 'crossette'];

type V3 = [number, number, number];
const ember = (from: RGB, life: number, size = 0.04): SparkStyle =>
  ({ life, drag: 1.6, size, trail: 0.05, grav: 0.18, flicker: 0.5, from, to: [Math.max(from[0] * 0.4, EMBER[0] * 0.5), from[1] * 0.3, from[2] * 0.25] });
const times = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** 高空绽放。scale 1 约为半径 10 米 */
export function burst(w: World, p: P3, kind: BurstKind = pick(BURSTS), scale = 1, volume = 1) {
  const c = pick(COLORS), big = Math.sqrt(scale);
  let c2 = pick(COLORS);
  if (c2 === c) c2 = SILVER;
  // 弹体炸开时还带着一点余速，药也不会装得绝对均匀：整朵花略偏、略扁
  const push: V3 = [range(-1.6, 1.6), range(-0.5, 1.6), range(-1.6, 1.6)], squash: V3 = [range(0.93, 1.07), range(0.93, 1.07), range(0.93, 1.07)];
  const star = (o: Partial<SparkStyle>): SparkStyle =>
    ({ life: 2.3, drag: 2.6, size: 0.1, trail: 0.2, grav: 0.4, flicker: 0, from: c, to: c, ...o });
  /** 一层星。每颗的速度、亮度、熄灭时间都不一样，才不会排成一个光滑的球壳 */
  const shell = (n: number, speed: number, s: SparkStyle, each?: (v: V3, life: number) => void, loose = 0.09) => {
    for (let i = 0; i < n; i++) {
      const d = onSphere(), slow = rand() < 0.14 ? range(0.6, 0.9) : 1, sp = speed * scale * slow * (1 + (rand() + rand() - 1) * loose * 2);
      const v: V3 = [d[0] * sp * squash[0] + push[0], d[1] * sp * squash[1] + push[1], d[2] * sp * squash[2] + push[2]];
      const lum = range(0.55, 1.25), own = { ...s, from: times(s.from, lum), to: times(s.to, lum) };
      const life = w.sparks.emit(p, v[0], v[1], v[2], own, 0, range(0.66, 1.12), big * range(0.75, 1.2));
      each?.(v, life);
    }
  };
  const at = (v: V3, s: SparkStyle, t: number) => positionAt(p, v[0], v[1], v[2], s.drag, s.grav, t);

  switch (kind) {
    case 'peony': { // 牡丹：密密一层彩星，拖着细尾，里面套一团别的颜色
      const s = star({});
      shell(330, 30, s, (v, l) => { if (rand() < 0.7) w.sparks.embers(p, ...v, s, ember(times(c, 0.8), 0.5, 0.05), 7, l); });
      shell(110, 13, star({ from: c2, to: c2, life: 1.55, trail: 0.1 }), undefined, 0.2);
      break;
    }
    case 'chrysanthemum': { // 菊花：每颗星从头到尾拉出一根金线，末端才变色
      const s = star({ trail: 0.3, life: 2.4, size: 0.09, from: GOLD, to: c });
      shell(190, 31, s, (v, l) => w.sparks.embers(p, ...v, s, ember(times(GOLD, 1.15), 0.95, 0.055), 25, l));
      break;
    }
    case 'willow': { // 垂柳：金色余烬久久不灭，顺着弧线垂下来
      const s = star({ from: GOLD, to: [2.6, 1, 0.2], life: 3.9, drag: 1.45, grav: 0.6, trail: 0.25, size: 0.085 });
      shell(130, 18, s, (v, l) => w.sparks.embers(p, ...v, s, ember([5.2, 2.5, 0.6], 1.6, 0.078), 44, l), 0.14);
      break;
    }
    case 'strobe': { // 满天星：彩星刚灭，原处亮起一片白点，忽明忽暗地飘落
      const s = star({ life: 1.2, trail: 0.18 });
      shell(280, 29, s, (v, l) => {
        const q = at(v, s, l * 0.92);
        for (let i = 0; i < 2; i++) w.sparks.emit(q, range(-2.5, 2.5), range(-2.5, 2), range(-2.5, 2.5), BLINK, l * range(0.9, 1.5), range(0.6, 1.4), big * range(0.7, 1.3));
      }, 0.22);
      w.after(1.3, () => w.sound.play('crackle', p, { gain: 0.5 * volume, rate: 0.8 }));
      break;
    }
    case 'crackle': { // 爆裂：金星飞到头，各自再炸成一小簇
      const s = star({ from: GOLD, to: [4.4, 3.4, 2.2], life: 1.5, trail: 0.24, size: 0.09 }), bit: SparkStyle = { ...ember([6, 5.6, 4.8], 0.3, 0.075), drag: 5, trail: 0.04 };
      shell(190, 28, s, (v, l) => {
        w.sparks.embers(p, ...v, s, ember(GOLD, 0.6, 0.05), 9, l);
        const q = at(v, s, l), t = l * range(1, 1.35);
        for (let i = 0; i < 9; i++) { const d = onSphere(), k = range(3, 9); w.sparks.emit(q, d[0] * k, d[1] * k, d[2] * k, bit, t, range(0.5, 1.4)); }
      }, 0.16);
      w.after(1.35, () => w.sound.play('crackle', p, { gain: 1.3 * volume }));
      break;
    }
    case 'palm': { // 椰树：十几条粗壮的金枝，中心一团彩心
      const s = star({ from: [5, 3.2, 1.3], to: GOLD, life: 2.6, drag: 1.5, size: 0.17, trail: 0.22, grav: 0.7 });
      shell(19, 19, s, (v, l) => w.sparks.embers(p, ...v, s, { ...ember([5.4, 2.7, 0.65], 1.15, 0.075), drag: 2.2 }, 190, l), 0.2);
      shell(80, 9, star({ from: c2, to: c2, life: 1.3, trail: 0.08 }), undefined, 0.25);
      break;
    }
    case 'crossette': { // 十字：每颗大星飞出去再裂成四瓣，互相交错
      const s = star({ from: [5, 4, 2.6], to: c, life: 0.95, drag: 1.9, size: 0.1, trail: 0.2 }), arm = star({ life: 1.25, drag: 2.4, size: 0.1, trail: 0.24 });
      shell(34, 24, s, (v) => {
        const t = range(0.68, 0.84), q = at(v, s, t), k = Math.exp(-s.drag * t);
        w.sparks.embers(p, ...v, s, ember(times(GOLD, 1.1), 0.7, 0.055), 28, t);
        const a = onSphere(), n = Math.hypot(...v), f = v.map((x) => x / n) as V3, cross = (x: V3, y: V3): V3 => [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
        const e0 = cross(f, a), m = Math.hypot(...e0) || 1, e = e0.map((x) => x / m) as V3, g = cross(f, e);
        for (let i = 0; i < 4; i++) {
          const th = (i / 4) * Math.PI * 2 + range(-0.12, 0.12), sp = 12 * scale * range(0.85, 1.12), u = Math.cos(th) * sp, o = Math.sin(th) * sp;
          const x = v[0] * k + e[0] * u + g[0] * o, y = v[1] * k + e[1] * u + g[1] * o, z = v[2] * k + e[2] * u + g[2] * o;
          w.sparks.emit(q, x, y, z, arm, t, range(0.8, 1.1), big);
          for (let j = 0; j < 9; j++) { const h = ((j + rand()) / 9) * 0.85; w.sparks.emit(positionAt(q, x, y, z, arm.drag, arm.grav, h), 0, 0, 0, ember(times(c, 0.9), 0.55, 0.05), t + h, range(0.5, 1.2)); }
        }
        w.sparks.emit(q, 0, 0, 0, { life: 0.09, drag: 1, size: 0.4, trail: 0, grav: 0, flicker: 0, from: [4, 3.4, 2.4], to: c }, t);
      }, 0.12);
      w.after(0.78, () => w.sound.play('crack', p, { gain: 0.6 * volume }));
      break;
    }
  }
  // 开花药：中心一瞬白热，带一小把很快熄灭的火星
  w.sparks.emit(p, 0, 0, 0, { life: 0.13, drag: 1, size: 1.9 * scale, trail: 0, grav: 0, flicker: 0, from: [5, 4.6, 4], to: times(c, 0.6) });
  for (let i = 0; i < 40; i++) { const d = onSphere(), k = range(10, 46) * scale; w.sparks.emit(p, d[0] * k, d[1] * k, d[2] * k, CORE, 0, range(0.4, 1.3)); }
  w.lights.flash(w.time, p, c, 360 * scale, 2.6, true);
  // 残烟：被自己的光染上颜色，慢慢飘散
  for (let i = 0; i < 10; i++) { const d = onSphere(), r = range(3, 10) * scale; w.smoke.puff({ x: p.x + d[0] * r, y: p.y + d[1] * r, z: p.z + d[2] * r }, { size: 1.2, grow: 6.5 * scale, life: 7, alpha: 0.05, speed: 2, up: 0 }); }
  w.sound.play('boom', p, { gain: 2 * volume, rate: 1.1 - 0.25 * scale, priority: volume >= 1 });
}
const BLINK: SparkStyle = { life: 1.9, drag: 1.2, size: 0.085, trail: 0, grav: 0.14, flicker: 1, from: [5, 4.9, 4.6], to: [4, 3.7, 3.2] };
const CORE: SparkStyle = { life: 0.3, drag: 5, size: 0.05, trail: 0.07, grav: 0.3, flicker: 0.3, from: [5, 4, 2.6], to: [3, 1.1, 0.25] };

const WHITE_HOT: RGB = [7, 6, 4.4];
const SPIKE: SparkStyle = { life: 0.13, drag: 11, size: 0.0085, trail: 0.03, grav: 0.4, flicker: 0, from: WHITE_HOT, to: [5, 1.9, 0.35], ground: true };
const CINDER: SparkStyle = { life: 0.75, drag: 2.6, size: 0.0065, trail: 0.035, grav: 0.75, flicker: 0.45, from: [5, 2.6, 0.7], to: [2, 0.32, 0.03], ground: true };
/** 被震起来的雪粉：暗淡、不发光感 */
const SNOW: SparkStyle = { life: 0.7, drag: 2.2, size: 0.012, trail: 0.015, grav: 0.9, flicker: 0, from: [0.5, 0.52, 0.6], to: [0.16, 0.18, 0.25], ground: true };

/** 一颗炮仗炸开：白热核心、尖刺状火星、慢落的余烬、硝烟，离地近时溅雪 */
export function snap(w: World, p: P3, power = 1) {
  const k = Math.sqrt(power);
  w.sparks.emit(p, 0, 0, 0, { life: 0.05, drag: 1, size: 0.075 * k, trail: 0, grav: 0, flicker: 0, from: [9, 8.4, 7], to: [7, 4.6, 2] });
  w.sparks.emit(p, 0, 0, 0, { life: 0.1, drag: 1, size: 0.24 * k, trail: 0, grav: 0, flicker: 0, from: [1.6, 0.85, 0.3], to: [0.7, 0.18, 0.03] });
  for (let i = 0, n = Math.round(15 * power); i < n; i++) {
    const d = onSphere(), v = range(7, 19) * k;
    w.sparks.emit(p, d[0] * v, d[1] * v, d[2] * v, SPIKE, 0, range(0.6, 1.5), range(0.7, 1.3));
  }
  for (let i = 0, n = Math.round(6 * power); i < n; i++) {
    const d = onSphere(), v = range(1.2, 5) * k;
    w.sparks.emit(p, d[0] * v, d[1] * v + 1.2, d[2] * v, CINDER, 0, range(0.5, 1.4));
  }
  w.smoke.puff(p, { size: 0.05, grow: 0.42 * k, life: 1.3, alpha: 0.42, speed: 1.6 });
  if (rand() < 0.5 * power) w.smoke.puff(p, { size: 0.12, grow: 1.1 * k, life: 4.5, alpha: 0.17, speed: 1, up: 0.5 });
  const gy = groundHeight(p.x, p.z), h = p.y - gy;
  if (h < 0.55) for (let i = 0, n = Math.round(9 * power * (1 - h / 0.55)); i < n; i++) {
    const a = rand() * Math.PI * 2, v = range(0.5, 2.2) * k;
    w.sparks.emit({ x: p.x + Math.cos(a) * 0.08, y: gy + 0.02, z: p.z + Math.sin(a) * 0.08 }, Math.cos(a) * v, range(0.8, 2.8) * k, Math.sin(a) * v, SNOW, 0, range(0.6, 1.2), range(0.5, 1.3));
  }
}
