import * as THREE from 'three';
import type { Loop } from '../audio/AudioEngine';
import type { SparkStyle } from '../render/SparkSystem';
import { rand, range } from '../core/random';
import { plain, ropeMaterial } from './models';
import type { World } from './world';

export type State = 'idle' | 'fuse' | 'burning' | 'spent';

/** 待放 → 引线 → 燃放 → 残骸 */
export abstract class Firework {
  readonly group = new THREE.Group();
  state: State = 'idle';
  /** 占地半径，用于避免重叠 */
  radius = 0.3;
  protected fuseTime = 1.6;
  protected t = 0;
  protected loops: Loop[] = [];
  private fuseLoop?: Loop;
  private fuseMesh?: THREE.Mesh;
  private fuseLen = 0.16;
  /** 引线还剩多长；哑过火的只剩半截 */
  private fuseLeft = 1;
  /** dud 引线烧完没响，wild 窜天猴乱飞。只有亲手点的才会碰上 */
  mishap?: 'dud' | 'wild';

  constructor(protected w: World) {}

  /** 根部 (x,y,z) 要落在本体表面上；lean 是朝 +x 倒下的角度，0 朝上，π 朝下 */
  protected addFuse(x: number, y: number, z: number, len = 0.16, lean = 0.5) {
    this.fuseLen = len;
    this.fuseMesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0, 0], [0.12, 0.35, 0.05], [-0.06, 0.7, -0.04], [0, 1, 0]].map(([x, y, z]) => new THREE.Vector3(x! * len, y! * len, z! * len))), 16, 0.0034, 7),
      ropeMaterial('#7f9068', '#4d5a3c'));
    this.fuseMesh.position.set(x, y, z);
    this.fuseMesh.rotation.z = -lean;
    this.fuseMesh.name = 'fuse';
    // 根部裹一圈纸，把引线扎在本体上
    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0062, 0.016, 10), plain(0xcbb78a));
    wrap.position.copy(this.fuseMesh.position); wrap.rotation.z = -lean;
    this.group.add(wrap, this.fuseMesh);
    return [wrap, this.fuseMesh];
  }
  /** 引线当前燃点的世界坐标 */
  fuseTip(): THREE.Vector3 {
    this.group.updateWorldMatrix(true, true);
    if (!this.fuseMesh) return this.group.getWorldPosition(new THREE.Vector3());
    return this.fuseMesh.localToWorld(new THREE.Vector3(0, this.fuseLen, 0));
  }

  /** byHand 是拿香点的：引线烧得慢一点，留出跑开的工夫 */
  ignite(byHand = false): boolean {
    if (this.state !== 'idle') return false;
    if (byHand) this.fuseTime = Math.max(2.2, this.fuseTime * 1.3);
    this.state = 'fuse';
    this.t = 0;
    const p = this.fuseTip();
    this.w.sound.play('light', p, { gain: 0.7 });
    this.fuseLoop = this.w.sound.loop('hiss', p, 0.35);
    return true;
  }

  update(dt: number) {
    if (this.state === 'idle' || this.state === 'spent') return;
    this.t += dt;
    if (this.state === 'fuse') {
      if (this.fuseMesh) this.fuseMesh.scale.y = Math.max(0.02, this.fuseLeft * (1 - 0.98 * this.t / this.fuseTime));
      const p = this.fuseTip();
      for (let n = dt * 110 + rand(); n >= 1; n--) this.w.sparks.emit(p, range(-1, 1), range(0, 1.8), range(-1, 1), FUSE, 0, range(0.4, 1));
      if (rand() < dt * 8) this.w.smoke.puff(p, { size: 0.02, grow: 0.16, life: 1.4, alpha: 0.2, speed: 0.1 });
      if (this.t >= this.fuseTime) {
        this.fuseLoop?.stop();
        if (this.mishap === 'dud') { // 噗的一声没了动静，还能再点一次
          this.mishap = undefined; this.state = 'idle'; this.fuseLeft = 0.5;
          if (this.fuseMesh) this.fuseMesh.scale.y = this.fuseLeft;
          for (let i = 0; i < 5; i++) this.w.smoke.puff(p, { size: 0.03, grow: 0.35, life: 2.6, alpha: 0.3, speed: 0.25, up: 0.5 });
          this.w.sound.play('light', p, { gain: 0.5, rate: 0.6 });
          this.w.onDud(this);
          return;
        }
        if (this.fuseMesh) this.fuseMesh.visible = false;
        this.state = 'burning';
        this.t = 0;
        this.start();
      }
    } else this.burn(dt);
  }

  protected finish() { this.state = 'spent'; this.stopLoops(); }
  private stopLoops() { this.fuseLoop?.stop(); for (const l of this.loops) l.stop(); this.loops = []; }
  protected start() {}
  protected abstract burn(dt: number): void;

  dispose() {
    this.stopLoops();
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) { m.map?.dispose(); m.dispose(); }
        if (o instanceof THREE.InstancedMesh) o.dispose();
      }
    });
  }
}

const FUSE: SparkStyle = { life: 0.3, drag: 3, size: 0.007, trail: 0.03, grav: 0.6, flicker: 0.4, from: [6, 4, 1.6], to: [3, 0.7, 0.1], ground: true };
