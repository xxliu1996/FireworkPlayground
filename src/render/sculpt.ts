import * as THREE from 'three';
import { noise } from './terrain';

type V = readonly [number, number, number];
export type Sdf = (x: number, y: number, z: number) => number;

/** 椭球 */
export const ball = (c: V, r: V): Sdf => (x, y, z) => {
  const a = (x - c[0]) / r[0], b = (y - c[1]) / r[1], d = (z - c[2]) / r[2], k = Math.hypot(a, b, d), g = Math.hypot(a / r[0], b / r[1], d / r[2]);
  return g < 1e-6 ? -Math.min(...r) : (k * (k - 1)) / g;
};
/** 两端粗细不同的胶囊 */
export const limb = (a: V, b: V, ra: number, rb = ra): Sdf => {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, l = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  return (x, y, z) => {
    const t = Math.max(0, Math.min(1, ((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / l));
    return Math.hypot(x - a[0] - d[0] * t, y - a[1] - d[1] * t, z - a[2] - d[2] * t) - ra - (rb - ra) * t;
  };
};
/** 像捏泥一样把几块揉到一起，k 是接缝处的圆滑程度 */
export const blend = (k: number, ...f: Sdf[]): Sdf => (x, y, z) => {
  let d = f[0]!(x, y, z);
  for (let i = 1; i < f.length; i++) { const e = f[i]!(x, y, z), h = Math.max(0, k - Math.abs(d - e)) / k; d = Math.min(d, e) - h * h * k * 0.25; }
  return d;
};

/** 把距离场变成网格（surface nets），顶点按 color 上色，法线取梯度 */
export function sculpt(f: Sdf, lo: V, hi: V, cell: number, color: (x: number, y: number, z: number) => number): THREE.BufferGeometry {
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i]! - lo[i]!) / cell) + 1) as [number, number, number], at = (i: number, j: number, k: number) => (k * n[1] + j) * n[0] + i;
  const val = new Float32Array(n[0] * n[1] * n[2]), id = new Int32Array(val.length).fill(-1), pos: number[] = [], idx: number[] = [];
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) val[at(i, j, k)] = f(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);
  const C = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => [c & 1, (c >> 1) & 1, c >> 2] as const), E: [number, number][] = [];
  for (let a = 0; a < 8; a++) for (const b of [1, 2, 4]) if (!(a & b)) E.push([a, a | b]);
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    const v = C.map((c) => val[at(i + c[0], j + c[1], k + c[2])]!), s = [0, 0, 0];
    let m = 0;
    for (const [a, b] of E) {
      if (v[a]! < 0 === v[b]! < 0) continue;
      const t = v[a]! / (v[a]! - v[b]!);
      for (let q = 0; q < 3; q++) s[q]! += C[a]![q]! + (C[b]![q]! - C[a]![q]!) * t;
      m++;
    }
    if (!m) continue;
    id[at(i, j, k)] = pos.length / 3;
    pos.push(lo[0] + (i + s[0]! / m) * cell, lo[1] + (j + s[1]! / m) * cell, lo[2] + (k + s[2]! / m) * cell);
  }
  const quad = (flip: boolean, a: number, b: number, c: number, d: number) => { if (Math.min(a, b, c, d) >= 0) idx.push(...(flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d])); };
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const v = val[at(i, j, k)]! < 0;
    if (v !== val[at(i + 1, j, k)]! < 0) quad(!v, id[at(i, j - 1, k - 1)]!, id[at(i, j, k - 1)]!, id[at(i, j, k)]!, id[at(i, j - 1, k)]!);
    if (v !== val[at(i, j + 1, k)]! < 0) quad(!v, id[at(i - 1, j, k - 1)]!, id[at(i - 1, j, k)]!, id[at(i, j, k)]!, id[at(i, j, k - 1)]!);
    if (v !== val[at(i, j, k + 1)]! < 0) quad(!v, id[at(i - 1, j - 1, k)]!, id[at(i, j - 1, k)]!, id[at(i, j, k)]!, id[at(i - 1, j, k)]!);
  }
  const nor: number[] = [], col: number[] = [], c = new THREE.Color(), e = cell * 0.5;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i]!, y = pos[i + 1]!, z = pos[i + 2]!, gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e), l = Math.hypot(gx, gy, gz) || 1;
    nor.push(gx / l, gy / l, gz / l);
    c.set(color(x, y, z)).multiplyScalar(0.8 + 0.4 * noise(x * 90 + y * 31 + 40, z * 70 + y * 47 + 40)); // 毛、绒线的细碎深浅
    col.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
/** 毛绒、布料：粗糙，边缘有一圈绒光 */
export const fuzzy = () => new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.95, sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color(0x8a90a8) });
export const model = (g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; return o; };
