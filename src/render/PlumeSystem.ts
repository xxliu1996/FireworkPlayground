import * as THREE from 'three';
import { rand } from '../core/random';
import { GRAVITY, WIND } from '../sim/ballistics';

type P3 = { x: number; y: number; z: number };
const N = 420, STRIDE = 16, ALONG = 44;

function noiseTexture() {
  const d = new Uint8Array(128 * 128);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 256;
  const t = new THREE.DataTexture(d, 128, 128, THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

/**
 * 彩色烟丝：一颗星炸成几十个小火点扇形散开，各拖一根染色的烟。
 * 每束只用一条朝向镜头的带子，沿轨迹弯曲（公式与 ballistics 一致），细丝在片元里画。
 */
export class PlumeSystem {
  readonly mesh: THREE.Mesh;
  private data = new Float32Array(N * STRIDE);
  private buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
  private material: THREE.ShaderMaterial;
  private head = 0;
  time = 0;
  /** 最后一束消散的时间，之后整个不画 */
  private until = -1;

  constructor() {
    const plane = new THREE.PlaneGeometry(1, 2, ALONG, 2).translate(0.5, 0, 0), g = new THREE.InstancedBufferGeometry();
    g.index = plane.index; g.setAttribute('position', plane.attributes.position!);
    ['aPos', 'aVel', 'aCol', 'aMisc'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < N; i++) this.data[i * STRIDE + 3] = -1e6;
    g.instanceCount = N;
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uNoise: { value: noiseTexture() } },
      vertexShader: /* glsl */ `
        attribute vec4 aPos, aVel, aCol, aMisc; // 位置+出生, 速度+燃烧时长, 颜色+寿命, 散开速度/阻力/重力倍率/随机
        uniform float uTime;
        varying vec2 vUv; varying vec3 vCol; varying float vAge, vLife, vBurn, vSeed, vWide;
        vec3 at(float s) {
          float k = aMisc.y; vec3 a = vec3(k * ${WIND.x.toFixed(3)}, ${GRAVITY.toFixed(3)}, k * ${WIND.z.toFixed(3)}) * aMisc.z / k;
          return aPos.xyz + a * s + (aVel.xyz - a) * (1.0 - exp(-k * s)) / k;
        }
        void main() {
          float age = uTime - aPos.w;
          vUv = position.xy; vCol = aCol.rgb; vAge = age; vLife = aCol.w; vBurn = aVel.w; vSeed = aMisc.w;
          if (age < 0.0 || age > aCol.w) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float s = position.x * min(age, aVel.w), old = age - s, k = aMisc.y;
          vec3 p = at(s), q = at(s + 0.04);
          // 烟留在原处，慢慢随风飘、往下沉、起一点波浪
          vec3 drift = vec3(${WIND.x.toFixed(3)} * 0.9, -0.16, ${WIND.z.toFixed(3)}) * old + 0.12 * old * vec3(sin(s * 5.0 + vSeed * 40.0), cos(s * 4.0 + vSeed * 17.0), 0.0) * 0.5;
          vec4 v = viewMatrix * vec4(p + drift, 1.0), w = viewMatrix * vec4(q + drift, 1.0);
          vec2 t = w.xy / -w.z - v.xy / -v.z;
          vec2 side = normalize(vec2(-t.y, t.x) + vec2(1e-6, 0.0));
          float u = position.x * min(age, aVel.w) / aVel.w;
          float wide = aMisc.x * (1.0 - exp(-k * s)) / k + 0.35 + 0.75 * exp(-pow((u - 0.05) * 13.0, 2.0)) * min(1.0, age * 1.6) + 0.05 * old;
          v.xy += side * position.y * wide;
          vWide = wide;
          vUv.x = u;
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vCol; varying float vAge, vLife, vBurn, vSeed, vWide;
        uniform sampler2D uNoise;
        // 查表的值噪声，比逐像素现算便宜得多
        float n(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return texture2D(uNoise, (i + f + 0.5) / 128.0).r; }
        void main() {
          float u = vUv.x, y = vUv.y, sd = vSeed * 91.0, front = min(vAge, vBurn) / vBurn, f = vAge / vLife;
          if (u > front * 1.02 || f > 0.985) discard;
          float bend = 0.05 * sin(u * 9.0 + sd) * u;
          // 细丝：横向噪声决定每根的位置，长短不齐
          float fine = n(vec2((y + bend) * 24.0 + sd, u * 1.6)), finer = n(vec2((y + bend) * 55.0 - sd, u * 2.4 + 7.0));
          float blur = smoothstep(2.0, 7.0, vAge);
          float thread = mix(smoothstep(0.42, 0.72, fine * 0.62 + finer * 0.45), 0.42, blur * 0.65);
          float len = 0.72 + 0.28 * n(vec2(y * 17.0 + sd, 3.0));
          float cut = 1.0 - smoothstep(len - 0.08, len + 0.02, u / max(front, 0.001) * mix(1.0, 1.0, front));
          float puff = 0.55 + 0.75 * n(vec2(u * 26.0 + sd, y * 3.0 + vAge * 0.1));
          float root = exp(-u * u * 110.0);
          // 根部是一小团圆鼓鼓的烟，不是平切口
          float ball = length(vec2((u - 0.06) / 0.075, y * 1.15)) + 0.5 * (n(vec2(u * 60.0 + sd, y * 4.0)) - 0.5);
          float cap = u < 0.06 ? smoothstep(1.0, 0.55, ball) : 1.0;
          float a = mix(thread * 0.8, puff, clamp(root + 0.3 * exp(-u * 7.0), 0.0, 1.0));
          a *= cut * cap * smoothstep(1.0, 0.55, abs(y) + 0.22 * (n(vec2(u * 20.0, sd)) - 0.5));
          a *= smoothstep(0.0, 0.12, vAge) * (1.0 - smoothstep(0.45, 1.0, f));
          if (a < 0.01) discard;
          // 被前端的星火照亮，烧完后渐渐暗下来
          float lit = 0.36 + 0.5 * exp(-max(0.0, vAge - vBurn) * 0.38);
          float near = exp(-(front - u) * 5.0) * (1.0 - smoothstep(vBurn * 0.8, vBurn + 0.5, vAge));
          vec3 cream = vec3(1.0, 0.8, 0.6);
          vec3 c = mix(vCol, cream, root * 0.8) * lit * (0.7 + 0.6 * fine) + (vCol * 0.75 + 0.06) * near * 0.55;
          gl_FragColor = vec4(c, clamp(a, 0.0, 0.95));
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; this.mesh.visible = false;
  }

  emit(p: P3, v: P3, burn: number, color: readonly [number, number, number], spread: number, drag: number, grav: number, life: number) {
    this.data.set([p.x, p.y, p.z, this.time, v.x, v.y, v.z, burn, ...color, life, spread, drag, grav, rand()], this.head * STRIDE);
    this.head = (this.head + 1) % N;
    this.buffer.needsUpdate = true;
    this.until = Math.max(this.until, this.time + life);
  }
  update(time: number) { this.time = time; this.material.uniforms.uTime!.value = time; this.mesh.visible = time < this.until; }
}
