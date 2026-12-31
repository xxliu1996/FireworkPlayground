import { CATALOG, type Entry } from '../fireworks/catalog';

const ICONS: Record<string, string> = {
  sparkler: '<path d="M8 40 27 21" stroke="#aab" stroke-width="2.5"/><g stroke="#ffce55" stroke-width="2.5"><path d="M31 11V4M31 23v7M25 17h-7M37 17h7M27 13l-5-5M35 13l5-5M35 21l5 5"/></g><circle cx="31" cy="17" r="4" fill="#fff3c9"/>',
  snapper: '<path d="M24 40c-9 0-12-6-10-11 2-6 7-7 8-15l-3-7h10l-3 7c1 8 6 9 8 15 2 5-1 11-10 11Z" fill="#f2e6d8"/><path d="M21 14h6" stroke="#c4231f" stroke-width="3"/>',
  rocket: '<path d="M26 22v22" stroke="#d6a667" stroke-width="2.5"/><path d="M18 14h9v20h-9z" fill="#e5342b"/><path d="m17 14 5.500-10L28 14z" fill="#3fb56d"/><path d="M18 21h9" stroke="#ffce55" stroke-width="3"/>',
  fountain: '<path d="M18 28h12l4 15H14z" fill="#3560c4"/><path d="M16 36h16" stroke="#ffce55" stroke-width="3"/><g stroke="#e8eefc" stroke-width="2.500" fill="none"><path d="M24 25V5M21 25C20 14 16 10 11 9M27 25c1-11 5-15 10-16M20 26c-3-6-7-8-11-7M28 26c3-6 7-8 11-7"/></g>',
  crackers: '<path d="M24 3v41" stroke="#ffce55" stroke-width="2"/><g stroke="#e5342b" stroke-width="5"><path d="m22 11-8 5M26 11l8 5M22 20l-8 5M26 20l8 5M22 29l-8 5M26 29l8 5"/></g>',
  cake: '<path d="M9 24h30v20H9z" fill="#c4231f"/><path d="M9 24h30v5H9z" fill="#ffce55"/><g stroke-width="2.500"><path d="M24 20V6M18 20 12 9M30 20l6-11" stroke="#ffce55"/></g><circle cx="24" cy="5" r="3" fill="#7fd3ff"/><circle cx="11" cy="8" r="3" fill="#ff7fb0"/><circle cx="37" cy="8" r="3" fill="#8fe39a"/>',
  bees: '<path d="M22 22C14 12 4 14 5 20s10 7 17 4M26 24c8 10 18 8 17 2s-10-7-17-4" fill="#f2cf1d"/><path d="m18 32 12-18" stroke="#3b74d8" stroke-width="7" stroke-linecap="butt"/><g stroke="#ffb04a" stroke-width="2.500"><path d="m16 36-3 5M20 38v6M12 34l-5 3"/></g>',
  spinners: '<circle cx="24" cy="24" r="9" fill="#c9241f"/><path d="M19 22h10M19 27h10" stroke="#ffce55" stroke-width="3"/><g stroke-width="3" fill="none"><path d="M24 9c8-3 14 1 16 7" stroke="#ff7f7f"/><path d="M38 27c-1 9-7 13-13 13" stroke="#8fe39a"/><path d="M11 32C6 25 8 17 13 13" stroke="#fff3c9"/></g>',
  hen: '<path d="M8 17c0-6 9-8 11-1 2 6 9 7 14 3l6-7c3 9 1 24-14 25C13 38 8 30 9 21l-5-2z" fill="#d98a2e"/><path d="M10 11c-1-5 3-4 4-2 1-4 5-2 4 2z" fill="#e5342b"/><circle cx="13" cy="16" r="1.800" fill="#201510"/><ellipse cx="38" cy="36" rx="6.500" ry="8" fill="#ff8f9d"/>',
  dog: '<path d="M4 18c2-4 6-4 8-9l4 4c5 2 5 6 9 7 7 0 11 4 12 9l4-7v9c-2 3-4 4-4 9H26l2-6-7-3v9h-7l1-13c-5 0-9-3-11-9z" fill="#dc9f4a"/><circle cx="12" cy="17" r="1.800" fill="#201510"/><path d="M38 33c5 2 0 5 3 7s5 1 5 4" stroke="#8a8078" stroke-width="4"/>',
};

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
  current: Entry = CATALOG[3]!;

  constructor(readonly settings: Settings, private on: {
    select(e: Entry): void; sweep(): void; igniteAll(): void; photo(): void; change(s: Settings, muted: boolean): void;
  }) {
    CATALOG.forEach((e, i) => {
      const b = document.createElement('button');
      b.setAttribute('role', 'radio');
      b.dataset.id = e.id;
      b.innerHTML = `<kbd>${(i + 1) % 10}</kbd><svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" aria-hidden="true">${ICONS[e.id]}</svg><span>${e.name}</span><small>${e.verb}</small>`;
      b.onclick = () => { this.select(i); b.blur(); };
      this.buttons.push(b);
      $('bar').append(b);
    });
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
