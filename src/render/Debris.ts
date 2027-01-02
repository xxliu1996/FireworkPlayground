import * as THREE from 'three';
import { rand, range } from '../core/random';
import { groundHeight } from './terrain';

const PAPER = 3600, SCORCH = 48;

/** 落地后留几秒，再用几秒缩没 */
const KEEP = 5, PAPER_FADE = 1.2, SCORCH_FADE = 4;

/** 红纸屑与焦痕：飞的时候算轨迹，落地后过几秒自己消失 */
export class Debris {
  readonly group = new THREE.Group();
  private paper: THREE.InstancedMesh;
  private scorch: THREE.InstancedMesh;
  private flying = new Map<number, { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: number }>();
  /** 落了地的：序号 → 已经躺了几秒。一开始给个随机的零头，免得一齐消失 */
  private resting = new Map<number, number>();
  private burnt = new Map<number, number>();
  private sizes = new Float32Array(PAPER);
  private head = 0;
  private scorchHead = 0;
  private o = new THREE.Object3D();
  get count() { return this.flying.size + this.resting.size; }

  constructor() {
    // 撕碎的纸片：不规则边缘，带卷曲
    const geo = new THREE.PlaneGeometry(0.042, 0.026, 2, 1), gp = geo.attributes.position!;
    for (let i = 0; i < gp.count; i++) {
      const x = gp.getX(i), y = gp.getY(i), j = Math.sin(i * 12.9) * 0.0045;
      gp.setXYZ(i, x + (Math.abs(x) > 0.02 ? j : 0), y + (Math.abs(y) > 0.012 ? j : 0), x * x * 26 + y * 0.12);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => { // 背面是没染色的毛边纸
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n if (!gl_FrontFacing) diffuseColor.rgb = mix(vec3(0.62, 0.5, 0.42), diffuseColor.rgb, 0.3);');
    };
    this.paper = new THREE.InstancedMesh(geo, mat, PAPER);
    const c = new THREE.Color();
    for (let i = 0; i < PAPER; i++) { this.paper.setColorAt(i, c.setHSL(range(-0.015, 0.015) + 1, 0.86, range(0.22, 0.42))); this.sizes[i] = range(0.35, 0.95); }
    this.paper.castShadow = false; this.paper.receiveShadow = true;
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
    this.flying.clear(); this.resting.clear(); this.burnt.clear();
    this.paper.count = this.head = 0;
  }

  burst(p: { x: number; y: number; z: number }, n: number, speed = 2.4) {
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2, s = speed * range(0.15, 1.25);
      this.flying.set(this.head, {
        p: new THREE.Vector3(p.x, p.y, p.z), v: new THREE.Vector3(Math.cos(a) * s, range(-0.3, 1) * speed, Math.sin(a) * s),
        r: new THREE.Euler(rand() * 6, rand() * 6, rand() * 6), w: range(4, 14),
      });
      this.resting.delete(this.head);
      this.paper.count = Math.max(this.paper.count, this.head + 1); // 只画飞出来过的
      this.head = (this.head + 1) % PAPER;
    }
  }

  mark(x: number, z: number, size: number) {
    this.o.position.set(x, groundHeight(x, z) + 0.025 + this.scorchHead * 0.0002, z);
    this.o.rotation.set(0, rand() * 6, 0);
    this.o.scale.setScalar(size);
    this.o.updateMatrix();
    this.scorch.setMatrixAt(this.scorchHead, this.o.matrix);
    this.scorch.instanceMatrix.needsUpdate = true;
    this.burnt.set(this.scorchHead, 0);
    this.scorchHead = (this.scorchHead + 1) % SCORCH;
  }

  /** 躺够了就一点点缩小，缩没了返回后清掉 */
  private fade(mesh: THREE.InstancedMesh, list: Map<number, number>, dt: number, span: number) {
    const m = mesh.instanceMatrix.array;
    let moved = false;
    for (const [i, age] of list) {
      const now = age + dt;
      list.set(i, now);
      if (now <= KEEP) continue;
      const left = Math.max(0, 1 - (now - KEEP) / span), k = left / (1 - Math.max(0, age - KEEP) / span);
      for (let j = 0; j < 11; j++) m[i * 16 + j]! *= k;
      if (!left) list.delete(i);
      moved = true;
    }
    if (moved) mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number) {
    this.fade(this.scorch, this.burnt, dt, SCORCH_FADE);
    this.fade(this.paper, this.resting, dt, PAPER_FADE);
    if (!this.count) this.paper.count = this.head = 0;
    if (!this.flying.size) return;
    for (const [i, f] of this.flying) {
      const drag = Math.exp(-2.6 * dt);
      f.v.x = f.v.x * drag + (0.45 + Math.sin(f.r.x * 1.7) * 2.2) * dt; f.v.z = f.v.z * drag + Math.cos(f.r.y * 1.3) * 2.2 * dt;
      f.v.y = (f.v.y - 6 * dt) * Math.exp(-(2.6 + 2 * Math.abs(Math.sin(f.r.x))) * dt);
      f.p.addScaledVector(f.v, dt);
      f.r.x += f.w * dt; f.r.y += f.w * 0.6 * dt;
      const gy = f.p.y < 0.6 ? groundHeight(f.p.x, f.p.z) : 0, landed = f.p.y <= gy + 0.01;
      if (landed) { f.p.y = gy + 0.008 + rand() * 0.012; f.r.set(-Math.PI / 2 + range(-0.2, 0.2), range(-0.2, 0.2), rand() * 6); this.flying.delete(i); this.resting.set(i, range(-1.5, 0)); }
      this.o.position.copy(f.p); this.o.rotation.copy(f.r); this.o.scale.setScalar(this.sizes[i]!); this.o.updateMatrix();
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
