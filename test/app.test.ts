import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { HOUR } from '../shared/economy.ts';
import { createApp } from '../server/app.ts';
import { openEmbedded, openPostgres, type Db } from '../server/db.ts';
import { makeRng } from '../server/game.ts';
import { Store } from '../server/store.ts';

let db: Db, store: Store, game: Awaited<ReturnType<Store['load']>>, app: ReturnType<typeof createApp>, base: string;

before(async () => {
  // CI 會設定 TEST_DATABASE_URL，用真正的 PostgreSQL 再跑一次
  const url = process.env.TEST_DATABASE_URL;
  db = url ? await openPostgres(url, (e) => { throw e; }) : await openEmbedded();
  store = new Store(db);
  game = await store.load(Date.now(), makeRng(5));
  app = createApp(game, store, { inviteCode: 'gold-1234' });
  await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
after(async () => {
  app.closeStreams();
  app.server.close();
  await store.idle();
  await db.close();
});

function client() {
  let jar = '';
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}/api/${path}`, {
      method, headers: { ...(method === 'POST' ? { Origin: base, 'Content-Type': 'application/json' } : {}), Cookie: jar, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) jar = set.split(';')[0]!;
    return { status: res.status, data: (await res.json()) as any };
  };
  return { get: (p: string) => call('GET', p), post: (p: string, b: unknown = {}, h = {}) => call('POST', p, b, h), jar: () => jar };
}
const join = async (name: string) => {
  const c = client();
  const r = await c.post('register', { name, password: 'password-1', invite: 'gold-1234' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return c;
};

test('沒登入看不到資料；邀請碼錯誤不能註冊', async () => {
  const c = client();
  for (const p of ['me', 'market', 'news', 'ranking', 'ledger', 'company?id=1', 'stream']) assert.equal((await c.get(p)).status, 401, p);
  assert.equal((await c.post('register', { name: '小明', password: 'password-1', invite: 'nope' })).status, 403);
  assert.equal((await c.post('trade', { companyId: 1, side: 'buy', qty: 1 })).status, 401);
});

test('註冊、登出、登入；暱稱不分大小寫不能重複', async () => {
  const c = await join('Alice');
  assert.equal((await client().post('register', { name: 'ALICE', password: 'password-1', invite: 'gold-1234' })).status, 400);
  await c.post('logout');
  assert.equal((await c.get('me')).status, 401);
  assert.equal((await c.post('login', { name: 'alice', password: 'wrong-pass' })).status, 401);
  const r = await c.post('login', { name: 'alice', password: 'password-1' });
  assert.equal(r.data.cash, 100_000);
  assert.equal(r.data.hash, undefined);
});

test('擋下跨站請求與不合法的輸入', async () => {
  const c = await join('Bob');
  assert.equal((await c.post('studio/found', { name: '偷來的', industry: 'food' }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await c.post('studio/found', { name: '偷來的', industry: 'food' }, { Origin: 'null' })).status, 403);
  for (const qty of [-1, 0, 1.5, '5', null, 1e300]) assert.equal((await c.post('trade', { companyId: 1, side: 'buy', qty })).status, 400);
  assert.equal((await c.post('constructor', {})).status, 404);
  assert.equal((await c.get('history?id=1&range=constructor')).status, 400);
  assert.equal((await c.get('me')).data.cash, 100_000);
});

test('公開資料不洩漏合理價值與新聞的真實影響', async () => {
  const c = await join('Carol');
  const m = (await c.get('market')).data;
  assert.equal(m.companies.length, 20);
  for (const k of ['fund', 'ema', 'lp', 'treasury', 'pending', 'works', 'dept', 'wage', 'hype']) assert.equal(k in m.companies[0], false, k);
  assert.equal(JSON.stringify(m).includes('drift'), false);
  // 還沒發布的飆股與黑天鵝不能提前看到
  game.spawnSurge();
  game.spawnSwan();
  const again = (await c.get('market')).data;
  assert.deepEqual([again.hot, again.crises, again.swan], [[], [], null]);
  assert.equal('nextSwan' in again, false);
});

test('四種時間範圍都有走勢資料', async () => {
  const c = await join('Dave');
  for (const [r, min] of [['1h', 55], ['1d', 140], ['1w', 160], ['1m', 40]] as const) {
    const { data } = await c.get(`history?id=1&range=${r}`);
    assert.ok(data.length >= min, `${r} ${data.length}`);
    for (const k of data) assert.ok(k.l <= Math.min(k.o, k.c) && k.h >= Math.max(k.o, k.c));
  }
});

test('重新啟動後狀態與關機前一致，並補算停機期間的收入', async () => {
  const c = await join('Erin');
  await c.post('studio/found', { name: '重啟測試所', industry: 'ship' });
  await c.post('studio/inject', { amount: 30_000 });
  await c.post('studio/hire', { dept: 'rd' });
  await c.post('studio/wage', { wage: 1 });
  await c.post('studio/build');
  await c.post('trade', { companyId: 3, side: 'buy', qty: 40 });
  const placed = await c.post('order', { companyId: 4, side: 'buy', qty: 5, limit: 1 });
  assert.equal(placed.status, 200);
  await store.idle();

  const again = await new Store(db).load(Date.now(), makeRng(6));
  const id = placed.data.me.id;
  assert.equal(again.networth(id), game.networth(id));
  assert.deepEqual(again.studioOf(id), game.studioOf(id));
  assert.deepEqual([...again.orders.values()], [...game.orders.values()]);
  assert.deepEqual(again.nextId, game.nextId);
  const before = again.studioOf(id)!.pending;
  again.advance(again.meta.now + 3 * HOUR);
  assert.ok(again.studioOf(id)!.pending > before + 60);
});

test('舊版存檔缺少新欄位時會自動補上', async () => {
  const c = await join('Olduser');
  await store.commit(game, [], true);
  await db.query(`UPDATE users SET data = data - 'realized' - 'dividends' - 'capital' - 'dayWorth'`);
  await db.query(`UPDATE meta SET value = jsonb_set(value, '{state}', (value->'state') - 'index') WHERE key = 'game'`);
  const old = await new Store(db).load(Date.now(), makeRng(8));
  for (const u of old.users.values()) {
    assert.deepEqual([u.realized, u.dividends], [0, 0]);
    assert.ok(u.capital >= 100_000 && Math.abs(u.dayWorth - old.networth(u.id)) < 0.02);
  }
  assert.equal(old.meta.index.v, 10_000);
  old.advance(old.meta.now + 1000);
  assert.equal((await c.get('worth?range=1d')).status, 200);
});

test('大盤、小走勢圖與資產走勢都有資料', async () => {
  const c = await join('Grace');
  game.advance(game.meta.now + HOUR);
  await store.commit(game, [], true);
  assert.ok((await c.get('history?id=0&range=1h')).data.length > 10);
  assert.ok((await c.get('sparks')).data[1].length >= 20);
  assert.ok((await c.get('worth?range=1d')).data.length >= 6);
  assert.equal((await c.get('worth?range=constructor')).status, 400);
});

test('推播會送出每秒股價，自己的資產有變時會收到通知', async () => {
  const c = await join('Frank');
  const res = await fetch(`${base}/api/stream`, { headers: { Cookie: c.jar() } });
  const reader = res.body!.getReader(), dec = new TextDecoder();
  await reader.read();
  game.advance(game.meta.now + 1000);
  app.tick();
  let text = '';
  while (!text.includes('event: tick')) text += dec.decode((await reader.read()).value);
  await c.post('trade', { companyId: 1, side: 'buy', qty: 1 });
  while (!text.includes('event: me')) text += dec.decode((await reader.read()).value);
  const tick = JSON.parse(text.match(/event: tick\ndata: (.*)/)![1]!);
  assert.equal(Object.keys(tick.p).length, 20);
  await reader.cancel();
});

test('連續輸錯密碼會被暫時鎖住', async () => {
  const c = client();
  let last = 0;
  for (let i = 0; i < 12; i++) last = (await c.post('login', { name: 'nobody', password: 'x' })).status;
  assert.equal(last, 429);
});

test('公司紀錄只看得到自己的；市場清單與自己的公司都帶標誌', async () => {
  const a = await join('紀錄甲'), b = await join('紀錄乙');
  await a.post('studio/found', { name: '紀錄公司', industry: 'food', logo: { i: 'cat', c: 3, s: 1 } });
  await a.post('studio/inject', { amount: 5000 });
  await a.post('studio/hire', { dept: 'rd' });
  await store.idle();
  const logs = (await a.get('logs')).data;
  assert.equal(logs.length, 2);
  assert.equal(logs[1].amount, 5000);
  assert.match(logs[0].text, /招募/);
  assert.equal((await b.get('logs')).data.length, 0);
  assert.deepEqual((await a.get('me')).data.studios[0].logo, { i: 'cat', c: 3, s: 1 });
  assert.ok((await b.get('market')).data.companies.every((c: any) => c.logo?.i));
});
