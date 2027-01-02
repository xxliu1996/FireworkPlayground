import { CATALOG, KINDS, type Entry } from '../fireworks/catalog';
import { TRACKS } from '../audio/Music';
import { Showcase } from './Showcase';

/** 下方“随手放”的格数，对应数字键 1–8 */
/** 手机（不算平板）：菜单一条滑到底放得下全部烟花，只支持竖着玩 */
export const PHONE = matchMedia('(hover: none) and (pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 600;
export const SLOTS = 8;
export interface Settings { volume: number; quality: 'auto' | 'high' | 'mid' | 'low'; quickFire: boolean; reduceFlash: boolean; bar: string[]; /** 放过哪些 */ seen: string[]; /** 已经会点火了 */ taught: boolean; /** 背景音乐的编号 */ music: string; musicVolume: number }
const KEY = 'firework-playground';
const find = (id: string) => CATALOG.find((e) => e.id === id);
export function loadSettings(): Settings {
  const d: Settings = { volume: 0.8, quality: 'auto', quickFire: false, reduceFlash: matchMedia('(prefers-reduced-motion: reduce)').matches, bar: CATALOG.slice(0, SLOTS).map((e) => e.id), seen: [], taught: false, music: 'shenyang', musicVolume: 0.45 };
  try {
    const s: Settings = { ...d, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
    // 存档里可能有以后改名或删掉的烟花
    const bar = Array.isArray(s.bar) ? [...new Set(s.bar)].filter(find).slice(0, SLOTS) : [];
    // 自己选的文件刷新后就没了
    if (s.music !== 'none' && !TRACKS.some((t) => t.id === s.music)) s.music = d.music;
    return { ...s, bar: bar.length ? bar : d.bar, seen: Array.isArray(s.seen) ? [...new Set(s.seen)].filter(find) : [] };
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
  private idle = -1;
  private shot?: { url: string; blob: Blob };
  private shotTimer = 0;
  current: Entry;

  constructor(readonly settings: Settings, private on: {
    select(e: Entry): void; sweep(): void; igniteAll(): void; closer(away: boolean): void; photo(): void; change(s: Settings, muted: boolean): void;
  }) {
    this.current = find(settings.bar.includes('fountain') ? 'fountain' : settings.bar[0]!)!;
    this.buildLibrary();
    $('closer').onclick = () => { this.on.closer(this.away); $('closer').blur(); };
    document.body.classList.toggle('phone', PHONE);
    this.slide($('bar'));
    this.drawBar();
    $('card').onpointerenter = () => clearTimeout(this.cardTimer);
    $('card').onpointerleave = () => this.closeCard();
    $('open-library').onclick = () => { this.toggleLibrary(); $('open-library').blur(); };
    this.takeIcons();
    const act = (id: string, fn: () => void) => { $(id).onclick = () => { fn(); $(id).blur(); }; };
    act('fold', () => this.fold());
    act('sweep', on.sweep); act('ignite-all', on.igniteAll); act('photo', on.photo);
    act('mute', () => this.toggleMute());
    act('open-settings', () => this.openSheet('settings')); act('open-guide', () => this.openSheet('fire')); act('intro-guide', () => this.openSheet('fire'));
    this.wireSheet();
    const vol = $<HTMLInputElement>('volume'), q = [...document.querySelectorAll<HTMLInputElement>('[name=quality]')],
      auto = $<HTMLInputElement>('quick-fire'), rf = $<HTMLInputElement>('reduce-flash'), rf0 = $<HTMLInputElement>('intro-flash');
    const percent = () => { $('volume-now').textContent = `${Math.round(settings.volume * 100)}%`; };
    vol.value = String(settings.volume); percent(); for (const r of q) r.checked = r.value === settings.quality; auto.checked = settings.quickFire; rf.checked = rf0.checked = settings.reduceFlash;
    vol.oninput = () => { settings.volume = +vol.value; percent(); if (this.muted) this.toggleMute(); this.changed(); };
    for (const r of q) r.onchange = () => { settings.quality = r.value as Settings['quality']; this.changed(); };
    auto.onchange = () => { settings.quickFire = auto.checked; this.changed(); };
    for (const c of [rf, rf0]) c.onchange = () => { settings.reduceFlash = rf.checked = rf0.checked = c.checked; this.changed(); };
  }

  // ───────── 大面板
  private wireSheet() {
    const sheet = $<HTMLDialogElement>('sheet');
    for (const b of sheet.querySelectorAll<HTMLButtonElement>('nav button')) b.onclick = () => this.openSheet(b.dataset.page!);
    $('sheet-close').onclick = () => sheet.close();
    sheet.onclick = (e) => { // 点面板外面也算关
      const r = sheet.getBoundingClientRect();
      if (e.target === sheet && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) sheet.close();
    };
    for (const i of sheet.querySelectorAll<HTMLElement>('[data-icons]')) i.innerHTML = i.dataset.icons!.split(' ').map(iconHtml).join('');
    $('hide-ui').onclick = () => { sheet.close(); this.toggleBare(true); };
    $('again').onclick = () => {
      sheet.close(); this.settings.taught = false; this.settings.quickFire = false; $<HTMLInputElement>('quick-fire').checked = false;
      this.changed(); this.pick('fountain');
    };
    $('reset-bar').onclick = () => { this.settings.bar = CATALOG.slice(0, SLOTS).map((e) => e.id); this.changed(); this.pick('fountain'); $('reset-bar').textContent = '已经恢复了'; setTimeout(() => { $('reset-bar').textContent = '下方菜单恢复原样'; }, 1800); };
    $('library-close').onclick = $('card-go').onclick = () => this.toggleLibrary(false);
    $('coach-skip').onclick = () => { this.learned(); $('coach-skip').blur(); };
    const full = $('full');
    full.hidden = !document.fullscreenEnabled;
    full.onclick = () => { full.blur(); void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().then(() => { if (PHONE) void (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('portrait').catch(() => {}); })).catch(() => this.hint('这个浏览器不让全屏')); };
    document.addEventListener('fullscreenchange', () => { full.setAttribute('aria-pressed', String(!!document.fullscreenElement)); full.lastElementChild!.textContent = document.fullscreenElement ? '退出' : '全屏'; });
    $('shot-save').onclick = () => {
      if (!this.shot) return;
      const name = `烟花-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}.png`, file = new File([this.shot.blob], name, { type: 'image/png' });
      // 手机浏览器大多存不了下载，交给系统的分享面板，里面有“存储图像”
      if (document.body.classList.contains('touch') && navigator.canShare?.({ files: [file] })) { navigator.share({ files: [file] }).then(() => this.closeShot(0), () => this.closeShot(8000)); return; }
      const a = document.createElement('a');
      a.href = this.shot.url; a.download = name; a.click();
      this.closeShot(3000); this.hint('照片已保存到下载文件夹');
    };
    $('shot-copy').onclick = () => {
      if (!this.shot) return;
      navigator.clipboard.write([new ClipboardItem({ 'image/png': this.shot.blob })]).then(() => { this.closeShot(0); this.hint('照片复制好了，去聊天窗口里粘贴'); }, () => this.hint('这个浏览器不让复制，试试“存到电脑”'));
    };
    $('shot-close').onclick = () => this.closeShot(0);
    $('shot').onpointerenter = () => clearTimeout(this.shotTimer);
    $('shot').onpointerleave = () => this.closeShot(5000);
  }
  get sheetOpen() { return $<HTMLDialogElement>('sheet').open; }
  openSheet(page: string) {
    const sheet = $<HTMLDialogElement>('sheet');
    this.toggleLibrary(false); this.closeCard(0);
    for (const s of sheet.querySelectorAll<HTMLElement>('section')) { s.hidden = s.dataset.page !== page; if (!s.hidden) s.scrollTop = 0; }
    for (const b of sheet.querySelectorAll<HTMLElement>('nav button')) { if (b.dataset.page === page) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
    if (!sheet.open) { sheet.showModal(); sheet.querySelector<HTMLElement>('[aria-current]')!.focus(); }
    sheet.querySelector('[aria-current]')!.scrollIntoView({ block: 'nearest', inline: 'center' });
  }
  toggleMute() {
    this.muted = !this.muted;
    $('mute').setAttribute('aria-pressed', String(this.muted));
    $('mute').lastElementChild!.textContent = this.muted ? '静音' : '声音';
    this.changed();
  }
  /** 手机上把烟花菜单收起来，只留一个小按钮写着手上拿的是什么 */
  private fold(on = !document.body.classList.contains('folded')) {
    document.body.classList.toggle('folded', on);
    $('fold').setAttribute('aria-expanded', String(!on)); $('fold').setAttribute('aria-label', on ? '拉出菜单' : '收起菜单');
  }
  get bare() { return document.body.classList.contains('bare'); }
  /** 藏起所有按钮，只看烟花 */
  toggleBare(on = !this.bare) {
    document.body.classList.toggle('bare', on);
    $('bare-tip').hidden = !on;
    if (on) { this.toggleLibrary(false); this.closeCard(0); setTimeout(() => { $('bare-tip').hidden = true; }, 3500); }
  }
  /** 拍好的照片先给看一眼，再决定存不存 */
  showShot(blob: Blob) {
    if (this.shot) URL.revokeObjectURL(this.shot.url);
    this.shot = { blob, url: URL.createObjectURL(blob) };
    $('shot').querySelector('img')!.src = this.shot.url;
    $('shot').hidden = false;
    this.closeShot(12000);
  }
  private closeShot(wait: number) {
    clearTimeout(this.shotTimer);
    this.shotTimer = window.setTimeout(() => { $('shot').hidden = true; if (this.shot) URL.revokeObjectURL(this.shot.url); this.shot = undefined; }, wait);
  }

  // ───────── 教点火
  get coaching() { return !this.settings.taught && !this.settings.quickFire && ['place', 'insert', 'hang'].includes(this.current.mode); }
  /** 走到第几步了：0 放下，1 按住，2 松手 */
  coach(step: number) {
    const c = $('coach');
    c.hidden = !this.coaching;
    if (c.hidden || c.dataset.step === `${step}${this.current.mode}`) return;
    c.dataset.step = `${step}${this.current.mode}`;
    $('coach-place').textContent = this.current.mode === 'hang' ? '点竹竿上的绿圆环，挂上去' : '点一下雪地，放下它';
    [...c.children].slice(0, 3).forEach((li, i) => { li.classList.toggle('now', i === step); li.classList.toggle('did', i < step); });
  }
  learned() { if (this.settings.taught) return; this.settings.taught = true; this.changed(); this.hint(PHONE ? '会了！想换别的，左右滑下面的菜单' : '会了！想换别的，点“烟花库”', 7); }
  /** 放过一种就盖个章 */
  mark(id: string) {
    const { seen } = this.settings;
    if (seen.includes(id)) return;
    seen.push(id); this.changed(); this.stamp();
    if (seen.length === CATALOG.length) this.hint(`${CATALOG.length} 种全放过了，这个年过得值！`, 9);
  }
  private stamp() {
    const { seen, bar } = this.settings;
    for (const t of document.querySelectorAll<HTMLElement>('.tile')) t.classList.toggle('seen', seen.includes(t.dataset.id!));
    $('library-count').textContent = `放过 ${seen.length}/${CATALOG.length}${PHONE ? '' : `　下方 ${bar.length}/${SLOTS}`}`;
  }
  /** 还有几个没点 */
  setIdle(n: number) {
    if (n === this.idle) return;
    this.idle = n; $('idle-count').textContent = String(n); $('idle-count').hidden = !n; $('ignite-all').classList.toggle('none', !n);
  }

  // ───────── 下方菜单
  private wire(b: HTMLElement, e: Entry) {
    b.onpointerenter = (ev) => { if (ev.pointerType !== 'touch') this.openCard(e, b, $('card').hidden ? 140 : 0); };
    b.onpointerleave = () => this.closeCard();
    b.onfocus = () => { if (b.matches(':focus-visible')) this.openCard(e, b, 0); };
    b.onblur = () => { if (!b.matches(':hover')) this.closeCard(); };
  }
  /** 手机上用手指拖菜单。自己算位置，因为 iPhone 的自带滑动在这种浮层里不可靠 */
  private slide(bar: HTMLElement) {
    let from: { id: number; x: number; left: number } | undefined, moved = false, v = 0, x = 0, t = 0, raf = 0;
    bar.addEventListener('pointerdown', (e) => {
      cancelAnimationFrame(raf); moved = false; v = 0;
      if (bar.scrollWidth > bar.clientWidth) { from = { id: e.pointerId, x: e.clientX, left: bar.scrollLeft }; x = e.clientX; t = e.timeStamp; }
    });
    bar.addEventListener('pointermove', (e) => {
      if (from?.id !== e.pointerId) return;
      if (!moved && Math.abs(e.clientX - from.x) > 7) { moved = true; bar.setPointerCapture(e.pointerId); }
      if (!moved) return;
      bar.scrollLeft = from.left - (e.clientX - from.x);
      const dt = Math.max(1, e.timeStamp - t);
      v += ((x - e.clientX) / dt - v) * Math.min(1, dt / 40); x = e.clientX; t = e.timeStamp;
    });
    const end = (e: PointerEvent) => {
      if (from?.id !== e.pointerId) return;
      from = undefined;
      if (!moved || e.timeStamp - t > 80) return; // 停住了再松手，就不再往前溜
      let last = performance.now(), at = bar.scrollLeft;
      const glide = (now: number) => { const dt = Math.min(40, now - last); last = now; at += v * dt; v *= Math.exp(-dt / 300); bar.scrollLeft = at; if (Math.abs(v) > 0.02) raf = requestAnimationFrame(glide); };
      raf = requestAnimationFrame(glide);
    };
    bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
    bar.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); moved = false; } }, true);
  }
  private drawBar() {
    const bar = $('bar'), left = bar.scrollLeft, top = bar.scrollTop;
    bar.replaceChildren(...(PHONE ? CATALOG.map((e) => e.id) : this.settings.bar).map((id, i) => {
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
    bar.scrollLeft = left; bar.scrollTop = top; // 手机上菜单能滑，别每次跳回开头
    bar.querySelector('[aria-checked=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.paint();
    for (const t of document.querySelectorAll<HTMLElement>('.tile')) {
      const id = t.dataset.id!, on = this.settings.bar.includes(id), pin = t.querySelector<HTMLButtonElement>('.pin')!;
      t.classList.toggle('on', on); t.classList.toggle('current', id === this.current.id);
      pin.textContent = on ? '✓' : '+';
      pin.setAttribute('aria-pressed', String(on));
      pin.title = on ? '从下方移走' : '放到下方';
      pin.setAttribute('aria-label', `${pin.title}：${find(id)!.name}`);
    }
    this.stamp();
  }
  /** 按数字键选下方第 i 格 */
  slot(i: number) { const id = this.settings.bar[i]; if (id) this.pick(id); }
  /** 选中一种烟花；不在下方就顺便放进去 */
  pick(id: string) {
    const e = find(id);
    if (!e) return;
    this.recent = [...this.recent.filter((x) => x !== id), id];
    this.current = e; $('fold-name').textContent = e.name;
    const out = PHONE || this.settings.bar.includes(id) ? undefined : this.pin(id);
    this.drawBar();
    if (out || !this.coaching) this.hint(out ? `下方满了，换下了“${out}”。${e.hint}` : e.hint, 9);
    else this.hint('');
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
      use.onclick = () => { this.pick(e.id); this.openCard(e, use, 0); };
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
  get libraryOpen() { return !$('library').hidden; }
  toggleLibrary(open = !this.libraryOpen) {
    if (open === this.libraryOpen) return;
    $('library').hidden = !open;
    $('open-library').setAttribute('aria-expanded', String(open));
    if (open) { this.openCard(this.current, $('open-library'), 0); } else this.closeCard(0);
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
      const left = Math.max(12, Math.min(innerWidth - w - 12, docked ? r.right - w - 20 : x - w / 2));
      card.style.left = `${left}px`; card.style.bottom = `${innerHeight - (docked ? r.top + 16 + card.offsetHeight : r.top - 16)}px`;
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

  save() { try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* 隐私模式下忽略 */ } }
  changed() {
    this.save();
    this.on.change(this.settings, this.muted);
  }
  hint(text: string, sec = 4) {
    clearTimeout(this.hintTimer);
    $('hint').textContent = text;
    this.hintTimer = window.setTimeout(() => { $('hint').textContent = ''; }, sec * 1000);
  }
}
