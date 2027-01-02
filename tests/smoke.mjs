// 用真实 Chrome 燃放并截图。各场景互相独立，可并行：
//   node tests/smoke.mjs                 全部场景，同时跑 2 个（再多会互相抢显卡，反而更慢）
//   node tests/smoke.mjs menu sky        只跑指定场景
//   node tests/smoke.mjs --perf [ballet] 单独测帧率，可加一种最费的（不要和别的一起跑）
//   URL=... OUT=... 可改网址和截图目录
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const url = process.env.URL ?? 'http://localhost:4173/';
const out = process.env.OUT ?? 'node_modules/.smoke';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--mute-audio'] });

async function open(name, query = '', opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 810 }, ...opts });
  // 大多数场景只看燃放，放下就点；lighting 场景才拿香
  if (name !== 'lighting') await ctx.addInitScript(() => { const k = 'firework-playground', s = JSON.parse(localStorage.getItem(k) ?? '{}'); if (s.quickFire === undefined) localStorage.setItem(k, JSON.stringify({ ...s, quickFire: true })); });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  await page.goto(`${url}?debug&calm&seed=11${query}`);
  await page.click('#start:enabled');
  await page.waitForSelector('#intro', { state: 'hidden' });
  return {
    page, errors,
    shot: (n) => page.screenshot({ path: `${out}/${name}-${n}.png` }),
    go: (s) => page.evaluate((x) => window.__fp.advance(x), s),
    hold: () => page.evaluate(() => { window.__fp.probe.hold = true; }),
    pick: (id) => page.evaluate((x) => window.__fp.pick(x), id),
    info: () => page.evaluate(() => window.__fp.info()),
    ok: (c, m) => { if (!c) errors.push('断言失败：' + m); },
  };
}

const phone = ([width, height]) => ({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
/** 真的用手指操作一遍 */
async function fingers({ page, shot, go, hold, pick, ok }) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const fp = (f) => page.evaluate(f), { width: w, height: h } = page.viewportSize();
  const fits = async (when) => {
    const bad = await fp(() => [...document.querySelectorAll('#hud button, #library button, #sheet[open] button, #sheet-close, #coach')].filter((b) => {
      const r = b.getBoundingClientRect();
      if (!r.width || b.closest('#bar, #library-grid, #sheet > section, #sheet > nav') || !b.checkVisibility()) return false;
      return r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5;
    }).map((b) => b.id || b.textContent));
    ok(!bad.length, `${when}：按钮跑出屏幕 ${bad}`);
    ok(await fp(() => document.documentElement.scrollWidth <= innerWidth), `${when}：页面能左右滑`);
  };
  await fp(() => { const s = window.__fp.hud.settings; s.quickFire = false; }); await hold(); await go(1); await fits('院子');
  // 点一下放，按住点火，松手跑
  const spot = [w * 0.52, h * 0.62];
  await touch('touchStart', spot); await touch('touchEnd'); await go(0.3);
  ok(await fp(() => window.__fp.items.length) === 1, '点一下没放下烟花');
  const at = await fp(() => { const { items, camera } = window.__fp, v = items[0].group.position.clone(); v.y += 0.2; v.project(camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; });
  await touch('touchStart', [at[0] + 8, at[1]]);
  ok(await fp(() => !!window.__fp.lighter.target), '手指按住没去点火');
  await go(1.5); await shot('light');
  for (let i = 0; i < 12 && !(await fp(() => window.__fp.lighter.lit)); i++) await go(0.5);
  await touch('touchEnd'); await go(3); await shot('burn');
  ok(await fp(() => window.__fp.items[0].state !== 'idle'), '没点着');
  // 一根手指转头：画面跟手
  const yaw = () => fp(() => window.__fp.look.yaw), y0 = await yaw();
  await touch('touchStart', [w * 0.5, h * 0.3]); for (const k of [0.55, 0.6, 0.65, 0.7]) await touch('touchMove', [w * k, h * 0.3]); await touch('touchEnd');
  ok(Math.abs(await yaw() - y0) > 0.03, '拖动没转视角');
  ok(await fp(() => window.__fp.items.length) === 1, '拖动时误放了烟花');
  // 两根手指张开走近
  const z = () => fp(() => window.__fp.camera.position.z), z0 = await z();
  await touch('touchStart', [w * 0.45, h * 0.5]); await touch('touchStart', [w * 0.45, h * 0.5], [w * 0.55, h * 0.5]);
  for (const k of [0.05, 0.12, 0.2, 0.28]) await touch('touchMove', [w * (0.45 - k), h * 0.5], [w * (0.55 + k), h * 0.5]);
  await touch('touchEnd'); await go(1.5);
  ok(await z() < z0 - 0.3, `两指张开没走近 ${z0} → ${await z()}`);
  ok(await fp(() => window.__fp.items.length) === 1, '两指操作误放了烟花');
  await fp(() => window.__fp.stepBack()); await go(3);
  // 仙女棒按住就着，松手就灭；鞭炮自动转到竹竿
  await pick('sparkler'); await touch('touchStart', [w * 0.5, h * 0.45]); await touch('touchMove', [w * 0.6, h * 0.4]); await go(0.8); await shot('sparkler'); await touch('touchEnd');
  await pick('crackers'); await go(2.5); await shot('pole');
  await pick('rocket'); ok(await page.isVisible('#tilt-box'), '没有角度按钮'); await fits('窜天猴');
  await page.tap('#tilt-open'); await page.waitForTimeout(150);
  await fp(() => { const t = document.getElementById('tilt'); t.value = '0.6'; t.dispatchEvent(new Event('input')); });
  ok(await page.isVisible('#tilt') && (await page.textContent('#tilt-now')).includes('34'), '角度滑块没拉出来'); await fits('角度'); await shot('tilt');
  ok(await fp(() => document.querySelector('.row').getBoundingClientRect().height < 140), '底部菜单太高');
  await page.tap('#fold'); ok(!(await page.isVisible('#bar')), '菜单没收起来'); await fits('收起'); await shot('folded'); await page.tap('#fold'); ok(await page.isVisible('#bar'), '菜单没拉出来');
  // 菜单能滑到最后一样，滑动不误选，松手还会溜一段
  const bar = () => fp(() => { const b = document.getElementById('bar'); return { at: b.scrollLeft, end: b.scrollWidth - b.clientWidth, n: b.children.length, y: b.getBoundingClientRect().top + 40, now: window.__fp.hud.current.id }; });
  await page.waitForTimeout(200);
  const b0 = await bar(); ok(b0.n === 19, `菜单应有 19 样，实际 ${b0.n}`);
  await touch('touchStart', [w * 0.8, b0.y]); for (const k of [0.7, 0.55, 0.4, 0.25]) { await touch('touchMove', [w * k, b0.y]); await page.waitForTimeout(16); } await touch('touchEnd');
  const b1 = await bar(); await page.waitForTimeout(500); const b2 = await bar();
  ok(b1.at > b0.at + w * 0.4 && b2.at > b1.at + 20, `菜单滑不动 ${b0.at} → ${b1.at} → ${b2.at}`); ok(b2.now === 'rocket', '滑动时误选了烟花');
  for (let i = 0; i < 6; i++) { await touch('touchStart', [w * 0.9, b0.y]); await touch('touchMove', [w * 0.5, b0.y]); await touch('touchMove', [w * 0.1, b0.y]); await touch('touchEnd'); await page.waitForTimeout(60); }
  await page.waitForTimeout(400); const b3 = await bar(); ok(b3.at >= b3.end - 2, '滑不到最后一样'); await shot('bar');
  await page.touchscreen.tap(w - 50, b0.y); ok((await bar()).now === 'dog', '点最后一样没选中');
  // 烟花库
  await page.tap('#open-library'); await page.waitForTimeout(400); await fits('烟花库');
  await page.locator('.tile .use').nth(8).tap(); await page.waitForTimeout(300); await shot('library');
  await page.tap('#library-close'); ok(!(await page.isVisible('#library')), '叉号关不上烟花库'); await page.tap('#open-library'); await page.waitForTimeout(300);
  await page.tap('#card-go'); ok(!(await page.isVisible('#library')), '烟花库没关上');
  await page.tap('#open-settings'); for (const p of ['wish', 'music', 'ways', 'yard', 'keys', 'about']) { await page.tap(`#sheet [data-page=${p}]`); await fits(p); await shot(p); }
  await page.tap('#sheet-close');
  // 玩到一半转屏
  await page.setViewportSize({ width: h, height: w }); await page.waitForTimeout(450); await shot('turned');
  ok(await page.isVisible('#upright') && await fp(() => !!document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest('#upright')), '横过来应提示竖着玩');
  await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(450); await fits('转回来');
  ok(!(await page.isVisible('#upright')), '竖回来提示没消失');
  ok(await fp(() => window.__fp.items.length) === 1 && await fp(() => Math.abs(window.__fp.camera.aspect - innerWidth / innerHeight) < 0.01), '转回来后院子不对');
}

/** 写祝福 → 复制链接 → 对方点开看完 → 进院子 */
async function wish({ page, shot, go, hold, ok }, tall) {
  const tap = (s) => (tall ? page.tap(s) : page.click(s)), fp = (f, a) => page.evaluate(f, a);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  ok(await fp(() => window.__fp.music.id) === 'shenyang', '进院子应有背景音乐');
  await tap('#open-wish'); await shot('form');
  await page.fill('#wish-to', '妈妈'); await page.fill('#wish-from', '小明'); await page.fill('#wish-text', '<b>不能回家，先放场烟花给你看。');
  await page.locator('#wish-skies button').nth(2).click();
  await page.locator('#wish-form button.main').click(); await page.waitForSelector('#wish-out:not([hidden])');
  const link = await page.inputValue('#wish-url'); ok(/#w=[\w-]+$/.test(link), '链接不对 ' + link); await shot('link');
  // 过了 24 小时再打开
  ok((await page.textContent('#wish-note')).includes('24 小时'), '没说有效期');
  const stale = JSON.parse(Buffer.from(link.split('#w=')[1], 'base64url')); stale[5] -= 24 * 3600 + 5;
  await page.goto(link.split('#')[0] + '?debug&calm&late#w=' + Buffer.from(JSON.stringify(stale)).toString('base64url'));
  await page.waitForSelector('#start:enabled'); ok((await page.textContent('#intro-title')) === '祝福已过期', '过期的链接不该能看'); await shot('late');
  await tap('#start'); await page.waitForSelector('#intro', { state: 'hidden' }); ok(await page.isVisible('#hud') && !(await page.isVisible('#show')), '过期后应进普通院子');
  // 对方打开
  await page.goto(link.replace('#', '?debug&calm&seed=7#'));
  await page.waitForSelector('#start:enabled'); ok((await page.textContent('#intro-title')) === '妈妈 亲启' && (await page.textContent('#intro-sub')).includes('小明'), '开场没写是谁送的'); ok(/Milman.*MacLeod/.test(await page.textContent('#intro-credit')), '没注明音乐来源'); await shot('open');
  await tap('#start'); await page.waitForSelector('#intro', { state: 'hidden' }); await page.waitForTimeout(900);
  ok(await fp(() => window.__fp.music.time > 0), '音乐没响'); await hold();
  // 抬完头以后，每一帧的镜头都该一动不动
  await fp(() => { const f = window.__fp, m = (window.__tilt = { min: 9, max: -9, n: 0 }), old = f.camera.updateMatrixWorld; f.camera.updateMatrixWorld = function (...a) { if (f.show?.t > 16) for (const v of [this.rotation.x + this.rotation.y * 3 + this.rotation.z * 7]) { m.min = Math.min(m.min, v); m.max = Math.max(m.max, v); m.n++; } return old.apply(this, a); }; });
  const to = async (t) => { const now = await fp(() => window.__fp.show.t); await go(t - now); };
  ok(!(await page.isVisible('#hud')), '看祝福时不该有菜单');
  for (const t of [4, 12.6, 26.8, 30.8, 46.2, 60.8, 65.2, 68, 71, 74.2, 78.6, 90.2, 98.3, 112, 151.9, 160.6]) { await to(t); await shot('t' + t); }
  ok(await fp(() => window.__tilt.max - window.__tilt.min < 1e-6 && window.__tilt.n > 5000), '镜头没稳住');
  const n = await fp(() => window.__fp.items.length); await page.mouse.click(200, 400); ok(await fp(() => window.__fp.items.length) === n, '看祝福时误放了烟花');
  await to(164.1).catch(() => {}); await page.waitForSelector('#ending:not([hidden])'); await page.waitForTimeout(1000);
  ok((await page.textContent('#ending-text')).startsWith('<b>不能回家先放场'), '祝福语没按原文显示'); await shot('ending');
  await tap('#ending-play'); ok(await page.isVisible('#hud') && await fp(() => window.__fp.items.length === 0 && !location.hash && window.__fp.music.id === 'shenyang'), '没回到院子');
  // 院子里预览另一套
  await tap('#open-wish'); await page.selectOption('#wish-music', 'shenyang'); await tap('#wish-try'); for (const t of [17.5, 48, 60.7]) { await to(t); await shot('s' + t); }
  await tap('#show-skip'); await tap('#ending-write'); ok(await page.isVisible('#wish-form'), '没回到写祝福'); await tap('#sheet [data-page=music]'); await shot('music');
  await page.locator('.track input[value=none]').click(); ok(await fp(() => window.__fp.music.id) === 'none', '音乐没关掉');
}

/** 放完的会自己消失，所以看放完过几个，并且院子里没有还在放的 */
const over = (i, n) => i.fired >= n && i.items.every((x) => x === 'spent');

const scenes = {
  wish: (t) => wish(t, false),
  phonewish: (t) => wish(t, true),
  phone: fingers,
  async ground(t) {
    await t.page.mouse.click(620, 560); await t.go(6); await t.shot('fountain');
    t.ok((await t.info()).items[0] === 'burning', '喷泉应在燃烧');
    await t.page.keyboard.press('2'); await t.page.mouse.click(860, 600); await t.go(0.72); await t.shot('snapper');
    await t.go(16); t.ok(over(await t.info(), 1), '喷泉应燃尽');
    await t.page.keyboard.press('KeyC'); t.ok((await t.info()).items.length === 0, '扫地后应清空');
    await t.page.click('#photo'); await t.go(0.1); await t.page.waitForSelector('#shot'); await t.shot('photo');
    const [dl] = await Promise.all([t.page.waitForEvent('download'), t.page.click('#shot-save')]);
    t.ok(dl.suggestedFilename().endsWith('.png'), '应下载照片');
  },
  async hand(t) {
    await t.page.keyboard.press('1');
    await t.page.mouse.move(700, 250); await t.page.mouse.down();
    for (let i = 0; i <= 46; i++) { const a = i / 46 * Math.PI * 2; await t.page.mouse.move(700 + 190 * Math.sin(a) ** 3, 360 - 12 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))); }
    await t.shot('sparkler'); await t.page.mouse.up();
    await t.page.keyboard.press('5'); await t.page.mouse.click(1130, 330); await t.go(4.5); await t.shot('crackers');
    await t.go(9); await t.shot('crackers-end'); const left = (await t.info()).paper;
    t.ok(over(await t.info(), 1), '鞭炮应挂上并炸完'); t.ok(left > 200, '刚炸完应有一地纸屑：' + left);
    await t.go(16); await t.shot('tidy'); const i = await t.info(); t.ok(!i.items.length && !i.paper, `空壳和纸屑应自己消失：${i.items} ${i.paper}`);
  },
  async sky(t) {
    await t.page.keyboard.press('3'); await t.page.mouse.click(780, 520); await t.go(2.55); await t.shot('rocket'); await t.go(5);
    t.ok(over(await t.info(), 1), '窜天猴应升空');
    await t.page.keyboard.press('6'); await t.go(2); await t.page.mouse.click(720, 545); await t.go(1);
    for (let i = 0; i < 8; i++) { await t.go(2.13); await t.shot(`cake-${i}`); }
    await t.go(8); t.ok(over(await t.info(), 2), '礼花应放完');
  },
  async critters(t) {
    await t.hold();
    for (const [id, x] of [['bees', 420], ['spinners', 640], ['hen', 830], ['dog', 1010]]) { await t.pick(id); await t.page.mouse.click(x, 575); }
    t.ok((await t.info()).items.length === 4, '四样都应放下');
    for (let i = 0; i < 4; i++) { await t.go(2.1); await t.shot(String(i)); }
    await t.go(10); await t.shot('end'); t.ok(over(await t.info(), 4), '都应放完');
  },
  async menu(t) {
    // 图标都拍好了，不是空白。这里只看菜单，院子用低画质省显卡
    await t.page.evaluate(() => { document.querySelector('[name=quality][value=low]').click(); });
    await t.page.waitForFunction(() => [...document.querySelectorAll('#bar canvas')].every((c) => c.width === 144), null, { timeout: 15000 });
    t.ok(await t.page.evaluate(() => [...document.querySelectorAll('#bar canvas')].every((c) => c.getContext('2d').getImageData(0, 0, 144, 144).data.filter((v, i) => i % 4 === 3 && v > 200).length > 300)), '图标不应是空白');
    const seen = () => t.page.evaluate(() => document.getElementById('card').hidden ? '' : document.getElementById('card-name').textContent);
    const names = await t.page.$$eval('#bar span', (s) => s.map((x) => x.textContent));
    for (let i = 0; i < names.length; i++) {
      await t.page.hover(`#bar button:nth-child(${i + 1})`); await t.page.waitForTimeout(i ? 350 : 500);
      const name = await seen(); t.ok(name === names[i], `悬停 ${names[i]} 应显示它的卡片，实际：${name}`);
      await t.shot(`${i}`);
    }
    // 移到卡片上不会关，可以拖着转；移开才关
    const b = await t.page.locator('#stage').boundingBox();
    await t.page.mouse.move(b.x + 140, b.y + 200, { steps: 6 }); await t.page.waitForTimeout(350); t.ok(await seen(), '移到卡片上应保持打开');
    await t.page.mouse.down(); await t.page.mouse.move(b.x + 60, b.y + 60, { steps: 4 }); await t.page.mouse.up(); await t.shot('drag');
    await t.page.mouse.move(300, 200); await t.page.waitForTimeout(400); t.ok(!(await seen()), '移开后应关闭');
    t.ok((await t.info()).items.length === 0, '看模型时不应放下烟花');
  },
  async near(t) {
    await t.hold();
    const cam = () => t.page.evaluate(() => { const c = window.__fp.camera.position, i = (window.__spot = window.__fp.items.at(-1)?.group.position.clone() ?? window.__spot); return Math.hypot(c.x - i.x, c.z - i.z); });
    for (const [id, x, times] of [['hen', 500, [3, 3]], ['dog', 940, [3.5, 5]], ['spinners', 720, [3]]]) {
      await t.pick(id); await t.page.mouse.click(x, 575);
      const far = await cam(); await t.page.keyboard.press('v');
      for (const [i, s] of times.entries()) { await t.go(s); await t.shot(`${id}-${i}`); }
      const d = await cam(); t.ok(d < 1.8 && d < far, `${id} 应走到跟前：${d}`);
      if (await t.page.isVisible('#closer')) await t.page.click('#closer'); await t.go(3); t.ok(await cam() > d + 1, `${id} 应能站回去`);
    }
    // 点一下放好的烟花也能凑近；滚轮能走近
    await t.go(12); await t.page.mouse.move(500, 560); const a = await cam();
    for (let i = 0; i < 6; i++) await t.page.mouse.wheel(0, -120);
    await t.go(1.5); await t.shot('wheel');
    const z = await t.page.evaluate(() => window.__fp.camera.position.z); t.ok(z < 5, '滚轮应走近：' + z + ' ' + a);
    await t.page.keyboard.down('w'); await t.go(1); await t.page.keyboard.up('w'); await t.go(0.5);
    t.ok(await t.page.evaluate(() => window.__fp.camera.position.z) < z - 1, 'W 应往前走');
    await t.page.keyboard.down('w'); await t.go(20); await t.page.keyboard.up('w');
    t.ok(await t.page.evaluate(() => { const c = window.__fp.camera.position; return c.z > -8 && Math.abs(c.x) < 9.2; }), '不应穿墙'); await t.shot('wall');
  },
  async football(t) {
    await t.hold();
    await t.pick('football'); await t.page.mouse.click(720, 560); await t.page.mouse.click(980, 560); await t.go(1.7);
    for (const [n, d] of [['smoke', 1.2], ['spin', 3], ['tint', 2.6], ['ring', 4], ['tree', 5], ['boom', 4.35]]) { await t.go(d); await t.shot(n); }
    await t.go(7); t.ok(over(await t.info(), 2), '足球应放完'); await t.go(7); t.ok((await t.info()).items.length === 0, '空壳应自己消失');
  },
  async clouds(t) {
    await t.hold();
    await t.pick('clouds'); await t.page.mouse.click(720, 560); await t.go(3.9);
    for (let i = 0; i < 6; i++) { await t.go(i ? 1.7 : 0.4); await t.shot(String(i)); }
    await t.go(10); t.ok(over(await t.info(), 1), '祥云应放完'); await t.go(7); t.ok((await t.info()).items.length === 0, '空壳应自己消失');
  },
  async library(t) {
    await t.page.evaluate(() => { document.querySelector('[name=quality][value=low]').click(); });
    const bar = () => t.page.$$eval('#bar button', (b) => b.map((x) => x.dataset.id));
    const checked = () => t.page.$eval('#bar [aria-checked=true]', (b) => b.dataset.id);
    const before = await bar(); t.ok(before.length === 8, '下方应有 8 格');
    await t.page.keyboard.press('b'); await t.page.waitForTimeout(900); await t.shot('open');
    await t.page.click('.tile[data-id=hen] .use');
    let now = await bar(); t.ok(now.length === 8 && now.includes('hen') && await checked() === 'hen', '点图标应放进下方并选中：' + now);
    t.ok(now.filter((x, i) => x !== before[i]).length === 1, '只应换掉一格：' + now);
    await t.page.click('.tile[data-id=rocket] .pin'); now = await bar(); t.ok(now.length === 7 && !now.includes('rocket'), '✓ 应能移走：' + now);
    await t.page.click('.tile[data-id=dog] .pin'); now = await bar(); t.ok(now.length === 8 && now[7] === 'dog', '+ 应放到空格：' + now);
    await t.page.click('#library-tabs button:has-text("趣味")'); t.ok(await t.page.locator('.tile:visible').count() === 2, '分类应生效'); await t.page.waitForTimeout(300); await t.shot('kind');
    await t.page.mouse.click(90, 300); t.ok(await t.page.isHidden('#library'), '点外面应收起');
    await t.page.reload(); await t.page.click('#start:enabled'); await t.page.waitForSelector('#intro', { state: 'hidden' });
    t.ok((await bar()).join() === now.join(), '刷新后应记住：' + await bar());
  },
  async lighting(t) {
    await t.hold();
    const st = () => t.page.evaluate(() => window.__fp.items.at(-1).state), z = () => t.page.evaluate(() => window.__fp.camera.position.z);
    const press = async (x, y) => { await t.page.mouse.move(x, y); await t.page.mouse.down(); };
    const step = () => t.page.evaluate(() => { const c = document.getElementById('coach'); return c.hidden ? -1 : [...c.children].findIndex((x) => x.classList.contains('now')); });
    t.ok(await step() === 0, '第一次应教怎么放'); await t.shot('coach');
    // 放下不会自己着；按一下就松也不着，人退回原处
    await t.pick('fountain'); await t.page.mouse.click(620, 560); await t.go(2); t.ok(await st() === 'idle', '放下后应等着点'); t.ok(await step() === 1 && await t.page.textContent('#idle-count') === '1', '应教按住点');
    await press(620, 550); await t.go(0.4); await t.page.mouse.up(); await t.go(2); t.ok(await st() === 'idle' && await z() > 5.8, '松早了应没点着并退回');
    // 各种形状都够得着引线
    let n = 0;
    for (const [id, x, y] of [['fountain', 620, 560], ['rocket', 860, 560], ['cake', 720, 520], ['hen', 480, 590], ['crackers', 1130, 330]]) {
      if (n++) { await t.pick(id); await t.page.mouse.click(x, y); await t.go(0.3); }
      // 跑回来后面朝上一个烟花，按它在画面里的实际位置去点
      const at = await t.page.evaluate(() => { const f = window.__fp, v = f.items.at(-1).group.position.clone(); v.y += v.y > 1 ? -1.1 : 0.2; v.project(f.camera); f.luck.n = 0; return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; });
      await press(...at); await t.go(1.75); await t.shot(id);
      await t.go(1); t.ok(await st() === 'fuse', `${id} 应点着：${await st()}`); if (id === 'fountain') { t.ok(await step() === 2, '应教松手'); await t.shot('let-go'); }
      await t.page.mouse.up(); await t.go(1.8); t.ok(await z() > 5.6, `${id} 点着后应跑回来：${await z()}`); t.ok(await step() === -1, '学会后不再教');
      if (id !== 'cake') await t.go(id === 'fountain' ? 1 : 16); else await t.go(20);
      await t.go(6); await t.page.keyboard.press('KeyC');
    }
  },
  async yard(t) {
    await t.hold(); await t.go(3);
    const life = () => t.page.evaluate(() => { const l = window.__fp.life; return { snow: l.snowman.stage, dog: l.dog.state, kid: l.kid.up }; });
    const on = (x, y, z) => t.page.evaluate((p) => { const v = window.__fp.camera.position.clone().set(...p).project(window.__fp.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; }, [x, y, z]);
    t.ok((await life()).kid > 0.9, '小孩应趴在墙头'); await t.shot('calm');
    // 摔炮砸雪人：鼻子、脑袋、炸散
    await t.pick('snapper'); const at = await on(-4.9, 0.05, -5.75), seen = new Set();
    for (let i = 0; i < 9 && (await life()).snow < 3; i++) { await t.page.mouse.click(...at); await t.go(1.1); const s = (await life()).snow; if (!seen.has(s)) { seen.add(s); await t.shot('snow' + s); } }
    t.ok((await life()).snow === 3, '摔炮应能把雪人炸散：' + (await life()).snow);
    await t.go(1.5); await t.shot('scattered'); await t.page.keyboard.press('KeyC'); await t.go(2); t.ok((await life()).snow === 0, '扫地应重新堆好');
    await t.go(10); t.ok((await life()).dog === 'sit', '安静时狗应坐着');
    const d = await on(2.05, 0.35, -5.75); await t.page.mouse.click(...d); await t.go(3.2); await t.shot('trick'); t.ok((await life()).dog === 'trick', '点狗应表演'); await t.go(6);
    t.ok(await t.page.evaluate(async () => (await Promise.all([0, 1, 2].map((i) => fetch(`./assets/life/bark${i}.mp3`).then((r) => r.ok && r.arrayBuffer()).then((b) => new OfflineAudioContext(1, 1, 44100).decodeAudioData(b)).then((b) => b.duration > 0.4)))).every(Boolean)), '狗叫录音应能解码');
    
    await t.pick('crackers'); await t.page.mouse.click(1130, 330); await t.go(4.5); await t.shot('bang');
    t.ok((await life()).dog === 'down', '放鞭炮时狗应趴下');
    let low = 1; for (let i = 0; i < 30; i++) { await t.go(0.25); low = Math.min(low, (await life()).kid); } t.ok(low < 0.3, '最后那声大响小孩应缩下去：' + low);
    await t.go(3); await t.shot('cheer'); t.ok((await life()).kid > 0.8, '放完小孩应冒出来');
  },
  async panels(t) {
    await t.hold();
    const vis = (q) => t.page.isVisible(q), saved = () => t.page.evaluate(() => JSON.parse(localStorage.getItem('firework-playground')));
    for (const p of ['fire', 'ways', 'yard', 'keys', 'about', 'settings']) {
      if (p === 'fire') await t.page.keyboard.press('KeyH'); else await t.page.click(`#sheet nav [data-page=${p}]`);
      t.ok(await vis(`#sheet section[data-page=${p}]`) && await t.page.locator('#sheet section:visible').count() === 1, `${p} 页应显示`);
      const o = await t.page.evaluate(() => { const s = document.querySelector('#sheet section:not([hidden])'); return [s.scrollHeight - s.clientHeight, s.scrollWidth - s.clientWidth, [...s.querySelectorAll('img')].filter((i) => !i.naturalWidth).length]; });
      t.ok(o.every((x) => x <= 0), `${p} 页应一屏放下、图片齐全：${o}`);
      await t.page.waitForTimeout(260); await t.shot(p);
    }
    // 面板开着时按键不该漏到院子里
    await t.page.keyboard.press('KeyB'); t.ok(!await vis('#library'), '面板开着时 B 不该生效');
    await t.page.click('.seg label:has-text("低")'); await t.page.check('#reduce-flash'); let s = await saved(); t.ok(s.quality === 'low' && s.reduceFlash, '设置应存下来');
    await t.page.mouse.click(40, 400); t.ok(!await vis('#sheet'), '点外面应关上');
    await t.page.click('#open-settings'); await t.page.keyboard.press('Escape'); t.ok(!await vis('#sheet'), 'Esc 应关上');
    await t.page.keyboard.press('KeyM'); t.ok(await t.page.textContent('#mute span') === '静音', 'M 应静音');
    await t.page.keyboard.press('KeyU'); t.ok(!await vis('#hud'), 'U 应藏起界面'); await t.page.keyboard.press('KeyU'); t.ok(await vis('#hud'), '再按应叫回来');
    // 放过的盖章
    await t.page.mouse.click(620, 560); await t.go(30); s = await saved(); t.ok(s.seen.includes('fountain'), '放过应记下：' + s.seen);
    await t.page.keyboard.press('KeyB'); t.ok(await t.page.locator('.tile.seen').count() === 1, '应有一个章'); await t.page.waitForTimeout(400); await t.shot('library');
  },
  async chain(t) {
    await t.hold(); // 机器忙时实时时间会让礼花在检查前就放完
    await t.page.click('#open-settings'); await t.page.uncheck('#quick-fire'); await t.page.keyboard.press('Escape');
    for (const x of [560, 640, 720, 800, 880]) await t.page.mouse.click(x, 560);
    let s = (await t.info()).items;
    t.ok(s.length >= 4 && s.every((x) => x === 'idle'), '关闭自动点火后应待放：' + s);
    await t.page.mouse.move(560, 552); await t.page.mouse.down(); await t.go(2.4); await t.page.mouse.up(); await t.go(12); await t.shot('fountains');
    s = (await t.info()).items; t.ok(s.every((x) => x !== 'idle'), '应连锁点燃：' + s);
    await t.go(25); await t.page.keyboard.press('KeyC');
    await t.page.keyboard.press('6'); await t.page.mouse.click(500, 560); await t.page.mouse.click(900, 560);
    await t.page.keyboard.press('KeyF'); await t.go(1); s = (await t.info()).items;
    t.ok(s.length === 2 && s.every((x) => x === 'fuse'), 'F 应全部点燃：' + s);
  },
};

// 一盒放一种的：点火后在这些时刻各拍一张，最后应放完
for (const [id, name, times, end] of [
  ['meteor', '流星', [3.9, 5.2, 6.6, 8.4, 10], 20], ['windmill', '风车', [2, 3.1, 4.2, 6.5, 10.5], 18], ['jellyfish', '水母', [2.6, 4, 5.6, 7.4, 9], 16],
  ['zfan', 'Z型特效彩花束', [2.5, 3.2, 4.4, 6.5, 10.6], 18], ['ballet', '春天芭蕾', [2.8, 4, 6.5, 8.4, 10.9], 18],
  ['goldentree', '七彩黄金树', [2.9, 3.7, 4.6, 7.4, 10.4], 20], ['loulan', '楼兰三色', [2.9, 4.2, 6, 8, 11], 18],
]) scenes[id] = async (t) => {
  await t.hold(); await t.pick(id); await t.page.mouse.click(720, 560);
  let at = 0;
  for (const [i, x] of times.entries()) { await t.go(x - at); at = x; await t.shot(String(i)); }
  await t.go(end - at); t.ok(over(await t.info(), 1), name + '应放完'); await t.go(7); t.ok((await t.info()).items.length === 0, '空壳应自己消失');
};

let failed = false;
if (process.argv.includes('--perf')) {
  // 同步读回像素来量单帧真实耗时，不受刷新率上限影响
  const blank = await browser.newPage();
  const hz = await blank.evaluate(() => new Promise((d) => { let n = 0; const t0 = performance.now(); const k = (t) => { n++; t - t0 < 1000 ? requestAnimationFrame(k) : d(n); }; requestAnimationFrame(k); }));
  await blank.close();
  console.log(`空白页刷新率约 ${hz}Hz`);
  const t = await open('perf', '', { deviceScaleFactor: 2 });
  await t.page.keyboard.press('6'); await t.page.mouse.click(620, 545); await t.page.mouse.click(820, 545);
  await t.page.keyboard.press('4'); await t.page.mouse.click(480, 580);
  await t.page.keyboard.press('5'); await t.page.mouse.click(1130, 330);
  await t.go(6);
  const heavy = { clouds: 9, meteor: 9, ballet: 8.5, loulan: 9, zfan: 9, jellyfish: 6.5, goldentree: 10 }, which = process.argv.find((a) => a in heavy);
  if (which) { await t.pick(which); await t.page.mouse.click(720, 560); await t.hold(); await t.go(heavy[which]); } // 各自最满的时候
  for (const q of ['high', 'mid', 'low']) {
    await t.page.evaluate((v) => { document.querySelector(`[name=quality][value=${v}]`).click(); }, q);
    const r = await t.page.evaluate(() => {
      const { advance, frame, renderer } = window.__fp, g = renderer.getContext(), px = new Uint8Array(4), f = [];
      for (let i = 0; i < 90; i++) { const a = performance.now(); advance(1 / 60); frame(1 / 60); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); f.push(performance.now() - a); }
      return f.slice(10).sort((a, b) => a - b);
    });
    console.log(`${q}: 中位 ${r[40].toFixed(1)}ms, p95 ${r[76].toFixed(1)}ms`);
  }
  if (t.errors.length) { failed = true; console.error(t.errors.join('\n')); }
} else {
  const only = process.argv.slice(2), queue = Object.entries(scenes).reverse().filter(([n]) => !only.length || only.includes(n));
  const one = async ([name, run]) => {
    const t = await open(name, '', name.startsWith('phone') ? phone([390, 660]) : {});
    try { await run(t); } catch (e) { t.errors.push(String(e)); }
    if (t.errors.length) { failed = true; console.error(`✗ ${name}\n  ` + [...new Set(t.errors)].join('\n  ')); } else console.log(`✓ ${name}`);
    await t.page.context().close();
  };
  await Promise.all([0, 1].map(async () => { while (queue.length) await one(queue.shift()); }));
}
await browser.close();
process.exit(failed ? 1 : 0);
