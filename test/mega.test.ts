// 全服大事件：公平性、保密、排程、存檔與撞期。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, HOUR, MEGA, megaMove, nextMegaAt } from '../shared/economy.ts';
import { openEmbedded } from '../server/db.ts';
import { Game, makeRng } from '../server/game.ts';
import { announce, settleMega, skipMissed } from '../server/mega.ts';
import { Store } from '../server/store.ts';
import { snap, whyChanged } from '../server/why.ts';

const MINUTE = 60_000, NOON = Date.UTC(2026, 11, 28, 2); // 台北 10:00
function world(seed: number) {
  const g = new Game(makeRng(seed)); g.seed(NOON, 2 * HOUR);
  g.meta.nextSwan = g.meta.nextCrisis = Infinity;
  return { g, u: g.addUser('甲') };
}
const said = (g: Game, re: RegExp) => g.dirty.events.filter((e) => e.kind === 'mega' && re.test(e.text));

test('長期不賺不賠：六成照預告、四成反向 1.5 倍，平均是 0；抽出來的比例與幅度也對', () => {
  for (const up of [true, false]) for (const size of MEGA.sizes) {
    assert.ok(Math.abs(MEGA.hit * megaMove(up, size, true) + (1 - MEGA.hit) * megaMove(up, size, false)) < 1e-12);
    assert.ok(Math.abs(megaMove(up, size, false) + megaMove(up, size, true) * 1.5) < 1e-12);
  }
  const { g } = world(1); let hits = 0, sum = 0; const N = 6000;
  for (let i = 0; i < N; i++) {
    g.meta.mega = null;
    const m = announce(g, g.meta.now)!, c = g.company(m.companyId), lp = c.lp, fund = c.fund;
    settleMega(g);
    const d = g.meta.megaDone!, real = Math.exp(c.lp - lp) - 1;
    assert.ok(Math.abs(real - megaMove(m.up, m.size, d.hit)) < 1e-9); assert.ok(Math.abs(c.fund / fund - 1 - real) < 1e-9, '獲利同步調整，事後不會自己漲跌回去');
    hits += Number(d.hit); sum += real; c.lp = lp; c.fund = fund;
  }
  assert.ok(Math.abs(hits / N - 0.6) < 0.025, `照預告 ${hits / N}`); assert.ok(Math.abs(sum / N) < 0.012, `平均 ${sum / N}`);
});

test('每天照表預告、倒數、揭曉；只挑電腦公司；每次只揭曉一次', () => {
  const { g } = world(2);
  assert.equal(new Date(nextMegaAt(NOON)).toISOString(), '2026-12-28T04:30:00.000Z');
  g.advance(NOON + 29 * MINUTE); assert.equal(g.meta.mega, null);
  g.advance(NOON + 31 * MINUTE); const m = g.meta.mega!; assert.equal(m.at, NOON + 2.5 * HOUR); assert.equal(g.company(m.companyId).kind, 'npc');
  g.advance(m.at - 1000); assert.equal(g.meta.mega, m); assert.equal(said(g, /揭曉：/).length, 0);
  g.advance(m.at, 1000); assert.equal(g.meta.mega, null); assert.equal(g.meta.megaDone!.id, m.id); assert.ok(g.urgent);
  g.advance(NOON + 7 * DAY); assert.equal(said(g, /揭曉：/).length, 14); assert.equal(said(g, /預告：/).length, 14);
});

test('揭曉前任何地方都沒有答案：同一個存檔可以走向兩種結果', () => {
  const { g } = world(3); g.advance(NOON + HOUR);
  assert.deepEqual(Object.keys(g.meta.mega!).sort(), ['at', 'companyId', 'id', 'name', 'size', 'text', 'up']); assert.ok(!g.meta.drifts.some((d) => d.id === g.meta.mega!.companyId));
  const seen = new Set<boolean>(), saved = structuredClone(g.meta);
  for (let i = 0; i < 20; i++) { g.meta = structuredClone(saved); g.meta.now = saved.mega!.at; g.rng = makeRng(i); settleMega(g); seen.add(g.meta.megaDone!.hit); }
  assert.equal(seen.size, 2);
});

test('揭曉的漲跌一次到位，之後不會繼續漲或跌回來', () => {
  let drift = 0; const N = 60;
  for (let i = 0; i < N; i++) { const { g } = world(500 + i); g.advance(NOON + 2.5 * HOUR); const d = g.meta.megaDone!, c = g.company(d.companyId); assert.ok(c.status === 'listed'); g.meta.drifts = []; const p = g.price(c); g.advance(g.meta.now + 6 * HOUR); drift += (Math.log(g.price(c) / p) * Math.sign(d.move)) / N; }
  assert.ok(Math.abs(drift) < 0.03, `事後順勢 ${drift}`);
});

test('黑天鵝撞期會延後，倒數中的股票不會同時飆漲、爆危機', () => {
  const { g } = world(4); g.advance(NOON + HOUR); const m = g.meta.mega!; g.meta.nextSwan = g.meta.now;
  g.advance(g.meta.now + MINUTE); assert.equal(g.meta.swan, null); assert.ok(g.meta.nextSwan >= m.at + MEGA.swanGapMs);
  for (let i = 0; i < 60; i++) { assert.notEqual(g.spawnSurge()?.company.id, m.companyId); assert.notEqual(g.spawnCrisis()?.company.id, m.companyId); }
  const b = world(5).g; b.meta.nextSwan = NOON + 10 * MINUTE; b.advance(NOON + 20 * MINUTE); assert.equal(b.meta.swan, null, '快要預告時也不行');
  const c = world(6).g; let swans = 0; c.onEvent = (e) => { if (e.kind === 'swan' && e.tone === 'down') { swans++; assert.equal(c.meta.mega, null, '黑天鵝發生時沒有大事件在倒數'); } };
  for (let i = 0; i < 40; i++) { c.meta.nextSwan = Math.min(c.meta.nextSwan ?? Infinity, c.meta.now + 5 * HOUR * c.rng.uniform()); c.advance(c.meta.now + DAY); } assert.ok(swans > 20, `${swans}`);
});

test('持股的人會收到通知，離線報告寫得出大事件', () => {
  const { g, u } = world(7); g.advance(NOON + HOUR); const c = g.company(g.meta.mega!.companyId); g.trade(u.id, c.id, 'buy', 50); g.touch(u.id); const from = snap(g, u.id);
  g.advance(NOON + 3 * HOUR); assert.ok(g.dirty.logs.some((x) => x.userId === u.id && /大事件揭曉：你持有的/.test(x.text)));
  const why = whyChanged(g, u, from, new Map(), g.dirty.ledger.filter((r) => r.userId === u.id && r.t > from.t), g.dirty.events); assert.match(why[1]!.lines[0]!.note!, /其中大事件 [+−]/);
});

test('重開機：倒數接著走、結果不重抽；停機錯過的不補辦；舊存檔讀得進來', async () => {
  const db = await openEmbedded(), store = new Store(db), g = await store.load(NOON, makeRng(8)), u = g.addUser('乙');
  await store.commit(g, [{ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, 'b', 'a', 'a', JSON.stringify(u)] }]);
  g.advance(NOON + HOUR); assert.ok(g.urgent); await store.commit(g, [], true); assert.equal(g.urgent, false);
  const two = await store.load(NOON, makeRng(9)); assert.deepEqual(two.meta.mega, g.meta.mega);
  skipMissed(two, NOON + 3 * HOUR); two.advance(NOON + 3 * HOUR); assert.equal(said(two, /揭曉：/).length, 1, '停機時到期，開回來就揭曉'); await store.commit(two, [], true);
  const three = await store.load(NOON, makeRng(10)), done = three.meta.megaDone; assert.deepEqual(done, two.meta.megaDone); three.advance(NOON + 4 * HOUR); assert.deepEqual(three.meta.megaDone, done); assert.equal(said(three, /./).length, 0);
  skipMissed(three, NOON + 12 * HOUR); three.advance(NOON + 12 * HOUR); assert.equal(said(three, /./).length, 0, '停機時沒預告到的直接跳過');
  await db.query(`UPDATE meta SET value = value #- '{state,mega}' #- '{state,megaDone}' #- '{state,nextMega}' WHERE key = 'game'`, []);
  const old = await store.load(NOON, makeRng(11)); assert.deepEqual([old.meta.mega, old.meta.megaDone, old.meta.nextMega], [null, null, 0]); old.advance(old.meta.now + 2 * DAY); assert.ok(old.meta.megaDone);
  await db.close();
});
