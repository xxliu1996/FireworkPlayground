import { range } from '../core/random';
import { burst, type BurstKind } from '../fireworks/bursts';
import type { World } from '../fireworks/world';
import { skyWord } from './skyword';

export interface Stage { world: World; /** 竖着的屏幕，左右看得少 */ tall: boolean; /** 放一个并点着 */ put(id: string, x: number, z: number): void; crackers(): void }
type Cue = [at: number, run: (s: Stage) => void];

/** 一发升空弹：at 是开花的时刻，提前升上去，才踩得准点 */
const RISE = 1.3;
function shell(at: number, side: number, y: number, kind: BurstKind, scale = 1): Cue {
  return [at - RISE, ({ world: w, tall }) => {
    const p = { x: side * (tall ? 13 : 30), y, z: range(-54, -46) }, from = { x: p.x * 0.5, y: 2, z: p.z };
    w.sparks.emit(from, (p.x - from.x) / RISE, (p.y - from.y) / RISE, 0, { life: RISE, drag: 0, size: 0.11, trail: 0.4, grav: 0, flicker: 0.4, from: [4.6, 2.6, 0.9], to: [3, 1.1, 0.25] });
    w.sound.play('thump', from, { gain: 0.9 });
    w.lookUp(RISE + 3.4, 0.44);
    w.after(RISE, () => burst(w, p, kind, scale));
  }];
}
const put = (at: number, id: string, x: number, z: number): Cue => [at, (s) => s.put(id, x, z)];
const word = (at: number, text: string): Cue => [at, (s) => skyWord(s.world, text, s.tall)];
const finale = (at: number): Cue[] => [shell(at, 0, 33, 'willow', 1.25), shell(at + 0.35, -0.8, 27, 'chrysanthemum'), shell(at + 0.6, 0.8, 27, 'peony'), shell(at + 1.5, -0.4, 35, 'crackle'), shell(at + 1.8, 0.5, 34, 'palm', 1.1)];

/** 两套现成的程序，按音乐的重音排的 */
export function program(music: string, text: string): { cues: Cue[]; end: number } {
  const cues: Cue[] = music === 'zarathustra' ? [
    // 日出：地上先亮起来，两次号角各开两朵，64 秒全奏时字出来
    put(1.5, 'fountain', 0, -2.4), put(13, 'fountain', -1.7, -1.6), put(13.4, 'fountain', 1.7, -1.6),
    shell(25.8, -0.5, 30, 'chrysanthemum'), shell(29.8, 0.5, 32, 'peony', 1.1),
    put(32.5, 'jellyfish', 0, -3.2),
    shell(44.7, 0.5, 30, 'palm', 1.1), shell(48.8, -0.5, 33, 'strobe', 1.1), shell(54.8, 0.7, 28, 'crossette'), shell(56.9, -0.7, 29, 'chrysanthemum'),
    word(63.8, text),
    shell(72.7, 0, 32, 'willow', 1.25), shell(73.4, -0.8, 27, 'peony'), shell(77.4, 0.7, 30, 'crackle', 1.1), shell(80, -0.5, 32, 'crossette', 1.1), shell(82.6, 0.3, 30, 'palm'),
    [84, (s) => s.crackers()],
    ...finale(88.8), shell(92.5, 0.6, 30, 'strobe'), shell(94.3, -0.6, 31, 'peony', 1.1), ...finale(97),
  ] : [
    put(1, 'fountain', -1.5, -1.8), put(1.3, 'fountain', 1.5, -1.8),
    shell(9, 0, 31, 'peony', 1.1), shell(12, -0.6, 28, 'chrysanthemum'), shell(14.5, 0.6, 30, 'palm'),
    put(16, 'goldentree', 0, -3.4),
    word(36, text),
    shell(44.5, 0.5, 30, 'strobe'), shell(47, -0.5, 31, 'crossette', 1.1), shell(49.5, 0.2, 32, 'crackle'),
    [50, (s) => s.crackers()],
    shell(53, -0.7, 28, 'peony'), shell(55.5, 0.7, 30, 'chrysanthemum', 1.1),
    ...finale(59.2), ...finale(63),
  ];
  return { cues: cues.sort((a, b) => a[0] - b[0]), end: music === 'zarathustra' ? 102.5 : 69 };
}

export class Show {
  t = 0;
  private next = 0;
  private plan;
  constructor(music: string, text: string, private stage: Stage, private done: () => void) { this.plan = program(music, text); }
  /** heard 是音乐放到的秒数：烟花快了就等等，慢了就赶上 */
  update(dt: number, heard?: number) {
    this.t += heard !== undefined && this.t > heard + 0.2 ? dt * 0.5 : dt;
    if (heard !== undefined && heard > this.t) this.t = heard;
    while (this.next < this.plan.cues.length && this.plan.cues[this.next]![0] <= this.t) this.plan.cues[this.next++]![1](this.stage);
    if (this.t >= this.plan.end) this.done();
  }
}
