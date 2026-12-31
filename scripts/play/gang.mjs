// 揪團抵制與放空報告：出手、加入、狀態卡，被打的人怎麼擋。先開 E2E=1 GANG=1 的試玩場（見 e2e.mjs），再跑 node scripts/play/gang.mjs 8400 [m|note|dark]。截圖在 data/shots/gang。
import { createRequire } from 'node:module'; import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright'), [port, mode = 'd'] = process.argv.slice(2), mobile = mode === 'm', note = mode === 'note' || mode === 'dark', D = 'data/shots/gang'; mkdirSync(D, { recursive: true });
const b = await chromium.launch({ args: ['--disable-3d-apis'] }); let bad = 0;
const fail = (t) => { bad++; console.log('✖', t); };
async function play(name, f) {
  const c = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2, locale: 'zh-TW', timezoneId: 'Asia/Taipei', colorScheme: mode === 'dark' ? 'dark' : 'light' }), p = await c.newPage();
  await c.addInitScript((n) => { localStorage.setItem('low', '1'); if (n) localStorage.setItem('skin', 'note'); }, note);
  p.setDefaultTimeout(8000); p.on('pageerror', (e) => fail(`程式錯誤 ${e}`));
  const shot = async (t, el) => { await p.waitForTimeout(500); const cut = await p.evaluate(() => [...document.querySelectorAll('.siege *, .rescue *, .doomed *, .strike *, .alarm, .modal *')].filter((e) => e.getClientRects().length && !e.children.length && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline').map((e) => e.textContent)); const wide = await p.evaluate(() => [...document.querySelectorAll('.modal, .modal *, .rescue *, .strike *')].filter((e) => { const m = e.closest('.modal, .card').getBoundingClientRect(), r = e.getBoundingClientRect(); return r.width && (r.right > m.right + 1 || r.right > innerWidth + 1); }).map((e) => e.textContent.slice(0, 20))); if (wide.length) fail(`${t} 超出：${wide.slice(0, 4)}`); if (cut.length) fail(`${t} 字被切：${cut}`); await (el ? p.locator(el).first() : p).screenshot({ path: `${D}/${mode}-${t}.png` }); };
  const x = { p, shot, me: () => p.evaluate(() => fetch('/api/me').then((r) => r.json())), tab: (n) => p.click(`.panel nav button:nth-child(${n})`), until: async (f, what) => { for (let i = 0; i < 40; i++) { if (f(await x.me())) return; await p.waitForTimeout(200); } throw new Error(`等不到：${what}`); }, ok: async () => { while (await p.locator('dialog.modal[open]').count()) { await p.locator('dialog.modal[open] .acts .cta').last().click(); await p.waitForTimeout(250); } } };
  try {
    await p.goto(`http://127.0.0.1:${port}/`); await p.fill('[name=name]', name); await p.fill('[name=password]', 'password-1'); await p.click('.auth .cta'); await p.waitForSelector('.panel nav'); await p.waitForTimeout(900); if (await p.locator('.away').count()) await p.click('.away .acts .cta');
    await f(x);
  } catch (e) { fail(`${name} ${String(e).split('\n').slice(0, 3).join(' ')}`); await p.screenshot({ path: `${D}/${mode}-錯-${name}.png` }); }
  await c.close();
}
const paid = async (p) => { await p.waitForTimeout(500); if (await p.locator('.modal:has-text("用個人現金補")').count()) await p.click('.modal:has-text("用個人現金補") .acts .cta:last-child'); };
await play('阿德', async ({ p, shot, me, tab, until, ok }) => {
  await tab(1); await p.waitForSelector('.todos'); const rest = p.locator('.todos .rest'), todo = (t) => p.click(`.todos button:has-text("${t}")`); if (await rest.count()) await rest.click(); await shot('被打的人');
  await todo('放空報告'); await shot('公開帳本'); await p.click('.modal .acts .cta:last-child'); await paid(p); await until((m) => m.studios[0].guard.report.open, '公開帳本'); await ok();
  await todo('揪團抵制'); await shot('發折扣券'); await p.click('.modal .acts .cta:last-child'); await paid(p); await until((m) => !m.studios[0].guard.boycott, '折扣券'); await ok();
  await tab(4); await p.click('.stocks button:has-text("機器大雄商行")'); await p.waitForSelector('.siege'); await p.locator('.siege').first().evaluate((e) => e.scrollIntoView({ block: 'center' })); await shot('抵制狀態');
  for (const [t, name] of [['放空報告', '發報告'], ['加入抵制', '加入抵制']]) { const m = p.locator(`.tricks .move:has-text("${t}")`); await m.evaluate((e) => e.scrollIntoView({ block: 'center' })); await p.waitForTimeout(400); if (name === '發報告') await shot('出手按鈕'); if (await m.isDisabled()) { fail(`${t}按不了：${await m.innerText()}`); continue; } const cash = (await me()).cash; await m.click(); await p.waitForSelector('.modal .acts'); await shot(name); await p.click('.modal .acts .cta:last-child'); await until((x) => x.cash < cash, `${t}扣錢`); await p.waitForTimeout(600); await shot(`${name}結果`); await ok(); await p.waitForTimeout(700); }
  if (await p.locator('.siege').count() !== 2) fail('狀態卡不是兩張'); await p.locator('.siege').last().evaluate((e) => e.scrollIntoView({ block: 'center' })); await shot('兩張狀態卡');
  await p.click('.buybar button:has-text("回補")'); await p.waitForTimeout(700); if (!await p.locator('.dealbox:has-text("揭曉後才能回補")').count()) fail('沒有說明不能回補');
});
console.log(bad ? `${bad} 個問題` : `抵制與放空報告畫面（${mode}）沒有問題`); await b.close(); process.exit(bad ? 1 : 0);
