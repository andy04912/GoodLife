import * as pros from '../server/pros.ts';
import { starsOf, syncAll } from '../server/pros.ts';
import { CAREER, fairPay } from '../shared/career.ts';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { BETA } from '../shared/beta.ts';
import { DAY, HOUR } from '../shared/economy.ts';
import { createApp } from '../server/app.ts';
import { openEmbedded, openPostgres, type Db } from '../server/db.ts';
import { makeRng } from '../server/game.ts';
import { spawnBull, spawnSwan } from '../server/waves.ts';
import { announce } from '../server/mega.ts';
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
  for (const p of ['me', 'market', 'news', 'ranking', 'ledger', 'gains', 'company?id=1', 'stream']) assert.equal((await c.get(p)).status, 401, p);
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

test('離線報告說得出原因：新紀錄有細項、舊紀錄用歷史回推；連線先到也不會把紀錄洗掉', async () => {
  const c = await join('離線族'), u = [...game.users.values()].find((x) => x.name === '離線族')!; await c.post('studio/found', { name: '說清楚', industry: 'tech' }); const s = game.studioOf(u.id)!; s.floors = 5; for (let i = 0; i < 10; i++) s.people.push({ id: s.nextPerson++, d: 'sales' }); game.recount(s); s.nextOffer = Infinity; game.ipo(u.id, 0.2);
  for (const x of game.active().filter((k) => k.kind === 'npc').slice(0, 3)) game.trade(u.id, x.id, 'buy', 10); game.touch(u.id); assert.equal((await c.get('away')).data, null, '沒離開就沒有報告');
  const total = (r: any) => r.why.reduce((n: number, k: any) => n + k.amount, 0), check = (r: any, what: string) => { assert.equal(r.why.length, 3, what); assert.ok(Math.abs(total(r) - (r.worthTo - r.worthFrom)) <= 3, `${what} ${total(r)} ${r.worthTo - r.worthFrom}`); for (const k of r.why) if (k.lines.length) assert.equal(k.lines.reduce((n: number, x: any) => n + x.amount, 0), k.amount, `${what}・${k.name}`); };
  const leave = async (ms: number) => { game.advance(game.meta.now + ms, 60_000); await store.commit(game, [], true); };
  await leave(2 * HOUR); const before = u.seen; const ctl = new AbortController(), stream = await fetch(`${base}/api/stream`, { headers: { Cookie: c.jar() }, signal: ctl.signal }); app.tick(); assert.equal(u.seen, before, '報告還沒拿走，先不更新');
  const r = (await c.get('away')).data; check(r, '新紀錄'); assert.ok(r.why[2].lines.some((x: any) => /科技股整體/.test(x.text))); app.tick(); assert.notEqual(u.seen, before, '拿走之後就恢復更新'); ctl.abort(); await stream.body?.cancel().catch(() => {}); await new Promise((ok) => setTimeout(ok, 50));
  u.seen = { t: u.seen.t, worth: u.seen.worth }; await leave(3 * HOUR); const old = (await c.get('away')).data; check(old, '舊紀錄'); assert.ok(old.why[2].lines.some((x: any) => /自家股價(上漲|下跌)/.test(x.text)), JSON.stringify(old.why[2])); assert.ok(old.why[1].lines.some((x: any) => /^股價 /.test(x.note)));
  const day = (await c.get('today')).data; assert.ok(Number.isFinite(day.from) && Array.isArray(day.why));
});

test('公開資料不洩漏合理價值與新聞的真實影響', async () => {
  const c = await join('Carol');
  const m = (await c.get('market')).data;
  assert.equal(m.companies.length, 20);
  for (const k of ['fund', 'ema', 'lp', 'treasury', 'pending', 'works', 'dept', 'wage', 'hype']) assert.equal(k in m.companies[0], false, k);
  assert.equal(JSON.stringify(m).includes('drift'), false);
  // 還沒發布的飆股與黑天鵝不能提前看到
  game.spawnSurge();
  const waves = [game.meta.swan, game.meta.bull].map(Boolean); if (!waves[0]) spawnSwan(game); if (!waves[1]) spawnBull(game);
  const again = (await c.get('market')).data;
  assert.deepEqual([again.hot, again.crises, again.swan, again.bull, again.wave], [m.hot, m.crises, m.swan, m.bull, m.wave]); // 前面的測試推進過時間，可能本來就有已發布的飆股
  for (const k of ['nextSwan', 'nextBull', 'shock', 'endAt', 'falls', 'tide']) assert.equal(JSON.stringify(again).includes(k), false, k);
  // 大事件：揭曉前只有預告的內容，也看不到下一次的安排
  game.meta.drifts = []; game.meta.hot = []; game.meta.megaDone = null; game.meta.mega = null;
  assert.ok(announce(game, game.meta.now + HOUR));
  const soon = (await c.get('market')).data;
  assert.deepEqual(Object.keys(soon.mega).sort(), ['at', 'companyId', 'fall', 'id', 'name', 'odds', 'rise', 'text', 'up']);
  assert.equal(soon.megaDone, null); assert.equal('nextMega' in soon, false);
  // 結果只在跑馬燈留 10 分鐘
  const { now } = game.meta, after = async (minutes: number) => { game.meta.megaDone = { ...game.meta.mega!, at: now - minutes * 60_000, move: 0.1, from: 1, to: 1.1 }; return (await c.get('market')).data.megaDone; };
  assert.ok(await after(9.9)); assert.equal(await after(10), null);
  game.meta.megaDone = null; game.meta.mega = null;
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

test('同一個辦公室共用 IP：一個人打錯密碼，不會害別人也登不進來', async () => {
  await join('同事甲');
  for (let i = 0; i < 12; i++) await client().post('login', { name: '打錯的人', password: 'x' });
  assert.equal((await client().post('login', { name: '同事甲', password: 'password-1' })).status, 200);
});

test('公司紀錄只看得到自己的；市場清單與自己的公司都帶標誌', async () => {
  const a = await join('紀錄甲'), b = await join('紀錄乙');
  await a.post('studio/found', { name: '紀錄公司', industry: 'food', logo: { i: 'cat', c: 3, s: 1 } });
  await a.post('studio/inject', { amount: 5000 });
  await a.post('studio/hire', { dept: 'rd' });
  await store.idle();
  const logs = (await a.get('logs')).data;
  assert.equal(logs.length, 3);
  assert.equal(logs[1].amount, 5000);
  assert.match(logs[2].text, /拿到補助金 100,000/);
  assert.match(logs[0].text, /招募/);
  assert.equal((await b.get('logs')).data.length, 1);
  assert.deepEqual((await a.get('me')).data.studios[0].logo, { i: 'cat', c: 3, s: 1 });
  assert.ok((await b.get('market')).data.companies.every((c: any) => c.logo?.i));
});

test('對抗玩法的 API：動作、報價、權謀頁與通知；存檔後讀回來一致', async () => {
  const a = await join('對抗甲'), b = await join('對抗乙');
  await a.post('studio/found', { name: '對抗一號', industry: 'food' });
  await b.post('studio/found', { name: '對抗二號', industry: 'farm' });
  const ids = [a, b].map(async (x) => (await x.get('me')).data), [ma, mb] = await Promise.all(ids);
  for (const m of [ma, mb]) { const u = game.user(m.id), c = game.studioOf(m.id)!; c.floors = 5; game.ipo(m.id, 0.4); u.createdAt -= 30 * DAY; c.listedAt -= 30 * DAY; u.cash = 1e6; }
  const cid = mb.studios[0].id, d = (await a.get(`company?id=${cid}`)).data;
  assert.equal(d.media.down.ok, true, JSON.stringify(d.media.down));
  assert.ok(d.media.down.plans.front.cost >= 2500 && d.media.down.plans.front.hit[0] > 0);
  assert.equal(d.audit.ok, false); assert.match(d.audit.why, /人情/);
  assert.equal(d.fight.ok, false); assert.equal(d.pact.ok, true);
  assert.equal((await a.post('media/buy', { companyId: cid, up: false, plan: 'nope' })).status, 400);
  const ad = await a.post('media/buy', { companyId: cid, up: false, plan: 'front' });
  assert.equal(ad.status, 200, JSON.stringify(ad.data)); assert.ok(ad.data.result.effects.length >= 2);
  assert.ok(!JSON.stringify((await b.get('arena')).data).includes('對抗甲') || ad.data.result.caught, '沒被抓到就不能洩漏是誰');
  const before = (await b.get('arena')).data.gov.poll; // 執政黨可能剛連任過，起點不一定是一半
  assert.equal((await a.post('gov/donate', { party: 'chill', amount: 5000 })).status, 200);
  const arena = (await b.get('arena')).data;
  assert.ok(arena.gov.donors.some((x: any) => x.name === '對抗甲' && x.amount === 5000) && arena.gov.poll > before);
  assert.equal((await a.post('bank/borrow', { amount: 2000 })).data.me.studios[0].loan.owed, 2000);
  assert.equal((await a.post('pact/propose', { companyId: cid })).status, 200);
  assert.equal((await b.get('me')).data.studios[0].pacts[0].ok, false);
  assert.equal((await b.post('pact/reply', { companyId: ma.studios[0].id, yes: true })).status, 200);
  assert.ok((await b.get('logs')).data.some((l: any) => l.go?.tab === 'power'));
  assert.equal((await a.post('studio/hire', { dept: 'sales', at: cid })).status, 400, '不能操作別人的公司');
  assert.equal((await a.post('shop/pass')).status, 400);
  await store.commit(game, [], true);
  const again = await new Store(db).load(game.meta.now, makeRng(9));
  assert.deepEqual(again.meta, game.meta);
  assert.deepEqual([...again.companies.keys()].filter((k) => game.companies.get(k)!.status !== 'retired'), [...game.companies.keys()].filter((k) => game.companies.get(k)!.status !== 'retired'), '公司順序要固定');
  assert.deepEqual(again.user(ma.id), game.user(ma.id));
});

test('兌換碼只能用一次，鑽石與帳本一致；數字壞掉時拒絕寫入', async () => {
  const a = await join('兌換甲'), code = 'ABCDEFGHJKMN', { createHash } = await import('node:crypto');
  await db.query('INSERT INTO codes (code_hash, gems, note, created_at) VALUES ($1, 500, $2, $3)', [createHash('sha256').update(code).digest('hex'), '測試', Date.now()]);
  assert.equal((await a.post('shop/redeem', { code: 'WRONG' })).status, 400);
  const r = await a.post('shop/redeem', { code: 'abcd-efgh-jkmn' });
  assert.equal(r.data.me.gems, 500);
  assert.equal((await a.post('shop/redeem', { code })).status, 400);
  await a.post('shop/pass'); await store.idle();
  const id = r.data.me.id, sum = (await db.query('SELECT sum(amount)::int AS n FROM gem_ledger WHERE user_id = $1', [id]))[0]!.n;
  assert.equal(sum, game.user(id).gems); assert.equal(sum, 200);
  assert.ok((await a.get('me')).data.passUntil > Date.now());
  const s = new Store(db); let fatal = ''; s.onFatal = (e) => { fatal = e.message; };
  const g2 = await s.load(game.meta.now, makeRng(1)); g2.active()[0]!.lp = NaN;
  await assert.rejects(s.commit(g2)); assert.match(fatal, /停止寫入/);
});

test('舊版存檔讀得進來：缺的欄位補預設值，統計不會變成 NaN，不會多給保護期', async () => {
  const { openEmbedded: open } = await import('../server/db.ts'), d2 = await open(), s2 = new Store(d2), g1 = await s2.load(Date.now(), makeRng(3)), u = g1.addUser('老玩家');
  const c = g1.found(u.id, '老公司', 'food');
  await s2.commit(g1, [{ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, 'x', 's', 'h', JSON.stringify(u)] }]);
  // 還原成第一版的格式
  for (const k of ['guard', 'met', 'favor', 'gems', 'dog', 'used', 'safeUntil', 'rescuedAt', 'deals', 'sold', 'skipped', 'taught']) await d2.query(`UPDATE users SET data = data - '${k}'`);
  await d2.query(`UPDATE users SET data = jsonb_set(data, '{stats}', (data->'stats') - 'poach' - 'ad')`);
  for (const k of ['loan', 'repaid', 'mean', 'losers', 'fansUntil', 'autoPay', 'callUntil', 'bailoutAt', 'logo', 'buffs', 'tally', 'brand', 'tired', 'hours', 'brandAt', 'trouble', 'nextTrouble', 'troubled', 'slack', 'due', 'leaving']) await d2.query(`UPDATE companies SET data = data - '${k}'`);
  await d2.query(`UPDATE companies SET data = jsonb_set(data, '{team}', '[{"id":"jobs","star":2}]') WHERE id = ${c.id}`);
  await d2.query(`UPDATE meta SET value = jsonb_set(value, '{state}', (value->'state') - 'pros' - 'gov' - 'ads' - 'pacts' - 'battles' - 'claims' - 'audits' - 'serial' - 'bigAt') WHERE key = 'game'`);
  const g2 = await new Store(d2).load(Date.now(), makeRng(4)), u2 = g2.user(u.id);
  assert.equal(u2.stats.poach, 0); assert.equal(u2.safeUntil, 0);
  assert.equal(g1.bigEase(), 1); assert.ok(g2.bigEase() < 0.01, '既有的世界從現在開始過渡，股價不會一次掉下來');
  g2.advance(Date.now() + 6 * HOUR);
  const { broken } = await import('../server/game.ts');
  assert.equal(broken(g2), null); assert.ok(g2.rate(g2.studioOf(u.id)!) > 0);
  const old = g2.meta.pros.find((p) => p.talent === 'jobs')!; assert.ok(old.owner === u2.id && starsOf(old) === 2 && g2.meta.pros.length > 30, '原本的人才留在公司裡');
  assert.ok(Number.isFinite(g2.studioOf(u.id)!.tally.income) && g2.studioOf(u.id)!.brand > 0);
  await d2.close();
});

test('舊存檔沒有連敗次數：照公司紀錄往回數到上一次賭贏，之後重開機不再重算', async () => {
  const { openEmbedded: open } = await import('../server/db.ts'), d = await open(), s = new Store(d), g = await s.load(Date.now(), makeRng(3)), u = g.addUser('老玩家'), c = g.found(u.id, '老公司', 'food');
  const bet = (win: boolean) => { c.cold = win ? 99 : -99; c.treasury = 1e6; c.offer = { gamble: 2, until: g.meta.now + HOUR, base: 1000 }; assert.equal(g.decide(u.id, 1)!.win, win); };
  bet(false); bet(true); bet(false); g.log(u.id, '一百箱橘子特賣', c, -50); c.offer = { gamble: 2, until: g.meta.now + HOUR, base: 1000 }; g.decide(u.id, 0); bet(false); bet(false);
  await s.commit(g, [{ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, 'x', 's', 'h', JSON.stringify(u)] }]);
  await d.query(`UPDATE companies SET data = data - 'cold'`);
  const s2 = new Store(d), g2 = await s2.load(Date.now(), makeRng(4)); assert.equal(g2.company(c.id).cold, 3);
  g2.company(c.id).cold = 0; await s2.commit(g2);
  assert.equal((await new Store(d).load(Date.now(), makeRng(5))).company(c.id).cold, 0);
  await d.close();
});

test('公測後不能清檔：季數固定是 1', () => { assert.equal(BETA.season, 1); });

test('換季：帳號與進度全部清空重來，舊資料留在 season_1；重開機或退回舊版都不會再清一次', async () => {
  const d = await openEmbedded(), now = Date.now(), s = new Store(d), g = await s.load(now, makeRng(3), 1), u = g.addUser('舊玩家');
  g.found(u.id, '舊公司', 'food'); g.trade(u.id, 1, 'buy', 5);
  await s.commit(g, [{ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, 'x', 's', 'h', JSON.stringify(u)] }, { sql: `INSERT INTO sessions VALUES ('t', $1, $2)`, params: [u.id, now + DAY] }], true);
  await d.query(`DELETE FROM meta WHERE key = 'season'`); // 正式站現在的存檔還沒有記季數
  assert.equal((await new Store(d).load(now, makeRng(4), 1)).users.size, 1, '季數沒變就不清');
  const n = async (table: string) => (await d.query(`SELECT count(*)::int AS n FROM ${table}`))[0]!.n as number;
  const s2 = new Store(d), g2 = await s2.load(now, makeRng(5), 2);
  assert.equal(g2.users.size, 0); assert.equal([...g2.companies.values()].filter((c) => c.kind === 'studio').length, 0); assert.equal(g2.active().length, 20);
  for (const t of ['users', 'sessions', 'holdings', 'ledger']) { assert.equal(await n(t), 0, t); assert.ok(await n(`season_1.${t}`) > 0, `season_1.${t}`); }
  const u2 = g2.addUser('舊玩家');
  await s2.commit(g2, [{ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u2.id, 'x', 's', 'h', JSON.stringify(u2)] }], true);
  assert.equal((await new Store(d).load(now, makeRng(6), 2)).users.size, 1, '重開機不會再清');
  assert.equal((await new Store(d).load(now, makeRng(6), 1)).users.size, 1, '退回舊版不會再清');
  await d.close();
});

test('花鑽石改名：各扣 10 鑽、連按只扣一次、失敗不扣；玩家改名後用新名字登入，存檔一致', async () => {
  const c = await join('改名前'), other = await join('別人家'), me = [...game.users.values()].find((x) => x.name === '改名前')!, id = me.id;
  await other.post('studio/found', { name: '隔壁商行', industry: 'food' });
  await c.post('studio/found', { name: '舊招牌', industry: 'food' });
  const firm = game.studioOf(id)!, npc = game.active().find((x) => x.kind === 'npc')!.name;
  assert.match((await c.post('studio/rename', { name: '新招牌' })).data.error, /還差 10 鑽/);
  game.addGems(me, 6, '測試');
  assert.match((await c.post('user/rename', { name: '改名後' })).data.error, /還差 4 鑽/);
  game.addGems(me, 29, '測試'); // 共 35 鑽
  for (const name of ['舊招牌', '隔壁商行', '隔 壁商行', '隔壁\u200b商行', npc, '字', '一二三四五六七八九', '\u200b\u200b', 5, null]) assert.equal((await c.post('studio/rename', { name })).status, 400, String(name));
  for (const name of ['改名前', '別人家', 'x', '<b>壞</b>', '一二三四五六七八九十一', undefined]) assert.equal((await c.post('user/rename', { name })).status, 400, String(name));
  assert.deepEqual([me.gems, me.name, firm.name], [35, '改名前', '舊招牌'], '失敗不扣鑽');

  game.meta.queue.push({ t: game.meta.now + HOUR, kind: 'company', tone: 'up', text: '舊招牌賣翻了', companyId: firm.id });
  const twice = await Promise.all([c.post('studio/rename', { name: ' 新$&牌 ' }), c.post('studio/rename', { name: '新$&牌' })]);
  assert.deepEqual(twice.map((r) => r.status).sort(), [200, 400]);
  assert.deepEqual([me.gems, firm.name, game.meta.queue.at(-1)!.text], [25, '新$&牌', '新$&牌賣翻了']);
  game.meta.queue.pop();
  await store.commit(game);
  assert.equal((await other.get('market')).data.companies.find((x: any) => x.id === firm.id).name, '新$&牌');
  assert.ok((await c.get('news')).data.some((n: any) => n.text.includes('「舊招牌」開張')), '舊新聞保留舊名');

  game.dirty.weeks.push({ week: 1, rank: 1, userId: id, name: '改名前', growth: 1, networth: 1 });
  const again = await Promise.all([c.post('user/rename', { name: 'NewName' }), c.post('user/rename', { name: 'NewName' })]);
  assert.deepEqual(again.map((r) => r.status).sort(), [200, 400]);
  assert.equal((await c.get('me')).data.gems, 15);
  const rank = (await other.get('ranking')).data;
  assert.ok(rank.now.some((r: any) => r.name === 'NewName') && rank.past.some((r: any) => r.name === 'NewName'));
  assert.equal((await other.get('market')).data.companies.find((x: any) => x.id === firm.id).owner, 'NewName');
  assert.equal((await client().post('login', { name: '改名前', password: 'password-1' })).status, 401);
  assert.equal((await client().post('login', { name: 'newname', password: 'password-1' })).status, 200);
  assert.equal((await other.post('user/rename', { name: 'ＮＥＷＮＡＭＥ' })).status, 400);
  assert.equal((await c.post('user/rename', { name: 'newname' })).status, 200, '只改自己的大小寫');
  assert.equal(me.gems, 5);
  await join('改名前'); // 舊名字空出來，別人可以用

  await store.idle();
  assert.equal(Number((await db.query('SELECT sum(amount) AS n FROM gem_ledger WHERE user_id = $1', [id]))[0]!.n), 5);
  const back = await new Store(db).load(Date.now(), makeRng(9));
  assert.deepEqual([back.user(id).name, back.user(id).gems, back.studioOf(id)!.name], ['newname', 5, '新$&牌']);
});

test('保護期縮短：舊存檔裡剩超過 12 小時的改成剩 12 小時，不到的直接開放；重開機不會再調一次', async () => {
  const { openEmbedded } = await import('../server/db.ts'), d = await openEmbedded(), s = new Store(d), g = await s.load(Date.now(), makeRng(3)), now = g.meta.now, H = 3_600_000;
  const list = g.meta.pros.slice(0, 7), age = [0, 5, 13, 35, 36, 40, 200]; list.forEach((p, i) => { p.since = now - age[i]! * H; });
  const left = (x: typeof g) => list.map(({ id }) => Math.max(0, 12 - (x.meta.now - x.meta.pros.find((p) => p.id === id)!.since) / H));
  await s.commit(g); await d.query(`UPDATE meta SET value = value #- '{state,settle12}' WHERE key = 'game'`);
  const s2 = new Store(d), g2 = await s2.load(now, makeRng(4)); assert.equal(g2.meta.now, now); assert.deepEqual(left(g2), [12, 12, 12, 12, 0, 0, 0]);
  g2.meta.pros.find((p) => p.id === list[0]!.id)!.since = now - 3 * H; await s2.commit(g2); // 之後的 3 小時：重開機不能又變回 12 小時
  const g3 = await new Store(d).load(now, makeRng(5)); assert.deepEqual(left(g3), [9, 12, 12, 12, 0, 0, 0]);
  await d.close?.();
});

test('人才行情調高：舊存檔裡既有人才的薪水照漲幅調一次，忠誠度目標不變；重開機不會再調', async () => {
  const { openEmbedded } = await import('../server/db.ts'), d = await openEmbedded(), s = new Store(d), g = await s.load(Date.now(), makeRng(3)), now = g.meta.now, u = g.addUser('老闆'), c = g.found(u.id, '老店', 'food'), was = { R: 0.2, SR: 0.28, SSR: 0.45 };
  c.floors = 8; for (let i = 0; i < 30; i++) c.people.push({ id: c.nextPerson++, d: i % 3 ? 'sales' : 'rd' });
  const list = [...new Map(g.meta.pros.map((p) => [p.talent, p])).values()].slice(0, 4), home = list[3]!; g.meta.pros = list;
  for (const p of list) Object.assign(p, { owner: u.id, at: p === home ? null : c.id, idle: p === home ? now : 0, contest: null, eye: null, quit: 0, rest: 0, loy: 60 });
  pros.syncAll(g); const fair = (x: typeof g, id: number, share?: typeof was) => { const p = x.meta.pros.find((k) => k.id === id)!; return fairPay(x.companies.get(c.id)!, pros.memberOf(p), undefined, share); };
  for (const p of list) p.pay = fair(g, p.id, was); list[0]!.quit = list[0]!.pay * 1.2; pros.syncAll(g);
  await s.commit(g, [{ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, 'x', 's', 'h', JSON.stringify(u)] }]); await d.query(`UPDATE meta SET value = value #- '{state,value}' WHERE key = 'game'`);
  const g2 = await new Store(d).load(now, makeRng(4)), pay = (x: typeof g) => list.map(({ id }) => x.meta.pros.find((p) => p.id === id)!.pay), after = pay(g2);
  list.forEach((p, i) => { assert.ok(Math.abs(after[i]! / fair(g2, p.id) - 1) < 0.02, `${p.talent} ${after[i]}`); assert.ok(after[i]! >= p.pay); });
  assert.ok(after.some((x, i) => x > list[i]!.pay * 1.2)); assert.ok(g2.meta.pros.find((p) => p.id === list[0]!.id)!.quit > after[0]!); assert.deepEqual(g2.meta.value, CAREER.value);
  assert.equal(g2.dirty.logs.filter((l) => l.text.startsWith('人才的行情調高了')).length, 1);
  for (const m of g2.companies.get(c.id)!.team) assert.equal(m.pay, g2.meta.pros.find((p) => p.id === m.pro)!.pay);
  const s2 = new Store(d); await s2.commit(g2); assert.deepEqual(pay(await new Store(d).load(now, makeRng(5))), after);
  await d.close?.();
});
test('2027-01-01 調薪後的存檔：虧錢又負債的公司一讀進來就退回多乘的薪水，重開機不會再退', async () => {
  const { openEmbedded } = await import('../server/db.ts'), d = await openEmbedded(), s = new Store(d), g = await s.load(Date.now(), makeRng(3)), now = g.meta.now, u = g.addUser('老闆'), c = g.found(u.id, '老店', 'food');
  c.floors = 8; g.recount(c); const list = [...new Map(g.meta.pros.map((p) => [p.talent, p])).values()].slice(0, 12); g.meta.pros = list;
  for (const p of list) Object.assign(p, { owner: u.id, at: c.id, idle: 0, contest: null, eye: null, quit: 0, rest: 0, loy: 60, since: 0 });
  pros.syncAll(g); for (const p of list) p.pay = fairPay(c, pros.memberOf(p)) * 3; pros.syncAll(g); c.treasury = -2000; c.debtUntil = now + 3_600_000; assert.ok(pros.netOf(g, c) < 0);
  await s.commit(g, [{ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, 'x', 's', 'h', JSON.stringify(u)] }]); await d.query(`UPDATE meta SET value = value #- '{state,raisedAt}' WHERE key = 'game'`);
  const pay = (x: typeof g) => list.map(({ id }) => x.meta.pros.find((p) => p.id === id)!.pay), g2 = await new Store(d).load(now, makeRng(4)), c2 = g2.companies.get(c.id)!;
  assert.ok(pay(g2).every((x, i) => x < list[i]!.pay)); assert.equal(c2.treasury, -2000); assert.ok(c2.debtUntil > now + 2 * 86_400_000); assert.ok(g2.meta.raisedAt > 0);
  await new Store(d).commit(g2); const g3 = await new Store(d).load(now, makeRng(5)); assert.deepEqual(pay(g3), pay(g2)); assert.equal(g3.companies.get(c.id)!.debtUntil, c2.debtUntil);
  await d.close?.();
});
test('自動留人願意加到的上限，要比行情高，不然連行情都加不到', () => { for (const v of Object.values(CAREER.value)) assert.ok(CAREER.guard > v); });

test('公司名單分得出是哪一位人才：舊存檔沒寫的，讀進來就補上；有兩位一樣的，重開機後還是兩位', async () => {
  const { openEmbedded } = await import('../server/db.ts'), d = await openEmbedded(), s = new Store(d), g = await s.load(Date.now(), makeRng(3)), u = g.addUser('疊人'), c = g.found(u.id, '疊人公司', 'food'), now = g.meta.now;
  const one = g.meta.pros.find((p) => p.talent === 'monk') ?? { ...structuredClone(g.meta.pros[0]!), talent: 'monk', id: ++g.meta.serial }; g.meta.pros = g.meta.pros.filter((p) => p !== one); c.floors = 3;
  for (const xp of [0, 600]) g.meta.pros.push({ ...structuredClone(one), id: ++g.meta.serial, owner: u.id, at: c.id, xp, pay: 5 + xp / 100, contest: null, eye: null });
  syncAll(g); await s.commit(g, [{ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, 'x', 's', 'h', JSON.stringify(u)] }]);
  const want = g.companies.get(c.id)!.team; assert.deepEqual(want.map((m) => [m.id, m.star, m.pay]), [['monk', 1, 5], ['monk', 5, 11]]);
  assert.deepEqual((await new Store(d).load(now, makeRng(4))).companies.get(c.id)!.team, want);
  await d.query(`UPDATE companies SET data = jsonb_set(data, '{team}', (SELECT jsonb_agg(m - 'pro') FROM jsonb_array_elements(data->'team') m)) WHERE id = ${c.id}`);
  assert.deepEqual((await new Store(d).load(now, makeRng(5))).companies.get(c.id)!.team, want);
});
