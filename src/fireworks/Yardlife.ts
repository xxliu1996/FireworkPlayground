import * as THREE from 'three';
import type { SoundName } from '../audio/synth';
import { onSphere, pick, rand, range } from '../core/random';
import { ball, blend, model, sculpt } from '../render/sculpt';
import type { Actor, Assets } from '../render/assets';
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
export type SnowmanParts = { root: THREE.Group; body: THREE.Object3D; head: THREE.Object3D; hat: THREE.Object3D; nose: THREE.Object3D; scarf: THREE.Object3D; arms: THREE.Object3D };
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
    for (const o of [s.body, s.head, s.hat, s.nose, s.scarf, s.arms]) this.home.set(o, { p: o.position.clone(), q: o.quaternion.clone() });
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
    return (h > 0 && h < 0.7 && d < 0.5) || (h >= 0.7 && h < 1.08 && d < 0.38) || (this.stage < 2 && h > 0.9 && h < 1.5 && d < 0.3);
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
      this.throw(s.head, V(away.x * 1.9 + 0.4, 1.7, away.z * 1.9 + 0.3), 0.215);
      this.throw(s.hat, V(away.x * 1.2 - 0.4, 3.4, away.z * 1.2 + 0.5), 0.07);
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
    if (this.stage < 2) s.head.rotation.z = s.hat.rotation.z = Math.sin(this.calm * 46) * 0.05 * this.shiver;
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
      if (l.v.lengthSq() < 0.09) { l.rest = true; if (l.o === s.scarf || l.o === s.arms || l.o === s.hat) l.o.rotation.set(0.05, l.o.rotation.y, 0.04); } // 软的东西会摊平
    }
    if (moving) this.onMoved();
  }
}

// ───────── 土狗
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
const SPOT = V(2.05, 0, -5.75);
const clipOf = (a: Actor, n: string) => a.animations.find((c) => c.name.includes(n));
/** 让骨头 b 指向世界方向 d（c 是它的下一节） */
function aim(b: THREE.Object3D, c: THREE.Object3D, d: THREE.Vector3) {
  b.updateWorldMatrix(true, true);
  const p = b.getWorldPosition(V()), now = c.getWorldPosition(V()).sub(p).normalize();
  twist(b, new THREE.Quaternion().setFromUnitVectors(now, d.clone().normalize()));
}
/** 在世界坐标里把骨头再转 q */
function twist(b: THREE.Object3D, q: THREE.Quaternion) {
  const up = b.parent!.getWorldQuaternion(new THREE.Quaternion());
  b.quaternion.premultiply(up.clone().invert().multiply(q).multiply(up));
}

/** 夜里背光也要看得清眉眼：按本身的颜色垫一点亮 */
function fill(o: THREE.Object3D, k: number) {
  const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
  if (m) { m.emissive = m.map ? new THREE.Color(0xffffff) : m.color.clone(); m.emissiveMap = m.map; m.emissiveIntensity = k; }
}

type Pose = 'sitting' | 'standing' | 'lie' | 'shake' | 'rollover' | 'play_dead';
const TRICKS: Pose[] = ['shake', 'rollover', 'play_dead'];
/** 蹲在窝边看热闹：点引线时站起来，响得厉害就趴下，叫它会表演一手。动作都是模型自带的，不挪窝 */
export class Dog {
  readonly group = new THREE.Group();
  state: 'sit' | 'stand' | 'down' | 'trick' = 'sit';
  fear = 0;
  private mix: THREE.AnimationMixer;
  private acts = new Map<Pose, THREE.AnimationAction>();
  private now?: THREE.AnimationAction;
  private head?: THREE.Object3D;
  private quiet = 99;
  private left = 0;
  private trick = 0;
  private perk = 0;
  private yaw = 0;
  private nod = 0;
  private barked = -9;
  private t = 0;
  private settle = 0;
  private look: P3 = { x: 0, y: 1, z: 6 };
  onMoved: () => void = () => {};
  constructor(private w: World, actor: Actor) {
    const k = kennelModel(), d = actor.scene; k.position.set(KENNEL.x, groundHeight(KENNEL.x, KENNEL.z + 0.3) - 0.01, KENNEL.z);
    d.position.set(SPOT.x, groundHeight(SPOT.x, SPOT.z) + 0.004, SPOT.z); d.rotation.y = -0.2; d.scale.setScalar(0.0074);
    d.traverse((o) => {
      o.castShadow = o.receiveShadow = true; o.frustumCulled = false;
      if (o.name.startsWith('head_jnt')) this.head = o;
      fill(o, 0.17);
    });
    this.group.add(k, d);
    this.mix = new THREE.AnimationMixer(d);
    for (const n of ['sitting', 'standing', ...TRICKS] as Pose[]) { const c = clipOf(actor, n); if (c) this.acts.set(n, this.mix.clipAction(c)); }
    const roll = clipOf(actor, 'rollover');
    if (roll) { const c = roll.clone(); c.name = 'lie'; const a = this.mix.clipAction(c); a.timeScale = 0; this.acts.set('lie', a); } // 打滚那段的后半截是趴着，时间由 update 来回推
    this.pose('sitting', 0);
    this.at = d.position;
  }
  private at: THREE.Vector3;
  get position() { return this.at; }
  private pose(n: Pose, fade = 0.5) {
    const a = this.acts.get(n);
    this.settle = fade + 0.1;
    if (!a || a === this.now) return;
    a.reset().setEffectiveWeight(1).play();
    if (TRICKS.includes(n)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    if (this.now) this.now.crossFadeTo(a, fade, false);
    this.now = a;
  }
  private bark(rate = 1.12) {
    if (this.t - this.barked < 0.35) return;
    this.barked = this.t; this.nod = 1;
    this.w.sound.play('bark', { x: this.at.x, y: 0.5, z: this.at.z }, { gain: 0.9, rate, priority: true });
  }
  hear(loud: number, p: P3) {
    this.fear += loud;
    if (loud > 0.02) { this.quiet = 0; this.perk = 1; this.look = { ...p }; }
    if (this.fear > 0.3 && this.state !== 'down') { this.state = 'down'; this.pose('lie', 0.32); }
  }
  /** 有人点着了引线：站起来看 */
  watch(p: P3) {
    this.perk = 2; this.look = { ...p };
    if (this.state === 'sit') { this.state = 'stand'; this.left = 6; this.pose('standing', 0.6); }
  }
  /** 叫它一声：应一声，轮着来握手、打滚、装死 */
  call() {
    if (this.t - this.barked < 1) return;
    this.look = { ...this.w.eye }; this.perk = 1;
    this.bark();
    if (this.state === 'down' || this.state === 'trick') return;
    const n = TRICKS[this.trick++ % TRICKS.length]!;
    this.w.after(0.45, () => {
      if (this.state === 'down') return;
      this.state = 'trick'; this.left = (this.acts.get(n)?.getClip().duration ?? 1) - 0.1;
      this.pose(n, 0.45);
    });
  }
  update(dt: number) {
    this.t += dt; this.quiet += dt; this.left -= dt; this.settle -= dt;
    this.fear = Math.max(0, this.fear - dt * 0.35); this.perk = Math.max(0, this.perk - dt * 0.4); this.nod *= Math.exp(-9 * dt);
    if (this.state === 'down') { if (this.quiet > 6) { this.state = 'sit'; this.pose('sitting', 0.8); this.w.after(0.9, () => this.bark()); } }
    else if (this.state !== 'sit' && this.left <= 0) { this.state = 'sit'; this.pose('sitting', 0.6); }
    const lie = this.acts.get('lie');
    if (lie) lie.time = 5.4 + 1.9 * Math.sin(this.t * 0.6);
    this.mix.update(dt);
    if (this.settle > 0 || this.state === 'trick') this.onMoved();
    if (!this.head) return;
    // 动作之外再把头转向动静
    const want = this.perk > 0 && this.state !== 'trick' ? Math.atan2(this.look.x - this.at.x, this.look.z - this.at.z) + 0.2 : 0;
    this.yaw += (Math.max(-0.8, Math.min(0.8, Math.atan2(Math.sin(want), Math.cos(want)))) - this.yaw) * ease(5, dt);
    twist(this.head, new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.22 * this.nod, this.yaw, 0)));
  }
}

// ───────── 墙头的小孩
const SCALE = 5.7; // 原模型只有 26 厘米高
/** 给模型穿上过年的红棉袄、围巾和毛线帽 */
function dress(actor: Actor, knit?: THREE.Object3D) {
  const g = new THREE.Group(), girl = actor.scene, bone = (n: string) => { let r: THREE.Object3D | undefined; girl.traverse((o) => { if (o.name.replace(/[\s_]/g, '').includes(n)) r ??= o; }); return r; };
  girl.scale.setScalar(SCALE); girl.rotation.y = -Math.PI / 2; g.add(girl); g.updateMatrixWorld(true);
  girl.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    o.castShadow = o.receiveShadow = true; o.frustumCulled = false;
    const mat = o.material as THREE.MeshStandardMaterial;
    if (!mat.name.startsWith('Jersey')) { fill(o, 0.17); return; }
    // 棉袄：把原来的毛衣沿法线鼓起来，一棱一棱地絮着棉花
    const p = o.geometry.attributes.position!, n = o.geometry.attributes.normal!, out = new Float32Array(p.count * 3), box = new THREE.Box3().setFromBufferAttribute(p as THREE.BufferAttribute), s = box.getSize(V()), fat = Math.max(s.x, s.y, s.z) * 0.02;
    for (let i = 0; i < p.count; i++) { const k = fat * (1 + 0.28 * Math.sin((p.getX(i) / s.x) * 95)); out[i * 3] = p.getX(i) + n.getX(i) * k; out[i * 3 + 1] = p.getY(i) + n.getY(i) * k; out[i * 3 + 2] = p.getZ(i) + n.getZ(i) * k; }
    o.geometry = o.geometry.clone().setAttribute('position', new THREE.BufferAttribute(out, 3));
    o.material = new THREE.MeshPhysicalMaterial({ map: mat.map, color: 0xd8241f, roughness: 0.7, sheen: 0.5, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xff8a70) });
  });
  const neck = bone('Neck003'), chest = bone('Ribcage001');
  if (knit && neck && chest) { // 围巾和雪人那条是同一个织法，换成米白色
    const s = knit.clone(), b = new THREE.Box3().setFromObject(s), w = b.getSize(V()).x, c = b.getCenter(V()), hold = new THREE.Group();
    s.position.sub(c); hold.add(s); hold.scale.setScalar(0.34 / w); hold.scale.y *= 0.85;
    hold.position.copy(neck.getWorldPosition(V())).add(V(0, -0.035, 0.012));
    s.traverse((o) => { if (o instanceof THREE.Mesh) { const m = (o.material as THREE.MeshStandardMaterial).clone(); m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = vec3(0.86, 0.78, 0.62) * clamp(dot(diffuseColor.rgb, vec3(0.8, 0.5, 0.5)) * 2.1, 0.25, 1.15);'); }; o.material = m; o.castShadow = true; } });
    g.add(hold); hold.updateMatrixWorld(true); chest.attach(hold);
  }
  return { g, girl, bone };
}
const CHEERS = ['再来一个！再来一个！', '哇——真好看！', '叔叔，还有吗？', '我也想放！', '这个厉害！'], LOUD = ['响不响！再来一挂！', '吓我一跳！', '好响啊，再来！'];
/** 扒着墙头看热闹：近处一响就缩下去，放完了冒出来喊 */
export class Kid {
  readonly group = new THREE.Group();
  /** 0 缩在墙后，1 趴在墙头 */
  up = 0;
  private m: ReturnType<typeof dress>;
  private duck = 3;
  private cheer = 0;
  private lift = 0;
  private tilt = 0;
  private t = rand() * 9;
  private said = -9;
  private bones: [THREE.Object3D, THREE.Quaternion][] = [];
  onSay: (text: string, at: THREE.Vector3) => void = () => {};
  /** base 是墙头上她胸口的位置 */
  constructor(private w: World, actor: Actor, private base: THREE.Vector3, knit?: THREE.Object3D) {
    this.m = dress(actor, knit); this.group.add(this.m.g);
    this.m.girl.traverse((o) => { if (o instanceof THREE.Bone) this.bones.push([o, o.quaternion.clone()]); });
    this.place(0);
  }
  private place(hop: number) { this.m.g.position.set(this.base.x, this.base.y - SCALE * 0.172 - 0.85 * (1 - this.up) + hop, this.base.z); }
  get mouth() { return V(this.m.g.position.x, this.m.g.position.y + SCALE * 0.285, this.m.g.position.z); }
  hear(loud: number) { if (loud > 0.1) { this.duck = Math.max(this.duck, 1.1); this.cheer = 0; } }
  say(text: string, gap = 7) {
    if (this.t - this.said < gap) return;
    this.said = this.t; this.duck = Math.min(this.duck, 0.3);
    this.w.after(this.up > 0.7 ? 0 : 0.7, () => { this.cheer = 2.4; this.onSay(text, this.mouth); });
  }
  applaud(loud: boolean) { this.say(pick(loud ? LOUD : CHEERS)); }
  update(dt: number) {
    const { bone } = this.m;
    this.t += dt; this.duck -= dt; this.cheer = Math.max(0, this.cheer - dt);
    this.up += ((this.duck > 0 ? 0 : 1) - this.up) * ease(this.duck > 0 ? 13 : 4.5, dt);
    this.lift += ((this.cheer > 0 ? 1 : 0) - this.lift) * ease(8, dt);
    const c = this.lift;
    this.place(c * Math.abs(Math.sin(this.t * 7.5)) * 0.07);
    for (const [b, q] of this.bones) b.quaternion.copy(q);
    this.m.g.updateMatrixWorld(true);
    // 手：平时搭在墙头，叫好时举起来挥
    for (const [S, s] of [['L', 1], ['R', -1]] as const) {
      const a = bone(`${S}Upperarm`), f = bone(`${S}Forearm003`), h = bone(`${S}Palm`);
      if (!a || !f || !h) continue;
      const wave = Math.sin(this.t * 13 + s) * 0.3;
      aim(a, f, V(s * 0.5, -0.66, 0.62).lerp(V(s * 0.75, 0.75, 0.25), c)); aim(f, h, V(-s * 0.45, 0.2, 0.8).lerp(V(s * (0.1 + wave), 1, 0.15), c));
    }
    const head = bone('Head001'), sky = this.w.skyUntil > this.w.time;
    this.tilt += ((sky ? -0.38 : 0.12) - this.tilt) * ease(4, dt);
    if (head) twist(head, new THREE.Quaternion().setFromEuler(new THREE.Euler(this.tilt, Math.sin(this.t * 0.6) * 0.3 * (1 - c) + 0.15, Math.sin(this.t * 7.5) * 0.08 * c, 'YXZ')));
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
  constructor(private w: World, parts: SnowmanParts, snow: THREE.Material, actors: Assets['life'], kidAt: THREE.Vector3, private loose: [THREE.Vector3, number][], private jolt: (k: number) => void) {
    this.snowman = new Snowman(w, parts, snow); this.dog = new Dog(w, actors.dog); this.kid = new Kid(w, actors.girl, kidAt, actors.snowman.scene.getObjectByName('scarf'));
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
