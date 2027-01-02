import { CATALOG, KINDS, type Entry } from '../fireworks/catalog';
import { Showcase } from './Showcase';

/** 下方“随手放”的格数，对应数字键 1–8 */
export const SLOTS = 8;
export interface Settings { volume: number; quality: 'auto' | 'high' | 'mid' | 'low'; quickFire: boolean; reduceFlash: boolean; bar: string[] }
const KEY = 'firework-playground';
const find = (id: string) => CATALOG.find((e) => e.id === id);
export function loadSettings(): Settings {
  const d: Settings = { volume: 0.8, quality: 'auto', quickFire: false, reduceFlash: matchMedia('(prefers-reduced-motion: reduce)').matches, bar: CATALOG.slice(0, SLOTS).map((e) => e.id) };
  try {
    const s: Settings = { ...d, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
    // 存档里可能有以后改名或删掉的烟花
    const bar = Array.isArray(s.bar) ? [...new Set(s.bar)].filter(find).slice(0, SLOTS) : [];
    return { ...s, bar: bar.length ? bar : d.bar };
  } catch { return d; }
}

export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const iconHtml = (id: string) => `<canvas data-icon="${id}" aria-hidden="true"></canvas>`;

export class Hud {
  private hintTimer = 0;
  private muted = false;
  private show?: Showcase;
  private cardTimer = 0;
  private photos = new Map<string, HTMLCanvasElement>();
  /** 最近选过的排在后面，下方满了就换掉最久没用的 */
  private recent: string[] = [];
  private kind = '';
  private away = false;
  current: Entry;

  constructor(readonly settings: Settings, private on: {
    select(e: Entry): void; sweep(): void; igniteAll(): void; closer(away: boolean): void; ears(): void; photo(): void; change(s: Settings, muted: boolean): void;
  }) {
    this.current = find(settings.bar.includes('fountain') ? 'fountain' : settings.bar[0]!)!;
    this.buildLibrary();
    $('closer').onclick = () => { this.on.closer(this.away); $('closer').blur(); };
    $('ears').onclick = () => { this.on.ears(); $('ears').blur(); };
    this.drawBar();
    $('card').onpointerenter = () => clearTimeout(this.cardTimer);
    $('card').onpointerleave = () => this.closeCard();
    $('open-library').onclick = () => { this.toggleLibrary(); $('open-library').blur(); };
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
      auto = $<HTMLInputElement>('quick-fire'), rf = $<HTMLInputElement>('reduce-flash'), rf0 = $<HTMLInputElement>('intro-flash');
    vol.value = String(settings.volume); q.value = settings.quality; auto.checked = settings.quickFire; rf.checked = rf0.checked = settings.reduceFlash;
    vol.oninput = () => { settings.volume = +vol.value; this.changed(); };
    q.onchange = () => { settings.quality = q.value as Settings['quality']; this.changed(); };
    auto.onchange = () => { settings.quickFire = auto.checked; this.changed(); };
    for (const c of [rf, rf0]) c.onchange = () => { settings.reduceFlash = rf.checked = rf0.checked = c.checked; this.changed(); };
  }

  // ───────── 下方菜单
  private wire(b: HTMLElement, e: Entry) {
    b.onpointerenter = (ev) => { if (ev.pointerType !== 'touch') this.openCard(e, b, $('card').hidden ? 140 : 0); };
    b.onpointerleave = () => this.closeCard();
    b.onfocus = () => { if (b.matches(':focus-visible')) this.openCard(e, b, 0); };
    b.onblur = () => { if (!b.matches(':hover')) this.closeCard(); };
  }
  private drawBar() {
    $('bar').replaceChildren(...this.settings.bar.map((id, i) => {
      const e = find(id)!, b = document.createElement('button');
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(e === this.current));
      b.setAttribute('aria-description', e.about);
      b.dataset.id = id;
      b.innerHTML = `<kbd>${i + 1}</kbd>${iconHtml(id)}<span${e.name.length > 6 ? ' class="long"' : ''}>${e.name}</span>`;
      b.onclick = () => { this.pick(id); b.blur(); };
      this.wire(b, e);
      return b;
    }));
    this.paint();
    for (const t of document.querySelectorAll<HTMLElement>('.tile')) {
      const id = t.dataset.id!, on = this.settings.bar.includes(id), pin = t.querySelector<HTMLButtonElement>('.pin')!;
      t.classList.toggle('on', on); t.classList.toggle('current', id === this.current.id);
      pin.textContent = on ? '✓' : '+';
      pin.setAttribute('aria-pressed', String(on));
      pin.title = on ? '从下方移走' : '放到下方';
      pin.setAttribute('aria-label', `${pin.title}：${find(id)!.name}`);
    }
    $('library-count').textContent = `下方 ${this.settings.bar.length}/${SLOTS} 格`;
  }
  /** 按数字键选下方第 i 格 */
  slot(i: number) { const id = this.settings.bar[i]; if (id) this.pick(id); }
  /** 选中一种烟花；不在下方就顺便放进去 */
  pick(id: string) {
    const e = find(id);
    if (!e) return;
    this.recent = [...this.recent.filter((x) => x !== id), id];
    this.current = e;
    const out = this.settings.bar.includes(id) ? undefined : this.pin(id);
    this.drawBar();
    this.hint(out ? `下方满了，换下了“${out}”。${e.hint}` : e.hint, 9);
    this.on.select(e);
  }
  private pin(id: string): string | undefined {
    const { bar } = this.settings;
    let out: string | undefined;
    if (bar.length >= SLOTS) {
      const oldest = [...bar].sort((a, b) => this.recent.indexOf(a) - this.recent.indexOf(b) || bar.indexOf(b) - bar.indexOf(a))[0]!;
      out = find(oldest)!.name;
      bar[bar.indexOf(oldest)] = id; // 原地换，别的格子不动，数字键不乱
    } else bar.push(id);
    this.changed();
    return out;
  }
  private togglePin(id: string) {
    const { bar } = this.settings, e = find(id)!;
    if (!bar.includes(id)) {
      const out = this.pin(id);
      this.hint(out ? `已放到下方，换下了“${out}”` : `“${e.name}”已放到下方`);
    } else if (bar.length === 1) this.hint('下方至少留一样');
    else {
      bar.splice(bar.indexOf(id), 1);
      this.changed();
      if (this.current === e) { this.pick(bar[0]!); }
      this.hint(`“${e.name}”已从下方移走`);
    }
    this.drawBar();
  }

  // ───────── 烟花库
  private buildLibrary() {
    $('library-tabs').replaceChildren(...['', ...KINDS].map((k) => {
      const b = document.createElement('button');
      b.textContent = k || `全部 ${CATALOG.length}`;
      b.setAttribute('aria-pressed', String(k === this.kind));
      b.onclick = () => {
        this.kind = k;
        for (const x of $('library-tabs').children) x.setAttribute('aria-pressed', String(x === b));
        for (const t of document.querySelectorAll<HTMLElement>('.tile')) t.hidden = !!k && find(t.dataset.id!)!.kind !== k;
      };
      return b;
    }));
    $('library-grid').replaceChildren(...CATALOG.map((e) => {
      const t = document.createElement('div');
      t.className = 'tile'; t.dataset.id = e.id;
      t.innerHTML = `<button class="use">${iconHtml(e.id)}<span>${e.name}</span></button><button class="pin"></button>`;
      const [use, pin] = t.children as unknown as [HTMLButtonElement, HTMLButtonElement];
      use.onclick = () => this.pick(e.id);
      pin.onclick = () => this.togglePin(e.id);
      this.wire(use, e);
      return t;
    }));
  }
  /** “凑近看”按钮：院子里有烟花才出现，走近后变成“站回去” */
  setCloser(any: boolean, away: boolean) {
    const b = $('closer'), label = away ? '站回去' : '凑近看';
    this.away = away;
    b.hidden = !any && !away;
    if (b.firstChild!.textContent !== label) b.firstChild!.textContent = label;
  }
  /** 有东西要响了才给出“捂耳朵” */
  setEars(any: boolean, on: boolean) {
    const b = $('ears');
    b.hidden = !any && !on;
    b.setAttribute('aria-pressed', String(on));
    if (b.firstChild!.textContent !== (on ? '放下手' : '捂耳朵')) b.firstChild!.textContent = on ? '放下手' : '捂耳朵';
  }
  get libraryOpen() { return !$('library').hidden; }
  toggleLibrary(open = !this.libraryOpen) {
    if (open === this.libraryOpen) return;
    $('library').hidden = !open;
    $('open-library').setAttribute('aria-expanded', String(open));
    if (open) { this.toggleSettings(false); this.openCard(this.current, $('open-library'), 0); } else this.closeCard(0);
  }

  /** 把拍好的图标画到所有用得上的地方 */
  private paint() {
    for (const c of document.querySelectorAll<HTMLCanvasElement>('canvas[data-icon]')) {
      const p = this.photos.get(c.dataset.icon!);
      if (!p || c.width === p.width) continue;
      c.width = c.height = p.width;
      c.getContext('2d')!.drawImage(p, 0, 0);
    }
  }
  /** 开场画面还在时逐个拍图标，不耽误进院子 */
  private takeIcons() {
    try { this.show = new Showcase($<HTMLCanvasElement>('stage')); } catch { return; } // 开不了第二个画布时只剩文字菜单
    const queue = [...CATALOG].sort((a, b) => Number(this.settings.bar.includes(b.id)) - Number(this.settings.bar.includes(a.id)));
    const next = () => {
      const e = queue.shift();
      if (!e) return;
      const c = document.createElement('canvas');
      this.show!.icon(e, c);
      this.photos.set(e.id, c);
      this.paint();
      setTimeout(next, 30);
    };
    setTimeout(next, 60);
  }
  private openCard(e: Entry, b: HTMLElement, wait: number) {
    clearTimeout(this.cardTimer);
    if (!this.show || this.show.grabbing) return;
    this.cardTimer = window.setTimeout(() => {
      const card = $('card'), docked = this.libraryOpen, r = (docked ? $('library') : b).getBoundingClientRect();
      card.hidden = false;
      card.classList.toggle('docked', docked);
      $('card-name').textContent = e.name; $('card-verb').textContent = e.verb;
      $('card-about').textContent = e.about; $('card-hint').textContent = e.hint;
      const w = card.offsetWidth, x = r.left + r.width / 2;
      // 烟花库开着时停靠在它右边，否则悬在按钮上方
      const left = Math.max(12, Math.min(innerWidth - w - 12, docked ? r.right + 12 : x - w / 2));
      card.style.left = `${left}px`; card.style.bottom = `${innerHeight - (docked ? r.bottom : r.top - 16)}px`;
      card.style.setProperty('--tip', `${x - left}px`);
      this.show!.show(e);
    }, wait);
  }
  closeCard(wait = 200) {
    clearTimeout(this.cardTimer);
    if (this.libraryOpen) return; // 库开着时右边一直留着预览
    this.cardTimer = window.setTimeout(() => {
      if (this.show?.grabbing) { this.closeCard(); return; } // 拖着转的时候手滑出去不关
      $('card').hidden = true; this.show?.hide();
    }, wait);
  }

  toggleSettings(open = $('settings').hidden) {
    if (open) this.toggleLibrary(false);
    $('settings').hidden = !open;
    $('open-settings').setAttribute('aria-expanded', String(open));
  }
  private changed() {
    try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* 隐私模式下忽略 */ }
    this.on.change(this.settings, this.muted);
  }
  hint(text: string, sec = 4) {
    clearTimeout(this.hintTimer);
    $('hint').textContent = text;
    this.hintTimer = window.setTimeout(() => { $('hint').textContent = ''; }, sec * 1000);
  }
}
