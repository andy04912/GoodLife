// 離全城聲援多近：被打中一次、聲援中、跌滿了三種狀態。先開 E2E=1 CHEER=1 的試玩場（見 e2e.mjs），再跑 node scripts/play/cheer.mjs 8400 [m|note|dark]。截圖在 data/shots/cheer。
import { createRequire } from 'node:module'; import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright'), [port, mode = 'd'] = process.argv.slice(2), mobile = mode === 'm', note = mode === 'note' || mode === 'dark', D = 'data/shots/cheer'; mkdirSync(D, { recursive: true });
const b = await chromium.launch({ args: ['--disable-3d-apis'] }); let bad = 0;
const fail = (t) => { bad++; console.log('✖', t); };
const c = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2, locale: 'zh-TW', timezoneId: 'Asia/Taipei', colorScheme: mode === 'dark' ? 'dark' : 'light' }), p = await c.newPage();
await c.addInitScript((n) => { localStorage.setItem('low', '1'); if (n) localStorage.setItem('skin', 'note'); }, note);
p.setDefaultTimeout(8000); p.on('pageerror', (e) => fail(`程式錯誤 ${e}`));
try {
  await p.goto(`http://127.0.0.1:${port}/`); await p.fill('[name=name]', '阿德'); await p.fill('[name=password]', 'password-1'); await p.click('.auth .cta'); await p.waitForSelector('.panel nav'); await p.waitForTimeout(900); if (await p.locator('.away').count()) await p.click('.away .acts .cta');
  for (const [name, state, words, off] of [['機器小美商行', '打中一次', ['34%', '1／3 次', '1／2 人'], false], ['機器大雄商行', '聲援中', ['全城聲援中', '剩 2 小時'], true], ['小魚商行', '跌滿了', ['0%', '壞消息可以再買'], true]]) {
    await p.click('.panel nav button:nth-child(4)'); await p.waitForTimeout(300);
    while (!await p.locator(`.stocks button:has-text("${name}")`).count() && await p.locator('.more3').count()) await p.locator('.more3').first().click();
    await p.locator(`.stocks button:has-text("${name}")`).first().click(); await p.waitForSelector('.cheer'); await p.waitForTimeout(600);
    const text = (await p.locator('.cheer').innerText()).replace(/\s+/g, ' '), move = p.locator('.strike .move:has-text("買壞消息")'); console.log(state, '｜', text, '｜', (await move.innerText()).replace(/\s+/g, ' '));
    for (const w of words) if (!text.includes(w)) fail(`${state}沒有「${w}」`);
    if (await move.isDisabled() !== off) fail(`${state}：按鈕應該${off ? '不能' : '能'}按`);
    const wide = await p.evaluate(() => [...document.querySelectorAll('.strike *')].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > Math.min(innerWidth, e.closest('.card').getBoundingClientRect().right) + 1).length); if (wide) fail(`${state}：${wide} 處超出`);
    await p.locator('.cheer').evaluate((e) => e.scrollIntoView({ block: 'center' })); await p.waitForTimeout(300); await p.screenshot({ path: `${D}/${mode}-${state}.png` });
    if (mobile) await p.setViewportSize({ width: 390, height: 2600 }); await p.waitForTimeout(900); // 拉高才不會被下方的分頁列蓋住
    await p.locator('.strike').first().screenshot({ path: `${D}/${mode}-${state}-卡片.png`, animations: 'disabled' });
    if (mobile) await p.setViewportSize({ width: 390, height: 844 });
    if (await p.locator('.sheet .x, .detail .back').count()) await p.locator('.sheet .x, .detail .back').first().click();
  }
} catch (e) { fail(String(e).split('\n').slice(0, 3).join(' ')); await p.screenshot({ path: `${D}/${mode}-錯.png` }); }
console.log(bad ? `${bad} 個問題` : `全城聲援畫面（${mode}）沒有問題`); await b.close(); process.exit(bad ? 1 : 0);
