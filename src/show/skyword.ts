import type { RGB, SparkStyle } from '../render/SparkSystem';
import { range, rand } from '../core/random';
import type { World } from '../fireworks/world';

const GRID = 52, Z = -42;
const HOT: RGB = [9, 6.2, 2.8], GOLD: RGB = [7, 3.3, 0.75], EMBER: RGB = [2.2, 0.55, 0.07];
/** 从中心飞出去的星，到了笔画上就停住 */
const FLY: SparkStyle = { life: 0.75, drag: 5.5, size: 0.11, trail: 0.16, grav: 0, flicker: 0, from: HOT, to: GOLD };
/** 笔画上一直在迸的小火星：每颗很短，接连不断，所以是在烧，不是一排灯 */
const SPIT: SparkStyle = { life: 0.62, drag: 3, size: 0.17, trail: 0.06, grav: 0.1, flicker: 0.35, from: HOT, to: GOLD };
/** 烧下来的金粉，慢慢往下淌 */
const FALL: SparkStyle = { life: 2.8, drag: 1.5, size: 0.085, trail: 0.16, grav: 0.2, flicker: 0.5, from: GOLD, to: EMBER };

/** 把一个字画出来，再把笔画削到只剩一条线（Zhang-Suen 细化） */
function strokes(ch: string) {
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!, n = GRID;
  c.width = c.height = n;
  g.font = `600 ${n * 0.9}px "Kaiti SC", "STKaiti", "KaiTi", "PingFang SC", "Noto Sans CJK SC", serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, n / 2, n / 2 + 1);
  const d = g.getImageData(0, 0, n, n).data, on = new Uint8Array(n * n);
  for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) on[y * n + x] = d[(y * n + x) * 4 + 3]! > 110 ? 1 : 0;
  const ring = [-n, -n + 1, 1, n + 1, n, n - 1, -1, -n - 1];
  for (let again = true, pass = 0; again && pass < 40; pass++) {
    again = false;
    for (const odd of [0, 1]) {
      const gone: number[] = [];
      on.forEach((v, i) => {
        if (!v) return;
        const p = ring.map((o) => on[i + o]!), sum = p.reduce((a, b) => a + b, 0), turns = p.filter((q, k) => !q && p[(k + 1) % 8]).length;
        if (sum < 2 || sum > 6 || turns !== 1) return;
        const [u, , r, , b, , l] = p as [number, number, number, number, number, number, number];
        if (odd ? u * r * l || u * b * l : u * r * b || r * b * l) return;
        gone.push(i);
      });
      for (const i of gone) on[i] = 0;
      if (gone.length) again = true;
    }
  }
  const out: [number, number][] = [];
  on.forEach((v, i) => { if (v) out.push([((i % n) + 0.5) / n - 0.5, 0.5 - (Math.floor(i / n) + 0.5) / n]); });
  return out;
}

/** 一个字一个字地炸开，烧一会儿，再化成金粉淌下来。竖屏排两行，横屏排一行 */
export function skyWord(w: World, text: string, tall: boolean, burn = 5) {
  const chars = [...text], cols = tall && chars.length > 2 ? 2 : chars.length, rows = Math.ceil(chars.length / cols), cell = tall ? 18.5 : 21, gap = 0.55;
  w.lookUp(burn + 3.5 + chars.length * gap, 0.5);
  chars.forEach((ch, i) => w.after(i * gap, () => {
    const c = { x: ((i % cols) - (cols - 1) / 2) * cell, y: (tall ? 31 : 32) + ((rows - 1) / 2 - Math.floor(i / cols)) * cell, z: Z };
    const long = burn + (chars.length - 1 - i) * gap, k = FLY.drag / (1 - Math.exp(-FLY.drag * FLY.life));
    for (const [sx, sy] of strokes(ch)) {
      const x = sx * cell * 0.94 + range(-0.1, 0.1), y = sy * cell * 0.94 + range(-0.1, 0.1), z = range(-0.6, 0.6), p = { x: c.x + x, y: c.y + y, z: c.z + z };
      // 每一处的药量不一样，有的先灭有的后灭
      const late = range(0, 0.25), last = long * range(0.78, 1.05);
      w.sparks.emit(c, x * k, y * k, z * k, FLY, late * 0.3, 1, range(0.7, 1.3));
      for (let t = 0.5 + late; t < last; t += range(0.13, 0.24)) w.sparks.emit(p, range(-0.9, 0.9), range(-0.9, 0.9), range(-0.5, 0.5), SPIT, t, range(0.7, 1.4), range(0.55, 1.5) * (t > last - 0.8 ? 0.7 : 1));
      for (let j = 0; j < 13; j++) w.sparks.emit(p, range(-0.5, 0.5), range(-0.3, 0.5), range(-0.4, 0.4), FALL, 0.6 + rand() * (last - 0.4), range(0.5, 1.3), range(0.6, 1.4));
    }
    for (let j = 0; j < 90; j++) { const a = rand() * Math.PI * 2, v = range(8, 40); w.sparks.emit(c, Math.cos(a) * v, Math.sin(a) * v, range(-8, 8), FALL, 0, range(0.15, 0.5)); }
    w.sparks.emit(c, 0, 0, 0, { life: 0.16, drag: 1, size: 2, trail: 0, grav: 0, flicker: 0, from: [5, 4.6, 4], to: GOLD });
    for (let j = 0; j < 5; j++) w.smoke.puff({ x: c.x + range(-5, 5), y: c.y + range(-5, 5), z: Z - 3 }, { size: 2, grow: 7, life: 7, alpha: 0.05, speed: 1, up: 0 });
    w.lights.flash(w.time, c, GOLD, 320, 1.2, true);
    w.sound.play('boom', c, { gain: 1.9, rate: 1, priority: true });
    w.after(0.6, () => w.sound.play('crackle', c, { gain: 0.9, rate: 0.85 }));
  }));
}
