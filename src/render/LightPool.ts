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
  private slots = Array.from({ length: LIGHTS }, () => {
    const light = new THREE.PointLight(0xffffff, 0, 0, 1.7);
    this.group.add(light);
    return { light, peak: 0, decay: 1, level: 0 };
  });

  /** 一次性闪光。big 表示会照亮整个画面，受频率限制 */
  flash(now: number, p: { x: number; y: number; z: number }, c: readonly [number, number, number], power: number, decay = 5, big = false) {
    if (big && !this.limiter.allow(now)) power *= 0.12;
    if (this.reduceFlash) power *= 0.35;
    let best = this.slots[0]!;
    for (const s of this.slots) if (s.peak * s.level < best.peak * best.level) best = s;
    // 比现有光源更弱就不抢占，避免高频切换
    if (best.peak * best.level > power) return;
    const m = Math.max(c[0], c[1], c[2], 0.001);
    best.light.position.set(p.x, Math.max(p.y, 0.25), p.z);
    best.light.color.setRGB(c[0] / m, c[1] / m, c[2] / m);
    best.peak = power; best.level = 1; best.decay = decay;
  }

  update(dt: number) {
    this.slots.forEach((s, i) => {
      s.level *= Math.exp(-s.decay * dt);
      const v = s.level < 0.004 ? 0 : s.peak * s.level;
      s.light.intensity = v;
      this.positions[i]!.copy(s.light.position);
      this.colors[i]!.set(s.light.color.r, s.light.color.g, s.light.color.b).multiplyScalar(v);
    });
  }
}
