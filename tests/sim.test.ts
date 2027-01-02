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
import { addressee, columns, decode, encode, expired, spring, tidy } from '../src/show/wish';
import { Windmill } from '../src/fireworks/barrages';
import { Lighter, Luck } from '../src/fireworks/Hands';
import { Fountain, Rocket } from '../src/fireworks/items';
import { Dog, Snowman } from '../src/fireworks/Yardlife';
import { ball, blend, sculpt } from '../src/render/sculpt';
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

describe('点火', () => {
  const run = (w: World, sec: number, f: (dt: number) => void) => { for (let i = 0; i < sec * 60; i++) { w.update(1 / 60); f(1 / 60); } };
  it('香头贴上去烤一会儿引线才着，没走到跟前不会着', () => {
    const w = world(), f = new Fountain(w), l = new Lighter(w), cam = new THREE.PerspectiveCamera();
    f.group.position.set(0, 0, -3); cam.position.set(0, 0.9, -2.1);
    l.begin(f); let lit = 0;
    run(w, 3, (dt) => { if (l.update(dt, cam, false)) lit++; }); expect(lit).toBe(0);
    run(w, 0.3, (dt) => { if (l.update(dt, cam, true)) lit++; }); expect(lit).toBe(0);
    run(w, 2.5, (dt) => { if (l.update(dt, cam, true)) lit++; }); expect(lit).toBe(1);
  });
  it('哑火之后还能再点，第二次会响', () => {
    const w = world(), f = new Fountain(w); let duds = 0; w.onDud = () => { duds++; };
    f.mishap = 'dud'; f.ignite(true);
    run(w, 4, (dt) => f.update(dt)); expect([f.state, duds]).toEqual(['idle', 1]);
    expect(f.ignite(true)).toBe(true); run(w, 4, (dt) => f.update(dt)); expect(f.state).toBe('burning');
  });
  it('乱飞的窜天猴也会炸完，不钻地', () => {
    for (let k = 0; k < 20; k++) {
      const w = world(), f = new Rocket(w); seed(k); f.mishap = 'wild'; f.ignite(true);
      let low = 9; run(w, 6, (dt) => { f.update(dt); if (f.state === 'burning') low = Math.min(low, (f as unknown as { pos: THREE.Vector3 }).pos.y); });
      expect(f.state).toBe('spent'); expect(low).toBeGreaterThan(-0.05);
    }
  });
  it('头三次亲手点不出岔子', () => {
    const l = new Luck(() => 0); expect([1, 2, 3, 4].map(() => l.next(false))).toEqual([undefined, undefined, undefined, 'dud']);
    expect(new Luck(() => 0.2).next(true)).toBeUndefined();
  });
});

describe('院子', () => {
  const parts = () => { const g = () => new THREE.Group(), p = { root: g(), body: g(), head: g(), hat: g(), nose: g(), scarf: g(), arms: g() }; p.root.add(p.body, p.head, p.hat, p.nose, p.scarf, p.arms); return p; };
  it('雪人挨几下才散，过一会儿自己堆回来', () => {
    const w = world(), p = parts(), s = new Snowman(w, p, new THREE.MeshBasicMaterial()), hit = { x: 0.45, y: 0.4, z: 0 };
    expect(s.touches(hit)).toBe(true);
    s.bang({ x: 9, y: 0, z: 0 }, 5); expect(s.hurt).toBe(0); // 远处再响也没事
    let n = 0; while (s.stage < 3 && n < 20) { s.bang(hit, 0.25); n++; }
    expect(n).toBeGreaterThan(2); expect(n).toBeLessThan(7); expect(p.body.visible).toBe(false); expect(s.touches(hit)).toBe(false);
    for (let i = 0; i < 60 * 27; i++) { w.update(1 / 60); s.update(1 / 60); }
    expect(s.stage).toBe(0); expect(p.body.visible).toBe(true); expect(p.root.scale.x).toBeCloseTo(1, 2);
  });
  it('狗点引线时站起来，大响就趴下，安静了坐回去；叫它会表演', () => {
    const clips = ['sitting', 'standing', 'shake', 'rollover', 'play_dead'].map((n) => new THREE.AnimationClip(`0|${n}_0`, 8, [new THREE.NumberKeyframeTrack('.userData[v]', [0, 8], [0, 1])]));
    const w = world(), d = new Dog(w, { scene: new THREE.Group(), animations: clips }), go = (s: number) => { for (let i = 0; i < s * 60; i++) { w.update(1 / 60); d.update(1 / 60); } }, o = { x: 0, y: 0, z: 0 }, from = { ...d.position };
    d.hear(0.02, o); go(1); expect(d.state).toBe('sit');
    d.watch(o); go(1); expect(d.state).toBe('stand'); go(6); expect(d.state).toBe('sit');
    let barks = 0; w.sound.play = (n) => { if (n === 'bark') barks++; };
    d.call(); d.call(); go(1); expect([d.state, barks]).toEqual(['trick', 1]); d.hear(0.5, o); go(1); expect(d.state).toBe('down');
    d.call(); go(4); expect(d.state).toBe('down'); d.hear(0.5, o); go(5); expect(d.state).toBe('down');
    go(3); expect(d.state).toBe('sit'); expect(d.position).toMatchObject({ x: from.x, z: from.z });
  });
  it('雕出来的曲面是封闭的，法线朝外', () => {
    const g = sculpt(blend(0.1, ball([0, 0, 0], [0.3, 0.3, 0.3]), ball([0.3, 0, 0], [0.2, 0.2, 0.2])), [-0.4, -0.4, -0.4], [0.6, 0.4, 0.4], 0.05, () => 0xffffff), ix = g.index!, p = g.attributes.position!, n = g.attributes.normal!;
    const edge = new Map<string, number>(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m = new THREE.Vector3(); let out = 0;
    for (let i = 0; i < ix.count; i += 3) {
      const t = [ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)] as const;
      for (let k = 0; k < 3; k++) { const e = [t[k]!, t[(k + 1) % 3]!]; edge.set(e.join(), (edge.get(e.join()) ?? 0) + 1); }
      a.fromBufferAttribute(p, t[0]); b.fromBufferAttribute(p, t[1]).sub(a); c.fromBufferAttribute(p, t[2]).sub(a); m.fromBufferAttribute(n, t[0]);
      if (b.cross(c).dot(m) > 0) out++;
    }
    expect([...edge.keys()].every((e) => edge.has(e.split(',').reverse().join()))).toBe(true);
    expect(out / (ix.count / 3)).toBeGreaterThan(0.97);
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
  for (const n of ['boom', 'crack', 'pop', 'thump', 'whistle', 'crackle', 'fizz', 'hiss', 'wind', 'light', 'step', 'flop'] as Exclude<SoundName, 'bark'>[]) {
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

describe('祝福链接', () => {
  const w = { to: '妈妈', from: '小明🎆', text: '新的一年，平平安安。“好”<b>&', sky: '平安喜乐', music: 'shenyang' };
  it('写进去什么，读出来就是什么', () => { expect(decode(encode(w))).toEqual(w); expect(encode(w)).toMatch(/^#w=[\w-]+$/); });
  it('乱改的链接不会出错，超长、控制字符、不认识的曲子都会被清理', () => {
    for (const h of ['', '#w=', '#w=!!!!', '#w=AAAAAAAA', '#w=eyJhIjoxfQ', '#x=1']) expect(decode(h)).toBeUndefined();
    const t = tidy({ to: 'x'.repeat(99), from: 3, text: 'a\u202eb\nc', sky: ' 一 二三四五六', music: '../evil' });
    expect(t).toEqual({ to: 'x'.repeat(12), from: '', text: 'a b c', sky: '一二三四', music: 'zarathustra' });
  });
  it('抬头、分列、干支年', () => {
    expect(addressee({ ...w, to: '妈妈：' })).toBe('妈妈');
    expect(columns('新的一年，平平安安，顺顺利利。')).toEqual(['新的一年', '平平安安', '顺顺利利']);
    expect(columns('没有标点的一段话')).toEqual(['没有标点的一段话']);
    expect(spring(new Date(2027, 0, 2))).toBe('丁未新春'); expect(spring(new Date(2026, 11, 31))).toBe('丁未新春');
  });
  it('链接 24 小时后过期；没写时间的老链接也会过期', () => {
    const t = Date.UTC(2027, 1, 6), h = encode(w, t), hour = 3600e3;
    expect(expired(h, t)).toBe(false); expect(expired(h, t + 23.9 * hour)).toBe(false); expect(expired(h, t + 24 * hour)).toBe(true);
    const old = '#w=' + btoa(JSON.stringify(['a', 'b', 'c', 'd', 'none']));
    expect(decode(old)?.to).toBe('a'); expect(expired(old, Date.UTC(2027, 0, 1, 12))).toBe(false); expect(expired(old, t)).toBe(true);
  });
  it('纸屑和焦痕落地几秒后自己没了', () => {
    const d = new Debris(); d.burst({ x: 0, y: 0.5, z: 0 }, 300); d.mark(0, 0, 1);
    for (let i = 0; i < 60 * 4; i++) d.update(1 / 60);
    expect(d.count).toBe(300);
    for (let i = 0; i < 60 * 8; i++) d.update(1 / 60);
    expect(d.count).toBe(0); d.burst({ x: 0, y: 0.5, z: 0 }, 5); expect(d.count).toBe(5);
  });
});
