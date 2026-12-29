// 推播通知：加密、訂閱檢查、送給誰、什麼時候不送。
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { test } from 'node:test';
import { HOUR } from '../shared/economy.ts';
import { openEmbedded } from '../server/db.ts';
import { makeRng } from '../server/game.ts';
import { spawnBull } from '../server/waves.ts';
import { createPush, quiet, readTarget, seal, type Post } from '../server/push.ts';
import { Store } from '../server/store.ts';

const raw = (s: string) => Buffer.from(s, 'base64url'), NOON = Date.UTC(2026, 11, 28, 2); // 台北 10:00
/** 假的瀏覽器：有自己的金鑰，解得開送給它的通知。 */
function device(name: string, host = 'fcm.googleapis.com') {
  const me = createECDH('prime256v1'), auth = randomBytes(16); me.generateKeys();
  return {
    b: { endpoint: `https://${host}/send/${name}`, p256dh: me.getPublicKey('base64url'), auth: auth.toString('base64url') },
    open(x: Buffer) {
      const salt = x.subarray(0, 16), from = x.subarray(21, 86), d = (k: Uint8Array, s: Uint8Array, i: Uint8Array | string, n: number) => Buffer.from(hkdfSync('sha256', k, s, i, n));
      const ikm = d(me.computeSecret(from), auth, Buffer.concat([Buffer.from('WebPush: info\0'), me.getPublicKey(), from]), 32), c = createDecipheriv('aes-128-gcm', d(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), d(ikm, salt, 'Content-Encoding: nonce\0', 12));
      c.setAuthTag(x.subarray(-16));
      return JSON.parse(Buffer.concat([c.update(x.subarray(86, -16)), c.final()]).subarray(0, -1).toString());
    },
  };
}

test('加密結果跟 RFC 8291 附錄的範例一模一樣', () => {
  const out = seal('When I grow up, I want to be a watermelon', { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, raw('DGv6ra1nlYgDCS1FRnbzlw'), raw('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'));
  assert.equal(out.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('只收瀏覽器廠商的推播網址，其他一律拒絕', () => {
  const ok = device('x').b;
  for (const h of ['fcm.googleapis.com', 'web.push.apple.com', 'updates.push.services.mozilla.com', 'wns2-tw.notify.windows.com']) readTarget({ ...ok, endpoint: `https://${h}/a` });
  for (const endpoint of ['http://fcm.googleapis.com/a', 'https://127.0.0.1/a', 'https://db:5432/', 'https://fcm.googleapis.com.evil.com/a', 'https://evil.com/fcm.googleapis.com', 'https://fcm.googleapis.com:8443/a', 'https://a@fcm.googleapis.com/a', 'x', 5, undefined]) assert.throws(() => readTarget({ ...ok, endpoint }), /通知資料不對/, String(endpoint));
  assert.throws(() => readTarget({ ...ok, p256dh: 'AAAA' })); assert.throws(() => readTarget({ ...ok, auth: 'AAAA' }));
});

test('預告推給每個開通知的人，揭曉只推給持股的人；深夜不吵；記事本外觀看不出是遊戲；失效的訂閱會清掉', async () => {
  const db = await openEmbedded(), store = new Store(db), g = await store.load(NOON, makeRng(21)), sent: { url: string; init: Parameters<Post>[1] }[] = []; let status = 201;
  g.meta.nextSwan = g.meta.nextCrisis = Infinity; g.meta.nextMega = NOON + 30 * 60_000;
  const [a, b] = ['甲', '乙'].map((n) => g.addUser(n)) as [ReturnType<typeof g.addUser>, ReturnType<typeof g.addUser>];
  await store.commit(g, [a, b].map((u) => ({ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, u.name, 'a', 'a', JSON.stringify(u)] })));
  const push = createPush(db, 'https://game.test', async (url, init) => { sent.push({ url, init }); return { status }; }), step = push.watch(g), d1 = device('one'), d2 = device('two', 'web.push.apple.com');
  await push.on(a.id, d1.b); await push.on(b.id, { ...d2.b, note: true }); await push.on(b.id, { ...d2.b, note: true });
  await step(); assert.equal(sent.length, 0);
  g.advance(NOON + 31 * 60_000); await step(); await step(); assert.equal(sent.length, 2, '一人一次，不重複');
  const m = g.meta.mega!, got = (d: ReturnType<typeof device>) => { const x = sent.find((s) => s.url === d.b.endpoint)!; return { ...x.init, say: d.open(Buffer.from(x.init.body)) }; }, one = got(d1), two = got(d2);
  assert.match(one.say.title, new RegExp(`大事件：「${m.name}」`)); assert.match(one.say.body, /要不要賭一把？很有機率/); assert.ok(!/[46]0%/.test(one.say.title + one.say.body)); assert.equal(one.say.id, m.companyId);
  assert.ok(!/大事件|賭|股|漲|跌|%/.test(two.say.title + two.say.body) && !two.say.body.includes(m.name), JSON.stringify(two.say)); assert.ok(Number(one.headers.TTL) <= 1800);
  // 身分證明：簽章對得上公開金鑰
  const [, t, k] = one.headers.Authorization!.match(/^vapid t=(.+), k=(.+)$/)!, [h, p, s] = t!.split('.'), pub = raw(k!), claim = JSON.parse(raw(p!).toString());
  assert.equal(k, await push.publicKey()); assert.deepEqual([claim.aud, claim.sub], ['https://fcm.googleapis.com', 'https://game.test']);
  assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key: createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, raw(s!)));

  g.trade(a.id, m.companyId, 'buy', 50); sent.length = 0; g.advance(m.at); await step(); assert.equal(sent.length, 1); assert.match(got(d1).say.body, /你的持股 [+−][\d,]+/);
  assert.equal(await createPush(db).publicKey(), k, '重開機後金鑰不變');
  // 深夜不送；有人移除 App 後不再送
  const night = Date.UTC(2026, 11, 28, 15, 30); assert.ok(quiet(night) && quiet(night + 8 * HOUR) && !quiet(night + 9 * HOUR)); g.advance(night - 60_000); await step(); sent.length = 0; g.meta.mega = null; g.meta.nextMega = night; g.advance(night + 1000); assert.ok(g.meta.mega); await step(); assert.equal(sent.length, 0);
  g.advance(night + 9 * HOUR); g.meta.mega = null; g.meta.nextMega = g.meta.now; status = 410; g.advance(g.meta.now + 1000); await step(); assert.ok(sent.length >= 2); assert.equal((await db.query('SELECT 1 FROM push')).length, 0);
  const error = console.error; console.error = () => {}; status = 500; await push.on(a.id, d1.b); g.advance(g.meta.now + 6 * HOUR); await step(); console.error = error; assert.equal((await db.query('SELECT 1 FROM push')).length, 1, '對方暫時故障時保留訂閱');
  await push.off(b.id, d1.b.endpoint); assert.equal((await db.query('SELECT 1 FROM push')).length, 1, '不能替別人關'); await push.off(a.id, d1.b.endpoint); assert.equal((await db.query('SELECT 1 FROM push')).length, 0);
  for (let i = 0; i < 12; i++) await push.on(a.id, device(`n${i}`).b); assert.equal((await db.query('SELECT 1 FROM push')).length, 8, '每人最多 8 台');
  await db.close();
});

test('黑天鵝和牛市的快報推給每個開通知的人；記事本外觀看不出是遊戲', async () => {
  const db = await openEmbedded(), store = new Store(db), g = await store.load(NOON, makeRng(5)), sent: { url: string; init: Parameters<Post>[1] }[] = [];
  Object.assign(g.meta, { nextSwan: Infinity, nextBull: Infinity, nextCrisis: Infinity, nextMega: Infinity });
  const [a, b] = ['甲', '乙'].map((n) => g.addUser(n)) as [ReturnType<typeof g.addUser>, ReturnType<typeof g.addUser>];
  await db.batch([a, b].map((u) => ({ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, u.name, 'a', 'a', JSON.stringify(u)] })));
  const push = createPush(db, 'https://game.test', async (url, init) => { sent.push({ url, init }); return { status: 201 }; }), step = push.watch(g), d1 = device('one'), d2 = device('two');
  await push.on(a.id, d1.b); await push.on(b.id, { ...d2.b, note: true });
  const r = spawnBull(g); g.advance(r.end - 1000); await step(); assert.equal(sent.length, 0, '發快報前不通知');
  g.advance(r.end + 1000); await step(); await step(); assert.equal(sent.length, 2);
  const read = (d: ReturnType<typeof device>) => { const x = sent.find((s) => s.url === d.b.endpoint)!; assert.equal(x.init.headers.Topic, 'wave'); return d.open(Buffer.from(x.init.body)); }, one = read(d1), two = read(d2);
  assert.match(one.title, /^牛市・.+，大盤約 \+\d+%$/); assert.equal(one.id, 0); assert.ok(!/牛市|股|漲|跌|%/.test(two.title + two.body));
});
