import { PlumeSystem } from '../render/PlumeSystem';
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
  /** 镜头震动强度，由主循环读取并衰减 */
  tremor = 0;
  readonly plumes: PlumeSystem;
  readonly eye = { x: 0, y: 1.65, z: 6.2 };
  onHeat: (p: P3, radius: number) => void = () => {};
  /** 近处炸了一下；power 大约 0.1 是小炮，1 是大响 */
  onBang: (p: P3, power: number) => void = () => {};
  onDud: (it: object) => void = () => {};
  /** 扔出去的东西有没有砸中院子里的摆设 */
  solid: (p: P3) => boolean = () => false;
  private queue: { at: number; fn: () => void }[] = [];

  constructor(
    readonly sparks: SparkSystem, readonly smoke: SmokeSystem,
    readonly debris: Debris, readonly lights: LightPool, public sound: Sound,
  ) {
    this.plumes = new PlumeSystem(lights);
  }

  after(sec: number, fn: () => void) { this.queue.push({ at: this.time + sec, fn }); }
  /** 点燃附近的引线 */
  heat(p: P3, radius: number) { this.onHeat(p, radius); }
  shake(p: P3, power: number) { this.onBang(p, power); this.tremor = Math.min(1, this.tremor + power / (1 + (Math.hypot(p.x - this.eye.x, p.y - this.eye.y, p.z - this.eye.z) / 6) ** 2)); }
  lookUp(sec: number, pitch = 0.42) { this.skyPitch = pitch; this.skyUntil = Math.max(this.skyUntil, this.time + sec); }

  update(dt: number) {
    this.time += dt;
    this.tremor *= Math.exp(-9 * dt);
    this.sparks.time = this.smoke.time = this.plumes.time = this.time;
    const due = this.queue.filter((q) => q.at <= this.time);
    if (due.length) {
      this.queue = this.queue.filter((q) => q.at > this.time);
      for (const q of due) q.fn();
    }
    this.debris.update(dt);
    this.lights.update(dt);
  }
}
