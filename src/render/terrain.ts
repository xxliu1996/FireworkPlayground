/** 院子雪地的高度。渲染、摆放和纸屑落地共用同一个函数 */
const fract = (x: number) => x - Math.floor(x);
const hash = (x: number, y: number) => fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function noise(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
}
export const fbm = (x: number, y: number) => noise(x, y) * 0.55 + noise(x * 2.1 + 7, y * 2.1) * 0.28 + noise(x * 4.3, y * 4.3 + 3) * 0.17;

export const pathX = (z: number) => Math.sin(-z * 0.6) * 0.25;
/** 石板路上被踩薄的程度 0..1 */
export function pathMask(x: number, z: number) {
  const edge = 1.05 + (fbm(x * 1.6 + 9, z * 1.6) - 0.5) * 0.9;
  return (1 - smooth(edge - 0.35, edge + 0.2, Math.abs(x - pathX(z)))) * smooth(-9.3, -8.6, z);
}

const prints: { x: number; z: number; c: number; s: number }[] = [];
function walk(pts: [number, number][]) {
  let side = 1;
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, az] = pts[k]!, [bx, bz] = pts[k + 1]!, len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len;
    for (let d = 0.3; d < len; d += 0.62) {
      side = -side;
      const w = (hash(d, k + ax) - 0.5) * 0.1;
      prints.push({ x: ax + dx * d - dz * (side * 0.11 + w), z: az + dz * d + dx * (side * 0.11 + w), c: dx, s: dz });
    }
  }
}
walk([[1, 3], [2.6, 0.6], [4.6, -2.4], [6, -2.6]]);
walk([[-0.8, 0.5], [-2.6, -2.8], [-4, -4.8], [-4.2, -5.6]]);
walk([[-1, 3.4], [-3.4, 1], [-6, -1.8], [-6.7, -2.6]]);
walk([[6.4, -4.2], [7, -5.2]]);

// 脚印按 1 米格子分桶，每个点只查附近几个
const NONE: typeof prints = [], cells = new Map<number, typeof prints>();
const cell = (x: number, z: number) => Math.floor(x + 50) * 1000 + Math.floor(z + 50);
for (const p of prints) for (const k of new Set([-0.3, 0.3].flatMap((a) => [-0.3, 0.3].map((b) => cell(p.x + a, p.z + b))))) cells.set(k, [...(cells.get(k) ?? []), p]);

export function groundHeight(x: number, z: number): number {
  if (x < -12 || x > 12 || z < -10.4 || z > 14) return -0.35 + fbm(x * 0.09, z * 0.09) * 1.1;
  let h = (fbm(x * 0.55, z * 0.55) - 0.5) * 0.09 + (fbm(x * 3.1, z * 3.1) - 0.5) * 0.025;
  h -= pathMask(x, z) * 0.045;
  const bank = 0.7 + fbm(x * 0.9 + 4, z * 0.9) * 0.6;
  const onGate = 1 - smooth(1.5, 2.6, Math.abs(x));
  h += (1 - smooth(-8.95, -8.95 + bank * 1.3, z)) * 0.34 * (1 - onGate);
  h += smooth(9.85 - bank * 1.2, 9.85, x) * 0.36;
  h += (1 - smooth(-7.1, -7.1 + bank * 0.9, x)) * 0.17 * smooth(1.1, 1.9, Math.abs(z + 2.6));
  // 树根和雪人脚下的雪包
  h += 0.2 * Math.exp(-((x - 7.6) ** 2 + (z + 6.2) ** 2) * 1.5) + 0.12 * Math.exp(-((x + 4.9) ** 2 + (z + 6.2) ** 2) * 1.6);
  for (const p of cells.get(cell(x, z)) ?? NONE) {
    const dx = x - p.x, dz = z - p.z;
    if (dx * dx + dz * dz > 0.09) continue;
    const u = (dx * p.c + dz * p.s) / 0.17, v = (-dx * p.s + dz * p.c) / 0.085, r = Math.sqrt(u * u + v * v);
    h -= 0.05 * (1 - smooth(0.3, 1.35, r)); // 坡要比网格宽，不然走近看全是锯齿
    h += 0.014 * smooth(0.9, 1.45, r) * (1 - smooth(1.45, 2.1, r));
  }
  return h;
}
