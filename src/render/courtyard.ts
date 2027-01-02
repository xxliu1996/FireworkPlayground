import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rand, range } from '../core/random';
import type { Assets, SetName } from './assets';
import { Builder } from './builder';
import { fbm, groundHeight, noise, pathMask, pathX } from './terrain';

const FONT = '"Kaiti SC","STKaiti","KaiTi",serif';
export const HOOKS = [new THREE.Vector3(4.1, 2.58, -3.4), new THREE.Vector3(5.2, 2.58, -3.4), new THREE.Vector3(6.3, 2.58, -3.4)];
/** 不能摆放烟花的区域：x, z, 半径 */
export const BLOCKED: [number, number, number][] = [[-4.9, -6.2, 0.7], [7.6, -6.2, 0.8], [3.5, -3.4, 0.25], [6.9, -3.4, 0.25], [8.7, -2.6, 0.6], [3.05, -7.1, 0.75]];

const mat4 = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(s, s, s));

/** 雪面的晶粒闪光，和朝上的面积雪 */
function patch(m: THREE.MeshStandardMaterial, o: { glint?: boolean; cap?: number; gray?: number; dust?: boolean }) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vWn;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWp = (modelMatrix * vec4(position, 1.0)).xyz; vWn = normalize(mat3(modelMatrix) * normal);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vWp; varying vec3 vWn;
        float gh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        ${o.gray ? `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.33))) * vec3(0.92, 1.0, 1.1), ${o.gray.toFixed(2)});` : ''}
        ${o.cap ? `float capN = gh(floor(vWp * 38.0)) * 0.14;
        float cap = smoothstep(${o.cap.toFixed(2)}, ${(o.cap + 0.18).toFixed(2)}, vWn.y + capN);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.83, 0.9), cap);` : ''}
        ${o.dust ? `vec2 du = vWp.xz * 5.0, di = floor(du), df = smoothstep(0.0, 1.0, fract(du));
        float dn = mix(mix(gh(di.xyx), gh((di + vec2(1, 0)).xyx), df.x), mix(gh((di + vec2(0, 1)).xyx), gh((di + vec2(1, 1)).xyx), df.x), df.y) + (gh(floor(vWp * 160.0)) - 0.5) * 0.1;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.75, 0.83), smoothstep(0.5, 0.78, dn) * step(0.5, vWn.y) * 0.85);` : ''}`)
      .replace('#include <opaque_fragment>', `${o.glint ? `
        vec3 gv = normalize(cameraPosition - vWp);
        float gd = distance(cameraPosition, vWp), gc = gd < 5.0 ? 260.0 : 110.0;
        float gr = gh(floor(vWp * gc) + floor(gv * 34.0));
        outgoingLight *= 1.0 + step(0.9988, gr) * 3.5 * smoothstep(16.0, 3.0, gd);` : ''}
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => JSON.stringify(o);
  return m;
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
/** 红纸：带纤维、褪色和折痕 */
function paper(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = '#a5191b'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < (w * h) / 40; i++) {
    g.fillStyle = `rgba(${rand() < 0.5 ? '60,0,0' : '235,90,70'},${rand() * 0.1})`;
    g.fillRect(rand() * w, rand() * h, range(1, 9), 1);
  }
  for (let i = 0; i < 5; i++) {
    const y = rand() * h, gr = g.createLinearGradient(0, y - 6, 0, y + 6);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.45, 'rgba(40,0,0,.25)'); gr.addColorStop(0.55, 'rgba(255,140,120,.2)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, y - 6, w, 12);
  }
}
const ink = (g: CanvasRenderingContext2D, px: number, color = '#1a0d08') => { g.font = `bold ${px}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color; };

export function buildCourtyard(assets: Assets) {
  const root = new THREE.Group(), B = new Builder();
  const pbr = (n: SetName, o: THREE.MeshStandardMaterialParameters = {}, p: Parameters<typeof patch>[1] = {}) => {
    const s = assets.sets[n];
    return patch(new THREE.MeshStandardMaterial({ map: s.map, normalMap: s.normalMap, roughnessMap: s.arm, aoMap: null, metalness: 0, ...o }), p);
  };
  const M = {
    brick: pbr('brick', { color: 0xa8b0ba }, { gray: 0.8 }),
    plaster: pbr('plaster', { color: 0xc9c2b8 }, { gray: 0.45 }),
    tile: pbr('plaster', { color: 0x5a606b, roughness: 0.85, side: THREE.DoubleSide }, { gray: 0.95 }),
    stone: pbr('plaster', { color: 0x8d9298 }, { gray: 0.9, dust: true }),
    door: pbr('wood', { color: 0xc9281c, roughness: 0.75 }),
    beam: pbr('wood', { color: 0x7a3a26 }, { cap: 0.85 }),
    bark: pbr('bark', { color: 0xb0a090 }, { cap: 0.62 }),
    bamboo: new THREE.MeshStandardMaterial({ color: 0x9a8a48, roughness: 0.55 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x3a3632, roughness: 0.5, metalness: 0.8 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xb8862f, roughness: 0.42, metalness: 0.9 }),
    snow: pbr('snow', { map: null, color: 0xdde5f0, normalScale: new THREE.Vector2(0.35, 0.35) }, { glint: true }),
  };

  // ── 雪地：院内高密度网格，院外粗网格
  const terrain = (x0: number, x1: number, z0: number, z1: number, nx: number, nz: number, inner: boolean) => {
    const g = new THREE.PlaneGeometry(1, 1, nx, nz), p = g.attributes.position!, n = g.attributes.normal!, uv = g.attributes.uv!, c = new Float32Array(p.count * 3);
    const W = nx + 1, dx = (x1 - x0) / nx, dz = (z1 - z0) / nz, H = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) H[i] = groundHeight(x0 + (i % W) * dx, z0 + Math.floor(i / W) * dz);
    for (let i = 0; i < p.count; i++) {
      const cx = i % W, cz = Math.floor(i / W), x = x0 + cx * dx, z = z0 + cz * dz;
      p.setXYZ(i, x, inner ? H[i]! : H[i]! - 0.05, z);
      const l = cx ? i - 1 : i, r = cx < nx ? i + 1 : i, u = cz ? i - W : i, d = cz < nz ? i + W : i;
      const sx = (H[l]! - H[r]!) / (((r - l) || 1) * dx), sz = (H[u]! - H[d]!) / (((d - u) / W || 1) * dz), q = Math.hypot(sx, 1, sz);
      n.setXYZ(i, sx / q, 1 / q, sz / q);
      uv.setXY(i, x / 2.3, z / 2.3);
      const m = inner ? pathMask(x, z) * (0.55 + 0.45 * noise(x * 7, z * 7)) : 0, k = 0.86 + 0.14 * fbm(x * 0.4, z * 0.4);
      c.set([k * (1 - m * 0.5), k * (1 - m * 0.54), k * (1 - m * 0.6)], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const m = pbr('snow', { map: null, color: 0xdde5f0, vertexColors: true, normalScale: new THREE.Vector2(0.38, 0.38) }, { glint: inner });
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    root.add(mesh);
  };
  terrain(-7.4, 10, -9.2, 9.4, 400, 420, true);
  for (const [a, b, c, d] of [[-120, 120, -130, -9.1], [9.9, 60, -9.1, 40], [-60, -7.3, -9.1, 40]] as const) terrain(a, b, c, d, 70, 50, false);

  // ── 石板：不规则边缘，表面磨损
  for (let i = 0; i < 26; i++) {
    const z = 6.5 - i * 0.6, x = pathX(z) + (i % 2 ? 0.42 : -0.42), w = range(0.3, 0.4), d = range(0.21, 0.27), s = new THREE.Shape(), n = 36, sd = rand() * 90;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2, r = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) ** 0.72 * (0.88 + 0.2 * noise(Math.cos(a) * 2.2 + sd, Math.sin(a) * 2.2 + sd));
      s[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r * w, Math.sin(a) * r * d);
    }
    B.put(new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelSize: 0.015, bevelThickness: 0.012, bevelSegments: 2 }), M.stone,
      mat4(x, groundHeight(x, z) - 0.045, z, -Math.PI / 2 + range(-0.03, 0.03), 0, range(-0.15, 0.15)));
  }

  // ── 中式瓦顶：弧形坡面、筒瓦、瓦当，上面压一层厚雪
  const roof = (len: number, half: number, rise: number, y0: number, r = 0.055, icicles = true) => {
    const prof = (v: number) => ({ z: v * half, y: y0 + rise * (1 - v) ** 1.3 });
    const seed = rand() * 100, steps = Math.max(3, Math.round(half / 0.3));
    for (const side of [1, -1]) {
      const base = B.at.clone();
      if (side < 0) B.at.multiply(new THREE.Matrix4().makeRotationY(Math.PI));
      // 底瓦
      const sheet = new THREE.PlaneGeometry(1, 1, 1, 10), sp = sheet.attributes.position!, su = sheet.attributes.uv!;
      for (let i = 0; i < sp.count; i++) { const v = 1 - su.getY(i), q = prof(v); sp.setXYZ(i, (su.getX(i) - 0.5) * len, q.y, q.z); su.setXY(i, su.getX(i) * len, v * half); }
      sheet.computeVertexNormals();
      B.put(sheet, M.tile);
      // 筒瓦
      const pos: number[] = [], uv: number[] = [], idx: number[] = [], S = 6;
      const cols = Math.round(len / (r * 4.2)), gap = len / cols;
      for (let c = 0; c <= cols; c++) {
        const x = -len / 2 + c * gap;
        for (let t = 0; t < steps; t++) for (const [v, k] of [[t / steps, 0.9], [(t + 1) / steps, 1.06]] as const) {
          const q = prof(v), start = pos.length / 3;
          for (let a = 0; a <= S; a++) { const an = (a / S) * Math.PI; pos.push(x + Math.cos(an) * r * k, q.y + Math.sin(an) * r * k * 1.1, q.z); uv.push(a / S * 0.2 + c * 0.13, v * half); }
          if (k > 1) for (let a = 0; a < S; a++) { const l = start - S - 1; idx.push(l + a, start + a, l + a + 1, l + a + 1, start + a, start + a + 1); }
        }
        const e = prof(1);
        B.put(new THREE.CylinderGeometry(r * 1.12, r * 1.12, 0.03, 10), M.tile, mat4(x, e.y + r * 0.15, e.z + 0.012, Math.PI / 2));
        if (icicles && rand() < 0.4) { const L = range(0.06, 0.26); B.put(new THREE.ConeGeometry(0.011, L, 5), ice, mat4(x + gap / 2 + range(-0.04, 0.04), e.y - L / 2, e.z, Math.PI)); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeVertexNormals();
      B.put(g, M.tile);
      // 积雪：下缘参差，露出一截瓦
      const nu = Math.min(240, Math.round(len * 22)), nv = 16, sg = new THREE.PlaneGeometry(1, 1, nu, nv), p = sg.attributes.position!, u = sg.attributes.uv!;
      for (let i = 0; i < p.count; i++) {
        const x = (u.getX(i) - 0.5) * len, w = 1 - u.getY(i), wx = x + seed;
        const edge = 0.8 + 0.13 * fbm(wx * 1.3, seed) + 0.05 * Math.cos((x + len / 2) / gap * Math.PI * 2), v = w * Math.min(0.985, edge), q = prof(v);
        const body = Math.sqrt(Math.max(0, 1 - w ** 5)), th = (r * 0.7 + 0.05 + 0.07 * fbm(wx * 1.1, v * 3 + seed) + 0.022 * Math.cos((x + len / 2) / gap * Math.PI * 2) * w) * body * (half < 0.8 ? 0.75 : 1);
        p.setXYZ(i, x * 0.995, q.y + th + 0.004, q.z + th * 0.25);
        u.setXY(i, x / 1.7, (v * half) / 1.7);
      }
      sg.computeVertexNormals();
      B.put(sg, M.snow);
      B.at.copy(base);
    }
    // 屋脊
    const ridge = new THREE.CapsuleGeometry(0.075 * (half < 0.8 ? 0.75 : 1), len, 4, 10).rotateZ(Math.PI / 2);
    B.put(ridge, M.tile, mat4(0, y0 + rise + 0.05, 0));
    B.put(new THREE.CapsuleGeometry(0.07 * (half < 0.8 ? 0.75 : 1), len - 0.1, 4, 10).scale(1, 1, 0.8).rotateZ(Math.PI / 2), M.snow, mat4(0, y0 + rise + 0.1, 0));
  };
  const ice = new THREE.MeshStandardMaterial({ color: 0xbfd6f2, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.55 });

  // ── 院墙
  const wall = (x: number, z: number, len: number, alongX: boolean) => {
    B.at = mat4(x, 0, z, 0, alongX ? 0 : Math.PI / 2);
    B.box(len, 0.9, 0.31, 0, 0.3, 0, M.brick, 1.5);
    B.box(len, 1.2, 0.28, 0, 1.3, 0, M.plaster, 2.2);
    B.box(len, 0.09, 0.4, 0, 1.93, 0, M.brick, 1.5);
    roof(len, 0.36, 0.2, 1.98, 0.036, false);
    B.at.identity();
  };
  wall(-5.85, -9, 7.9, true); wall(5.95, -9, 8.1, true); wall(10, 0, 18, false); wall(-10, 6, 8, false);

  // ── 春联、横批、福字
  const sheetMat = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) =>
    new THREE.MeshStandardMaterial({ roughness: 0.8, transparent: true, alphaTest: 0.4, map: canvasTex(w, h, draw), polygonOffset: true, polygonOffsetFactor: -1 });
  const curl = (w: number, h: number) => {
    const g = new THREE.PlaneGeometry(w, h, 4, 24), p = g.attributes.position!;
    for (let i = 0; i < p.count; i++) p.setZ(i, 0.008 + 0.012 * noise(p.getX(i) * 9 + w * 50, p.getY(i) * 6) + (p.getY(i) < -h * 0.44 ? 0.02 : 0));
    g.computeVertexNormals();
    return g;
  };
  const strip = (t: string, vertical: boolean) => sheetMat(vertical ? 160 : 640, vertical ? 1024 : 150, (g) => {
    const w = g.canvas.width, h = g.canvas.height, n = t.length;
    paper(g, w, h);
    g.strokeStyle = 'rgba(214,160,60,.8)'; g.lineWidth = 4; g.strokeRect(9, 9, w - 18, h - 18);
    ink(g, vertical ? Math.min(w * 0.82, (h / n) * 0.88) : h * 0.82);
    [...t].forEach((c, i) => vertical ? g.fillText(c, w / 2, 14 + ((h - 28) / n) * (i + 0.5)) : g.fillText(c, 14 + ((w - 28) / n) * (i + 0.5), h / 2 + 4));
  });
  const couplets = (y: number, z: number, gap: number, right: string, left: string, top: string, topY: number) => {
    B.put(curl(0.27, 1.72), strip(right, true), mat4(gap, y, z)); B.put(curl(0.27, 1.72), strip(left, true), mat4(-gap, y, z, 0, 0, 0.008));
    B.put(curl(1.22, 0.29), strip(top, false), mat4(0, topY, z + 0.01));
  };
  const diamond = (t: string) => sheetMat(256, 256, (g) => {
    g.translate(128, 128); g.rotate(Math.PI / 4); g.beginPath(); g.rect(-88, -88, 176, 176); g.clip();
    g.translate(-88, -88); paper(g, 176, 176); g.strokeStyle = '#d9a441'; g.lineWidth = 5; g.strokeRect(9, 9, 158, 158);
    g.translate(88, 88); g.rotate(-Math.PI / 4); ink(g, 122); g.fillText(t, 0, 5);
  });

  // ── 房子
  const flower = canvasTex(256, 256, (g) => {
    const gr = g.createRadialGradient(120, 170, 10, 128, 140, 200);
    gr.addColorStop(0, '#ffdc9a'); gr.addColorStop(0.5, '#f0a04a'); gr.addColorStop(1, '#a24d16');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(120,60,10,${rand() * 0.07})`; g.fillRect(rand() * 256, rand() * 256, range(3, 16), 1); }
    // 窗花剪影
    g.translate(128, 128); g.fillStyle = g.strokeStyle = 'rgba(168,22,20,.94)';
    g.lineWidth = 7; g.beginPath(); g.arc(0, 0, 62, 0, 7); g.stroke();
    for (let i = 0; i < 20; i++) { g.rotate(Math.PI / 10); g.beginPath(); g.moveTo(-7, -64); g.lineTo(0, -80); g.lineTo(7, -64); g.fill(); g.fillRect(-1.5, -61, 3, 9); }
    g.font = `bold 96px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('春', 0, 5);
    for (const [x, y, r] of [[-1, -1, 0], [1, -1, 1], [1, 1, 2], [-1, 1, 3]] as const) {
      g.save(); g.translate(x * 116, y * 116); g.rotate(r * Math.PI / 2);
      g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(38, 4, 46, 0); g.quadraticCurveTo(26, 14, 18, 18); g.quadraticCurveTo(14, 26, 0, 46); g.quadraticCurveTo(4, 38, 0, 0); g.fill();
      g.restore();
    }
  });
  const pane = new THREE.MeshBasicMaterial({ map: flower, color: new THREE.Color().setScalar(1.05) });
  const studs = (x: number, y: number, z: number, nx: number, ny: number, dx: number, dy: number) => {
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) B.put(new THREE.SphereGeometry(0.026, 8, 5, 0, 7, 0, 1.6).rotateX(Math.PI / 2), M.brass, mat4(x + (i - (nx - 1) / 2) * dx, y + (j - (ny - 1) / 2) * dy, z));
  };
  const leaf = (x: number, z: number, w: number, h: number, gate: boolean) => {
    const n = 4;
    for (let i = 0; i < n; i++) B.box(w / n - 0.004, h, 0.055, x + (i - 1.5) * (w / n), h / 2 + 0.12, z + (i % 2) * 0.003, M.door, 1.3 + i * 0.13);
    if (gate) studs(x, 1.75, z + 0.03, 5, 4, w / 5.6, 0.16);
    const s = -Math.sign(x);
    B.put(new THREE.SphereGeometry(0.062, 12, 8, 0, 7, 0, 1.4).rotateX(Math.PI / 2), M.brass, mat4(x + s * (w / 2 - 0.13), 1.18, z + 0.028));
    B.put(new THREE.TorusGeometry(0.058, 0.009, 8, 20), M.brass, mat4(x + s * (w / 2 - 0.13), 1.125, z + 0.075, 0.12));
  };
  const house = (len: number, depth: number, h: number, wins: number[]) => {
    const F = depth / 2;
    B.box(len + 0.5, 0.2, depth + 0.9, 0, 0.02, 0, M.stone, 2);
    B.box(len, 1, depth, 0, 0.55, 0, M.brick, 1.5);
    B.box(len - 0.04, h - 1, depth - 0.04, 0, 1.05 + (h - 1) / 2, 0, M.plaster, 2.4);
    for (const s of [-1, 1]) B.box(0.42, h, 0.12, s * (len / 2 - 0.2), h / 2, F, M.brick, 1.5);
    const rise = depth * 0.3, tri = new THREE.Shape([new THREE.Vector2(-F, 0), new THREE.Vector2(F, 0), new THREE.Vector2(0, rise)]);
    const gable = new THREE.ExtrudeGeometry(tri, { depth: len - 0.04, bevelEnabled: false }).translate(0, 0, -(len - 0.04) / 2).rotateY(Math.PI / 2);
    gable.scale(1, 0.94, 1); B.put(gable, M.brick, mat4(0, h, 0));
    // 檐下梁和一排椽头
    B.box(len, 0.2, 0.14, 0, h - 0.08, F + 0.05, M.beam, 1.2);
    for (let x = -len / 2 + 0.1; x < len / 2; x += 0.23) B.put(new THREE.CylinderGeometry(0.038, 0.038, 0.75, 8).rotateX(Math.PI / 2 + 0.22), M.beam, mat4(x, h + 0.02, F + 0.2));
    roof(len + 0.6, F + 0.62, rise + 0.32, h + 0.02);
    for (const x of wins) {
      const W = 1.3, H = 1.25, y = 1.62, z = F;
      B.put(new THREE.PlaneGeometry(W, H), pane, mat4(x, y, z + 0.012));
      for (const s of [-1, 1]) { B.box(0.09, H + 0.18, 0.13, x + s * W / 2, y, z + 0.04, M.beam, 0.9); B.box(W + 0.18, 0.09, 0.13, x, y + s * H / 2, z + 0.04, M.beam, 0.9); }
      // 步步锦窗棂
      for (const k of [-0.36, -0.13, 0.13, 0.36]) { B.box(0.022, H, 0.035, x + k * W, y, z + 0.035, M.beam, 0.7); B.box(W, 0.022, 0.03, x, y + k * H, z + 0.032, M.beam, 0.7); }
      B.box(W + 0.4, 0.07, 0.24, x, y - H / 2 - 0.08, z + 0.08, M.stone, 1);
      const sill = new THREE.CapsuleGeometry(0.055, W + 0.2, 3, 8).rotateZ(Math.PI / 2).scale(1, 0.5, 1.4); B.put(sill, M.snow, mat4(x, y - H / 2 - 0.04, z + 0.12));
      const l = new THREE.SpotLight(0xffa552, 16, 6, 1.0, 0.9, 1.6);
      l.position.set(x, y + 0.3, z + 0.1).applyMatrix4(B.at); l.target.position.set(x, -0.6, z + 1.9).applyMatrix4(B.at);
      if (wins.indexOf(x) === wins.length - 1) root.add(l, l.target);
    }
    for (const s of [-1, 1]) leaf(s * 0.31, F + 0.03, 0.6, 2, false);
    for (const s of [-1, 1]) B.box(0.11, 2.2, 0.16, s * 0.67, 1.12, F + 0.05, M.beam, 0.9);
    B.box(1.5, 0.12, 0.18, 0, 2.2, F + 0.05, M.beam, 0.9);
    B.box(1.7, 0.14, 0.55, 0, 0.1, F + 0.35, M.stone, 1.4);
    couplets(1.32, F + 0.03, 0.9, '爆竹声中辞旧岁', '梅花香里报新春', '恭贺新禧', 2.46);
    for (const s of [-1, 1]) B.put(new THREE.PlaneGeometry(0.42, 0.42), diamond('福'), mat4(s * 0.31, 1.62, F + 0.065));
  };
  B.at = mat4(-9.1, 0, -2.6, 0, Math.PI / 2); house(9, 4, 2.75, [-3.1, 2.9]);
  B.at = mat4(0, 0, 11.6, 0, Math.PI); house(15, 5, 3.1, [-5, 5, -2.6, 2.6]);

  // ── 院门：砖垛、门楼、匾额
  B.at = mat4(0, 0, -9);
  for (const s of [-1, 1]) {
    B.box(0.52, 2.95, 0.74, s * 1.62, 1.45, 0, M.brick, 1.5);
    B.box(0.62, 0.35, 0.84, s * 1.62, 0.14, 0, M.stone, 1.2);
    leaf(s * 0.67, 0, 1.3, 2.25, true);
    B.put(new THREE.PlaneGeometry(0.66, 0.66), diamond(s < 0 ? '春' : '福'), mat4(s * 0.67, 1.32, 0.042));
    // 门墩
    B.box(0.26, 0.34, 0.42, s * 1.2, 0.17, 0.32, M.stone, 0.8);
    B.put(new THREE.CylinderGeometry(0.17, 0.17, 0.15, 24).rotateZ(Math.PI / 2), M.stone, mat4(s * 1.2, 0.48, 0.34));
  }
  B.box(2.75, 0.16, 0.3, 0, 0.06, 0, M.stone, 1.3);
  B.box(2.8, 2.45, 0.05, 0, 1.22, -0.08, M.beam, 1.2);
  B.box(3.9, 0.24, 0.5, 0, 2.54, 0, M.beam, 1.3); B.box(4.1, 0.16, 0.66, 0, 2.88, 0, M.beam, 1.1);
  for (let x = -2; x <= 2.01; x += 0.2) B.put(new THREE.CylinderGeometry(0.034, 0.034, 1.5, 8).rotateX(Math.PI / 2), M.beam, mat4(x, 2.98, 0));
  couplets(1.48, 0.375, 1.62, '一帆风顺年年好', '万事如意步步高', '吉星高照', 2.55);
  roof(4.5, 0.95, 0.62, 3.02, 0.048);
  B.at.identity();

  // ── 灯笼：绢面、竹骨、流苏
  const silk = canvasTex(1024, 256, (g) => {
    g.fillStyle = '#d3200f'; g.fillRect(0, 0, 1024, 256);
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${rand() < 0.5 ? '90,0,0' : '255,120,60'},${rand() * 0.1})`; g.fillRect(rand() * 1024, rand() * 256, 1, range(3, 20)); }
    for (let i = 0; i < 4; i++) { ink(g, 120, '#f5b942'); g.fillText('福', 128 + i * 256, 132); }
  });
  const silkMat = new THREE.ShaderMaterial({
    uniforms: { t: { value: silk } },
    vertexShader: 'varying vec2 u; varying vec3 n, v, o; void main(){ u = uv; o = position; vec4 p = modelViewMatrix * vec4(position,1.0); v = -p.xyz; n = normalMatrix * normal; gl_Position = projectionMatrix * p; }',
    fragmentShader: `uniform sampler2D t; varying vec2 u; varying vec3 n, v, o;
      void main(){ float f = max(dot(normalize(n), normalize(v)), 0.0);
        float rib = 0.72 + 0.28 * smoothstep(0.0, 0.22, abs(fract(u.x * 20.0) - 0.5));
        float core = exp(-dot(o.xy + vec2(0.0, 0.05), o.xy + vec2(0.0, 0.05)) * 9.0) ;
        vec3 c = texture2D(t, u).rgb; c *= c;
        gl_FragColor = vec4(c * rib * (0.35 + 1.5 * pow(f, 1.6) + 0.5 * core) * vec3(1.5, 1.35, 1.0), 1.0); }`,
  });
  const lathe = new THREE.LatheGeometry(Array.from({ length: 21 }, (_, i) => { const a = (i / 20) * 2.5 + 0.32; return new THREE.Vector2(Math.sin(a) * 0.29, -Math.cos(a) * 0.235); }), 80);
  const lp = lathe.attributes.position!;
  for (let i = 0; i < lp.count; i++) { const a = Math.atan2(lp.getZ(i), lp.getX(i)), k = 1 - 0.028 * (0.5 + 0.5 * Math.cos(a * 20)); lp.setX(i, lp.getX(i) * k); lp.setZ(i, lp.getZ(i) * k); }
  lathe.computeVertexNormals();
  const LB = new Builder(), thread = new THREE.MeshStandardMaterial({ color: 0xa3160f, roughness: 0.9, emissive: 0x4a0803 });
  LB.put(lathe, silkMat, mat4(0, -0.45, 0));
  for (const y of [-0.215, -0.68]) { LB.put(new THREE.CylinderGeometry(0.105, 0.105, 0.045, 24), M.brass, mat4(0, y, 0)); LB.put(new THREE.TorusGeometry(0.105, 0.01, 6, 24).rotateX(Math.PI / 2), M.brass, mat4(0, y, 0)); }
  LB.put(new THREE.CylinderGeometry(0.006, 0.006, 0.22, 5), M.iron, mat4(0, -0.1, 0));
  LB.put(new THREE.SphereGeometry(0.03, 10, 8), M.brass, mat4(0, -0.75, 0));
  for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 0.028 * Math.sqrt(i / 26); LB.put(new THREE.CylinderGeometry(0.0028, 0.0028, 0.27, 3), thread, mat4(Math.cos(a) * r, -0.9, Math.sin(a) * r, Math.sin(a) * 0.05, 0, Math.cos(a) * 0.05)); }
  const lanternProto = new THREE.Group(); LB.build(lanternProto);
  const lanterns: THREE.Object3D[] = [];
  for (const [x, y, z, k] of [[-2.15, 2.86, -8.35, 1], [2.15, 2.86, -8.35, 1], [-6.62, 2.86, -4.4, 0], [-6.62, 2.86, -0.8, 1]] as const) {
    const o = lanternProto.clone(); o.position.set(x, y, z); o.rotation.y = rand() * 6;
    o.traverse((c) => { c.castShadow = false; });
    if (k) { const l = new THREE.PointLight(0xff5a28, 5.5, 9, 1.8); l.position.set(0, -0.5, 0); o.add(l); }
    root.add(o); lanterns.push(o);
  }

  // ── 竹竿：有竹节，麻绳绑扎
  const pole = (len: number, r: number, m: THREE.Matrix4) => {
    for (let y = 0, i = 0; y < len; y += 0.31, i++) {
      const h = Math.min(0.31, len - y);
      B.put(new THREE.CylinderGeometry(r * 0.96, r, h, 12), M.bamboo, m.clone().multiply(mat4(0, y + h / 2, 0)));
      B.put(new THREE.TorusGeometry(r, 0.0045, 6, 14).rotateX(Math.PI / 2), M.bamboo, m.clone().multiply(mat4(0, y, 0)));
    }
  };
  const rope = new THREE.MeshStandardMaterial({ color: 0x8f7a55, roughness: 1 });
  for (const x of [3.5, 6.9]) {
    pole(2.86, 0.038, mat4(x, -0.05, -3.4, range(-0.02, 0.02), 0, range(-0.02, 0.02)));
    for (let i = 0; i < 5; i++) B.put(new THREE.TorusGeometry(0.052, 0.007, 6, 16).rotateX(Math.PI / 2), rope, mat4(x, 2.6 + i * 0.013, -3.4, 0.5 * (i % 2 ? 1 : -1)));
    B.put(new THREE.SphereGeometry(0.28, 16, 8).scale(1, 0.4, 1), M.snow, mat4(x, groundHeight(x, -3.4), -3.4));
  }
  pole(3.95, 0.032, mat4(3.22, 2.64, -3.4, 0, 0, -Math.PI / 2));
  for (const h of HOOKS) B.put(new THREE.TorusGeometry(0.036, 0.005, 6, 14), rope, mat4(h.x, 2.64, h.z, 0, Math.PI / 2));

  // ── 枣树：弯曲渐细的枝干，朝上的一面压着雪
  const limb = (a: THREE.Vector3, dir: THREE.Vector3, len: number, r0: number, depth: number) => {
    const pts = [a.clone()], d = dir.clone(), kinks: [THREE.Vector3, THREE.Vector3, number][] = [], N = depth > 2 ? 6 : 4;
    for (let i = 1; i <= N; i++) {
      const j = depth === 5 ? 0.13 : 0.24;
      d.add(new THREE.Vector3(range(-j, j), range(-0.12, 0.2), range(-j, j))).normalize();
      pts.push(pts[i - 1]!.clone().addScaledVector(d, len / N));
      kinks.push([pts[i]!.clone(), d.clone(), i / N]);
    }
    const curve = new THREE.CatmullRomCurve3(pts), seg = depth > 2 ? 14 : depth > 0 ? 7 : 4, rad = depth > 2 ? 14 : depth > 1 ? 8 : 5;
    const g = new THREE.TubeGeometry(curve, seg, 1, rad), p = g.attributes.position!, uv = g.attributes.uv!, c = new THREE.Vector3(), q = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      const t = uv.getX(i); curve.getPointAt(t, c); q.fromBufferAttribute(p, i).sub(c);
      const flare = depth === 5 ? 1 + 0.9 * Math.exp(-t * 9) : 1, k = r0 * (1 - 0.42 * t) * flare * (depth > 2 ? 0.9 + 0.22 * noise(q.x * 3 + 9, t * 9 + q.z * 3) : 1);
      p.setXYZ(i, c.x + q.x * k, c.y + q.y * k, c.z + q.z * k); uv.setXY(i, uv.getY(i) * Math.max(1, Math.round(r0 * 9)), t * len * 1.4);
    }
    B.put(g, M.bark);
    if (depth === 0) return;
    const n = depth > 3 ? 3 : depth > 1 ? 4 : 3;
    for (let i = 0; i < n; i++) {
      const [at, kd, t] = i === 0 ? kinks[N - 1]! : kinks[Math.max(depth === 5 ? 4 : 1, Math.floor(range(1, N)))]!;
      const out = new THREE.Vector3(range(-1, 1), range(-0.1, 0.55), range(-1, 1)).normalize();
      limb(at, i === 0 ? kd.clone().lerp(out, 0.2).normalize() : kd.clone().lerp(out, 0.62).normalize(), len * range(0.58, 0.8), r0 * (1 - 0.42 * t) * (i === 0 ? 0.92 : range(0.45, 0.68)), depth - 1);
    }
  };
  limb(new THREE.Vector3(7.6, -0.05, -6.2), new THREE.Vector3(-0.1, 1, 0.05).normalize(), 1.75, 0.165, 5);

  // ── 雪人：手拍出来的不规则雪球
  const lump = (r: number, sx: number, sy: number, seed: number) => {
    const g = new THREE.SphereGeometry(r, 56, 40), p = g.attributes.position!, uv = g.attributes.uv!, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      const k = r * (0.95 + 0.11 * fbm(v.x * 2.2 + seed, v.y * 2.2 + v.z * 1.7) + 0.02 * noise(v.x * 12 + seed, v.y * 12 + v.z * 9));
      p.setXYZ(i, v.x * k * sx, v.y * k * sy, v.z * k * sx); uv.setXY(i, uv.getX(i) * r * 4, uv.getY(i) * r * 2);
    }
    g.computeVertexNormals();
    return g;
  };
  // 每块单独成组，挨了炮仗才能一样样掉下来
  const snowman = { root: new THREE.Group(), body: new THREE.Group(), head: new THREE.Group(), nose: new THREE.Group(), scarf: new THREE.Group(), arms: new THREE.Group() };
  snowman.root.position.set(-4.9, groundHeight(-4.9, -6.2), -6.2); snowman.root.rotation.y = 0.75;
  const SB = new Builder(), SH = new Builder(), SN = new Builder(), SC = new Builder(), SA = new Builder(), NECK = 1.02;
  SB.put(lump(0.52, 1.04, 0.9, 3), M.snow, mat4(0, 0.36, 0)); SH.put(lump(0.34, 1, 0.94, 8), M.snow, mat4(0.02, 1.02 - NECK, 0.01));
  const coal = new THREE.MeshStandardMaterial({ color: 0x14110f, roughness: 0.6 }), carrot = new THREE.MeshStandardMaterial({ color: 0xd9601c, roughness: 0.7 });
  for (const s of [-1, 1]) SH.put(new THREE.IcosahedronGeometry(0.032, 1), coal, mat4(s * 0.115, 1.12 - NECK, 0.325, s, 1, 0));
  for (let i = -2; i <= 2; i++) SH.put(new THREE.IcosahedronGeometry(0.014, 0), coal, mat4(i * 0.045, 0.935 - NECK + i * i * 0.009, 0.345 - i * i * 0.006, i));
  for (const y of [0.32, 0.5, 0.66]) SB.put(new THREE.IcosahedronGeometry(0.028, 1), coal, mat4(0, y, 0.565 - Math.abs(y - 0.4) * 0.4, y * 9));
  const nose = new THREE.ConeGeometry(0.04, 0.27, 14, 8), np = nose.attributes.position!;
  for (let i = 0; i < np.count; i++) { const k = 1 + 0.1 * Math.sin(np.getY(i) * 95); np.setX(i, np.getX(i) * k); np.setZ(i, np.getZ(i) * k); }
  SN.put(nose, carrot, mat4(0, 0, 0, Math.PI / 2 + 0.08));
  const wool = new THREE.MeshStandardMaterial({ roughness: 1, map: canvasTex(128, 128, (g) => { g.fillStyle = '#a81d1b'; g.fillRect(0, 0, 128, 128); for (let y = 0; y < 128; y += 8) for (let x = 0; x < 128; x += 8) { g.fillStyle = (x + y) % 16 ? '#8a1413' : '#c23a30'; g.beginPath(); g.ellipse(x + 4, y + 4, 2.4, 4, 0.5, 0, 7); g.fill(); } }) });
  wool.map!.wrapS = wool.map!.wrapT = THREE.RepeatWrapping;
  const scarf = new THREE.TorusGeometry(0.265, 0.062, 12, 48).rotateX(Math.PI / 2).scale(1, 0.85, 1), su = scarf.attributes.uv!;
  for (let i = 0; i < su.count; i++) su.setXY(i, su.getX(i) * 12, su.getY(i) * 3);
  SC.put(scarf, wool, mat4(0, 0.79, 0, 0.06));
  SC.box(0.12, 0.44, 0.035, 0.13, 0.6, 0.44, wool, 0.13, new THREE.Euler(-0.18, 0.2, 0.08));
  for (const s of [-1, 1]) {
    const c = new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.42, 0.55, 0.05), new THREE.Vector3(s * 0.66, 0.72, 0.1), new THREE.Vector3(s * 0.88, 0.8, 0.06)]);
    SA.put(new THREE.TubeGeometry(c, 8, 0.014, 6), M.bark);
    SA.put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.7, 0.735, 0.1), new THREE.Vector3(s * 0.8, 0.92, 0.12)]), 4, 0.008, 5), M.bark);
  }
  SB.build(snowman.body); SH.build(snowman.head); SN.build(snowman.nose); SC.build(snowman.scarf); SA.build(snowman.arms);
  for (const [g, y] of [[snowman.scarf, 0.79], [snowman.arms, 0.7]] as const) { g.children.forEach((c) => { c.position.y = -y; }); g.position.y = y; } // 绕自己的中心翻滚
  snowman.head.position.y = NECK; snowman.nose.position.set(0, 1.03, 0.43);
  snowman.root.add(snowman.body, snowman.head, snowman.nose, snowman.scarf, snowman.arms);
  root.add(snowman.root);
  B.at.identity();
  B.build(root);

  // ── 扫描道具
  const prop = (n: string, m: THREE.Matrix4) => {
    const o = assets.models[n];
    if (!o) return;
    const c = o.clone(); c.applyMatrix4(m);
    c.traverse((k) => { k.castShadow = k.receiveShadow = true; });
    root.add(c);
  };
  prop('painted_wooden_bench', mat4(-6.6, 0.1, -5.5, 0, Math.PI / 2, 0, 1.0));
  prop('wicker_basket_02', mat4(-6.5, 0.63, -5.75, 0, 0.6, 0, 1.25));
  prop('wooden_broom', mat4(-6.72, 0.24, -1.15, 0, Math.PI / 2, 0.17, 1.05));
  prop('wooden_bucket_01', mat4(8.75, groundHeight(8.75, -2.4), -2.4, 0, 0.7, 0, 1.15));
  prop('wooden_stool_01', mat4(8.6, groundHeight(8.6, -3.0), -3.05, 0, 0.3, 0, 1.05));

  // ── 墙外：同样材质的村舍、树影、雪山
  const V = new Builder(), farWall = new THREE.MeshStandardMaterial({ map: assets.sets.plaster.map, color: 0x9a948c, roughness: 1 }), farSnow = new THREE.MeshStandardMaterial({ map: assets.sets.snow.map, color: 0xdfe8f5, roughness: 1 });
  const lit = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 0.85, 0.3) });
  const farRoof = (len: number, half: number, rise: number) => {
    const g = new THREE.PlaneGeometry(1, 1, 8, 6), p = g.attributes.position!, u = g.attributes.uv!;
    for (let i = 0; i < p.count; i++) { const v = 1 - u.getY(i), x = (u.getX(i) - 0.5) * len; p.setXYZ(i, x, rise * (1 - v) ** 1.3 + 0.1 * noise(x * 2, v * 4), v * half); u.setXY(i, x / 3, v); }
    g.computeVertexNormals();
    return mergeGeometries([g, g.clone().rotateY(Math.PI)])!;
  };
  for (let i = 0; i < 34; i++) {
    const a = range(-1.3, 1.3), d = range(20, 75), w = range(6, 11), h = range(2.6, 3.4), x = Math.sin(a) * d, z = -Math.cos(a) * d - 8;
    V.at = mat4(x, groundHeight(x, z) + d * 0.022, z, 0, range(-0.5, 0.5));
    V.box(w, h, 4, 0, h / 2, 0, farWall, 3); V.put(farRoof(w + 0.7, 2.7, 1.6), farSnow, mat4(0, h - 0.05, 0));
    V.box(0.5, 1.1, 0.5, w * 0.3, h + 1.5, -0.6, farWall, 2);
    V.box(w + 0.7, 0.1, 5.3, 0, h - 0.09, 0, M.tile, 2);
    const gable = new THREE.Shape([new THREE.Vector2(-2, 0), new THREE.Vector2(2, 0), new THREE.Vector2(0, 1.35)]);
    V.put(new THREE.ExtrudeGeometry(gable, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2), farWall, mat4(0, h - 0.05, 0));
    for (let j = -1; j <= 1; j++) if (rand() < 0.6) V.put(new THREE.PlaneGeometry(0.9, 0.9), lit, mat4(j * w * 0.29, h * 0.55, 2.02));
  }
  // 远树：枝条剪影贴片
  const treeTex = canvasTex(512, 512, (g) => {
    g.strokeStyle = '#1b1d24'; g.lineCap = 'round';
    const br = (x: number, y: number, a: number, l: number, w: number) => {
      const x2 = x + Math.cos(a) * l, y2 = y + Math.sin(a) * l;
      g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo((x + x2) / 2 + range(-l, l) * 0.12, (y + y2) / 2, x2, y2); g.stroke();
      if (w > 0.7) for (let i = 0; i < 3; i++) br(x2, y2, a + range(-0.65, 0.65), l * range(0.62, 0.84), w * 0.62);
    };
    br(256, 512, -Math.PI / 2, 105, 13);
  });
  const treeMat = new THREE.MeshStandardMaterial({ map: treeTex, transparent: true, alphaTest: 0.25, side: THREE.DoubleSide, roughness: 1 });
  V.at.identity();
  for (let i = 0; i < 46; i++) { const a = range(-1.35, 1.35), d = range(16, 80), s = range(6, 11), x = Math.sin(a) * d, z = -Math.cos(a) * d - 6; V.put(new THREE.PlaneGeometry(s, s), treeMat, mat4(x, groundHeight(x, z) + d * 0.022 + s / 2 - 0.2, z, 0, -a)); }
  V.build(root);
  for (const [d, h, c, s] of [[290, 74, 0x131a2e, 5], [190, 30, 0x0e1424, 11]] as const) {
    const pts: number[] = [], col: number[] = [], idx: number[] = [], n = 900, base = new THREE.Color(c), top = new THREE.Color(0x33415f);
    const R = 8;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= R; j++) {
      const a = (i / n + 0.25) * Math.PI * 2, u = Math.cos(a) * s + 20, w = Math.sin(a) * s + 20, rg = (q: number) => 1 - Math.abs(2 * noise(u * q, w * q) - 1);
      const y = h * (0.12 + 0.42 * rg(1) + 0.24 * rg(2.7) + 0.12 * rg(7) + 0.05 * rg(19)), k = j / R;
      pts.push(Math.cos(a) * d, -6 + (y + 6) * k, Math.sin(a) * d);
      const sn = Math.max(0, k * 1.5 - 0.6 + (noise(i * 0.9, j * 0.8 + d) - 0.5) * 0.9 + (noise(i * 2.3, j * 2 + d) - 0.5) * 0.6), q = base.clone().lerp(top, Math.min(1, sn) * 0.2 + (1 - k) * 0.22);
      col.push(q.r, q.g, q.b);
      if (i < n && j < R) { const o = i * (R + 1) + j; idx.push(o, o + 1, o + R + 1, o + 1, o + R + 2, o + R + 1); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    root.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false })));
  }

  // ── 天空：星、薄云、月晕
  const MOON = new THREE.Vector3(105, 118, -230).normalize();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { t: { value: 0 }, moon: { value: MOON } },
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 d; uniform float t; uniform vec3 moon;
      float h(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(vec3(i,1.)),h(vec3(i+vec2(1,0),1.)),f.x), mix(h(vec3(i+vec2(0,1),1.)),h(vec3(i+vec2(1,1),1.)),f.x), f.y); }
      float fb(vec2 p){ float a = 0.5, r = 0.0; for (int i = 0; i < 5; i++) { r += a * n2(p); p = p * 2.03 + 11.0; a *= 0.5; } return r; }
      void main(){ vec3 n = normalize(d); float y = max(n.y, 0.0), m = max(dot(n, moon), 0.0);
        vec3 c = mix(vec3(0.030,0.040,0.078), vec3(0.0035,0.0065,0.019), pow(y, 0.55));
        c += vec3(0.055,0.028,0.014) * exp(-y * 10.0);
        vec2 cp = n.xz / (y + 0.16); float cl = smoothstep(0.48, 0.86, fb(cp * 0.85 + vec2(t * 0.006, 0.0)));
        vec3 q = n * 260.0, i = floor(q); float s = h(i), br = h(i + 7.0);
        if (s > 0.9972) { float r = length(fract(q) - 0.5); c += mix(vec3(0.75,0.85,1.0), vec3(1.0,0.85,0.7), h(i + 3.0)) * smoothstep(0.34, 0.0, r) * pow(br, 5.0) * (0.75 + 0.25 * sin(t * (1.0 + br * 3.0) + br * 50.0)) * 1.3 * smoothstep(0.04, 0.3, y) * (1.0 - cl); }
        c += vec3(0.10,0.12,0.17) * cl * (0.10 + 0.9 * pow(m, 10.0)) * smoothstep(0.02, 0.25, y);
        c += vec3(0.10,0.12,0.16) * pow(m, 260.0) + vec3(0.016,0.021,0.034) * pow(m, 12.0);
        float ang = acos(min(m, 1.0)), R = 0.021;
        if (ang < R) { vec3 u = normalize(cross(vec3(0,1,0), moon)), w = cross(moon, u); vec2 f = vec2(dot(n,u), dot(n,w)) / R;
          float maria = smoothstep(0.42, 0.68, fb(f * 1.7 + 4.0)); float lim = sqrt(max(0.0, 1.0 - dot(f,f)));
          c = mix(c, vec3(1.25,1.18,1.0) * (0.55 + 0.45 * lim) * (1.0 - 0.42 * maria), smoothstep(R, R * 0.94, ang) * (1.0 - cl * 0.35)); }
        gl_FragColor = vec4(c, 1.0); }`,
  }));
  sky.renderOrder = -1; sky.frustumCulled = false; root.add(sky);

  root.add(new THREE.HemisphereLight(0x6f86c4, 0x4d5878, 1.05));
  const moonLight = new THREE.DirectionalLight(0xb4c8ff, 1.45);
  moonLight.position.set(9, 12.5, -9);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(4096, 4096);
  Object.assign(moonLight.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 1, far: 45 });
  moonLight.shadow.bias = -0.0004; moonLight.shadow.normalBias = 0.025; moonLight.shadow.radius = 2.5;
  moonLight.shadow.autoUpdate = false; moonLight.shadow.needsUpdate = true;
  root.add(moonLight);

  // ── 飘雪
  const n = 900, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) pos.set([range(-14, 14), range(0, 12), range(-16, 10)], i * 3);
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const flakes = new THREE.Points(sg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, px: { value: 1 } },
    vertexShader: `uniform float t, px; varying float a; void main(){ vec3 p = position;
      p.y = mod(p.y - t * (0.45 + fract(position.x * 7.3) * 0.35), 12.0);
      p.x += sin(t * 0.7 + position.z * 3.0) * 0.3; p.z += cos(t * 0.5 + position.x * 3.0) * 0.3;
      vec4 v = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * v;
      gl_PointSize = clamp(14.0 / -v.z, 1.0, 5.0) * px; a = smoothstep(0.8, 3.0, -v.z) * 0.34; }`,
    fragmentShader: 'varying float a; void main(){ gl_FragColor = vec4(0.62,0.7,0.88, a * smoothstep(0.5, 0.05, length(gl_PointCoord - 0.5))); }',
  }));
  flakes.frustumCulled = false; root.add(flakes);

  let swing = 0, before = 0;
  return {
    root, sky, snowman, snow: M.snow,
    /** 爆炸的气浪：灯笼跟着晃 */
    jolt(k: number) { swing = Math.min(1, swing + k * 0.9); },
    redrawShadows() { moonLight.shadow.needsUpdate = true; },
    update(t: number, pixelRatio: number) {
      const u = (flakes.material as THREE.ShaderMaterial).uniforms;
      u.t!.value = t; u.px!.value = pixelRatio;
      (sky.material as THREE.ShaderMaterial).uniforms.t!.value = t;
      swing *= Math.exp(-0.75 * Math.max(0, t - before)); before = t;
      lanterns.forEach((l, i) => { l.rotation.z = Math.sin(t * 0.9 + i * 1.7) * 0.05 + Math.sin(t * 5.2 + i * 1.3) * 0.42 * swing; l.rotation.x = Math.sin(t * 0.7 + i) * 0.03; });
    },
  };
}
