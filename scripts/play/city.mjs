// 全城地圖：打開、縮放、拖曳、點大樓、回來。截圖在 data/shots/city。
// 先開試玩場：E2E=1 PASS=1 node scripts/play/world.ts 8400 阿德,小魚,大寶 新手 1，再跑 node scripts/play/city.mjs 8400 [d|m]
import { createRequire } from 'node:module'; import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright'), [port = 8400, mode = 'd'] = process.argv.slice(2), mobile = mode === 'm', D = 'data/shots/city'; mkdirSync(D, { recursive: true });
const size = mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), c = await b.newContext({ viewport: size, deviceScaleFactor: 2, locale: 'zh-TW', timezoneId: 'Asia/Taipei', hasTouch: mobile, isMobile: mobile }), p = await c.newPage(), cdp = await c.newCDPSession(p); p.setDefaultTimeout(15_000);
let bad = 0; const fail = (t) => { bad++; console.log('✖', t); }; p.on('pageerror', (e) => fail(`程式錯誤 ${e}`));
const shot = async (t) => { await p.waitForTimeout(900); await p.screenshot({ path: `${D}/${mode}-${t}.png` }); }, open = () => p.locator('.app.citymap').count(), home = async () => { await p.waitForTimeout(500); return p.locator('.cityhome').boundingBox(); };
const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
/** 縮放：手機用兩指，電腦用滾輪（兩倍解析度時瀏覽器只收到一半，所以乘 2）。k > 1 是放大。 */
const zoom = async (k, x, y) => { if (!mobile) { await p.mouse.move(x, y); for (let i = 0; i < 6; i++) await p.mouse.wheel(0, (-Math.log(k) / 0.0014 / 6) * 2); return; } const a = k > 1 ? 30 : 30 / k, z = k > 1 ? 30 * k : 30; await touch('touchStart', [[x - a, y], [x + a, y]]); for (let i = 1; i <= 8; i++) { const r = a + ((z - a) * i) / 8; await touch('touchMove', [[x - r, y], [x + r, y]]); } await touch('touchEnd', []); };
const drag = async (x, y, dx, dy) => { if (!mobile) { await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx, y + dy, { steps: 6 }); return p.mouse.up(); } await touch('touchStart', [[x, y]]); for (let i = 1; i <= 6; i++) await touch('touchMove', [[x + (dx * i) / 6, y + (dy * i) / 6]]); await touch('touchEnd', []); };
await p.addInitScript(() => { localStorage.setItem('beta', '1:null'); localStorage.setItem('low', '1'); });
await p.goto(`http://127.0.0.1:${port}/#invite=play`); await p.click('.auth .link >> nth=0'); await p.fill('[name=name]', '阿德'); await p.fill('[name=password]', 'password-1'); await p.click('.auth .cta'); await p.waitForSelector('.panel nav'); await p.waitForTimeout(7000);
if (await p.locator('dialog.modal[open]').count()) await p.click('dialog.modal[open] .acts .cta >> nth=-1'); if (await p.locator('.away').count()) await p.click('.away .acts .cta');
await p.click('.panel nav button:nth-child(1)'); await shot('平常');
await p.click('.citybtn'); await shot('全城'); if (!await open()) fail('沒有打開全城'); if (await p.locator('.panel').isVisible()) fail('面板沒收起來');
const mid = [size.width / 2, size.height / 2], h0 = await home(); await zoom(2.2, ...mid); await shot('放大');
const h1 = await home(); await drag(...mid, 90, 60); const h2 = await home(); if (Math.abs(h2.x - h1.x - 90) > 30 || Math.abs(h2.y - h1.y - 60) > 30) fail(`拖曳沒跟手：${h2.x - h1.x}, ${h2.y - h1.y}`); await shot('拖曳');
await zoom(1 / 2.6, ...mid); const h3 = await home(); if (Math.abs(h3.y - h0.y) > size.height) fail('縮不回全城');
await p.keyboard.press('Escape'); await p.waitForTimeout(400); if (await open()) fail('Esc 沒關掉');
// 平常縮到底再縮，會打開全城
const [sx, sy] = mobile ? [195, 300] : [640, 420]; await zoom(0.45, sx, sy); await p.waitForSelector('.citymap', { timeout: 6000 }).catch(() => fail('縮到底沒有打開全城'));
await p.click('.cityback'); await p.waitForTimeout(600); if (await open()) fail('按鈕沒有回來'); await shot('回來');
// 點別人的大樓：看那間公司
await p.click('.citybtn'); await p.waitForTimeout(700); const at = await home(); let got = false; for (const [dx, dy] of [[-60, -10], [70, 30], [-40, 60], [60, -60], [0, 110]]) { const x = at.x + at.width / 2 + dx, y = at.y + 60 + dy; if (mobile) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y); await p.waitForTimeout(400); if (!await open()) { got = true; break; } }
if (!got) fail('點大樓沒反應'); else if (!await p.locator('.panel').isVisible()) fail('點了沒有打開公司'); await shot('點了公司');
console.log(bad ? `✖ ${bad} 個問題` : '✔ 都沒問題'); await b.close(); process.exit(bad ? 1 : 0);
