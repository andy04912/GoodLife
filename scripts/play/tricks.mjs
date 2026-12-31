// 小動作：六招的按鈕與結果，被打的人怎麼擋。先開 E2E=1 TRICK=1 的試玩場（見 e2e.mjs），再跑 node scripts/play/tricks.mjs 8400 [m|note|dark]。截圖在 data/shots/tricks。
import { createRequire } from 'node:module'; import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright'), [port, mode = 'd'] = process.argv.slice(2), mobile = mode === 'm', note = mode === 'note' || mode === 'dark', D = 'data/shots/tricks'; mkdirSync(D, { recursive: true });
const b = await chromium.launch({ args: ['--disable-3d-apis'] }); let bad = 0;
const fail = (t) => { bad++; console.log('✖', t); };
async function play(name, f) {
  const c = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2, locale: 'zh-TW', timezoneId: 'Asia/Taipei', colorScheme: mode === 'dark' ? 'dark' : 'light' }), p = await c.newPage();
  await c.addInitScript((n) => { localStorage.setItem('low', '1'); if (n) localStorage.setItem('skin', 'note'); }, note);
  p.setDefaultTimeout(8000); p.on('pageerror', (e) => fail(`程式錯誤 ${e}`));
  const shot = async (t, el) => { await p.waitForTimeout(500); const cut = await p.evaluate(() => [...document.querySelectorAll('.rescue *, .doomed *, .strike *, .alarm, .modal *')].filter((e) => e.getClientRects().length && !e.children.length && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline').map((e) => e.textContent)); const wide = await p.evaluate(() => [...document.querySelectorAll('.modal, .modal *, .rescue *, .strike *')].filter((e) => { const m = e.closest('.modal, .card').getBoundingClientRect(), r = e.getBoundingClientRect(); return r.width && (r.right > m.right + 1 || r.right > innerWidth + 1); }).map((e) => e.textContent.slice(0, 20))); if (wide.length) fail(`${t} 超出：${wide.slice(0, 4)}`); if (cut.length) fail(`${t} 字被切：${cut}`); await (el ? p.locator(el).first() : p).screenshot({ path: `${D}/${mode}-${t}.png` }); };
  const x = { p, shot, me: () => p.evaluate(() => fetch('/api/me').then((r) => r.json())), tab: (n) => p.click(`.panel nav button:nth-child(${n})`), until: async (f, what) => { for (let i = 0; i < 40; i++) { if (f(await x.me())) return; await p.waitForTimeout(200); } throw new Error(`等不到：${what}`); }, ok: async () => { while (await p.locator('dialog.modal[open]').count()) { await p.locator('dialog.modal[open] .acts .cta').last().click(); await p.waitForTimeout(250); } } };
  try {
    await p.goto(`http://127.0.0.1:${port}/`); await p.fill('[name=name]', name); await p.fill('[name=password]', 'password-1'); await p.click('.auth .cta'); await p.waitForSelector('.panel nav'); await p.waitForTimeout(900); if (await p.locator('.away').count()) await p.click('.away .acts .cta');
    await f(x);
  } catch (e) { fail(`${name} ${String(e).split('\n').slice(0, 3).join(' ')}`); await p.screenshot({ path: `${D}/${mode}-錯-${name}.png` }); }
  await c.close();
}
await play('阿德', async ({ p, shot, me, tab, until, ok }) => {
  await tab(1); await p.waitForSelector('.todos'); await shot('被打的人'); const todo = (t) => p.click(`.todos button:has-text("${t}")`), rest = p.locator('.todos .rest'); if (await rest.count()) await rest.click();
  await todo('總電源被拉掉'); await shot('停電'); await p.click('.modal .acts .cta:last-child'); await p.waitForTimeout(500); if (await p.locator('.modal:has-text("用個人現金補")').count()) await p.click('.modal:has-text("用個人現金補") .acts .cta:last-child'); await until((m) => !m.studios[0].plot.dark && m.studios[0].rate > 0, '復工'); await ok();
  await todo('有人削價搶客'); await shot('削價搶客'); await p.click('.modal .acts .cta:last-child'); await until((m) => m.studios[0].plot.war.met, '跟進降價'); await ok();
  await todo('公司裡有臥底'); await shot('抓臥底'); await p.click('.modal .acts .cta:last-child'); await p.waitForTimeout(500); if (await p.locator('.modal:has-text("用個人現金補")').count()) await p.click('.modal:has-text("用個人現金補") .acts .cta:last-child'); await p.waitForSelector('.modal .effects'); await shot('抓臥底結果'); await ok();
  await tab(4); await p.click('.stocks button:has-text("機器大雄商行")'); await p.waitForSelector('.tricks'); await p.locator('.tricks').last().evaluate((e) => e.scrollIntoView({ block: 'center' })); await shot('六招');
  for (const t of ['安插臥底', '派奧客上門', '請員工喝通宵', '一星負評灌爆', '拉掉總電源']) { const m = p.locator(`.tricks .move:has-text("${t}")`); if (await m.isDisabled()) { fail(`${t}按不了：${await m.innerText()}`); continue; } const cash = (await me()).cash; await m.click(); await p.waitForSelector('.modal .acts'); await shot(t); await p.click('.modal .acts .cta:last-child'); await p.waitForSelector('.modal .effects.big, .modal .effects'); await until((x) => x.cash < cash, `${t}扣錢`); await p.waitForTimeout(300); await shot(`${t}結果`); await ok(); await p.waitForTimeout(700); }
  await p.locator('.tricks').last().evaluate((e) => e.scrollIntoView({ block: 'center' })); await shot('用完之後'); if (!await p.locator('.combos li.on:has-text("小動作")').count()) fail('手法清單沒有亮');
});
await play('小魚', async ({ p, shot, me, tab, until }) => {
  await tab(4); await p.click('.stocks button:has-text("機器大雄商行")'); await p.waitForSelector('.tricks'); const m = p.locator('.tricks .move:has-text("削價大戰")'); if (await m.isDisabled()) return fail(`削價大戰按不了：${await m.innerText()}`);
  await m.click(); await p.waitForSelector('.modal .acts'); await shot('削價大戰'); await p.click('.modal .acts .cta:last-child'); await p.waitForSelector('.modal .effects.big, .modal .effects'); await until((x) => x.studios[0].factors.some((f) => f.name === '削價大戰'), '削價大戰'); await shot('削價大戰結果');
});
console.log(bad ? `${bad} 個問題` : `小動作畫面（${mode}）沒有問題`); await b.close(); process.exit(bad ? 1 : 0);
