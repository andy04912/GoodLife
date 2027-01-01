// 老闆月卡的畫面：秘書、大樓外觀、商店、公司頁。截圖在 data/shots/perks。
// 先開試玩場：E2E=1 PASS=1 node scripts/play/world.ts 8400 阿德,小魚,大寶 新手 1，再跑 node scripts/play/perks.mjs 8400 [d|m|note|dark] [nopass]
import { createRequire } from 'node:module'; import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright'), [port = 8400, mode = 'd', no] = process.argv.slice(2), mobile = mode === 'm', note = mode === 'note' || mode === 'dark', D = 'data/shots/perks'; mkdirSync(D, { recursive: true });
const b = await chromium.launch({ args: note ? ['--disable-3d-apis'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), c = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'zh-TW', timezoneId: 'Asia/Taipei', colorScheme: mode === 'dark' ? 'dark' : 'light', hasTouch: mobile, isMobile: mobile }), p = await c.newPage(); p.setDefaultTimeout(15_000);
let bad = 0; const fail = (t) => { bad++; console.log('✖', t); }; p.on('pageerror', (e) => fail(`程式錯誤 ${e}`));
const shot = async (t) => { await p.waitForTimeout(note ? 400 : 900); const wide = await p.evaluate(() => [...document.querySelectorAll('.aide *, .towers *, .perks *, .aidelog *, .shop .see *')].filter((e) => e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline' && !e.querySelector('img')).map((e) => `${e.tagName} ${e.className} ${e.textContent.slice(0, 20)}`)); if (wide.length) fail(`${t} 放不下：${wide.join('、')}`); await p.screenshot({ path: `${D}/${mode}-${no ? '沒月卡-' : ''}${t}.png` }); };
await p.addInitScript(() => { localStorage.setItem('beta', '1:null'); localStorage.setItem('low', '1'); });
await p.goto(`http://127.0.0.1:${port}/#invite=play${note ? '&skin=note' : ''}`); await p.click('.auth .link >> nth=0'); await p.fill('[name=name]', '阿德'); await p.fill('[name=password]', 'password-1'); await p.click('.auth .cta'); await p.waitForSelector('.panel nav'); await p.waitForTimeout(note ? 500 : 9000);
if (await p.locator('dialog.modal[open]').count()) await p.click('dialog.modal[open] .acts .cta >> nth=-1');
if (await p.locator('.away').count()) { await p.locator('.away .aidelog').scrollIntoViewIfNeeded().catch(() => {}); await shot('離線報告'); await p.click('.away .acts .cta'); }
await p.click('.panel nav button:nth-child(1)'); await shot('大樓');
const shut = () => p.locator('dialog.modal[open]').last().locator('.acts .ghost').click();
if (!no) { await p.locator('.perks').scrollIntoViewIfNeeded(); await shot('公司頁'); await p.click('.perks button >> nth=0'); } else { if (await p.locator('.perks').count()) fail('沒月卡不該有'); await p.click('.gembtn:visible'); await p.click('.see .link >> nth=0'); }
await p.waitForSelector('.aide'); await p.waitForTimeout(note ? 0 : 3000); await shot('秘書'); await p.click('.aidepick button >> nth=3'); await shot('秘書-換喵特助');
if (!(await p.locator('.aidewho b').textContent()).includes('喵')) fail('沒有換成'); if (no && !await p.locator('.aide .toggle input:disabled').count()) fail('沒月卡不能開');
await p.locator('.modal .inside').last().evaluate((e) => e.scrollTo(0, 9999)); await shot('秘書-紀錄'); await shut();
if (!no) await p.click('.perks button >> nth=1'); else await p.click('.see .link >> nth=1');
await p.waitForSelector('.towers'); await shot('外觀'); await p.click('.towers li button >> nth=2'); await p.waitForTimeout(600); if (await p.locator('.towers [aria-pressed=true] b').textContent() !== '櫻花大樓') fail('沒有換成櫻花'); await shot('外觀-櫻花'); await shut();
if (!no) { await p.waitForTimeout(note ? 0 : 3000); await shot('換好的大樓'); await p.click('.gembtn:visible'); } await p.waitForSelector('.shop'); await p.locator('.shop .see').scrollIntoViewIfNeeded(); await shot('商店');
if (no) { await p.click('.see .link >> nth=0'); await p.click('.modal:has(.aide) [data-go]'); await p.waitForSelector('.modal.alert'); await p.click('.modal.alert [data-go]'); await shot('買完'); if (await p.locator('.aide .toggle input:disabled').count()) fail('買完要能用'); }
console.log(bad ? `✖ ${bad} 個問題` : '✔ 都沒問題'); await b.close(); process.exit(bad ? 1 : 0);
