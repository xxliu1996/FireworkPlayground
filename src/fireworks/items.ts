import * as THREE from 'three';
import type { SparkStyle } from '../render/SparkSystem';
import { landingTime, positionAt } from '../sim/ballistics';
import { onSphere, rand, range } from '../core/random';
import { BURSTS, burst, snap, type BurstKind } from './bursts';
import { Firework } from './Firework';
import type { P3, World } from './world';

/** 印刷包装纸：放射光芒、烫金边、大字和警示小字 */
function label(text: string, bg: string, fg: string, w = 256, h = 256, repeat = 1) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.55 });
  if (typeof document === 'undefined') return m; // Node 测试环境
  const c = document.createElement('canvas');
  c.width = w * repeat; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, c.width, h);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const chars = [...text], fs = Math.min(w * 0.55, (h * 0.62) / chars.length);
  for (let r = 0; r < repeat; r++) {
    const cx = w * (r + 0.5), cy = h * 0.47;
    g.save(); g.beginPath(); g.rect(w * r, 0, w, h); g.clip();
    for (let i = 0; i < 24; i += 2) {
      g.fillStyle = 'rgba(255,190,80,.16)'; g.beginPath(); g.moveTo(cx, cy);
      g.arc(cx, cy, w + h, (i / 24) * Math.PI * 2, ((i + 1) / 24) * Math.PI * 2); g.fill();
    }
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, w * 0.5);
    gr.addColorStop(0, 'rgba(255,220,120,.4)'); gr.addColorStop(1, 'rgba(255,160,40,0)');
    g.fillStyle = gr; g.fillRect(w * r, 0, w, h);
    g.restore();
    g.font = `bold ${fs}px "Kaiti SC","STKaiti","KaiTi",serif`;
    g.lineWidth = fs * 0.09; g.strokeStyle = 'rgba(40,0,0,.7)'; g.fillStyle = fg;
    chars.forEach((ch, i) => { const y = cy + (i - (chars.length - 1) / 2) * fs * 1.04; g.strokeText(ch, cx, y); g.fillText(ch, cx, y); });
    g.font = `${h * 0.05}px sans-serif`; g.fillStyle = 'rgba(255,240,210,.85)';
    g.fillText('点燃后迅速离开', cx, h * 0.87);
  }
  g.fillStyle = fg;
  for (const y of [0.025, 0.95]) { g.fillRect(0, h * y, c.width, h * 0.025); for (let x = 0; x < c.width; x += h * 0.06) g.fillRect(x, h * (y < 0.5 ? 0.06 : 0.92), h * 0.03, h * 0.018); }
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.08})`; g.fillRect(Math.random() * c.width, Math.random() * h, Math.random() * 14, 1); }
  m.map = new THREE.CanvasTexture(c);
  m.map.colorSpace = THREE.SRGBColorSpace; m.map.anisotropy = 4;
  return m;
}
const plain = (color: number, roughness = 0.8, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

/** 银色喷泉 */
export class Fountain extends Firework {
  override radius = 0.22;
  private static DURATION = 15;
  private acc = 0;
  constructor(w: World) {
    super(w);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.13, 0.34, 20, 1).translate(0, 0.17, 0),
      [label('银泉', '#1c3f8f', '#f5d47a', 256, 256, 3), plain(0xc9b48a), plain(0x333333)]);
    body.castShadow = true;
    // 塑料底座、纸筒口、泥封
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.03, 28).translate(0, 0.015, 0), plain(0x1b2c66, 0.35));
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.047, 0.007, 8, 24).rotateX(Math.PI / 2).translate(0, 0.34, 0), plain(0xb79a68));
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
  constructor(w: World, tilt = 0.14) {
    super(w);
    const mound = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1), plain(0xdfe8f5));
    mound.receiveShadow = true;
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.72, 5).translate(0, 0.36, 0), plain(0xb98a4e));
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.2, 10).translate(0.03, 0.62, 0), label('窜天', '#c3221f', '#ffd66b', 128, 256, 2));
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.06, 10).translate(0.03, 0.75, 0), plain(0x2e9e57));
    this.body.add(stick, tube, cone);
    this.group.add(mound, this.body);
    this.tilt = tilt;
    this.addFuse(0.03, 0.5, 0, 0.1);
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
    for (let i = 0; i < 3; i++) this.w.smoke.puff(this.pos, { size: 0.08, grow: 0.7 });
  }
  protected burn(dt: number) {
    const w = this.w, before = this.pos.clone();
    this.dir.x += Math.sin(this.t * 13) * 0.35 * dt; this.dir.z += Math.cos(this.t * 11) * 0.3 * dt;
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
    if (rand() < dt * 26) w.smoke.puff(this.pos, { size: 0.08, grow: 0.7, life: 2.5, alpha: 0.2, up: 0 });
    if (this.t < 1.15) return;
    this.body.visible = false;
    for (let i = 0; i < 90; i++) {
      const d = onSphere(), s = range(6, 13);
      w.sparks.emit(this.pos, d[0] * s, d[1] * s, d[2] * s, FLASH_STAR, 0, range(0.5, 1.2));
    }
    w.sparks.emit(this.pos, 0, 0, 0, { life: 0.12, drag: 1, size: 0.9, trail: 0, grav: 0, flicker: 0, from: [6, 5, 4], to: [5, 2, 0.6] });
    w.smoke.puff(this.pos, { size: 0.4, grow: 2.4, life: 4, alpha: 0.25, up: 0 });
    w.lights.flash(w.time, this.pos, [1, 0.75, 0.4], 160, 6, true);
    w.sound.play('crack', this.pos, { gain: 1.6, priority: true });
    this.finish();
  }
}
const UP = new THREE.Vector3(0, 1, 0);
const TAIL: SparkStyle = { life: 0.5, drag: 2, size: 0.03, trail: 0.05, grav: 0.4, flicker: 0.4, from: [6, 3.6, 1.2], to: [2.4, 0.5, 0.05] };
const FLASH_STAR: SparkStyle = { life: 0.75, drag: 2.6, size: 0.06, trail: 0.08, grav: 0.5, flicker: 0.5, from: [6, 4.6, 2.4], to: [4, 0.9, 0.2] };

/** 大地红：挂起来自下而上炸 */
export class Firecrackers extends Firework {
  override radius = 0.2;
  protected override fuseTime = 1.4;
  private static ROWS = 34;
  private static PER = 4;
  private mesh: THREE.InstancedMesh;
  private spots: THREE.Vector3[] = [];
  private popped = 0;
  private next = 0;
  private swing = 0;
  private top: THREE.Mesh;
  constructor(w: World) {
    super(w);
    const n = Firecrackers.ROWS * Firecrackers.PER, o = new THREE.Object3D();
    this.mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.017, 0.017, 0.085, 10), plain(0xc01a18, 0.6), n);
    this.mesh.frustumCulled = false;
    for (let r = 0; r < Firecrackers.ROWS; r++) for (let j = 0; j < Firecrackers.PER; j++) {
      const a = (j / Firecrackers.PER) * Math.PI * 2 + r * 0.8;
      // 原点是挂钩，从最下面一排开始编号
      const p = new THREE.Vector3(Math.cos(a) * 0.042, -1.98 + (r / (Firecrackers.ROWS - 1)) * 1.7, Math.sin(a) * 0.042);
      o.position.copy(p); o.rotation.set(Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7 + Math.PI); o.updateMatrix();
      this.mesh.setMatrixAt(this.spots.length, o.matrix);
      this.spots.push(p);
    }
    this.top = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.22, 14).translate(0, -0.16, 0), label('大吉', '#c81d1b', '#ffd45e', 192, 256, 3));
    this.group.add(this.mesh, this.top);
    this.addFuse(0, -2.14, 0, 0.14);
  }
  protected burn(dt: number) {
    const w = this.w, zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this.swing += dt * 7;
    this.group.rotation.set(Math.sin(this.swing * 1.3) * 0.05, 0, Math.sin(this.swing) * 0.06);
    this.group.updateWorldMatrix(true, false);
    while (this.t >= this.next && this.popped < this.spots.length) {
      const p = this.mesh.localToWorld(this.spots[this.popped]!.clone());
      this.mesh.setMatrixAt(this.popped++, zero);
      this.mesh.instanceMatrix.needsUpdate = true;
      snap(w, p, range(0.7, 1.15));
      w.debris.burst(p, 6);
      w.sound.play('pop', p, { gain: range(0.6, 1), rate: range(0.85, 1.25) });
      w.lights.flash(w.time, p, [1, 0.66, 0.32], range(17, 26), 11);
      if (this.popped % 6 === 0) { w.heat({ x: p.x, y: 0.2, z: p.z }, 1.1); w.smoke.puff(p, { size: 0.15, grow: 1.8, life: 5, alpha: 0.22, speed: 1.3 }); }
      this.next += range(0.02, 0.085);
    }
    if (this.popped >= this.spots.length && this.t > this.next + 0.25) {
      const p = this.group.localToWorld(new THREE.Vector3(0, -0.2, 0));
      snap(w, p, 3.2);
      w.debris.burst(p, 130, 5);
      w.sound.play('crack', p, { gain: 1.7, rate: 0.75, priority: true });
      w.lights.flash(w.time, p, [1, 0.7, 0.35], 55, 7, true);
      this.top.visible = this.mesh.visible = false;
      this.group.rotation.set(0, 0, 0);
      this.finish();
    }
  }
}

/** 组合礼花：16 发，最后齐射 */
export class Cake extends Firework {
  override radius = 0.42;
  protected override fuseTime = 2;
  private shots: { at: number; x: number; z: number; kind: BurstKind }[] = [];
  constructor(w: World) {
    super(w);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.36, 0.56).translate(0, 0.18, 0),
      [0, 1, 2, 3, 4, 5].map((i) => (i === 2 ? plain(0xb98a3a, 0.4, 0.5) : label(i > 3 ? '福' : '喜', '#b3161b', '#ffcf5a', 512, 330))));
    box.castShadow = box.receiveShadow = true;
    this.group.add(box);
    const tubes = new THREE.InstancedMesh(new THREE.CircleGeometry(0.045, 12).rotateX(-Math.PI / 2), plain(0x1a0f0c), 16);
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
  w.sparks.embers(p, vx, vy, vz, SHELL, { ...TAIL, life: 0.7, size: 0.05 }, 60, flight);
  for (let i = 0; i < 26; i++) w.sparks.emit(p, range(-1.6, 1.6), range(3, 12), range(-1.6, 1.6), TAIL, 0, range(0.3, 0.8), 0.6);
  w.smoke.puff(p, { size: 0.1, grow: 1.1, life: 3, alpha: 0.32, up: 1.6 });
  w.lights.flash(w.time, { x: p.x, y: p.y + 0.6, z: p.z }, [1, 0.6, 0.25], 16, 9);
  w.sound.play('thump', p, { gain: 1.1, priority: true });
  w.lookUp(flight + 2.6);
  w.after(flight, () => burst(w, end, kind, range(1.2, 1.5)));
}
const SHELL: SparkStyle = { life: 1.6, drag: 0.35, size: 0.09, trail: 0.06, grav: 1, flicker: 0.2, from: [5, 3, 1.1], to: [4, 1.8, 0.5] };

/** 仙女棒：按住点燃，跟着鼠标走并留下光轨 */
export class Sparkler {
  readonly group = new THREE.Group();
  static DURATION = 40;
  private t = 0;
  private burned: THREE.Mesh;
  private last?: THREE.Vector3;
  private loop;
  done = false;
  constructor(private w: World) {
    const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0016, 0.34, 5).translate(0, -0.17, 0), plain(0x777777));
    this.burned = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.2, 7).translate(0, -0.1, 0), plain(0x9a9da3));
    this.group.add(wire, this.burned);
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

/** 摔炮 */
export class Snapper {
  readonly mesh: THREE.Mesh;
  done = false;
  private t = 0;
  constructor(private w: World, p: THREE.Vector3, private v: THREE.Vector3) {
    this.mesh = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.05, 6), plain(0xf2e6d8));
    this.mesh.position.copy(p);
  }
  update(dt: number) {
    const p = this.mesh.position;
    this.t += dt;
    this.v.y -= 9.81 * dt;
    p.addScaledVector(this.v, dt);
    this.mesh.rotation.x += dt * 14;
    let hit = p.y <= 0.02;
    if (hit) p.y = 0.02;
    if (p.y < YARD.wall) {
      if (p.z < YARD.back && p.z > YARD.back - 1) { p.z = YARD.back; hit = true; }
      if (p.x < YARD.left) { p.x = YARD.left; hit = true; }
      if (p.x > YARD.right) { p.x = YARD.right; hit = true; }
    }
    if (hit) {
      snap(this.w, p, 1.7);
      this.w.debris.burst(p, 7, 1.6);
      if (p.y < 0.05) this.w.debris.mark(p.x, p.z, range(0.25, 0.4));
      this.w.sound.play('pop', p, { gain: 1.5, rate: 0.85, priority: true });
      this.w.lights.flash(this.w.time, p, [1, 0.8, 0.5], 9, 13);
      this.w.heat({ x: p.x, y: 0.2, z: p.z }, 0.7);
      this.done = true;
    } else if (this.t > 6) this.done = true;
    if (this.done) { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
  }
}
