import { synth, type SoundName } from './synth';
import { pick, range } from '../core/random';

type P3 = { x: number; y: number; z: number };
export interface PlayOptions { gain?: number; rate?: number; priority?: boolean }
export interface Loop { stop(): void; gain(v: number): void }
/** 烟花逻辑只依赖这个接口，测试时可以换成空实现 */
export interface Sound {
  play(n: SoundName, p: P3, o?: PlayOptions): void;
  loop(n: SoundName, p: P3, gain?: number): Loop;
}
export const SILENT: Sound = { play() {}, loop: () => ({ stop() {}, gain() {} }) };

const SPEED = 343, MAX_VOICES = 32;
/** 真实录音，合成不像的才用 */
const RECORDED = { bark: 3 };
const VARIANTS: Record<Exclude<SoundName, keyof typeof RECORDED>, number> = { boom: 4, crack: 3, pop: 6, thump: 2, whistle: 2, crackle: 3, fizz: 1, hiss: 1, wind: 1, light: 1, buzz: 1, step: 4, flop: 2 };

/** iPhone 拨了静音，网页合成的声音会被一起关掉；登记成“播放媒体”就和看视频一样能出声 */
function ignoreMuteSwitch() {
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) { session.type = 'playback'; return; }
  if (!/iPhone|iPad|iPod/.test(navigator.userAgent)) return;
  // 老系统没有这个接口：循环放一段无声的音频，效果一样
  const n = 8000, wav = new DataView(new ArrayBuffer(44 + n)), text = (at: number, t: string) => { for (let i = 0; i < t.length; i++) wav.setUint8(at + i, t.charCodeAt(i)); };
  text(0, 'RIFF'); wav.setUint32(4, 36 + n, true); text(8, 'WAVEfmt '); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
  wav.setUint32(24, n, true); wav.setUint32(28, n, true); wav.setUint16(32, 1, true); wav.setUint16(34, 8, true); text(36, 'data'); wav.setUint32(40, n, true);
  for (let i = 0; i < n; i++) wav.setUint8(44 + i, 128);
  const quiet = new Audio(URL.createObjectURL(new Blob([wav.buffer], { type: 'audio/wav' })));
  quiet.loop = true;
  void quiet.play().catch(() => {});
}

export class AudioEngine implements Sound {
  private ctx?: AudioContext;
  private master?: GainNode;
  private wet?: ConvolverNode;
  private buffers = new Map<SoundName, AudioBuffer[]>();
  private voices = 0;
  private volume = 0.8;
  listener = { x: 0, y: 1.6, z: 0, rightX: 1, rightZ: 0 };

  /** 必须在用户点击中调用，否则浏览器不允许发声 */
  start() {
    if (this.ctx) return;
    ignoreMuteSwitch();
    const ctx = (this.ctx = new AudioContext());
    void ctx.resume();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6; comp.attack.value = 0.002; comp.release.value = 0.2;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(comp).connect(ctx.destination);
    for (const n of Object.keys(VARIANTS) as (keyof typeof VARIANTS)[]) {
      this.buffers.set(n, Array.from({ length: VARIANTS[n] }, () => {
        const d = synth(n, ctx.sampleRate), b = ctx.createBuffer(1, d.length, ctx.sampleRate);
        b.getChannelData(0).set(d);
        return b;
      }));
    }
    for (const n of Object.keys(RECORDED) as (keyof typeof RECORDED)[]) for (let i = 0; i < RECORDED[n]; i++) {
      // 没下载到就不出声，不影响别的
      void fetch(`./assets/life/${n}${i}.mp3`).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((b) => { this.buffers.set(n, [...(this.buffers.get(n) ?? []), b]); }, () => {});
    }
    // 院墙和村庄的回声
    const len = Math.floor(ctx.sampleRate * 1.9), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let y = 0;
      for (let i = 0; i < len; i++) {
        const t = i / ctx.sampleRate;
        y += 0.22 * ((Math.random() * 2 - 1) - y);
        d[i] = t < 0.03 ? 0 : y * Math.exp(-t * 3.4);
      }
    }
    this.wet = ctx.createConvolver();
    this.wet.buffer = ir;
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.4;
    this.wet.connect(wetGain).connect(this.master);
    this.loop('wind', this.listener, 0.05);
  }

  /** 把背景音乐接进来。走同一个压缩器，鞭炮一响音乐自然让一让 */
  route(el: HTMLMediaElement): GainNode | undefined {
    if (!this.ctx || !this.master) return;
    const g = this.ctx.createGain();
    g.gain.value = 0;
    this.ctx.createMediaElementSource(el).connect(g).connect(this.master);
    return g;
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
  }
  suspend(yes: boolean) { if (this.ctx) void (yes ? this.ctx.suspend() : this.ctx.resume()); }

  private chain(p: P3, gain: number) {
    const ctx = this.ctx!, l = this.listener;
    const dx = p.x - l.x, dy = p.y - l.y, dz = p.z - l.z, dist = Math.hypot(dx, dy, dz);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = Math.max(500, 18000 * Math.exp(-dist / 45));
    const g = ctx.createGain();
    g.gain.value = gain / (1 + dist / 14);
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-0.8, Math.min(0.8, ((dx * l.rightX + dz * l.rightZ) / (dist + 1)) * 0.9));
    f.connect(g).connect(pan).connect(this.master!);
    return { f, g, pan, dist };
  }

  play(n: SoundName, p: P3, o: PlayOptions = {}) {
    const ctx = this.ctx;
    const takes = this.buffers.get(n);
    if (!ctx || !takes || ctx.state !== 'running' || (this.voices >= MAX_VOICES && !o.priority)) return;
    const c = this.chain(p, o.gain ?? 1), s = ctx.createBufferSource();
    s.buffer = pick(takes);
    s.playbackRate.value = (o.rate ?? 1) * range(0.92, 1.08);
    s.connect(c.f);
    c.pan.connect(this.wet!);
    this.voices++;
    s.onended = () => { this.voices--; c.pan.disconnect(); };
    s.start(ctx.currentTime + c.dist / SPEED);
  }

  loop(n: SoundName, p: P3, gain = 1): Loop {
    const ctx = this.ctx;
    if (!ctx) return SILENT.loop(n, p);
    const c = this.chain(p, gain), s = ctx.createBufferSource(), base = c.g.gain.value;
    s.buffer = this.buffers.get(n)![0]!;
    s.loop = true;
    s.connect(c.f);
    c.g.gain.setValueAtTime(0, ctx.currentTime);
    c.g.gain.linearRampToValueAtTime(base, ctx.currentTime + 0.08);
    s.start();
    let done = false;
    return {
      gain: (v) => { if (!done) c.g.gain.setTargetAtTime(base * v, ctx.currentTime, 0.08); },
      stop: () => {
        if (done) return;
        done = true;
        c.g.gain.cancelScheduledValues(ctx.currentTime);
        c.g.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
        s.stop(ctx.currentTime + 0.4);
        s.onended = () => c.pan.disconnect();
      },
    };
  }
}
