import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SILENT } from '../audio/AudioEngine';
import { isolated, onSphere, range } from '../core/random';
import type { Entry } from '../fireworks/catalog';
import { beeModel } from '../fireworks/critters';
import { snapperModel, sparklerModel } from '../fireworks/items';
import type { World } from '../fireworks/world';

/** 图标怎么拍、展台上怎么摆。角度单位弧度；look 是图标对准的高度（0 底 1 顶） */
interface Pose { yaw?: number; pitch?: number; roll?: number; zoom?: number; look?: number; tour?: boolean; float?: boolean;
  /** 展台上的俯视角、放大、对准高度 */
  tip?: number; near?: number; aim?: number }
const POSES: Record<string, Pose> = {
  sparkler: { roll: -0.6, zoom: 1.9, look: 0.8, float: true },
  snapper: { pitch: 0.5, yaw: 0.4, zoom: 1.45, near: 1.1 },
  rocket: { roll: -0.6, zoom: 2.9, look: 0.86, yaw: 0.35, float: true, near: 2, aim: 0.8 },
  fountain: { pitch: 0.28, zoom: 1.2 },
  crackers: { zoom: 3.9, look: 0.87, yaw: 0.25, tour: true, float: true },
  cake: { yaw: 0.6, pitch: 0.5, zoom: 1.32 },
  clouds: { yaw: 0.45, pitch: 0.4, zoom: 1.3 },
  football: { yaw: 0.3, pitch: 0.2, zoom: 1.6, look: 0.42 },
  bees: { yaw: 0.6, pitch: 0.8, zoom: 1.3, float: true, tip: 0.7, near: 1.2 },
  spinners: { yaw: 0.3, pitch: 0.75, zoom: 1.55, tip: 0.5, near: 1.05 },
  hen: { yaw: -0.25, pitch: 0.08, zoom: 1.2 },
  dog: { yaw: -0.25, pitch: 0.08, zoom: 1.2 },
};
const FOV = 26, ICON = 144;
/** 模型只是拿来看的，不会点火，给个不出声的空舞台就够了 */
const NOWHERE = { sound: SILENT } as unknown as World;

function build(e: Entry): THREE.Object3D {
  if (e.id === 'bees') return beeModel();
  if (e.id === 'sparkler') {
    const g = new THREE.Group(), pts: number[] = [], col: number[] = [];
    g.add(sparklerModel());
    // 火花：从芯子往外的细针，末端分叉
    for (let i = 0; i < 90; i++) {
      const d = new THREE.Vector3(...onSphere()), r = range(0.03, 0.085), end = d.clone().multiplyScalar(r);
      pts.push(d.x * 0.006, d.y * 0.006, d.z * 0.006, end.x, end.y, end.z); col.push(1, 0.92, 0.7, 1, 0.5, 0.12);
      if (i % 2) for (let k = 0; k < 3; k++) { const f = onSphere(); pts.push(end.x, end.y, end.z, end.x + f[0] * 0.014, end.y + f[1] * 0.014, end.z + f[2] * 0.014); col.push(1, 0.7, 0.3, 0.8, 0.25, 0.04); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false })),
      new THREE.Mesh(new THREE.SphereGeometry(0.0085, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff4d0, toneMapped: false })));
    return g;
  }
  if (e.id === 'snapper') {
    const g = new THREE.Group();
    for (const [x, z, ry, rz] of [[-0.022, 0, 0, 1.25], [0.024, 0.006, 2.6, 1.3], [0, -0.02, 1.2, 0.25], [0.004, 0.028, 4, 1.35]] as const) { const m = snapperModel(); m.rotation.set(0, ry, rz, 'YXZ'); m.position.set(x, 0.0155, z); g.add(m); }
    return g;
  }
  const g = e.create!(NOWHERE).group;
  if (e.id === 'rocket') g.children[0]!.removeFromParent(); // 不要雪堆
  g.getObjectByName('egg')?.scale.setScalar(0.05); // 先吹出一点，看得出是在下蛋
  return g;
}

interface Exhibit { pivot: THREE.Group; size: THREE.Vector3; r: number; pose: Pose }

/** 菜单用的小影棚：给每样烟花拍图标，悬停时在卡片里转着看 */
export class Showcase {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 50);
  private table = new THREE.Group();
  private key = new THREE.DirectionalLight(0xfff0dc, 2.6);
  private exhibits = new Map<string, Exhibit>();
  private current?: Exhibit;
  private raf = 0;
  private last = 0;
  private t = 0;
  private yaw = 0;
  private pitch = 0;
  private zoom = 1;
  private grab?: { x: number; y: number };
  private still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.shadowMap.enabled = true;
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    pm.dispose();
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024); this.key.shadow.radius = 5; this.key.shadow.normalBias = 0.02;
    const rim = new THREE.DirectionalLight(0xffa050, 1.6);
    rim.position.set(-3, 2, -4);
    // 转台：半径 1，按展品大小缩放
    const top = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.03, 0.07, 72).translate(0, -0.035, 0), new THREE.MeshStandardMaterial({ color: 0x5a1412, roughness: 0.55 }));
    const edge = new THREE.Mesh(new THREE.TorusGeometry(1.005, 0.014, 10, 96).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xd9a63a, roughness: 0.3, metalness: 0.9 }));
    top.receiveShadow = true;
    this.table.add(top, edge);
    this.scene.add(this.key, this.key.target, rim, this.table);

    canvas.addEventListener('pointerdown', (e) => { this.grab = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.grab) return;
      this.yaw += (e.clientX - this.grab.x) * 0.012;
      this.pitch = Math.max(-0.35, Math.min(1.35, this.pitch + (e.clientY - this.grab.y) * 0.008));
      this.grab = { x: e.clientX, y: e.clientY };
    });
    for (const n of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(n, () => { this.grab = undefined; });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = Math.max(0.7, Math.min(3.5, this.zoom * Math.exp(-e.deltaY * 0.0016))); }, { passive: false });
  }
  get grabbing() { return !!this.grab; }

  private exhibit(e: Entry): Exhibit {
    let x = this.exhibits.get(e.id);
    if (!x) {
      // 不占用游戏本身的随机数，固定种子下院子里的表现不变
      const model = isolated(77, () => build(e)), box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3());
      const pivot = new THREE.Group();
      model.position.sub(box.getCenter(new THREE.Vector3()));
      pivot.add(model); pivot.visible = false;
      this.scene.add(pivot);
      x = { pivot, size, r: size.length() / 2, pose: POSES[e.id] ?? {} };
      this.exhibits.set(e.id, x);
    }
    return x;
  }
  private shoot(x: Exhibit, w: number, h: number, dpr: number, dist: number, pitch: number, y: number) {
    for (const o of this.exhibits.values()) o.pivot.visible = o === x;
    const { camera, key, renderer } = this;
    camera.aspect = w / h;
    camera.near = dist * 0.02; camera.far = dist + x.r * 6;
    camera.position.set(0, y + Math.sin(pitch) * dist, Math.cos(pitch) * dist);
    camera.lookAt(0, y, 0);
    camera.updateProjectionMatrix();
    key.position.set(x.r * 2, x.r * 3.4, x.r * 2.6);
    Object.assign(key.shadow.camera, { left: -x.r * 1.6, right: x.r * 1.6, top: x.r * 1.6, bottom: -x.r * 1.6, near: 0.001, far: x.r * 9 });
    key.shadow.camera.updateProjectionMatrix();
    if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
    const s = renderer.getSize(new THREE.Vector2());
    if (s.x !== w || s.y !== h) renderer.setSize(w, h, false);
    renderer.render(this.scene, camera);
  }
  private fit(x: Exhibit) { return x.r / Math.sin((FOV * Math.PI) / 360); }

  /** 给菜单按钮拍一张图标 */
  icon(e: Entry, out: HTMLCanvasElement) {
    const x = this.exhibit(e), { yaw = 0, pitch = 0.15, roll = 0, zoom = 1, look = 0.5 } = x.pose;
    const table = this.table.visible, turn = x.pivot.rotation.clone();
    this.table.visible = false;
    x.pivot.rotation.set(0, yaw, roll, 'ZYX');
    // 倾斜后，对准的那一点要转回画面中央
    const off = new THREE.Vector3(0, (look - 0.5) * x.size.y, 0).applyEuler(x.pivot.rotation);
    x.pivot.position.set(-off.x, 0, 0);
    this.shoot(x, ICON, ICON, 1, this.fit(x) / zoom, pitch, off.y);
    x.pivot.position.set(0, 0, 0);
    out.width = out.height = ICON;
    out.getContext('2d')!.drawImage(this.canvas, 0, 0);
    this.table.visible = table; x.pivot.rotation.copy(turn); // 正在展示也不受影响，下一帧会重画
  }

  show(e: Entry) {
    const x = this.exhibit(e), p = x.pose;
    if (x === this.current) return;
    this.current = x;
    this.yaw = p.yaw ?? 0; this.pitch = p.tip ?? (p.float ? 0.12 : 0.3); this.zoom = 1; this.t = 0; this.grab = undefined;
    x.pivot.rotation.set(0, 0, 0);
    this.table.visible = !p.float;
    this.table.position.y = -x.size.y / 2;
    this.table.scale.setScalar(Math.max(Math.hypot(x.size.x, x.size.z) * 0.52, x.size.y * 0.24));
    this.last = performance.now();
    cancelAnimationFrame(this.raf);
    this.tick(this.last);
  }
  hide() { this.current = undefined; this.grab = undefined; cancelAnimationFrame(this.raf); }

  private tick = (now: number) => {
    const x = this.current;
    if (!x) return;
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(0.05, Math.max(0, now - this.last) / 1000);
    this.last = now;
    if (!this.grab && !this.still) { this.t += dt; this.yaw += dt * 0.6; }
    x.pivot.rotation.y = this.table.rotation.y = this.yaw;
    const { near = 1, aim, float } = x.pose;
    let dist = (this.fit(x) * 1.04) / near / this.zoom, y = aim !== undefined ? (aim - 0.5) * x.size.y : float ? 0 : -x.size.y * 0.04;
    // 鞭炮太长：镜头凑近了从头看到尾
    if (x.pose.tour) { dist *= 0.42; y = x.size.y * 0.29 * Math.cos(this.t * 0.45); }
    this.shoot(x, this.canvas.clientWidth || 280, this.canvas.clientHeight || 230, Math.min(devicePixelRatio, 2), dist, this.pitch, y);
  };
}
