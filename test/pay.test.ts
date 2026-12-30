// 用綠界買鑽石：檢查碼、入帳、重複通知、假通知、對帳與退款。
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { createApp } from '../server/app.ts';
import { openEmbedded, type Db } from '../server/db.ts';
import { checkMac, payConfig, type Fields } from '../server/ecpay.ts';
import { makeRng } from '../server/game.ts';
import { createPay } from '../server/pay.ts';
import { Store } from '../server/store.ts';
import { PACKS, extraOf } from '../shared/sale.ts';

const cfg = payConfig({ ECPAY_STAGE: 'true' }, false).pay!;
let db: Db, store: Store, game: Awaited<ReturnType<Store['load']>>, app: ReturnType<typeof createApp>, base: string, jar = '', id = 0;
const post = async (path: string, b: object) => { const r = await fetch(`${base}/api/${path}`, { method: 'POST', headers: { Origin: base, Cookie: jar }, body: JSON.stringify(b) }); jar = r.headers.get('set-cookie')?.split(';')[0] ?? jar; return { status: r.status, data: await r.json() as any }; };
const get = async (path: string) => (await fetch(`${base}/api/${path}`, { headers: { Cookie: jar } })).json() as any;
const signed = (f: Fields, by = cfg): Fields => ({ ...f, CheckMacValue: checkMac(f, by) });
const tell = async (f: Fields) => (await fetch(`${base}/api/pay/notify`, { method: 'POST', body: new URLSearchParams(f) })).text();
const paid = (o: Fields, more: Fields = {}) => ({ MerchantID: cfg.id, MerchantTradeNo: o.MerchantTradeNo!, StoreID: '', RtnCode: '1', RtnMsg: '交易成功', TradeNo: '2612300000000001', TradeAmt: o.TotalAmount!, PaymentDate: '2026/12/30 15:00:00', PaymentType: 'Credit_CreditCard', PaymentTypeChargeFee: '2', TradeDate: '2026/12/30 14:59:00', SimulatePaid: '0', CustomField1: '', ...more });
const order = async (pack = 'b') => (await post('pay/start', { pack })).data.fields as Fields, gems = () => game.user(id).gems, row = async (no: string) => (await db.query('SELECT * FROM payments WHERE no = $1', [no]))[0]!;
const ledger = async () => (await db.query('SELECT coalesce(sum(amount), 0)::int AS n FROM gem_ledger WHERE user_id = $1', [id]))[0]!.n;

before(async () => {
  db = await openEmbedded(); store = new Store(db); game = await store.load(Date.now(), makeRng(5));
  app = createApp(game, store, { inviteCode: 'gold-1234', pay: cfg });
  await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  id = (await post('register', { name: '買鑽的人', password: 'password-1', invite: 'gold-1234' })).data.id;
});
after(async () => { app.closeStreams(); app.server.close(); await store.idle(); await db.close(); });

test('檢查碼跟綠界官方文件的範例一樣', () => {
  // https://developers.ecpay.com.tw/2902/
  const f = { TradeDesc: '促銷方案', PaymentType: 'aio', MerchantTradeDate: '2023/03/12 15:30:23', MerchantTradeNo: 'ecpay20230312153023', MerchantID: '3002607', ReturnURL: 'https://www.ecpay.com.tw/receive.php', ItemName: 'Apple iphone 15', TotalAmount: '30000', ChoosePayment: 'ALL', EncryptType: '1' };
  assert.equal(checkMac(f, cfg), '6C51C9E6888DE861FD62FB1DD17029FC742634498FD813DC43D4243B5685B840');
});

test('沒設定、設定不完整、在正式環境用測試商店，都不賣', () => {
  const ok = { ECPAY_MERCHANT_ID: '1234567', ECPAY_HASH_KEY: 'abcdefgh12345678', ECPAY_HASH_IV: 'abcdefgh12345678', ECPAY_CONTACT: 'a@b.tw' };
  assert.ok(payConfig(ok, true).pay);
  for (const x of [{}, { ...ok, ECPAY_HASH_KEY: 'f......................d' }, { ...ok, ECPAY_CONTACT: '' }, { ...ok, ECPAY_MERCHANT_ID: '3002607' }, { ECPAY_STAGE: 'true' }]) { const r = payConfig(x, true); assert.equal(r.pay, null); assert.ok(r.why && !r.why.includes('f...')); }
});

test('越大包越划算', () => { for (const [i, p] of PACKS.entries()) { assert.ok(Number.isInteger(p.twd) && Number.isInteger(p.gems)); if (i) assert.ok(extraOf(p) > extraOf(PACKS[i - 1]!)); } });

test('價格由伺服器決定；送到綠界的資料不含密鑰', async () => {
  assert.equal((await post('pay/start', { pack: 'zzz' })).status, 400);
  const r = (await post('pay/start', { pack: 'b', twd: 1, gems: 99999 })).data;
  assert.equal(r.url, 'https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5');
  assert.equal(r.fields.TotalAmount, '150'); assert.equal(r.fields.ItemName, '鑽石330顆'); assert.match(r.fields.MerchantTradeNo, /^GL\d{18}$/);
  assert.equal(r.fields.ReturnURL, `${base}/api/pay/notify`); assert.equal(r.fields.CheckMacValue, checkMac(r.fields, cfg));
  assert.ok(!JSON.stringify(r).includes(cfg.key) && !JSON.stringify(r).includes(cfg.iv));
  assert.ok((await fetch(`${base}/api/pay`)).status === 401);
});

test('通知入帳；同一筆重送或同時送很多次，只加一次鑽', async () => {
  const o = await order(), a = gems(), f = signed(paid(o));
  assert.deepEqual(new Set(await Promise.all([tell(f), tell(f), tell(f), tell(f)])), new Set(['1|OK']));
  assert.equal(await tell(f), '1|OK');
  await store.idle();
  assert.equal(gems(), a + 330); assert.equal(await ledger(), gems());
  const x = await row(o.MerchantTradeNo!); assert.equal(x.status, 'paid'); assert.equal(x.trade_no, '2612300000000001');
  assert.equal((await get('pay')).orders.find((k: any) => k.no === o.MerchantTradeNo).status, 'paid');
});

test('假的通知、改過金額、模擬付款、沒付成，都不加鑽', async () => {
  const o = await order(), a = gems(), good = signed(paid(o));
  assert.equal(await tell({ ...good, CheckMacValue: 'A'.repeat(64) }), '0|Error');
  assert.equal(await tell(paid(o)), '0|Error');
  assert.equal(await tell({ ...good, TradeAmt: '1' }), '0|Error');
  assert.equal(await tell(signed(paid(o), { ...cfg, key: 'x'.repeat(16) })), '0|Error');
  assert.equal(await tell(signed(paid(o, { TradeAmt: '1' }))), '0|Error');
  assert.equal(await tell(signed(paid(o, { MerchantID: '2000132' }))), '0|Error');
  assert.equal(await tell(signed(paid(o, { MerchantTradeNo: 'GL000000000000000000' }))), '0|Error');
  assert.equal(await tell(signed(paid(o, { SimulatePaid: '1' }))), '1|OK');
  assert.equal(await tell(signed(paid(o, { RtnCode: '10100248' }))), '1|OK');
  assert.equal(gems(), a); assert.equal((await row(o.MerchantTradeNo!)).status, 'pending');
  assert.equal(await tell(good), '1|OK'); assert.equal(gems(), a + 330); // 沒付成之後換一張卡付成功
});

test('通知送不到時主動問綠界；檢查碼不對的回答不算數', async () => {
  const o = await order('a'), no = o.MerchantTradeNo!, a = gems(); let bad = true, asked = 0;
  const ask = (async (_: string, q: { body: URLSearchParams }) => { asked++; const sent = Object.fromEntries(q.body); assert.equal(sent.CheckMacValue, checkMac(sent, cfg)); const f = signed({ MerchantID: cfg.id, MerchantTradeNo: sent.MerchantTradeNo!, ItemName: '鑽石100顆', TradeAmt: '50', TradeNo: '9', TradeStatus: '1', PaymentType: 'Credit_CreditCard', PaymentDate: '2026/12/30 15:00:00' }); return new Response(Object.entries({ ...f, ...(bad && { TradeAmt: '51' }) }).map((x) => x.join('=')).join('&')); }) as unknown as typeof fetch;
  await db.query('UPDATE payments SET ask_at = NULL WHERE no <> $1', [no]);
  await createPay(game, store, cfg, ask).work(); assert.equal(asked, 0, '還沒到時間');
  await db.query('UPDATE payments SET ask_at = 1 WHERE no = $1', [no]);
  await createPay(game, store, cfg, ask).work(); assert.equal(asked, 1); assert.equal(gems(), a);
  bad = false; await db.query('UPDATE payments SET ask_at = 1 WHERE no = $1', [no]);
  await createPay(game, store, cfg, ask).work(); assert.equal(gems(), a + 100); assert.equal((await row(no)).status, 'paid');
  assert.equal(await tell(signed(paid(o))), '1|OK'); assert.equal(gems(), a + 100, '晚到的通知不再加一次');
});

test('退款收回鑽石，花掉的收不回；餘額不會變負的，之後再通知也不會加回來', async () => {
  const o = await order(), no = o.MerchantTradeNo!; await tell(signed(paid(o)));
  game.addGems(game.user(id), -(gems() - 40), '測試花掉');
  await db.query(`UPDATE payments SET status = 'refund' WHERE no = $1`, [no]);
  const p = createPay(game, store, cfg); await p.work(); await p.work(Date.now() + 120_000); await store.idle();
  assert.equal(gems(), 0); assert.equal(await ledger(), 0);
  const x = await row(no); assert.equal(x.status, 'refunded'); assert.equal(x.took, 40);
  assert.equal(await tell(signed(paid(o))), '1|OK'); assert.equal(gems(), 0);
});

test('重新啟動後鑽石和訂單都在；沒有設定綠界時不能買', async () => {
  const o = await order('d'); await tell(signed(paid(o))); await store.idle();
  const g2 = await new Store(db).load(Date.now(), makeRng(1)); assert.equal(g2.user(id).gems, 1600);
  const off = createPay(game, store, null), v = await off.view(id);
  assert.deepEqual(v.packs, []); assert.ok(v.orders.length);
  await assert.rejects(off.start(id, 'a', base)); await assert.rejects(off.notify(signed(paid(o))));
});
