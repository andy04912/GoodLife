import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, HOUR, round2 } from '../shared/economy.ts';
import { openEmbedded } from '../server/db.ts';
import { makeRng, type Game } from '../server/game.ts';
import { fillCosts, gainsOf } from '../server/gains.ts';
import { Store } from '../server/store.ts';

async function setup() {
  const db = await openEmbedded(), store = new Store(db), g = await store.load(Date.UTC(2026, 11, 28, 4), makeRng(3)), u = g.addUser('損益');
  u.cash = 1_000_000;
  await store.commit(g, [{ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, 'x', 's', 'h', JSON.stringify(u)] }]);
  const npc = g.active().filter((c) => c.kind === 'npc' && c.id !== g.meta.mega?.companyId);
  return { db, store, g, u, npc };
}
const costs = async (db: Awaited<ReturnType<typeof setup>>['db']) => (await db.query(`SELECT data->'cost' AS cost FROM ledger WHERE data->>'kind' IN ('sell', 'bust', 'buyout') ORDER BY id`)).map((r) => r.cost as number | null);
/** 還原成舊版的紀錄：沒有成本與當下股價。 */
const old = (db: Awaited<ReturnType<typeof setup>>['db']) => db.query(`UPDATE ledger SET data = data - 'cost' - 'quote'`);
const trades = (g: Game, id: number, a: number, b: number) => { g.trade(id, a, 'buy', 300); g.advance(g.meta.now + 2 * HOUR); g.trade(id, a, 'buy', 77); g.trade(id, a, 'sell', 101); g.advance(g.meta.now + 2 * HOUR); g.trade(id, a, 'sell', 50); g.trade(id, b, 'buy', 40); g.goBust(g.company(b), '{c}倒了'); };

test('已實現損益：每筆的損益加起來等於累計值，買進不列，費用拆得開', async () => {
  const { db, store, g, u, npc: [a, b] } = await setup();
  trades(g, u.id, a!.id, b!.id);
  await store.commit(g);
  const list = await gainsOf(db, g, u.id), out = list.filter((x) => x.kind !== 'dividend');
  assert.deepEqual(out.map((x) => x.kind), ['bust', 'sell', 'sell']);
  assert.equal(round2(out.reduce((n, x) => n + x.gain!, 0)), u.realized);
  assert.equal(round2(list.filter((x) => x.kind === 'dividend').reduce((n, x) => n + x.amount, 0)), u.dividends);
  assert.equal(out[0]!.amount, 0); assert.ok(out[0]!.gain! < 0);
  for (const x of out.slice(1)) assert.ok(x.quote! >= x.price && x.price * x.qty > x.amount);
  await db.close();
});

test('已實現損益：分紅同一家公司一天一筆，同一天排在買賣後面', async () => {
  const { db, store, g, u, npc: [a, b] } = await setup();
  g.trade(u.id, a!.id, 'buy', 300); g.trade(u.id, b!.id, 'buy', 300);
  g.trade(u.id, a!.id, 'sell', 10);
  g.advance(g.meta.now + DAY);
  g.trade(u.id, a!.id, 'sell', 10);
  await store.commit(g);
  const list = await gainsOf(db, g, u.id);
  assert.deepEqual(list.map((x) => x.kind), ['sell', 'dividend', 'dividend', 'sell', 'dividend', 'dividend']);
  await db.close();
});

test('舊紀錄補成本：推得出來的跟新版記的一樣，對不起來的記成沒有，不會重算', async () => {
  const { db, store, g, u, npc: [a, b, c] } = await setup();
  trades(g, u.id, a!.id, b!.id);
  await store.commit(g);
  const want = await costs(db);
  await old(db);
  const again = await new Store(db).load(g.meta.now, makeRng(4));
  assert.deepEqual(await costs(db), want);
  assert.equal(again.user(u.id).realized, u.realized);
  // 沒有買進紀錄的持股（例如經營權大戰後留下的股份）
  g.setHolding(u.id, c!.id, 500, 9000);
  g.trade(u.id, c!.id, 'buy', 5); g.trade(u.id, c!.id, 'sell', 3);
  await store.commit(g);
  await old(db);
  await fillCosts(db, g);
  assert.deepEqual(await costs(db), [...want, null]);
  const x = (await gainsOf(db, g, u.id)).find((r) => r.company === c!.name && r.kind === 'sell')!;
  assert.deepEqual([x.gain, x.cost, x.quote], [null, null, null]);
  await db.close();
});
