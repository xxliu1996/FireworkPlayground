import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const FONT = '"Kaiti SC","STKaiti","KaiTi",serif';
export const plain = (color: number, roughness = 0.8, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

/** 画布贴图材质；Node 测试环境没有画布，退回纯色 */
export function painted(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, o: THREE.MeshStandardMaterialParameters = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.6, ...o });
  if (typeof document === 'undefined') return m;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  m.map = t;
  // 夜里背光面也能看清印刷
  m.emissiveMap = t; m.emissive.setScalar(0.09);
  return m;
}
const fibers = (g: CanvasRenderingContext2D, w: number, h: number, n: number) => {
  for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${Math.random() < 0.6 ? '30,0,0' : '255,170,130'},${Math.random() * 0.13})`; g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 14, 1); }
};

/** 印刷包装纸：放射光芒、烫金边、大字、警示小字 */
export function label(text: string, bg: string, fg: string, w = 256, h = 256, repeat = 1) {
  return painted(w * repeat, h, (g) => {
    const W = w * repeat, chars = [...text], fs = Math.min(w * 0.55, (h * 0.62) / chars.length);
    g.fillStyle = bg; g.fillRect(0, 0, W, h);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let r = 0; r < repeat; r++) {
      const cx = w * (r + 0.5), cy = h * 0.47;
      g.save(); g.beginPath(); g.rect(w * r, 0, w, h); g.clip();
      for (let i = 0; i < 24; i += 2) {
        g.fillStyle = 'rgba(255,190,80,.2)'; g.beginPath(); g.moveTo(cx, cy);
        g.arc(cx, cy, w + h, (i / 24) * Math.PI * 2, ((i + 1) / 24) * Math.PI * 2); g.fill();
      }
      const gr = g.createRadialGradient(cx, cy, 0, cx, cy, w * 0.5);
      gr.addColorStop(0, 'rgba(255,220,120,.45)'); gr.addColorStop(1, 'rgba(255,160,40,0)');
      g.fillStyle = gr; g.fillRect(w * r, 0, w, h);
      // 印上去的小烟花
      for (let k = 0; k < 7; k++) {
        const x = w * (r + 0.12 + 0.76 * ((k * 0.37) % 1)), y = h * (0.15 + 0.7 * ((k * 0.61) % 1)), R = h * (0.05 + 0.04 * (k % 3));
        g.strokeStyle = ['rgba(255,214,90,.55)', 'rgba(255,255,255,.4)', 'rgba(120,220,255,.4)'][k % 3]!; g.lineWidth = Math.max(1, h * 0.005);
        for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; g.beginPath(); g.moveTo(x + Math.cos(a) * R * 0.3, y + Math.sin(a) * R * 0.3); g.lineTo(x + Math.cos(a) * R, y + Math.sin(a) * R); g.stroke(); }
      }
      g.restore();
      g.font = `bold ${fs}px ${FONT}`;
      g.lineWidth = fs * 0.09; g.strokeStyle = 'rgba(40,0,0,.75)'; g.fillStyle = fg; g.lineJoin = 'round';
      chars.forEach((ch, i) => { const y = cy + (i - (chars.length - 1) / 2) * fs * 1.04; g.strokeText(ch, cx, y); g.fillText(ch, cx, y); });
      g.font = `${h * 0.048}px sans-serif`; g.fillStyle = 'rgba(255,240,210,.85)';
      g.fillText('点燃后迅速离开', cx, h * 0.87);
    }
    g.fillStyle = fg;
    for (const y of [0.025, 0.95]) { g.fillRect(0, h * y, W, h * 0.025); for (let x = 0; x < W; x += h * 0.06) g.fillRect(x, h * (y < 0.5 ? 0.06 : 0.92), h * 0.03, h * 0.018); }
    fibers(g, W, h, 500);
  }, { roughness: 0.5 });
}

/** 单颗小炮：红纸筒、两头收口的泥封、一截药捻。原点在中心，药捻朝 +y */
export function crackerGeometry(r = 0.0125, len = 0.07) {
  const h = len / 2, pts = [[0, -h + 0.002], [r * 0.62, -h + 0.002], [r * 0.88, -h], [r, -h + 0.005], [r, h - 0.005], [r * 0.88, h], [r * 0.62, h - 0.002], [0, h - 0.002]] as const;
  const body = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 9);
  const fuse = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, h - 0.003, 0), new THREE.Vector3(0, h + 0.012, 0), new THREE.Vector3(-0.012, h + 0.02, 0)), 2, 0.0016, 3);
  const uv = fuse.attributes.uv!;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 0.02); // 药捻取贴图里的灰绿色条
  return mergeGeometries([body, fuse])!;
}
export const crackerMaterial = () => painted(128, 256, (g) => {
  // v 方向 0–1/7 与 6/7–1 是泥封，中间 3/7–4/7 是纸筒
  g.fillStyle = '#b8151a'; g.fillRect(0, 0, 128, 256);
  g.fillStyle = '#8f9a78'; g.fillRect(0, 246, 128, 10);
  const px = 256 / 7;
  for (const y of [0, 6]) { g.fillStyle = '#a58a62'; g.fillRect(0, y * px, 128, y ? px - 10 : px); g.fillStyle = '#6d5638'; for (let i = 0; i < 60; i++) g.fillRect(Math.random() * 128, y * px + Math.random() * 26, 2, 2); }
  g.fillStyle = '#7c0e12'; g.fillRect(0, px, 128, px * 0.9); g.fillRect(0, px * 5.1, 128, px * 0.9);
  fibers(g, 128, 256, 260);
  g.fillStyle = 'rgba(60,0,0,.55)'; g.fillRect(62, px * 2, 3, px * 3); // 纸缝
  g.fillStyle = '#e2ab42'; g.fillRect(0, px * 3.06, 128, 3); g.fillRect(0, px * 3.88, 128, 3);
}, { roughness: 0.72 });

/** 麻绳/药引的绞股纹 */
export const ropeMaterial = (a = '#9a8a62', b = '#5f5436') => {
  const m = painted(32, 32, (g) => {
    g.fillStyle = a; g.fillRect(0, 0, 32, 32); g.strokeStyle = b; g.lineWidth = 5;
    for (let i = -32; i < 64; i += 16) { g.beginPath(); g.moveTo(i, 32); g.lineTo(i + 32, 0); g.stroke(); }
  }, { roughness: 1 });
  m.map?.repeat.set(2, 4);
  return m;
};

/** 流苏 */
export function tassel(color = 0xd8a02c, len = 0.16) {
  const gs: THREE.BufferGeometry[] = [new THREE.SphereGeometry(0.014, 10, 8), new THREE.CylinderGeometry(0.011, 0.014, 0.022, 10).translate(0, -0.018, 0)];
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4, r = 0.013 * Math.sqrt(i / 26);
    gs.push(new THREE.CylinderGeometry(0.0012, 0.0012, len, 3).translate(0, -len / 2, 0).rotateX(Math.sin(a) * 0.1).rotateZ(-Math.cos(a) * 0.1).translate(Math.cos(a) * r, -0.026, Math.sin(a) * r));
  }
  return new THREE.Mesh(mergeGeometries(gs)!, plain(color, 0.55));
}
