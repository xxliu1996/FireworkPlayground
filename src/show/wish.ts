/** 祝福链接：内容全写在网址 # 后面，不经过任何服务器 */
export interface Wish { to: string; from: string; text: string; /** 在天上拼出来的字，一到四个 */ sky: string; music: string }
export const SKY = ['新年快乐', '万事如意', '平安喜乐', '恭喜发财'];
export const LIMIT = { to: 12, from: 12, text: 60, sky: 4 };
export const SHOW_MUSIC = ['zarathustra', 'shenyang', 'none'];

/** 链接谁都能改，所以读进来的每个字段都要当成不可信的内容清理一遍 */
const clean = (v: unknown, max: number) => [...(typeof v === 'string' ? v : '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').trim()].slice(0, max).join('').trim();
export function tidy(w: Partial<Record<keyof Wish, unknown>>): Wish {
  return {
    to: clean(w.to, LIMIT.to), from: clean(w.from, LIMIT.from), text: clean(w.text, LIMIT.text),
    sky: clean(typeof w.sky === 'string' ? w.sky.replace(/\s+/g, '') : '', LIMIT.sky) || SKY[0]!,
    music: SHOW_MUSIC.includes(w.music as string) ? (w.music as string) : SHOW_MUSIC[0]!,
  };
}
export function encode(w: Wish): string {
  const t = tidy(w), bytes = new TextEncoder().encode(JSON.stringify([t.to, t.from, t.text, t.sky, t.music]));
  return '#w=' + btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function decode(hash: string): Wish | undefined {
  const m = /^#w=([\w-]{4,2000})/.exec(hash);
  if (!m) return;
  try {
    const raw = atob(m[1]!.replace(/-/g, '+').replace(/_/g, '/')), a: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(raw, (c) => c.charCodeAt(0))));
    if (!Array.isArray(a)) return;
    return tidy({ to: a[0], from: a[1], text: a[2], sky: a[3], music: a[4] });
  } catch { return; }
}

/** 抬头里自带的标点去掉，免得写出“妈妈：：” */
export const addressee = (w: Wish) => w.to.replace(/[：:，,。！!、\s]+$/u, '');
/** 竖着写时一句一列，列尾的逗号句号省掉；句子太多太长就返回一整段，自动换列 */
export function columns(text: string): string[] {
  const parts = (text.match(/[^，。！？；、,!?;]+[，。！？；、,!?;]*/gu) ?? [text]).map((x) => x.trim().replace(/[，。；、,;]+$/u, '')).filter(Boolean);
  return parts.length > 1 && parts.length <= 5 && parts.every((x) => [...x].length <= 11) ? parts : [text];
}
/** 落款用的干支年。下半年写的算下一个春节 */
export function spring(now: Date): string {
  const y = now.getFullYear() + (now.getMonth() > 6 ? 1 : 0) - 4;
  return `${'甲乙丙丁戊己庚辛壬癸'[y % 10]}${'子丑寅卯辰巳午未申酉戌亥'[y % 12]}新春`;
}
