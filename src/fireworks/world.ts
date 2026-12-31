import type { SparkSystem } from '../render/SparkSystem';
import type { SmokeSystem } from '../render/SmokeSystem';
import type { Debris } from '../render/Debris';
import type { LightPool } from '../render/LightPool';
import type { Sound } from '../audio/AudioEngine';

export type P3 = { x: number; y: number; z: number };

/** 所有烟花共享的舞台：火花、烟、纸屑、灯光、声音、定时与连锁点燃 */
export class World {
  time = 0;
  /** 天上还有东西时大于当前时间，镜头据此抬头 */
  skyUntil = 0;
  skyPitch = 0.4;
  onHeat: (p: P3, radius: number) => void = () => {};
  private queue: { at: number; fn: () => void }[] = [];

  constructor(
    readonly sparks: SparkSystem, readonly smoke: SmokeSystem,
    readonly debris: Debris, readonly lights: LightPool, public sound: Sound,
  ) {}

  after(sec: number, fn: () => void) { this.queue.push({ at: this.time + sec, fn }); }
  /** 点燃附近的引线 */
  heat(p: P3, radius: number) { this.onHeat(p, radius); }
  lookUp(sec: number, pitch = 0.42) { this.skyPitch = pitch; this.skyUntil = Math.max(this.skyUntil, this.time + sec); }

  update(dt: number) {
    this.time += dt;
    this.sparks.time = this.smoke.time = this.time;
    const due = this.queue.filter((q) => q.at <= this.time);
    if (due.length) {
      this.queue = this.queue.filter((q) => q.at > this.time);
      for (const q of due) q.fn();
    }
    this.debris.update(dt);
    this.lights.update(dt);
  }
}
