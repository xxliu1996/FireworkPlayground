import * as THREE from 'three';
import { rand, range } from '../core/random';
import { ball, blend, fuzzy, limb, model, sculpt } from '../render/sculpt';
import type { SparkStyle } from '../render/SparkSystem';
import type { Firework } from './Firework';
import { plain } from './models';
import type { World } from './world';

/** 红毛线手套加棉袄袖子：手心在原点，手指朝 +y，袖子朝 -y；side 1 右手 */
function mitten(side: number) {
  const g = new THREE.Group(), m = fuzzy();
  const hand = blend(0.03, ball([0, 0.045, 0], [0.043, 0.062, 0.026]), limb([side * -0.022, 0.0, 0.008], [side * -0.056, 0.044, 0.016], 0.018, 0.016), limb([0, -0.03, 0], [0, 0.01, 0], 0.03, 0.036));
  g.add(model(sculpt(hand, [-0.09, -0.07, -0.05], [0.09, 0.13, 0.055], 0.0055, (_x, y) => (Math.abs(y + 0.018) < 0.007 ? 0xf0dcc0 : 0xb51d1a)), m));
  const sleeve = blend(0.02, limb([0, -0.065, 0], [0, -0.5, -0.02], 0.046, 0.07), ...[0.1, 0.19, 0.28, 0.37, 0.46].map((y) => ball([0, -y, 0], [0.058 + y * 0.035, 0.036, 0.056 + y * 0.035])));
  g.add(model(sculpt(sleeve, [-0.1, -0.6, -0.11], [0.1, -0.02, 0.1], 0.0085, (x, y, z) => ((Math.sin(x * 130) * Math.sin(y * 110) * Math.sin(z * 130 + 1) > 0.45) ? 0xc9a24a : 0x24345e)), m));
  g.traverse((o) => { o.castShadow = false; });
  return g;
}

/** 拿香点引线。按住期间每帧 update；香头贴住引线烤一会儿，引线才会着 */
export class Lighter {
  readonly group = new THREE.Group();
  target?: Firework;
  /** 引线烤热的程度，到 1 就着 */
  heat = 0;
  lit = false;
  /** 香头离引线的偏移：自己会慢慢凑过去，鼠标可以拨动它 */
  private off = new THREE.Vector3();
  private hold = 0;
  private ember: THREE.Mesh;
  private stick = new THREE.Group();

  constructor(private w: World) {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.24, 8).translate(0, -0.125, 0), plain(0x6d4a2c, 0.95));
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.0013, 0.0013, 0.12, 6).translate(0, -0.3, 0), plain(0xb3262a, 0.7));
    const ash = new THREE.Mesh(new THREE.CylinderGeometry(0.0021, 0.0025, 0.01, 8).translate(0, -0.006, 0), plain(0x8d8a86, 1));
    this.ember = new THREE.Mesh(new THREE.SphereGeometry(0.0034, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 1.1, 0.2) }));
    this.stick.add(body, tail, ash, this.ember);
    const hand = mitten(1);
    hand.position.set(0.004, -0.36, -0.016); hand.rotation.set(0.1, 0, -0.1);
    this.group.add(this.stick, hand);
    this.group.visible = false;
  }
  begin(it: Firework) { this.target = it; this.heat = this.hold = 0; this.lit = false; this.off.set(0.09, 0.05, 0.06); }
  end() { this.target = undefined; this.group.visible = false; }
  nudge(dx: number, dy: number, cam: THREE.Camera) { this.off.add(new THREE.Vector3(dx, -dy, 0).multiplyScalar(0.0006).applyQuaternion(cam.quaternion)).clampLength(0, 0.2); }

  /** near 为真表示人已经走到跟前。引线着的那一帧返回 true */
  update(dt: number, cam: THREE.Camera, near: boolean): boolean {
    const it = this.target, w = this.w;
    if (!it) return false;
    this.hold += dt;
    this.group.visible = true;
    const fuse = it.fuseTip(), t = this.hold, hand = new THREE.Vector3(0.3, -0.42, -0.3).applyQuaternion(cam.quaternion).add(cam.position);
    if (this.lit) this.off.lerp(new THREE.Vector3().subVectors(hand, fuse).setLength(0.14), 1 - Math.exp(-5 * dt)); // 着了就往回缩
    else if (near) this.off.multiplyScalar(Math.exp(-3.2 * dt));
    const shake = this.lit ? 0 : 0.006, tip = fuse.clone().add(this.off).add(new THREE.Vector3(Math.sin(t * 7.3) + Math.sin(t * 12.1), Math.sin(t * 9.1), Math.sin(t * 6.2)).multiplyScalar(shake));
    if (!near && !this.lit) tip.lerp(hand.clone().addScaledVector(new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), 0.5), 0.5);
    this.group.position.copy(tip);
    this.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tip.clone().sub(hand).normalize());
    this.ember.scale.setScalar(0.85 + 0.25 * Math.sin(t * 5) + 0.8 * Math.min(1, this.heat));
    if (rand() < dt * 7) w.smoke.puff(tip, { size: 0.006, grow: 0.09, life: 1.6, alpha: 0.12, speed: 0.02, up: 0.22 });
    w.lights.flash(w.time, tip, [1, 0.45, 0.16], 0.16 + 0.3 * this.heat, 12, false, false);
    if (this.lit || !near) return false;
    if (tip.distanceTo(fuse) < 0.03) {
      this.heat += dt / 0.55;
      for (let n = dt * 90 * this.heat ** 2 + rand(); n >= 1; n--) w.sparks.emit(fuse, range(-0.5, 0.5), range(0, 0.9), range(-0.5, 0.5), SPIT, 0, range(0.4, 1));
    } else this.heat = Math.max(0, this.heat - dt);
    if (this.heat < 1) return false;
    this.lit = true;
    for (let i = 0; i < 34; i++) w.sparks.emit(fuse, range(-1.4, 1.4), range(-0.2, 2), range(-1.4, 1.4), SPIT, 0, range(0.5, 1.3));
    w.lights.flash(w.time, fuse, [1, 0.65, 0.3], 1.6, 7);
    return true;
  }
}
const SPIT: SparkStyle = { life: 0.28, drag: 3, size: 0.0034, trail: 0.03, grav: 0.6, flicker: 0.4, from: [6, 4, 1.6], to: [3, 0.7, 0.1], ground: true };

/** 捂耳朵：两只手从画面两边合上来 */
export class Ears {
  readonly group = new THREE.Group();
  /** 0 放下，1 捂严 */
  level = 0;
  private hands = [-1, 1].map((s) => { const g = mitten(s); this.group.add(g); return { g, s }; });
  constructor() { this.group.visible = false; }
  update(dt: number, on: boolean, aspect: number, time: number) {
    this.level += ((on ? 1 : 0) - this.level) * (1 - Math.exp(-11 * dt));
    if (!on && this.level < 0.01) this.level = 0;
    this.group.visible = this.level > 0;
    const edge = Math.tan((62 * Math.PI) / 360) * aspect * 0.24, k = 1 - this.level;
    for (const { g, s } of this.hands) {
      g.position.set(s * (edge + 0.006 + k * 0.1), -0.035 - k * 0.26 + Math.sin(time * 9 + s) * 0.0012, -0.24);
      g.rotation.set(0.25, s * -1.05, s * 0.22);
    }
  }
}

/** 亲手点的烟花偶尔会出岔子；头三次不出，免得新手以为坏了 */
export class Luck {
  private n = 0;
  constructor(private roll: () => number = rand) {}
  next(rocket: boolean): 'dud' | 'wild' | undefined {
    if (++this.n <= 3) return;
    const r = this.roll();
    return r < 0.07 ? 'dud' : rocket && r < 0.3 ? 'wild' : undefined;
  }
}
