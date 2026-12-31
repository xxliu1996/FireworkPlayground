import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** 按材质收集几何体，最后合并成少量 draw call */
export class Builder {
  private bins = new Map<THREE.Material, THREE.BufferGeometry[]>();
  at = new THREE.Matrix4();
  put(geo: THREE.BufferGeometry, mat: THREE.Material, m?: THREE.Matrix4) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (m) g.applyMatrix4(m);
    g.applyMatrix4(this.at);
    if (!this.bins.has(mat)) this.bins.set(mat, []);
    this.bins.get(mat)!.push(g);
  }
  box(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, uv = 1, rot?: THREE.Euler) {
    const m = new THREE.Matrix4().makeRotationFromEuler(rot ?? new THREE.Euler()).setPosition(x, y, z);
    this.put(boxGeo(w, h, d, uv), mat, m);
  }
  build(parent: THREE.Object3D) {
    for (const [mat, gs] of this.bins) {
      const m = new THREE.Mesh(mergeGeometries(gs)!, mat);
      m.castShadow = m.receiveShadow = true;
      parent.add(m);
      gs.forEach((g) => g.dispose());
    }
  }
}

/** UV 按真实尺寸铺：uv = 贴图覆盖的米数。边缘带小倒角，避免刀切一样的棱 */
export function boxGeo(w: number, h: number, d: number, uv = 1) {
  const b = Math.min(0.012, w / 6, h / 6, d / 6), g = new THREE.BoxGeometry(w, h, d, 3, 3, 3), p = g.attributes.position!, n = g.attributes.normal!, t = g.attributes.uv!;
  const half = [w / 2, h / 2, d / 2] as const, v = [0, 0, 0], nn = new THREE.Vector3();
  const off = (w * 3.7 + h * 1.3 + d * 2.1) % 1;
  for (let i = 0; i < p.count; i++) {
    v[0] = p.getX(i); v[1] = p.getY(i); v[2] = p.getZ(i);
    const face = [n.getX(i), n.getY(i), n.getZ(i)], q = [0, 0, 0];
    for (let a = 0; a < 3; a++) {
      const H = half[a]!, s = Math.sign(v[a]!), edge = Math.abs(Math.abs(v[a]!) - H) < 1e-5;
      // 三等分点移到倒角内侧
      q[a] = edge ? s * (H - (Math.abs(face[a]!) > 0.5 ? 0 : 0)) : s * (H - b);
    }
    const out = [0, 1, 2].filter((a) => Math.abs(Math.abs(q[a]!) - half[a]!) < 1e-5);
    if (out.length > 1) {
      nn.set(0, 0, 0);
      const inset = b * (out.length === 2 ? 0.3 : 0.42);
      for (const a of out) { nn.setComponent(a, Math.sign(q[a]!)); q[a] = Math.sign(q[a]!) * (half[a]! - inset); }
      nn.normalize(); n.setXYZ(i, nn.x, nn.y, nn.z);
    }
    p.setXYZ(i, q[0]!, q[1]!, q[2]!);
    if (Math.abs(face[0]!) > 0.5) t.setXY(i, q[2]! / uv + off, q[1]! / uv);
    else if (Math.abs(face[1]!) > 0.5) t.setXY(i, q[0]! / uv + off, q[2]! / uv);
    else t.setXY(i, q[0]! / uv + off, q[1]! / uv);
  }
  return g;
}
