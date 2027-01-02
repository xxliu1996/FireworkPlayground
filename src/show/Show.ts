import type { RGB, SparkStyle } from '../render/SparkSystem';
import { range } from '../core/random';
import { BLUE, burst, GOLD, GREEN, PURPLE, RED, SILVER, type BurstKind } from '../fireworks/bursts';
import type { World } from '../fireworks/world';
import { skyWord } from './skyword';

export interface Stage { world: World; /** 竖着的屏幕，左右看得少 */ tall: boolean; /** 放一个并点着 */ put(id: string, x: number, z: number): void; crackers(): void; /** 换一首接着放 */ song(id: string): void }
type Cue = [at: number, run: (s: Stage) => void];

const RISE = 1.5, UP = 0.5;
const TAIL: SparkStyle = { life: 0.8, drag: 1.6, size: 0.06, trail: 0.05, grav: 0.2, flicker: 0.5, from: [4.6, 2.3, 0.6], to: [1.6, 0.4, 0.05] };
/** 一发升空弹：at 是开花的时刻，提前升上去，才踩得准点。side 从 -1 到 1 */
function shell(at: number, side: number, y: number, kind: BurstKind, scale = 1.4): Cue {
  return [at - RISE, ({ world: w, tall }) => {
    const p = { x: side * (tall ? 14 : 38), y, z: range(-64, -50) }, from = { x: p.x * 0.6, y: 2, z: p.z };
    const star: SparkStyle = { life: RISE, drag: 0, size: 0.13, trail: 0.3, grav: 0, flicker: 0.3, from: [5, 3.2, 1.2], to: [3.4, 1.4, 0.3] }, v = [(p.x - from.x) / RISE, (p.y - from.y) / RISE] as const;
    w.sparks.emit(from, v[0], v[1], 0, star); w.sparks.embers(from, v[0], v[1], 0, star, TAIL, 46, RISE);
    w.sound.play('thump', from, { gain: 0.9 });
    w.lookUp(RISE + 4, UP);
    w.after(RISE, () => burst(w, p, kind, scale));
  }];
}
/** 几发一起开，左右高低错开 */
function volley(at: number, kinds: BurstKind[], scale = 1.35, gap = 0.16, y = 36): Cue[] {
  const n = kinds.length;
  return kinds.map((k, i) => { const side = n > 1 ? (i / (n - 1)) * 2 - 1 : 0; return shell(at + i * gap, side * 0.95, y + (i % 2 ? 9 : -3) + (1 - Math.abs(side)) * 5, k, scale * (i % 2 ? 0.9 : 1.1)); });
}
/** 满天都是：正中一朵大的压轴，两边对称铺开，再补一层 */
const crown = (at: number, big = 2.1): Cue[] => [
  shell(at, 0, 50, 'willow', big), shell(at + 0.12, -0.7, 38, 'chrysanthemum', big * 0.75), shell(at + 0.12, 0.7, 38, 'chrysanthemum', big * 0.75),
  shell(at + 0.8, -1, 54, 'peony', big * 0.8), shell(at + 0.8, 1, 54, 'peony', big * 0.8), shell(at + 1.5, 0, 34, 'crackle', big * 0.7),
  shell(at + 1.7, -0.45, 60, 'willow', big * 0.8), shell(at + 1.7, 0.45, 60, 'willow', big * 0.8),
  shell(at + 2.4, -0.9, 30, 'chrysanthemum', big * 0.6), shell(at + 2.4, 0.9, 30, 'chrysanthemum', big * 0.6),
  sweep(at + 0.2, 0, GOLD, 1.2),
];
/** 墙外拉起一道金瀑布，往下淌 dur 秒 */
function falls(at: number, dur: number): Cue {
  return [at, ({ world: w, tall }) => {
    const wide = tall ? 18 : 42, n = tall ? 130 : 260;
    const star: SparkStyle = { life: 3.8, drag: 0.9, size: 0.1, trail: 0.32, grav: 0.52, flicker: 0.3, from: [7, 4, 1.3], to: [3.4, 1, 0.14] };
    // 一段一段地续，不然会被后面的烟花顶掉
    for (let t = 0; t < dur; t += 0.25) w.after(t, () => { for (let i = 0; i < n; i++) w.sparks.emit({ x: range(-wide, wide), y: 29 + range(-0.15, 0.15), z: -40 }, range(-0.6, 0.6), range(-2, 0.8), range(-0.5, 0.5), star, range(0, 0.25), range(0.45, 1.15), range(0.5, 1.4)); });
    w.sound.play('crackle', { x: 0, y: 12, z: -40 }, { gain: 0.9, rate: 0.7 });
  }];
}
/** 墙外一整排彩珠，从一头扫到另一头；dir 为 0 时从中间往两边开 */
function sweep(at: number, dir: -1 | 0 | 1, color: RGB, dur = 1.5): Cue {
  return [at, ({ world: w, tall }) => {
    const n = 13, wide = tall ? 15 : 36;
    w.lookUp(dur + 2.2, 0.36);
    for (let i = 0; i < n; i++) {
      const u = (i / (n - 1)) * 2 - 1, when = dir ? ((u * dir + 1) / 2) * dur : Math.abs(u) * dur * 0.7;
      w.after(when, () => {
        const p = { x: u * wide, y: 2.5, z: -40 }, star: SparkStyle = { life: 2.1, drag: 0.75, size: 0.15, trail: 0.22, grav: 0.75, flicker: 0, from: color, to: color };
        for (const lean of [-0.16, 0.16]) {
          const vx = (lean + (dir ? dir * 0.18 : u * 0.3)) * 24, vy = range(26, 31);
          w.sparks.emit(p, vx, vy, 0, star); w.sparks.embers(p, vx, vy, 0, star, { ...TAIL, life: 1.1, from: [color[0] * 0.7 + 1, color[1] * 0.7 + 0.5, color[2] * 0.7 + 0.1] }, 60, 2.1);
        }
        if (i % 2 === 0) w.sound.play('thump', p, { gain: 1.1, rate: range(0.9, 1.2) });
      });
    }
  }];
}
const put = (at: number, id: string, x: number, z: number): Cue => [at, (s) => s.put(id, x, z)];
const word = (at: number, text: string, burn?: number): Cue => [at, (s) => skyWord(s.world, text, s.tall, burn)];
const bang = (at: number): Cue => [at, (s) => s.crackers()];

const sunrise = (text: string): Cue[] => [
  // 日出：地上先亮，三次号角一次比一次大，全奏时字出来，最后满天
  put(1.5, 'fountain', 0, -2.4), put(7, 'fountain', -1.7, -1.6), put(7.3, 'fountain', 1.7, -1.6),
  sweep(11, 0, GOLD, 2), shell(15.3, -0.4, 36, 'willow', 1.5), shell(19.3, 0.4, 40, 'willow', 1.6), sweep(21.5, 1, SILVER), sweep(23, -1, SILVER),
  ...volley(25.8, ['peony', 'chrysanthemum', 'peony'], 1.7), ...volley(29.8, ['chrysanthemum', 'palm', 'willow', 'palm', 'chrysanthemum'], 1.5),
  put(32, 'jellyfish', 0, -3.2), ...volley(36, ['strobe', 'peony'], 1.4), ...volley(39, ['crossette', 'peony', 'crossette'], 1.4), sweep(41.3, 0, PURPLE),
  ...crown(44.7, 1.8), ...volley(48.8, ['strobe', 'chrysanthemum', 'strobe', 'chrysanthemum', 'strobe'], 1.5),
  put(49, 'loulan', 0, -4.2), ...volley(54.8, ['palm', 'crossette', 'palm'], 1.6), ...volley(56.9, ['peony', 'willow', 'peony'], 1.6), sweep(59, 1, RED), sweep(60.4, -1, GOLD),
  word(63.8, text, 5), falls(71.3, 6),
  ...crown(72.7), ...volley(75.4, ['crackle', 'peony', 'crackle'], 1.5), ...volley(77.4, ['chrysanthemum', 'strobe', 'palm', 'strobe', 'chrysanthemum'], 1.5),
  ...volley(80, ['crossette', 'willow', 'crossette'], 1.6), ...volley(82.5, ['peony', 'crackle', 'peony', 'crackle', 'peony'], 1.4), bang(83.5), sweep(84.5, 0, RED), sweep(85.8, 0, GREEN), sweep(87, 0, GOLD),
  ...crown(88.8, 2.2), ...volley(91.4, ['peony', 'strobe', 'peony', 'strobe', 'peony'], 1.5, 0.12), ...volley(93.6, ['palm', 'chrysanthemum', 'palm'], 1.7), ...volley(95.2, ['crackle', 'crackle', 'crackle', 'crackle', 'crackle'], 1.3, 0.1), falls(89.5, 10), ...crown(96.8, 2.4),
];
/** 锣鼓响起来以后的一段，约一分钟；b 是这首曲子从第几秒开始 */
const party = (b: number): Cue[] => [
  sweep(b + 1, 1, RED), sweep(b + 2.5, -1, GREEN), ...volley(b + 4, ['peony', 'strobe', 'peony'], 1.5), ...volley(b + 6.4, ['palm', 'palm'], 1.5), ...volley(b + 8.8, ['chrysanthemum', 'crossette', 'chrysanthemum', 'crossette', 'chrysanthemum'], 1.5),
  put(b + 10, 'goldentree', 0, -3.4), ...volley(b + 16.5, ['peony', 'willow', 'peony'], 1.6), ...volley(b + 20, ['crackle', 'strobe', 'crackle'], 1.5), ...crown(b + 24.3, 1.9),
  bang(b + 27), ...volley(b + 29, ['peony', 'palm'], 1.5), ...volley(b + 32, ['strobe', 'chrysanthemum', 'strobe'], 1.5), sweep(b + 34.5, 0, BLUE), sweep(b + 36, 0, PURPLE),
];
const grand = (b: number): Cue[] => [
  falls(b, 14), sweep(b, 1, GOLD, 1.1), sweep(b + 1.1, -1, GOLD, 1.1), ...crown(b + 2.6, 2), ...volley(b + 5, ['peony', 'crackle', 'peony', 'crackle', 'peony'], 1.5, 0.12), ...volley(b + 6.8, ['chrysanthemum', 'palm', 'chrysanthemum'], 1.7), ...volley(b + 8.4, ['strobe', 'peony', 'strobe', 'peony', 'strobe'], 1.5, 0.12), ...crown(b + 10.5, 2.5),
];

/** 两套现成的程序，按音乐的重音排的 */
export function program(music: string, text: string): { cues: Cue[]; end: number } {
  const cues = music === 'zarathustra'
    ? [...sunrise(text), [101, (s) => s.song('shenyang')] as Cue, ...party(101), word(139.5, text, 4.5), ...grand(148.5)]
    : [
      put(0.8, 'fountain', -1.5, -1.8), put(1.1, 'fountain', 1.5, -1.8), ...party(4.4), word(45, text, 4.5),
      put(53, 'ballet', 0, -3.6), ...volley(59.4, ['peony', 'chrysanthemum', 'peony'], 1.6), ...volley(63, ['palm', 'willow', 'palm'], 1.6), ...volley(68, ['strobe', 'crossette', 'strobe', 'crossette', 'strobe'], 1.5),
      sweep(71, 1, GREEN), sweep(72.5, -1, RED), ...crown(75.5, 1.9), ...volley(79, ['peony', 'crackle', 'peony'], 1.5), ...volley(83.4, ['chrysanthemum', 'palm', 'chrysanthemum', 'palm', 'chrysanthemum'], 1.5),
      put(85, 'loulan', 0, -5), ...volley(91, ['willow', 'willow'], 1.6), ...volley(95, ['strobe', 'peony', 'strobe'], 1.5), ...volley(99, ['crossette', 'crackle', 'crossette'], 1.5), sweep(102, 0, SILVER), ...crown(105, 2), ...volley(110.5, ['peony', 'palm', 'peony', 'palm', 'peony'], 1.5), ...volley(114, ['chrysanthemum', 'strobe', 'chrysanthemum'], 1.6),
      word(119, text, 5), ...grand(129.5), ...volley(142.5, ['willow', 'willow', 'willow'], 2),
    ];
  return { cues: cues.sort((a, b) => a[0] - b[0]), end: music === 'zarathustra' ? 164 : 148 };
}

export class Show {
  t = 0;
  /** 镜头从第几秒开始抬；整场只抬这一次 */
  readonly tilt: number;
  private next = 0;
  private from = 0;
  private plan;
  private stage: Stage;
  constructor(music: string, text: string, stage: Stage, private done: () => void) {
    this.plan = program(music, text);
    this.tilt = music === 'zarathustra' ? 9 : 2.5;
    this.stage = { ...stage, song: (id) => { this.from = this.t; stage.song(id); } };
  }
  /** heard 是这首曲子放到的秒数：烟花快了就等等，慢了就赶上 */
  update(dt: number, heard?: number) {
    const now = heard === undefined ? undefined : this.from + heard;
    this.t += now !== undefined && this.t > now + 0.2 ? dt * 0.5 : dt;
    if (now !== undefined && now > this.t && now < this.t + 20) this.t = now;
    while (this.next < this.plan.cues.length && this.plan.cues[this.next]![0] <= this.t) this.plan.cues[this.next++]![1](this.stage);
    if (this.t >= this.plan.end) this.done();
  }
}
