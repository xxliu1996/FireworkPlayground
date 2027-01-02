import type { RGB, SparkStyle } from '../render/SparkSystem';
import { range } from '../core/random';
import type { World } from '../fireworks/world';

const INKS: [RGB, RGB][] = [[[6.5, 3.5, 0.9], [6.2, 2.6, 0.5]], [[6.8, 1.2, 0.7], [6.2, 0.8, 0.35]]];
const GRID = 46, Z = -42;
/** 把一个字画出来，取有笔画的格子 */
function dots(ch: string) {
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!;
  c.width = c.height = GRID;
  g.font = `600 ${GRID * 0.9}px "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, GRID / 2, GRID / 2 + 1);
  const d = g.getImageData(0, 0, GRID, GRID).data, out: [number, number][] = [];
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) if (d[(y * GRID + x) * 4 + 3]! > 120) out.push([(x + 0.5) / GRID - 0.5, 0.5 - (y + 0.5) / GRID]);
  return out;
}
/** 一个字一个字地在天上炸开。竖屏排两行，横屏排一行 */
export function skyWord(w: World, text: string, tall: boolean) {
  const chars = [...text], cols = tall && chars.length > 2 ? 2 : chars.length, rows = Math.ceil(chars.length / cols), cell = tall ? 15.5 : 14, gap = 0.42;
  w.lookUp(7.5 + chars.length * gap, 0.44);
  chars.forEach((ch, i) => w.after(i * gap, () => {
    const c = { x: ((i % cols) - (cols - 1) / 2) * cell, y: 24 + ((rows - 1) / 2 - Math.floor(i / cols)) * cell, z: Z }, [from, to] = INKS[i % 2]!;
    const drag = 3.4, star: SparkStyle = { life: 6.2 + (chars.length - i) * gap, drag, size: 0.13, trail: 0.03, grav: 0.012, flicker: 0.12, from, to };
    for (const [x, y] of dots(ch)) { const k = cell * 0.9 * drag, j = 0.16; w.sparks.emit(c, x * k + range(-j, j), y * k + range(-j, j), range(-1, 1), star, 0, range(0.82, 1.08), range(0.8, 1.2)); }
    w.sparks.emit(c, 0, 0, 0, { life: 0.14, drag: 1, size: 1.5, trail: 0, grav: 0, flicker: 0, from: [5, 4.6, 4], to });
    w.lights.flash(w.time, c, from, 260, 2.4, true);
    w.sound.play('boom', c, { gain: 1.3, rate: 1.15, priority: true });
  }));
}
