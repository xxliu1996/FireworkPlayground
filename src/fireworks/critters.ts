import * as THREE from 'three';
import type { RGB, SparkStyle } from '../render/SparkSystem';
import { onSphere, rand, range } from '../core/random';
import { groundHeight } from '../render/terrain';
import { snap } from './bursts';
import { Firework } from './Firework';
import { YARD } from './items';
import { painted, plain } from './models';
import type { World } from './world';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const spark = (from: RGB, to: RGB, o: Partial<SparkStyle> = {}): SparkStyle => ({ life: 0.5, drag: 1.8, size: 0.011, trail: 0.03, grav: 1, flicker: 0.35, from, to, ...o });

// ───────── 小蜜蜂（带翅膀，会飞）
const ORANGE = spark([5.5, 2.6, 0.6], [2.4, 0.5, 0.05], { ground: true, life: 0.4 });
const GOLDEN = spark([5.5, 3, 0.8], [2.6, 0.6, 0.06], { life: 0.75, drag: 1.2, size: 0.017 });
const LIME = spark([2.6, 5, 1.2], [2.6, 0.9, 0.1], { life: 0.6, drag: 1.6, size: 0.02 });
const glow = (from: RGB, size: number): SparkStyle => ({ life: 0.06, drag: 1, size, trail: 0, grav: 0, flicker: 0.2, from, to: from });
const GLOW_GOLD = glow([5, 3, 1], 0.045), GLOW_LIME = glow([2.4, 5, 1.6], 0.13);

/** 黄纸螺旋桨翅膀，横穿一根蓝色小药筒 */
export function beeModel() {
  const g = new THREE.Group(), L = 0.13, wing = new THREE.PlaneGeometry(L * 2, 0.05, 28, 4).rotateX(-Math.PI / 2), p = wing.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), k = Math.abs(x) / L, z = p.getZ(i) * (0.62 + 0.55 * Math.sin(Math.min(1, k * 1.15) * 1.9)) * Math.sqrt(Math.max(0, 1 - Math.max(0, (k - 0.8) / 0.2) ** 2));
    p.setXYZ(i, x, 0.012 + z * Math.sign(x) * 0.42 * Math.min(1, k * 3), z); // 两片桨叶朝相反方向扭
  }
  wing.computeVertexNormals();
  const paper = painted(256, 64, (c) => {
    c.fillStyle = '#f2cf1d'; c.fillRect(0, 0, 256, 64);
    c.fillStyle = '#221a10';
    for (const x of [14, 32, 218, 236]) c.fillRect(x, 0, 8, 64);
    c.font = 'bold 30px "Kaiti SC","KaiTi",serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#c8201c';
    c.fillText('蜜蜂', 80, 33); c.fillText('飞天', 176, 33);
  }, { side: THREE.DoubleSide, roughness: 0.4 });
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.0125, 0.1, 18).rotateX(Math.PI / 2), plain(0x2257b8, 0.45));
  g.add(new THREE.Mesh(wing, paper), tube);
  for (const s of [-1, 1]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.0128, 0.0128, 0.01, 18).rotateX(Math.PI / 2).translate(0, 0, s * 0.046), plain(0xb9a57e)));
  g.traverse((o) => { o.castShadow = true; });
  return g;
}

interface Flyer { m: THREE.Group; p: THREE.Vector3; v: THREE.Vector3; spin: number; a: number; delay: number; phase: 0 | 1 | 2 | 3; drift: number }

/** 一把四只：先在地上打转喷火，再拖着金火花接连升空，到高处转成绿光 */
export class Bees extends Firework {
  override radius = 0.24;
  protected override fuseTime = 1.2;
  private static GROUND = 1;
  private static FLIGHT = 1.75;
  private bees: Flyer[] = [];
  constructor(w: World) {
    super(w);
    for (let i = 0; i < 4; i++) {
      const m = beeModel(), a = i * 1.57 + 0.5;
      m.position.set(Math.cos(a) * 0.13, 0.02 + i * 0.003, Math.sin(a) * 0.11);
      m.rotation.set(range(-0.08, 0.08), a + 0.7, range(-0.08, 0.08));
      this.group.add(m);
      this.bees.push({ m, p: V(), v: V(), spin: 0, a: m.rotation.y, delay: i * 0.85 + range(0, 0.2), phase: 0, drift: rand() * 6 });
    }
    // 引线接在第一只的药筒口上
    const b = this.bees[0]!.m, end = V(0, 0, 0.049).applyEuler(b.rotation).add(b.position);
    this.addFuse(end.x, end.y, end.z, 0.13, 1.15);
  }
  protected override start() {
    this.w.heat(this.fuseTip(), 0.7);
    this.group.updateWorldMatrix(true, true);
    for (const b of this.bees) b.m.getWorldPosition(b.p);
    this.loops.push(this.w.sound.loop('buzz', this.bees[0]!.p, 0.9));
  }
  protected burn(dt: number) {
    const w = this.w;
    let ground = 0, sky: Flyer | undefined;
    for (const b of this.bees) {
      const t = this.t - b.delay, fly = t - Bees.GROUND;
      if (t < 0 || b.phase === 3) continue;
      if (b.phase === 0 && fly > 0) { b.phase = 1; w.lookUp(1.7, 0.3); w.sound.play('light', b.p, { gain: 1.1, rate: 0.8 }); }
      if (b.phase === 1 && fly > Bees.FLIGHT) b.phase = 2;
      const floor = groundHeight(b.p.x, b.p.z) + 0.03;
      if (b.phase === 0) {
        ground++;
        b.spin += (46 * Math.min(1, t * 1.6) - b.spin) * Math.min(1, dt * 5);
        b.v.set(Math.cos(t * 5 + b.drift), 0, Math.sin(t * 4 + b.drift)).multiplyScalar(0.28 * t);
        b.p.addScaledVector(b.v, dt); b.p.y = floor + 0.04 * Math.max(0, t - 0.6);
      } else if (b.phase === 1) {
        sky = b;
        b.v.x += Math.sin(fly * 7 + b.drift) * 2.2 * dt; b.v.z += (Math.cos(fly * 6 + b.drift) * 2 - 0.5) * dt;
        b.v.y += (6.2 - b.v.y) * Math.min(1, dt * 2.6);
        b.p.addScaledVector(b.v, dt);
      } else {
        // 药烧完了，靠翅膀自转慢慢飘下来
        b.spin *= Math.exp(-0.5 * dt);
        b.v.y += (-3.4 - b.v.y) * Math.min(1, dt * 1.6);
        b.v.x *= Math.exp(-dt); b.v.z *= Math.exp(-dt);
        b.p.addScaledVector(b.v, dt);
        if (b.p.y <= floor) { b.p.y = floor - 0.008; b.phase = 3; }
      }
      b.a += b.spin * dt;
      this.group.worldToLocal(b.m.position.copy(b.p));
      const tip = b.phase === 3 ? 0.1 : 0.12;
      b.m.rotation.set(Math.sin(t * 9 + b.drift) * tip, b.a, Math.cos(t * 8 + b.drift) * tip);
      if (b.phase > 1) continue;
      const green = b.phase === 1 && fly > 0.75;
      const style = b.phase === 0 ? ORANGE : green ? LIME : GOLDEN;
      for (let n = dt * (b.phase ? 380 : 650) * Math.min(1, t * 2 + 0.2) + rand(); n >= 1; n--) {
        const a = b.a + (rand() < 0.5 ? 0 : Math.PI) + range(-0.5, 0.5) - b.spin * dt * rand(), s = b.phase ? range(0.5, 1.9) : range(0.8, 3);
        w.sparks.emit({ x: b.p.x + Math.sin(a) * 0.05, y: b.p.y - b.v.y * dt * rand(), z: b.p.z + Math.cos(a) * 0.05 },
          Math.sin(a) * s, b.phase ? range(-2.6, 0.2) : range(-0.1, 1.3), Math.cos(a) * s, style, 0, range(0.5, 1.3));
      }
      w.sparks.emit(b.p, 0, 0, 0, green ? GLOW_LIME : GLOW_GOLD);
      if (rand() < dt * (b.phase ? 20 : 9)) w.smoke.puff(b.p, { size: 0.05, grow: green ? 0.9 : 0.6, life: 3.5, alpha: 0.2, speed: 0.4, up: 0.15 });
      if (b === sky) w.lights.flash(w.time, b.p, green ? [0.6, 1, 0.35] : [1, 0.7, 0.35], (green ? 9 : 5) * Math.min(1, 0.25 + b.p.y * 0.3), 9, false, false);
    }
    const c = this.group.position;
    if (ground) w.lights.flash(w.time, { x: c.x, y: c.y + 0.3, z: c.z }, [1, 0.62, 0.28], 1.5, 9);
    this.loops[0]?.gain(ground || sky ? Math.min(1, 0.45 * ground + (sky ? 0.5 / (1 + sky.p.y * 0.12) : 0)) : 0);
    if (this.bees.every((b) => b.phase === 3)) this.finish();
  }
}

// ───────── 地转小蜜蜂
interface Disc { m: THREE.Mesh; p: THREE.Vector3; v: THREE.Vector3; a: number; delay: number; life: number; turn: number; done: boolean }
const HUES: { s: SparkStyle; g: SparkStyle; c: RGB }[] = ([[5.5, 0.75, 0.55], [0.8, 4.6, 1.5], [4.6, 4.2, 3.2]] as RGB[]).map((c) =>
  ({ s: spark(c, [c[0] * 0.5, c[1] * 0.35, c[2] * 0.25], { ground: true, life: 0.3, drag: 2.4, size: 0.012, trail: 0.04 }), g: glow(c, 0.06), c }));

/** 一把小圆饼，红→绿→白变色，满地乱窜 */
export class GroundBees extends Firework {
  override radius = 0.24;
  protected override fuseTime = 1.1;
  private discs: Disc[] = [];
  constructor(w: World) {
    super(w);
    const geo = new THREE.CylinderGeometry(0.034, 0.034, 0.022, 24);
    const top = () => painted(64, 64, (c) => {
      c.fillStyle = '#c9241f'; c.fillRect(0, 0, 64, 64);
      c.fillStyle = '#f5cf3a'; c.beginPath(); c.arc(32, 32, 21, 0, 7); c.fill();
      c.fillStyle = '#231a10'; c.fillRect(12, 24, 40, 5); c.fillRect(12, 36, 40, 5);
    });
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(geo, [plain([0xc9241f, 0x1f7f4a, 0xd8a324][i % 3]!, 0.5), top(), plain(0x8d7654)]), top3 = i < 3;
      // 底下七个挨着摆一圈，上面三个压在它们身上
      const a = top3 ? i * 2.094 + 0.3 : i * 1.047, r = top3 ? 0.04 : i === 9 ? 0 : 0.071;
      m.position.set(Math.cos(a) * r, top3 ? 0.0345 : 0.012, Math.sin(a) * r);
      m.rotation.set(range(-0.02, 0.02), rand() * 6, range(-0.02, 0.02));
      m.castShadow = true;
      this.group.add(m);
      this.discs.push({ m, p: V(), v: V(), a: rand() * 6, delay: i * 0.3 + range(0, 0.25), life: range(3.4, 4.6), turn: range(-3, 3), done: false });
    }
    const top0 = this.discs[0]!.m.position;
    this.addFuse(top0.x, 0.045, top0.z, 0.12);
  }
  protected override start() {
    this.w.heat(this.fuseTip(), 0.7);
    this.group.updateWorldMatrix(true, true);
    for (const d of this.discs) d.m.getWorldPosition(d.p);
    this.loops.push(this.w.sound.loop('buzz', this.group.position, 1.1));
  }
  protected burn(dt: number) {
    const w = this.w, mid = V(), tint: [number, number, number] = [0, 0, 0];
    let lit = 0;
    for (const d of this.discs) {
      const t = this.t - d.delay;
      if (t < 0 || d.done) continue;
      if (t > d.life) {
        d.done = true;
        d.p.y = groundHeight(d.p.x, d.p.z) + 0.01;
        this.group.worldToLocal(d.m.position.copy(d.p)); d.m.rotation.set(0, d.a, 0);
        w.smoke.puff(d.p, { size: 0.04, grow: 0.4, life: 2.5, alpha: 0.25, speed: 0.1 });
        w.debris.mark(d.p.x, d.p.z, range(0.12, 0.2));
        continue;
      }
      // 转起来才跑得动；方向一直在变，偶尔蹦一下
      const k = Math.min(1, t * 1.5);
      d.turn += range(-30, 30) * dt; d.turn *= Math.exp(-0.8 * dt);
      const go = t * d.turn * 0.8 + d.delay * 9;
      d.v.x += Math.cos(go) * 3.4 * k * dt; d.v.z += Math.sin(go) * 3.4 * k * dt;
      d.v.x *= Math.exp(-1.5 * dt); d.v.z *= Math.exp(-1.5 * dt); d.v.y -= 9.81 * dt;
      d.p.addScaledVector(d.v, dt);
      const floor = groundHeight(d.p.x, d.p.z) + 0.016;
      if (d.p.y <= floor) { d.p.y = floor; d.v.y = k === 1 && rand() < dt * 2.2 ? range(0.7, 1.7) : 0; }
      if (d.p.x < YARD.left + 0.3 || d.p.x > YARD.right - 0.3) { d.p.x = Math.max(YARD.left + 0.3, Math.min(YARD.right - 0.3, d.p.x)); d.v.x *= -1; }
      if (d.p.z < YARD.back + 0.4 || d.p.z > 4.2) { d.p.z = Math.max(YARD.back + 0.4, Math.min(4.2, d.p.z)); d.v.z *= -1; }
      const da = 52 * k * dt;
      this.group.worldToLocal(d.m.position.copy(d.p));
      d.m.rotation.set(Math.sin(t * 17) * 0.12, d.a, Math.cos(t * 15) * 0.12);
      const h = HUES[Math.min(2, Math.floor((t / d.life) * 3))]!;
      for (let n = dt * 300 * (0.3 + 0.7 * k) + rand(); n >= 1; n--) {
        const a = d.a + da * rand() + range(-0.25, 0.25), s = range(1.2, 4.2);
        w.sparks.emit(d.p, Math.cos(a) * s, range(-0.1, 1.5), Math.sin(a) * s, h.s, 0, range(0.4, 1.3));
      }
      d.a += da;
      w.sparks.emit({ x: d.p.x, y: d.p.y + 0.02, z: d.p.z }, 0, 0, 0, h.g);
      if (rand() < dt * 3) w.smoke.puff({ x: d.p.x, y: d.p.y + 0.1, z: d.p.z }, { size: 0.1, grow: 1.1, life: 4.5, alpha: 0.17, speed: 0.5, up: 0.45 });
      lit++; mid.add(d.p);
      for (let i = 0; i < 3; i++) tint[i]! += h.c[i]!;
    }
    // 合成一盏灯，避免每只各抢一盏来回闪
    if (lit) w.lights.flash(w.time, { x: mid.x / lit, y: 0.4, z: mid.z / lit }, tint, 0.9 + 0.3 * lit, 9);
    this.loops[0]?.gain(Math.min(1, lit * 0.22));
    if (this.discs.every((d) => d.done)) this.finish();
  }
}

// ───────── 模切纸板立牌：轮廓和印刷共用同一组点（0–1，y 朝上）
type Pts = [number, number][];
type Ctx = CanvasRenderingContext2D;
const smooth = (pts: Pts, closed = true, n = 220) => new THREE.CatmullRomCurve3(pts.map(([x, y]) => V(x, y)), closed, 'centripetal').getPoints(n);
const S = 512;
function trace(c: Ctx, pts: Pts, closed = true) {
  c.beginPath();
  smooth(pts, closed, 80).forEach((p, i) => (i ? c.lineTo(p.x * S, (1 - p.y) * S) : c.moveTo(p.x * S, (1 - p.y) * S)));
}
const dot = (c: Ctx, x: number, y: number, r: number, fill: string, ry = r) => { c.fillStyle = fill; c.beginPath(); c.ellipse(x * S, (1 - y) * S, r * S, ry * S, 0, 0, 7); c.fill(); };
function shape(c: Ctx, pts: Pts, fill: string, stroke?: string, lw = 4) { trace(c, pts); c.fillStyle = fill; c.fill(); if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); } }
function line(c: Ctx, pts: Pts, stroke: string, lw = 4) { trace(c, pts, false); c.strokeStyle = stroke; c.lineWidth = lw; c.lineCap = c.lineJoin = 'round'; c.stroke(); }

function standee(outline: Pts, size: number, art: (c: Ctx) => void, title: string, bg: string) {
  const g = new THREE.Group();
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(smooth(outline).map((p) => new THREE.Vector2(p.x, p.y))), { depth: 0.014, bevelEnabled: false });
  const face = painted(S, S, (c) => { art(c); trace(c, outline); c.strokeStyle = '#fff3c4'; c.lineWidth = 13; c.stroke(); }, { roughness: 0.42 });
  const card = new THREE.Mesh(geo, [face, plain(0xcdb98f)]);
  card.scale.setScalar(size); card.position.set(-size / 2, 0.052, -0.007 * size);
  const box = new THREE.Mesh(new THREE.BoxGeometry(size * 0.72, 0.075, 0.075).translate(-size * 0.04, 0.036, 0), (() => {
    const side = plain(new THREE.Color(bg).getHex(), 0.5), front = painted(512, 128, (c) => {
      c.fillStyle = bg; c.fillRect(0, 0, 512, 128);
      c.strokeStyle = '#ffd45e'; c.lineWidth = 6; c.strokeRect(8, 8, 496, 112);
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
      c.font = 'bold 68px "Kaiti SC","STKaiti","KaiTi",serif'; c.lineWidth = 10; c.strokeStyle = 'rgba(40,0,0,.7)'; c.strokeText(title, 256, 54); c.fillStyle = '#ffe58a'; c.fillText(title, 256, 54);
      c.font = '17px sans-serif'; c.fillStyle = '#fff'; c.fillText('点燃后请离开两米以外观看', 256, 103);
    }, { roughness: 0.45 });
    return [side, side, side, side, front, front];
  })());
  for (const m of [card, box]) { m.castShadow = true; m.receiveShadow = true; }
  g.add(card, box);
  return g;
}

const HEN: Pts = [[0.03, 0.70], [0.1, 0.745], [0.12, 0.8], [0.1, 0.87], [0.145, 0.875], [0.17, 0.94], [0.215, 0.9], [0.26, 0.95], [0.285, 0.88], [0.325, 0.87], [0.315, 0.79], [0.35, 0.7], [0.44, 0.6], [0.57, 0.56], [0.68, 0.62], [0.76, 0.76], [0.83, 0.87], [0.87, 0.8], [0.93, 0.82], [0.92, 0.72], [0.98, 0.68], [0.93, 0.59], [0.96, 0.52], [0.88, 0.44], [0.83, 0.3], [0.7, 0.13], [0.5, 0.04], [0.3, 0.1], [0.17, 0.25], [0.13, 0.42], [0.15, 0.54], [0.09, 0.55], [0.07, 0.63]];
const DOG: Pts = [[0.02, 0.66], [0.05, 0.735], [0.13, 0.76], [0.18, 0.84], [0.22, 0.97], [0.29, 0.88], [0.36, 0.93], [0.385, 0.8], [0.42, 0.7], [0.54, 0.7], [0.67, 0.66], [0.78, 0.54], [0.83, 0.47], [0.88, 0.56], [0.86, 0.7], [0.91, 0.76], [0.97, 0.68], [0.965, 0.52], [0.88, 0.4], [0.85, 0.28], [0.82, 0.14], [0.8, 0.03], [0.6, 0.03], [0.57, 0.09], [0.62, 0.15], [0.6, 0.25], [0.5, 0.34], [0.43, 0.3], [0.43, 0.12], [0.41, 0.03], [0.27, 0.03], [0.25, 0.1], [0.3, 0.16], [0.28, 0.36], [0.25, 0.49], [0.17, 0.53], [0.07, 0.57]];

function henArt(c: Ctx) {
  const g = c.createLinearGradient(0, 0.2 * S, 0, S);
  g.addColorStop(0, '#e59a3a'); g.addColorStop(0.55, '#c9661f'); g.addColorStop(1, '#8a3512');
  c.fillStyle = g; c.fillRect(0, 0, S, S);
  // 鳞片状羽毛
  for (let r = 0; r < 26; r++) for (let i = 0; i < 26; i++) {
    const x = (i + (r % 2) / 2) * 0.04, y = 0.72 - r * 0.028;
    c.strokeStyle = `rgba(${r % 3 ? '90,30,8' : '255,205,120'},.45)`; c.lineWidth = 2; c.beginPath(); c.arc(x * S, (1 - y) * S, 0.022 * S, 0.1, 3.04); c.stroke();
  }
  // 尾羽
  for (const [i, [x, y]] of ([[0.82, 0.86], [0.92, 0.81], [0.97, 0.68], [0.95, 0.53]] as Pts).entries()) shape(c, [[0.68, 0.45], [(0.68 + x) / 2 - 0.05, (0.45 + y) / 2 + 0.05], [x, y], [(0.68 + x) / 2 + 0.05, (0.45 + y) / 2 - 0.05]], i % 2 ? '#1d3b34' : '#27221f', 'rgba(240,190,90,.6)', 3);
  // 颈部蓑羽
  for (let i = 0; i < 16; i++) line(c, [[0.19 + i * 0.008, 0.72], [0.15 + i * 0.016, 0.58], [0.14 + i * 0.022, 0.42 + 0.05 * Math.sin(i * 2)]], i % 2 ? '#f6c65b' : '#d98a26', 6);
  // 翅膀
  shape(c, [[0.36, 0.46], [0.5, 0.5], [0.68, 0.44], [0.8, 0.3], [0.66, 0.24], [0.48, 0.22], [0.36, 0.32]], '#a94a17', '#5d220a', 5);
  for (let i = 0; i < 5; i++) line(c, [[0.42 + i * 0.05, 0.44 - i * 0.01], [0.5 + i * 0.055, 0.35 - i * 0.012], [0.62 + i * 0.035, 0.26 + i * 0.008]], i % 2 ? '#f0b04a' : '#5d220a', 4);
  // 头
  dot(c, 0.21, 0.76, 0.1, '#e8a040');
  shape(c, [[0.1, 0.8], [0.09, 0.89], [0.145, 0.885], [0.17, 0.96], [0.215, 0.91], [0.26, 0.97], [0.29, 0.89], [0.34, 0.88], [0.3, 0.8], [0.2, 0.83]], '#d8201f', '#7d0d0d', 4);
  shape(c, [[0.13, 0.67], [0.17, 0.62], [0.14, 0.53], [0.08, 0.54], [0.08, 0.64]], '#d8201f', '#7d0d0d', 4);
  shape(c, [[0.01, 0.69], [0.12, 0.76], [0.14, 0.7], [0.1, 0.66]], '#f3c02c', '#7a4a08', 4);
  dot(c, 0.19, 0.765, 0.036, '#fff'); dot(c, 0.182, 0.763, 0.022, '#1a120c'); dot(c, 0.176, 0.773, 0.008, '#fff');
}
function dogArt(c: Ctx) {
  const g = c.createLinearGradient(0, 0.1 * S, 0, S);
  g.addColorStop(0, '#eab45c'); g.addColorStop(0.6, '#d08a35'); g.addColorStop(1, '#b06a22');
  c.fillStyle = g; c.fillRect(0, 0, S, S);
  for (let i = 0; i < 900; i++) { const x = Math.random(), y = Math.random(); c.strokeStyle = Math.random() < 0.5 ? 'rgba(110,60,15,.28)' : 'rgba(255,225,160,.3)'; c.lineWidth = 2; c.beginPath(); c.moveTo(x * S, y * S); c.lineTo((x + 0.022) * S, (y + 0.01) * S); c.stroke(); }
  // 白肚皮、白爪子、尾巴尖
  shape(c, [[0.28, 0.5], [0.36, 0.46], [0.5, 0.36], [0.42, 0.28], [0.27, 0.32]], '#f7ead2');
  for (const x of [0.33, 0.69]) dot(c, x, 0.05, 0.12, '#f7ead2', 0.045);
  dot(c, 0.89, 0.72, 0.055, '#f7ead2');
  // 后腿、前腿分界
  line(c, [[0.62, 0.46], [0.6, 0.32], [0.68, 0.22], [0.66, 0.12]], '#6f3f10', 6);
  line(c, [[0.37, 0.36], [0.35, 0.2], [0.36, 0.08]], '#6f3f10', 4);
  for (const x of [0.31, 0.35, 0.65, 0.7]) line(c, [[x, 0.035], [x, 0.065]], '#6f3f10', 4);
  // 脸：白嘴套、使劲的眼睛、憋红的腮帮、汗
  shape(c, [[0.0, 0.66], [0.08, 0.72], [0.17, 0.7], [0.2, 0.6], [0.12, 0.53], [0.05, 0.56]], '#f7ead2');
  dot(c, 0.045, 0.7, 0.032, '#1c1512', 0.026);
  line(c, [[0.06, 0.61], [0.09, 0.625], [0.12, 0.605], [0.15, 0.625], [0.18, 0.61]], '#5a2a10', 5);
  line(c, [[0.17, 0.79], [0.215, 0.765], [0.17, 0.745]], '#1c1512', 7);
  line(c, [[0.15, 0.83], [0.21, 0.805]], '#1c1512', 6);
  dot(c, 0.24, 0.69, 0.034, 'rgba(230,80,60,.55)', 0.024);
  shape(c, [[0.215, 0.94], [0.2, 0.86], [0.265, 0.87]], '#b9635a'); shape(c, [[0.35, 0.91], [0.31, 0.86], [0.37, 0.82]], '#9c5a22');
  for (const [x, y] of [[0.3, 0.8], [0.34, 0.74]] as Pts) dot(c, x, y, 0.011, '#cfeaff', 0.018);
  // 红项圈和铃铛
  line(c, [[0.24, 0.52], [0.32, 0.57], [0.41, 0.69]], '#cf2320', 15); dot(c, 0.3, 0.535, 0.026, '#f4c93a');
}

// ───────── 母鸡下蛋
const EGG_HOT = spark([5.5, 1.1, 0.6], [2.6, 0.3, 0.08], { ground: true, life: 0.5, size: 0.012 }), EGG_GREEN = spark([0.9, 4.6, 1.2], [0.4, 1.6, 0.2], { ground: true, life: 0.55, size: 0.013 });
export class Hen extends Firework {
  override radius = 0.24;
  protected override fuseTime = 1.4;
  private static BLOW = 5.2;
  private egg: THREE.Mesh;
  /** 多数会“啪”地爆掉，少数慢慢瘪下去 */
  private pops = rand() < 0.7;
  private next = 0;
  constructor(w: World) {
    super(w);
    this.group.add(standee(HEN, 0.4, henArt, '母鸡下蛋', '#c22a1e'));
    // 气球：嘴在原点，向 +x 鼓出去，外端略尖，像个蛋
    const prof = [[0.05, 0], [0.09, 0.04], [0.3, 0.12], [0.62, 0.36], [0.86, 0.78], [0.93, 1.15], [0.85, 1.6], [0.6, 2], [0.3, 2.2], [0, 2.26]].map(([x, y]) => new THREE.Vector2(x, y));
    const color = [0xe23a30, 0xf08aa0, 0xf3b63c][Math.floor(rand() * 3)]!;
    this.egg = new THREE.Mesh(new THREE.LatheGeometry(new THREE.SplineCurve(prof).getPoints(40), 40).rotateZ(-Math.PI / 2),
      new THREE.MeshPhysicalMaterial({ color, roughness: 0.22, clearcoat: 0.8, clearcoatRoughness: 0.15, transparent: true, opacity: 0.93, emissive: color, emissiveIntensity: 0.05, side: THREE.DoubleSide }));
    this.egg.position.set(0.139, 0.2, 0); this.egg.scale.setScalar(0.012); this.egg.castShadow = true;
    this.egg.name = 'egg';
    this.group.add(this.egg);
    this.addFuse(0.127, 0.165, 0, 0.13, 1.95); // 纸板后缘、气球嘴下方
  }
  private tail() { return this.group.localToWorld(V(0.17, 0.17, 0.02)); }
  protected override start() {
    const p = this.tail();
    this.w.heat(p, 0.6);
    this.w.sound.play('whistle', p, { gain: 0.8, rate: 0.75, priority: true });
    this.w.after(1.3, () => { if (this.state === 'burning') this.w.sound.play('whistle', p, { gain: 0.65, rate: 0.95 }); });
    this.loops.push(this.w.sound.loop('fizz', p, 0.5));
  }
  protected burn(dt: number) {
    const w = this.w, t = this.t, p = this.tail(), jet = Math.min(1, t * 4) * Math.max(0, Math.min(1, (Hen.BLOW - t) * 1.2));
    const a0 = -this.group.rotation.y;
    if (jet > 0) {
      for (let n = dt * 230 * jet + rand(); n >= 1; n--) {
        const a = a0 + range(-0.75, 0.75), s = range(0.8, 3.2);
        w.sparks.emit({ x: p.x, y: p.y - 0.05, z: p.z }, Math.cos(a) * s, range(-0.3, 1.7), Math.sin(a) * s, Math.sin(t * 5) > 0.2 ? EGG_GREEN : EGG_HOT, 0, range(0.5, 1.2));
      }
      if (t > this.next) { this.next = t + range(0.05, 0.22); w.sound.play('crackle', p, { gain: 0.3, rate: 1.3 }); }
      if (rand() < dt * 9) w.smoke.puff(p, { size: 0.05, grow: 0.7, life: 3.5, alpha: 0.2, speed: 0.4, up: 0.4 });
      w.lights.flash(w.time, { x: p.x, y: p.y + 0.2, z: p.z + 0.3 }, [1, 0.6, 0.35], 1.1 * jet, 9);
    }
    this.loops[0]?.gain(jet);
    // 一口一口地吹大
    const k = Math.max(0, Math.min(1, (t - 0.5) / (Hen.BLOW - 0.7))), puffing = k + 0.018 * Math.sin(t * 11) * (k < 1 ? 1 : 0);
    let r = 0.012 + 0.098 * Math.pow(Math.max(0, puffing), 0.6);
    const after = t - Hen.BLOW - 0.8;
    if (after > 0 && this.pops) {
      const c = this.egg.localToWorld(V(1.1, 0, 0));
      this.egg.visible = false;
      snap(w, c, 0.8);
      w.debris.burst(c, 16, 1.8);
      for (let i = 0; i < 5; i++) w.smoke.puff(c, { size: 0.08, grow: 0.5, life: 2, alpha: 0.2, speed: 1 });
      w.sound.play('pop', c, { gain: 1.5, rate: 0.7, priority: true });
      w.shake(c, 0.15);
      return this.finish();
    }
    if (after > 0) r *= Math.max(0.3, 1 - after / 2.4);
    const lean = after > 0 ? Math.min(1, after / 2) : 0;
    this.egg.scale.set(r * (1 - lean * 0.25), r * (1 - lean * 0.5), r);
    this.egg.rotation.set(0, 0, Math.sin(t * 6) * 0.035 - lean * 0.9 + 0.12);
    if (after > 2.4) this.finish();
  }
}

// ───────── 小狗拉屎
const FLAME: SparkStyle = { life: 0.3, drag: 1, size: 0.05, trail: 0, grav: -0.35, flicker: 0.5, from: [3.4, 1.5, 0.3], to: [1.4, 0.18, 0.02] };
const SPIT = spark([5.5, 3, 1], [2.6, 0.5, 0.05], { ground: true, life: 0.35, size: 0.009 });
const RINGS = 150, SIDES = 9;
export class Dog extends Firework {
  override radius = 0.24;
  protected override fuseTime = 1.5;
  private static LENGTH = 1.15;
  private static TIME = 9;
  private snake: THREE.Mesh;
  private path: THREE.Vector3[] = [];
  private next = 0;
  private marked = 0;
  constructor(w: World) {
    super(w);
    this.group.add(standee(DOG, 0.42, dogArt, '小狗拉屎', '#1f6b4a'));
    const g = new THREE.BufferGeometry(), idx: number[] = [], n = (RINGS + 1) * SIDES;
    for (const name of ['position', 'normal', 'color']) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    for (let i = 0; i < RINGS; i++) for (let j = 0; j < SIDES; j++) { const a = i * SIDES + j, b = i * SIDES + ((j + 1) % SIDES); idx.push(a, a + SIDES, b, b, a + SIDES, b + SIDES); }
    g.setIndex(idx);
    this.snake = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }));
    this.snake.frustumCulled = false; this.snake.visible = false; this.snake.castShadow = true;
    this.group.add(this.snake);
    this.addFuse(0.147, 0.206, 0, 0.12, 1.4); // 尾巴下面，朝后伸
  }
  private butt() { return V(0.155, 0.21, 0); }
  protected override start() {
    // 先定好蛇要走的路：从屁股垂到地上，再在雪地上越盘越弯
    const p = this.butt(), step = Dog.LENGTH / RINGS, side = rand() < 0.5 ? 1 : -1, seed = rand() * 6;
    let pitch = -0.25, yaw = 0;
    for (let i = 0; i <= RINGS + 1; i++) {
      this.path.push(p.clone());
      const q = this.group.localToWorld(p.clone()), floor = groundHeight(q.x, q.z) - this.group.position.y + 0.02, u = i * step;
      if (p.y > floor + 0.012) pitch = Math.max(-1.35, pitch - 0.06 * (1 + u * 4)); else pitch *= 0.88;
      yaw = Math.min(1, u / 0.25) * (0.55 + 1.25 * Math.sin(u * 12 * side + seed));
      p.x += Math.cos(pitch) * Math.cos(yaw) * step; p.z += Math.cos(pitch) * Math.sin(yaw) * step; p.y = Math.max(floor, p.y + Math.sin(pitch) * step);
    }
    this.w.heat(this.group.localToWorld(this.butt()), 0.6);
    this.loops.push(this.w.sound.loop('hiss', this.group.position, 0.7));
  }
  private grow(len: number, heat = 1) {
    const g = this.snake.geometry, pos = g.attributes.position as THREE.BufferAttribute, nor = g.attributes.normal as THREE.BufferAttribute, col = g.attributes.color as THREE.BufferAttribute;
    const step = Dog.LENGTH / RINGS, T = V(), A = V(), B = V(), N = V(), C = V();
    for (let i = 0; i <= RINGS; i++) {
      const u = Math.min(i * step, len), f = u / step, k = Math.min(RINGS, Math.floor(f)), born = len - u; // born：从头部往回数，纹理跟着灰一起往前走
      C.lerpVectors(this.path[k]!, this.path[k + 1]!, f - k);
      T.subVectors(this.path[k + 1]!, this.path[k]!).normalize();
      A.crossVectors(T, Math.abs(T.y) > 0.95 ? V(1) : UP).normalize(); B.crossVectors(T, A);
      const tip = Math.min(1, Math.sqrt(born / 0.035)), lump = 1 + 0.16 * Math.sin(born * 95) + 0.12 * Math.sin(born * 41 + 1);
      const hot = heat * Math.max(0, 1 - u / 0.05);
      for (let j = 0; j < SIDES; j++) {
        const a = (j / SIDES) * Math.PI * 2, rough = Math.sin(born * 260 + j * 2.7) * Math.sin(born * 137 + j * 5.1), r = 0.0205 * tip * lump * (1 + 0.13 * rough), v = i * SIDES + j;
        N.copy(A).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a));
        pos.setXYZ(v, C.x + N.x * r, C.y + N.y * r, C.z + N.z * r); nor.setXYZ(v, N.x, N.y, N.z);
        const s = 0.05 + 0.04 * (rough + 1) / 2 + (rough > 0.7 ? 0.09 : 0);
        col.setXYZ(v, s * 1.08 + hot * 1.6, s + hot * 0.35, s * 0.92 + hot * 0.04);
      }
    }
    pos.needsUpdate = nor.needsUpdate = col.needsUpdate = true;
  }
  protected burn(dt: number) {
    const w = this.w, t = this.t, D = Dog.TIME, p = this.group.localToWorld(this.butt()), a0 = -this.group.rotation.y;
    // 前一秒先噼啪喷火星，然后才开始“拉”
    const k = Math.max(0, Math.min(1, (t - 1) / (D - 1.6))), len = Dog.LENGTH * (1 - (1 - k) ** 1.5), fire = Math.min(1, t * 4) * Math.max(0, Math.min(1, (D - t) / 0.8));
    if (k > 0 && k < 1) { this.snake.visible = true; this.grow(Math.max(0.004, len)); }
    for (let n = dt * 85 * fire + rand(); n >= 1; n--) w.sparks.emit({ x: p.x + range(-0.012, 0.03), y: p.y + range(-0.02, 0.015), z: p.z + range(-0.014, 0.014) }, range(-0.05, 0.3), range(0.1, 0.5), range(-0.1, 0.1), FLAME, 0, range(0.5, 1.2), range(0.6, 1.2));
    for (let n = dt * (t < 1.2 ? 260 : 22) * fire + rand(); n >= 1; n--) { const a = a0 + range(-0.9, 0.9), s = range(0.6, 2.6); w.sparks.emit(p, Math.cos(a) * s, range(-0.4, 1.6), Math.sin(a) * s, SPIT, 0, range(0.5, 1.2)); }
    if (t > this.next && fire > 0.5) { this.next = t + (t < 1.2 ? 0.1 : range(0.7, 1.6)); w.sound.play('crackle', p, { gain: t < 1.2 ? 0.45 : 0.16, rate: 1.4 }); }
    if (rand() < dt * 7 * fire) w.smoke.puff({ x: p.x, y: p.y + 0.12, z: p.z }, { size: 0.05, grow: 0.7, life: 4, alpha: 0.24, speed: 0.2, up: 0.6 });
    // 热灰把雪烫黑
    const reach = Math.floor(len / 0.16);
    if (reach > this.marked) { this.marked = reach; const q = this.group.localToWorld(this.path[Math.min(RINGS, Math.floor((len / Dog.LENGTH) * RINGS))]!.clone()); if (q.y - groundHeight(q.x, q.z) < 0.06) w.debris.mark(q.x, q.z, 0.13); }
    w.lights.flash(w.time, { x: p.x, y: p.y + 0.12, z: p.z + 0.3 }, [1, 0.55, 0.22], 0.75 * fire * range(0.8, 1), 9);
    this.loops[0]?.gain(fire);
    if (t < D) return;
    this.grow(Dog.LENGTH, 0);
    for (let i = 0; i < 5; i++) { const [x, y, z] = onSphere(); w.smoke.puff({ x: p.x + x * 0.03, y: p.y + y * 0.03, z: p.z + z * 0.03 }, { size: 0.05, grow: 0.6, life: 3, alpha: 0.25, up: 0.6 }); }
    this.finish();
  }
}
const UP = V(0, 1, 0);
