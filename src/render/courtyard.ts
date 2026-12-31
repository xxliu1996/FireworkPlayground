import * as THREE from 'three';
import { rand, range } from '../core/random';

const lambert = (color: number, o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...o });
const glow = (r: number, g: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(r, g, b) });

function canvasMaterial(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, emissive = 0) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  if (emissive) return new THREE.MeshBasicMaterial({ map, color: new THREE.Color().setScalar(emissive) });
  return new THREE.MeshLambertMaterial({ map });
}
const FONT = '"Kaiti SC","STKaiti","KaiTi",serif';

export const HOOKS = [new THREE.Vector3(4.1, 2.58, -3.4), new THREE.Vector3(5.2, 2.58, -3.4), new THREE.Vector3(6.3, 2.58, -3.4)];
/** 不能摆放烟花的区域：x, z, 半径 */
export const BLOCKED: [number, number, number][] = [[-4.9, -6.2, 0.9], [7.6, -6.2, 0.8], [3.5, -3.4, 0.25], [6.9, -3.4, 0.25]];

export function buildCourtyard() {
  const root = new THREE.Group();
  const M = {
    brick: lambert(0x4a505c), plaster: lambert(0x8f8a82), roof: lambert(0x20242e), snow: lambert(0xd3dff0),
    wood: lambert(0x5b2018), red: lambert(0xa01c18), bark: lambert(0x2f2622), bamboo: lambert(0x9c9a4e), stone: lambert(0x6d7480),
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, parent: THREE.Object3D = root) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    b.castShadow = b.receiveShadow = true;
    parent.add(b);
    return b;
  };

  // ── 雪地
  const g = new THREE.PlaneGeometry(160, 160, 160, 160).rotateX(-Math.PI / 2);
  const pos = g.attributes.position!, col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), inside = x > -11 && x < 11 && z > -10 && z < 14;
    if (!inside) pos.setY(i, Math.sin(x * 0.21) * Math.cos(z * 0.17) * 0.6 - 0.5 + rand() * 0.15);
    const path = Math.abs(x + Math.sin(z * 0.6) * 0.25) < 1.1 && inside ? 0.62 : 1;
    const v = range(0.88, 1) * path;
    col.set([0.72 * v, 0.79 * v, 0.92 * v], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const ground = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
  ground.receiveShadow = true;
  root.add(ground);
  for (let i = 0; i < 26; i++) {
    const z = 6.5 - i * 0.6, s = box(range(0.5, 0.8), 0.04, range(0.36, 0.48), Math.sin(-z * 0.6) * 0.25 + (i % 2 ? 0.42 : -0.42), 0.005, z, M.stone);
    s.rotation.y = range(-0.2, 0.2); s.castShadow = false;
  }

  // ── 院墙
  const wall = (x: number, z: number, len: number, alongX: boolean) => {
    const w = alongX ? len : 0.3, d = alongX ? 0.3 : len;
    box(w, 0.6, d, x, 0.3, z, M.brick);
    box(w - (alongX ? 0 : 0.06), 1.35, d - (alongX ? 0.06 : 0), x, 1.27, z, M.plaster);
    box(alongX ? len : 0.62, 0.1, alongX ? 0.62 : len, x, 1.99, z, M.roof);
    box(alongX ? len : 0.5, 0.1, alongX ? 0.5 : len, x, 2.08, z, M.snow);
  };
  wall(-5.9, -9, 8.2, true); wall(5.9, -9, 8.2, true); wall(10, 1, 20, false); wall(-10, 5, 12, false);

  // ── 两坡屋顶的房子
  const windowMat = canvasMaterial(256, 256, (c) => {
    const gr = c.createRadialGradient(128, 150, 20, 128, 128, 190);
    gr.addColorStop(0, '#ffd98a'); gr.addColorStop(1, '#d97a24');
    c.fillStyle = gr; c.fillRect(0, 0, 256, 256);
    c.strokeStyle = '#3a140d'; c.lineWidth = 7;
    for (let i = 0; i <= 256; i += 42.6) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 256); c.moveTo(0, i); c.lineTo(256, i); c.stroke(); }
    c.lineWidth = 16; c.strokeRect(0, 0, 256, 256);
    c.translate(128, 128); c.rotate(Math.PI / 4); c.fillStyle = '#c4161a'; c.fillRect(-52, -52, 104, 104); c.rotate(-Math.PI / 4);
    c.fillStyle = '#ffd879'; c.font = `bold 84px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('福', 0, 4);
  }, 1.15);
  const house = (len: number, depth: number, h: number) => {
    const o = new THREE.Group(), rise = depth * 0.3, slope = Math.hypot(depth / 2 + 0.5, rise + 0.2), a = Math.atan2(rise + 0.2, depth / 2 + 0.5);
    box(len, 0.5, depth, 0, 0.25, 0, M.brick, o);
    box(len - 0.1, h - 0.5, depth - 0.1, 0, 0.5 + (h - 0.5) / 2, 0, M.plaster, o);
    const tri = new THREE.Shape([new THREE.Vector2(-depth / 2, 0), new THREE.Vector2(depth / 2, 0), new THREE.Vector2(0, rise)]);
    const gable = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: len - 0.1, bevelEnabled: false }).translate(0, 0, -(len - 0.1) / 2).rotateY(Math.PI / 2), M.plaster);
    gable.position.y = h; o.add(gable);
    for (const s of [1, -1]) {
      const y = h + (rise - 0.2) / 2 + 0.06, z = s * (depth / 4 + 0.25);
      box(len + 0.6, 0.12, slope, 0, y, z, M.roof, o).rotation.x = s * a;
      box(len + 0.4, 0.1, slope - 0.22, 0, y + 0.11, z - s * 0.05, M.snow, o).rotation.x = s * a;
    }
    box(len + 0.7, 0.2, 0.24, 0, h + rise + 0.12, 0, M.roof, o);
    return o;
  };
  const front = (o: THREE.Group, z: number, wins: number[], door: number) => {
    for (const x of wins) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.25), windowMat);
      w.position.set(x, 1.55, z + 0.02); o.add(w);
      box(1.45, 0.1, 0.14, x, 0.88, z + 0.04, M.wood, o); box(1.45, 0.1, 0.14, x, 2.22, z + 0.04, M.wood, o);
    }
    for (const s of [-1, 1]) box(0.58, 2, 0.08, door + s * 0.3, 1.15, z + 0.03, M.red, o);
    couplets(o, door, 1.3, z + 0.05, 0.86, '爆竹声中辞旧岁', '梅花香里报新春', '恭贺新禧', 2.38);
  };
  const couplets = (o: THREE.Object3D, x: number, y: number, z: number, gap: number, right: string, left: string, top: string, topY: number) => {
    const strip = (t: string, w: number, h: number, vertical: boolean) => canvasMaterial(w, h, (c) => {
      c.fillStyle = '#b5161a'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#ffce55'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const n = t.length, fs = vertical ? Math.min(w * 0.8, (h / n) * 0.86) : Math.min(h * 0.8, (w / n) * 0.86);
      c.font = `bold ${fs}px ${FONT}`;
      [...t].forEach((ch, i) => vertical ? c.fillText(ch, w / 2, (h / n) * (i + 0.5)) : c.fillText(ch, (w / n) * (i + 0.5), h / 2));
    });
    for (const [t, sx] of [[right, 1], [left, -1]] as const) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 1.7), strip(t, 80, 512, true));
      m.position.set(x + sx * gap, y, z); o.add(m);
    }
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.28), strip(top, 360, 84, false));
    m.position.set(x, topY, z + 0.02); o.add(m);
  };
  const west = house(9, 4, 2.7);
  west.position.set(-9.1, 0, -2.6); west.rotation.y = Math.PI / 2;
  front(west, 2, [-3.1, 2.9], 0); root.add(west);
  const main = house(15, 5, 3.1);
  main.position.set(0, 0, 11.4); main.rotation.y = Math.PI;
  front(main, 2.5, [-5, -2.6, 2.6, 5], 0); root.add(main);

  // ── 院门
  const gate = new THREE.Group();
  gate.position.set(0, 0, -9);
  for (const s of [-1, 1]) {
    box(0.42, 3, 0.7, s * 1.6, 1.5, 0, M.brick, gate);
    box(1.32, 2.4, 0.12, s * 0.68, 1.2, 0, M.red, gate);
    const knob = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.02, 6, 14), lambert(0xd8a640));
    knob.position.set(s * 0.22, 1.2, 0.08); gate.add(knob);
    const god = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), canvasMaterial(128, 128, (c) => {
      c.translate(64, 64); c.rotate(Math.PI / 4); c.fillStyle = '#d3211f'; c.fillRect(-44, -44, 88, 88);
      c.strokeStyle = '#ffce55'; c.lineWidth = 3; c.strokeRect(-39, -39, 78, 78); c.rotate(-Math.PI / 4);
      c.fillStyle = '#ffce55'; c.font = `bold 62px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s < 0 ? '春' : '福', 0, 3);
    }));
    (god.material as THREE.Material).transparent = true;
    god.position.set(s * 0.72, 1.62, 0.07); gate.add(god);
  }
  box(3.7, 0.4, 0.5, 0, 2.62, 0, M.wood, gate);
  couplets(gate, 0, 1.45, 0.37, 1.6, '一帆风顺年年好', '万事如意步步高', '吉星高照', 2.62);
  for (const s of [1, -1]) {
    box(4.6, 0.12, 1.05, 0, 3.22, s * 0.44, M.roof, gate).rotation.x = s * 0.5;
    box(4.45, 0.1, 0.92, 0, 3.33, s * 0.42, M.snow, gate).rotation.x = s * 0.5;
  }
  box(4.7, 0.18, 0.2, 0, 3.52, 0, M.roof, gate);
  root.add(gate);

  // ── 灯笼
  const lanterns: THREE.Group[] = [];
  const lanternGeo = new THREE.SphereGeometry(0.27, 16, 10).scale(1, 0.82, 1);
  const lanternMat = canvasMaterial(256, 64, (c) => {
    const gr = c.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, '#8d0d08'); gr.addColorStop(0.5, '#ff4a22'); gr.addColorStop(1, '#8d0d08');
    c.fillStyle = gr; c.fillRect(0, 0, 256, 64);
    c.fillStyle = 'rgba(70,0,0,.55)'; for (let i = 0; i < 256; i += 16) c.fillRect(i, 0, 2, 64);
  }, 1.7);
  const lantern = (x: number, y: number, z: number, light: boolean) => {
    const o = new THREE.Group();
    o.position.set(x, y, z);
    const ball = new THREE.Mesh(lanternGeo, lanternMat); ball.position.y = -0.45; o.add(ball);
    const gold = lambert(0xc9973a);
    for (const dy of [-0.22, -0.68]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 10), gold); c.position.y = dy; o.add(c); }
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.22, 4), M.bark); cord.position.y = -0.1; o.add(cord);
    const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.05, 0.3, 6), glow(0.75, 0.09, 0.03)); tassel.position.y = -0.85; o.add(tassel);
    if (light) { const l = new THREE.PointLight(0xff5a2a, 5, 9, 1.8); l.position.y = -0.5; l.position.z = 0.4; o.add(l); }
    root.add(o); lanterns.push(o);
  };
  lantern(-2.15, 2.95, -8.35, true); lantern(2.15, 2.95, -8.35, true);
  lantern(-6.6, 2.75, -4.5, false); lantern(-6.6, 2.75, -0.6, true);
  const warm = new THREE.PointLight(0xffa04a, 14, 14, 1.7);
  warm.position.set(-0.5, 2.6, 7.6); root.add(warm);

  // ── 挂鞭炮的竹竿
  for (const x of [3.5, 6.9]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 2.8, 7), M.bamboo);
    p.position.set(x, 1.4, -3.4); p.castShadow = true; root.add(p);
  }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 3.9, 7).rotateZ(Math.PI / 2), M.bamboo);
  bar.position.set(5.2, 2.64, -3.4); bar.castShadow = true; root.add(bar);

  // ── 光秃秃的枣树，枝上积雪
  const branch = (from: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, depth: number) => {
    const to = from.clone().addScaledVector(dir, len);
    const b = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.66, r, len, 6), M.bark);
    b.position.copy(from).lerp(to, 0.5); b.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    b.castShadow = depth > 1; root.add(b);
    if (depth <= 0) return;
    for (let i = 0; i < 3; i++) branch(to, dir.clone().add(new THREE.Vector3(range(-0.8, 0.8), range(-0.05, 0.5), range(-0.8, 0.8))).normalize(), len * range(0.6, 0.8), r * 0.62, depth - 1);
  };
  branch(new THREE.Vector3(7.6, 0, -6.2), new THREE.Vector3(-0.08, 1, 0.04).normalize(), 1.7, 0.15, 4);

  // ── 雪人与雪堆
  const ball = (r: number, x: number, y: number, z: number, m: THREE.Material = M.snow) => {
    const b = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; root.add(b); return b;
  };
  ball(0.55, -4.9, 0.42, -6.2); ball(0.36, -4.9, 1.16, -6.2);
  for (const s of [-1, 1]) ball(0.035, -4.77 + s * 0.12, 1.24, -5.87, M.bark);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.28, 7).rotateX(Math.PI / 2), lambert(0xe0702a)); nose.position.set(-4.76, 1.14, -5.76); root.add(nose);
  box(0.46, 0.09, 0.46, -4.9, 1.0, -6.2, M.red); box(0.1, 0.42, 0.06, -4.66, 0.82, -5.74, M.red);
  for (const [x, z, s] of [[9, -8, 1.1], [-3.2, -8.5, 0.7], [9.3, -1.5, 0.8], [3.4, -8.6, 0.6]] as const) ball(s, x, -s * 0.4, z);

  // ── 墙外：村庄、远山
  const far = new THREE.MeshLambertMaterial({ color: 0x252b3b }), farRoof = new THREE.MeshLambertMaterial({ color: 0x8794ad });
  const lit = glow(1.5, 0.8, 0.28);
  for (let i = 0; i < 30; i++) {
    const a = range(-1.25, 1.25), d = range(28, 70), x = Math.sin(a) * d, z = -Math.cos(a) * d - 4, w = range(5, 9), h = range(2.6, 4);
    const o = new THREE.Group(); o.position.set(x, -0.3, z); o.rotation.y = range(-0.4, 0.4);
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 4), far); b.position.y = h / 2;
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 3.1, 1.7, 4, 1).rotateY(Math.PI / 4).scale(w / 4.1, 1, 1.1), farRoof); r.position.y = h + 0.8;
    o.add(b, r);
    for (let j = -1; j <= 1; j++) if (rand() < 0.65) { const q = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.9), lit); q.position.set(j * w * 0.29, h * 0.55, 2.02); o.add(q); }
    root.add(o);
  }
  for (const [d, h, c] of [[150, 26, 0x0d1428], [115, 15, 0x111a30]] as const) {
    const pts: number[] = [], idx: number[] = [], n = 90;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2, y = h * (0.45 + 0.3 * Math.sin(a * 5 + d) + 0.18 * Math.sin(a * 13 + d * 2) + rand() * 0.06);
      pts.push(Math.cos(a) * d, -3, Math.sin(a) * d, Math.cos(a) * d, y, Math.sin(a) * d);
      if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); mg.setIndex(idx);
    root.add(new THREE.Mesh(mg, new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })));
  }

  // ── 天空、星星、月亮
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 d;
      float h(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7))) * 43758.5453); }
      void main(){ vec3 n = normalize(d); float y = max(n.y, 0.0);
        vec3 c = mix(vec3(0.022,0.032,0.075), vec3(0.003,0.006,0.02), pow(y, 0.5));
        c += vec3(0.05,0.022,0.012) * exp(-y * 9.0);
        vec3 q = n * 150.0, i = floor(q); float s = h(i);
        if (s > 0.9965) c += smoothstep(0.42, 0.0, length(fract(q) - 0.5)) * (0.25 + 0.6 * h(i + 3.0)) * smoothstep(0.03, 0.25, y);
        gl_FragColor = vec4(c, 1.0); }`,
  }));
  sky.renderOrder = -1; root.add(sky);
  const moon = new THREE.Mesh(new THREE.SphereGeometry(5, 24, 16), glow(1.1, 1.05, 0.9)); moon.position.set(150, 135, -210); root.add(moon);

  root.add(new THREE.HemisphereLight(0x5a70b0, 0x2b3350, 0.85));
  const moonLight = new THREE.DirectionalLight(0x9db8ff, 0.75);
  moonLight.position.set(9, 14, -8);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(2048, 2048);
  Object.assign(moonLight.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 45 });
  moonLight.shadow.bias = -0.0006; moonLight.shadow.normalBias = 0.03;
  root.add(moonLight);

  // ── 飘雪
  const n = 700, sp = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) sp.set([range(-14, 14), range(0, 12), range(-16, 10)], i * 3);
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const snow = new THREE.Points(sg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { t: { value: 0 } },
    vertexShader: `uniform float t; varying float a; void main(){ vec3 p = position;
      p.y = mod(p.y - t * (0.45 + fract(position.x * 7.3) * 0.35), 12.0);
      p.x += sin(t * 0.7 + position.z * 3.0) * 0.3; p.z += cos(t * 0.5 + position.x * 3.0) * 0.3;
      vec4 v = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * v;
      gl_PointSize = clamp(26.0 / -v.z, 1.5, 9.0); a = smoothstep(0.6, 2.5, -v.z) * 0.42; }`,
    fragmentShader: 'varying float a; void main(){ gl_FragColor = vec4(0.62,0.7,0.88, a * smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5))); }',
  }));
  snow.frustumCulled = false; root.add(snow);

  return {
    root, ground, moonLight,
    update(t: number) {
      (snow.material as THREE.ShaderMaterial).uniforms.t!.value = t;
      lanterns.forEach((l, i) => { l.rotation.z = Math.sin(t * 0.9 + i * 1.7) * 0.05; l.rotation.x = Math.sin(t * 0.7 + i) * 0.03; });
    },
  };
}
