import * as THREE from 'three';
import { GRAVITY, MIN_DRAG, WIND, landingTime, positionAt } from '../sim/ballistics';
import { rand } from '../core/random';

export type RGB = readonly [number, number, number];
export interface SparkStyle {
  life: number; drag: number; size: number;
  /** 拖尾时长（秒） */
  trail: number;
  /** 重力倍率；0 表示悬停不动 */
  grav: number;
  /** 0 稳定，1 完全闪烁 */
  flicker: number;
  from: RGB; to: RGB;
  /** 碰到地面就熄灭 */
  ground?: boolean;
}
type P3 = { x: number; y: number; z: number };

const STRIDE = 20;

const vertexShader = /* glsl */ `
attribute vec4 aPos;   // xyz, 出生时间
attribute vec4 aVel;   // xyz, 寿命
attribute vec4 aFrom;  // rgb, 大小
attribute vec4 aTo;    // rgb, 阻力
attribute vec4 aMisc;  // 重力, 拖尾, 闪烁, 随机数
uniform float uTime;
uniform float uPixel;
varying vec2 vUv;
varying float vLen;
varying float vR;
varying vec3 vColor;

vec3 at(float t) {
  float k = max(aTo.w, ${MIN_DRAG.toFixed(3)});
  vec3 acc = vec3(k * ${WIND.x.toFixed(3)}, ${GRAVITY.toFixed(3)}, k * ${WIND.z.toFixed(3)}) * aMisc.x;
  vec3 term = acc / k;
  return aPos.xyz + term * t + (aVel.xyz - term) * (1.0 - exp(-k * t)) / k;
}
float hash(float n) { return fract(sin(n) * 43758.5453); }

void main() {
  float age = uTime - aPos.w;
  float f = age / max(aVel.w, 0.001);
  if (age < 0.0 || f >= 1.0) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }

  vec3 a = (viewMatrix * vec4(at(age), 1.0)).xyz;
  vec3 b = (viewMatrix * vec4(at(max(age - aMisc.y, 0.0)), 1.0)).xyz;
  if (a.z > -0.1 || b.z > -0.1) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }

  // 小于一个像素的火花撑到一个像素并降低亮度，避免远处闪烁
  float want = aFrom.w * (1.0 - 0.45 * f);
  float r = max(want, uPixel * -a.z);
  float dim = clamp(want / r, 0.0, 1.0);

  vec3 ray = normalize(a);
  vec3 side = cross(a - b, ray);
  float sl = length(side);
  side = sl > 1e-5 ? side / sl : normalize(cross(vec3(0.0, 1.0, 0.0), ray));
  vec3 along = normalize(cross(ray, side));
  float len = abs(dot(a - b, along));
  if (dot(a - b, along) < 0.0) along = -along;

  bool head = position.y > 0.0;
  vec3 v = (head ? a + along * r : b - along * r) + side * position.x * r;
  gl_Position = projectionMatrix * vec4(v, 1.0);

  vUv = vec2(position.x * r, head ? len + r : -r);
  vLen = len;
  vR = r;
  float tw = mix(1.0, step(0.45, hash(floor(age * 26.0) + aMisc.w * 91.7)) * 1.6, aMisc.z);
  float fade = 1.0 - f * f * f;
  vColor = mix(aFrom.rgb, aTo.rgb, smoothstep(0.15, 0.75, f)) * fade * tw * dim;
}`;

const fragmentShader = /* glsl */ `
varying vec2 vUv;
varying float vLen;
varying float vR;
varying vec3 vColor;
void main() {
  float y = clamp(vUv.y, 0.0, vLen);
  float t = vLen > 1e-4 ? y / vLen : 1.0;
  // 尾巴越往后越细，头上有一点白热的芯：是燃烧的星，不是水滴
  float d = length(vec2(vUv.x, vUv.y - y)) / (vR * mix(0.35, 1.0, t));
  if (d > 1.0) discard;
  float rim = 1.0 - d * d, edge = exp(-d * d * 4.5) * rim * rim;
  float core = rim * exp(-d * d * 22.0) * smoothstep(0.75, 1.0, t) * 0.4;
  float peak = max(vColor.r, max(vColor.g, vColor.b));
  gl_FragColor = vec4(vColor * edge * mix(0.03, 1.0, t * t) + vec3(peak) * core, 1.0);
}`;

/** 环形缓冲：CPU 只在火花出生时写一次，之后全部由着色器计算。 */
export class SparkSystem {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly capacity: number;
  time = 0;
  spawned = 0;
  private data: Float32Array;
  private buffer: THREE.InstancedInterleavedBuffer;
  private material: THREE.ShaderMaterial;
  private head = 0;
  private dirtyFrom = 0;
  private dirtyCount = 0;

  constructor(capacity = 49152) {
    this.capacity = capacity;
    this.data = new Float32Array(capacity * STRIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    ['aPos', 'aVel', 'aFrom', 'aTo', 'aMisc'].forEach((n, i) =>
      g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    g.instanceCount = 0; // 用到多少画多少
    this.material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uPixel: { value: 0.001 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  emit(p: P3, vx: number, vy: number, vz: number, s: SparkStyle, delay = 0, lifeMul = 1, sizeMul = 1): number {
    let life = s.life * lifeMul;
    if (s.ground) life = landingTime(p.y, vy, s.drag, s.grav, life);
    const d = this.data;
    let o = this.head * STRIDE;
    d[o++] = p.x; d[o++] = p.y; d[o++] = p.z; d[o++] = this.time + delay;
    d[o++] = vx; d[o++] = vy; d[o++] = vz; d[o++] = life;
    d[o++] = s.from[0]; d[o++] = s.from[1]; d[o++] = s.from[2]; d[o++] = s.size * sizeMul;
    d[o++] = s.to[0]; d[o++] = s.to[1]; d[o++] = s.to[2]; d[o++] = s.drag;
    d[o++] = s.grav; d[o++] = s.trail; d[o++] = s.flicker; d[o] = rand();
    this.head = (this.head + 1) % this.capacity;
    this.dirtyCount = Math.min(this.dirtyCount + 1, this.capacity);
    this.spawned++;
    this.mesh.geometry.instanceCount = Math.min(this.spawned, this.capacity);
    return life;
  }

  /** 沿一颗星的轨迹预先撒下余烬，形成长拖尾 */
  embers(p: P3, vx: number, vy: number, vz: number, star: SparkStyle, ember: SparkStyle, n: number, life: number) {
    for (let i = 0; i < n; i++) {
      const t = life * ((i + rand()) / n) * 0.92;
      const q = positionAt(p, vx, vy, vz, star.drag, star.grav, t);
      const j = 0.35;
      this.emit(q, (rand() - 0.5) * j, (rand() - 0.5) * j, (rand() - 0.5) * j, ember, t, 0.6 + rand() * 0.8);
    }
  }

  update(time: number, camera: THREE.PerspectiveCamera, heightPx: number) {
    this.time = time;
    this.material.uniforms.uTime!.value = time;
    this.material.uniforms.uPixel!.value = (1.1 * Math.tan((camera.fov * Math.PI) / 360)) / heightPx * 1.4;
    if (!this.dirtyCount) return;
    this.buffer.clearUpdateRanges();
    const end = this.dirtyFrom + this.dirtyCount;
    if (end <= this.capacity) {
      this.buffer.addUpdateRange(this.dirtyFrom * STRIDE, this.dirtyCount * STRIDE);
    } else {
      this.buffer.addUpdateRange(this.dirtyFrom * STRIDE, (this.capacity - this.dirtyFrom) * STRIDE);
      this.buffer.addUpdateRange(0, (end - this.capacity) * STRIDE);
    }
    this.buffer.needsUpdate = true;
    this.dirtyFrom = this.head;
    this.dirtyCount = 0;
  }
}
