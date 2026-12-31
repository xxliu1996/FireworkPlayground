let state = (Math.random() * 2 ** 32) >>> 0;
export function seed(n: number) { state = n >>> 0; }
/** mulberry32：可固定种子，方便测试复现 */
export function rand(): number {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** 用固定种子跑一段代码，跑完恢复原来的随机序列 */
export function isolated<T>(n: number, fn: () => T): T {
  const keep = state;
  seed(n);
  try { return fn(); } finally { state = keep; }
}
export const range = (a: number, b: number) => a + (b - a) * rand();
export const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
/** 单位球面上的随机方向 */
export function onSphere(): [number, number, number] {
  const y = range(-1, 1), a = rand() * Math.PI * 2, r = Math.sqrt(1 - y * y);
  return [r * Math.cos(a), y, r * Math.sin(a)];
}
