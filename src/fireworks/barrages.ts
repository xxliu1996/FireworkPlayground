import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { RGB, SparkStyle } from '../render/SparkSystem';
import { positionAt } from '../sim/ballistics';
import { onSphere, pick, rand, range } from '../core/random';
import { Firework } from './Firework';
import { painted, plain } from './models';
import type { P3, World } from './world';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const spark = (from: RGB, to: RGB, o: Partial<SparkStyle> = {}): SparkStyle => ({ life: 1, drag: 0.6, size: 0.05, trail: 0.05, grav: 0.5, flicker: 0, from, to, ...o });
const scale = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const SMOKE: RGB = [0.5, 0.44, 0.4], UP: RGB = [0, -1, 0.3];
const DEG = Math.PI / 180;
/** 火星大小：多数很细，偶尔有一粒大的。一样大就像画出来的 */
const grain = () => 0.5 + 1.5 * rand() ** 3.5;

// ───────── 纸箱、炮筒与印刷
type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;
/** 彩印纸面：底色渐变、图案、大字、烫金边和警示小字 */
function print(w: number, h: number, text: string, sky: string[], ink: [string, string], motif: Draw, upright = false) {
  const m = painted(w, h, (g) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    sky.forEach((c, i) => bg.addColorStop(i / (sky.length - 1), c));
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.save(); motif(g, w, h); g.restore();
    const all = [...text], n = all.length, fs = upright ? Math.min(h * 0.3, (h * 0.74) / n) : Math.min(h * 0.44, (w * 0.86) / n);
    g.font = `bold ${fs}px "Kaiti SC","STKaiti","KaiTi",serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = fs * 0.2; g.strokeStyle = ink[1]; g.fillStyle = ink[0];
    // 圆筒上竖着写，前后各印一遍，从哪边看都是全的
    const spots = upright ? [0.25, 0.75].flatMap((u) => all.map((c, i) => [c, w * u, h * 0.45 + (i - (n - 1) / 2) * fs * 1.06] as const)) : [[text, w / 2, h * 0.5] as const];
    for (const [c, x, y] of spots) g.strokeText(c, x, y);
    for (const [c, x, y] of spots) g.fillText(c, x, y);
    g.font = `${h * 0.06}px sans-serif`; g.fillStyle = 'rgba(255,245,220,.85)'; g.fillText('点燃后迅速离开 · 严禁手持', w / 2, h * 0.88);
    g.fillStyle = '#e9c04e'; g.fillRect(0, 0, w, h * 0.03); g.fillRect(0, h * 0.97, w, h * 0.03);
  }, { roughness: 0.42 });
  if (m.emissiveMap) m.emissive.setScalar(0.17); // 深色纸面在夜里也要认得出来
  return m;
}
const seeded = (i: number, k: number) => (Math.sin(i * 127.1 + k * 311.7) * 43758.5453) % 1 * 0.5 + 0.5;
const star5 = (g: CanvasRenderingContext2D, x: number, y: number, r: number) => { g.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, q = i % 2 ? r * 0.42 : r; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } g.fill(); };

const RIM = [[0, -0.02], [0.78, -0.02], [0.8, 0.5], [0.95, 0.54], [1, 0.4], [1, -0.02]] as const;
const bore = () => painted(8, 64, (c) => { c.fillStyle = '#cfa766'; c.fillRect(0, 0, 8, 64); c.fillStyle = '#17100c'; c.fillRect(0, 34, 8, 30); });
/** 一排排露出箱口的纸筒；lean 给出每根朝左右倒多少 */
function muzzles(at: { x: number; y: number; z: number; lean: number }[], r: number) {
  const m = new THREE.InstancedMesh(new THREE.LatheGeometry(RIM.map(([x, y]) => new THREE.Vector2(x * r, y * r)), 20), bore(), at.length), o = new THREE.Object3D();
  at.forEach((t, i) => { o.position.set(t.x, t.y, t.z); o.rotation.set(0, 0, -t.lean); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
  m.castShadow = true;
  return m;
}
/** 敞口纸箱：四面彩印，顶上是封纸 */
function carton(W: number, H: number, D: number, long: THREE.Material, side: THREE.Material, top = 0xb98a3c) {
  const box = new THREE.Mesh(new THREE.BoxGeometry(W, H, D).translate(0, H / 2, 0), [side, side, plain(top, 0.5, 0.35), plain(0x6b5a3c), long, long]);
  box.castShadow = box.receiveShadow = true;
  return box;
}
const solid = (g: THREE.BufferGeometry, m: THREE.Material, name = '') => { const o = new THREE.Mesh(g, m); o.name = name; o.castShadow = o.receiveShadow = true; return o; };
/** 粗炮筒：两头箍铝圈，里面是黑的 */
function mortar(r: number, h: number, skin: THREE.Material) {
  const g = new THREE.Group(), cap = plain(0xd9b04a, 0.3, 0.8);
  g.add(solid(new THREE.CylinderGeometry(r, r, h, 40, 1, true).translate(0, h / 2, 0), skin),
    solid(new THREE.LatheGeometry([[0, h * 0.55], [r * 0.84, h * 0.55], [r * 0.84, h], [r * 1.04, h], [r * 1.05, h - 0.022], [r, h - 0.024]].map(([x, y]) => new THREE.Vector2(x, y)), 40), painted(8, 64, (c) => { c.fillStyle = '#d6b168'; c.fillRect(0, 0, 8, 64); c.fillStyle = '#120d0a'; c.fillRect(0, 26, 8, 38); })),
    solid(new THREE.LatheGeometry([[r, 0.03], [r * 1.05, 0.028], [r * 1.05, 0], [0, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 40), cap));
  return g;
}

// ───────── 共用的发射与弹道
const FLAME = spark([5, 3.2, 1.2], [3.4, 1, 0.2], { life: 0.5, drag: 1.4, size: 0.012, trail: 0.05, grav: 1, flicker: 0.3 });
/** 筒口：一团火、一坨烟、把周围照亮一下 */
function muzzle(w: World, p: P3, d: THREE.Vector3, loud: number, tint: RGB = [1, 0.6, 0.3]) {
  for (let k = 0; k < 10; k++) { const s = range(3, 11); w.sparks.emit(p, d.x * s + range(-1, 1), d.y * s, d.z * s + range(-1, 1), FLAME, 0, range(0.4, 1)); }
  w.smoke.puff(p, { size: 0.12, grow: 1.2, life: 2.6, alpha: 0.2, speed: 0.6, up: 1.4 });
  w.lights.flash(w.time, { x: p.x, y: p.y + 0.7, z: p.z }, tint, 4.5, 4); // 连发时慢慢暗，不让雪地跟着频闪
  if (loud) w.sound.play('thump', p, { gain: loud, rate: range(1, 1.35) });
}
/** 扇面方向：side 左右倒的角度，back 往远处倒，免得飞过头顶看不见 */
const fan = (side: number, back: number) => V(Math.sin(side), Math.cos(side) * Math.cos(back), -Math.cos(side) * Math.sin(back));

interface Tint { head: RGB; dye: RGB }
/** 珠：一个亮点往上窜，身后拉一根彩烟 */
function pearl(w: World, p: P3, d: THREE.Vector3, speed: number, burn: number, t: Tint, o: { size?: number; width?: number; life?: number; flicker?: number; grow?: number; kink?: number } = {}) {
  const s = spark(mix([5, 4.8, 4.6], t.head, 0.4), t.head, { life: burn, size: (o.size ?? 0.085) * grain(), drag: 0.55, grav: 0.55, trail: 0.03, flicker: o.flicker ?? 0.25 });
  w.sparks.emit(p, d.x * speed, d.y * speed, d.z * speed, s);
  w.sparks.emit(p, d.x * speed, d.y * speed, d.z * speed, { ...s, from: scale(t.head, 0.03), to: scale(t.head, 0.1), size: 0.34, trail: 0, flicker: 0 });
  w.plumes.thread(p, d.x * speed, d.y * speed, d.z * speed, burn, t.dye, o.width ?? 0.035, s.drag, s.grav, o.life ?? range(3.2, 4.6), 0, { grow: o.grow ?? 0.45, kink: o.kink ?? 1, lump: 0.35 });
  w.plumes.tail(p, d.x * speed, d.y * speed, d.z * speed, burn, scale(t.head, 0.6), 0.1, s.drag, s.grav, 0.35, { many: 0.35 });
}
/** 尾：一路掉火星的粗火尾；crumble 表示末段碎成一块块 */
function comet(w: World, p: P3, d: THREE.Vector3, speed: number, burn: number, c: RGB, o: { n?: number; crumble?: number; dye?: RGB; width?: number; keep?: number } = {}) {
  const s = spark(mix([5, 3.6, 2], c, 0.5), c, { life: burn, size: 0.075, drag: 0.6, grav: 0.55, trail: 0.05, flicker: 0.3 }), v = d.clone().multiplyScalar(speed);
  w.sparks.emit(p, v.x, v.y, v.z, s);
  // 尾巴本体是成片的碎火屑，再零星掉几粒大一点的
  w.plumes.tail(p, v.x, v.y, v.z, burn, c, range(0.2, 0.34), s.drag, s.grav, (o.keep ?? 0.95) * range(0.8, 1.2));
  const bit = spark(c, scale(c, 0.22), { life: 0.9, drag: 1.5, size: 0.035, grav: 0.3, trail: 0.05, flicker: 0.55 });
  for (let i = 0, n = o.n ?? 12; i < n; i++) { const t = burn * rand(), q = positionAt(p, v.x, v.y, v.z, s.drag, s.grav, t); w.sparks.emit(q, range(-0.7, 0.7), range(-0.5, 0.5), range(-0.7, 0.7), bit, t, range(0.3, 1.3), grain()); }
  if (o.crumble) for (let i = 0; i < o.crumble; i++) { // 末段崩成碎块：大小悬殊，越靠头越密
    const t = burn * (1 - 0.4 * rand() ** 2), q = positionAt(p, v.x, v.y, v.z, s.drag, s.grav, t), u = onSphere(), k = 1.6 * rand();
    w.sparks.emit(q, u[0] * k + v.x * 0.1, u[1] * k + v.y * 0.1, u[2] * k + v.z * 0.1, { ...bit, life: 1.2, size: 0.045 }, t, range(0.3, 1.3), grain());
  }
  if (o.dye) for (let i = 0; i < 2; i++) w.plumes.thread(p, v.x + range(-0.4, 0.4), v.y + range(-0.4, 0.4), v.z, burn, scale(o.dye, range(0.7, 1.1)), o.width ?? 0.06, s.drag, s.grav, range(2.6, 4), 0, { grow: 0.75, kink: 0.9, lump: range(0.3, 0.8) });
  return { v, s };
}
/** 花束：贴着筒口散开的一蓬彩星，烧完留下一片彩雾 */
function mine(w: World, p: P3, d: THREE.Vector3, speed: number, t: Tint, n: number, haze: number, cone = 0.12) {
  const s = spark(mix([3.6, 3.6, 3], t.head, 0.6), t.head, { life: 0.8, size: 0.036, drag: 1.5, grav: 0.5, trail: 0.075, flicker: 0.5 });
  n = Math.round(n * 1.7);
  for (let i = 0; i < n; i++) { const q = onSphere(), k = speed * range(0.55, 1.1); w.sparks.emit(p, (d.x + q[0] * cone) * k, (d.y + q[1] * cone) * k, (d.z + q[2] * cone) * k, s, 0, range(0.45, 1.4), grain()); }
  for (let i = 0; i < 8; i++) {
    const q = onSphere(), k = speed * range(0.5, 1), c = cone * 0.9;
    w.plumes.thread(p, (d.x + q[0] * c) * k, (d.y + q[1] * c) * k, (d.z + q[2] * c) * k, range(0.55, 0.95), scale(t.dye, range(0.65, 1.15)), range(0.03, 0.06), s.drag, s.grav, range(2.2, 3.6), 0, { grow: 0.9, kink: 1, lump: range(0.4, 1) });
  }
  for (let i = 0; i < haze; i++) {
    const at = range(0.25, 0.75), q = onSphere(), e = positionAt(p, d.x * speed, d.y * speed, d.z * speed, s.drag, s.grav, at), r = at * speed * cone;
    w.plumes.puff({ x: e.x + q[0] * r, y: e.y + q[1] * r, z: e.z + q[2] * r }, UP, scale(t.dye, range(0.6, 1)), 0.3, 0.25, range(0.6, 1.25), 0.7, range(2, 3.4), at, [d.x * speed * 0.22, d.y * speed * 0.22, d.z * speed * 0.22]);
  }
}
/** 筒口的浓烟团，被火光映成橙色 */
function billow(w: World, p: P3, k = 1) {
  const q = onSphere();
  w.plumes.puff({ x: p.x + q[0] * 0.3 * k, y: p.y + 0.25 + rand() * 0.7 * k, z: p.z + q[2] * 0.3 * k }, UP, mix([0.8, 0.36, 0.12], SMOKE, rand() * 0.6), 0.42, 0.14, range(0.45, 0.85) * k, 0.35, range(1.6, 2.8), 0, [q[0] * 0.5, range(0.5, 1.5), q[2] * 0.5]);
}
/** 小花：柱头上开的一朵 */
function bloom(w: World, p: P3, c: RGB, n: number, speed: number, life: number, trail = 0.13, size = 0.1) {
  const s = spark(mix([5, 4, 2.8], c, 0.45), c, { life, drag: 2.2, size: size * 0.5, grav: 0.35, trail, flicker: 0.25 }), fine = size > 0.05;
  for (let i = 0; i < n; i++) {
    const d = onSphere(), k = speed * (1 - 0.45 * rand() ** 2.5), burn = life * range(0.55, 1.15);
    w.sparks.emit(p, d[0] * k, d[1] * k, d[2] * k, s, 0, burn / life, grain());
    if (fine) w.plumes.tail(p, d[0] * k, d[1] * k, d[2] * k, burn, c, 0.1, 2.2, 0.35, range(0.25, 0.6), { many: 0.8, spread: 0.7 });
  }
  w.sparks.emit(p, 0, 0, 0, spark([5, 4.4, 3.4], c, { life: 0.12, size: size * 6, trail: 0, grav: 0 }));
}

// ───────── 流星
const METEOR = spark([3.4, 4.8, 5.6], [0.9, 2.9, 5.6], { life: 5.6, drag: 0.6, size: 0.085, grav: 0.5, trail: 0.12, flicker: 0.2 });
/** 断断续续的金白碎火，留在原处慢慢暗下去 */
const TRAILS = [spark([5, 4.4, 3.2], [2.6, 1.2, 0.4], { life: 1.9, drag: 1.4, size: 0.105, grav: 0.07, trail: 0.03, flicker: 0.5 }), spark([4.6, 2.6, 0.9], [2.2, 0.7, 0.14], { life: 2.2, drag: 1.4, size: 0.1, grav: 0.07, trail: 0.03, flicker: 0.5 }), spark([2.4, 4, 5], [0.5, 1.5, 3.2], { life: 1.7, drag: 1.4, size: 0.1, grav: 0.07, trail: 0.03, flicker: 0.4 })];
const RISING = spark([5, 3.4, 1.4], [3.4, 1.5, 0.4], { life: 1.7, drag: 0.35, size: 0.08, grav: 1, trail: 0.06, flicker: 0.2 });

/** 三发大弹：高处散成上百颗蓝头流星，拖着断续的金线一直垂到地面 */
export class Meteor extends Firework {
  override radius = 0.42;
  protected override fuseTime = 2;
  private shots = [0, 2.1, 4.3];
  constructor(w: World) {
    super(w);
    const wood = painted(256, 64, (g) => { g.fillStyle = '#8a6237'; g.fillRect(0, 0, 256, 64); for (let i = 0; i < 46; i++) { g.fillStyle = `rgba(${i % 3 ? '52,30,12' : '200,150,90'},.22)`; g.fillRect(0, seeded(i, 1) * 64, 256, 1 + seeded(i, 2) * 2); } }, { roughness: 0.85 });
    for (const z of [-0.085, 0.085]) this.group.add(solid(new THREE.BoxGeometry(0.72, 0.05, 0.05).translate(0, 0.025, z), wood), solid(new THREE.BoxGeometry(0.72, 0.045, 0.022).translate(0, 0.115, z * 1.12), wood));
    for (const x of [-0.35, 0.35]) this.group.add(solid(new THREE.BoxGeometry(0.03, 0.26, 0.21).translate(x, 0.13, 0), wood));
    const skin = () => print(560, 420, '流星', ['#050b26', '#0d2f6e', '#1b6fb4'], ['#fff3c4', '#0a1638'], (g, W, H) => {
      g.fillStyle = '#fff'; for (let i = 0; i < 90; i++) { g.globalAlpha = seeded(i, 3); g.fillRect(seeded(i, 1) * W, seeded(i, 2) * H, 2, 2); }
      for (let i = 0; i < 13; i++) { const x = seeded(i, 4) * W, y = seeded(i, 5) * H, l = 60 + seeded(i, 6) * 110, t = g.createLinearGradient(x, y, x + l * 0.45, y - l); t.addColorStop(0, '#dff4ff'); t.addColorStop(1, 'rgba(255,190,90,0)'); g.globalAlpha = 0.95; g.strokeStyle = t; g.lineWidth = 5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + l * 0.45, y - l); g.stroke(); g.fillStyle = '#8fdcff'; star5(g, x, y, 11); }
    }, true);
    for (const x of [-0.215, 0, 0.215]) { const m = mortar(0.082, 0.46, skin()); m.position.set(x, 0.05, 0); m.rotation.y = -Math.PI / 2; this.group.add(m); }
    this.addFuse(0.365, 0.16, 0.05, 0.18);
  }
  protected burn(_dt: number) {
    while (this.shots.length && this.t >= this.shots[0]!) { this.shots.shift(); this.launch(2 - this.shots.length); }
    if (!this.shots.length && this.t > 12) this.finish();
  }
  private launch(i: number) {
    const w = this.w, p = this.group.localToWorld(V((i - 1) * 0.215, 0.54, 0)), flight = range(1.5, 1.6), v = V([-5, 6, 0][i]! + range(-1, 1), range(31, 33), range(-20, -17));
    w.sparks.emit(p, v.x, v.y, v.z, RISING, 0, flight / RISING.life);
    w.sparks.embers(p, v.x, v.y, v.z, RISING, { ...TRAILS[1]!, life: 0.5, size: 0.03 }, 40, flight);
    w.plumes.tail(p, v.x, v.y, v.z, flight, [4.6, 2.2, 0.6], 0.24, RISING.drag, RISING.grav, 0.8);
    muzzle(w, p, v.clone().normalize(), 1.2); for (let k = 0; k < 6; k++) billow(w, p);
    w.lookUp(flight + 6.6, 0.46);
    w.after(flight, () => this.fall(positionAt(p, v.x, v.y, v.z, RISING.drag, RISING.grav, flight)));
  }
  private fall(e: P3) {
    const w = this.w;
    for (let i = 0; i < 110; i++) {
      // 花边往外铺得开，中间的直直落下；每颗出发高低不一，落成一道帘子
      const a = rand() * 6.2832, s = 15 * Math.sqrt(rand()), vx = Math.cos(a) * s * 1.35, vz = Math.sin(a) * s * 0.8, vy = range(-1, 9);
      const life = w.sparks.emit(e, vx, vy, vz, { ...METEOR, ground: true }, 0, range(0.6, 1), range(0.7, 1.2));
      w.sparks.emit(e, vx, vy, vz, { ...METEOR, from: [0.12, 0.4, 0.8], to: [0.06, 0.34, 0.85], size: 0.36, trail: 0, flicker: 0 }, 0, life / METEOR.life);
      w.sparks.embers(e, vx, vy, vz, METEOR, { ...TRAILS[i % 4 === 0 ? 2 : i % 2]!, size: 0.045 }, Math.round(life * 4), life);
      // 断续的长尾：靠火屑疏密不匀，不是一串珠子
      const warm = i % 4 === 0 ? ([1.8, 3.4, 5] as const) : i % 2 ? ([5, 3, 1.2] as const) : ([5, 4.2, 2.9] as const);
      w.plumes.tail(e, vx, vy, vz, life, warm, range(0.16, 0.26), METEOR.drag, METEOR.grav, range(1.5, 2.6), { spread: 0.5, sag: 0.12, many: range(0.45, 1) });
      if (i % 3 === 0) w.plumes.thread(e, vx, vy, vz, life, [0.12, 0.2, 0.3], 0.05, METEOR.drag, METEOR.grav, life + 1.5, 0, { grow: 0.5, kink: 0.8, lump: 0.4 });
    }
    bloom(w, e, [1.6, 3.4, 5.4], 90, 17, 0.9);
    // 整片天被映蓝
    for (let i = 0; i < 22; i++) { const d = onSphere(); w.plumes.puff({ x: e.x + d[0] * 24, y: e.y - 8 + d[1] * 11, z: e.z + d[2] * 8 - 8 }, UP, [0.03, 0.19, 0.46], 0.05, 9, range(12, 17), 1, range(5, 7), range(0, 0.5)); }
    w.lights.flash(w.time, e, [0.35, 0.75, 1], 520, 0.75, true);
    w.sound.play('boom', e, { gain: 1.7, priority: true });
    w.after(0.8, () => w.sound.play('crackle', e, { gain: 0.7, rate: 0.7 }));
    w.after(2.2, () => w.sound.play('crackle', e, { gain: 0.45, rate: 0.6 }));
  }
}

// ───────── 风车
const SILVER = spark([5.2, 5.4, 5.8], [3, 3.2, 3.8], { life: 0.62, drag: 2.1, size: 0.0068, trail: 0.05, grav: 0.55, flicker: 0.25, ground: true });
const GILT = spark([5.4, 4, 2.2], [3.6, 1.5, 0.45], { life: 0.62, drag: 2.1, size: 0.0064, trail: 0.05, grav: 0.55, flicker: 0.25, ground: true });
const ROSE = spark([5.4, 3.4, 3.4], [3.6, 0.9, 1.3], { life: 0.62, drag: 2.1, size: 0.0064, trail: 0.05, grav: 0.55, flicker: 0.25, ground: true });
const SPUTTER = spark([5, 2.4, 0.6], [2.4, 0.5, 0.06], { life: 0.5, drag: 2, size: 0.008, trail: 0.03, grav: 0.9, flicker: 0.4, ground: true });
const TWIG = spark([5, 5, 5], [2.4, 2.6, 3.2], { life: 0.16, drag: 7, size: 0.0045, trail: 0.03, grav: 0.3 });
const NOZZLE = spark([7, 7, 7.4], [4, 4.2, 5], { life: 0.04, size: 0.05, trail: 0, grav: 0 });
const HUB = 1.2, SIZE = 1.5;

/** 一个三臂转盘：塑料骨架，三只药筒斜着装，喷气把它往反方向推 */
function rotor(plastic: THREE.Material, paper: THREE.Material, cant: number) {
  const g = new THREE.Group(), clay = plain(0x8d7350, 0.95);
  for (let j = 0; j < 3; j++) {
    const arm = new THREE.Group(); arm.rotation.z = (j * Math.PI * 2) / 3;
    const cup = new THREE.Group(); cup.position.set(0, 0.06, 0); cup.rotation.z = cant;
    cup.add(solid(new THREE.LatheGeometry([[0, -0.014], [0.012, -0.012], [0.02, -0.004], [0.0225, 0.008], [0.0225, 0.05], [0.021, 0.053], [0.0185, 0.053]].map(([x, y]) => new THREE.Vector2(x, y)), 28), plastic),
      solid(new THREE.CylinderGeometry(0.0182, 0.0182, 0.06, 26, 1, true).translate(0, 0.055, 0), paper),
      solid(new THREE.LatheGeometry([[0, 0.076], [0.005, 0.076], [0.0065, 0.083], [0.017, 0.085], [0.0186, 0.081]].map(([x, y]) => new THREE.Vector2(x, y)), 26), clay));
    arm.add(solid(new THREE.CapsuleGeometry(0.0155, 0.05, 6, 18).translate(0, 0.034, 0), plastic), cup);
    g.add(arm);
  }
  g.add(solid(new THREE.CylinderGeometry(0.027, 0.027, 0.03, 32).rotateX(Math.PI / 2), plastic));
  return g;
}
const CANT = 0.42;
/** 喷口离轴心的距离和角度偏移（随药筒斜装而偏） */
const TIP = { r: Math.hypot(Math.sin(CANT) * 0.085, 0.06 + Math.cos(CANT) * 0.085) * SIZE, off: Math.atan2(Math.sin(CANT) * 0.085, 0.06 + Math.cos(CANT) * 0.085) };

/** 立杆风车：前绿后紫两个三臂转盘，药筒斜向相反，一个顺时针一个逆时针；喷口时而重合成三个，时而散成六个 */
export class Windmill extends Firework {
  override radius = 0.3;
  protected override fuseTime = 1.6;
  /** way 是转向：1 逆时针，-1 顺时针 */
  private wheels: { g: THREE.Group; way: 1 | -1; z: number; a: number; spin: number; lag: number }[] = [];
  constructor(w: World) {
    super(w);
    const red = plain(0xc8201c, 0.35), steel = plain(0xb9bcc2, 0.3, 0.9);
    this.group.add(solid(new THREE.LatheGeometry([[0, 0], [0.15, 0], [0.156, 0.008], [0.15, 0.018], [0.05, 0.026], [0.022, 0.05], [0.014, 0.09], [0, 0.09]].map(([x, y]) => new THREE.Vector2(x, y)), 48), red),
      solid(new THREE.CylinderGeometry(0.0105, 0.0125, HUB - 0.05, 16).translate(0, (HUB + 0.05) / 2, 0), red, 'pole'),
      solid(new THREE.CylinderGeometry(0.008, 0.008, 0.19, 14).rotateX(Math.PI / 2).translate(0, HUB, 0.085), steel),
      solid(new THREE.SphereGeometry(0.0175, 18, 14).translate(0, HUB, 0), red),
      solid(new THREE.CylinderGeometry(0.015, 0.015, 0.008, 6).rotateX(Math.PI / 2).translate(0, HUB, 0.176), steel));
    const paper = (bg: string, fg: string) => painted(128, 64, (g) => {
      g.fillStyle = bg; g.fillRect(0, 0, 128, 64); g.strokeStyle = fg; g.lineWidth = 8;
      for (let i = -64; i < 160; i += 32) { g.beginPath(); g.moveTo(i, 64); g.lineTo(i + 64, 0); g.stroke(); }
    }, { roughness: 0.5 });
    for (const [way, color, skin, z, a] of [[-1, 0xa02a92, paper('#8a2a86', '#e9a0dc'), 0.052, Math.PI / 3], [1, 0x1d7d48, paper('#1f8a4c', '#a8de7a'), 0.128, 0]] as const) {
      const g = rotor(plain(color, 0.38), skin, way * CANT);
      g.scale.setScalar(SIZE); g.position.set(0, HUB, z); g.rotation.z = a;
      this.group.add(g); this.wheels.push({ g, way, z, a, spin: 0, lag: way > 0 ? 0 : 0.35 });
    }
    // 引线插在前面那个转盘最上面的喷口里
    const t = Math.PI / 2 + TIP.off;
    this.addFuse(Math.cos(t) * TIP.r * 0.93, HUB + Math.sin(t) * TIP.r * 0.93, 0.128, 0.12, 0.1);
  }
  protected override start() { const c = this.hub(); this.w.heat(c, 0.7); this.loops.push(this.w.sound.loop('fizz', c, 1), this.w.sound.loop('hiss', c, 0.6)); }
  private hub(z = 0.09) { return this.group.localToWorld(V(0, HUB, z)); }
  protected burn(dt: number) {
    const w = this.w, END = 13, c = this.hub(), turn = this.group.getWorldQuaternion(new THREE.Quaternion());
    const ax = V(1, 0, 0).applyQuaternion(turn), az = V(0, 0, 1).applyQuaternion(turn), d = V(), q = V();
    const dir = (a: number) => d.set(0, 0, 0).addScaledVector(ax, Math.cos(a)).setY(Math.sin(a));
    const late = Math.min(1, Math.max(0, (this.t - 7) / 1.5)) * (this.t < 11.4 ? 1 : Math.max(0, 1 - (this.t - 11.4) * 2));
    let power = 0;
    for (const o of this.wheels) {
      const t = this.t - o.lag, k = Math.min(1, Math.max(0, (t - 0.9) / 0.5)) * Math.min(1, Math.max(0, (END - 0.4 - t) / 1.1));
      // 两边同样快，只是方向相反；慢慢加速，最后靠惯性停下来
      o.spin += ((t < 1.1 ? 0.3 : Math.min(17, 1 + (t - 1.1) * 3.6)) * (k ? 1 : 0.3) - o.spin) * Math.min(1, dt * 2.4);
      const da = o.way * o.spin * dt, hub = this.hub(o.z);
      const nozzle = (j: number, back = 0) => o.a + da * (1 - back) + Math.PI / 2 + o.way * TIP.off + j * 2.0944;
      if (t > 0 && t < 1.3) for (let n = dt * 170 + rand(); n >= 1; n--) { // 先冒橙火
        dir(nozzle(Math.floor(rand() * 3))); q.copy(hub).addScaledVector(d, TIP.r);
        const s = range(0.3, 2.2); w.sparks.emit(q, d.x * s + range(-0.5, 0.5), d.y * s + range(-0.1, 0.8), d.z * s + range(-0.4, 0.4), SPUTTER, 0, range(0.4, 1.3), grain());
      }
      for (let n = dt * 2300 * k + rand(); n >= 1; n--) {
        const a = nozzle(Math.floor(rand() * 3), rand()), s = 9 * (1 - 0.6 * rand() ** 1.6), out = a + o.way * 0.16 + (rand() + rand() - 1) * 0.2;
        dir(a); q.copy(hub).addScaledVector(d, TIP.r); dir(out);
        // 喷口在动，火星带一点切向速度；两个转盘甩的方向相反，叠起来正好成一团放射的直线
        const v = o.way * o.spin * TIP.r * 0.5, tx = -Math.sin(a) * v, ty = Math.cos(a) * v, lean = range(-0.45, 0.45);
        const style = rand() < late ? (rand() < 0.45 ? ROSE : GILT) : SILVER;
        const vx = d.x * s + ax.x * tx + az.x * lean, vy = d.y * s + ty, vz = d.z * s + ax.z * tx + az.z * lean;
        const life = w.sparks.emit(q, vx, vy, vz, style, 0, range(0.45, 1.4), grain());
        if (rand() < 0.1) { // 飞到头再爆成小松针
          const e = positionAt(q, vx, vy, vz, style.drag, style.grav, life);
          if (e.y > 0.05) for (let i = 0; i < 5; i++) { const b = onSphere(); w.sparks.emit(e, b[0] * 1.3, b[1] * 1.3, b[2] * 1.3, TWIG, life, range(0.6, 1.3)); }
        }
      }
      if (k) for (let j = 0; j < 3; j++) { dir(nozzle(j)); w.sparks.emit(q.copy(hub).addScaledVector(d, TIP.r + 0.012), d.x * 2.4, d.y * 2.4, d.z * 2.4, NOZZLE, 0, 1, k * range(0.8, 1.1)); }
      if (t > 0 && t < 2.6) for (let j = 0; j < 3; j++) if (rand() < dt * 9) { dir(nozzle(j)); q.copy(hub).addScaledVector(d, TIP.r + 0.1); w.plumes.puff(q, [-d.x, -d.y, 0.4], mix([0.75, 0.42, 0.22], [0.6, 0.6, 0.66], Math.min(1, t / 1.6)), 0.4, 0.06, range(0.25, 0.5), 0.4, range(1.4, 2.4), 0, [d.x * 1.2, d.y * 1.2 + 0.5, d.z * 1.2]); }
      o.a += da; o.g.rotation.z = o.a; power += k / 2;
    }
    if (power && rand() < dt * 9) w.smoke.puff({ x: c.x + range(-0.5, 0.5), y: c.y + range(-0.2, 0.6), z: c.z - 0.2 }, { size: 0.2, grow: 1.7, life: 4, alpha: 0.11, speed: 0.6, up: 0.7 });
    w.lights.flash(w.time, { x: c.x + az.x * 0.35, y: c.y, z: c.z + az.z * 0.35 }, late > 0.5 ? [1, 0.76, 0.58] : [0.86, 0.93, 1], (this.t < 1.1 ? 0.7 : 3.1 * power) * range(0.9, 1), 9);
    this.loops[0]?.gain(power); this.loops[1]?.gain(this.t < 1.2 ? 1 : 0.35 * power);
    if (this.t >= END) this.finish();
  }
}

// ───────── 水母
const BELL = spark([5.4, 5.2, 4.6], [3.6, 3, 1.7], { life: 0.66, drag: 1.7, size: 0.018, trail: 0.055, grav: 0.75, flicker: 0.4 });
const LIMB = spark([4.8, 4.6, 2.6], [2.6, 2.6, 0.7], { life: 1, drag: 1.5, size: 0.011, trail: 0.045, grav: 0.8, flicker: 0.6 });
const CROWN = spark([6, 5.8, 5], [5, 4.4, 3.2], { life: 0.05, size: 0.1, trail: 0, grav: 0 });
const DART = spark([5.5, 0.9, 1.1], [5, 0.25, 0.55], { life: 2, drag: 0.5, size: 0.045, trail: 0.06, grav: 0.55 });
const PARTY: RGB[] = [[0.9, 0.08, 0.24], [0.04, 0.32, 0.85], [0.95, 0.5, 0.04], [0.08, 0.55, 0.2], [0.34, 0.1, 0.75]];
interface Jelly { x: number; z: number; at: number; v: THREE.Vector3; from: THREE.Vector3; life: number; phase: number; lit: boolean }
const LIFT = 0.42;

/** 一盘三十只纸伞，打着旋接连升空；火星像伞一样往下罩，真像一群水母往上游 */
export class Jellyfish extends Firework {
  override radius = 0.4;
  protected override fuseTime = 1.6;
  private herd: Jelly[] = [];
  private cups: THREE.InstancedMesh;
  private darts = [0.9, 1.5, 2.3, 2.9, 3.6, 4.2, 4.7, 5.4, 6, 6.5];
  private o = new THREE.Object3D();
  constructor(w: World) {
    super(w);
    const sea: Draw = (g, W, H) => {
      for (let i = 0; i < 26; i++) { g.globalAlpha = 0.25; g.strokeStyle = '#bff3ff'; g.lineWidth = 2; g.beginPath(); g.arc(seeded(i, 1) * W, seeded(i, 2) * H, 3 + seeded(i, 3) * 9, 0, 7); g.stroke(); }
      for (let i = 0; i < W / 88; i++) {
        const x = 46 + i * 92, y = i % 2 ? H * 0.3 : H * 0.58, r = 26; g.globalAlpha = 0.85; g.fillStyle = ['#ff9cc7', '#8fe3ff', '#ffe08a', '#c3a5ff'][i % 4]!;
        g.beginPath(); g.arc(x, y, r, Math.PI, 0); for (let k = 0; k < 4; k++) g.arc(x + r * 0.75 - k * r * 0.5, y, r * 0.25, 0, Math.PI); g.fill();
        g.strokeStyle = g.fillStyle; g.lineWidth = 3; for (let k = -2; k < 3; k++) { g.beginPath(); g.moveTo(x + k * 9, y + 4); g.bezierCurveTo(x + k * 9 - 9, y + 24, x + k * 9 + 9, y + 34, x + k * 9, y + 56); g.stroke(); }
      }
    };
    const ink = ['#fffbe0', '#0b2f63'] as [string, string], sky = ['#1a3f97', '#1b7fc4', '#35c3cf'];
    this.group.add(carton(0.62, 0.13, 0.52, print(1000, 210, '飞天水母', sky, ink, sea), print(840, 210, '水母', sky, ink, sea), 0xa9834a));
    // 纸伞：拱顶、裙边，底下一截药筒；涂层上的褶子靠贴图
    const skirt = new THREE.LatheGeometry([[0.0001, 0.05], [0.014, 0.0485], [0.027, 0.042], [0.035, 0.031], [0.0385, 0.017], [0.04, 0.012], [0.0375, 0.0125], [0.033, 0.028], [0.024, 0.038], [0.0001, 0.044]].map(([x, y]) => new THREE.Vector2(x, y)), 28);
    const pipe = new THREE.CylinderGeometry(0.0095, 0.0095, 0.05, 14).translate(0, 0.02, 0), wick = new THREE.TorusGeometry(0.0385, 0.0022, 6, 28).rotateX(Math.PI / 2).translate(0, 0.013, 0);
    this.cups = new THREE.InstancedMesh(mergeGeometries([skirt, pipe, wick])!, painted(256, 64, (g) => {
      g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 64); for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? 'rgba(0,0,0,.2)' : 'rgba(255,255,255,.5)'; g.fillRect(i * 16, 0, 8, 64); } g.fillStyle = '#ffe48a'; g.fillRect(0, 26, 256, 5);
    }, { roughness: 0.55 }), 30);
    this.cups.castShadow = true; this.cups.frustumCulled = false;
    const order = Array.from({ length: 30 }, (_, i) => i).sort((a, b) => seeded(a, 9) - seeded(b, 9));
    for (let i = 0; i < 30; i++) {
      const x = ((i % 6) - 2.5) * 0.098, z = (Math.floor(i / 6) - 2) * 0.098;
      this.herd.push({ x, z, at: order[i]! * 0.15 + range(0, 0.12), v: V(), from: V(), life: range(3.4, 4.4), phase: rand() * 6.28, lit: false });
      this.cups.setColorAt(i, new THREE.Color().setRGB(...PARTY[i % 5]!));
      this.pose(i, x, 0.135, z, rand() * 6);
    }
    this.group.add(this.cups);
    this.addFuse(0.31, 0.07, 0.1, 0.16, 0.7);
  }
  private pose(i: number, x: number, y: number, z: number, yaw: number, tip = 0, size = 1) {
    this.o.position.set(x, y, z); this.o.rotation.set(Math.sin(yaw * 0.13) * tip, yaw, Math.cos(yaw * 0.11) * tip); this.o.scale.setScalar(size); this.o.updateMatrix();
    this.cups.setMatrixAt(i, this.o.matrix); this.cups.instanceMatrix.needsUpdate = true;
  }
  protected override start() { const p = this.group.localToWorld(V(0, 0.2, 0)); this.w.heat(p, 0.8); this.loops.push(this.w.sound.loop('hiss', p, 0.9), this.w.sound.loop('fizz', p, 0.7)); }
  protected burn(dt: number) {
    const w = this.w, base = this.group.localToWorld(V(0, 0.2, 0));
    let up = 0, sum = 0;
    this.herd.forEach((j, i) => {
      const t = this.t - j.at;
      if (t < 0 || t > j.life) { if (t > j.life && j.lit) { j.lit = false; this.pose(i, 0, -5, 0, 0, 0, 0.0001); } return; }
      if (!j.lit) {
        j.lit = true; j.from.copy(this.group.localToWorld(V(j.x, 0.15, j.z))); j.v.set(range(-3, 3), range(6, 9.2), range(-3.6, -1.6));
        w.plumes.thread(j.from, j.v.x, j.v.y, j.v.z, j.life, [0.3, 0.36, 0.48], 0.045, LIFT, 0, range(6.5, 8), 0, { grow: 0.7, kink: 0.9, lump: 0.75 });
        for (let k = 0; k < 2; k++) billow(w, j.from, 0.7);
        w.sound.play('light', j.from, { gain: 0.6, rate: range(0.9, 1.3) });
      }
      const p = positionAt(j.from, j.v.x, j.v.y, j.v.z, LIFT, 0, t), fall = Math.exp(-LIFT * t), end = Math.min(1, (j.life - t) * 3);
      const ex = Math.sin(t * 5 + j.phase) * 0.05, ez = Math.cos(t * 4.3 + j.phase) * 0.05, q = { x: p.x + ex, y: p.y, z: p.z + ez };
      const l = this.group.worldToLocal(V(q.x, q.y, q.z));
      this.pose(i, l.x, l.y, l.z, t * 34, 0.16);
      up++; sum += q.y;
      // 从伞边往外、往下甩，罩成一口钟；里面垂几根长须
      for (let n = dt * 270 * end + rand(); n >= 1; n--) {
        const a = rand() * 6.2832, limb = rand() < 0.25, s = limb ? range(0.1, 0.5) : range(0.9, 2.5), b = rand() * dt;
        w.sparks.emit({ x: q.x + Math.cos(a) * 0.04, y: q.y - j.v.y * fall * b, z: q.z + Math.sin(a) * 0.04 }, Math.cos(a) * s + j.v.x * fall, j.v.y * fall * 0.45 + (limb ? -2.4 : range(-0.6, 0.5)), Math.sin(a) * s + j.v.z * fall, limb ? LIMB : BELL, 0, range(0.35, 1.3), grain());
      }
      w.sparks.emit({ x: q.x, y: q.y + 0.05, z: q.z }, 0, 0, 0, CROWN);
      if (rand() < dt * 2.2) w.plumes.puff(q, [0, 1, 0], [0.3, 0.38, 0.55], 0.1, 0.1, range(0.45, 0.8), 0.9, range(3, 4.5));
      if (j.life - t < dt * 1.01) { bloom(w, q, [3.4, 3.2, 1.6], 26, 3.4, 0.5, 0.05, 0.035); if (rand() < 0.5) w.sound.play('crackle', q, { gain: 0.35, rate: 1.4 }); }
    });
    while (this.darts.length && this.t > this.darts[0]!) { // 夹在中间的红流星，走得快
      this.darts.shift();
      for (const s of [-1, 1]) { const v = V(s * range(2, 4.6), range(13, 16), range(-7, -4)); w.sparks.emit(base, v.x, v.y, v.z, DART); w.plumes.thread(base, v.x, v.y, v.z, 2, [0.42, 0.32, 0.4], 0.032, DART.drag, DART.grav, 6, 0, { grow: 0.6, kink: 1.1, lump: 0.7 }); }
      w.sound.play('thump', base, { gain: 0.35, rate: 1.5 });
    }
    if (up) { const h = sum / up; w.lookUp(0.7, Math.min(0.5, 0.06 + h * 0.065)); w.lights.flash(w.time, { x: base.x, y: Math.max(1, h * 0.6), z: base.z - 1.5 }, [1, 0.95, 0.85], Math.min(3 + h * 1.4, 14) * Math.min(1, 0.35 + up / 14), 9, false, false); }
    this.loops[0]?.gain(Math.min(1, up / 8)); this.loops[1]?.gain(Math.min(1, up / 12) * 0.8);
    if (this.t > 7 && !up) this.finish();
  }
}

// ───────── 扇面盆花：Z 型彩花束、春天芭蕾
/** 扇形排开的筒口，越靠边倒得越厉害 */
const splay = (W: number, H: number, cols: number, rows: number, gap: number, max: number) =>
  Array.from({ length: cols * rows }, (_, i) => { const u = ((i % cols) / (cols - 1)) * 2 - 1; return { x: u * (W / 2 - 0.05), y: H + 0.004, z: (Math.floor(i / cols) - (rows - 1) / 2) * gap, lean: u * max * 0.55 }; });
const VIOLET: Tint = { head: [2.5, 2.2, 5.6], dye: [0.36, 0.26, 0.95] }, JADE: Tint = { head: [2.2, 4.4, 3], dye: [0.22, 0.56, 0.42] };
const EMBER: RGB = [5, 1.75, 0.42];

/** 一发接一发左右来回扫：底下青绿、中间橙、顶上紫珠，叠成一把彩扇 */
export class ZFan extends Firework {
  override radius = 0.46;
  protected override fuseTime = 2;
  private n = 0;
  private static COLS = 13;
  private static ROWS = 9;
  constructor(w: World) {
    super(w);
    const art: Draw = (g, W, H) => {
      for (let i = 0; i < 40; i++) { const a = -Math.PI * (0.08 + 0.84 * (i / 39)), x = W / 2 + Math.cos(a) * W * 0.62, y = H * 1.02 + Math.sin(a) * H * 1.05, t = g.createLinearGradient(W / 2, H, x, y); ['#3fd6a0', '#ff8a2a', '#9a6cff', '#e8e2ff'].forEach((c, k) => t.addColorStop(k / 3, c)); g.strokeStyle = t; g.lineWidth = 5; g.globalAlpha = 0.75; g.beginPath(); g.moveTo(W / 2, H); g.lineTo(x, y); g.stroke(); g.fillStyle = '#fff'; g.globalAlpha = 1; star5(g, x, y, 6); }
    };
    const sky = ['#0c0a26', '#2a1560', '#3d1a70'], ink = ['#ffe27a', '#1a0b3c'] as [string, string];
    this.group.add(carton(0.76, 0.28, 0.4, print(1060, 390, 'Z型特效彩花束', sky, ink, art), print(560, 390, '彩花束', sky, ink, art), 0x5b4a8c), muzzles(splay(0.76, 0.28, 13, 5, 0.07, 0.72), 0.0245));
    this.addFuse(0.38, 0.1, 0.06, 0.16, 0.75);
  }
  protected burn(_dt: number) {
    const C = ZFan.COLS, total = C * ZFan.ROWS, w = this.w;
    // 走 Z 字：一排从左到右，下一排从右到左
    while (this.n < total && this.t >= this.n * 0.062 + Math.floor(this.n / C) * 0.1) {
      const row = Math.floor(this.n / C), i = this.n % C, u = ((row % 2 ? C - 1 - i : i) / (C - 1)) * 2 - 1;
      this.shot(u, row); if (this.n === 0) w.heat(this.group.localToWorld(V(0, 0.3, 0)), 0.9);
      this.n++;
    }
    if (this.n >= total && this.n < total + 1) { this.n++; w.after(0.55, () => { for (let i = 0; i < C; i++) this.shot((i / (C - 1)) * 2 - 1, i % 2); w.sound.play('boom', this.group.position, { gain: 0.7, rate: 1.3 }); }); }
    if (this.n > total && this.t > total * 0.062 + 2.6) this.finish();
  }
  private shot(u: number, row: number) {
    const w = this.w, p = this.group.localToWorld(V(u * 0.33, 0.31, ((row % 5) - 2) * 0.07)), side = u * 46 * DEG, d = fan(side, 0.66);
    muzzle(w, p, d, 0.42);
    if (rand() < 0.7) billow(w, p, 0.9);
    for (let k = 0; k < 3; k++) pearl(w, p, fan(side + (k - 1) * 0.035 + range(-0.02, 0.02), 0.66 + range(-0.05, 0.05)), range(28, 34), range(1.25, 1.6), VIOLET, { width: 0.045, grow: 0.5 });
    for (let k = 0; k < 2; k++) comet(w, p, fan(side + range(-0.035, 0.035), 0.66 + range(-0.05, 0.05)), range(22, 26), range(0.95, 1.15), EMBER, { dye: [0.95, 0.24, 0.03], width: 0.07, keep: 0.8 });
    mine(w, p, d, 17, JADE, 16, 2);
    w.lookUp(3.2, 0.33);
    w.lights.flash(w.time, { x: p.x + d.x * 12, y: 9, z: p.z - 8 }, [0.72, 0.62, 1], 70, 3, false, false);
  }
}

const AZURE: Tint = { head: [0.9, 2.4, 5.8], dye: [0.17, 0.3, 0.55] }, EMERALD: Tint = { head: [1, 4.8, 2.3], dye: [0.05, 0.62, 0.32] };
const SAPPHIRE = spark([1.6, 2.6, 6], [0.25, 0.6, 5.8], { life: 0.9, drag: 1.6, size: 0.085, grav: 0.35, trail: 0.03, flicker: 0.5 });
const FLAKE = spark([5.2, 2.1, 0.5], [3.4, 0.9, 0.12], { life: 1.3, drag: 1.3, size: 0.07, grav: 0.3, trail: 0.03, flicker: 0.5 });

/** 像芭蕾一样左一下右一下：翠绿花雾打底，橙色碎焰居中，蓝星成团，细线挑着蓝珠 */
export class Ballet extends Firework {
  override radius = 0.44;
  protected override fuseTime = 2;
  private steps: { at: number; u: number; grand?: boolean }[] = [];
  constructor(w: World) {
    super(w);
    const art: Draw = (g, W, H) => {
      for (let i = 0; i < 46; i++) { const x = seeded(i, 1) * W, y = seeded(i, 2) * H, r = 9 + seeded(i, 3) * 13; g.globalAlpha = 0.8; g.fillStyle = ['#ffd3e2', '#fff', '#ff9cc0', '#ffe9a8'][i % 4]!; for (let k = 0; k < 5; k++) { const a = k * 1.2566 + i; g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.5, r * 0.3, a, 0, 7); g.fill(); } g.fillStyle = '#f2b53a'; g.beginPath(); g.arc(x, y, r * 0.2, 0, 7); g.fill(); }
      // 踮脚转圈的小人：裙摆像扇面
      for (const x of [W * 0.085, W * 0.915]) { const y = H * 0.5, s = H * 0.0036; g.globalAlpha = 1; g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineWidth = 5 * s; g.lineCap = 'round'; g.beginPath(); g.arc(x, y - 62 * s, 8 * s, 0, 7); g.fill(); g.beginPath(); g.moveTo(x, y - 52 * s); g.lineTo(x, y - 20 * s); g.moveTo(x, y - 46 * s); g.quadraticCurveTo(x - 30 * s, y - 62 * s, x - 6 * s, y - 88 * s); g.moveTo(x, y - 46 * s); g.quadraticCurveTo(x + 30 * s, y - 62 * s, x + 6 * s, y - 88 * s); g.moveTo(x, y); g.lineTo(x, y + 62 * s); g.moveTo(x, y); g.lineTo(x + 20 * s, y + 26 * s); g.lineTo(x + 2 * s, y + 36 * s); g.stroke(); g.fillStyle = '#ffd0e0'; g.beginPath(); g.ellipse(x, y - 8 * s, 42 * s, 13 * s, 0, 0, 7); g.fill(); }
    };
    const sky = ['#f2739f', '#e6568c', '#3fae74'], ink = ['#fffbe6', '#a3174e'] as [string, string];
    this.group.add(carton(0.7, 0.26, 0.42, print(1010, 375, '春天芭蕾', sky, ink, art), print(600, 375, '芭蕾', sky, ink, art), 0xd98aa6), muzzles(splay(0.7, 0.26, 14, 6, 0.064, 0.66), 0.021));
    this.addFuse(0.35, 0.09, 0.06, 0.16, 0.75);
    let at = 0;
    const step = (u: number, dt: number, grand = false) => { this.steps.push({ at, u, grand }); at += dt; };
    // 一左一右各划半圈 → 整幅来回扫 → 两边往中间合拢 → 谢幕齐放
    for (let r = 0; r < 4; r++) { const s = r % 2 ? 1 : -1; for (let i = 0; i < 8; i++) step(s * (1 - i / 9), 0.075); at += 0.28; }
    for (let r = 0; r < 3; r++) { for (let i = 0; i < 14; i++) step((r % 2 ? -1 : 1) * (1 - (i / 13) * 2), 0.07); at += 0.12; }
    for (let r = 0; r < 2; r++) { for (let i = 0; i < 7; i++) { step(1 - i / 6.5, 0); step(-1 + i / 6.5, 0.14); } at += 0.2; }
    at += 0.45; for (let i = 0; i < 15; i++) step(i / 7 - 1, i % 3 ? 0 : 0.03, true);
  }
  protected burn(_dt: number) {
    if (this.steps.length && this.t < 0.03) this.w.heat(this.group.localToWorld(V(0, 0.3, 0)), 0.9);
    while (this.steps.length && this.t >= this.steps[0]!.at) this.shot(this.steps.shift()!);
    if (!this.steps.length) this.finish();
  }
  private shot({ u, grand }: { u: number; grand?: boolean }) {
    const w = this.w, p = this.group.localToWorld(V(u * 0.3, 0.29, range(-0.15, 0.15))), side = u * 42 * DEG, back = 0.62, d = fan(side, back);
    muzzle(w, p, d, 0.45, [1, 0.5, 0.25]);
    if (rand() < 0.75) billow(w, p);
    const top = grand ? 1.15 : 1;
    for (let k = 0; k < 2; k++) pearl(w, p, fan(side + range(-0.06, 0.06), back + range(-0.06, 0.06)), range(29, 36) * top, range(1.5, 1.95), AZURE, { width: 0.028, grow: 0.3, kink: 1.3 });
    const { v, s } = comet(w, p, fan(side + range(-0.03, 0.03), back), range(22, 27) * top, range(1, 1.2), EMBER, { crumble: 46, dye: [0.9, 0.24, 0.02], width: 0.045, keep: 1.5 });
    comet(w, p, fan(side + range(-0.05, 0.05), back + range(-0.03, 0.03)), range(20, 24), range(0.9, 1.1), EMBER, { crumble: 30, dye: [0.9, 0.24, 0.02], width: 0.045, keep: 1.3 });
    for (let i = 0; i < 9; i++) { const t = range(0.75, 1.1), e = positionAt(p, v.x, v.y, v.z, s.drag, s.grav, t); w.sparks.emit(e, range(-1.2, 1.2), range(-0.6, 1.4), range(-1.2, 1.2), FLAKE, t, range(0.5, 1.2), grain()); }
    if (rand() < 0.55 || grand) { // 一团闪着的蓝星
      const t = range(0.6, 0.95), e = positionAt(p, v.x, v.y, v.z, s.drag, s.grav, t);
      for (let i = 0; i < 12; i++) { const q = onSphere(); w.sparks.emit({ x: e.x + q[0] * 0.5, y: e.y + q[1] * 0.5, z: e.z + q[2] * 0.5 }, q[0] * 1.8 + v.x * 0.2, q[1] * 1.8 + v.y * 0.2, q[2] * 1.8 + v.z * 0.2, SAPPHIRE, t + range(0, 0.1), range(0.5, 1.1), grain()); }
      w.plumes.puff(e, UP, [0.02, 0.1, 0.95], 0.5, 0.3, 1.2, 0.8, 1.7, t, [v.x * 0.15, v.y * 0.15, v.z * 0.15]);
    }
    mine(w, p, d, 17.5, EMERALD, 24, 2, 0.14);
    w.lookUp(3.4, 0.34);
    w.lights.flash(w.time, { x: p.x + d.x * 12, y: 8, z: p.z - 8 }, [0.5, 1, 0.68], 60, 3, false, false);
    if (grand && u === -1) w.sound.play('boom', p, { gain: 0.9, rate: 1.25, priority: true });
    if (rand() < 0.16) w.after(0.9, () => w.sound.play('crackle', { x: p.x + d.x * 15, y: 14, z: p.z - 12 }, { gain: 0.4 }));
  }
}

// ───────── 七彩黄金树
const TRUNKS: { dye: RGB; fire: RGB; twig: RGB; glow: RGB }[] = [
  { dye: [0.95, 0.26, 0.05], fire: [5, 1.7, 0.4], twig: [0.92, 0.68, 0.08], glow: [1, 0.85, 0.4] },
  { dye: [0.1, 0.32, 0.9], fire: [1.2, 2.4, 5.4], twig: [0.2, 0.3, 0.9], glow: [0.6, 0.8, 1] },
  { dye: [0.82, 0.05, 0.14], fire: [5, 0.7, 0.8], twig: [0.9, 0.1, 0.15], glow: [1, 0.5, 0.5] },
  { dye: [0.95, 0.42, 0.06], fire: [5, 2.5, 0.5], twig: [0.95, 0.5, 0.1], glow: [1, 0.8, 0.5] },
  { dye: [0.08, 0.5, 0.24], fire: [1.2, 4.4, 1.8], twig: [0.14, 0.55, 0.3], glow: [0.7, 1, 0.75] },
];
const LEAF = spark([5.6, 5.3, 4.4], [4.4, 3, 1.1], { life: 1, drag: 1.8, size: 0.05, grav: 0.3, trail: 0.05, flicker: 0.8 });
const DRIP = spark([4.8, 4.2, 3], [2.4, 1.2, 0.3], { life: 1.1, drag: 1.1, size: 0.045, grav: 0.6, trail: 0.06, flicker: 0.5 });

/** 五根彩色火柱立成树干，顶上炸开白亮的树冠，金黄、红、蓝、绿的烟枝弯弯曲曲长出去 */
export class GoldenTree extends Firework {
  override radius = 0.5;
  protected override fuseTime = 2;
  private plan: { at: number; i: number; round: number }[] = [];
  constructor(w: World) {
    super(w);
    const plank = painted(512, 64, (g) => { g.fillStyle = '#5d1714'; g.fillRect(0, 0, 512, 64); g.strokeStyle = '#d9a63a'; g.lineWidth = 4; g.strokeRect(5, 5, 502, 54); }, { roughness: 0.5 });
    this.group.add(solid(new THREE.BoxGeometry(0.9, 0.045, 0.24).translate(0, 0.0225, 0), plank));
    const inks = [['#3a1204', '#b2420f', '#f08a24'], ['#061238', '#14459c', '#4f9be0'], ['#380309', '#a3121c', '#ef5a50'], ['#3d2302', '#b9780d', '#f7cf4a'], ['#04260f', '#157a3c', '#6fd07c']];
    for (let i = 0; i < 5; i++) {
      const h = [0.34, 0.39, 0.45, 0.39, 0.34][i]!, m = mortar(0.073, h, print(480, 420, '黄金树', inks[i]!, ['#ffe58a', '#2c0d02'], (g, W, H) => {
        const grow = (x: number, y: number, a: number, l: number, k: number) => { const X = x + Math.cos(a) * l, Y = y + Math.sin(a) * l; g.lineWidth = k * 2.4; g.beginPath(); g.moveTo(x, y); g.lineTo(X, Y); g.stroke(); if (k > 1) { grow(X, Y, a - 0.42, l * 0.76, k - 1); grow(X, Y, a + 0.38, l * 0.78, k - 1); } else { g.beginPath(); g.arc(X, Y, 5, 0, 7); g.fill(); } };
        g.strokeStyle = '#f2c14e'; g.fillStyle = '#ffe9a0'; g.globalAlpha = 0.75; grow(W * 0.25, H * 0.95, -1.57, H * 0.23, 6); grow(W * 0.75, H * 0.95, -1.57, H * 0.23, 6);
      }, true));
      m.position.set((i - 2) * 0.176, 0.045, 0); m.rotation.y = -Math.PI / 2; this.group.add(m);
    }
    this.addFuse(0.45, 0.024, 0.07, 0.15, 0.6);
    for (let r = 0; r < 3; r++) [2, 0, 4, 1, 3].forEach((i, k) => this.plan.push({ at: r * 3.2 + k * (r === 2 ? 0.06 : 0.16), i, round: r }));
  }
  protected burn(_dt: number) {
    while (this.plan.length && this.t >= this.plan[0]!.at) { const s = this.plan.shift()!; if (!s.round && s.i === 2) this.w.heat(this.group.localToWorld(V(0, 0.4, 0)), 0.9); this.grow(s.i, s.round); }
    if (!this.plan.length && this.t > 9.6) this.finish();
  }
  private grow(i: number, round: number) {
    const w = this.w, c = TRUNKS[(i + round) % 5]!, p = this.group.localToWorld(V((i - 2) * 0.176, 0.5, 0)), side = ((i - 2) * 6.8 + range(-1.5, 1.5)) * DEG, back = 0.72 + range(-0.02, 0.02);
    const d = fan(side, back), speed = range(25.5, 30), burn = 1.25, DRAG = 0.6, GRAV = 0.55;
    // 树干：十几颗弹挤在一起往上冲，彩烟并成一根粗柱
    for (let k = 0; k < 16; k++) {
      const delay = k * 0.03, q = onSphere(), e = V(d.x + q[0] * 0.016, d.y + q[1] * 0.016, d.z + q[2] * 0.02), s = speed * range(0.93, 1.03);
      w.after(delay, () => {
        if (k % 4 === 0) { muzzle(w, p, d, k ? 0 : 0.9); billow(w, p, 1.3); billow(w, p, 1.3); }
        const st = spark([5.4, 4.6, 3.4], c.fire, { life: burn, drag: DRAG, grav: GRAV, size: 0.06, trail: 0.05, flicker: 0.3 });
        w.sparks.emit(p, e.x * s, e.y * s, e.z * s, st);
        if (k % 2) w.plumes.tail(p, e.x * s, e.y * s, e.z * s, burn, c.fire, 0.3, DRAG, GRAV, 0.9);
        w.plumes.thread(p, e.x * s, e.y * s, e.z * s, burn, scale(c.dye, range(0.5, 1.05)), range(0.06, 0.12), DRAG, GRAV, range(4.4, 6), 0, { grow: 0.6, kink: 0.5, lump: range(0.1, 0.9), hold: 2.4 });
      });
    }
    for (let k = 0; k < 26; k++) { const t = (k / 26) * burn, e = positionAt(p, d.x * speed, d.y * speed, d.z * speed, DRAG, GRAV, t), q = onSphere(), r = 0.08 + t * 0.26; w.plumes.puff({ x: e.x + q[0] * r, y: e.y + q[1] * r, z: e.z + q[2] * r }, UP, scale(mix(SMOKE, c.dye, Math.min(1, 0.25 + k / 8)), range(0.55, 1)), 0.5, 0.16 + t * 0.1, 0.34 + t * 0.34, 0.4, range(3.8, 5.4), t + 0.1, [d.x * 2, d.y * 2, d.z * 2], 2.4); }
    // 从树干两边掉下来的碎火
    for (let k = 0; k < 90; k++) { const t = range(0.1, burn), e = positionAt(p, d.x * speed, d.y * speed, d.z * speed, DRAG, GRAV, t), a = rand() * 6.28, s = range(0.3, 1.8); w.sparks.emit(e, Math.cos(a) * s, range(-1, 0.6), Math.sin(a) * s, DRIP, t + range(0, 0.9), range(0.5, 1.2), grain()); }
    const end = positionAt(p, d.x * speed, d.y * speed, d.z * speed, DRAG, GRAV, burn);
    w.lookUp(burn + 3.9, 0.36);
    w.after(burn, () => this.crown(end, c, round, i));
  }
  private crown(e: P3, c: (typeof TRUNKS)[number], round: number, i: number) {
    const w = this.w, big = round === 2 ? 1.25 : 1;
    for (let k = 0; k < 300; k++) { const q = onSphere(), s = 9 * rand() ** 1.5 * big; w.sparks.emit(e, q[0] * s, q[1] * s + 1, q[2] * s, LEAF, rand() ** 2 * 1.3, range(0.3, 1.2), grain()); }
    for (let k = 0; k < 42; k++) {
      const q = onSphere(), s = range(6.5, 16.5) * big, x = q[0] * s * 1.15, y = q[1] * s * 0.8 + 3.2, z = q[2] * s * 0.6, burn = range(0.9, 1.6), tone = range(0.75, 1.2);
      w.plumes.thread(e, x, y, z, burn, scale(k % 6 === 0 ? TRUNKS[0]!.twig : c.twig, tone), range(0.04, 0.085), 1.05, 0.42, range(4, 5.6), 0, { grow: range(0.6, 1.35), kink: 1.5, lump: range(0.75, 1), hold: 1.5 });
      w.plumes.tail(e, x, y, z, burn, scale(c.twig, 3.4), 0.12, 1.05, 0.42, 0.45, { many: 0.6 });
      w.sparks.emit(e, x, y, z, spark([5, 4.4, 3], scale(c.twig, 4.6), { life: 1, drag: 1.05, grav: 0.42, size: 0.05, trail: 0.04, flicker: 0.3 }), 0, burn, grain());
    }
    for (let k = 0; k < 13; k++) { const q = onSphere(); w.plumes.puff({ x: e.x + q[0] * 0.8, y: e.y + q[1] * 0.8, z: e.z + q[2] * 0.8 }, [-q[0], -q[1], -q[2]], mix([1, 0.85, 0.55], c.twig, range(0.2, 0.8)), 0.5, 0.4, range(0.8, 1.7), 0.45, range(2.2, 3.8), range(0, 0.3), [q[0] * 3, q[1] * 2.4, q[2] * 3], 1.2); }
    // 树冠中心白炽地烧上一阵，不是一闪就没
    for (let k = 0; k < 9; k++) { const q = onSphere(); w.sparks.emit({ x: e.x + q[0] * 1.1, y: e.y + q[1] * 1.1, z: e.z + q[2] * 1.1 }, q[0], q[1] + 0.8, q[2], spark([4.4, 4, 3.2], scale(c.fire, 0.5), { life: 1.1, drag: 1.5, size: 0.42, grav: 0.1, trail: 0.03, flicker: 0.45 }), range(0, 0.35), range(0.4, 1.2), range(0.4, 1.1)); }
    bloom(w, e, [4.8, 4, 2.4], 46, 9 * big, 0.6);
    w.lights.flash(w.time, e, c.glow, 330, 1.9, true);
    w.sound.play(i % 2 ? 'crack' : 'boom', e, { gain: 0.95, rate: range(0.9, 1.15), priority: i === 2 });
    if (i % 2 === 0) w.after(0.25, () => w.sound.play('crackle', e, { gain: 0.8 }));
  }
}

// ───────── 楼兰三色
const VERMILION: RGB = [5.2, 1.25, 0.3], MAUVE: Tint = { head: [2.2, 1.7, 5.8], dye: [0.33, 0.2, 0.95] }, LIME: Tint = { head: [3.4, 4.6, 1.3], dye: [0.38, 0.62, 0.2] };
const GOLDDUST = spark([5.4, 4.4, 2.6], [4, 2, 0.55], { life: 1, drag: 2.6, size: 0.042, grav: 0.3, trail: 0.04, flicker: 0.75 });

/** 五座小炮台齐射：每道光柱下绿、中橙、上紫，柱头开红花，再往上是一片金色爆裂 */
export class Loulan extends Firework {
  override radius = 0.56;
  protected override fuseTime = 2;
  private volley = 0;
  private static VOLLEYS = 15;
  constructor(w: World) {
    super(w);
    const art: Draw = (g, W, H) => {
      g.fillStyle = '#fff2c0'; g.beginPath(); g.arc(W * 0.78, H * 0.2, H * 0.09, 0, 7); g.fill();
      // 残塔和沙丘
      g.fillStyle = '#5a2110'; g.beginPath(); for (const [x, y] of [[0.1, 0.8], [0.14, 0.34], [0.19, 0.3], [0.2, 0.36], [0.25, 0.27], [0.3, 0.33], [0.33, 0.52], [0.37, 0.8]] as const) g.lineTo(W * x, H * y); g.fill();
      ['#c2601f', '#98420f', '#6e2c0c'].forEach((c, k) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 8) g.lineTo(x, H * (0.66 + k * 0.1) + Math.sin(x / W * 5 + k * 2.1) * H * 0.06); g.lineTo(W, H); g.fill(); });
    };
    const sky = ['#2c1657', '#8a2f6b', '#f07a2a'], ink = ['#ffe9a6', '#3a0f2c'] as [string, string], long = print(330, 480, '楼兰', sky, ink, art), side = print(420, 480, '三色', sky, ink, art);
    const spots: { x: number; y: number; z: number; lean: number }[] = [];
    for (let b = 0; b < 5; b++) {
      const box = carton(0.165, 0.25, 0.21, long, side, 0xb9772f); box.position.set((b - 2) * 0.2, 0.014, 0); this.group.add(box);
      for (let k = 0; k < 12; k++) spots.push({ x: (b - 2) * 0.2 + ((k % 3) - 1) * 0.049, y: 0.268, z: (Math.floor(k / 3) - 1.5) * 0.049, lean: 0 });
    }
    this.group.add(muzzles(spots, 0.021), solid(new THREE.BoxGeometry(1.02, 0.014, 0.25).translate(0, 0.007, 0), plain(0x8a6237, 0.85)));
    // 把五箱串起来的快引
    const link = new THREE.CatmullRomCurve3(Array.from({ length: 21 }, (_, i) => V((i / 20 - 0.5) * 0.8, 0.045 + (i % 4 === 2 ? -0.012 : 0.004), i % 4 === 2 ? 0.114 : 0.109)));
    this.group.add(solid(new THREE.TubeGeometry(link, 80, 0.0035, 6), plain(0x6f8f5a, 0.9)));
    this.addFuse(0.4825, 0.12, 0.04, 0.17, 0.5);
  }
  protected burn(_dt: number) {
    const w = this.w;
    while (this.volley < Loulan.VOLLEYS && this.t >= this.volley * 0.52) {
      const v = this.volley++;
      if (!v) w.heat(this.group.localToWorld(V(0, 0.3, 0)), 1);
      for (let b = 0; b < 5; b++) w.after(b * 0.035, () => this.column(b, v));
    }
    if (this.volley === Loulan.VOLLEYS && this.t > Loulan.VOLLEYS * 0.52 + 2) this.finish();
  }
  private column(b: number, v: number) {
    const w = this.w, p = this.group.localToWorld(V((b - 2) * 0.2 + range(-0.05, 0.05), 0.29, range(-0.07, 0.07))), side = (b - 2) * 11.5 * DEG, back = 0.68, last = v === Loulan.VOLLEYS - 1;
    const aim = (k = 0.03) => fan(side + range(-k, k), back + range(-k, k));
    muzzle(w, p, aim(0), b === 2 ? 0.8 : 0.3); if (rand() < 0.8) billow(w, p, 0.9);
    // 轮流换主色，三种颜色都看得到完整的一道
    const violet = v % 3 === 1 ? 4 : 2, orange = v % 3 === 1 ? 2 : 3;
    for (let k = 0; k < orange; k++) comet(w, p, aim(), range(24, 28), range(0.95, 1.15), VERMILION, { dye: [0.95, 0.2, 0.02], width: 0.055, keep: 0.8 });
    for (let k = 0; k < violet; k++) pearl(w, p, aim(0.04), range(26, 31), range(1.2, 1.45), MAUVE, { width: 0.045, life: range(2.6, 3.6), grow: 0.55 });
    mine(w, p, aim(0), 15, LIME, 16, 1, 0.07);
    const d = aim(0.02), e = positionAt(p, d.x * 29, d.y * 29, d.z * 29, 0.6, 0.55, 1.2);
    if (v % 2 === b % 2 || last) w.after(1.2, () => { bloom(w, e, pick<RGB>([[5, 0.9, 0.5], [5, 1.8, 0.4], [3.4, 0.9, 4.6]]), 84, range(10, 14), 1, 0.2, 0.14); if (b === 2) { w.lights.flash(w.time, e, [1, 0.55, 0.5], 190, 3, true); } w.sound.play('crack', e, { gain: 0.45, rate: range(0.9, 1.2) }); });
    if ((v + b * 2) % 5 === 0 || last) { // 窜得最高的一发，散成一丛丛金色小爆裂
      const g = aim(0.02), s = range(35, 38), t = 1.75, top = positionAt(p, g.x * s, g.y * s, g.z * s, 0.55, 0.55, t);
      pearl(w, p, g, s, t, { head: [5, 4, 2], dye: [0.42, 0.36, 0.3] }, { width: 0.028, grow: 0.5 });
      for (let k = 0; k < 18; k++) { const q = onSphere(), r = range(1, 5), at = t + range(0, 0.6), c = { x: top.x + q[0] * r * 1.3, y: top.y + q[1] * r, z: top.z + q[2] * r }; for (let j = 0; j < 30; j++) { const u = onSphere(), m = 4.2 * rand() ** 0.7; w.sparks.emit(c, u[0] * m, u[1] * m, u[2] * m, GOLDDUST, at + range(0, 0.06), range(0.3, 1.3), grain()); } }
      w.after(t, () => { w.sound.play('crackle', top, { gain: 0.85 }); if (last && b === 2) w.lights.flash(w.time, top, [1, 0.88, 0.7], 420, 1.8, true); });
    }
    w.lookUp(3.6, 0.38);
  }
}
