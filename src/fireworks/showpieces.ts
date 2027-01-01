import * as THREE from 'three';
import type { RGB, SparkStyle } from '../render/SparkSystem';
import { positionAt } from '../sim/ballistics';
import { onSphere, pick, rand, range } from '../core/random';
import { Firework } from './Firework';
import { painted, plain } from './models';
import type { P3, World } from './world';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const spark = (from: RGB, to: RGB, o: Partial<SparkStyle> = {}): SparkStyle => ({ life: 0.5, drag: 1.4, size: 0.01, trail: 0.04, grav: 1, flicker: 0.3, from, to, ...o });

// ───────── 动感足球
const R = 0.125;
/** 截角二十面体：12 块黑五边形、20 块白六边形，按离哪块面最近来上色 */
function ballTexture() {
  const f = (1 + Math.sqrt(5)) / 2, five: THREE.Vector3[] = [], six: THREE.Vector3[] = [];
  for (const a of [-1, 1]) for (const b of [-f, f]) five.push(V(0, a, b), V(a, b, 0), V(b, 0, a));
  for (const a of [-1, 1]) for (const b of [-1, 1]) { for (const c of [-1, 1]) six.push(V(a, b, c)); six.push(V(0, a / f, b * f), V(a / f, b * f, 0), V(a * f, 0, b / f)); }
  const faces = [...five.map((v) => ({ n: v.normalize(), d: 2.327, black: true })), ...six.map((v) => ({ n: v.normalize(), d: 2.267, black: false }))];
  return painted(1024, 512, (g) => {
    const img = g.createImageData(1024, 512), p = V();
    for (let y = 0; y < 512; y++) for (let x = 0; x < 1024; x++) {
      const th = (y / 511) * Math.PI, ph = (x / 1024) * Math.PI * 2;
      p.set(-Math.cos(ph) * Math.sin(th), Math.cos(th), Math.sin(ph) * Math.sin(th));
      let a = 0, b = 0, black = false;
      for (const k of faces) { const v = (k.n.x * p.x + k.n.y * p.y + k.n.z * p.z) / k.d; if (v > a) { b = a; a = v; black = k.black; } else if (v > b) b = v; }
      const seam = Math.min(1, (a - b) / 0.006), c = (black ? 22 : 236) * (0.35 + 0.65 * seam) * (0.97 + Math.random() * 0.03), i = (y * 1024 + x) * 4;
      img.data[i] = c; img.data[i + 1] = c * 0.985; img.data[i + 2] = c * (black ? 1.1 : 0.95); img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, { roughness: 0.38 });
}
const WHITE_JET = spark([5, 4.8, 4.3], [3.2, 1.6, 0.5], { ground: true, life: 0.85, size: 0.013 });
const TINT_JET = [spark([5, 1, 0.7], [2.6, 0.4, 0.2], { ground: true, life: 0.8, size: 0.013 }), spark([1.1, 4.6, 1.4], [0.6, 2, 0.4], { ground: true, life: 0.8, size: 0.013 })];
const RING_JET = spark([5.2, 3.9, 2.5], [3, 1.1, 0.3], { ground: true, life: 0.75, size: 0.011, trail: 0.055 });
const STEM = spark([5, 2.6, 0.7], [2.6, 0.7, 0.1], { life: 0.75, drag: 0.9, size: 0.009, trail: 0.05 });
const PINE = spark([5.5, 4.4, 2.2], [4, 1.6, 0.3], { life: 0.2, drag: 5, size: 0.008, trail: 0.05, grav: 0.3 });
const FINALE = [spark([5.4, 5.2, 4.8], [3.5, 2, 0.8], { life: 0.9, size: 0.014 }), spark([5.4, 0.8, 0.5], [2.6, 0.3, 0.1], { life: 0.85, size: 0.014 }), spark([1, 4.8, 1.5], [0.5, 2, 0.4], { life: 0.85, size: 0.014 })];
const SHARD = spark([5.4, 5.1, 4.6], [3.6, 2.2, 0.9], { life: 0.7, drag: 2.2, size: 0.018, trail: 0.07, grav: 0.5 });
const HOT: SparkStyle = { life: 0.09, drag: 1, size: 0.05, trail: 0, grav: 0, flicker: 0.2, from: [5, 2.8, 0.9], to: [4, 1.4, 0.3] };
/** 各阶段开始时间：透红光冒烟 → 侧喷旋转 → 整圈放射 → 顶上松针火花 → 开炸 → 结束 */
const STAGE = { spin: 1.8, ring: 7.6, tree: 12.6, boom: 19, end: 22.4 };

export class Football extends Firework {
  override radius = 0.24;
  protected override fuseTime = 1.6;
  private ball: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  private belt: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  private a = 0;
  private shots = [0.25, 0.8, 1.25, 1.75, 2.2, 2.6];
  private next = 0;
  constructor(w: World) {
    super(w);
    const dish = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.105, 0], [0.118, 0.01], [0.112, 0.022], [0.075, 0.026], [0.062, 0.05], [0, 0.05]].map(([x, y]) => new THREE.Vector2(x, y)), 40), plain(0x17301f, 0.3));
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(R, 56, 40), ballTexture());
    this.ball.position.y = 0.03 + R; this.ball.rotation.set(0.35, 0.5, 0.2);
    this.belt = new THREE.Mesh(new THREE.TorusGeometry(R * 1.0, 0.007, 8, 64).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.4, 0.7) }));
    this.belt.position.y = 0.03 + R; this.belt.visible = false;
    dish.castShadow = this.ball.castShadow = true;
    this.group.add(dish, this.ball, this.belt);
    this.addFuse(R * 0.93, 0.13, 0.03, 0.13);
  }
  private mid() { return this.group.localToWorld(V(0, 0.03 + R, 0)); }
  protected override start() { this.w.heat(this.mid(), 0.7); this.loops.push(this.w.sound.loop('hiss', this.mid(), 0.8), this.w.sound.loop('fizz', this.mid(), 1)); }
  private inside(r: number, g: number, b: number) { this.ball.material.emissive?.setRGB(r, g, b); }
  protected burn(dt: number) {
    const w = this.w, t = this.t, c = this.mid();
    const fade = (from: number, to: number, soft = 0.5) => Math.max(0, Math.min(1, (t - from) / soft, (to - t) / soft + 0.15));
    let light = 0, tint: RGB = [1, 0.75, 0.45], fizz = 0;
    if (t < STAGE.spin + 0.4) { // 里面先烧起来：球透红光，四面冒烟
      const k = Math.min(1, t * 1.5) * Math.min(1, (STAGE.spin + 0.4 - t) * 2.5);
      this.inside(0.09 + 1.5 * k, 0.09 + 0.28 * k, 0.07);
      for (let n = dt * 16 + rand(); n >= 1; n--) { const a = rand() * 6.28; w.smoke.puff({ x: c.x + Math.cos(a) * R, y: c.y, z: c.z + Math.sin(a) * R }, { size: 0.05, grow: 0.7, life: 3.2, alpha: 0.24, speed: 1.1, up: 0.25 }); }
      light = 2 * k; tint = [1, 0.4, 0.16];
    }
    if (t > STAGE.spin && t < STAGE.ring) { // 三个侧喷口推着球转，后半段变色
      const k = fade(STAGE.spin, STAGE.ring), da = 6.5 * k * dt;
      for (let n = dt * 780 * k + rand(); n >= 1; n--) {
        const j = Math.floor(rand() * 3), a = this.a + da * rand() + j * 2.094, out = a + 0.7 + range(-0.13, 0.13), s = range(3, 9);
        const tinted = t > STAGE.spin + 2.8 && rand() < 0.55;
        w.sparks.emit({ x: c.x + Math.cos(a) * R, y: c.y - 0.01, z: c.z + Math.sin(a) * R }, Math.cos(out) * s, range(0.2, 2), Math.sin(out) * s, tinted ? TINT_JET[j % 2]! : WHITE_JET, 0, range(0.5, 1.25));
      }
      for (let j = 0; j < 3; j++) { const a = this.a + j * 2.094; w.sparks.emit({ x: c.x + Math.cos(a) * R * 1.05, y: c.y, z: c.z + Math.sin(a) * R * 1.05 }, 0, 0, 0, HOT); }
      this.a += da; this.ball.rotation.y -= da;
      if (rand() < dt * 9) w.smoke.puff(c, { size: 0.1, grow: 1, life: 3.5, alpha: 0.13, speed: 1.6, up: 0.4 });
      light = 1.7 * k; tint = [1, 0.92, 0.8]; fizz = k;
    }
    if (t > STAGE.ring && t < STAGE.tree + 0.8) { // 腰上裂开一圈，火花像伞一样铺满地
      const k = fade(STAGE.ring, STAGE.tree + 0.8, 0.8);
      this.belt.visible = true; this.belt.material.color.setRGB(5 * k, 2.4 * k, 0.7 * k);
      for (let n = dt * 1300 * k + rand(); n >= 1; n--) {
        const a = rand() * 6.2832, s = range(3.2, 8.4);
        w.sparks.emit({ x: c.x + Math.cos(a) * R, y: c.y, z: c.z + Math.sin(a) * R }, Math.cos(a) * s, range(0.3, 1.9), Math.sin(a) * s, RING_JET, 0, range(0.5, 1.25));
      }
      this.inside(0.09 + 0.2 * k, 0.09, 0.07);
      light = 2 * k; fizz = k;
    } else this.belt.visible = false;
    if (t > STAGE.tree) { // 顶上开口往上喷，细枝末端炸成一簇簇松针
      const k = fade(STAGE.tree, STAGE.end, 0.7), boom = t > STAGE.boom, top = { x: c.x, y: c.y + R, z: c.z };
      this.inside(0.16 + 0.4 * k, 0.1 + 0.13 * k, 0.07);
      for (let n = dt * (boom ? 620 : 150) * k + rand(); n >= 1; n--) {
        const wide = boom ? 1.1 : 0.55, vx = range(-wide, wide), vz = range(-wide, wide), vy = boom ? range(3.4, 7.5) : range(3, 5.8);
        w.sparks.emit(top, vx, vy, vz, boom ? pick(FINALE) : STEM, 0, range(0.5, 1.1));
      }
      for (let n = dt * 30 * k + rand(); n >= 1; n--) {
        const vx = range(-0.6, 0.6), vz = range(-0.6, 0.6), vy = range(3.6, 6.4), at = range(0.3, 0.75);
        const e = positionAt(top, vx, vy, vz, STEM.drag, STEM.grav, at), big = range(0.7, 1.5);
        w.sparks.emit(top, vx, vy, vz, STEM, 0, at / STEM.life);
        for (let i = 0; i < 13; i++) { const d = onSphere(), s = range(1, 2.6) * big; w.sparks.emit(e, d[0] * s, d[1] * s, d[2] * s, PINE, at + range(0, 0.05), range(0.6, 1.3)); }
      }
      w.sparks.emit({ x: top.x, y: top.y + 0.02, z: top.z }, 0, 0, 0, HOT);
      if (t > this.next) { this.next = t + range(0.25, 0.5); w.sound.play('crackle', { x: c.x, y: 1.6, z: c.z }, { gain: 0.45, rate: 1.2 }); }
      if (rand() < dt * 5) w.smoke.puff({ x: c.x, y: c.y + 0.4, z: c.z }, { size: 0.12, grow: 1, life: 4, alpha: 0.14, up: 0.9 });
      light = (boom ? 5 : 2.2) * k; fizz = 0.6 * k;
      if (boom) { // 开炸：从口里射出几颗，两三人高的地方炸开
        w.lookUp(0.6, 0.12);
        while (this.shots.length && t - STAGE.boom > this.shots[0]!) { this.shots.shift(); this.shoot(top); }
      }
    }
    if (light) w.lights.flash(w.time, { x: c.x, y: t > STAGE.tree ? 1.3 : 0.55, z: c.z }, tint, light * range(0.9, 1), 9);
    this.loops[0]?.gain(t < STAGE.spin ? 1 : 0.2); this.loops[1]?.gain(fizz);
    if (t >= STAGE.end) { this.inside(0.05, 0.05, 0.05); this.ball.material.color?.setScalar(0.5); this.finish(); }
  }
  private shoot(p: P3) {
    const w = this.w, vx = range(-2.4, 2.4), vy = range(8, 10.5), vz = range(-2.6, 0.4), at = range(0.45, 0.6);
    const style = spark([5, 3.4, 1.4], [4, 1.5, 0.3], { life: 1, drag: 0.5, size: 0.03, trail: 0.06 }), e = positionAt(p, vx, vy, vz, style.drag, style.grav, at), hue = pick(FINALE);
    w.sparks.emit(p, vx, vy, vz, style, 0, at);
    w.sound.play('thump', p, { gain: 0.6, rate: 1.4 });
    w.after(at, () => {
      for (let i = 0; i < 150; i++) { const d = onSphere(), s = range(3.5, 8.5); w.sparks.emit(e, d[0] * s, d[1] * s, d[2] * s, i % 3 ? SHARD : { ...hue, size: 0.018, drag: 2.2 }, 0, range(0.5, 1.2)); }
      w.smoke.puff(e, { size: 0.25, grow: 1.6, life: 3, alpha: 0.2, up: 0.2 });
      w.lights.flash(w.time, e, [1, 0.94, 0.85], 34, 7, true);
      w.sound.play('crack', e, { gain: 1.1, priority: true });
      w.shake(e, 0.35);
    });
  }
}

// ───────── 七彩祥云
const DYES: RGB[] = [[1, 0.05, 0.05], [1, 0.62, 0.04], [0.05, 0.27, 1], [0.2, 0.72, 0.16], [0.42, 0.14, 0.85], [1, 0.76, 0.5], [1, 0.3, 0.04], [0.04, 0.62, 0.78]];
const CREAM: RGB = [1, 0.72, 0.46];
const DRAG = 0.95, GRAV = 0.42;
const star = (c: RGB, flicker: number, size: number): SparkStyle => ({ life: 1, drag: DRAG, size, trail: 0.025, grav: GRAV, flicker, from: [5.5, 5, 4.2], to: c });
const TWINKLE = star([5, 4.6, 4], 0.85, 0.11);
/** 染色烟的星：先白亮，再透出自己的颜色 */
const HEADS = DYES.map((c) => star([1.4 + c[0] * 2.4, 1 + c[1] * 2.4, 0.8 + c[2] * 2.4], 0.5, 0.05));
const POP: SparkStyle = { life: 0.3, drag: 1, size: 0.75, trail: 0, grav: 0, flicker: 0.2, from: [5, 4.4, 3.4], to: [2.4, 1, 0.3] };
const RISE: SparkStyle = { life: 1.6, drag: 0.35, size: 0.05, trail: 0.05, grav: 1, flicker: 0.4, from: [3, 1.6, 0.6], to: [1.6, 0.5, 0.1] };

function cloudBox() {
  const face = (W: number, text: string) => painted(W, 300, (g) => {
    const sky = g.createLinearGradient(0, 0, W, 300);
    ['#d8262b', '#ef8a24', '#f3c93a', '#3aa76d', '#2f7fd0', '#7a45b5'].forEach((c, i) => sky.addColorStop(i / 5, c));
    g.fillStyle = sky; g.fillRect(0, 0, W, 300);
    // 祥云纹：一圈套一圈的卷云
    for (let k = 0; k < W / 62; k++) {
      const x = 40 + k * 66 + ((k * 37) % 20), y = k % 2 ? 236 : 62 + ((k * 53) % 24), r = 30 + ((k * 29) % 14);
      for (const [dx, q] of [[0, 1], [-r * 0.95, 0.68], [r * 0.95, 0.7]] as const) for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(x + dx, y, r * q * (1 - i * 0.24), 0, 7); g.fillStyle = i % 2 ? '#fff' : ['#f7d774', '#ffffff', '#ffd9d0'][k % 3]!; g.globalAlpha = 0.85; g.fill(); }
    }
    g.globalAlpha = 1; g.font = 'bold 104px "Kaiti SC","STKaiti","KaiTi",serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = 20; g.strokeStyle = '#8d1115'; g.strokeText(text, W / 2, 152); g.fillStyle = '#ffe889'; g.fillText(text, W / 2, 152);
    g.fillStyle = '#f5cf52'; g.fillRect(0, 0, W, 9); g.fillRect(0, 291, W, 9);
  }, { roughness: 0.42 });
  const g = new THREE.Group(), side = () => face(330, '祥云'), long = () => face(700, '七彩祥云');
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.3, 0.33).translate(0, 0.15, 0), [side(), side(), plain(0xc79a3f, 0.32, 0.75), plain(0x6b5a3c), long(), long()]);
  const rim = new THREE.LatheGeometry([[0, -0.01], [0.05, -0.01], [0.052, 0.02], [0.06, 0.022], [0.062, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 28);
  const pipe = painted(8, 64, (c) => { c.fillStyle = '#d9b36a'; c.fillRect(0, 0, 8, 64); c.fillStyle = '#17100c'; c.fillRect(0, 32, 8, 32); });
  box.castShadow = box.receiveShadow = true; g.add(box);
  for (let i = 0; i < 10; i++) { const m = new THREE.Mesh(rim, pipe); m.position.set(((i % 5) - 2) * 0.135, 0.302, i < 5 ? -0.075 : 0.075); g.add(m); }
  return g;
}

/** 三轮，每轮五发扇形齐射；每发散成十来把拖着彩色细烟的小星，连成一条彩云 */
export class Clouds extends Firework {
  override radius = 0.42;
  protected override fuseTime = 2;
  private volley = 0;
  constructor(w: World) { super(w); this.group.add(cloudBox()); this.addFuse(0.35, 0.18, 0.05, 0.18); }
  protected burn(_dt: number) {
    const w = this.w;
    while (this.volley < 3 && this.t >= this.volley * 2.7) {
      const v = this.volley++;
      for (let i = 0; i < 5; i++) w.after(i * 0.07, () => this.launch((i - 2) * 10 + range(-3, 3), v, i));
      if (v === 0) w.heat(this.group.localToWorld(V(0, 0.3, 0)), 0.9);
    }
    if (this.t > 8.4) this.finish();
  }
  private launch(tx: number, v: number, i: number) {
    const w = this.w, p = this.group.localToWorld(V((i - 2) * 0.135, 0.34, v % 2 ? 0.075 : -0.075));
    const flight = range(1.45, 1.6), vx = tx / 1.25, vy = range(25.5, 32), vz = range(-27, -21), e = positionAt(p, vx, vy, vz, RISE.drag, RISE.grav, flight);
    w.sparks.emit(p, vx, vy, vz, RISE, 0, flight / RISE.life);
    for (let k = 0; k < 14; k++) w.sparks.emit(p, range(-1.2, 1.2), range(3, 9), range(-1.2, 1.2), STEM, 0, range(0.3, 0.7));
    w.smoke.puff(p, { size: 0.12, grow: 1.1, life: 3, alpha: 0.26, up: 1.6 });
    w.lights.flash(w.time, { x: p.x, y: p.y + 0.7, z: p.z }, [1, 0.6, 0.3], 8, 9);
    w.sound.play('thump', p, { gain: 0.8, priority: i === 0 });
    w.lookUp(flight + 7.5, 0.52);
    w.after(flight, () => this.bloom(e, i));
  }
  private bloom(e: P3, i: number) {
    const w = this.w;
    for (let k = 0; k < 11; k++) {
      // 弹壳里装着十来个小药包，散开后各自朝一个方向炸成一把
      const o = onSphere(), delay = range(0, 0.4), hue = rand() < 0.2 ? 5 : pick([0, 0, 1, 1, 2, 3, 4, 6, 7]), white = hue === 5, dye = DYES[hue]!;
      const from = { x: e.x + o[0] * range(1, 8), y: e.y + o[1] * range(1, 4.5), z: e.z + o[2] * range(1, 6) };
      const d = V(o[0] * 1.2 + range(-0.5, 0.5), o[1] * 0.6 + range(0, 0.7), o[2] * 0.6 + range(-0.3, 0.3)).normalize();
      const s = range(5, 11.5) * (white ? 1.2 : 1), burn = range(1.1, 1.9) * (white ? 1.25 : 1), cone = range(0.16, 0.3), light: RGB = [d.x, d.y, d.z];
      for (let j = 0; j < 34; j++) {
        const q = onSphere(), c = cone * Math.sqrt(rand()) * s * 1.25, v = s * range(0.72, 1.12), own = burn * range(0.75, 1.1), tone = range(0.78, 1.18);
        const vx = d.x * v + q[0] * c, vy = d.y * v + q[1] * c, vz = d.z * v + q[2] * c;
        const at = { x: from.x + q[1] * 0.4, y: from.y + q[2] * 0.4, z: from.z + q[0] * 0.4 };
        w.plumes.thread(at, vx, vy, vz, own, [dye[0] * tone, dye[1] * tone, dye[2] * tone], range(0.035, 0.06), DRAG, GRAV, range(5.5, 9), delay, { hold: 0 });
        w.sparks.emit(at, vx, vy, vz, white ? TWINKLE : HEADS[hue]!, delay, own * (white ? range(1, 1.5) : 1), range(0.7, 1.25));
      }
      // 根部翻滚的奶油色浓烟，往前渐渐染上颜色
      for (let j = 0; j < 18; j++) {
        const u = (j / 18) ** 1.5, at = u * burn * 0.6, p = positionAt(from, d.x * s, d.y * s, d.z * s, DRAG, GRAV, at), q = onSphere(), r = 0.42 + at * cone * 2.2, m = Math.min(1, u * 1.9);
        const c: RGB = [CREAM[0] + (dye[0] - CREAM[0]) * m, CREAM[1] + (dye[1] - CREAM[1]) * m, CREAM[2] + (dye[2] - CREAM[2]) * m];
        w.plumes.puff({ x: p.x + q[0] * r, y: p.y + q[1] * r, z: p.z + q[2] * r }, light, c, 0.92 - 0.6 * m, 0.2, range(0.42, 0.78) * (1 + m * 0.8), m * 0.9, range(6, 9), delay + at * 0.7, [0, 0, 0], 0);
      }
      w.sparks.emit(from, 0, 0, 0, POP, delay, range(0.7, 1.3), range(0.6, 1.1));
    }
    for (let k = 0; k < 2; k++) w.smoke.puff({ x: e.x + range(-5, 5), y: e.y + range(-3, 2), z: e.z - 5 }, { size: 3, grow: 9, life: 7, alpha: 0.13, speed: 1, up: 0 });
    w.lights.flash(w.time, e, [0.85, 0.95, 1], 420, 1.6, i === 0);
    w.sound.play(i % 2 ? 'crack' : 'boom', e, { gain: 0.7, priority: i === 0 });
    if (i % 2) w.after(1, () => w.sound.play('crackle', e, { gain: 0.8 }));
  }
}
