import * as THREE from 'three';

export const LIGHTS = 4;

/** 限制大面积闪光：任意 1 秒内最多 3 次，超出的只给微光 */
export class FlashLimiter {
  private times: number[] = [];
  allow(now: number): boolean {
    this.times = this.times.filter((t) => now - t < 1);
    if (this.times.length >= 3) return false;
    this.times.push(now);
    return true;
  }
}

/** 固定数量的点光源循环使用，数量不变就不会触发着色器重编译 */
export class LightPool {
  readonly group = new THREE.Group();
  readonly positions = Array.from({ length: LIGHTS }, () => new THREE.Vector3());
  readonly colors = Array.from({ length: LIGHTS }, () => new THREE.Vector3());
  reduceFlash = false;
  private limiter = new FlashLimiter();
  private slots = Array.from({ length: LIGHTS }, (_, i) => {
    const light = new THREE.PointLight(0xffffff, 0, 0, 1.7);
    if (i < 2) {
      // 场景基本静止，只在灯换位置时才重画阴影
      light.castShadow = true;
      light.shadow.mapSize.set(512, 512);
      light.shadow.camera.near = 0.12; light.shadow.camera.far = 60;
      light.shadow.bias = -0.004; light.shadow.normalBias = 0.05; light.shadow.radius = 3;
      light.shadow.autoUpdate = false; light.shadow.needsUpdate = true;
    }
    this.group.add(light);
    return { light, peak: 0, decay: 1, level: 0, drawn: new THREE.Vector3(1e9, 0, 0) };
  });

  /** 一次性闪光。big 表示会照亮整个画面，受频率限制 */
  flash(now: number, p: { x: number; y: number; z: number }, c: readonly [number, number, number], power: number, decay = 5, big = false, shadow = true) {
    if (big && !this.limiter.allow(now)) power *= 0.12;
    if (this.reduceFlash) power *= 0.35;
    let best = this.slots[0]!;
    const near = this.slots.find((s) => s.level > 0.01 && Math.hypot(s.light.position.x - p.x, s.light.position.y - Math.max(p.y, 0.25), s.light.position.z - p.z) < 0.7);
    if (near) best = near;
    // 快速移动的光不占用带阴影的灯，免得每帧重画阴影
    else for (const s of shadow ? this.slots : [best = this.slots[2]!, this.slots[3]!]) if (s.peak * s.level < best.peak * best.level) best = s;
    // 比现有光源更弱就不抢占，避免高频切换
    if (best.peak * best.level > power) return;
    const m = Math.max(c[0], c[1], c[2], 0.001);
    best.light.position.set(p.x, Math.max(p.y, 0.25), p.z);
    best.light.color.setRGB(c[0] / m, c[1] / m, c[2] / m);
    best.peak = power; best.level = 1; best.decay = decay;
  }

  /** 场景里的东西变了，下次重画阴影 */
  redraw() { for (const s of this.slots) s.drawn.set(1e9, 0, 0); }

  update(dt: number) {
    this.slots.forEach((s, i) => {
      s.level *= Math.exp(-s.decay * dt);
      const v = s.level < 0.004 ? 0 : s.peak * s.level;
      s.light.intensity = v;
      if (s.light.castShadow && v > 0 && s.drawn.distanceTo(s.light.position) > 0.3) {
        s.drawn.copy(s.light.position); s.light.shadow.needsUpdate = true;
      }
      this.positions[i]!.copy(s.light.position);
      this.colors[i]!.set(s.light.color.r, s.light.color.g, s.light.color.b).multiplyScalar(v);
    });
  }
}
