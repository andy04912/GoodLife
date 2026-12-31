// 下市警告、還債、攻擊下市公司的畫面與操作。先開 E2E=1 DOOM=1 的試玩場（見 e2e.mjs），再跑 node scripts/play/doom.mjs 8400 [m|note|dark]。截圖在 data/shots/doom。
import { createRequire } from 'node:module'; import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright'), [port, mode = 'd'] = process.argv.slice(2), mobile = mode === 'm', note = mode === 'note' || mode === 'dark', D = 'data/shots/doom'; mkdirSync(D, { recursive: true });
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
  await tab(1); await p.waitForSelector('.rescue.danger'); await shot('收到警告'); const a = (await me()).studios[0].trust;
  await tab(4); await shot('權謀清單'); await p.click('.stocks button:has-text("機器阿土商行")'); await p.waitForSelector('.strike'); if (await p.locator('.strike > .moves .move').count() !== 6) fail('下市的公司只能買壞消息和查稅'); await shot('對手還債中');
  await p.click('.move:has-text("買壞消息")'); await shot('打還債中的公司'); await p.click('dialog:has(.adform) .acts .risk'); await p.waitForSelector('.modal .effects'); await shot('打完結果'); await ok();
  await tab(5); await tab(4); await p.click('.stocks button:has-text("機器大雄商行")'); await p.waitForSelector('.doomed'); await p.locator('.strike >> nth=0').evaluate((e) => e.scrollIntoView({ block: 'center' })); await shot('對手下市警告'); await p.click('.move:has-text("買壞消息")'); await shot('買壞消息'); await p.click('dialog:has(.adform) .acts .ghost'); await p.click('.move:has-text("檢舉查稅")'); await shot('查稅'); await p.click('.modal .acts .cta >> nth=0');
  for (let i = 0; i < 4 && !await p.locator('.combos li.on').count(); i++) { await p.click('.move:has-text("買壞消息")'); await p.click('.plans button >> nth=0'); await p.click('dialog:has(.adform) .acts .risk'); await p.waitForSelector('.modal .effects'); await ok(); await p.waitForTimeout(900); } /* 被抓包不算數，再買一次 */ await p.click('.raid .cta:has-text("挑撥") >> nth=0'); await p.click('.modal .acts .cta:last-child'); await p.waitForTimeout(600); await ok(); await tab(5); await tab(4); await p.click('.stocks button:has-text("機器大雄商行")'); await p.waitForSelector('.combos:has-text("搭配 2 種手法")'); await p.locator('.strike >> nth=0').evaluate((e) => e.scrollIntoView({ block: 'start' })); await shot('搭配手法');
  await tab(5); await tab(1); await p.click('.rescue .cta'); await until((m) => m.studios[0].trust > a + 10, '記者會'); await p.waitForTimeout(400); if (!await p.locator('.rescue .cta').isDisabled()) fail('一天只能開一次'); await shot('開完記者會');
});
await play('小魚', async ({ p, shot, me, tab, until, ok }) => {
  await tab(1); await p.waitForSelector('.rescue.danger'); await shot('要還債'); const a = (await me()).studios[0].wind.owe;
  await p.click('.rescue .cta'); await p.waitForSelector('.modal .acts'); await shot('確認還錢'); await p.click('.modal .acts .cta:last-child'); await until((m) => m.studios[0].wind.owe < a, '還錢'); await ok(); await shot('還了一部分');
  await p.click('.seg button:has-text("加蓋與募資")'); await p.waitForSelector('text=先還清股東的錢'); await tab(7); await shot('快報'); await p.click('.gearbtn:visible'); await p.click('.prefs button:has-text("玩法說明")'); await p.click('summary:has-text("把對手打到倒閉")'); await shot('說明');
});
console.log(bad ? `${bad} 個問題` : `下市畫面（${mode}）沒有問題`); await b.close(); process.exit(bad ? 1 : 0);
