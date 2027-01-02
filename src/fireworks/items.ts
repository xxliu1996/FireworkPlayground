import * as THREE from 'three';
import type { SparkStyle } from '../render/SparkSystem';
import { landingTime, positionAt } from '../sim/ballistics';
import { onSphere, rand, range } from '../core/random';
import { BURSTS, burst, snap, type BurstKind } from './bursts';
import { groundHeight } from '../render/terrain';
import { Rope } from '../sim/Rope';
import { Firework } from './Firework';
import { crackerGeometry, crackerMaterial, label, painted, plain, ropeMaterial, tassel } from './models';
import type { P3, World } from './world';

/** 银色喷泉 */
export class Fountain extends Firework {
  override radius = 0.22;
  private static DURATION = 15;
  private acc = 0;
  constructor(w: World) {
    super(w);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.12, 0.34, 40, 1).rotateY(Math.PI / 3).translate(0, 0.17, 0),
      [label('银泉', '#1c3f8f', '#f5d47a', 256, 256, 3), plain(0xc9b48a), plain(0x333333)]);
    body.castShadow = true;
    // 塑料底座、纸筒口、泥封
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.128, 0.134, 0.022, 40).translate(0, 0.011, 0), plain(0x1b2c66, 0.35));
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.0055, 8, 32).rotateX(Math.PI / 2).translate(0, 0.34, 0), plain(0xb79a68));
    base.castShadow = true;
    this.group.add(body, base, lip);
    this.addFuse(0, 0.34, 0, 0.12);
  }
  private nozzle() { return this.group.localToWorld(new THREE.Vector3(0, 0.36, 0)); }
  protected override start() { this.loops.push(this.w.sound.loop('fizz', this.nozzle(), 0.9)); }
  protected burn(dt: number) {
    const k = this.t / Fountain.DURATION, w = this.w;
    if (k >= 1) { w.smoke.puff(this.nozzle(), { size: 0.05, grow: 0.8, life: 4, alpha: 0.3 }); return this.finish(); }
    const power = Math.min(1, 0.35 + k * 3) * Math.min(1, (1 - k) * 7) * (0.93 + 0.07 * Math.sin(this.t * 9));
    this.loops[0]?.gain(power);
    const p = this.nozzle();
    this.acc += dt * 420 * power;
    for (; this.acc >= 1; this.acc--) {
      const a = rand() * Math.PI * 2, s = Math.sqrt(rand()) * 1.35 * (0.6 + power * 0.4), v = range(5.5, 8.8) * (0.35 + 0.65 * power);
      const life = w.sparks.emit(p, Math.cos(a) * s, v, Math.sin(a) * s, SILVER_JET, 0, range(0.75, 1.25));
      // 一部分火花落地后弹一下
      if (rand() < 0.3) {
        const land = landingTime(p.y, v, SILVER_JET.drag, SILVER_JET.grav, 3);
        if (land <= life + 0.02) {
          const q = positionAt(p, Math.cos(a) * s, v, Math.sin(a) * s, SILVER_JET.drag, SILVER_JET.grav, land);
          for (let i = 0; i < 2; i++) w.sparks.emit({ x: q.x, y: 0.02, z: q.z }, range(-0.9, 0.9), range(0.6, 1.8), range(-0.9, 0.9), BOUNCE, land);
        }
      }
    }
    if (rand() < dt * 5) w.smoke.puff({ x: p.x, y: p.y + 1.2 * power, z: p.z }, { size: 0.15, grow: 1.4, life: 4, alpha: 0.13, up: 1 });
    w.lights.flash(w.time, { x: p.x, y: 1.3, z: p.z }, [1, 0.88, 0.7], 34 * power * range(0.92, 1), 9);
    w.heat(p, 0.95);
  }
}
const SILVER_JET: SparkStyle = { life: 1.35, drag: 0.55, size: 0.013, trail: 0.05, grav: 1, flicker: 0.25, from: [5, 4.7, 4.2], to: [3.6, 1.5, 0.35], ground: true };
const BOUNCE: SparkStyle = { life: 0.35, drag: 1.5, size: 0.009, trail: 0.03, grav: 1, flicker: 0.3, from: [4, 2.2, 0.7], to: [2, 0.4, 0.05], ground: true };

/** 窜天猴：雪堆里插着的小火箭 */
export class Rocket extends Firework {
  override radius = 0.25;
  protected override fuseTime = 1.3;
  private body = new THREE.Group();
  private pos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private spin = rand() * 6;
  constructor(w: World, tilt = 0.14) {
    super(w);
    const mound = new THREE.Mesh(moundGeometry(), plain(0xdde5f0, 0.9));
    mound.receiveShadow = true;
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0055, 0.74, 7).translate(0, 0.37, 0), plain(0xa8324a, 0.7));
    stick.name = 'stick';
    // 斜纹彩纸筒、哨口、塑料弹头、两道胶带、一圈皱纹纸裙
    const wrap = painted(128, 256, (g) => {
      g.fillStyle = '#c9202a'; g.fillRect(0, 0, 128, 256);
      g.lineWidth = 15;
      for (let i = -256; i < 256; i += 64) { g.strokeStyle = '#f2c23c'; g.beginPath(); g.moveTo(0, i + 64); g.lineTo(128, i + 192); g.stroke(); g.strokeStyle = '#1f8f5f'; g.beginPath(); g.moveTo(0, i + 90); g.lineTo(128, i + 218); g.stroke(); }
      g.fillStyle = '#c9202a'; g.fillRect(0, 86, 128, 84); g.fillStyle = '#ffe08a'; g.font = 'bold 54px "Kaiti SC","KaiTi",serif'; g.textAlign = 'center'; g.fillText('冲天', 64, 146);
    }, { roughness: 0.45 });
    const X = 0.0225, tube = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.17, 24, 1, true).rotateY(Math.PI / 2).translate(X, 0.64, 0), wrap);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.017, 0.025, 20).translate(X, 0.545, 0), plain(0x7a6244));
    const cone = new THREE.Mesh(new THREE.LatheGeometry([[0.0195, 0], [0.0195, 0.012], [0.017, 0.026], [0.011, 0.045], [0.003, 0.06], [0, 0.061]].map(([x, y]) => new THREE.Vector2(x, y)), 24).translate(X, 0.722, 0), plain(0xe0b52e, 0.28));
    this.body.add(stick, tube, nozzle, cone);
    for (const y of [0.59, 0.69]) this.body.add(new THREE.Mesh(new THREE.CylinderGeometry(0.0188, 0.0188, 0.013, 24, 1, true).scale(1.32, 1, 1).translate(X * 0.72, y, 0), plain(0xe9e4d2, 0.35)));
    this.body.traverse((o) => { o.castShadow = true; });
    this.group.add(mound, this.body);
    this.tilt = tilt;
    this.body.add(...this.addFuse(X, 0.535, 0, 0.09, Math.PI - 0.5)); // 从喷口垂下来，避开竹签，跟着箭身一起倾斜
  }
  /** 朝院外倾斜的角度，滚轮调节 */
  set tilt(a: number) { this.body.rotation.x = -a; }
  protected override start() {
    this.body.updateWorldMatrix(true, false);
    this.dir.set(0, 1, 0).transformDirection(this.body.matrixWorld);
    this.pos.setFromMatrixPosition(this.body.matrixWorld);
    this.w.sound.play('whistle', { x: this.pos.x, y: 5, z: this.pos.z }, { gain: 0.8, priority: true });
    this.w.lookUp(3, 0.56);
    this.w.heat(this.fuseTip(), 0.4);
    // 点火瞬间：尾焰打在雪堆上，雪粉和烟一起翻起来
    const p = this.fuseTip();
    snap(this.w, { x: p.x, y: groundHeight(p.x, p.z) + 0.2, z: p.z }, 1.1);
    for (let i = 0; i < 9; i++) this.w.smoke.puff({ x: this.pos.x, y: this.pos.y + 0.15, z: this.pos.z }, { size: 0.08, grow: 0.9, life: 3.5, alpha: 0.32, speed: 2.4, up: 0.3 });
  }
  protected burn(dt: number) {
    const w = this.w, before = this.pos.clone();
    this.dir.x += Math.sin(this.t * 13) * 0.35 * dt; this.dir.z += Math.cos(this.t * 11) * 0.3 * dt;
    if (this.mishap === 'wild') { // 竹签歪了，满天画圈
      this.dir.x += Math.sin(this.t * 7 + this.spin) * 7 * dt; this.dir.z += Math.cos(this.t * 8.3 + this.spin) * 6 * dt;
      if (this.dir.y < 0.25 || this.pos.y < 2) this.dir.y = Math.max(this.dir.y, 0.45);
    }
    this.dir.normalize();
    this.vel.addScaledVector(this.dir, 36 * dt).multiplyScalar(Math.exp(-0.9 * dt));
    this.vel.y -= 5 * dt;
    this.pos.addScaledVector(this.vel, dt);
    this.body.position.copy(this.group.worldToLocal(this.pos.clone()));
    this.body.quaternion.setFromUnitVectors(UP, this.dir);
    for (let i = 0, n = Math.ceil(dt * 260); i < n; i++) {
      const p = before.clone().lerp(this.pos, (i + rand()) / n);
      w.sparks.emit(p, this.dir.x * -4 + range(-0.8, 0.8), this.dir.y * -4 + range(-0.8, 0.8), this.dir.z * -4 + range(-0.8, 0.8), TAIL, 0, range(0.4, 1.2));
    }
    if (rand() < dt * 45) w.smoke.puff(this.pos, { size: 0.05, grow: 0.6, life: 3, alpha: 0.26, up: 0, speed: 0.4 });
    w.lights.flash(w.time, this.pos, [1, 0.72, 0.38], 10, 10, false, false);
    if (this.t < 1.15) return;
    this.body.visible = false;
    for (let i = 0; i < 90; i++) {
      const d = onSphere(), s = range(6, 13);
      w.sparks.emit(this.pos, d[0] * s, d[1] * s, d[2] * s, FLASH_STAR, 0, range(0.5, 1.2));
    }
    w.sparks.emit(this.pos, 0, 0, 0, { life: 0.12, drag: 1, size: 0.9, trail: 0, grav: 0, flicker: 0, from: [6, 5, 4], to: [5, 2, 0.6] });
    w.smoke.puff(this.pos, { size: 0.4, grow: 2.4, life: 4, alpha: 0.25, up: 0 });
    w.debris.burst(this.pos, 18, 4);
    w.lights.flash(w.time, this.pos, [1, 0.75, 0.4], 160, 6, true);
    w.shake(this.pos, 0.8);
    w.sound.play('crack', this.pos, { gain: 1.6, priority: true });
    this.finish();
  }
}
/** 手拢起来的小雪堆 */
function moundGeometry() {
  const g = new THREE.SphereGeometry(0.17, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2), p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), k = 1 + (0.1 * Math.sin(a * 3 + 1) + 0.06 * Math.sin(a * 7) + 0.03 * Math.sin(a * 13 + y * 60)) * (1 - y / 0.2);
    p.setXYZ(i, x * k * 1.25, y * 0.55 * (0.94 + 0.06 * Math.sin(x * 70) * Math.cos(z * 63)) - 0.012, z * k * 1.25);
  }
  g.computeVertexNormals();
  return g;
}
const UP = new THREE.Vector3(0, 1, 0);
const TAIL: SparkStyle = { life: 0.5, drag: 2, size: 0.03, trail: 0.05, grav: 0.4, flicker: 0.4, from: [6, 3.6, 1.2], to: [2.4, 0.5, 0.05] };
const FLASH_STAR: SparkStyle = { life: 0.75, drag: 2.6, size: 0.06, trail: 0.08, grav: 0.5, flicker: 0.5, from: [6, 4.6, 2.4], to: [4, 0.9, 0.2] };

/** 大地红：小炮编在麻绳上，自下而上炸，整串会被震得乱甩 */
export class Firecrackers extends Firework {
  override radius = 0.2;
  protected override fuseTime = 1.9;
  private static PER = 4;
  /** 第一排和最后一排到挂钩的距离 */
  private static TOP = 0.36;
  private static GAP = 1.62 / 63;
  private rope: Rope;
  private mesh: THREE.InstancedMesh;
  private links: THREE.InstancedMesh;
  private head = new THREE.Group();
  private spots: { s: number; off: THREE.Vector3; q: THREE.Quaternion }[] = [];
  /** 被崩飞、还没炸的散炮 */
  private strays: { i: number; p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; t: number }[] = [];
  private popped = 0;
  private next = 0;
  private done = 0;

  /** rows 是排数，画菜单图标时只编短短一截 */
  constructor(w: World, ROWS = 64) {
    super(w);
    const { PER, TOP, GAP } = Firecrackers, LEN = TOP + (ROWS - 1) * GAP, n = ROWS * PER;
    this.rope = new Rope(Math.ceil(LEN / 0.125 - 0.01) + 1, 0.125);
    this.mesh = new THREE.InstancedMesh(crackerGeometry(), crackerMaterial(), n);
    this.mesh.frustumCulled = false;
    const c = new THREE.Color();
    for (let r = 0; r < ROWS; r++) for (let j = 0; j < PER; j++) {
      const a = (j / PER) * Math.PI * 2 + (r % 2) * (Math.PI / PER) + range(-0.16, 0.16), out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      // 药捻朝里编进麻绳，炮身朝外下方翘
      const axis = new THREE.Vector3(0, 1, 0).addScaledVector(out, -range(0.62, 0.95)).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(UP, axis).multiply(new THREE.Quaternion().setFromAxisAngle(UP, rand() * 6));
      this.mesh.setColorAt(this.spots.length, c.setHSL(0.99 + rand() * 0.03, 0.1, range(0.72, 1)));
      this.spots.push({ s: LEN - (r / (ROWS - 1)) * (LEN - TOP), off: axis.clone().multiplyScalar(-0.046).addScaledVector(out, 0.004), q });
    }
    this.links = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.127, 8), ropeMaterial(), this.rope.n - 1);
    this.links.frustumCulled = false;
    // 顶上的“大吉”红筒：上下金边、流苏
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.2, 36).rotateY(Math.PI / 3).translate(0, -0.2, 0), [label('大吉', '#bf1a1c', '#ffd45e', 256, 256, 3), plain(0xb8862f, 0.4, 0.7), plain(0xb8862f, 0.4, 0.7)]);
    this.head.add(roll);
    for (const y of [-0.1, -0.3]) this.head.add(new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.006, 8, 36).rotateX(Math.PI / 2).translate(0, y, 0), plain(0xd9a63a, 0.35, 0.8)));
    for (const x of [-1, 1]) { const t = tassel(); t.position.set(x * 0.074, -0.1, 0); this.head.add(t); }
    this.group.add(this.mesh, this.links, this.head);
    this.addFuse(0, -this.rope.length + 0.006, 0, 0.17, Math.PI - 0.2);
    this.rope.update(0.05);
    this.pose();
  }

  /** 让所有小炮跟着绳子的弯曲走 */
  private pose() {
    const p = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Quaternion(), m = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), qq = new THREE.Quaternion(), v = new THREE.Vector3();
    for (let i = this.popped; i < this.spots.length; i++) {
      const s = this.spots[i]!;
      this.rope.at(s.s, p, d);
      q.setFromUnitVectors(UP, d.negate());
      this.mesh.setMatrixAt(i, m.compose(v.copy(s.off).applyQuaternion(q).add(p), qq.copy(q).multiply(s.q), one));
    }
    for (const s of this.strays) this.mesh.setMatrixAt(s.i, m.compose(s.p, s.q, one));
    this.mesh.instanceMatrix.needsUpdate = true;
    const left = this.popped < this.spots.length ? this.spots[this.popped]!.s + 0.04 : 0.12;
    for (let i = 0; i < this.links.count; i++) {
      const at = (i + 0.5) * this.rope.gap;
      this.rope.at(at, p, d);
      this.links.setMatrixAt(i, at - 0.06 > left ? m.makeScale(0, 0, 0) : m.compose(p, q.setFromUnitVectors(UP, d.negate()), one));
    }
    this.links.instanceMatrix.needsUpdate = true;
    this.rope.at(0.1, p, d);
    this.head.quaternion.setFromUnitVectors(UP, d.negate());
  }

  private pop(p: THREE.Vector3, power: number) {
    const w = this.w;
    snap(w, p, power);
    w.debris.burst(p, 9, 3);
    w.sound.play('pop', p, { gain: range(0.75, 1.25), rate: range(0.82, 1.25) });
    if (rand() < 0.14) w.sound.play('crack', p, { gain: 0.5, rate: range(1.1, 1.5) });
    w.lights.flash(w.time, p, [1, 0.7, 0.38], range(13, 19), 8);
    w.shake(p, 0.07);
  }

  protected burn(dt: number) {
    const w = this.w, zero = new THREE.Matrix4().makeScale(0, 0, 0), p = new THREE.Vector3(), d = new THREE.Vector3(), total = this.spots.length;
    while (this.t >= this.next && this.popped < total) {
      const i = this.popped++, s = this.spots[i]!;
      this.rope.at(s.s, p, d);
      p.add(s.off);
      const a = Math.atan2(s.off.z, s.off.x) + range(-0.7, 0.7);
      // 反冲：往反方向甩，偶尔往上蹿
      this.rope.kick(s.s, -Math.cos(a) * range(0.6, 2.6), range(-0.3, 1.8), -Math.sin(a) * range(0.6, 2.6));
      this.group.localToWorld(p);
      if (i > 12 && i < total - 10 && rand() < 0.1) {
        this.strays.push({ i, p: this.group.worldToLocal(p.clone()), v: new THREE.Vector3(Math.cos(a) * range(1.2, 3.6), range(0.5, 3), Math.sin(a) * range(1.2, 3.6)), q: new THREE.Quaternion(), w: new THREE.Vector3(range(-1, 1), range(-1, 1), range(-1, 1)).normalize(), t: range(0.35, 1.3) });
      } else {
        this.mesh.setMatrixAt(i, zero);
        this.pop(p, range(0.7, 1.2));
      }
      if (i % 6 === 0) w.heat({ x: p.x, y: 0.2, z: p.z }, 1.1);
      if (i % 4 === 0) w.smoke.puff(p, { size: 0.25, grow: 2.1, life: 7, alpha: 0.13, speed: 1.5, up: 0.35 });
      if (i % 22 === 0) w.debris.mark(p.x + range(-0.4, 0.4), p.z + range(-0.4, 0.4), range(0.4, 0.9));
      // 时疏时密，越往后越急
      this.next += rand() < 0.05 ? range(0.09, 0.2) : range(0.008, 0.055) * (1.15 - 0.45 * (i / total));
    }
    // 散炮：落地弹一下，拖着火星，到点再炸
    for (let k = this.strays.length - 1; k >= 0; k--) {
      const s = this.strays[k]!, floor = this.group.worldToLocal(p.copy(s.p).add(this.group.position).setY(groundHeight(s.p.x + this.group.position.x, s.p.z + this.group.position.z) + 0.014)).y;
      s.t -= dt;
      s.v.y -= 9.81 * dt;
      s.p.addScaledVector(s.v, dt);
      if (s.p.y < floor) { s.p.y = floor; s.v.set(s.v.x * 0.35, Math.abs(s.v.y) * 0.2, s.v.z * 0.35); }
      s.q.premultiply(new THREE.Quaternion().setFromAxisAngle(s.w, dt * 5 * s.v.length()));
      this.group.localToWorld(p.copy(s.p));
      w.sparks.emit(p, range(-0.4, 0.4), range(0, 0.8), range(-0.4, 0.4), STRAY, 0, range(0.4, 1));
      if (s.t <= 0) { this.mesh.setMatrixAt(s.i, zero); this.strays.splice(k, 1); this.pop(p, 1.15); }
    }
    this.rope.update(dt);
    if (this.popped < total) {
      // 燃点：麻绳里的药引一路往上窜
      this.rope.at(this.spots[this.popped]!.s, p, d); this.group.localToWorld(p);
      for (let i = 0; i < 2; i++) w.sparks.emit(p, range(-1.5, 1.5), range(-0.5, 1.5), range(-1.5, 1.5), STRAY, 0, range(0.5, 1.2));
    } else if (!this.done && this.t > this.next + 0.22) {
      this.done = this.t;
      this.group.localToWorld(p.set(0, -0.2, 0));
      snap(w, p, 4);
      for (let i = 0; i < 10; i++) { const o = onSphere(); w.after(i * 0.028, () => snap(w, { x: p.x + o[0] * 0.3, y: p.y + o[1] * 0.3, z: p.z + o[2] * 0.3 }, 0.9)); }
      w.debris.burst(p, 320, 6.5);
      for (let i = 0; i < 12; i++) w.smoke.puff(p, { size: 0.3, grow: 2.4, life: 8, alpha: 0.24, speed: 4, up: 0.4 });
      w.sound.play('crack', p, { gain: 2, rate: 0.72, priority: true });
      w.sound.play('thump', p, { gain: 1.2, priority: true });
      w.lights.flash(w.time, p, [1, 0.72, 0.4], 80, 6, true);
      w.shake(p, 1.3);
      this.head.visible = false;
      this.rope.kick(0.3, 3, 2, 1);
    }
    this.pose();
    if (this.done && !this.strays.length && this.t > this.done + 1.6) {
      this.group.localToWorld(p.set(0, -0.15, 0));
      w.smoke.puff(p, { size: 0.05, grow: 0.7, life: 5, alpha: 0.22, up: 0.6, speed: 0.1 });
      this.finish();
    }
  }
}
const STRAY: SparkStyle = { life: 0.32, drag: 3, size: 0.005, trail: 0.03, grav: 0.7, flicker: 0.4, from: [6, 3.6, 1.2], to: [3, 0.6, 0.06], ground: true };

/** 组合礼花：16 发，最后齐射 */
export class Cake extends Firework {
  override radius = 0.42;
  protected override fuseTime = 2;
  private shots: { at: number; x: number; z: number; kind: BurstKind }[] = [];
  constructor(w: World) {
    super(w);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.36, 0.56).translate(0, 0.18, 0),
      [0, 1, 2, 3, 4, 5].map((i) => (i === 2 ? plain(0xc79a3f, 0.32, 0.75) : label(i > 3 ? '福' : '喜', '#b3161b', '#ffcf5a', 512, 330))));
    box.castShadow = box.receiveShadow = true;
    this.group.add(box);
    const tubes = new THREE.InstancedMesh(new THREE.LatheGeometry([[0, -0.012], [0.041, -0.012], [0.043, 0.008], [0.05, 0.01], [0.053, 0.004], [0.053, -0.01]].map(([x, y]) => new THREE.Vector2(x, y)), 24), painted(8, 64, (g) => { g.fillStyle = '#c3a878'; g.fillRect(0, 0, 8, 64); g.fillStyle = '#17100c'; g.fillRect(0, 28, 8, 36); }), 16);
    const m = new THREE.Matrix4();
    let at = 0;
    for (let i = 0; i < 16; i++) {
      const x = ((i % 4) - 1.5) * 0.13, z = (Math.floor(i / 4) - 1.5) * 0.13;
      tubes.setMatrixAt(i, m.makeTranslation(x, 0.363, z));
      this.shots.push({ at, x, z, kind: BURSTS[(i + Math.floor(rand() * 2)) % BURSTS.length]! });
      at += i < 10 ? range(0.95, 1.35) : i === 10 ? 1.6 : 0.24;
    }
    this.group.add(tubes);
    this.addFuse(0.28, 0.2, 0.1, 0.18);
  }
  protected burn(_dt: number) {
    const w = this.w;
    while (this.shots.length && this.t >= this.shots[0]!.at) {
      const s = this.shots.shift()!;
      const p = this.group.localToWorld(new THREE.Vector3(s.x, 0.4, s.z));
      launch(w, p, s.kind);
      if (this.shots.length % 4 === 0) w.heat(p, 0.9);
    }
    if (!this.shots.length) this.finish();
  }
}

/** 发射一枚礼花弹：弹体也是解析运动，到点爆开 */
export function launch(w: World, p: P3, kind: BurstKind) {
  const vx = range(-8, 8), vy = range(28.5, 32), vz = range(-27, -22), flight = range(1.4, 1.62);
  const end = positionAt(p, vx, vy, vz, SHELL.drag, SHELL.grav, flight);
  w.sparks.emit(p, vx, vy, vz, SHELL, 0, flight / SHELL.life);
  w.sparks.embers(p, vx, vy, vz, SHELL, { ...TAIL, life: 0.55, size: 0.028, flicker: 0.6 }, 240, flight); // 细密的火星连成一缕，不能看出一颗颗点
  for (let i = 0; i < 26; i++) w.sparks.emit(p, range(-1.6, 1.6), range(3, 12), range(-1.6, 1.6), TAIL, 0, range(0.3, 0.8), 0.6);
  w.smoke.puff(p, { size: 0.1, grow: 1.1, life: 3, alpha: 0.32, up: 1.6 });
  w.lights.flash(w.time, { x: p.x, y: p.y + 0.6, z: p.z }, [1, 0.6, 0.25], 16, 9);
  w.sound.play('thump', p, { gain: 1.1, priority: true });
  w.lookUp(flight + 3.2);
  w.after(flight, () => burst(w, end, kind, range(1.4, 1.75)));
}
const SHELL: SparkStyle = { life: 1.6, drag: 0.35, size: 0.09, trail: 0.06, grav: 1, flicker: 0.2, from: [5, 3, 1.1], to: [4, 1.8, 0.5] };

/** 仙女棒：按住点燃，跟着鼠标走并留下光轨 */
export function sparklerModel() {
  const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0016, 0.34, 8).translate(0, -0.17, 0), plain(0x777777, 0.4, 0.6));
  const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.2, 14).translate(0, -0.1, 0), plain(0x9a9da3));
  return new THREE.Group().add(wire, coat);
}
export class Sparkler {
  readonly group = new THREE.Group();
  static DURATION = 40;
  private t = 0;
  private last?: THREE.Vector3;
  private loop;
  done = false;
  constructor(private w: World) {
    this.group.add(sparklerModel());
    w.sound.play('light', w_pos(this.group), { gain: 0.6 });
    this.loop = w.sound.loop('fizz', { x: 0, y: 1.6, z: 5.5 }, 0.45);
  }
  /** 火点沿着棒子慢慢往下烧 */
  private tip() { return this.group.localToWorld(new THREE.Vector3(0, -0.2 * (this.t / Sparkler.DURATION), 0)); }
  update(dt: number) {
    if (this.done) return;
    this.t += dt;
    if (this.t >= Sparkler.DURATION) return this.stop();
    this.group.updateWorldMatrix(true, false);
    const w = this.w, p = this.tip(), from = this.last ?? p.clone();
    const gap = from.distanceTo(p), steps = Math.min(160, Math.max(1, Math.ceil(gap / 0.004)));
    for (let i = 1; i <= steps; i++) w.sparks.emit(from.clone().lerp(p, i / steps), 0, 0, 0, INK, 0, 1, gap > 0.002 ? 1 : 0.7);
    this.last = p.clone();
    const grow = Math.min(1, this.t * 2.5);
    for (let n = dt * 330 * grow + rand(); n >= 1; n--) {
      const d = onSphere(), v = range(0.7, 2.1), q = from.clone().lerp(p, rand());
      const life = w.sparks.emit(q, d[0] * v, d[1] * v, d[2] * v, NEEDLE, 0, range(0.4, 1.1));
      // 末端再分叉，松针一样的细火花
      if (rand() < 0.5) {
        const e = positionAt(q, d[0] * v, d[1] * v, d[2] * v, NEEDLE.drag, NEEDLE.grav, life * 0.8);
        for (let i = 0; i < 3; i++) { const b = onSphere(); w.sparks.emit(e, b[0] * 0.9, b[1] * 0.9, b[2] * 0.9, FORK, life * 0.8, range(0.5, 1)); }
      }
    }
    if (rand() < dt * 4) w.smoke.puff(p, { size: 0.01, grow: 0.12, life: 1.6, alpha: 0.07, speed: 0.05 });
    w.lights.flash(w.time, p, [1, 0.78, 0.45], 7 * grow * range(0.9, 1), 10);
  }
  stop() { if (!this.done) { this.done = true; this.loop.stop(); } }
  dispose() {
    this.stop();
    this.group.removeFromParent();
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
  }
}
const w_pos = (g: THREE.Object3D) => ({ x: g.position.x, y: 1.6, z: 5.5 });
const INK: SparkStyle = { life: 1.5, drag: 1, size: 0.0065, trail: 0, grav: 0, flicker: 0, from: [3, 2, 0.9], to: [1.6, 0.4, 0.05] };
const NEEDLE: SparkStyle = { life: 0.2, drag: 4, size: 0.0022, trail: 0.035, grav: 0.3, flicker: 0, from: [5, 3.8, 2], to: [4, 1.8, 0.4] };
const FORK: SparkStyle = { life: 0.11, drag: 5, size: 0.0018, trail: 0.03, grav: 0.3, flicker: 0, from: [5, 3.4, 1.4], to: [4, 1.2, 0.2] };

/** 院子四周的墙，摔炮碰到就炸 */
export const YARD = { left: -6.8, right: 9.7, back: -8.7, front: 7.6, wall: 2.2 };

/** 摔炮：白薄纸裹着砂，拧出一截小尾巴 */
function twist() {
  const g = new THREE.LatheGeometry(new THREE.SplineCurve([[0, -0.016], [0.009, -0.0145], [0.0145, -0.008], [0.015, 0], [0.011, 0.008], [0.004, 0.014], [0.0035, 0.019], [0.007, 0.03], [0.009, 0.036]].map(([x, y]) => new THREE.Vector2(x, y))).getPoints(36), 48), p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + (y > 0.012 ? 0.45 : 0.08) * Math.sin(a * 5 + y * 260); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  g.computeVertexNormals();
  return g;
}

export const snapperModel = () => { const m = new THREE.Mesh(twist(), plain(0xe9dfd0, 0.9)); m.castShadow = m.receiveShadow = true; return m; };

/** 摔炮 */
export class Snapper {
  readonly mesh: THREE.Mesh;
  done = false;
  private t = 0;
  constructor(private w: World, p: THREE.Vector3, private v: THREE.Vector3) {
    this.mesh = snapperModel();
    this.mesh.position.copy(p);
  }
  update(dt: number) {
    const p = this.mesh.position;
    this.t += dt;
    this.v.y -= 9.81 * dt;
    p.addScaledVector(this.v, dt);
    this.mesh.rotation.x += dt * 14;
    const floor = p.y < 0.6 ? groundHeight(p.x, p.z) + 0.02 : 0;
    let hit = p.y <= floor;
    if (hit) p.y = floor;
    else hit = this.w.solid(p);
    if (p.y < YARD.wall) {
      if (p.z < YARD.back && p.z > YARD.back - 1) { p.z = YARD.back; hit = true; }
      if (p.x < YARD.left) { p.x = YARD.left; hit = true; }
      if (p.x > YARD.right) { p.x = YARD.right; hit = true; }
    }
    if (hit) {
      snap(this.w, p, 2);
      this.w.shake(p, 0.25);
      this.w.debris.burst(p, 9, 1.8);
      if (p.y <= floor) this.w.debris.mark(p.x, p.z, range(0.25, 0.4));
      this.w.sound.play('pop', p, { gain: 1.5, rate: 0.85, priority: true });
      this.w.lights.flash(this.w.time, p, [1, 0.8, 0.5], 24, 11);
      this.w.heat({ x: p.x, y: 0.2, z: p.z }, 0.7);
      this.done = true;
    } else if (this.t > 6) this.done = true;
    if (this.done) { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
  }
}
