// 黑天鵝與牛市的畫面檢查：等快報發布，看橫幅、跑馬燈、左上角提示、快報與玩法說明。
// 先 npm run build，再開試玩場：E2E=1 WAVE=swan（或 bull）WAIT=40 node scripts/play/world.ts 8400 阿德,小魚,大寶 - 30
// 用法：node scripts/play/waves.mjs 8400 <swan|bull> [m|note|dark]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright');
const [port, kind, mode = 'pc'] = process.argv.slice(2), phone = mode === 'm', note = mode === 'note' || mode === 'dark', out = 'data/shots/waves', word = kind === 'bull' ? '牛市' : '黑天鵝';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ['--disable-3d-apis'] }), c = await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, deviceScaleFactor: 2, locale: 'zh-TW', timezoneId: 'Asia/Taipei' }), p = await c.newPage(), errs = [];
p.on('pageerror', (e) => errs.push(String(e)));
await c.addInitScript(([n, t]) => { localStorage.setItem('low', '1'); if (n) { localStorage.setItem('skin', 'note'); localStorage.setItem('tone', t); } }, [note, mode === 'dark' ? 'dark' : 'light']);
const ok = (x, what) => { console.log(x ? '✔' : '✖', what); if (!x) process.exitCode = 1; }, shot = (n) => p.screenshot({ path: `${out}/${kind}-${mode}-${n}.png` });
await p.goto(`http://127.0.0.1:${port}/`); await p.fill('[name=name]', '阿德'); await p.fill('[name=password]', 'password-1'); await p.click('.auth .cta'); await p.waitForSelector('.panel nav');
for (let i = 0; i < 5; i++) { const x = p.locator('dialog[open] .acts button, .away button, .coach .link').last(); if (await x.isVisible().catch(() => false)) await x.click({ timeout: 1000 }).catch(() => {}); await p.waitForTimeout(300); }
await p.click('.panel nav button:nth-child(3)');
ok(!(await p.locator('.megabar').count()) && !(await p.locator(`.alarm:has-text("${word}")`).count()), '發快報前沒有任何提示');
await p.waitForSelector('.blackswan', { timeout: 120_000 }); await p.waitForTimeout(1500);
ok(/大盤約 [+−]\d+%/.test(await p.textContent('.blackswan')), `橫幅：${await p.textContent('.blackswan')}`); await shot('橫幅');
await p.click('.blackswan'); await p.waitForTimeout(800);
ok((await p.textContent('.megabar')).includes(note ? '公告' : word), `跑馬燈：${(await p.textContent('.megabar')).slice(0, 60)}`); ok(await p.locator(`.alarm:has-text("${word}")`).count() === 1, '左上角提示');
const m = await p.evaluate(() => fetch('/api/market').then((r) => r.json())), moved = m.companies.filter((x) => x.status === 'listed').map((x) => x.price / x.dayOpen - 1); console.log('今天漲跌', moved.map((x) => `${(x * 100).toFixed(0)}%`).join(' '));
await shot('股市'); await p.click('.panel nav button:nth-child(7)'); await p.waitForTimeout(700); ok(await p.locator(`.feed :text("${word}・")`).count() > 0, '快報'); await shot('快報');
const help = p.locator('.gearbtn:visible').first(); if (await help.count()) { await help.click(); await p.click('.prefs button:has-text("玩法說明")'); await p.waitForSelector('dialog[open]'); const t = p.locator('dialog[open] summary:has-text("黑天鵝和牛市"), dialog[open] button:has-text("黑天鵝和牛市")').first(); if (await t.count()) await t.click(); await p.waitForTimeout(500); await p.locator('dialog[open] :text("黑天鵝：全部股票一起跌")').first().scrollIntoViewIfNeeded().catch(() => {}); await shot('說明'); }
ok(!errs.length, `沒有錯誤 ${errs.join('；')}`);
await b.close();
