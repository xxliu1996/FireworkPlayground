// 把下载来的雪人模型（单个网格）拆成能一件件掉下来的零件：
//   npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions
//   node tools/prepare-life.mjs 原始.glb 输出.glb
// 狗和小孩只需要压缩：npx @gltf-transform/cli optimize 原始.glb 输出.glb --compress meshopt --texture-compress webp --simplify false --join false --flatten false
// 模型出处和授权见 README。
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
const [, , from, to] = process.argv, SCALE = 0.25, LIFT = 0.31;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), doc = await io.read(from), root = doc.getRoot(), buf = root.listBuffers()[0];
const old = root.listNodes().find((n) => n.getMesh()), prim = old.getMesh().listPrimitives()[0], m = old.getWorldMatrix();
const [pos, nor, uv] = ['POSITION', 'NORMAL', 'TEXCOORD_0'].map((s) => prim.getAttribute(s)), idx = prim.getIndices(), n = pos.getCount(), v = [];
// 位置相同的顶点算一个，连在一起的三角形算一件
const par = Array.from({ length: n }, (_, i) => i), find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; }, seen = new Map();
for (let i = 0; i < n; i++) { const k = pos.getElement(i, v).map((x) => x.toFixed(4)).join(); if (seen.has(k)) par[find(i)] = find(seen.get(k)); else seen.set(k, i); }
for (let i = 0; i < idx.getCount(); i += 3) { const a = find(idx.getScalar(i)); par[find(idx.getScalar(i + 1))] = a; par[find(idx.getScalar(i + 2))] = find(a); }
const turn = (a, w) => [0, 1, 2].map((r) => m[r] * a[0] + m[4 + r] * a[1] + m[8 + r] * a[2] + w * m[12 + r]);
const at = (i) => { const p = turn(pos.getElement(i, v), 1); return [p[0] * SCALE, (p[1] + LIFT) * SCALE, p[2] * SCALE]; };
const box = new Map();
for (let i = 0; i < n; i++) { const p = at(i), b = box.get(find(i)) ?? { n: 0, lo: [9, 9, 9], hi: [-9, -9, -9] }; b.n++; p.forEach((x, q) => { b.lo[q] = Math.min(b.lo[q], x); b.hi[q] = Math.max(b.hi[q], x); }); box.set(find(i), b); }
const name = (b) => {
  const y = (b.lo[1] + b.hi[1]) / 2 / SCALE - LIFT, w = (b.hi[0] - b.lo[0]) / SCALE;
  if (b.n === 116) return 'nose';
  if (b.n === 784) return 'arms';
  if (b.n === 1430 || b.n === 531) return 'scarf';
  if (b.n === 281) return 'hat';
  if (w > 1.5) return null; // 三个雪球太粗糙，由代码重新堆
  return y > 4 ? 'face' : 'buttons';
};
const part = new Map(); for (const [k, b] of box) part.set(k, name(b));
prim.getMaterial().setMetallicRoughnessTexture(null).setMetallicFactor(0).setRoughnessFactor(0.85); // 整张一个颜色，用数值代替
const scene = root.listScenes()[0]; scene.listChildren().forEach((c) => c.dispose());
for (const p of ['nose', 'arms', 'scarf', 'hat', 'face', 'buttons']) {
  const map = new Map(), I = [], P = [], N = [], U = [];
  for (let i = 0; i < idx.getCount(); i++) {
    const a = idx.getScalar(i); if (part.get(find(a)) !== p) continue;
    if (!map.has(a)) { map.set(a, map.size); P.push(...at(a)); N.push(...turn(nor.getElement(a, v), 0)); U.push(...uv.getElement(a, [])); }
    I.push(map.get(a));
  }
  const c = [0, 1, 2].map((q) => { let lo = 9, hi = -9; for (let i = q; i < P.length; i += 3) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); } return (lo + hi) / 2; });
  for (let i = 0; i < P.length; i++) P[i] -= c[i % 3];
  const acc = (type, a) => doc.createAccessor().setBuffer(buf).setType(type).setArray(a);
  const q = doc.createPrimitive().setMaterial(prim.getMaterial()).setIndices(acc('SCALAR', new Uint32Array(I))).setAttribute('POSITION', acc('VEC3', new Float32Array(P))).setAttribute('NORMAL', acc('VEC3', new Float32Array(N))).setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(U)));
  scene.addChild(doc.createNode(p).setTranslation(c).setMesh(doc.createMesh(p).addPrimitive(q)));
  console.log(p, map.size, c.map((x) => x.toFixed(3)).join(' '));
}
await doc.transform(prune());
await io.write(to, doc);
