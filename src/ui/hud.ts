import { CATALOG, type Entry } from '../fireworks/catalog';
import { Showcase } from './Showcase';

export interface Settings { volume: number; quality: 'auto' | 'high' | 'mid' | 'low'; autoIgnite: boolean; reduceFlash: boolean }
const KEY = 'firework-playground';
export function loadSettings(): Settings {
  const d: Settings = { volume: 0.8, quality: 'auto', autoIgnite: true, reduceFlash: matchMedia('(prefers-reduced-motion: reduce)').matches };
  try { return { ...d, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return d; }
}

export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class Hud {
  private buttons: HTMLButtonElement[] = [];
  private hintTimer = 0;
  private muted = false;
  private show?: Showcase;
  private cardTimer = 0;
  current: Entry = CATALOG[3]!;

  constructor(readonly settings: Settings, private on: {
    select(e: Entry): void; sweep(): void; igniteAll(): void; photo(): void; change(s: Settings, muted: boolean): void;
  }) {
    CATALOG.forEach((e, i) => {
      const b = document.createElement('button');
      b.setAttribute('role', 'radio');
      b.dataset.id = e.id;
      b.setAttribute('aria-description', e.about);
      b.innerHTML = `<kbd>${(i + 1) % 10}</kbd><canvas aria-hidden="true"></canvas><span>${e.name}</span>`;
      b.onclick = () => { this.select(i); b.blur(); };
      b.onpointerenter = (ev) => { if (ev.pointerType !== 'touch') this.openCard(e, b, $('card').hidden ? 140 : 0); };
      b.onpointerleave = () => this.closeCard();
      b.onfocus = () => { if (b.matches(':focus-visible')) this.openCard(e, b, 0); };
      b.onblur = () => { if (!b.matches(':hover')) this.closeCard(); };
      this.buttons.push(b);
      $('bar').append(b);
    });
    $('card').onpointerenter = () => clearTimeout(this.cardTimer);
    $('card').onpointerleave = () => this.closeCard();
    this.takeIcons();
    const act = (id: string, fn: () => void) => { $(id).onclick = () => { fn(); $(id).blur(); }; };
    act('sweep', on.sweep); act('ignite-all', on.igniteAll); act('photo', on.photo);
    $('mute').onclick = () => {
      this.muted = !this.muted;
      $('mute').textContent = this.muted ? '声音：关' : '声音：开';
      $('mute').setAttribute('aria-pressed', String(this.muted));
      this.changed();
    };
    $('open-settings').onclick = () => this.toggleSettings();
    const vol = $<HTMLInputElement>('volume'), q = $<HTMLSelectElement>('quality'),
      auto = $<HTMLInputElement>('auto-ignite'), rf = $<HTMLInputElement>('reduce-flash'), rf0 = $<HTMLInputElement>('intro-flash');
    vol.value = String(settings.volume); q.value = settings.quality; auto.checked = settings.autoIgnite; rf.checked = rf0.checked = settings.reduceFlash;
    vol.oninput = () => { settings.volume = +vol.value; this.changed(); };
    q.onchange = () => { settings.quality = q.value as Settings['quality']; this.changed(); };
    auto.onchange = () => { settings.autoIgnite = auto.checked; this.changed(); };
    for (const c of [rf, rf0]) c.onchange = () => { settings.reduceFlash = rf.checked = rf0.checked = c.checked; this.changed(); };
  }

  /** 开场画面还在时逐个拍图标，不耽误进院子 */
  private takeIcons() {
    try { this.show = new Showcase($<HTMLCanvasElement>('stage')); } catch { return; } // 开不了第二个画布时只剩文字菜单
    let i = 0;
    const next = () => {
      const e = CATALOG[i];
      if (!e) return;
      if (this.show!.icon(e, this.buttons[i]!.querySelector('canvas')!)) i++;
      setTimeout(next, 30);
    };
    setTimeout(next, 60);
  }
  private openCard(e: Entry, b: HTMLElement, wait: number) {
    clearTimeout(this.cardTimer);
    if (!this.show || this.show.grabbing) return;
    this.cardTimer = window.setTimeout(() => {
      const card = $('card'), r = b.getBoundingClientRect();
      card.hidden = false;
      $('card-name').textContent = e.name; $('card-verb').textContent = e.verb;
      $('card-about').textContent = e.about; $('card-hint').textContent = e.hint;
      const x = r.left + r.width / 2, half = card.offsetWidth / 2, left = Math.max(12, Math.min(innerWidth - half * 2 - 12, x - half));
      card.style.left = `${left}px`; card.style.bottom = `${innerHeight - r.top + 16}px`;
      card.style.setProperty('--tip', `${x - left}px`);
      this.show!.show(e);
    }, wait);
  }
  closeCard(wait = 200) {
    clearTimeout(this.cardTimer);
    this.cardTimer = window.setTimeout(() => {
      if (this.show?.grabbing) { this.closeCard(); return; } // 拖着转的时候手滑出去不关
      $('card').hidden = true; this.show?.hide();
    }, wait);
  }

  toggleSettings(open = $('settings').hidden) {
    $('settings').hidden = !open;
    $('open-settings').setAttribute('aria-expanded', String(open));
  }
  private changed() {
    try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* 隐私模式下忽略 */ }
    this.on.change(this.settings, this.muted);
  }
  select(i: number) {
    const e = CATALOG[i];
    if (!e) return;
    this.current = e;
    this.buttons.forEach((b, j) => { b.setAttribute('aria-checked', String(i === j)); });
    this.hint(e.hint, 9);
    this.on.select(e);
  }
  hint(text: string, sec = 4) {
    clearTimeout(this.hintTimer);
    $('hint').textContent = text;
    this.hintTimer = window.setTimeout(() => { $('hint').textContent = ''; }, sec * 1000);
  }
}
