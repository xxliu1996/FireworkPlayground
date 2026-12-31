import * as THREE from 'three';
import { rand } from '../core/random';
import { GRAVITY, WIND } from '../sim/ballistics';

type P3 = { x: number; y: number; z: number };
type RGB = readonly [number, number, number];
const STRIDE = 16, ALONG = 14;
const NAMES = ['aPos', 'aVel', 'aCol', 'aMisc'];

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
  private uniforms = { uTime: { value: 0 }, uPixel: { value: 0.0015 } };
  time = 0;
  /** 最后一缕消散的时间，之后整个不画 */
  private until = -1;

  constructor() {
    const strip = new THREE.PlaneGeometry(1, 2, ALONG, 1).translate(0.5, 0, 0), g = new THREE.InstancedBufferGeometry();
    g.index = strip.index; g.setAttribute('position', strip.attributes.position!);
    this.threads = new Ring(g, 12000);
    const thread = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 aPos, aVel, aCol, aMisc; // 位置+出生, 速度+燃烧时长, 颜色+寿命, 初始粗细/阻力/重力倍率/随机
        uniform float uTime, uPixel;
        varying vec4 vC; varying float vY, vS;
        ${DRIFT}
        vec3 at(float s) {
          float k = aMisc.y; vec3 a = vec3(k * ${WIND.x.toFixed(3)}, ${GRAVITY.toFixed(3)}, k * ${WIND.z.toFixed(3)}) * aMisc.z / k;
          return aPos.xyz + a * s + (aVel.xyz - a) * (1.0 - exp(-k * s)) / k;
        }
        void main() {
          float age = uTime - aPos.w, life = aCol.w, burn = aVel.w;
          if (age <= 0.0 || age > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float now = min(age, burn), s = position.x * now, old = age - s;
          vec3 p = at(s), q = at(s + 0.03);
          vec4 v = viewMatrix * vec4(p + drift(p, old), 1.0), w = viewMatrix * vec4(q + drift(q, old), 1.0);
          vec2 t = w.xy / -w.z - v.xy / -v.z;
          vec2 side = normalize(vec2(-t.y, t.x) + vec2(1e-6, 0.0));
          // 越老越粗越淡；远处不足一个像素时保持宽度、降低浓度，免得闪烁
          float real = aMisc.x * (1.0 + 1.9 * sqrt(old) + 0.9 * old), wide = max(real, uPixel * -v.z);
          v.xy += side * position.y * wide;
          gl_Position = projectionMatrix * v;
          float f = age / life, u = s / burn;
          float a = 0.62 * (real / wide) * pow(aMisc.x / real, 0.62);
          a *= smoothstep(0.03, 0.34, u) * smoothstep(0.0, 0.05, old) * (1.0 - smoothstep(0.35, 1.0, f)) * (1.0 - 0.6 * u * u);
          // 刚烧出来的一段被星火照得发亮，之后只剩染料本身的颜色
          float glow = exp(-old * 5.0) * step(age, burn + 0.6);
          float lit = 0.5 + 0.75 * exp(-old * 0.5);
          vC = vec4(aCol.rgb * lit + (aCol.rgb * 0.8 + 0.25) * glow * 0.9, a);
          vY = position.y; vS = s * 9.0 + aMisc.w * 91.0;
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vC; varying float vY, vS;
        void main() {
          // 断断续续的颗粒感：星是一粒粒掉着药渣烧的
          float grain = 0.72 + 0.28 * sin(vS * 3.1) * sin(vS * 1.3 + 2.0) + 0.2 * sin(vS * 0.37);
          float a = vC.a * exp(-vY * vY * 3.2) * grain;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vC.rgb, a);
        }`,
    });
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); quad.setIndex([0, 1, 2, 0, 2, 3]);
    this.puffs = new Ring(quad, 6000);
    const puff = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 aPos, aVel, aCol, aMisc; // 位置+出生, 受光方向+寿命, 颜色+浓度, 初始大小/最终大小/蓬松程度/随机
        uniform float uTime;
        varying vec2 vUv; varying vec3 vCol, vLight; varying float vA, vF, vSeed, vSoft;
        ${DRIFT}
        void main() {
          float age = uTime - aPos.w, life = aVel.w, f = age / life;
          if (age <= 0.0 || f >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec4 v = viewMatrix * vec4(aPos.xyz + drift(aPos.xyz, age), 1.0);
          float size = mix(aMisc.x, aMisc.y, 1.0 - exp(-2.2 * age)) * (1.0 + 0.1 * age);
          v.xy += position.xy * size;
          gl_Position = projectionMatrix * v;
          vUv = position.xy; vSeed = aMisc.w * 57.0; vF = f; vSoft = aMisc.z;
          vLight = normalize((viewMatrix * vec4(aVel.xyz, 0.0)).xyz * vec3(1.0, 1.0, 0.3) + vec3(0.0, 0.25, 0.45));
          vCol = aCol.rgb * (0.62 + 0.9 * exp(-age * 0.6));
          vA = aCol.a * smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(0.4, 1.0, f));
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vCol, vLight; varying float vA, vF, vSeed, vSoft;
        float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          float d = length(vUv);
          if (d > 1.0) discard;
          // 当成一个凹凸不平的球来打光，像菜花一样一坨一坨的
          float b = n(vUv * 2.6 + vSeed) * 0.62 + n(vUv * 6.0 - vSeed) * 0.38;
          float r = d + (b - 0.5) * 0.55, soft = clamp(vSoft + vF * 0.9, 0.0, 1.0);
          float a = smoothstep(1.0, mix(0.72, 0.05, soft), r) * smoothstep(1.0, 0.85, d) * vA;
          if (a < 0.004) discard;
          vec3 nor = normalize(vec3(vUv * 1.1 + (b - 0.5) * 0.9, sqrt(max(0.05, 1.0 - d * d))));
          float lamb = 0.42 + 0.7 * max(0.0, dot(nor, vLight));
          gl_FragColor = vec4(vCol * mix(lamb * (0.62 + 0.75 * b), 0.8, soft * 0.7), a);
        }`,
    });
    const a = new THREE.Mesh(quad, puff), b = new THREE.Mesh(g, thread);
    a.renderOrder = 4; b.renderOrder = 4.5;
    a.frustumCulled = b.frustumCulled = false;
    this.mesh.add(a, b); this.mesh.visible = false;
  }

  /** 一颗星拖的细烟 */
  thread(p: P3, vx: number, vy: number, vz: number, burn: number, c: RGB, width: number, drag: number, grav: number, life: number, delay = 0) {
    this.threads.push([p.x, p.y, p.z, this.time + delay, vx, vy, vz, burn, c[0], c[1], c[2], life, width, drag, grav, rand()]);
    this.until = Math.max(this.until, this.time + delay + life);
  }
  /** 一坨浓烟；light 指向照亮它的方向，soft 0 结实 1 蓬松 */
  puff(p: P3, light: RGB, c: RGB, alpha: number, from: number, to: number, soft: number, life: number, delay = 0) {
    this.puffs.push([p.x, p.y, p.z, this.time + delay, light[0], light[1], light[2], life, c[0], c[1], c[2], alpha, from, to, soft, rand()]);
    this.until = Math.max(this.until, this.time + delay + life);
  }
  update(time: number, camera: THREE.PerspectiveCamera, heightPx: number) {
    this.time = time; this.uniforms.uTime.value = time;
    this.uniforms.uPixel.value = (1.5 * Math.tan((camera.fov * Math.PI) / 360)) / heightPx;
    this.mesh.visible = time < this.until;
    this.threads.upload(); this.puffs.upload();
  }
}
