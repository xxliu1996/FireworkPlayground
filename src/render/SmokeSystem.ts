import * as THREE from 'three';
import { rand } from '../core/random';
import { LIGHTS, type LightPool } from './LightPool';

const N = 900, STRIDE = 12;

/** 烟：大面片 + 噪声，被附近的闪光染色 */
export class SmokeSystem {
  readonly mesh: THREE.Mesh;
  private data = new Float32Array(N * STRIDE);
  private buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
  private material: THREE.ShaderMaterial;
  private head = 0;
  time = 0;

  constructor(lights: LightPool) {
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    ['aPos', 'aVel', 'aMisc'].forEach((n, i) =>
      g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    g.instanceCount = N;
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uLightPos: { value: lights.positions },
        uLightCol: { value: lights.colors },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aPos, aVel, aMisc; // 位置+出生, 速度+寿命, 初始大小/最终大小/浓度/随机
        uniform float uTime; uniform vec3 uLightPos[${LIGHTS}]; uniform vec3 uLightCol[${LIGHTS}];
        varying vec2 vUv; varying float vA; varying vec3 vC; varying float vS;
        void main() {
          float age = uTime - aPos.w, f = age / max(aVel.w, 0.001);
          if (age < 0.0 || f >= 1.0) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
          float e = (1.0 - exp(-1.6 * age)) / 1.6;
          vec3 p = aPos.xyz + aVel.xyz * e + vec3(0.45, 0.12, 0.1) * age;
          vec4 v = viewMatrix * vec4(p, 1.0);
          float size = mix(aMisc.x, aMisc.y, 1.0 - exp(-3.0 * f));
          float c = cos(aMisc.w * 6.28 + age * 0.15), s = sin(aMisc.w * 6.28 + age * 0.15);
          v.xy += mat2(c, s, -s, c) * position.xy * size;
          gl_Position = projectionMatrix * v;
          vUv = position.xy; vS = aMisc.w * 40.0 + age * 0.12;
          vA = aMisc.z * smoothstep(0.0, 0.05, f) * (1.0 - f) * (1.0 - f) * smoothstep(0.3, 1.8, -v.z);
          vec3 l = vec3(0.045, 0.05, 0.075);
          for (int i = 0; i < ${LIGHTS}; i++) {
            vec3 d = uLightPos[i] - p;
            l += uLightCol[i] / (4.0 + dot(d, d)) * 0.1;
          }
          vC = min(l, vec3(0.55));
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying float vA; varying vec3 vC; varying float vS;
        float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          float d = length(vUv);
          if (d > 1.0) discard;
          float m = n(vUv * 2.2 + vS) * 0.65 + n(vUv * 5.0 - vS) * 0.35;
          float a = smoothstep(1.0, 0.1, d + (m - 0.5) * 0.9) * smoothstep(1.0, 0.8, d) * vA;
          gl_FragColor = vec4(vC, a);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  puff(p: { x: number; y: number; z: number }, o: { size?: number; grow?: number; life?: number; alpha?: number; speed?: number; up?: number } = {}) {
    const { size = 0.1, grow = 0.8, life = 3, alpha = 0.3, speed = 0.6, up = 0.4 } = o;
    this.data.set([
      p.x, p.y, p.z, this.time,
      (rand() - 0.5) * speed, up * (0.5 + rand()), (rand() - 0.5) * speed, life * (0.7 + rand() * 0.6),
      size, grow * (0.7 + rand() * 0.6), alpha, rand(),
    ], this.head * STRIDE);
    this.head = (this.head + 1) % N;
    this.buffer.needsUpdate = true;
  }

  update(time: number) { this.time = time; this.material.uniforms.uTime!.value = time; }
}
