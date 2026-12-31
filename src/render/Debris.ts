import * as THREE from 'three';
import { rand, range } from '../core/random';
import { groundHeight } from './terrain';

const PAPER = 1600, SCORCH = 48;

/** 红纸屑与焦痕：只有还在飞的纸屑才计算 */
export class Debris {
  readonly group = new THREE.Group();
  private paper: THREE.InstancedMesh;
  private scorch: THREE.InstancedMesh;
  private flying = new Map<number, { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: number }>();
  private head = 0;
  private scorchHead = 0;
  private o = new THREE.Object3D();
  count = 0;

  constructor() {
    this.paper = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.045, 0.028),
      new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide }), PAPER);
    const c = new THREE.Color();
    for (let i = 0; i < PAPER; i++) this.paper.setColorAt(i, c.setHSL(range(-0.01, 0.02) + 1, 0.85, range(0.28, 0.48)));
    const tex = new THREE.DataTexture(radial(32), 32, 32, THREE.RGBAFormat);
    tex.needsUpdate = true; tex.magFilter = THREE.LinearFilter;
    this.scorch = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.6, polygonOffset: true, polygonOffsetFactor: -2 }), SCORCH);
    for (const m of [this.paper, this.scorch]) { m.frustumCulled = false; this.group.add(m); }
    this.clear();
  }

  clear() {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < PAPER; i++) this.paper.setMatrixAt(i, zero);
    for (let i = 0; i < SCORCH; i++) this.scorch.setMatrixAt(i, zero);
    this.paper.instanceMatrix.needsUpdate = this.scorch.instanceMatrix.needsUpdate = true;
    this.flying.clear();
    this.count = 0;
  }

  burst(p: { x: number; y: number; z: number }, n: number, speed = 2.4) {
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2, s = speed * range(0.3, 1);
      this.flying.set(this.head, {
        p: new THREE.Vector3(p.x, p.y, p.z), v: new THREE.Vector3(Math.cos(a) * s, range(0, speed), Math.sin(a) * s),
        r: new THREE.Euler(rand() * 6, rand() * 6, rand() * 6), w: range(4, 14),
      });
      this.head = (this.head + 1) % PAPER;
      this.count = Math.min(this.count + 1, PAPER);
    }
  }

  mark(x: number, z: number, size: number) {
    this.o.position.set(x, groundHeight(x, z) + 0.025 + this.scorchHead * 0.0002, z);
    this.o.rotation.set(0, rand() * 6, 0);
    this.o.scale.setScalar(size);
    this.o.updateMatrix();
    this.scorch.setMatrixAt(this.scorchHead, this.o.matrix);
    this.scorch.instanceMatrix.needsUpdate = true;
    this.scorchHead = (this.scorchHead + 1) % SCORCH;
  }

  update(dt: number) {
    if (!this.flying.size) return;
    for (const [i, f] of this.flying) {
      const drag = Math.exp(-2.6 * dt);
      f.v.x = f.v.x * drag + 0.35 * dt; f.v.z *= drag;
      f.v.y = (f.v.y - 5 * dt) * Math.exp(-1.8 * dt);
      f.p.addScaledVector(f.v, dt);
      f.r.x += f.w * dt; f.r.y += f.w * 0.6 * dt;
      const gy = f.p.y < 0.6 ? groundHeight(f.p.x, f.p.z) : 0, landed = f.p.y <= gy + 0.01;
      if (landed) { f.p.y = gy + 0.008 + rand() * 0.012; f.r.set(-Math.PI / 2 + range(-0.2, 0.2), range(-0.2, 0.2), rand() * 6); this.flying.delete(i); }
      this.o.position.copy(f.p); this.o.rotation.copy(f.r); this.o.scale.setScalar(1); this.o.updateMatrix();
      this.paper.setMatrixAt(i, this.o.matrix);
    }
    this.paper.instanceMatrix.needsUpdate = true;
  }
}

function radial(n: number) {
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2), i = (y * n + x) * 4;
    d[i] = 14; d[i + 1] = 12; d[i + 2] = 14; d[i + 3] = 255 * Math.max(0, 1 - r) ** 1.3;
  }
  return d;
}
