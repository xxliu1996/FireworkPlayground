import type { AudioEngine } from './AudioEngine';

export interface Track { id: string; name: string; note: string; by: string; source: string; license: string; licenseUrl: string }
/** 背景音乐都要能合法再分发，来源随曲目一起显示 */
export const TRACKS: Track[] = [
  { id: 'shenyang', name: 'Shenyang', note: '二胡、琵琶、扬琴加打击乐，热闹但不吵', by: 'Kevin MacLeod（incompetech.com）', source: 'https://incompetech.com/music/royalty-free/index.html?isrc=&Search=Shenyang', license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/' },
  { id: 'zarathustra', name: '查拉图斯特拉如是说 · 日出', note: '理查·施特劳斯 1896 年作曲，曲子已进入公有领域', by: 'Philip Milman 指挥，Lud and Schlatt’s Musical Emporium', source: 'https://www.youtube.com/watch?v=9K3GQdD30F0', license: 'CC BY 3.0', licenseUrl: 'https://creativecommons.org/licenses/by/3.0/' },
];

/** 边下边放，不占内存；声音接进总音量，所以音量和静音对它同样有效 */
export class Music {
  private el = new Audio();
  private out?: GainNode;
  private id = 'none';
  private gain = 0.45;
  private held = false;
  private ownUrl?: string;
  private fade = 0;

  constructor(private engine: AudioEngine) { this.el.preload = 'auto'; }
  /** 提前下载，点开就能响 */
  preload(id: string) { if (this.id === 'none') this.load(id); }
  private load(id: string) {
    const src = id === 'own' ? this.ownUrl : TRACKS.some((t) => t.id === id) ? `./assets/music/${id}.mp3` : undefined;
    if (src && this.el.getAttribute('src') !== src) this.el.src = src;
    return !!src;
  }
  own(file: Blob) { if (this.ownUrl) URL.revokeObjectURL(this.ownUrl); this.ownUrl = URL.createObjectURL(file); if (this.id === 'own') this.id = 'none'; }
  volume(v: number) { this.gain = v; if (this.id !== 'none') this.ramp(v, 0.05); }
  private ramp(v: number, t: number) { this.out?.gain.setTargetAtTime(v, this.out.context.currentTime, t); }
  /** 同一首正放着就不打断；要从头来先 stop。必须在点击里调用 */
  play(id: string, loop = true) {
    if (id === this.id) { this.el.loop = loop; return; }
    clearTimeout(this.fade);
    if (!this.load(id)) { this.stop(); return; }
    this.out ??= this.engine.route(this.el);
    if (!this.out) return;
    this.id = id; this.el.loop = loop; this.el.currentTime = 0;
    this.ramp(this.gain, 0.15);
    if (!this.held) void this.el.play().catch(() => {});
  }
  stop(sec = 0.6) {
    if (this.id === 'none') return;
    this.id = 'none'; this.ramp(0, sec / 3);
    clearTimeout(this.fade);
    this.fade = window.setTimeout(() => this.el.pause(), sec * 1000);
  }
  /** 切走、横屏时先停住，回来接着放 */
  hold(yes: boolean) {
    this.held = yes;
    if (yes) this.el.pause();
    else if (this.id !== 'none' && this.el.paused && !this.el.ended) void this.el.play().catch(() => {});
  }
  /** 正在响的话放到第几秒了 */
  get time() { return this.id !== 'none' && !this.el.paused && this.el.readyState > 2 ? this.el.currentTime : undefined; }
}
