import * as THREE from 'three';
import { rand } from '../core/random';
import { GRAVITY, WIND } from '../sim/ballistics';
import { LIGHTS, type LightPool } from './LightPool';

type P3 = { x: number; y: number; z: number };
type RGB = readonly [number, number, number];
const STRIDE = 20, ALONG = 64, TAIL = 20;
const NAMES = ['aPos', 'aVel', 'aCol', 'aMisc', 'aMore'];

/** 可以无缝平铺的分形噪声，两个通道互不相关。烟的疙瘩、纤维、侵蚀的边缘都从这里取 */
function noiseTexture(N = 256) {
  const out = new Float32Array(N * N * 2);
  for (let ch = 0; ch < 2; ch++) for (let o = 0, f = 4, a = 0.5; o < 6; o++, f *= 2, a *= 0.55) {
    const g = Float32Array.from({ length: f * f }, () => Math.random());
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = (x / N) * f, v = (y / N) * f, i = u | 0, j = v | 0, p = u - i, q = v - j, e = p * p * (3 - 2 * p), h = q * q * (3 - 2 * q), i1 = (i + 1) % f, j1 = (j + 1) % f;
      out[(y * N + x) * 2 + ch]! += a * ((g[j * f + i]! * (1 - e) + g[j * f + i1]! * e) * (1 - h) + (g[j1 * f + i]! * (1 - e) + g[j1 * f + i1]! * e) * h);
    }
  }
  const d = new Uint8Array(N * N * 4);
  for (let ch = 0; ch < 2; ch++) {
    let lo = 9, hi = -9;
    for (let i = ch; i < out.length; i += 2) { lo = Math.min(lo, out[i]!); hi = Math.max(hi, out[i]!); }
    for (let i = 0; i < N * N; i++) d[i * 4 + ch] = ((out[i * 2 + ch]! - lo) / (hi - lo)) * 255;
  }
  const t = new THREE.DataTexture(d, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
/** 与 ballistics 一致的弹道 */
const PATH = /* glsl */ `
  vec3 at(float s) {
    float k = aMisc.y; vec3 a = vec3(k * ${WIND.x.toFixed(3)}, ${GRAVITY.toFixed(3)}, k * ${WIND.z.toFixed(3)}) * aMisc.z / k;
    return aPos.xyz + a * s + (aVel.xyz - a) * (1.0 - exp(-k * s)) / k;
  }`;

/**
 * 烟自己不发光：刚喷出时被身边的星火照亮，hold 秒左右就暗下去，颜色也随着散开变灰；
 * 之后只有附近又有闪光时才重新亮一下。hold 为 0 是白天那种浓彩烟，颜色一直留着
 */
const LIT = /* glsl */ `
  uniform vec3 uLampP[${LIGHTS}], uLampC[${LIGHTS}];
  vec3 lit(vec3 dye, vec3 p, float old, float hold) {
    if (hold <= 0.0) return dye * (0.42 + 0.8 * exp(-old * 0.6));
    float e = exp(-old / hold), grey = dot(dye, vec3(0.3, 0.5, 0.2));
    vec3 c = mix(vec3(grey * 0.75) + vec3(0.03, 0.035, 0.05), dye, 0.42 + 0.58 * e), lamp = vec3(0.0);
    for (int i = 0; i < ${LIGHTS}; i++) { vec3 d = uLampP[i] - p; lamp += uLampC[i] / (5.0 + dot(d, d)); }
    lamp *= 0.35;
    return c * (0.1 + 1.1 * e + 0.6 * lamp / (1.0 + lamp));
  }`;

/** 环形实例缓冲：只上传新写入的一段，只画用到过的数量 */
class Ring {
  readonly data: Float32Array;
  private buffer: THREE.InstancedInterleavedBuffer;
  private head = 0;
  private from = 0;
  private count = 0;
  constructor(readonly g: THREE.InstancedBufferGeometry, readonly n: number) {
    this.data = new Float32Array(n * STRIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
    NAMES.forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    g.instanceCount = 0;
  }
  push(v: number[]) {
    this.data.set(v, this.head * STRIDE);
    this.g.instanceCount = Math.max(this.g.instanceCount, this.head + 1);
    this.head = (this.head + 1) % this.n;
    this.count = Math.min(this.count + 1, this.n);
  }
  upload() {
    if (!this.count) return;
    this.buffer.clearUpdateRanges();
    const first = Math.min(this.count, this.n - this.from);
    this.buffer.addUpdateRange(this.from * STRIDE, first * STRIDE);
    if (this.count > first) this.buffer.addUpdateRange(0, (this.count - first) * STRIDE);
    this.buffer.needsUpdate = true;
    this.from = this.head; this.count = 0;
  }
}

/** 烟留在原处后随风飘、下沉，被同一片气流揉弯；相邻的烟丝弯得一致 */
const DRIFT = /* glsl */ `
  vec3 drift(vec3 p, float old) {
    vec3 q = p * 0.55;
    vec3 curl = vec3(sin(q.y * 1.7 + q.z) + 0.5 * sin(q.y * 4.1 + q.x), sin(q.x * 1.5 - q.z * 1.1) + 0.5 * sin(q.x * 3.7 + q.z), cos(q.x * 1.3 + q.y));
    return vec3(${WIND.x.toFixed(3)}, 0.0, ${WIND.z.toFixed(3)}) * 0.8 * old + vec3(0.0, -0.1, 0.0) * old + curl * 0.13 * pow(old, 0.85);
  }`;

/**
 * 彩色烟丝：每颗小星各拖一根细烟（弹道公式与 ballistics 一致），根部是一团团翻滚的浓烟。
 * 细丝随时间变粗、变淡，互相融成一片柔和的烟。
 */
export class PlumeSystem {
  readonly mesh = new THREE.Group();
  private threads: Ring;
  private puffs: Ring;
  private tails: Ring;
  private uniforms = { uTime: { value: 0 }, uPixel: { value: 0.0015 }, uNoise: { value: noiseTexture() }, uLampP: { value: [] as THREE.Vector3[] }, uLampC: { value: [] as THREE.Vector3[] } };
  time = 0;
  /** 最后一缕消散的时间，之后整个不画 */
  private until = -1;

  constructor(lights: LightPool) {
    this.uniforms.uLampP.value = lights.positions; this.uniforms.uLampC.value = lights.colors;
    const strip = new THREE.PlaneGeometry(1, 2, ALONG, 1).translate(0.5, 0, 0), g = new THREE.InstancedBufferGeometry();
    g.index = strip.index; g.setAttribute('position', strip.attributes.position!);
    this.threads = new Ring(g, 12000);
    const thread = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 aPos, aVel, aCol, aMisc, aMore; // 位置+出生, 速度+燃烧时长, 颜色+寿命, 初始粗细/阻力/重力倍率/随机, 变粗快慢/打弯/疙瘩
        uniform float uTime, uPixel;
        varying vec4 vC; varying float vY, vL, vW, vF;
        ${DRIFT}
        ${PATH}
        ${LIT}
        // 热气把细烟拧弯：近处的弯得像，各根又略有不同
        vec3 kink(vec3 p, float old) {
          vec3 q = p * 1.15 + aMisc.w * 5.0;
          return (vec3(sin(q.y * 1.9 + q.z * 0.7), sin(q.x * 1.7 + q.z), cos(q.y * 1.5 - q.x * 0.8)) + 0.28 * vec3(sin(q.y * 2.9 + q.x), cos(q.x * 2.7 - q.y), sin(q.y * 2.5 + q.z))) * 0.12 * aMore.y * min(1.4, sqrt(old));
        }
        void main() {
          float age = uTime - aPos.w, life = aCol.w, burn = aVel.w;
          if (age <= 0.0 || age > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float now = min(age, burn), s = position.x * now, old = age - s;
          vec3 p = at(s), q = at(s + 0.05);
          vec4 v = viewMatrix * vec4(p + drift(p, old) + kink(p, old), 1.0), w = viewMatrix * vec4(q + drift(q, old) + kink(q, old), 1.0);
          vec2 t = w.xy / -w.z - v.xy / -v.z;
          vec2 side = normalize(vec2(-t.y, t.x) + vec2(1e-6, 0.0));
          // 越老越粗越淡；远处不足一个像素时保持宽度、降低浓度，免得闪烁
          float real = aMisc.x * (1.0 + aMore.x * (1.9 * sqrt(old) + 0.9 * old)), wide = max(real, uPixel * -v.z);
          v.xy += side * position.y * wide * 1.45;
          gl_Position = projectionMatrix * v;
          float f = age / life, u = s / burn;
          float a = 0.62 * (real / wide) * pow(aMisc.x / real, 0.62);
          a *= smoothstep(0.03, 0.34, u) * smoothstep(0.0, 0.05, old) * (1.0 - smoothstep(aMore.w > 0.0 ? 0.08 : 0.35, 1.0, f)) * (1.0 - 0.6 * u * u) * (1.0 - smoothstep(0.78, 1.0, u) * smoothstep(0.0, 0.5, age - burn)); // 星灭后末端收尖
          // 刚烧出来的一段被星火照得发亮，之后只剩染料本身的颜色
          float glow = exp(-old * 5.0) * step(age, burn + 0.6);
          vC = vec4(lit(aCol.rgb, p, old, aMore.w) + (aCol.rgb + 0.1) * glow * 0.9, a * (1.0 + 0.5 * aMore.z));
          vF = f; vY = position.y; vL = aMore.z; vW = length(aVel.xyz) * (1.0 - exp(-aMisc.y * s)) / aMisc.y / (aMisc.x * (1.0 + 4.0 * aMore.x)) * 0.08 * (1.0 + 0.7 * pow(aMore.z, 6.0)) + aMisc.w * 7.0;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        varying vec4 vC; varying float vY, vL, vW, vF;
        void main() {
          // 先把横向坐标搅乱，边缘才是被风扯碎的，不是一根光滑的管子；疙瘩按烟自己的粗细来，纤维顺着烟拉长
          if (vC.a < 0.006 || abs(vY) > 0.98) discard;
          vec2 m = vec2(vW, vY * 0.2);
          vec2 stir = texture2D(uNoise, m * 0.55 + 0.31).rg - 0.5;
          float fibre = texture2D(uNoise, vec2(vW * 0.45 + stir.x * 0.1, vY * 0.3 + stir.y * 0.25)).r, lump = texture2D(uNoise, m * 1.15 + stir * 0.3).g;
          float n = clamp((mix(fibre, lump, 0.35 + 0.65 * vL) - 0.5) * 1.7 + 0.5, 0.0, 1.0), y = vY * (1.0 + 0.5 * vF * stir.x) + stir.y * (mix(1.2, 0.35, vL) + 2.2 * vF);
          n = mix(n, 0.55, smoothstep(0.05, 0.6, vF) * 0.35); // 疙瘩会慢慢化开，连成一缕，不会断成碎屑
          float body = 1.0 - y * y + (n - 0.55) * mix(1.5, 0.9, vF) - vF * 0.25;
          float a = vC.a * 1.25 * smoothstep(0.0, mix(1.25, 0.85, vL) + vF * 1.3, body) * smoothstep(1.0, 0.55, abs(vY)) * (0.5 + n);
          if (a < 0.004) discard;
          // 一侧受光一侧背光，凹处更暗，看得出是一卷有厚度的烟
          float shade = mix(0.65 + 0.65 * n, 0.3 + 1.05 * n + 0.25 * vY, vL);
          gl_FragColor = vec4(vC.rgb * shade, min(a, 0.95));
        }`,
    });
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); quad.setIndex([0, 1, 2, 0, 2, 3]);
    this.puffs = new Ring(quad, 6000);
    const puff = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 aPos, aVel, aCol, aMisc, aMore; // 位置+出生, 受光方向+寿命, 颜色+浓度, 初始大小/最终大小/蓬松程度/随机
        uniform float uTime;
        varying vec2 vUv; varying vec3 vCol, vLight; varying float vA, vF, vSeed, vSoft;
        ${DRIFT}
        ${LIT}
        void main() {
          float age = uTime - aPos.w, life = aVel.w, f = age / life;
          if (age <= 0.0 || f >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec3 p = aPos.xyz + aMore.xyz * (1.0 - exp(-1.3 * age)) / 1.3;
          vec4 v = viewMatrix * vec4(p + drift(aPos.xyz, age), 1.0);
          float size = mix(aMisc.x, aMisc.y, 1.0 - exp(-2.2 * age)) * (1.0 + 0.1 * age);
          v.xy += position.xy * size;
          gl_Position = projectionMatrix * v;
          vUv = position.xy; vSeed = aMisc.w * 57.0; vF = f; vSoft = aMisc.z;
          vLight = normalize((viewMatrix * vec4(aVel.xyz, 0.0)).xyz * vec3(1.0, 1.0, 0.3) + vec3(0.0, 0.25, 0.45));
          vCol = lit(aCol.rgb, p, age, aMore.w) * 1.25;
          vA = aCol.a * smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(aMore.w > 0.0 ? 0.12 : 0.4, 1.0, f));
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        varying vec2 vUv; varying vec3 vCol, vLight; varying float vA, vF, vSeed, vSoft;
        void main() {
          float d = length(vUv);
          if (d > 1.0) discard;
          // 先搅一下再取样，才有翻卷的样子；朝光那边只比大块的起伏
          vec2 w = texture2D(uNoise, vUv * 0.13 + vSeed * 0.37).rg - 0.5, q = vUv * 0.24 + vSeed + w * 0.16 + vF * 0.03;
          float big = texture2D(uNoise, q).r, fine = texture2D(uNoise, vUv * 0.62 - vSeed + w * 0.3).g, b = big * 0.68 + fine * 0.32;
          float toward = texture2D(uNoise, q + vLight.xy * 0.053).r * 0.68 + 0.16 + (fine - 0.5) * 0.1, soft = clamp(vSoft + vF * 0.6, 0.0, 1.0);
          // 越老的地方被吃掉得越多，边缘是碎的，不是一圈羽化
          float body = 1.0 - d * d + (b - 0.55) * 2.1 - vF * 0.35;
          float a = smoothstep(0.1, mix(0.42, 1.05, soft), body) * smoothstep(1.0, 0.7, d) * vA;
          if (a < 0.004) discard;
          vec3 nor = normalize(vec3(vUv * 1.1, sqrt(max(0.05, 1.0 - d * d))));
          // 朝光那边更厚就挡住光：疙瘩的背光面自然变暗
          float self = clamp(0.5 + (b - toward) * 3.4, 0.0, 1.0), lamb = 0.35 + 0.65 * max(0.0, dot(nor, vLight));
          gl_FragColor = vec4(vCol * mix(lamb * (0.4 + 1.1 * self), 0.45 + 0.75 * self, soft * 0.6), a);
        }`,
    });
    const band = new THREE.PlaneGeometry(1, 2, TAIL, 1).translate(0.5, 0, 0), h = new THREE.InstancedBufferGeometry();
    h.index = band.index; h.setAttribute('position', band.attributes.position!);
    this.tails = new Ring(h, 4000);
    const fire = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 aPos, aVel, aCol, aMisc, aMore; // 位置+出生, 速度+燃烧时长, 颜色+火屑能亮多久, 粗细/阻力/重力倍率/随机, 散开快慢/下坠/疏密
        uniform float uTime, uPixel;
        varying vec3 vCol; varying float vY, vS, vOld, vKeep, vWide, vDim, vSeed, vMany;
        ${PATH}
        void main() {
          float age = uTime - aPos.w, keep = aCol.w, burn = aVel.w;
          if (age <= 0.0 || age > burn + keep) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float now = min(age, burn), s = mix(max(0.0, age - keep), now, position.x), old = age - s;
          vec3 p = at(s), q = at(s + 0.02);
          p.y -= aMore.y * old * old; q.y -= aMore.y * old * old;
          p += vec3(${WIND.x.toFixed(3)}, 0.0, ${WIND.z.toFixed(3)}) * old * 0.6; q += vec3(${WIND.x.toFixed(3)}, 0.0, ${WIND.z.toFixed(3)}) * old * 0.6;
          vec4 v = viewMatrix * vec4(p, 1.0), w = viewMatrix * vec4(q, 1.0);
          if (v.z > -0.1) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec2 t = w.xy / -w.z - v.xy / -v.z, side = normalize(vec2(-t.y, t.x) + vec2(1e-6, 0.0));
          float real = aMisc.x * (0.35 + aMore.x * old), px = uPixel * -v.z, wide = max(real, px * 1.5);
          v.xy += side * position.y * wide;
          gl_Position = projectionMatrix * v;
          vCol = aCol.rgb; vY = position.y; vS = s * length(aVel.xyz) * 0.6; vOld = old; vKeep = keep; vWide = wide; vDim = real / wide; vSeed = aMisc.w * 97.0; vMany = aMore.z;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol; varying float vY, vS, vOld, vKeep, vWide, vDim, vSeed, vMany;
        vec3 h3(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
        // 一层火屑：每格一粒，位置、大小、亮度、熄灭时间都不同，亮的很少，暗的很多
        vec3 dust(vec2 m, float cell, float seed) {
          vec2 g = m / vec2(cell * 1.5, cell), i = floor(g), f = fract(g) - 0.5;
          vec3 r = h3(i + seed), k = h3(i * 1.7 + seed + 41.0);
          float dies = vKeep * (0.18 + 0.82 * k.x * k.x), live = clamp(1.0 - vOld / dies, 0.0, 1.0);
          if (live <= 0.0 || k.y > vMany) return vec3(0.0);
          vec2 fw = fwidth(g), rad = max(vec2(0.05, 0.05) + 0.14 * r.z * r.z, fw * 0.75);
          vec2 e = (f - (r.xy - 0.5) * 0.6) / rad;
          float spot = exp(-dot(e, e)) * min(1.0, (0.08 + 0.14 * r.z * r.z) * 1.6 / max(rad.x, rad.y));
          float lum = 0.35 + 5.5 * pow(k.z, 7.0);
          vec3 hot = mix(vCol * vec3(0.75, 0.38, 0.25), mix(vCol, vec3(dot(vCol, vec3(0.5))), 0.35), live * live);
          return hot * spot * lum * sqrt(live);
        }
        void main() {
          vec2 m = vec2(vS, vY * vWide);
          float across = exp(-vY * vY * 2.6) * (1.0 - vY * vY);
          vec3 c = dust(m, 0.1, vSeed) + dust(m + 7.3, 0.055, vSeed + 13.0) * 0.8;
          // 紧跟着星的一小段是连着的火焰
          float core = exp(-vY * vY * 7.0) * exp(-vOld * 11.0);
          c = c * (0.35 + across) * 1.5 + (vCol * 0.9 + 0.25) * core * 0.8;
          c *= vDim * smoothstep(1.0, 0.85, abs(vY));
          if (max(c.r, max(c.g, c.b)) < 0.003) discard;
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    const a = new THREE.Mesh(quad, puff), b = new THREE.Mesh(g, thread), c = new THREE.Mesh(h, fire);
    a.renderOrder = 4; b.renderOrder = 4.5; c.renderOrder = 9;
    a.frustumCulled = b.frustumCulled = c.frustumCulled = false;
    this.mesh.add(a, b, c); this.mesh.visible = false;
  }

  /** 一颗星拖的细烟。grow 变粗快慢，kink 打弯多少，lump 0 顺滑的纤维 … 1 一节一节的疙瘩，hold 见 LIT */
  thread(p: P3, vx: number, vy: number, vz: number, burn: number, c: RGB, width: number, drag: number, grav: number, life: number, delay = 0, { grow = 1, kink = 0, lump = 0, hold = 0.8 } = {}) {
    this.threads.push([p.x, p.y, p.z, this.time + delay, vx, vy, vz, burn, c[0], c[1], c[2], life, width, drag, grav, rand(), grow, kink, lump, hold]);
    this.until = Math.max(this.until, this.time + delay + life);
  }
  /** 一坨浓烟；light 指向照亮它的方向，soft 0 结实 1 蓬松，move 是刚喷出来时的速度 */
  puff(p: P3, light: RGB, c: RGB, alpha: number, from: number, to: number, soft: number, life: number, delay = 0, move: RGB = [0, 0, 0], hold = 0.9) {
    this.puffs.push([p.x, p.y, p.z, this.time + delay, light[0], light[1], light[2], life, c[0], c[1], c[2], alpha, from, to, soft, rand(), move[0], move[1], move[2], hold]);
    this.until = Math.max(this.until, this.time + delay + life);
  }
  /** 星后面那条由成千上万粒碎火屑组成的尾巴；keep 火屑亮多久，many 疏密 0–1 */
  tail(p: P3, vx: number, vy: number, vz: number, burn: number, c: RGB, width: number, drag: number, grav: number, keep: number, { delay = 0, spread = 1, sag = 0.35, many = 1 } = {}) {
    this.tails.push([p.x, p.y, p.z, this.time + delay, vx, vy, vz, burn, c[0], c[1], c[2], keep, width, drag, grav, rand(), spread, sag, many, 0]);
    this.until = Math.max(this.until, this.time + delay + burn + keep);
  }
  update(time: number, camera: THREE.PerspectiveCamera, heightPx: number) {
    this.time = time; this.uniforms.uTime.value = time;
    this.uniforms.uPixel.value = (1.5 * Math.tan((camera.fov * Math.PI) / 360)) / heightPx;
    this.mesh.visible = time < this.until;
    this.threads.upload(); this.puffs.upload(); this.tails.upload();
  }
}
