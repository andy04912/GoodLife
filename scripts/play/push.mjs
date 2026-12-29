// 大事件通知：在真的瀏覽器裡打開開關、收到通知、點開、關掉。先 npm run build，再開 E2E=1 的試玩場（見 e2e.mjs）。
//   node scripts/play/push.mjs 8400
// 測試環境連不到瀏覽器廠商的推播主機，所以「訂閱」是假的，背景服務和通知是真的。伺服器端的加密與發送由 test/push.test.ts 檢查。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright');
const base = `http://127.0.0.1:${process.argv[2]}`, b = await chromium.launch({ channel: 'chromium', args: ['--disable-3d-apis'] }); // 舊的無頭模式沒有通知
const c = await b.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', viewport: { width: 1440, height: 900 } });
await c.addInitScript(() => {
  if (!location.host) return;
  localStorage.setItem('low', '1');
  const bin = (k) => Uint8Array.from(atob(k.replaceAll('-', '+').replaceAll('_', '/')), (x) => x.charCodeAt(0)).buffer, old = localStorage.getItem('fake'), pub = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
  const make = (key) => ({ endpoint: 'https://fcm.googleapis.com/send/fake', options: { applicationServerKey: bin(key) }, getKey: (k) => (k === 'auth' ? new Uint8Array(16).buffer : bin(pub)), unsubscribe: async () => { sub = null; localStorage.removeItem('fake'); } });
  let sub = old && make(old);
  PushManager.prototype.getSubscription = async () => sub;
  PushManager.prototype.subscribe = async (o) => { if (!o.userVisibleOnly) throw new Error('參數不對'); window.subscribed = (window.subscribed ?? 0) + 1; localStorage.setItem('fake', o.applicationServerKey); return (sub = make(o.applicationServerKey)); };
  const ask = Notification.requestPermission; window.asked = 0; Notification.requestPermission = () => { window.asked++; return ask.call(Notification); };
});
const p = await c.newPage(), errs = [], sent = [];
p.setDefaultTimeout(8000);
p.on('pageerror', (e) => errs.push(String(e)));
p.on('request', (r) => { if (/push\/|logout/.test(r.url())) sent.push([r.url().split('/api/')[1], r.postDataJSON()]); });
const login = async (hash = '') => { await p.goto(base + hash); await p.waitForSelector('.auth, .panel nav'); if (await p.locator('.auth').count()) { await p.fill('[name=name]', '阿德'); await p.fill('[name=password]', 'password-1'); await p.click('.auth .cta'); } await p.waitForSelector('.panel nav'); await p.waitForTimeout(800); if (await p.locator('.away').count()) await p.click('.away .endbar .cta'); for (let i = 0; i < 4 && (await p.locator('.modal').count()); i++) { await p.locator('.modal .cta').last().click(); await p.waitForTimeout(300); } };
await login();
const row = p.locator('.toggle:has-text("大事件通知")'), box = row.locator('input'), log = async () => { if (!await p.locator('.prefs').count()) await p.click('.gearbtn:visible'); }, shown = () => p.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ title: n.title, icon: n.icon, data: n.data }))), { mega } = await p.evaluate(() => fetch('/api/market').then((r) => r.json()));
await log(); assert.equal(await box.isChecked(), false); assert.equal(await p.evaluate(() => asked), 0, '沒點之前不能要權限'); console.log('✔ 預設關閉，不會自己要權限');
await c.grantPermissions(['notifications']); await box.click(); await p.waitForFunction(() => localStorage.getItem('push') === '1'); assert.equal(await p.evaluate(() => asked), 1); assert.equal(await box.isChecked(), true); assert.equal(sent.at(-1)[0], 'push/on'); console.log('✔ 點了才要權限，伺服器收下訂閱');

const cdp = await c.newCDPSession(p), ids = []; cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => ids.push(...e.registrations.map((x) => x.registrationId))); await cdp.send('ServiceWorker.enable'); await p.waitForTimeout(300);
const push = async (x) => { await cdp.send('ServiceWorker.deliverPushMessage', { origin: base, registrationId: ids.at(-1), data: JSON.stringify(x) }); await p.waitForTimeout(700); }, msg = { title: '大事件', body: '要不要賭一把？', id: mega.companyId, note: false };
await push(msg); assert.deepEqual(await shown(), [], '遊戲開在眼前時，不再跳通知');
await p.goto('about:blank'); await push(msg); await push({ ...msg, title: '工作紀錄', note: true }); await login(); const list = await shown(); assert.equal(list.length, 1, '新的蓋掉舊的'); assert.deepEqual(list[0], { title: '工作紀錄', icon: `${base}/icons/note-192.png`, data: { id: mega.companyId } }); console.log('✔ 沒開遊戲也收得到，不會疊成一堆；記事本外觀用記事本圖示');
assert.equal(await p.evaluate(() => window.subscribed ?? 0), 0, '重新打開時沿用訂閱'); assert.ok(sent.filter((x) => x[0] === 'push/on').length >= 2, '每次打開都跟伺服器對一次');
await p.evaluate(() => localStorage.setItem('fake', 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8')); await login(); assert.equal(await p.evaluate(() => window.subscribed), 1); console.log('✔ 伺服器換過金鑰時自動重新訂閱');

await p.goto('about:blank'); await login(`/#stock=${mega.companyId}`); await p.waitForSelector('.card:has-text("大事件倒數")'); assert.ok(!(await p.evaluate(() => location.hash))); await p.click('.panel nav button:nth-child(1)');
await p.evaluate((stock) => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { stock } })), mega.companyId); await p.waitForSelector('.card:has-text("大事件倒數")'); console.log('✔ 點通知會打開那檔股票，遊戲開著或沒開都一樣');
await log(); await p.locator('.toggle:has-text("記事本外觀") input').click(); await p.waitForTimeout(500); assert.equal(sent.at(-1)[1].note, true); await p.locator('.modal [data-go]').last().click(); await p.locator('.toggle:has-text("公告通知")').waitFor(); await p.locator('.toggle:has-text("記事本外觀") input').click(); await p.waitForTimeout(500); assert.equal(sent.at(-1)[1].note, false); console.log('✔ 換外觀時，通知的寫法跟著換');
await box.click(); await p.waitForFunction(() => !localStorage.getItem('fake')); assert.equal(sent.at(-1)[0], 'push/off'); assert.equal(await box.isChecked(), false);
await box.click(); await p.waitForFunction(() => localStorage.getItem('push') === '1'); await p.click('.prefs button:has-text("登出")'); await p.waitForSelector('.auth'); assert.match(sent.at(-1)[1].endpoint, /fake/); console.log('✔ 可以關掉；登出後這台裝置不再收到');
assert.deepEqual(errs, []);
await b.close();
