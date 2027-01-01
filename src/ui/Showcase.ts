import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SILENT } from '../audio/AudioEngine';
import { isolated, onSphere, range } from '../core/random';
import type { Entry } from '../fireworks/catalog';
import { beeModel } from '../fireworks/critters';
import { Firecrackers, snapperModel, sparklerModel } from '../fireworks/items';
import type { World } from '../fireworks/world';

/** 图标怎么拍、展台上怎么摆，角度单位弧度 */
interface Pose { yaw?: number; pitch?: number; roll?: number; tour?: boolean; float?: boolean;
  /** 展台上的俯视角、放大、对准高度 */
  tip?: number; near?: number; aim?: number }
const POSES: Record<string, Pose> = {
  sparkler: { roll: -0.7, float: true },
  snapper: { pitch: 0.5, yaw: 0.4, near: 1.1 },
  rocket: { roll: -0.72, yaw: 0.35, float: true, near: 1.04 },
  fountain: { pitch: 0.28 },
  crackers: { roll: -0.5, yaw: 0.25, tour: true, float: true },
  cake: { yaw: 0.6, pitch: 0.5 },
  clouds: { yaw: 0.45, pitch: 0.4 },
  football: { yaw: 0.3, pitch: 0.2 },
  meteor: { yaw: 0.35, pitch: 0.3 },
  windmill: { yaw: 0.35, pitch: 0.1 },
  jellyfish: { yaw: 0.45, pitch: 0.6, tip: 0.55 },
  zfan: { yaw: 0.4, pitch: 0.42 },
  ballet: { yaw: 0.4, pitch: 0.42 },
  goldentree: { yaw: 0.3, pitch: 0.3 },
  loulan: { yaw: 0.35, pitch: 0.42 },
  bees: { yaw: 0.6, pitch: 0.8, float: true, tip: 0.7, near: 1.2 },
  spinners: { yaw: 0.3, pitch: 0.75, tip: 0.5, near: 1.05 },
  hen: { yaw: -0.25, pitch: 0.08 },
  dog: { yaw: -0.25, pitch: 0.08 },
};
const FOV = 26, ICON = 144;
/** 模型只是拿来看的，不会点火，给个不出声的空舞台就够了 */
const NOWHERE = { sound: SILENT } as unknown as World;

/** mini：细长的东西做短一截再拍图标，免得缩成一根线，也不用裁掉两头 */
function build(e: Entry, mini: boolean): THREE.Object3D {
  if (mini && e.id === 'crackers') return new Firecrackers(NOWHERE, 8).group;
  if (e.id === 'bees') return beeModel();
  if (e.id === 'sparkler') {
    const g = new THREE.Group(), pts: number[] = [], col: number[] = [];
    const rod = sparklerModel();
    if (mini) rod.scale.set(1.5, 0.62, 1.5);
    g.add(rod);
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
    for (const [x, z, ry, rz] of [[-0.022, 0, 0, 1.25], [0.024, 0.006, 2.6, 1.3], [0, -0.02, 1.2, 0.25], [0.004, 0.028, 4, 1.35]] as const) { const m = snapperModel(); m.rotation.set(0, ry, rz, 'YXZ'); m.position.set(x, 0, z); m.position.y = -new THREE.Box3().setFromObject(m, true).min.y; g.add(m); }
    return g;
  }
  const g = e.create!(NOWHERE).group;
  if (e.id === 'rocket') g.children[0]!.removeFromParent(); // 不要雪堆
  if (mini && e.id === 'rocket') { const s = g.getObjectByName('stick')!; s.scale.y = 0.5; s.position.y = 0.37; }
  else if (e.id === 'rocket') { const s = g.getObjectByName('stick')!; s.scale.y = 0.66; s.position.y = 0.74 * 0.34; }
  if (e.id === 'windmill') { // 杆子太长，整体缩短，才看得清轮子
    const cut = mini ? 0.78 : 0.5, pole = g.getObjectByName('pole')!; pole.scale.y = 1 - cut / 1.15; pole.position.y = 0.05 * (1 - pole.scale.y);
    for (const o of g.children) if (o !== pole && new THREE.Box3().setFromObject(o).min.y > 0.5) o.position.y -= cut;
  }
  g.getObjectByName('egg')?.scale.setScalar(0.034); // 先吹出一点，看得出是在下蛋
  return g;
}

/** 所有可见顶点投到画面上的范围（-1 到 1） */
function outline(root: THREE.Object3D, camera: THREE.Camera) {
  const b = new THREE.Box2(), v = new THREE.Vector3(), m = new THREE.Matrix4(), q = new THREE.Vector2();
  root.traverseVisible((o) => {
    if (!(o instanceof THREE.Mesh || o instanceof THREE.LineSegments)) return;
    const p = o.geometry.attributes.position as THREE.BufferAttribute, many = o instanceof THREE.InstancedMesh ? o.count : 0;
    for (let k = 0; k < Math.max(1, many); k++) {
      if (many) { (o as THREE.InstancedMesh).getMatrixAt(k, m); if (!m.determinant()) continue; m.premultiply(o.matrixWorld); } else m.copy(o.matrixWorld);
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m).project(camera); b.expandByPoint(q.set(v.x, v.y)); }
    }
  });
  return b;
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
    this.key.shadow.mapSize.set(1024, 1024); this.key.shadow.radius = 5;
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

  private exhibit(e: Entry, mini = false): Exhibit {
    const id = mini && ['sparkler', 'rocket', 'crackers', 'windmill'].includes(e.id) ? `${e.id}:mini` : e.id;
    let x = this.exhibits.get(id);
    if (!x) {
      // 不占用游戏本身的随机数，固定种子下院子里的表现不变
      const model = isolated(77, () => build(e, id !== e.id)), box = new THREE.Box3().setFromObject(model, true), size = box.getSize(new THREE.Vector3());
      const pivot = new THREE.Group();
      model.position.sub(box.getCenter(new THREE.Vector3()));
      pivot.add(model); pivot.visible = false;
      this.scene.add(pivot);
      x = { pivot, size, r: size.length() / 2, pose: POSES[e.id] ?? {} };
      this.exhibits.set(id, x);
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
    key.shadow.normalBias = x.r * 0.03; // 按大小来，写死的话小东西的影子会和本体脱开
    key.shadow.camera.updateProjectionMatrix();
    if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
    const s = renderer.getSize(new THREE.Vector2());
    if (s.x !== w || s.y !== h) renderer.setSize(w, h, false);
    renderer.render(this.scene, camera);
  }
  private fit(x: Exhibit) { return x.r / Math.sin((FOV * Math.PI) / 360); }

  /** 给菜单按钮拍一张图标：量出模型在画面里的实际轮廓，刚好装满又不切边 */
  icon(e: Entry, out: HTMLCanvasElement) {
    const x = this.exhibit(e, true), { yaw = 0, pitch = 0.15, roll = 0 } = x.pose, { camera } = this;
    const table = this.table.visible, turn = x.pivot.rotation.clone();
    this.table.visible = false;
    x.pivot.rotation.set(0, yaw, roll, 'ZYX');
    const dist = this.fit(x) * 1.1;
    this.shoot(x, ICON, ICON, 1, dist, pitch, 0);
    const b = outline(x.pivot, camera), side = Math.max(b.max.x - b.min.x, b.max.y - b.min.y) * 1.1, F = 1000;
    camera.setViewOffset(F, F, ((b.min.x + b.max.x - side) / 2 + 1) * F / 2, (1 - (b.min.y + b.max.y + side) / 2) * F / 2, side * F / 2, side * F / 2);
    this.shoot(x, ICON, ICON, 1, dist, pitch, 0);
    camera.clearViewOffset();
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
