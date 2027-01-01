import { describe, expect, it } from 'vitest';
import { GRAVITY, WIND, landingTime, positionAt } from '../src/sim/ballistics';
import { Rope } from '../src/sim/Rope';
import { seed } from '../src/core/random';
import { synth, type SoundName } from '../src/audio/synth';
import { SILENT } from '../src/audio/AudioEngine';
import { SparkSystem } from '../src/render/SparkSystem';
import { SmokeSystem } from '../src/render/SmokeSystem';
import { Debris } from '../src/render/Debris';
import { FlashLimiter, LightPool } from '../src/render/LightPool';
import { World } from '../src/fireworks/world';
import { CATALOG } from '../src/fireworks/catalog';
import { Windmill } from '../src/fireworks/barrages';
import { BURSTS, burst } from '../src/fireworks/bursts';
import * as THREE from 'three';

const world = () => { seed(7); const l = new LightPool(); return new World(new SparkSystem(), new SmokeSystem(l), new Debris(), l, SILENT); };

describe('弹道', () => {
  it('解析解与逐步积分一致', () => {
    for (const k of [0.05, 0.6, 2.5]) {
      const p = [0, 1, 0], v = [3, 12, -5], h = 1e-4;
      for (let t = 0; t < 1.5; t += h) {
        const a = [k * (WIND.x - v[0]!), GRAVITY - k * v[1]!, k * (WIND.z - v[2]!)];
        for (let i = 0; i < 3; i++) { v[i]! += a[i]! * h; p[i]! += v[i]! * h; }
      }
      const q = positionAt({ x: 0, y: 1, z: 0 }, 3, 12, -5, k, 1, 1.5);
      expect(q.x).toBeCloseTo(p[0]!, 1); expect(q.y).toBeCloseTo(p[1]!, 1); expect(q.z).toBeCloseTo(p[2]!, 1);
    }
  });
  it('落地时间正好在地面', () => {
    const t = landingTime(0.4, 7, 0.5, 1, 5);
    expect(t).toBeLessThan(5);
    expect(positionAt({ x: 0, y: 0.4, z: 0 }, 0, 7, 0, 0.5, 1, t).y).toBeCloseTo(0, 2);
  });
});

describe('烟花', () => {
  for (const e of CATALOG.filter((c) => c.create)) it(`${e.name} 能从点火走到燃尽`, () => {
    const w = world(), f = e.create!(w);
    f.group.position.set(0, e.mode === 'hang' ? 2.58 : 0, -3);
    expect(f.ignite()).toBe(true);
    expect(f.ignite()).toBe(false);
    for (let i = 0; i < 60 * 40 && f.state !== 'spent'; i++) { w.update(1 / 60); f.update(1 / 60); }
    expect(f.state).toBe('spent');
    expect(w.sparks.spawned).toBeGreaterThan(100);
  });
  it('两个一起放也不会把还亮着的火花挤掉', () => {
    for (const e of CATALOG.filter((c) => c.create)) {
      const w = world(), f = e.create!(w), log: number[] = [];
      f.group.position.set(0, e.mode === 'hang' ? 2.58 : 0, -3); f.ignite();
      for (let i = 0; i < 60 * 25; i++) { w.update(1 / 60); f.update(1 / 60); log.push(w.sparks.spawned); }
      const peak = Math.max(...log.map((v, i) => v - (log[i - 180] ?? 0))); // 任意 3 秒内生出来的
      expect(peak, e.name).toBeLessThan(w.sparks.capacity / 2);
    }
  });
  it('风车两个转盘转向相反', () => {
    const w = world(), f = new Windmill(w), turn = () => (f as unknown as { wheels: { a: number }[] }).wheels.map((o) => o.a), at = turn();
    f.ignite();
    for (let i = 0; i < 60 * 6; i++) { w.update(1 / 60); f.update(1 / 60); }
    const [a, b] = turn().map((v, i) => v - at[i]!) as [number, number];
    expect(Math.min(Math.abs(a), Math.abs(b))).toBeGreaterThan(6);
    expect(a * b).toBeLessThan(0);
  });
  it('单次绽放不会占满火花缓冲', () => {
    for (const k of BURSTS) {
      const w = world();
      burst(w, { x: 0, y: 30, z: -40 }, k);
      expect(w.sparks.spawned).toBeLessThan(w.sparks.capacity / 8);
    }
  });
});

describe('引线', () => {
  const tri = new THREE.Triangle(), hit = new THREE.Vector3();
  /** 点到其它部件表面的最近距离 */
  const gap = (root: THREE.Object3D, skip: THREE.Object3D[], p: THREE.Vector3) => {
    let best = 1;
    root.traverseVisible((o) => {
      if (!(o instanceof THREE.Mesh) || skip.includes(o)) return;
      const g = o.geometry, pos = g.attributes.position as THREE.BufferAttribute, n = g.index ? g.index.count : pos.count, m = new THREE.Matrix4();
      for (let k = 0; k < (o instanceof THREE.InstancedMesh ? o.count : 1); k++) {
        if (o instanceof THREE.InstancedMesh) { o.getMatrixAt(k, m); m.premultiply(o.matrixWorld); } else m.copy(o.matrixWorld);
        if (Math.abs(m.determinant()) < 1e-12) continue;
        for (let i = 0; i < n; i += 3) {
          for (const [j, v] of [tri.a, tri.b, tri.c].entries()) v.fromBufferAttribute(pos, g.index ? g.index.getX(i + j) : i + j).applyMatrix4(m);
          best = Math.min(best, tri.closestPointToPoint(p, hit).distanceTo(p));
        }
      }
    });
    return best;
  };
  for (const e of CATALOG.filter((c) => c.create)) it(`${e.name} 的引线连着本体，也不穿过别处`, () => {
    const g = e.create!(world()).group;
    g.updateMatrixWorld(true);
    const fuse = g.getObjectByName('fuse') as THREE.Mesh, wrap = fuse.parent!.children[fuse.parent!.children.indexOf(fuse) - 1]!;
    expect(gap(g, [fuse, wrap], fuse.localToWorld(new THREE.Vector3())), '根部离本体').toBeLessThan(0.0075);
    // 沿引线中心线往外走，离开根部后不应再碰到任何部件
    const path = (fuse.geometry as THREE.TubeGeometry).parameters.path;
    for (const t of [0.35, 0.5, 0.65, 0.8, 1]) expect(gap(g, [fuse, wrap], fuse.localToWorld(path.getPoint(t))), `引线 ${t} 处`).toBeGreaterThan(0.004);
  });
});

it('环形缓冲绕回时分两段上传', () => {
  const s = new SparkSystem(10), cam = new THREE.PerspectiveCamera();
  const st = { life: 1, drag: 1, size: 1, trail: 0, grav: 0, flicker: 0, from: [1, 1, 1], to: [1, 1, 1] } as const;
  const buf = (s.mesh.geometry.getAttribute('aPos') as THREE.InterleavedBufferAttribute).data;
  for (let i = 0; i < 8; i++) s.emit({ x: 0, y: 0, z: 0 }, 0, 0, 0, st);
  s.update(0, cam, 100);
  expect(buf.updateRanges).toEqual([{ start: 0, count: 160 }]);
  for (let i = 0; i < 5; i++) s.emit({ x: 0, y: 0, z: 0 }, 0, 0, 0, st);
  s.update(0, cam, 100);
  expect(buf.updateRanges).toEqual([{ start: 160, count: 40 }, { start: 0, count: 60 }]);
});

it('大面积闪光每秒不超过 3 次', () => {
  const f = new FlashLimiter(), ok: number[] = [];
  for (let t = 0; t < 5; t += 0.05) if (f.allow(t)) ok.push(t);
  for (const t of ok) expect(ok.filter((x) => x >= t && x < t + 0.999).length).toBeLessThanOrEqual(3);
});

it('合成音效有声、不削波、无 NaN', () => {
  for (const n of ['boom', 'crack', 'pop', 'thump', 'whistle', 'crackle', 'fizz', 'hiss', 'wind', 'light'] as SoundName[]) {
    const d = synth(n, 44100);
    let peak = 0;
    for (const v of d) { if (Number.isNaN(v)) throw new Error(n); peak = Math.max(peak, Math.abs(v)); }
    expect(peak, n).toBeGreaterThan(0.3);
    expect(peak, n).toBeLessThanOrEqual(1);
  }
});

it('鞭炮绳受力后长度基本不变，并能重新垂下', () => {
  const r = new Rope(17, 0.125), len = () => { let l = 0; for (let i = 1; i < 17; i++) l += Math.hypot(...[0, 1, 2].map((k) => r.p[i * 3 + k]! - r.p[i * 3 - 3 + k]!)); return l; };
  let swing = 0;
  for (let i = 0; i < 240; i++) { r.kick(1.5, Math.sin(i) * 3, 1, Math.cos(i) * 3); r.update(1 / 60); swing = Math.max(swing, Math.hypot(r.p[48]!, r.p[50]!)); expect(len()).toBeLessThan(2.2); }
  expect(swing).toBeGreaterThan(0.05);
  for (let i = 0; i < 60 * 20; i++) r.update(1 / 60);
  expect(r.p[49]!).toBeCloseTo(-2, 1);
});
