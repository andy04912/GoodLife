// 做空：跌了賺、漲了賠，最多賠光押金；下市、倒閉、換老闆都會結束空單。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CFG, DAY, HOUR, SHORT, shortStop, shortWorth } from '../shared/economy.ts';
import { GOALS } from '../shared/goals.ts';
import { openEmbedded } from '../server/db.ts';
import { delist, hurt } from '../server/delist.ts';
import { gainsOf } from '../server/gains.ts';
import { Game, GameError, broken, makeRng, type Company } from '../server/game.ts';
import * as money from '../server/money.ts';
import { chargeShorts, coverShort, needShort, openShort, shortFees, shortRoom, shortStep } from '../server/short.ts';
import { Store } from '../server/store.ts';
import { snap, whyChanged } from '../server/why.ts';

const throws = (fn: () => unknown, msg: RegExp) => assert.throws(fn, (e) => e instanceof GameError && msg.test(e.message)), near = (a: number, b: number, d = 0.05) => assert.ok(Math.abs(a - b) <= d, `${a} 應該是 ${b}`);
function world(seed = 1) { const g = new Game(makeRng(seed)); g.seed(Date.UTC(2026, 11, 23, 4), 2 * HOUR); g.meta.nextSwan = g.meta.nextCrisis = Infinity; return g; }
function player(g: Game, name = '甲', cash = 1e6) { const u = g.addUser(name); u.cash = cash; u.goals = GOALS.map((x) => x.id); return u; }
const npc = (g: Game, i = 0) => g.active().filter((c) => c.kind === 'npc')[i]!;
/** 股價直接擺到現在的幾倍；均價一起搬，才不會碰到「漲太多」。 */
const move = (c: Company, k: number) => { c.lp += Math.log(k); c.mean = c.lp; };
function boss(g: Game, name: string) {
  const u = player(g, name, 5e6), c = g.found(u.id, `${name}公司`, 'food');
  c.floors = 6; for (let i = 0; i < 20; i++) c.people.push({ id: c.nextPerson++, d: i % 3 ? 'sales' : 'rd' });
  g.recount(c); c.ema = g.steady(c); g.ipo(u.id, 0.3); c.listedAt -= 30 * DAY; c.lastRaise = 0; c.nextTrouble = c.nextOffer = Infinity;
  return { u, c };
}

test('跌了賺、漲了賠，錢加得起來；開空單的當下只少了手續費', () => {
  for (const k of [0.8, 1.2]) {
    const g = world(), u = player(g), c = npc(g), p = g.price(c), worth = g.networth(u.id);
    openShort(g, u.id, c.id, 100);
    near(u.cash, 1e6 - p * 100); const s = u.shorts[c.id]!; near(s.margin, p * 100);
    near(g.networth(u.id), worth - (g.price(c) * 100 - s.open)); assert.ok(g.price(c) < p, '做空把股價往下壓'); near(g.worthParts(u.id).stocks, s.margin + s.open - g.price(c) * 100);
    move(c, k); const q = g.price(c), r = coverShort(g, u.id, c.id, 100).sale;
    near(r.gain!, s.open - r.price * 100 * (1 + CFG.fee)); assert.equal(r.gain! > 0, k < 1); near(Math.abs(r.gain!), Math.abs(p - q) * 100, p * 100 * 0.02);
    near(u.cash, 1e6 + r.gain!); near(g.networth(u.id), u.cash); assert.deepEqual(u.shorts, {}); near(u.realized, r.gain!); assert.equal(r.kind, 'cover'); near(r.cost!, s.margin);
  }
});
test('分次做空會合併，分次回補照比例，加起來跟一次一樣', () => {
  const run = (list: number[]) => { const g = world(), u = player(g), c = npc(g); openShort(g, u.id, c.id, 60); openShort(g, u.id, c.id, 40); assert.equal(u.shorts[c.id]!.qty, 100); move(c, 0.9); for (const n of list) coverShort(g, u.id, c.id, n); return u.cash; };
  near(run([100]), run([30, 70]), 15); assert.ok(run([100]) >= run([30, 70]) - 1.5, '拆單不會比較便宜');
  const g = world(), u = player(g), c = npc(g); openShort(g, u.id, c.id, 10); throws(() => coverShort(g, u.id, c.id, 11), /只做空了 10 股/); throws(() => coverShort(g, u.id, npc(g, 1).id, 1), /沒有做空/);
});
test('漲太多會先通知、再自動回補；一口氣漲再多也只賠光押金，不會欠錢', () => {
  const g = world(), u = player(g), c = npc(g); openShort(g, u.id, c.id, 100); const stop = shortStop(u.shorts[c.id]!), base = g.price(c);
  near(shortWorth(u.shorts[c.id]!, stop), u.shorts[c.id]!.margin * SHORT.keep);
  move(c, 1.6); shortStep(g); shortStep(g); assert.equal(g.dirty.logs.filter((l) => /就會自動回補/.test(l.text)).length, 1, '只通知一次'); assert.ok(u.shorts[c.id]);
  move(c, (stop * 1.001) / g.price(c)); shortStep(g); assert.ok(!u.shorts[c.id]); assert.ok(g.dirty.logs.some((l) => l.userId === u.id && /空單自動回補/.test(l.text))); assert.ok(u.cash > 1e6 - base * 100 && u.cash < 1e6);
  assert.equal(g.dirty.ledger.at(-1)!.short!.end, 'auto');
  const g2 = world(), v = player(g2, '乙', 5000), d = npc(g2), n = Math.floor(5000 / g2.price(d)); openShort(g2, v.id, d.id, n); const left = v.cash; move(d, 9); shortStep(g2); assert.equal(v.cash, left, '拿回 0，不會變負的'); assert.ok(v.cash >= 0);
});
test('離線的人照樣自動回補，步長很大也一樣', () => {
  const g = world(), u = player(g), c = npc(g); openShort(g, u.id, c.id, 50);
  g.meta.drifts.push({ target: 'price', id: c.id, perMs: 0.9 / HOUR, until: g.meta.now + HOUR }); g.advance(g.meta.now + 2 * HOUR, 5 * 60_000);
  assert.ok(!u.shorts[c.id]); assert.ok(u.cash > 0 && u.cash < 1e6); assert.equal(broken(g), null);
});
test('借股票的費用和公司發的分紅由做空的人付', () => {
  const g = world(), u = player(g), c = npc(g); openShort(g, u.id, c.id, 100); const s = u.shorts[c.id]!;
  for (let i = 0; i < 24; i++) shortFees(g); near(s.paid, g.price(c) * 100 * SHORT.daily, 0.2);
  const was = s.paid; chargeShorts(g, c, 0.5); near(s.paid, was + 50); const cash = u.cash; g.advance(g.meta.now + HOUR); assert.ok(u.shorts[c.id]!.paid > was + 50); assert.equal(u.cash, cash, '從空單扣，不動現金');
});
test('看得出接下來會跌的時候借不到股票，還沒公開的不能透露', () => {
  const g = world(), u = player(g), c = npc(g), { meta } = g, now = meta.now;
  needShort(g, u, c);
  meta.hot = [{ id: c.id, from: now + HOUR, until: now + 2 * HOUR }]; needShort(g, u, c); // 還沒發快報
  meta.hot[0]!.from = now; throws(() => needShort(g, u, c), /正在飆漲/);
  meta.hot[0]!.until = now + 1000; g.advance(now + 2000); assert.equal(meta.hot.length, 0); throws(() => needShort(g, u, c), /大漲過/); c.lendAt = 0;
  meta.crises = [{ id: c.id, until: now + DAY, dies: false }]; throws(() => needShort(g, u, c), /財務危機/); meta.crises = [];
  meta.drifts = [{ target: 'tide', id: c.id, perMs: -1e-9, from: now + HOUR, until: now + 2 * HOUR }]; needShort(g, u, c); meta.drifts[0]!.from = now; throws(() => needShort(g, u, c), /正在急跌/); meta.drifts = [];
  c.lp = c.mean + Math.log(SHORT.heat * 1.01); throws(() => needShort(g, u, c), /漲太多/); c.tide += 0.2; needShort(g, u, c);
});
test('自己的公司、買過新聞、剛出手、有持股或掛單都不能做空；做空時也不能買進', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), c = npc(g);
  throws(() => openShort(g, a.u.id, a.c.id, 1), /自家股票/);
  g.setHolding(a.u.id, c.id, 5, 100); throws(() => openShort(g, a.u.id, c.id, 1), /先賣掉/); g.setHolding(a.u.id, c.id, 0, 0);
  const o = g.placeOrder(a.u.id, c.id, 'buy', 1, 1); throws(() => openShort(g, a.u.id, c.id, 1), /掛單/); g.cancelOrder(a.u.id, o.id);
  hurt(g, b.c, a.u.id, 5, 'ad'); throws(() => openShort(g, a.u.id, b.c.id, 1), /剛對這家公司出手/);
  openShort(g, a.u.id, c.id, 1); throws(() => g.trade(a.u.id, c.id, 'buy', 1), /先回補/); throws(() => g.placeOrder(a.u.id, c.id, 'buy', 1, 1), /先回補/);
  throws(() => openShort(g, a.u.id, c.id, 0), /股數/); throws(() => openShort(g, a.u.id, c.id, 1.5), /股數/); a.u.cash = 1; throws(() => openShort(g, a.u.id, c.id, 10), /押金/);
});
test('每人一成；全部人合計，電腦公司三成、玩家公司一成半；流通股變少時，既有空單留著，只是不能再開', () => {
  const g = world(), c = npc(g), max = Math.floor(g.float(c) * SHORT.cap), list = ['甲', '乙', '丙', '丁'].map((n) => player(g, n, 1e9));
  throws(() => openShort(g, list[0]!.id, c.id, max + 1), /最多再做空/);
  for (const u of list.slice(0, 3)) openShort(g, u.id, c.id, max);
  assert.ok(shortRoom(g, list[3]!, c) <= 3); throws(() => openShort(g, list[3]!.id, c.id, 100), /最多再做空|借光/);
  const f = boss(g, '戊'); openShort(g, list[0]!.id, f.c.id, shortRoom(g, list[0]!, f.c)); assert.equal(shortRoom(g, list[3]!, f.c), Math.floor(g.float(f.c) * SHORT.total.studio - list[0]!.shorts[f.c.id]!.qty)); openShort(g, list[3]!.id, f.c.id, shortRoom(g, list[3]!, f.c)); f.c.founderShares += Math.floor(g.float(f.c) / 2); assert.equal(shortRoom(g, list[3]!, f.c), 0); coverShort(g, list[3]!.id, f.c.id, list[3]!.shorts[f.c.id]!.qty);
});
test('倒閉整筆賺到；打到下市照股東拿回的價格；換老闆時新老闆的空單結束', () => {
  const g = world(), c = npc(g), u = player(g), a = boss(g, '甲'), b = boss(g, '乙');
  openShort(g, u.id, c.id, 100); const open = u.shorts[c.id]!.open; g.goBust(c, '{c}倒了'); near(g.dirty.ledger.findLast((r) => r.userId === u.id)!.amount, open + g.dirty.ledger.findLast((r) => r.userId === u.id)!.cost!); assert.deepEqual(u.shorts, {}); near(u.realized, open);
  openShort(g, u.id, a.c.id, 100); const p = Math.min(g.price(a.c), g.average(a.c)); delist(g, a.c); const r = g.dirty.ledger.findLast((x) => x.kind === 'cover')!; assert.equal(r.price, p); assert.equal(r.short!.end, 'delist'); assert.deepEqual(u.shorts, {});
  const w = player(g, '新老闆', 1e8); w.createdAt -= 9 * DAY; g.found(w.id, '新公司', 'tech').status = 'listed'; openShort(g, w.id, b.c.id, 50); g.at(b.c.id, () => money.setForSale(g, b.u.id, true)); money.buyCompany(g, w.id, b.c.id);
  assert.equal(b.c.ownerId, w.id); assert.deepEqual(w.shorts, {}); assert.equal(g.dirty.ledger.findLast((x) => x.kind === 'cover')!.short!.end, 'boss');
});
test('存檔讀回來一樣；舊存檔沒有空單也能開；離線報告和資產加得起來', async () => {
  const db = await openEmbedded(), s = new Store(db), g = await s.load(Date.now(), makeRng(3)), u = player(g), c = npc(g, 2);
  await s.commit(g, [{ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, 'a', 'a', 'a', JSON.stringify(u)] }]);
  c.lp = c.mean; const from = snap(g, u.id); openShort(g, u.id, c.id, 100); g.advance(g.meta.now + 3 * HOUR); await s.commit(g, [], true);
  const g2 = await new Store(db).load(g.meta.now, makeRng(4)); assert.deepEqual(g2.user(u.id).shorts, u.shorts); near(g2.networth(u.id), g.networth(u.id));
  const list = whyChanged(g, u, from, new Map(), g.dirty.ledger.concat((await db.query('SELECT data FROM ledger WHERE user_id = $1', [u.id])).map((r) => r.data)), []); assert.ok(Math.abs(list.reduce((n, x) => n + x.amount, 0) - (g.networth(u.id) - from.worth)) <= 2); assert.ok(list[1]!.lines.some((x) => /做空/.test(x.text)));
  coverShort(g, u.id, c.id, 100); await s.commit(g); const rows = await gainsOf(db, g, u.id); assert.equal(rows[0]!.kind, 'cover'); assert.equal(rows[0]!.short!.end, 'self');
  await db.query(`UPDATE users SET data = data - 'shorts'`); await db.query(`UPDATE companies SET data = data - 'lendAt'`);
  const g3 = await new Store(db).load(g.meta.now, makeRng(5)); assert.deepEqual(g3.user(u.id).shorts, {}); assert.equal(broken(g3), null); g3.advance(g3.meta.now + HOUR); const x = g3.active().find((k) => k.kind === 'npc' && k.lendAt <= g3.meta.now && !g3.meta.hot.some((h) => h.id === k.id) && !g3.meta.crises.some((h) => h.id === k.id))!; x.lp = x.mean; openShort(g3, u.id, x.id, 1); // 這一小時剛好飆漲的公司本來就借不到，挑沒事的
});
