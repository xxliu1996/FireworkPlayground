import { TRACKS } from '../audio/Music';
import { encode, HOURS, LIMIT, SHOW_MUSIC, SKY, tidy, type Wish } from '../show/wish';
import { $, type Hud } from './hud';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') => { const e = document.createElement(tag); e.textContent = text; e.className = cls; return e; };
const link = (text: string, href: string) => { const a = el('a', text); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; };
/** 曲名、演奏者、许可，点得开 */
export function credit(id: string): Node[] {
  const t = TRACKS.find((x) => x.id === id);
  return t ? [`音乐：${t.name}，`, link(t.by, t.source), '，', link(t.license, t.licenseUrl)].map((x) => (typeof x === 'string' ? document.createTextNode(x) : x)) : [];
}
/** 祝福里用到的曲子：日出放完会接着放 Shenyang */
export const showCredit = (music: string): Node[] => (music === 'zarathustra' ? [...credit(music), el('br'), ...credit('shenyang')] : credit(music));

const TEXTS = ['新的一年，平平安安，顺顺利利。', '愿你岁岁常欢愉，年年皆胜意。', '不能回家陪你，先放一场烟花给你看。', '过去一年辛苦了，新年一起发财！'];
const box = (id: string) => $<HTMLInputElement>(id);

/** “写祝福”那一页 */
export function wireWish(hud: Hud, preview: (w: Wish) => void) {
  for (const [id, k] of [['wish-to', 'to'], ['wish-from', 'from'], ['wish-text', 'text'], ['wish-sky', 'sky']] as const) box(id).maxLength = LIMIT[k];
  const chips = (id: string, list: string[], into: string) => $(id).replaceChildren(...list.map((t) => { const b = el('button', t); b.type = 'button'; b.onclick = () => { box(into).value = t; stale(); }; return b; }));
  chips('wish-skies', SKY, 'wish-sky'); chips('wish-texts', TEXTS, 'wish-text');
  box('wish-text').value = TEXTS[0]!; box('wish-sky').value = SKY[0]!;
  $('wish-music').replaceChildren(...SHOW_MUSIC.map((id) => { const o = el('option', TRACKS.find((t) => t.id === id)?.name ?? '不放音乐'); o.value = id; return o; }));
  const read = () => tidy({ to: box('wish-to').value, from: box('wish-from').value, text: box('wish-text').value, sky: box('wish-sky').value, music: box('wish-music').value });
  const url = () => location.origin + location.pathname + encode(read());
  const note = $('wish-note');
  const stale = () => { $('wish-out').hidden = true; note.textContent = ''; $('wish-credit').replaceChildren(...showCredit(box('wish-music').value)); };
  $('wish-form').oninput = stale; stale();
  const shown = () => { $('wish-out').hidden = false; return (box('wish-url').value = url()); };
  const copy = async () => {
    const link = shown();
    try { await navigator.clipboard.writeText(link); note.textContent = `链接复制好了，去聊天窗口里粘贴。${HOURS} 小时内有效`; }
    catch { box('wish-url').focus(); box('wish-url').select(); note.textContent = '这个浏览器不让自动复制，长按上面的链接来复制'; }
  };
  $('wish-form').onsubmit = (e) => { e.preventDefault(); void copy(); };
  $('wish-try').onclick = () => { $<HTMLDialogElement>('sheet').close(); preview(read()); };
  $('wish-share').hidden = !navigator.share;
  $('wish-share').onclick = () => {
    const link = shown(), w = read();
    void navigator.share({ title: '请你看烟花', text: `${w.to ? `${w.to}，` : ''}请你看一场烟花`, url: link }).catch((e: Error) => { if (e.name !== 'AbortError') void copy(); });
  };
  $('open-wish').onclick = () => { hud.openSheet('wish'); $('open-wish').blur(); };
}

/** “音乐”那一页；每一首都把来源标在旁边 */
export function wireMusic(hud: Hud, own: (f: File) => void) {
  const s = hud.settings, file = box('music-file'), list = $('tracks');
  const row = (id: string, name: string, note: string, ...more: (Node | string)[]) => {
    const l = el('label', '', 'track'), r = el('input'), d = el('div'), p = el('small');
    r.type = 'radio'; r.name = 'music'; r.value = id; r.checked = s.music === id;
    p.append(note, ...more);
    d.append(el('b', name), p); l.append(r, d);
    r.onchange = () => { s.music = id; hud.save(); hud.changed(); };
    return l;
  };
  const mine = row('own', '用自己的音乐', '从手机或电脑里选一个音频文件。只在你这里播放，不会上传，刷新后要重新选'), pick = mine.querySelector('input')!;
  pick.onclick = () => file.click();
  pick.onchange = () => { paint(); };
  const paint = () => { for (const r of list.querySelectorAll<HTMLInputElement>('input')) r.checked = r.value === s.music; };
  file.onchange = () => {
    const f = file.files?.[0];
    if (!f) return;
    own(f); s.music = 'own'; mine.querySelector('b')!.textContent = `自己的：${f.name}`; file.value = '';
    hud.changed(); paint();
  };
  list.replaceChildren(...TRACKS.map((t) => row(t.id, t.name, `${t.note}。`, document.createElement('br'), link(t.by, t.source), '，', link(t.license, t.licenseUrl))), mine, row('none', '不放音乐', '只听鞭炮声'));
  const v = box('music-volume'); v.value = String(s.musicVolume);
  v.oninput = () => { s.musicVolume = +v.value; hud.changed(); };
}
