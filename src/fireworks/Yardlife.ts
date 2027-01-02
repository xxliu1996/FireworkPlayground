import * as THREE from 'three';
import type { SoundName } from '../audio/synth';
import { onSphere, pick, rand, range } from '../core/random';
import { ball, blend, fuzzy, limb, model, sculpt } from '../render/sculpt';
import type { SparkStyle } from '../render/SparkSystem';
import { groundHeight, noise } from '../render/terrain';
import { plain } from './models';
import type { P3, World } from './world';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const dist = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const FLAKE: SparkStyle = { life: 2.2, drag: 2.4, size: 0.011, trail: 0.006, grav: 0.22, flicker: 0, from: [0.5, 0.56, 0.72], to: [0.34, 0.4, 0.55], ground: true };
/** 一蓬雪粉 */
export function powder(w: World, p: P3, n: number, speed: number, size = 0.3) {
  for (let i = 0; i < n; i++) { const d = onSphere(), s = speed * range(0.2, 1); w.sparks.emit(p, d[0] * s, d[1] * s + speed * 0.3, d[2] * s, FLAKE, 0, range(0.4, 1), range(0.5, 1.6)); }
  for (let i = 0; i < Math.ceil(n / 24); i++) { const d = onSphere(); w.plumes.puff(p, [0, 1, 0.4], [0.34, 0.39, 0.5], 0.42, size * 0.4, size * range(1, 2), 0.7, range(0.9, 1.8), 0, [d[0] * speed * 0.5, Math.abs(d[1]) * speed * 0.5, d[2] * speed * 0.5], 0); }
}

// ───────── 雪人
/** 雪人的零件：body/head 是雪，其余会掉 */
export type SnowmanParts = { root: THREE.Group; body: THREE.Object3D; head: THREE.Object3D; nose: THREE.Object3D; scarf: THREE.Object3D; arms: THREE.Object3D };
type Loose = { o: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3; r: number; rest: boolean };

/** 挨炸会一样样掉：先鼻子，再脑袋，最后整个炸散。过一会儿又有人把它堆回来 */
export class Snowman {
  hurt = 0;
  stage: 0 | 1 | 2 | 3 = 0;
  private loose: Loose[] = [];
  private home = new Map<THREE.Object3D, { p: THREE.Vector3; q: THREE.Quaternion }>();
  private chunks: THREE.Group;
  private calm = 0;
  private grow = 1;
  private shiver = 0;
  onFall: (stage: number) => void = () => {};
  onMend: () => void = () => {};
  onMoved: () => void = () => {};

  constructor(private w: World, private s: SnowmanParts, snow: THREE.Material) {
    for (const o of [s.body, s.head, s.nose, s.scarf, s.arms]) this.home.set(o, { p: o.position.clone(), q: o.quaternion.clone() });
    this.chunks = new THREE.Group();
    for (let i = 0; i < 26; i++) {
      const r = range(0.045, 0.15), g = new THREE.IcosahedronGeometry(r, 3), p = g.attributes.position!;
      for (let k = 0; k < p.count; k++) { const f = 0.72 + 0.5 * noise(p.getX(k) / r * 1.3 + i * 7 + 20, p.getY(k) / r * 1.3 + p.getZ(k) / r + 20); p.setXYZ(k, p.getX(k) * f, p.getY(k) * f * 0.85, p.getZ(k) * f); }
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, snow); m.castShadow = m.receiveShadow = true; m.userData.r = r; this.chunks.add(m);
    }
    this.chunks.visible = false;
    s.root.add(this.chunks);
  }
  /** 世界坐标里的点有没有碰到身体 */
  touches(p: P3) {
    const c = this.s.root.position, h = p.y - c.y, d = Math.hypot(p.x - c.x, p.z - c.z);
    if (this.stage === 3) return false;
    return (h > 0 && h < 0.84 && d < 0.56) || (this.stage < 2 && h > 0.7 && h < 1.4 && d < 0.36);
  }
  bang(p: P3, power: number) {
    if (this.stage === 3 || this.grow < 1) return;
    const c = this.s.root.position, d = dist(p, { x: c.x, y: c.y + 0.7, z: c.z });
    if (d > 3.2) return;
    const k = Math.min(0.75, power * 1.9 * (1 - d / 3.2) ** 2);
    if (k < 0.01) return;
    this.hurt += k; this.calm = 0; this.shiver = Math.min(1, this.shiver + k * 3);
    if (k > 0.1) powder(this.w, this.touches(p) || d < 0.9 ? p : { x: c.x, y: c.y + 0.9, z: c.z }, 40, 1.8);
    const away = V(c.x - p.x, 0.3, c.z - p.z).normalize();
    while (this.stage < 3 && this.hurt > [0.2, 0.55, 0.95][this.stage]!) this.fall(away);
  }
  private throw(o: THREE.Object3D, v: THREE.Vector3, r: number) { this.loose.push({ o, v: v.applyQuaternion(this.s.root.quaternion.clone().invert()), w: V(range(-6, 6), range(-6, 6), range(-6, 6)), r, rest: false }); }
  private fall(away: THREE.Vector3) {
    const { s, w } = this, c = s.root.position;
    this.stage++;
    if (this.stage === 1) this.throw(s.nose, V(away.x * 0.8 + range(-0.5, 0.5), 2.2, away.z * 0.8 + 1.2), 0.035);
    if (this.stage === 2) { // 脑袋滚下来
      this.throw(s.head, V(away.x * 1.9 + 0.4, 1.7, away.z * 1.9 + 0.3), 0.3);
      w.sound.play('flop', { x: c.x, y: 1, z: c.z }, { gain: 1, priority: true });
    }
    if (this.stage === 3) {
      s.body.visible = false; this.chunks.visible = true;
      for (const o of this.chunks.children) { const d = onSphere(), a = V(d[0], Math.abs(d[1]), d[2]); o.visible = true; o.position.set(a.x * 0.35, 0.3 + a.y * 0.35, a.z * 0.35); this.throw(o, V(a.x * range(1.5, 4.2) + away.x * 1.4, range(1.6, 4.6), a.z * range(1.5, 4.2) + away.z * 1.4), o.userData.r * 0.75); }
      this.throw(s.scarf, V(away.x + 0.6, 3.6, away.z + 0.8), 0.05); this.throw(s.arms, V(away.x - 0.5, 3, away.z + 0.3), 0.05);
      powder(w, { x: c.x, y: c.y + 0.6, z: c.z }, 260, 4.2, 0.8);
      w.sound.play('flop', { x: c.x, y: 0.6, z: c.z }, { gain: 1.6, rate: 0.7, priority: true });
    }
    this.onFall(this.stage);
  }
  /** 重新堆好 */
  mend() {
    if (!this.stage) return;
    for (const [o, h] of this.home) { o.position.copy(h.p); o.quaternion.copy(h.q); o.visible = true; }
    this.chunks.visible = false; this.loose = [];
    this.stage = 0; this.hurt = 0; this.grow = 0;
    this.onMend();
  }
  update(dt: number) {
    const { s } = this;
    this.calm += dt;
    this.hurt = Math.max(this.stage ? [0, 0.2, 0.55, 0.95][this.stage]! : 0, this.hurt - dt * 0.01);
    if (this.stage && this.calm > 24) this.mend();
    if (this.grow < 1) {
      this.grow = Math.min(1, this.grow + dt / 1.1);
      const g = this.grow, k = g * (1 + 0.35 * Math.sin(g * Math.PI)); // 鼓起来再回弹
      s.root.scale.set(k, k * (1 + 0.12 * Math.sin(g * 9) * (1 - g)), k);
      if (rand() < dt * 20) powder(this.w, { x: s.root.position.x, y: s.root.position.y + 0.2, z: s.root.position.z }, 20, 1.2);
      this.onMoved();
    }
    this.shiver *= Math.exp(-5 * dt);
    if (this.stage < 2) s.head.rotation.z = Math.sin(this.calm * 46) * 0.05 * this.shiver;
    const q = s.root.position, sin = Math.sin(s.root.rotation.y), cos = Math.cos(s.root.rotation.y);
    let moving = false;
    for (const l of this.loose) {
      if (l.rest) continue;
      moving = true;
      l.v.y -= 9.81 * dt;
      const p = l.o.position.addScaledVector(l.v, dt);
      l.o.quaternion.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(l.w.x * dt, l.w.y * dt, l.w.z * dt)));
      const floor = groundHeight(q.x + p.x * cos + p.z * sin, q.z - p.x * sin + p.z * cos) - q.y + l.r;
      if (p.y > floor) continue;
      p.y = floor;
      if (l.v.y < -1.2) { const at = l.o.getWorldPosition(V()); powder(this.w, at, 5, 0.7, 0.12); }
      l.v.set(l.v.x * 0.62, Math.abs(l.v.y) * 0.22, l.v.z * 0.62); l.w.multiplyScalar(0.55);
      if (l.v.lengthSq() < 0.09) { l.rest = true; if (l.o === s.scarf || l.o === s.arms) l.o.rotation.set(0.05, l.o.rotation.y, 0.04); } // 软的东西会摊平
    }
    if (moving) this.onMoved();
  }
}

// ───────── 土狗
const GOLD = 0xc9853f, CREAM = 0xe2c9a0;
function dogModel() {
  const fur = fuzzy(), black = plain(0x0c0a0a, 0.22), root = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group(), tail = new THREE.Group();
  // 矮墩墩的中华田园犬：胸宽、腿短、嘴短，耳朵半折
  const torso = blend(0.08, ball([0, 0.315, 0.12], [0.122, 0.128, 0.13]), ball([0, 0.325, -0.05], [0.112, 0.112, 0.16]), ball([0, 0.325, -0.18], [0.115, 0.12, 0.105]), limb([0, 0.37, 0.16], [0, 0.49, 0.23], 0.092, 0.074));
  body.add(model(sculpt(torso, [-0.17, 0.14, -0.34], [0.17, 0.62, 0.36], 0.0125, (x, y, z) => (y < 0.25 + 0.9 * Math.max(0, z - 0.13) + 0.012 * Math.sin(x * 40) && Math.abs(x) < 0.085 ? CREAM : GOLD)), fur));
  const skull = blend(0.05, ball([0, 0.075, 0.045], [0.104, 0.092, 0.092]), ball([-0.055, 0.045, 0.065], [0.046, 0.046, 0.048]), ball([0.055, 0.045, 0.065], [0.046, 0.046, 0.048]), limb([0, 0.042, 0.11], [0, 0.036, 0.152], 0.046, 0.037), limb([0, 0, 0], [0, 0.05, 0.03], 0.074, 0.08));
  head.add(model(sculpt(skull, [-0.14, -0.09, -0.08], [0.14, 0.2, 0.22], 0.0085, (x, y, z) => (z > 0.07 && y < 0.07 - Math.abs(x) * 0.35 || y < 0.015 && z > 0.02 ? CREAM : GOLD)), fur));
  // 沿着方向走到皮毛表面，五官才不会陷进去
  const skin = (dx: number, dy: number, dz: number) => { const d = V(dx, dy, dz).normalize(), p = V(0, 0.07, 0.04); for (let i = 0; i < 40; i++) p.addScaledVector(d, -skull(p.x, p.y, p.z) * 0.8); return p; };
  const ears: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Group(), g = sculpt(blend(0.02, ball([0, 0.018, 0], [0.036, 0.036, 0.014]), limb([0, 0.035, 0], [s * 0.008, 0.06, 0.012], 0.022, 0.014), limb([s * 0.008, 0.06, 0.012], [s * 0.014, 0.052, 0.04], 0.014, 0.007)), [-0.06, -0.03, -0.03], [0.06, 0.1, 0.06], 0.006, () => 0x8a5226);
    e.add(model(g, fur)); e.position.set(s * 0.068, 0.138, 0.03); e.rotation.set(0, s * 0.3, -s * 0.32); head.add(e); ears.push(e);
    const q = skin(s * 0.46, 0.2, 1), eye = new THREE.Mesh(new THREE.SphereGeometry(0.0165, 16, 12), black); eye.position.copy(q); head.add(eye);
    const spot = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 8, 6), new THREE.MeshBasicMaterial({ color: 0xcfd8ee })); spot.position.copy(q).add(V(0.004, 0.007, 0.0135)); head.add(spot);
    const brow = new THREE.Mesh(new THREE.SphereGeometry(0.0125, 10, 8).scale(1.2, 0.7, 0.5), plain(CREAM, 1)); brow.position.copy(skin(s * 0.42, 0.52, 1)); head.add(brow);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.018, 14, 10).scale(1.2, 0.85, 0.8), black); nose.position.set(0, 0.054, 0.186); head.add(nose);
  const lick = new THREE.Mesh(new THREE.SphereGeometry(0.016, 12, 8).scale(0.9, 1.3, 0.35), plain(0xc2555a, 0.5)); lick.position.set(0, 0.0, 0.166); lick.rotation.x = -0.2; head.add(lick);
  head.position.set(0, 0.49, 0.22);
  const curl = [[0, 0, 0], [0, 0.07, -0.05], [0.01, 0.14, -0.045], [0.022, 0.175, 0.005], [0.03, 0.155, 0.05]] as const;
  tail.add(model(sculpt(blend(0.03, ...curl.slice(1).map((p, i) => limb(curl[i]!, p, 0.026 + 0.005 * Math.sin(i), 0.029 - i * 0.003))), [-0.06, -0.05, -0.12], [0.09, 0.23, 0.11], 0.0095, (_x, y, z) => (z > 0.0 && y > 0.1 ? CREAM : GOLD)), fur));
  tail.position.set(0, 0.39, -0.25); tail.scale.setScalar(1.15);
  const legs = ([[-1, 1], [1, 1], [-1, -1], [1, -1]] as const).map(([s, f]) => {
    const l = new THREE.Group(), bend = f > 0 ? 0 : -0.045;
    const g = sculpt(blend(0.03, limb([0, 0, 0], [0, -0.14, bend * 0.4 + 0.01], f > 0 ? 0.044 : 0.056, 0.029), limb([0, -0.14, bend * 0.4 + 0.01], [0, -0.325, bend], 0.029, 0.02), ball([0, -0.335, bend + 0.018], [0.027, 0.019, 0.038])), [-0.08, -0.37, -0.11], [0.08, 0.07, 0.08], 0.0095, (_x, y) => (y < -0.235 ? CREAM : GOLD));
    l.add(model(g, fur)); l.scale.set(1.35, 0.74, 1.3); l.position.set(s * 0.07, 0.264, f > 0 ? 0.14 : -0.17); body.add(l);
    return l;
  });
  body.add(head, tail); root.add(body);
  return { root, body, head, tail, legs, ears };
}
function kennelModel() {
  const g = new THREE.Group(), wood = new THREE.MeshStandardMaterial({ roughness: 0.92, vertexColors: true }), dark = plain(0x0b0807, 1), snow = plain(0xdbe3f0, 0.95);
  const plank = (w: number, h: number, d: number, x: number, y: number, z: number, rz = 0) => {
    const b = new THREE.BoxGeometry(w, h, d, 4, 4, 4), p = b.attributes.position!, c = new THREE.Color(), col: number[] = [], k = range(0.75, 1.15);
    for (let i = 0; i < p.count; i++) { const v = noise(p.getX(i) * (w > h ? 4 : 30) + x * 20 + 50, p.getY(i) * (w > h ? 40 : 4) + p.getZ(i) * 9 + y * 20 + 50); c.set(0x7a4c2c).multiplyScalar(k * (0.55 + 0.75 * v)); col.push(c.r, c.g, c.b); }
    b.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = model(b, wood); m.position.set(x, y, z); m.rotation.z = rz; g.add(m);
  };
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) plank(0.03, 0.112, 0.9, s * 0.4, 0.1 + i * 0.116, 0);
  for (let i = 0; i < 5; i++) plank(0.8, 0.112, 0.03, 0, 0.1 + i * 0.116, -0.44);
  // 正面留出拱门
  for (const s of [-1, 1]) for (const i of [0, 1]) plank(0.082, 0.6, 0.03, s * (0.36 - i * 0.086), 0.33, 0.44);
  plank(0.52, 0.1, 0.03, 0, 0.585, 0.44); plank(0.5, 0.11, 0.03, 0, 0.7, 0.44); plank(0.3, 0.11, 0.03, 0, 0.805, 0.44);
  plank(0.5, 0.11, 0.03, 0, 0.7, -0.44); plank(0.3, 0.11, 0.03, 0, 0.805, -0.44);
  const inside = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.6, 0.85).translate(0, 0.33, 0), dark); (inside.material as THREE.Material).side = THREE.BackSide; g.add(inside);
  for (const s of [-1, 1]) {
    plank(0.62, 0.032, 1.08, s * 0.25, 0.79, 0.02, -s * 0.72);
    const cap = sculpt(blend(0.05, ...[-0.42, -0.2, 0.02, 0.24, 0.46].map((z, i) => ball([0, 0.012 + 0.006 * (i % 2), z], [0.3, 0.05 + 0.012 * ((i * 7) % 3), 0.17]))), [-0.34, 0, -0.64], [0.34, 0.1, 0.66], 0.022, () => 0xffffff);
    const m = model(cap, snow); m.position.set(s * 0.262, 0.806, 0.02); m.rotation.z = -s * 0.72; g.add(m);
  }
  const ridge = model(new THREE.CapsuleGeometry(0.06, 1.0, 6, 14).rotateX(Math.PI / 2).scale(1.3, 0.7, 1), snow); ridge.position.set(0, 0.99, 0.02); g.add(ridge);
  const board = model(new THREE.BoxGeometry(0.2, 0.085, 0.014), plain(0xb3211c, 0.7)); board.position.set(0, 0.7, 0.463); g.add(board);
  const bowl = model(new THREE.LatheGeometry([[0, 0.01], [0.07, 0.01], [0.09, 0.05], [0.1, 0.055], [0.082, 0], [0, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 26), plain(0xcfd6dd, 0.35, 0.5)); bowl.position.set(0.58, 0.0, 0.5); g.add(bowl);
  return g;
}
export const KENNEL = { x: 3.05, z: -7.1 };
const OUT = V(2.15, 0, -5.7), DOOR = V(KENNEL.x, 0, KENNEL.z + 0.78), IN = V(KENNEL.x, 0, KENNEL.z + 0.06);

/** 平时站在窝边摇尾巴；听见响动越积越怕，钻进狗窝只露个脑袋，安静了才出来 */
export class Dog {
  readonly group = new THREE.Group();
  state: 'out' | 'fleeing' | 'hiding' | 'returning' = 'out';
  fear = 0;
  private m = dogModel();
  private way: THREE.Vector3[] = [];
  private pace = 0;
  private quiet = 99;
  private t = rand() * 9;
  private perk = 0;
  private glad = 0;
  private look?: P3;
  private crouch = 0;
  onHide: () => void = () => {};
  onOut: () => void = () => {};
  constructor(private w: World) {
    const k = kennelModel(); k.position.set(KENNEL.x, groundHeight(KENNEL.x, KENNEL.z + 0.3) - 0.01, KENNEL.z);
    this.m.root.scale.setScalar(1.15); this.m.root.position.copy(OUT); this.m.root.rotation.y = -0.45;
    this.group.add(k, this.m.root);
  }
  get position() { return this.m.root.position; }
  hear(loud: number, p: P3) {
    this.fear += loud;
    if (loud > 0.02) { this.quiet = 0; this.perk = 1; this.look = { ...p }; }
    if (this.fear > 0.3 && (this.state === 'out' || this.state === 'returning')) {
      this.state = 'fleeing'; this.way = [DOOR.clone(), IN.clone()];
      this.w.sound.play('bark', this.position, { gain: 0.9, rate: 1.25, priority: true });
      this.onHide();
    }
  }
  /** 有人点着了引线：竖起耳朵看 */
  watch(p: P3) { this.perk = 1; this.look = { ...p }; this.quiet = Math.max(this.quiet, 1); }
  /** 被叫了一声 */
  call() {
    this.w.sound.play('bark', this.position, { gain: 1, priority: true });
    this.w.after(0.32, () => this.w.sound.play('bark', this.position, { gain: 0.8, rate: 1.1, priority: true }));
    this.glad = 3; this.look = { ...this.w.eye };
  }
  update(dt: number) {
    const { root, body, head, tail, legs, ears } = this.m, p = root.position;
    this.t += dt; this.quiet += dt;
    this.fear = Math.max(0, this.fear - dt * 0.35); this.perk = Math.max(0, this.perk - dt * 0.4); this.glad = Math.max(0, this.glad - dt);
    const next = this.way[0], scared = this.state === 'fleeing';
    let turn = 0, speed = 0;
    if (next) {
      const dx = next.x - p.x, dz = next.z - p.z, d = Math.hypot(dx, dz);
      speed = scared ? 3.6 : 0.9;
      if (d < speed * dt + 0.02) this.way.shift();
      else { p.x += (dx / d) * speed * dt; p.z += (dz / d) * speed * dt; turn = Math.atan2(dx, dz); }
      if (!this.way.length) { if (scared) this.state = 'hiding'; else if (this.state === 'returning') { this.state = 'out'; this.glad = 2; this.onOut(); } }
    } else if (this.state === 'hiding') {
      turn = 0.08; // 进去以后掉头朝外
      if (this.quiet > 7) { this.state = 'returning'; this.way = [DOOR.clone(), OUT.clone()]; }
    } else turn = -0.45;
    const r = root.rotation.y;
    root.rotation.y = r + Math.atan2(Math.sin(turn - r), Math.cos(turn - r)) * ease(scared ? 14 : 6, dt);
    const hide = this.state === 'hiding' || (next && p.z < DOOR.z + 0.4 && Math.abs(p.x - DOOR.x) < 0.5) ? 1 : 0; // 低头钻门
    this.crouch += (hide - this.crouch) * ease(6, dt);
    p.y = groundHeight(p.x, p.z) + 0.008 - 0.15 * this.crouch;
    // 步子
    this.pace += dt * speed * (scared ? 5.2 : 9);
    const swing = Math.min(1, speed) * (scared ? 0.85 : 0.42);
    legs.forEach((l, i) => { const ph = this.pace + (scared ? (i < 2 ? 0 : Math.PI) + (i % 2) * 0.5 : (i === 0 || i === 3 ? 0 : Math.PI)); l.rotation.x = Math.sin(ph) * swing + (i < 2 ? -1 : 1) * 1.1 * this.crouch; });
    body.position.y = scared && speed ? Math.abs(Math.sin(this.pace)) * 0.06 : 0;
    body.position.x = hide * Math.sin(this.t * 52) * 0.0035; // 发抖
    body.scale.y = 1 + 0.008 * Math.sin(this.t * 3.2);
    // 头：看向动静，害怕时压低
    let yaw = Math.sin(this.t * 0.5) * 0.25 * (1 - hide), pitch = Math.sin(this.t * 0.8) * 0.05;
    if (this.look && (this.perk > 0 || this.glad > 0) && !speed) {
      yaw = Math.max(-1, Math.min(1, Math.atan2(Math.sin(Math.atan2(this.look.x - p.x, this.look.z - p.z) - root.rotation.y), Math.cos(Math.atan2(this.look.x - p.x, this.look.z - p.z) - root.rotation.y))));
      pitch = -Math.max(-0.2, Math.min(0.55, Math.atan2(this.look.y - 0.6, Math.hypot(this.look.x - p.x, this.look.z - p.z)))) * (1 - hide);
    }
    head.rotation.y += (yaw - head.rotation.y) * ease(7, dt); head.rotation.x += (pitch + 0.12 * hide - head.rotation.x) * ease(7, dt);
    head.rotation.z = this.glad > 0 ? Math.sin(this.t * 5) * 0.16 : 0;
    head.position.y = 0.49 - 0.09 * this.crouch; head.position.z = 0.22 + 0.09 * this.crouch;
    const back = this.crouch * 1.15 + (scared ? 0.9 : 0) - this.perk * 0.12;
    ears.forEach((e, i) => { e.rotation.x = -back + (rand() < dt * 0.4 ? 0.3 : 0); e.rotation.z = (i ? -1 : 1) * (0.32 + back * 0.3); });
    const happy = this.state === 'out' ? (this.glad > 0 ? 1 : 0.42) : 0;
    tail.rotation.z = Math.sin(this.t * (this.glad > 0 ? 19 : 9)) * 0.55 * happy; tail.rotation.x = scared || hide ? -1.9 : 0;
  }
}

// ───────── 墙头的小孩
function kidModel() {
  const cloth = fuzzy(), g = new THREE.Group(), head = new THREE.Group(), SKIN = 0xe3a583, COAT = 0xa81e22, HAT = 0xd98a1c;
  const coat = blend(0.05, ball([0, -0.16, 0], [0.19, 0.17, 0.13]), limb([-0.15, -0.1, 0.02], [-0.19, -0.02, 0.13], 0.066, 0.055), limb([0.15, -0.1, 0.02], [0.19, -0.02, 0.13], 0.066, 0.055));
  g.add(model(sculpt(coat, [-0.3, -0.38, -0.18], [0.3, 0.08, 0.24], 0.014, (x, y, z) => (Math.sin(x * 60) * Math.sin(y * 60 + 1) * Math.sin(z * 40 + 1) > 0.5 ? 0xe0a63a : COAT)), cloth));
  const mitts = [-1, 1].map((s) => { const m = model(sculpt(ball([0, 0, 0], [0.05, 0.04, 0.052]), [-0.07, -0.06, -0.07], [0.07, 0.06, 0.07], 0.009, () => 0x2f6b4a), cloth); m.position.set(s * 0.195, 0.0, 0.18); g.add(m); return m; });
  const scarf = model(new THREE.TorusGeometry(0.085, 0.036, 10, 30).rotateX(Math.PI / 2), plain(0xe8dcc4, 1)); scarf.position.y = 0.015; g.add(scarf);
  const face = blend(0.03, ball([0, 0.14, 0], [0.118, 0.122, 0.112]), ball([-0.062, 0.1, 0.055], [0.042, 0.036, 0.042]), ball([0.062, 0.1, 0.055], [0.042, 0.036, 0.042]), ball([0, 0.118, 0.115], [0.014, 0.012, 0.012]));
  head.add(model(sculpt(face, [-0.15, 0, -0.14], [0.15, 0.29, 0.15], 0.009, (x, y, z) => (z > 0.05 && Math.hypot(Math.abs(x) - 0.066, (y - 0.1) * 1.3) < 0.03 ? 0xd97a66 : SKIN)), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })));
  // 虎头帽
  const hat = blend(0.03, ball([0, 0.185, -0.022], [0.14, 0.125, 0.132]), limb([-0.118, 0.14, -0.01], [-0.112, 0.05, 0.0], 0.034, 0.024), limb([0.118, 0.14, -0.01], [0.112, 0.05, 0.0], 0.034, 0.024), ball([-0.098, 0.3, -0.02], [0.044, 0.046, 0.022]), ball([0.098, 0.3, -0.02], [0.044, 0.046, 0.022]), limb([-0.1, 0.208, 0.07], [0.1, 0.208, 0.07], 0.026));
  const cut: typeof hat = (x, y, z) => Math.max(hat(x, y, z), -Math.max(Math.hypot(x * 0.98, (y - 0.115) * 1.02) - 0.094, 0.0 - z));
  head.add(model(sculpt(cut, [-0.18, 0, -0.18], [0.18, 0.37, 0.14], 0.0095, (x, y, z) => {
    if (z > 0.04 && y > 0.18 && y < 0.24 && Math.abs(x) < 0.12) return 0xefe2cc;
    if (y > 0.27 && Math.abs(x) > 0.07 && z > -0.012) return 0xd9605a;
    return Math.abs(Math.sin(y * 62 + Math.abs(x) * 30)) < 0.3 && z < 0.07 ? 0x3a2210 : HAT;
  }), cloth));
  const ink = plain(0x120d0b, 0.3);
  const eyes = [-1, 1].map((s) => { const e = new THREE.Mesh(new THREE.SphereGeometry(0.0155, 14, 10).scale(1, 1.15, 0.6), ink); e.position.set(s * 0.042, 0.142, 0.106); head.add(e);
    const k = new THREE.Mesh(new THREE.SphereGeometry(0.004, 6, 5), new THREE.MeshBasicMaterial({ color: 0xe6ecff })); k.position.set(s * 0.042 + 0.005, 0.149, 0.1165); head.add(k); return e; });
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.02, 14, 10).scale(1.1, 1, 0.5), plain(0x5c1512, 0.6)); mouth.position.set(0, 0.077, 0.103); head.add(mouth);
  for (const s of [-1, 0, 1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.052 - Math.abs(s) * 0.008, 0.008, 0.008), ink); b.position.set(0, 0.266 + s * 0.02, 0.112 - s * 0.012 - (s > 0 ? 0.012 : 0)); head.add(b); } // 帽子上的“王”
  const stroke = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.046, 0.008), ink); stroke.position.set(0, 0.266, 0.11); stroke.rotation.x = -0.4; head.add(stroke);
  g.add(head);
  return { g, head, mitts, mouth, eyes };
}
const CHEERS = ['再来一个！再来一个！', '哇——真好看！', '叔叔，还有吗？', '我也想放！', '这个厉害！'], LOUD = ['响不响！再来一挂！', '耳朵都嗡嗡的！', '好响啊，再来！'];
/** 扒着墙头看热闹：近处一响就缩下去，放完了冒出来喊 */
export class Kid {
  readonly group = new THREE.Group();
  /** 0 缩在墙后，1 趴在墙头 */
  up = 0;
  private m = kidModel();
  private duck = 3;
  private cheer = 0;
  private t = rand() * 9;
  private said = -9;
  private blink = 2;
  onSay: (text: string, at: THREE.Vector3) => void = () => {};
  constructor(private w: World, private base: THREE.Vector3) { this.m.g.scale.setScalar(1.6); this.group.add(this.m.g); this.place(0); }
  private place(hop: number) { this.m.g.position.set(this.base.x, this.base.y - 0.85 * (1 - this.up) + hop, this.base.z); }
  get mouth() { return this.m.head.localToWorld(V(0, 0.42, 0)); }
  hear(loud: number) { if (loud > 0.1) { this.duck = Math.max(this.duck, 1.1); this.cheer = 0; } }
  say(text: string, gap = 7) {
    if (this.t - this.said < gap) return;
    this.said = this.t; this.duck = Math.min(this.duck, 0.3);
    this.w.after(this.up > 0.7 ? 0 : 0.7, () => { this.cheer = 2.4; this.onSay(text, this.mouth); });
  }
  applaud(loud: boolean) { this.say(pick(loud ? LOUD : CHEERS)); }
  update(dt: number) {
    const { head, mitts, mouth, eyes } = this.m;
    this.t += dt; this.duck -= dt; this.cheer = Math.max(0, this.cheer - dt); this.blink -= dt;
    this.up += ((this.duck > 0 ? 0 : 1) - this.up) * ease(this.duck > 0 ? 13 : 4.5, dt);
    const c = Math.min(1, this.cheer * 2), hop = c * Math.abs(Math.sin(this.t * 9)) * 0.07;
    this.place(hop);
    mitts.forEach((m, i) => { const s = i ? 1 : -1; m.position.y = c * (0.2 + 0.07 * Math.sin(this.t * 15 + i * 2)) - hop * (1 - c); m.position.x = s * (0.195 + 0.03 * c); m.position.z = 0.18 - 0.05 * c; });
    // 有东西在天上就抬头看
    const sky = this.w.skyUntil > this.w.time;
    head.rotation.x += ((sky ? -0.42 : 0.1) - head.rotation.x) * ease(4, dt); head.rotation.y = Math.sin(this.t * 0.6) * 0.3 * (1 - c);
    const open = Math.max(c * (0.6 + 0.4 * Math.abs(Math.sin(this.t * 11))), sky ? 0.7 : 0);
    mouth.scale.set(1, 0.18 + 0.9 * open, 1);
    if (this.blink < 0) this.blink = range(2, 5);
    for (const e of eyes) e.scale.y = this.blink < 0.11 ? 0.12 : 1;
  }
}

// ───────── 合在一起
const LOUD_OF: Partial<Record<SoundName, number>> = { boom: 0.5, crack: 0.42, pop: 0.09, thump: 0.3, crackle: 0.12, whistle: 0.15 };
export class Yardlife {
  readonly group = new THREE.Group();
  readonly snowman: Snowman;
  readonly dog: Dog;
  readonly kid: Kid;
  private shed = 0;
  /** loose 是屋檐、树枝这些会震下雪来的地方 */
  constructor(private w: World, parts: SnowmanParts, snow: THREE.Material, kidAt: THREE.Vector3, private loose: [THREE.Vector3, number][], private jolt: (k: number) => void) {
    this.snowman = new Snowman(w, parts, snow); this.dog = new Dog(w); this.kid = new Kid(w, kidAt);
    this.group.add(this.dog.group, this.kid.group);
    this.snowman.onFall = (n) => { if (n === 2) this.kid.say('雪人的头掉啦！', 1); if (n === 3) this.kid.say('啊！我的雪人！', 1); };
    this.snowman.onMend = () => this.kid.say('雪人堆好了，不许再炸！', 1);
  }
  solid(p: P3) { return this.snowman.touches(p); }
  hear(n: SoundName, p: P3, gain = 1) {
    const k = (LOUD_OF[n] ?? 0) * Math.min(1.6, gain);
    if (!k) return;
    this.dog.hear(k / (1 + (dist(p, this.dog.position) / 9) ** 2), p);
    this.kid.hear(k / (1 + (dist(p, this.kid.mouth) / 6) ** 2));
  }
  bang(p: P3, power: number) {
    this.snowman.bang(p, power);
    const k = power / (1 + (Math.hypot(p.x, p.z + 5) / 9) ** 2);
    this.jolt(k);
    if (k < 0.25 || this.shed > 0) return;
    this.shed = 0.7; // 大响把房檐和树上的雪震下来
    for (const [c, wide] of this.loose) for (let i = 0; i < 4; i++) { const q = { x: c.x + range(-wide, wide), y: c.y, z: c.z + range(-0.15, 0.15) }; this.w.after(range(0, 0.5), () => powder(this.w, q, 16, 0.4, 0.22)); }
  }
  update(dt: number) { this.shed -= dt; this.snowman.update(dt); this.dog.update(dt); this.kid.update(dt); }
}
