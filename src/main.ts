import * as THREE from 'three';
import { N8AOPostPass } from 'n8ao';
import { BloomEffect, EffectComposer, EffectPass, RenderPass, ToneMappingEffect, ToneMappingMode, VignetteEffect } from 'postprocessing';
import { AudioEngine } from './audio/AudioEngine';
import { Music } from './audio/Music';
import { range, seed } from './core/random';
import { burst } from './fireworks/bursts';
import { CATALOG, type Entry } from './fireworks/catalog';
import type { Firework } from './fireworks/Firework';
import { Rocket, Snapper, Sparkler, YARD } from './fireworks/items';
import { Lighter, Luck } from './fireworks/Hands';
import { World } from './fireworks/world';
import { Yardlife } from './fireworks/Yardlife';
import { BLOCKED, HOOKS, buildCourtyard } from './render/courtyard';
import { loadAssets } from './render/assets';
import { groundHeight } from './render/terrain';
import { Debris } from './render/Debris';
import { LightPool } from './render/LightPool';
import { SmokeSystem } from './render/SmokeSystem';
import { SparkSystem } from './render/SparkSystem';
import { PHONE, $, Hud, loadSettings, type Settings } from './ui/hud';
import { showCredit, wireMusic, wireWish } from './ui/wishes';
import { Show } from './show/Show';
import { addressee, columns, decode, expired, HOURS, spring, type Wish } from './show/wish';

const params = new URLSearchParams(location.search);

const canvas = $<HTMLCanvasElement>('view');
let renderer: THREE.WebGLRenderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: false, stencil: false });
} catch (e) {
  $('start').textContent = '浏览器不支持 WebGL2，换新版 Chrome / Edge / Safari 试试';
  throw e;
}
renderer.shadowMap.enabled = true;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 900);
camera.position.set(0, 1.65, 6.2);
camera.rotation.order = 'YXZ';
scene.add(camera);

const assets = await loadAssets((f) => { $('start').textContent = `正在扫雪… ${Math.round(f * 100)}%`; })
  .catch((e) => { $('start').textContent = '素材没有加载成功，刷新页面再试一次'; throw e; });
performance.mark('assets');
seed(20261231); // 院子每次都长一个样
const yard = buildCourtyard(assets);
seed(params.has('seed') ? Number(params.get('seed')) : Date.now());
performance.mark('yard');
scene.fog = new THREE.FogExp2(0x0d1426, 0.0085);
{ // 用夜空本身做环境光，金属和冰才有东西可反射
  const env = new THREE.Scene(), sky = yard.sky.clone(), pm = new THREE.PMREMGenerator(renderer);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(400, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x1a2238 }));
  floor.position.y = -2; env.add(sky, floor);
  scene.environment = pm.fromScene(env, 0, 0.1, 1000).texture;
  scene.environmentIntensity = 1.6;
  pm.dispose();
}
const lights = new LightPool(), smoke = new SmokeSystem(lights), sparks = new SparkSystem(98304), debris = new Debris(), audio = new AudioEngine(), music = new Music(audio);
scene.add(yard.root, lights.group, smoke.mesh, sparks.mesh, debris.group);
// 院子里的活物也听得见每一声响
const world: World = new World(sparks, smoke, debris, lights, {
  play(n, p, o) { audio.play(n, p, o); life?.hear(n, p, o?.gain); },
  loop: (n, p, g) => audio.loop(n, p, g),
});
scene.add(world.plumes.mesh);
let life: Yardlife | undefined;
life = new Yardlife(world, yard.snowman, yard.snow, assets.life, new THREE.Vector3(-3.3, 2.35, -9.47),
  [[new THREE.Vector3(0, 3.0, -7.95), 2.1], [new THREE.Vector3(-6.4, 2.75, -2.6), 0.4], [new THREE.Vector3(7.4, 3.4, -6), 1.2]], (k) => yard.jolt(k));
scene.add(life.group);
world.onBang = (p, k) => life!.bang(p, k);
world.solid = (p) => life!.solid(p);
const lighter = new Lighter(world), luck = new Luck();
scene.add(lighter.group);

const bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.9, luminanceSmoothing: 0.25, intensity: 1.15, radius: 0.72 });
const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 2 });
composer.addPass(new RenderPass(scene, camera));
const ao = new N8AOPostPass(scene, camera, 1, 1);
Object.assign(ao.configuration, { aoRadius: 0.9, distanceFalloff: 1, intensity: 2.6, halfRes: true, gammaCorrection: false, transparencyAware: false });
composer.addPass(ao);
composer.addPass(new EffectPass(camera, bloom, new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }), new VignetteEffect({ offset: 0.25, darkness: 0.55 })));

// ───────── 画质
// 手机屏幕小、像素密，同样的倍率会糊，所以单独一套；同时少做一道环境阴影
const handheld = matchMedia('(hover: none) and (pointer: coarse)').matches;
const DPR = handheld ? { high: 2, mid: 1.8, low: 1.4 } : { high: 1.5, mid: 1.25, low: 0.8 };
let level: keyof typeof DPR = handheld ? 'mid' : 'high', slow = 0, avg = 1 / 60;
const WIDE = Math.tan(THREE.MathUtils.degToRad(25));
function resize() {
  const w = innerWidth, h = innerHeight;
  camera.aspect = w / h;
  // 竖屏时保证左右至少看得见 50 度，不然院子只剩一条缝
  camera.fov = Math.min(84, Math.max(62, THREE.MathUtils.radToDeg(2 * Math.atan(WIDE / camera.aspect))));
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio, DPR[level]));
  composer.setSize(w, h);
  ao.enabled = handheld ? level === 'high' : level !== 'low';
  composer.multisampling = level === 'high' ? 2 : 0;
}
function applySettings(s: Settings, muted = false) {
  audio.setVolume(muted ? 0 : s.volume);
  lights.reduceFlash = s.reduceFlash;
  music.volume(s.musicVolume);
  if (playing && !show) music.play(s.music);
  bloom.intensity = s.reduceFlash ? 0.6 : 1.15;
  const next = s.quality === 'auto' ? level : s.quality;
  if (next !== level) { level = next; resize(); }
}
/**
 * 自动模式只降不升，避免来回跳。降档后若帧率没有改善，说明是省电模式或
 * 显示器把刷新率限在了 30Hz，不是显卡吃力：恢复原画质并停止调整。
 */
let trial: { from: keyof typeof DPR; before: number; time: number } | undefined, capped = false;
function autoQuality(dt: number) {
  avg += (dt - avg) * 0.05;
  if (settings.quality !== 'auto' || capped) return;
  if (trial) {
    trial.time += dt;
    if (trial.time < 2) return;
    if (avg > trial.before * 0.85) { level = trial.from; capped = true; resize(); }
    trial = undefined; slow = 0;
    return;
  }
  slow = avg > 1 / 42 ? slow + dt : 0;
  if (slow > 2.5 && level !== 'low') {
    trial = { from: level, before: avg, time: 0 };
    level = level === 'high' ? 'mid' : 'low';
    resize();
  }
}

/** 正在放给人看的祝福烟花 */
let show: Show | undefined;

// ───────── 院子里的东西
const MAX_ITEMS = 24;
const items: Firework[] = [];
const snappers: Snapper[] = [];
const hooked = new Map<number, Firework>();
let sparkler: Sparkler | undefined;
let tilt = 0.14, charge = -1, playing = false;

const ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.75, depthWrite: false }));
ring.visible = false;
const aim = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.9, 5).translate(0, 0.45, 0), new THREE.MeshBasicMaterial({ color: 0xffce55, transparent: true, opacity: 0.6 }));
aim.visible = false;
const hookMarks = HOOKS.map((h) => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.014, 8, 24), new THREE.MeshBasicMaterial({ color: 0x5ff08a }));
  m.position.copy(h); m.visible = false; scene.add(m);
  return m;
});
scene.add(ring, aim);

const settings = loadSettings();
const hud = new Hud(settings, {
  select(e) {
    cancelLookUp(); dropSparkler(); charge = -1;
    $('tilt-box').hidden = e.mode !== 'insert'; setTilt(tilt); pullTilt(false);
    if (e.mode === 'hang') facePole(); else if (turned) { turned = false; if (!visiting) goalYaw = 0; }
  },
  sweep, igniteAll, closer: (away) => { if (away) stepBack(); else visit(); },
  photo() { wantPhoto = true; },
  change: applySettings,
});

world.onHeat = (p, r) => {
  for (const it of items) if (it.state === 'idle' && it.fuseTip().distanceTo(p as THREE.Vector3) < r + it.radius) it.ignite();
};

function redrawShadows() { yard.redrawShadows(); lights.redraw(); }
function remove(it: Firework) {
  it.dispose();
  items.splice(items.indexOf(it), 1);
  for (const [k, v] of hooked) if (v === it) hooked.delete(k);
  if (visiting === it) stepBack();
}
function sweep() {
  const n = items.filter((i) => i.state === 'spent').length + debris.count;
  for (const it of [...items]) if (it.state === 'spent') remove(it);
  debris.clear();
  life!.snowman.mend();
  redrawShadows();
  hud.hint(n ? '院子扫干净了' : '院子本来就很干净');
}
function igniteAll() {
  const idle = items.filter((i) => i.state === 'idle');
  idle.forEach((it, i) => world.after(i * 0.12, () => it.ignite()));
  if (idle.length) hud.learned();
  hud.hint(idle.length ? `点燃了 ${idle.length} 个，往后站站` : '还没有待点的烟花，先摆几个', 5);
}
function add(e: Entry, x: number, y: number, z: number) {
  if (items.length >= MAX_ITEMS) {
    const old = items.find((i) => i.state === 'spent');
    if (!old) { hud.hint('院子摆满了，先放掉一些'); return; }
    remove(old);
  }
  const it = e.create!(world);
  if (it instanceof Rocket) it.tilt = tilt;
  it.group.position.set(x, y, z);
  if (e.mode === 'place') it.group.rotation.y = range(-0.3, 0.3);
  scene.add(it.group);
  items.push(it); entries.set(it, e);
  redrawShadows();
  if (settings.quickFire) it.ignite();
  else if (hud.coaching) hud.hint('');
  else hud.hint('按住它，走过去拿香点着；或点“全部点燃”', 7);
  return it;
}

// ───────── 走动：goal 是要走到的位置，镜头平滑跟过去
const HOME = new THREE.Vector3(0, 1.65, 6.2), goal = HOME.clone(), entries = new WeakMap<Firework, Entry>();
let goalYaw: number | undefined, visiting: Firework | undefined;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
/** 不穿墙，不踩着烟花 */
function keepInside(p: THREE.Vector3) {
  p.x = Math.max(YARD.left + 0.6, Math.min(YARD.right - 0.6, p.x));
  p.z = Math.max(YARD.back + 0.8, Math.min(6.8, p.z));
  p.y = Math.max(0.35, Math.min(HOME.y, p.y));
  const out = (x: number, z: number, r: number) => {
    const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz);
    if (d < r) { p.x = x + (d > 1e-3 ? dx / d : 0) * r; p.z = z + (d > 1e-3 ? dz / d : 1) * r; }
  };
  for (const [x, z, b] of BLOCKED) out(x, z, b + 0.3);
  for (const i of items) if (i.group.position.y < 1) out(i.group.position.x, i.group.position.z, i.radius + 0.3);
}
/** 凑到一样烟花跟前蹲下看；不指定就看最近放的那个 */
function visit(it = [...items].reverse().find((i) => i.state !== 'spent') ?? items.at(-1)) {
  if (!it) { hud.hint('先放一个烟花，再凑近看'); return; }
  const [far, eye, aim] = entries.get(it)?.near ?? [2.5, 1.45, 0.4], c = it.group.position, a = it.group.rotation.y;
  goal.set(c.x + Math.sin(a) * far, (c.y > 1 ? 0 : c.y) + eye, c.z + Math.cos(a) * far);
  keepInside(goal);
  const dx = goal.x - c.x, dz = goal.z - c.z;
  goalYaw = look.yaw + Math.atan2(Math.sin(Math.atan2(dx, dz) - look.yaw), Math.cos(Math.atan2(dx, dz) - look.yaw)); // 走近路转过去
  look.home = Math.atan2(c.y + aim - goal.y, Math.hypot(dx, dz)); look.auto = true;
  visiting = it;
}
function stepBack() {
  visiting = undefined;
  goal.copy(HOME); goalYaw = Math.round(look.yaw / (Math.PI * 2)) * Math.PI * 2;
  look.home = 0.02; look.auto = true;
}
/** 画面窄的时候竹竿在视野外，选了鞭炮就转过去 */
let turned = false;
function facePole() {
  const p = HOOKS.reduce((a, h) => a.add(h), new THREE.Vector3()).divideScalar(HOOKS.length), v = p.clone().setY(1.6).project(camera);
  if (v.z < 1 && Math.abs(v.x) < 0.75) return;
  const a = Math.atan2(goal.x - p.x, goal.z - p.z) - look.yaw;
  goalYaw = look.yaw + Math.atan2(Math.sin(a), Math.cos(a)); turned = true;
}
/** 滚轮：朝鼠标指的地方走近，或者往原位退 */
function dolly(delta: number) {
  const k = 1 - Math.exp(-Math.min(300, Math.abs(delta)) * 0.0016);
  visiting = undefined; goalYaw = undefined;
  if (delta > 0) { goal.lerp(HOME, k); look.home += (0.02 - look.home) * k; keepInside(goal); return; }
  const p = groundPoint();
  if (p && p.z > YARD.back && p.distanceTo(camera.position) < 25) { if (p.distanceTo(goal) > 0.85) goal.lerp(p, k); }
  else goal.add(new THREE.Vector3(-Math.sin(look.yaw), 0, -Math.cos(look.yaw)).multiplyScalar(k * 4));
  keepInside(goal);
}

// ───────── 点火：按住烟花 → 走到跟前 → 香头贴上引线 → 着了松手就跑
let lightFrom: { p: THREE.Vector3; home: number; yaw: number } | undefined, running = 0, stride = 0;
function goLight(it: Firework) {
  cancelLookUp(); visiting = undefined;
  lightFrom = { p: goal.clone(), home: look.home, yaw: look.yaw };
  const f = it.fuseTip(), dx = camera.position.x - f.x, dz = camera.position.z - f.z, d = Math.hypot(dx, dz) || 1, far = it.group.position.y > 1 ? 0.9 : Math.max(0.78, it.radius + 0.5);
  goal.set(f.x + (dx / d) * far, Math.min(1.5, f.y + 0.5), f.z + (dz / d) * far);
  keepInside(goal);
  face(f, goal);
  lighter.begin(it);
  hud.hint(hud.coaching ? '' : '按住别松手…', 6);
}
/** 从 from 看向 p */
function face(p: THREE.Vector3, from: THREE.Vector3) {
  const a = Math.atan2(from.x - p.x, from.z - p.z) - look.yaw;
  goalYaw = look.yaw + Math.atan2(Math.sin(a), Math.cos(a));
  look.home = Math.max(-0.9, Math.min(0.5, Math.atan2(p.y - from.y, Math.hypot(p.x - from.x, p.z - from.z)))); look.auto = true;
}
function updateLight(dt: number) {
  const it = lighter.target;
  if (!it) return;
  if (!lighter.lit && it.state !== 'idle') { leaveFuse(); return; } // 被旁边的引燃了
  if (lighter.update(dt, camera, camera.position.distanceTo(goal) < 0.16)) {
    it.mishap = luck.next(it instanceof Rocket);
    it.ignite(true);
    life!.dog.watch(it.fuseTip());
    if (!hud.coaching) hud.hint('着了！松手快跑', 4);
  }
  if (lighter.lit && it.state === 'burning') { lighter.end(); lightFrom = undefined; hud.learned(); hud.hint('胆子真大，站这么近！', 3); }
}
/** 松开鼠标：着了就往回跑，没着就退回原处 */
function leaveFuse() {
  const it = lighter.target, lit = lighter.lit;
  lighter.end();
  if (!it) return;
  if (lit || it.state !== 'idle') {
    goal.copy(HOME); face(it.group.position.clone().setY(1.3), goal); look.home = 0.02;
    running = calm.matches ? 0 : 1.5;
    hud.hint(''); hud.learned();
  } else {
    if (lightFrom) { goal.copy(lightFrom.p); look.home = lightFrom.home; goalYaw = lightFrom.yaw; } // 视角也转回去，烟花还在鼠标底下
    hud.hint('还没点着呢，按住久一点');
  }
  lightFrom = undefined;
}
world.onDud = (it) => {
  hud.hint('哑火了！再按住它点一次。现实里哑炮千万别凑近', 7);
  if (lighter.target === it) { lighter.end(); lightFrom = undefined; }
  life!.kid.say('咦？怎么不响？', 1);
};

// ───────── 视角
const look = { yaw: 0, pitch: 0.02, home: 0.02, auto: true };
/** 看祝福时的镜头：先看地上，慢慢抬起来，然后就不动了。不听各个烟花的，不然仰角来回变 */
const SHOW_PITCH = 0.47, rise = { k: 0, from: 0 };
function cancelLookUp() { world.skyUntil = 0; look.auto = true; }
function turn(dx: number, dy: number) {
  look.yaw += dx;
  look.pitch = Math.max(-1.1, Math.min(1.4, look.pitch + dy));
  look.home = Math.min(look.pitch, 0.12);
  look.auto = false;
  goalYaw = undefined;
}
const held = new Set<string>();
function updateLook(dt: number) {
  const s = 1.5 * dt;
  if (held.has('ArrowLeft')) turn(s, 0);
  if (held.has('ArrowRight')) turn(-s, 0);
  if (held.has('ArrowUp')) turn(0, s);
  if (held.has('ArrowDown')) turn(0, -s);
  const fwd = Number(held.has('KeyW')) - Number(held.has('KeyS')), right = Number(held.has('KeyD')) - Number(held.has('KeyA'));
  if (fwd || right) {
    const v = (2.4 * dt) / Math.hypot(fwd, right), sin = Math.sin(look.yaw), cos = Math.cos(look.yaw);
    goal.x += (-sin * fwd + cos * right) * v; goal.z += (-cos * fwd - sin * right) * v;
    visiting = undefined; goalYaw = undefined;
    keepInside(goal);
  }
  const follow = calm.matches ? 1 : 1 - Math.exp(-(lighter.target ? 5 : running > 0 ? 3 : visiting || goalYaw !== undefined ? 3.2 : 9) * dt), was = camera.position.clone();
  camera.position.lerp(goal, follow);
  if (goalYaw !== undefined) look.yaw += (goalYaw - look.yaw) * follow;
  // 踩雪的脚步声；跑的时候画面跟着颠
  running = Math.max(0, running - dt);
  const walked = Math.hypot(camera.position.x - was.x, camera.position.z - was.z);
  stride += walked;
  if (stride > (running ? 0.85 : 0.68)) { stride = 0; audio.play('step', { x: camera.position.x, y: 0.1, z: camera.position.z }, { gain: running ? 0.55 : 0.3 }); }
  const jog = running > 0 ? Math.min(1, walked / dt / 2.5) * Math.min(1, running * 3) : 0;
  Object.assign(world.eye, { x: camera.position.x, y: camera.position.y, z: camera.position.z });
  const sky = world.skyUntil > world.time;
  if (show) {
    if (look.auto && show.t < show.tilt) { look.pitch += (0.02 - look.pitch) * (1 - Math.exp(-1.6 * dt)); rise.k = 0; rise.from = look.pitch; }
    else if (look.auto) { rise.k = Math.min(1, rise.k + dt / 5); look.pitch = rise.from + (SHOW_PITCH - rise.from) * rise.k ** 3 * (rise.k * (rise.k * 6 - 15) + 10); }
  } else if (look.auto) look.pitch += ((sky ? world.skyPitch : look.home) - look.pitch) * (1 - Math.exp(-(lighter.target ? 6 : sky ? 2 : 1.6) * dt));
  else if (!sky) { look.auto = true; look.home = look.pitch; }
  const q = settings.reduceFlash || show ? 0 : world.tremor * 0.011, a = world.time * 71;
  camera.rotation.set(look.pitch + Math.sin(a) * q + Math.abs(Math.sin(world.time * 11)) * 0.022 * jog, look.yaw + Math.sin(a * 1.31 + 2) * q, Math.sin(a * 0.83 + 4) * q * 0.6 + Math.sin(world.time * 11) * 0.016 * jog);
  camera.updateMatrixWorld();
  Object.assign(audio.listener, camera.position, { rightX: Math.cos(look.yaw), rightZ: -Math.sin(look.yaw) });
}

// ───────── 鼠标和手指
const mouse = new THREE.Vector2(0, -0.3), caster = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
let down: { x: number; y: number; lx: number; ly: number; moved: boolean; button: number } | undefined;
let over = false, touching = handheld;
const fingers = new Map<number, { x: number; y: number }>();
document.body.classList.toggle('touch', handheld);
addEventListener('pointerdown', (e) => { touching = e.pointerType === 'touch'; document.body.classList.toggle('touch', touching); wake(); }, true);
addEventListener('pointerup', () => wake(), true); // iPhone 只认手指抬起，来电话之后靠它恢复声音
/** 第二根手指按下来：放掉手上正做的事，改成走动和转头 */
function letGo() {
  down = undefined; charge = -1; dropSparkler();
  if (lighter.target) leaveFuse();
}
function twoFingers(id: number, x: number, y: number) {
  const [a, b] = [...fingers.values()] as [{ x: number; y: number }, { x: number; y: number }], me = fingers.get(id)!;
  const gap = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  me.x = x; me.y = y;
  const nx = (a.x + b.x) / 2, ny = (a.y + b.y) / 2, k = follow();
  turn((nx - mx) * k, (ny - my) * k);
  mouse.set((nx / innerWidth) * 2 - 1, 1 - (ny / innerHeight) * 2);
  const d = Math.hypot(a.x - b.x, a.y - b.y) - gap;
  if (d) dolly(-d * 5);
}
/** 手指划过一个像素，画面正好跟着走一个像素 */
const follow = () => THREE.MathUtils.degToRad(camera.fov) / innerHeight;
const ray = () => { caster.setFromCamera(mouse, camera); return caster.ray; };
const groundPoint = () => ray().intersectPlane(plane, new THREE.Vector3());

function canPlace(p: THREE.Vector3, r: number) {
  if (p.x < YARD.left + 0.3 || p.x > YARD.right - 0.3 || p.z < YARD.back + 0.5 || p.z > 5.6 || Math.hypot(p.x - camera.position.x, p.z - camera.position.z) < r + 0.45) return false;
  if (BLOCKED.some(([x, z, b]) => Math.hypot(p.x - x, p.z - z) < b + r)) return false;
  return items.every((i) => i.group.position.y > 1 || Math.hypot(p.x - i.group.position.x, p.z - i.group.position.z) > i.radius + r);
}
function nearestHook(): number {
  let best = -1, dist = 0.32;
  const v = new THREE.Vector3();
  HOOKS.forEach((h, i) => {
    if (hooked.get(i) && hooked.get(i)!.state !== 'spent') return;
    // 点竹竿下方也算，按屏幕横向距离挑最近的
    v.copy(h).setY(1.6).project(camera);
    if (v.z > 1) return;
    const d = Math.abs(v.x - mouse.x) * camera.aspect * 0.8 + Math.max(0, Math.abs(v.y - mouse.y) - 0.45) * 0.6;
    if (d < dist) { dist = d; best = i; }
  });
  return best;
}
/** 指着的是哪一个；手指比鼠标粗，放宽一些，挑最近的 */
function pickItem(idle: boolean): Firework | undefined {
  const r = ray(), c = new THREE.Vector3(), fat = touching ? 1.5 : 1;
  let best: Firework | undefined, near = 1;
  for (const i of items) {
    if ((i.state === 'idle') !== idle) continue;
    const high = i.group.position.y > 1, d = r.distanceToPoint(i.group.getWorldPosition(c).add(new THREE.Vector3(0, high ? -1.1 : 0.25, 0))) / ((high ? 0.6 : 0.32) * fat);
    if (d < near) { near = d; best = i; }
  }
  return best;
}
function pickDog() { const d = life!.dog; return ray().distanceToPoint(d.position.clone().setY(d.position.y + 0.4)) < 0.42; }
function click() {
  const seen = pickItem(false);
  if (pickDog()) { life!.dog.call(); return; }
  if (seen && seen !== visiting && entries.get(seen)?.mode !== 'hang') { visit(seen); return; }
  const e = hud.current;
  if (e.mode === 'hang') {
    const h = nearestHook();
    if (h < 0) { hud.hint('鞭炮要挂在右边的竹竿上，点绿色圆环'); return; }
    const old = hooked.get(h);
    if (old) remove(old);
    const made = add(e, HOOKS[h]!.x, HOOKS[h]!.y, HOOKS[h]!.z);
    if (made) hooked.set(h, made);
    return;
  }
  const p = groundPoint();
  if (!p || p.distanceTo(camera.position) > 40) { hud.hint('点院子里的地面。按住拖动可以转视角'); return; }
  if (!canPlace(p, e.r ?? 0.24)) { hud.hint('这里放不下，换个空一点的地方'); return; }
  add(e, p.x, groundHeight(p.x, p.z) - 0.005, p.z);
}
function toss(power: number) {
  const r = ray(), from = camera.position.clone().add(new THREE.Vector3(0.22, -0.28, -0.35).applyQuaternion(camera.quaternion));
  let v: THREE.Vector3;
  const p = groundPoint();
  if (power < 0.25 && p && p.z > YARD.back) {
    // 轻点：正好落在点到的地方
    const d = p.clone().sub(from), t = 0.35 + Math.hypot(d.x, d.z) * 0.055;
    v = new THREE.Vector3(d.x / t, d.y / t + 4.905 * t, d.z / t);
  } else v = r.direction.clone().multiplyScalar(7 + 13 * power).add(new THREE.Vector3(0, 1.8, 0));
  const s = new Snapper(world, from, v); hud.mark('snapper');
  scene.add(s.mesh);
  snappers.push(s);
}
function moveSparkler() {
  if (!sparkler) return;
  const r = ray(), tip = r.origin.clone().addScaledVector(r.direction, 1.15);
  const hand = new THREE.Vector3(0.22, -0.62, -0.62).applyQuaternion(camera.quaternion).add(camera.position);
  sparkler.group.position.copy(tip);
  sparkler.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tip.clone().sub(hand).normalize());
}
function dropSparkler() { sparkler?.dispose(); sparkler = undefined; }

const setMouse = (e: PointerEvent) => mouse.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  if (!playing) return;
  if (touching && hud.bare) { hud.toggleBare(false); return; }
  if (e.pointerType === 'touch') {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) { canvas.setPointerCapture(e.pointerId); letGo(); return; }
    if (fingers.size > 2) return;
  }
  if (down) return;
  canvas.setPointerCapture(e.pointerId);
  hud.toggleLibrary(false); pullTilt(false);
  setMouse(e);
  down = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: false, button: e.button };
  if (e.button !== 0 || show) return; // 看祝福时只能转头
  if (hud.current.mode === 'hold') {
    dropSparkler();
    sparkler = new Sparkler(world); hud.mark('sparkler');
    scene.add(sparkler.group);
    moveSparkler();
  } else if (hud.current.mode === 'throw') { if (pickDog()) life!.dog.call(); else charge = 0; } // 不朝狗扔炮
  else { const it = pickItem(true); if (it) goLight(it); }
});
canvas.addEventListener('pointermove', (e) => {
  if (!playing) return;
  if (fingers.size > 1) { if (fingers.size === 2 && fingers.has(e.pointerId)) twoFingers(e.pointerId, e.clientX, e.clientY); return; }
  const f = fingers.get(e.pointerId);
  if (f) { f.x = e.clientX; f.y = e.clientY; }
  over = true;
  setMouse(e);
  if (!down) return;
  const dx = e.clientX - down.lx, dy = e.clientY - down.ly; // Safari 的触摸事件没有 movementX
  down.lx = e.clientX; down.ly = e.clientY;
  if (lighter.target) { lighter.nudge(dx, dy, camera); return; }
  const looking = !!show || down.button !== 0 || !['hold', 'throw'].includes(hud.current.mode);
  if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > (touching ? 10 : 5)) down.moved = true;
  if (looking && down.moved) { const k = touching ? follow() : 0.0026; turn(dx * k, dy * k); }
});
function release(e: PointerEvent) {
  fingers.delete(e.pointerId);
  if (e.pointerType === 'touch') over = false; // 手指抬起来就没有“指着哪”了
  if (!down || e.button !== down.button && e.type === 'pointerup') return;
  const d = down;
  down = undefined;
  if (d.button !== 0) return;
  if (show) return;
  dropSparkler();
  if (lighter.target) { leaveFuse(); return; }
  if (charge >= 0) { if (e.type === 'pointerup') toss(Math.min(1, charge)); charge = -1; }
  else if (!d.moved && e.type === 'pointerup' && hud.current.mode !== 'hold') click();
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointerleave', () => { over = false; });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (hud.current.mode !== 'insert') dolly(e.deltaY);
  else setTilt(tilt + Math.sign(e.deltaY) * -0.04);
}, { passive: false });
/** 窜天猴朝哪边斜；最近插好还没点的那支跟着转，看得见调成了什么样 */
function setTilt(a: number) {
  const changed = a !== tilt;
  tilt = Math.max(-0.5, Math.min(0.9, a));
  $<HTMLInputElement>('tilt').value = String(tilt);
  const deg = Math.round(THREE.MathUtils.radToDeg(tilt));
  $('tilt-now').textContent = Math.abs(deg) < 2 ? '笔直' : `${deg > 0 ? '往外' : '往回'} ${Math.abs(deg)}°`;
  const last = [...items].reverse().find((i) => i instanceof Rocket && i.state === 'idle');
  if (changed && last instanceof Rocket) last.tilt = tilt;
}
function pullTilt(open = !$('tilt-box').classList.contains('open')) { $('tilt-box').classList.toggle('open', open); $('tilt-open').setAttribute('aria-expanded', String(open)); }
$('tilt').oninput = () => setTilt(+$<HTMLInputElement>('tilt').value);
$('tilt-open').onclick = () => pullTilt();
addEventListener('keydown', (e) => {
  if (!playing || show || !$('ending').hidden || hud.sheetOpen || e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return;
  held.add(e.code);
  if (e.repeat) return;
  if (/^Digit[1-8]$/.test(e.code)) hud.slot(Number(e.code.slice(5)) - 1);
  if (e.code === 'KeyB') hud.toggleLibrary();
  if (e.code === 'KeyH') hud.openSheet('fire');
  if (e.code === 'KeyG') hud.openSheet('wish');
  if (e.code === 'KeyP') wantPhoto = true;
  if (e.code === 'KeyM') hud.toggleMute();
  if (e.code === 'KeyU') hud.toggleBare();
  if (e.code === 'KeyF') igniteAll();
  if (e.code === 'KeyC') sweep();
  if (e.code === 'KeyV') { if (visiting) stepBack(); else visit(pickItem(false) ?? pickItem(true)); }
  if (e.code === 'Escape') { hud.toggleLibrary(false); hud.closeCard(0); hud.toggleBare(false); }
});
addEventListener('keyup', (e) => held.delete(e.code));
addEventListener('blur', () => held.clear());
addEventListener('resize', resize);
addEventListener('orientationchange', () => setTimeout(resize, 350)); // iPhone 转屏后要过一会儿尺寸才对
// 手机切走太久或内存不够，显卡画面会被收走：降一档重新进来，再不行就说清楚
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  if (sessionStorage.getItem('lost')) { $('intro').hidden = false; $('intro').classList.remove('gone'); start.textContent = '画面断了，点这里重来'; start.onclick = () => location.reload(); return; }
  sessionStorage.setItem('lost', '1');
  settings.quality = 'low'; hud.save(); location.reload();
});
/** 手机横过来就暂停，屏幕上请玩家竖过来 */
const sideways = () => PHONE && innerWidth > innerHeight;
function wake() { const rest = document.hidden || sideways(); audio.suspend(rest); music.hold(rest); }
document.addEventListener('visibilitychange', wake);
addEventListener('resize', wake);

function updateGuides() {
  const e = hud.current, busy = !playing || !over || !!down?.moved || !!visiting || !!lighter.target || !!show;
  const p = busy || !['place', 'insert', 'throw'].includes(e.mode) ? null : groundPoint();
  ring.visible = !!p && p.z > YARD.back && p.distanceTo(camera.position) < 30;
  if (p && ring.visible) {
    const r = e.r ?? (e.mode === 'throw' ? 0.12 : 0.24);
    const ok = e.mode === 'throw' || canPlace(p, r) || !!pickItem(true);
    ring.position.set(p.x, groundHeight(p.x, p.z) + 0.05, p.z);
    ring.scale.setScalar(r * (charge > 0 ? 1 + Math.min(1, charge) * 2 : 1));
    ring.material.color.set(e.mode === 'throw' ? 0xffce55 : ok ? 0x5ff08a : 0xff4b3a);
  }
  aim.visible = ring.visible && e.mode === 'insert';
  if (aim.visible) { aim.position.copy(ring.position); aim.rotation.x = -tilt; }
  const h = playing && e.mode === 'hang' ? nearestHook() : -2;
  hookMarks.forEach((m, i) => {
    m.visible = h !== -2 && (!hooked.get(i) || hooked.get(i)!.state === 'spent');
    m.scale.setScalar(i === h ? 1.5 : 1);
  });
}

// ───────── 拍照
let wantPhoto = false;
function takePhoto() {
  wantPhoto = false;
  canvas.toBlob((b) => {
    if (!b) { hud.hint('照片没有保存成功，再试一次'); return; }
    hud.showShot(b);
  }, 'image/png');
}

// ───────── 院子里的动静
const finished = new WeakSet<Firework>(), at = new THREE.Vector3();
/** 放完的空壳留几秒，再沉进雪里；挂着的往上收 */
const LINGER = 5, SINK = 1.4, leaving = new Map<Firework, { t: number; y: number; depth: number }>();
let fired = 0;
function tidyUp(dt: number) {
  for (const [it, l] of leaving) {
    if (!items.includes(it)) { leaving.delete(it); continue; }
    l.t += dt;
    const k = Math.min(1, l.t / SINK) ** 2;
    if (l.y > 1) it.group.scale.setScalar(Math.max(0.001, 1 - k)); else it.group.position.y = l.y - l.depth * k;
    if (k === 1) { leaving.delete(it); remove(it); redrawShadows(); }
  }
}
function leave(it: Firework) {
  if (items.includes(it)) leaving.set(it, { t: 0, y: it.group.position.y, depth: Math.max(0.2, new THREE.Box3().setFromObject(it.group).max.y - it.group.position.y) + 0.1 });
}
let bubbleAt: THREE.Vector3 | undefined, bubbleLeft = 0;
life.kid.onSay = (text, p) => { if (!playing) return; $('bubble').hidden = true; $('bubble').textContent = text; bubbleAt = p; bubbleLeft = 2.8; };
life.snowman.onMoved = life.dog.onMoved = () => redrawShadows();
function updateLife(dt: number) {
  hud.setIdle(items.filter((i) => i.state === 'idle').length);
  hud.coach(lighter.target ? (lighter.lit ? 2 : 1) : items.some((i) => i.state === 'idle') ? 1 : 0);
  life!.update(dt);
  for (const it of items) if (it.state === 'spent' && !finished.has(it)) { // 放完了，墙头叫好
    finished.add(it); fired++;
    world.after(LINGER, () => leave(it));
    const e = entries.get(it);
    if (e && !show) hud.mark(e.id);
    world.after(e?.kind === '升空' ? 2.6 : 0.8, () => life!.kid.applaud(e?.kind === '响炮'));
  }
  tidyUp(dt);
  bubbleLeft -= dt;
  const b = $('bubble');
  if (!bubbleAt || bubbleLeft <= 0) { b.hidden = true; return; }
  at.copy(bubbleAt).project(camera);
  b.hidden = at.z > 1 || Math.abs(at.x) > 0.95 || Math.abs(at.y) > 0.95;
  const half = b.offsetWidth / 2 + 8;
  b.style.translate = `calc(${Math.max(half, Math.min(innerWidth - half, ((at.x + 1) / 2) * innerWidth))}px - 50%) calc(${((1 - at.y) / 2) * innerHeight}px - 100% - 8px)`;
}

// ───────── 主循环
let ambient = 0.6;
function step(dt: number) {
  world.update(dt);
  for (const it of items) it.update(dt);
  for (let i = snappers.length - 1; i >= 0; i--) { snappers[i]!.update(dt); if (snappers[i]!.done) snappers.splice(i, 1); }
  if (charge >= 0) charge += dt * 0.9;
  updateLook(dt);
  updateLight(dt);
  updateLife(dt);
  show?.update(dt, probe.hold ? undefined : music.time);
  if (sparkler) {
    moveSparkler();
    sparkler.update(dt);
    world.heat(sparkler.group.position, 0.05); // 仙女棒也能点引线
    if (sparkler.done) { dropSparkler(); hud.hint('这根烧完了，再按住点一根'); }
  }
  // 村里别人家也在放
  ambient -= dt;
  if (ambient <= 0 && !params.has('calm')) {
    ambient = playing ? range(9, 18) : range(1.8, 3);
    if (playing) burst(world, { x: range(-80, 80), y: range(26, 40), z: range(-150, -110) }, undefined, 1.1, 0.5);
    else burst(world, { x: range(-24, 24), y: range(17, 30), z: range(-58, -44) }, undefined, 0.95, 0);
  }
  yard.update(world.time, renderer.getPixelRatio());
  updateGuides();
}
function frame(dt: number) {
  sparks.update(world.time, camera, renderer.domElement.height);
  smoke.update(world.time);
  world.plumes.update(world.time, camera, renderer.domElement.height);
  composer.render(dt);
  if (wantPhoto) takePhoto();
}

/** 自动化测试可以停住实时推进，只用 advance 走时间 */
const probe = { hold: false };
let last = performance.now();
function loop(now: number) {
  requestAnimationFrame(loop);
  const real = (now - last) / 1000;
  last = now;
  if (document.hidden || sideways()) return;
  if (real < 0.25) autoQuality(real);
  if (!probe.hold) step(Math.min(real, 0.05));
  frame(real);
  hud.setCloser(items.length > 0, !!visiting || goal.distanceTo(HOME) > 1.5);
  $('hud').classList.toggle('quiet', world.skyUntil > world.time || !!sparkler);
  $('hud').classList.toggle('lighting', !!lighter.target);
}

applySettings(settings);
if (settings.quality !== 'auto') level = settings.quality;
resize();
redrawShadows();
requestAnimationFrame((t) => { last = t; loop(t); });

const start = $<HTMLButtonElement>('start');
start.disabled = false;
/** 点开祝福链接进来的 */
const opened = decode(location.hash), late = !!opened && expired(location.hash), received = late ? undefined : opened;
start.textContent = received ? '点开看烟花' : '进院子';
if (received) music.preload(received.music);
start.onclick = () => {
  if (playing) return;
  audio.start();
  audio.setVolume(settings.volume);
  playing = true;
  ambient = 10;
  $('intro').classList.add('gone');
  setTimeout(() => { $('intro').hidden = true; }, 700);
  hud.pick(hud.current.id);
  if (received) { startShow(received, false); return; }
  $('hud').hidden = false;
  music.play(settings.music);
};

// ───────── 祝福：自动放一场，放完亮出贺卡
let cast: Firework[] = [], showing: { wish: Wish; preview: boolean } | undefined;
function clearCast() { for (const it of cast) if (items.includes(it)) remove(it); cast = []; }
function startShow(wish: Wish, preview: boolean) {
  clearCast(); stepBack(); cancelLookUp(); hud.toggleBare(false);
  if (lighter.target) { lighter.end(); lightFrom = undefined; }
  showing = { wish, preview };
  $('hud').hidden = true; $('ending').hidden = true; $('show').hidden = false;
  $('show-to').textContent = addressee(wish) ? `${addressee(wish)}，新年好` : '新年好'; $('show-from').textContent = `${wish.from} 恭贺新春`.trim();
  const act = (it: Firework, e: Entry) => { scene.add(it.group); items.push(it); entries.set(it, e); cast.push(it); redrawShadows(); it.ignite(); };
  const find = (id: string) => CATALOG.find((e) => e.id === id)!;
  show = new Show(wish.music, wish.sky, {
    world, tall: innerHeight > innerWidth,
    put(id, x, z) { const e = find(id), it = e.create!(world); it.group.position.set(x, groundHeight(x, z) - 0.005, z); act(it, e); },
    crackers() {
      HOOKS.forEach((h, i) => { if (hooked.get(i)) return; const e = find('crackers'), it = e.create!(world); it.group.position.copy(h); hooked.set(i, it); act(it, e); });
    },
    song(id) { music.stop(0.3); music.play(id, false); },
  }, endShow);
  music.stop(0); music.play(wish.music, false);
}
function endShow() {
  if (!showing) return;
  const { wish, preview } = showing;
  show = undefined; cancelLookUp(); music.stop(3);
  $('show').hidden = true; $('ending').hidden = false;
  const body = wish.text || wish.sky;
  $('ending-to').textContent = addressee(wish) ? `${addressee(wish)}：` : ''; $('ending-from').textContent = wish.from; $('ending-year').textContent = spring(new Date());
  $('ending-text').replaceChildren(...columns(body).map((t) => { const c = document.createElement('span'); c.textContent = t; return c; }));
  // 外文竖着不好认，改成横写；字多就写小一点，还放不下就再小，直到都在框里
  const letter = $('letter'); letter.style.fontSize = '';
  letter.className = `letter${(body.match(/[a-z]/gi)?.length ?? 0) > body.length / 2 ? ' flat' : ''}${body.length > 34 ? ' small' : ''}`;
  const spills = () => {
    const r = letter.getBoundingClientRect();
    return [...letter.querySelectorAll('b, span, i, small')].some((e) => { const q = e.getBoundingClientRect(); return q.width > 0 && (q.left < r.left + 8 || q.right > r.right - 8 || q.top < r.top + 8 || q.bottom > r.bottom - 8); });
  };
  for (let px = parseFloat(getComputedStyle(letter).fontSize); px > 12 && spills(); ) letter.style.fontSize = `${--px}px`;
  $('ending-play').textContent = preview ? '回院子' : '我也来放烟花';
  $('ending-write').textContent = preview ? '回去改改、发出去' : '我也写一份祝福';
  $('ending-play').focus({ preventScroll: true });
}
function leaveShow() {
  showing = undefined;
  clearCast(); $('ending').hidden = true; $('hud').hidden = false;
  if (received) history.replaceState(null, '', location.pathname + location.search); // 刷新就是普通的院子了
  music.play(settings.music);
}
$('show-skip').onclick = () => endShow();
$('ending-again').onclick = () => { if (showing) startShow(showing.wish, showing.preview); };
$('ending-play').onclick = leaveShow;
$('ending-write').onclick = () => { leaveShow(); hud.openSheet('wish'); };
wireWish(hud, (w) => startShow(w, true));
wireMusic(hud, (f) => music.own(f));
// 已经开着游戏时又点了一条祝福链接
addEventListener('hashchange', () => { if (decode(location.hash)) location.reload(); });
if (received) {
  document.body.classList.add('received');
  $('intro-title').textContent = addressee(received) ? `${addressee(received)} 亲启` : '新春贺帖';
  $('intro-sub').textContent = received.from ? `${received.from} 恭贺新春，备了一场烟花` : '恭贺新春，备了一场烟花';
  $('intro-credit').replaceChildren(...showCredit(received.music));
} else if (late) {
  document.body.classList.add('received');
  $('intro-title').textContent = '祝福已过期';
  $('intro-sub').textContent = `${opened.from ? `${opened.from} 的` : '这份'}祝福只能看 ${HOURS} 小时。请对方再发一条，或者自己进院子放几个`;
  history.replaceState(null, '', location.pathname + location.search);
}

// 仅供自动化测试读取状态
if (params.has('debug')) Object.assign(window, { __fp: { music, get show() { return show; }, startShow, probe, burst, hud, visit, stepBack, pick: (id: string) => hud.pick(id), frame, items, world, life, lighter, luck, sparks, camera, look, renderer, advance(sec: number) { for (let t = 0; t < sec; t += 1 / 60) step(1 / 60); }, info: () => ({ fired, paper: debris.count, level, avg, items: items.map((i) => i.state) }) } });
