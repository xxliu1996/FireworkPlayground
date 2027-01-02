/** 纯函数合成所有音效，不依赖浏览器，可在 Node 中测试 */
export type SoundName = 'boom' | 'crack' | 'pop' | 'thump' | 'whistle' | 'crackle' | 'fizz' | 'hiss' | 'wind' | 'light' | 'buzz' | 'step' | 'bark' | 'flop';
const TAU = Math.PI * 2;
const noise = () => Math.random() * 2 - 1;

function make(rate: number, sec: number, fn: (t: number, i: number) => number) {
  const n = Math.floor(rate * sec), d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = fn(i / rate, i);
  // 收尾淡出，避免爆音
  const tail = Math.min(n, Math.floor(rate * 0.01));
  for (let i = 0; i < tail; i++) d[n - 1 - i]! *= i / tail;
  return d;
}
function lowpass(rate: number) {
  let y = 0;
  return (x: number, hz: number) => (y += (1 - Math.exp((-TAU * hz) / rate)) * (x - y));
}
function normalize(d: Float32Array, peak: number) {
  let m = 0;
  for (const v of d) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < d.length; i++) d[i]! *= peak / m;
  return d;
}
/** 首尾交叉淡化，做成无缝循环 */
function loopable(d: Float32Array, fade: number) {
  const n = d.length - fade, out = d.slice(0, n);
  for (let i = 0; i < fade; i++) out[i] = d[i]! * Math.sqrt(i / fade) + d[n + i]! * Math.sqrt(1 - i / fade);
  return out;
}

export function synth(name: SoundName, rate: number): Float32Array {
  const lp = lowpass(rate), lp2 = lowpass(rate);
  let ph = 0;
  switch (name) {
    case 'boom': {
      const f0 = 75 + Math.random() * 25;
      return normalize(make(rate, 2.2, (t) => {
        ph += (TAU * (32 + f0 * Math.exp(-t * 9))) / rate;
        const body = Math.sin(ph) * Math.exp(-t * 3.2);
        const blast = lp(noise(), 260 + 3200 * Math.exp(-t * 16)) * Math.exp(-t * 3.6) * 2.6;
        return Math.tanh((body + blast) * 1.8) * Math.min(1, t * 900);
      }), 0.95);
    }
    case 'crack': return normalize(make(rate, 0.55, (t) =>
      Math.tanh((lp(noise(), 1200 + 9000 * Math.exp(-t * 40)) * Math.exp(-t * 26) * 3 + Math.sin(TAU * 150 * t) * Math.exp(-t * 30) + lp2(noise(), 900) * Math.exp(-t * 9) * 0.5) * 2)), 0.95);
    case 'pop': {
      const f = 1800 + Math.random() * 3500;
      return normalize(make(rate, 0.16, (t) => Math.tanh((noise() * Math.exp(-t * 420) * 2.4 + lp(noise(), f + 6000 * Math.exp(-t * 90)) * Math.exp(-t * 48) * 3 + Math.sin(TAU * (90 * t + 1.4 * (1 - Math.exp(-t * 60)))) * Math.exp(-t * 34) * 1.3) * 2)), 0.95);
    }
    case 'thump': return normalize(make(rate, 0.5, (t) => {
      ph += (TAU * (48 + 130 * Math.exp(-t * 24))) / rate;
      return Math.sin(ph) * Math.exp(-t * 11) + lp(noise(), 700) * Math.exp(-t * 14) * 0.9;
    }), 0.9);
    case 'whistle': return normalize(make(rate, 1.25, (t) => {
      const k = t / 1.25;
      ph += (TAU * (2100 + 1500 * k + 60 * Math.sin(TAU * 31 * t))) / rate;
      return (Math.sin(ph) + 0.35 * Math.sin(ph * 2) + lp(noise(), 5000) * 0.5) * Math.min(1, t * 14) * (1 - k ** 4);
    }), 0.6);
    case 'crackle': {
      const hits = Array.from({ length: 90 }, () => ({ t: Math.random() ** 1.2 * 1.3, a: 0.3 + Math.random() * 0.7 }));
      const d = make(rate, 1.6, () => 0);
      for (const h of hits) {
        const s = Math.floor(h.t * rate), len = Math.floor(rate * 0.012);
        for (let i = 0; i < len && s + i < d.length; i++) d[s + i]! += noise() * h.a * Math.exp(-i / (rate * 0.0025));
      }
      return normalize(d, 0.7);
    }
    case 'fizz': {
      let spit = 0;
      return normalize(loopable(make(rate, 2.4, () => {
        if (Math.random() < 90 / rate) spit = 1;
        spit *= Math.exp(-900 / rate);
        const n = noise();
        return (n - lp(n, 2600)) * (0.28 + spit);
      }), Math.floor(rate * 0.2)), 0.6);
    }
    case 'hiss': return normalize(loopable(make(rate, 1.4, (t) => {
      const n = noise();
      return (n - lp(n, 4200)) * (0.7 + 0.3 * Math.sin(TAU * 17 * t));
    }), Math.floor(rate * 0.1)), 0.5);
    case 'buzz': return normalize(loopable(make(rate, 2, (t) => {
      // 喷口每转一圈扫过耳朵两次：嘶声被切成嗡嗡声
      const f = 92 + 5 * Math.sin(TAU * 1.5 * t), n = noise();
      ph += (TAU * f) / rate;
      const chop = 0.35 + 0.65 * Math.max(0, Math.sin(ph)) ** 2;
      return (n - lp(n, 1500)) * chop + Math.tanh(Math.sin(ph) * 3) * 0.16 + Math.sin(ph * 3) * 0.07;
    }), Math.floor(rate * 0.2)), 0.55);
    case 'wind': return normalize(loopable(make(rate, 8, (t) =>
      lp2(lp(noise(), 320 + 160 * Math.sin(TAU * t / 8)), 500)), Math.floor(rate)), 0.5);
    case 'step': { // 踩雪：一把细碎的咯吱声
      const g = Array.from({ length: 16 }, () => ({ t: Math.random() * 0.13, a: 0.3 + Math.random() }));
      return normalize(make(rate, 0.2, (t) => {
        let e = 0;
        for (const k of g) if (t > k.t) e += k.a * Math.exp(-(t - k.t) * 190);
        return lp(noise(), 2600) * e + lp2(noise(), 260) * Math.exp(-t * 30) * 1.5;
      }), 0.6);
    }
    case 'bark': return normalize(make(rate, 0.24, (t) => { // 锯齿声带加两个共振峰
      const f = 330 + 260 * Math.sin(Math.min(1, t / 0.16) * Math.PI) + 12 * noise();
      ph = (ph + f / rate) % 1;
      const s = (ph * 2 - 1) * 0.8 + noise() * 0.35;
      const a = lp(s, 1500), b = lp2(s, 420);
      return Math.tanh((a - b * 0.7) * 3) * Math.min(1, t * 90) * Math.exp(-Math.max(0, t - 0.07) * 24);
    }), 0.7);
    case 'flop': return normalize(make(rate, 0.5, (t) => lp(noise(), 900 * Math.exp(-t * 5) + 120) * Math.exp(-t * 11) * 2 + lp2(noise(), 2400) * Math.exp(-t * 7) * 0.25), 0.7);
    case 'light': return normalize(make(rate, 0.3, (t) => {
      const n = noise();
      return (n - lp(n, 1800)) * Math.exp(-t * 13) * Math.min(1, t * 60);
    }), 0.5);
  }
}
