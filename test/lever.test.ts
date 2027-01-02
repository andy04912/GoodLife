// 槓桿：賺賠放大，賠到個人資產的 90% 強制平倉，可以賠到欠債；看得出漲跌的時候不能開，大事件揭曉前高倍數先結束。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, HOUR, LEVER, MEGA, leverWorth, pathPrice, pushOf } from '../shared/economy.ts';
import { MEDIA } from '../shared/arena.ts';
import { forceOf, outPrice } from '../server/force.ts';
import { GOALS } from '../shared/goals.ts';
import { openEmbedded } from '../server/db.ts';
import { gainsOf } from '../server/gains.ts';
import { Game, GameError, broken, makeRng, type Company, type GameEvent } from '../server/game.ts';
import { oweHour, sellOff } from '../server/owe.ts';
import { openShort } from '../server/short.ts';
import { closeLever, leverFees, leverLimit, leverMost, leverView, leverStep, needLever, openLever } from '../server/lever.ts';
import { buyBack, cashable } from '../server/money.ts';
import { settleMega } from '../server/mega.ts';
import { buyAd } from '../server/politics.ts';
import { Store } from '../server/store.ts';
import { snap, whyChanged } from '../server/why.ts';
import { spawnSwan } from '../server/waves.ts';

const throws = (fn: () => unknown, msg: RegExp) => assert.throws(fn, (e) => e instanceof GameError && msg.test(e.message)), near = (a: number, b: number, d = 0.05) => assert.ok(Math.abs(a - b) <= d, `${a} 應該是 ${b}`);
/** 停在一個看得到、沒有任何事在發生的時刻。 */
function calm(g: Game) { g.meta.drifts = []; g.meta.hot = []; g.meta.crises = []; g.meta.mega = null; g.meta.nextSwan = g.meta.nextCrisis = g.meta.nextMega = g.meta.nextBull = Infinity; for (const c of g.companies.values()) c.lendAt = 0; g.meta.pulse = {}; g.meta.tips = []; return g; }
function world(seed = 1) { const g = new Game(makeRng(seed)); g.seed(Date.UTC(2026, 11, 23, 4), 2 * HOUR); return calm(g); }
function player(g: Game, name = '甲', cash = 1e6) { const u = g.addUser(name); u.cash = cash; u.aid = 0; u.goals = GOALS.map((x) => x.id); return u; }
const npc = (g: Game, i = 0) => g.active().filter((c) => c.kind === 'npc')[i]!;
const move = (c: Company, k: number) => { c.lp += Math.log(k); c.mean = c.lp; };
/** 讓畫面上的股價剛好是 p，力道照舊。 */
const priceAt = (c: Company, p: number) => { c.lp = Math.log(p) - pushOf(forceOf(c)); };
const open = (g: Game, id: number, c: Company, dir: 1 | -1, times: number, margin = 1000, seen?: number) => openLever(g, id, c.id, { dir, times, margin, seen });

test('做多漲了賺、做空跌了賺；賺賠是股價變動乘上倍數，錢加得起來', () => {
  for (const dir of [1, -1] as const) for (const k of [0.98, 1.02]) {
    const g = world(), u = player(g), c = npc(g), p = g.price(c); open(g, u.id, c, dir, 20, 10_000);
    const l = { ...u.levers[c.id]! }; near(u.cash, 990_000); near(g.networth(u.id), 990_000 + leverWorth(l, l.entry), 5); assert.ok(Math.abs(l.qty * p - 200_000) <= p); assert.ok(dir * (l.entry - p) > 0 && dir * (g.price(c) - l.entry) > 0, '自己推高自己的進場價');
    move(c, k); const q = outPrice(g, c, l), { sale } = closeLever(g, u.id, c.id); near(q / l.entry, k, 1e-4);
    near(sale.gain!, dir * l.qty * (q - l.entry) - l.qty * (l.entry + q) * LEVER.fee, 0.1); assert.equal(sale.gain! > 0, dir > 0 === k > 1); near(u.cash, 1e6 + sale.gain!); near(u.realized, sale.gain!); near(g.networth(u.id), u.cash); assert.deepEqual(u.levers, {});
    assert.equal(sale.kind, 'unlever'); assert.equal(sale.lever!.end, 'self'); assert.equal(sale.cost, 10_000);
  }
});
test('賠到個人資產的 90% 強制平倉，畫面寫的價錢算得準；賺錢沒有上限', () => {
  for (const dir of [1, -1] as const) for (const times of LEVER.times) {
    const run = (slack: number) => { const g = world(), u = player(g, '甲', 3000), c = npc(g), { stop } = open(g, u.id, c, dir, times, Math.min(1000, (3000 * LEVER.book) / times - 1)); if (stop <= 0) return null; priceAt(c, stop * (1 + slack)); leverStep(g); return { g, u, c }; };
    const ok = run(dir * 1e-3), a = run(-dir * 1e-4); { const g = world(); near(leverLimit(g, player(g, '乙', 3000)), 2700); }
    if (ok) assert.ok(ok.u.levers[ok.c.id], '還沒到');
    if (a) { assert.deepEqual(a.u.levers, {}); assert.equal(a.g.dirty.ledger.at(-1)!.lever!.end, 'auto'); near(a.u.cash, 300, times * 0.2 + 1); assert.equal(a.u.owed, 0); }
    { const g = world(), u = player(g), c = npc(g); open(g, u.id, c, dir, times); move(c, dir > 0 ? 9 : 0.1); leverStep(g); assert.ok(u.levers[c.id], '賺再多也不會自動平倉'); }
  }
});
test('好幾張單合起來算 90%，到了全部平倉；資產多的人一張小單賠很多倍也不平', () => {
  const g = world(), u = player(g, '甲', 10_500), [c, d] = [npc(g), npc(g, 1)]; open(g, u.id, c, 1, 100, 1000); open(g, u.id, d, 1, 100, 1000);
  const drop = 0.046; for (const x of [c, d]) move(x, 1 - drop / 2); leverStep(g); assert.equal(Object.keys(u.levers).length, 2); for (const x of [c, d]) move(x, 1 - drop / 2); leverStep(g); assert.deepEqual(u.levers, {}); assert.ok(u.cash > 0 && u.cash < 1055); assert.equal(u.owed, 0);
  const h = world(), r = player(h), k = npc(h); open(h, r.id, k, 1, 100, 1000); move(k, 0.9); leverStep(h); assert.ok(r.levers[k.id]); closeLever(h, r.id, k.id); near(r.cash, 1e6 - 10_000, 400);
});
/** 一間上市公司，老闆持有七成。 */
function firm(g: Game, id: number, name: string, value: number) { const f = g.found(id, name, 'food'); f.treasury = value / 0.7; f.status = 'listed'; f.shares = 10_000; f.founderShares = 7000; f.listedAt = 0; f.trust = 100; f.lp = f.mean = Math.log(value / 7000); f.peak = { v: f.mean, t: g.meta.now }; return f; }
test('賠超過現金：先賣股票，賣到夠為止，公司不動', () => {
  const g = world(), u = player(g, '甲', 1e5), [c, d] = [npc(g), npc(g, 1)], f = firm(g, u.id, '甲公司', 1e5); g.trade(u.id, d.id, 'buy', 100); const p = g.price(d); g.placeOrder(u.id, d.id, 'buy', 1, 1); u.cash = 1500;
  open(g, u.id, c, 1, 100); move(c, 0.95); const from = g.networth(u.id), { sale } = closeLever(g, u.id, c.id), left = g.holding(u.id, d.id).qty; assert.equal(u.owed, 0); assert.equal(sale.kind, 'unlever'); assert.equal(sale.lever!.owed, 0); assert.ok(left < 100 && (100 - left) * p < 4600 * 1.06 + p && (100 - left) * p > 4000, `${left}`); near(g.networth(u.id), from, p * 3); assert.equal(f.founderShares, 7000); assert.equal(g.userOrders(u.id).length, 0); assert.equal(broken(g), null);
});
test('現金 1 萬、股票 2 萬、公司 7 萬，賠到九成：剩下約一成的公司股份，變成一般持股，不欠錢', () => {
  const g = world(), u = player(g, '甲', 1e6), [c, d] = [npc(g), npc(g, 1)], f = firm(g, u.id, '甲公司', 7e4); g.trade(u.id, d.id, 'buy', Math.floor(2e4 / g.price(d))); u.cash = 1e4; const all = g.networth(u.id), limit = leverLimit(g, u); assert.ok(limit > all * 0.84 && limit < all * 0.9, `${limit} ${all}`);
  const { stop } = open(g, u.id, c, 1, 100, 1e4); priceAt(c, stop * 0.9999); leverStep(g); assert.deepEqual(u.levers, {}); assert.equal(u.owed, 0); near(g.networth(u.id), 30_000, 1); assert.ok(u.aid > 15_000); assert.equal(g.holding(u.id, d.id).qty, 0); // 沒有公司了，東山再起金補到 3 萬
  assert.equal(f.kind, 'npc'); assert.equal(f.ownerId, null); const { qty } = g.holding(u.id, f.id); assert.ok(qty > 500 && qty < 1500, `${qty}`); assert.equal(broken(g), null); g.advance(g.meta.now + HOUR); assert.equal(broken(g), null);
});
test('賠得少只賣一部分公司股份，老闆還是你；股價不變，買得回來', () => {
  const g = world(), u = player(g, '甲', 1000), c = npc(g), f = firm(g, u.id, '甲公司', 1e5), p = g.price(f); open(g, u.id, c, 1, 100, 1000); move(c, 0.8); closeLever(g, u.id, c.id);
  assert.equal(u.owed, 0); assert.equal(f.ownerId, u.id); assert.ok(f.founderShares < 5700 && f.founderShares > 5500, `${f.founderShares}`); assert.equal(g.price(f), p); assert.ok(u.cash < 20); assert.ok(g.dirty.logs.some((x) => /賣掉你 [\d,]+ 股/.test(x.text))); u.cash = 1e6; buyBack(g, u.id, undefined, 500);
});
test('沒上市的公司：先拿公司現金，不夠就整間賣給創投，多的錢還給你；開公司就有的 3 萬不算', () => {
  const make = (cash: number, ema: number) => { const g = world(), u = player(g, '甲', 1000), f = g.found(u.id, '甲公司', 'food'); f.treasury = cash; f.ema = ema; return { g, u, f, c: npc(g) }; };
  { const { g, u, f, c } = make(60_000, 0); open(g, u.id, c, 1, 100, 1000); move(c, 0.8); closeLever(g, u.id, c.id); assert.equal(u.owed, 0); assert.equal(f.ownerId, u.id); assert.ok(f.treasury < 41_000 && f.treasury > 39_000, `${f.treasury}`); }
  { const { g, u, f } = make(10, 0); f.foundedAt -= 7 * DAY; u.cash = 0; const own = leverLimit(g, u); assert.ok(own < 100, `${own}`); u.owed = 5000; oweHour(g); assert.equal(f.status, 'private'); }
  { const { g, u, f } = make(1e5, 0); f.treasury = 0; f.works = 1e5; u.cash = 0; u.owed = 5000; assert.equal(cashable(g, f), 0); sellOff(g, u); assert.equal(f.status, 'private', '開張不到 7 天不能賣'); f.foundedAt -= 7 * DAY; const worth = cashable(g, f); assert.ok(worth > 50_000 && worth < 75_000, `${worth}`); oweHour(g); assert.equal(f.status, 'retired'); near(u.cash, worth - 5000, 1); assert.equal(u.owed, 0); assert.equal(broken(g), null); g.advance(g.meta.now + HOUR); assert.equal(broken(g), null); }
});
test('沒上市的公司先自動收成，夠付就不賣公司', () => {
  const g = world(), u = player(g, '甲', 0), f = g.found(u.id, '甲公司', 'food'); f.foundedAt -= 9 * DAY; f.works = 2e5; f.treasury = 100; f.pending = 5000; u.owed = 2000; sellOff(g, u); assert.equal(f.ownerId, u.id); assert.equal(u.owed, 0); assert.equal(broken(g), null);
});
test('先保住經營權：兩間公司都先賣到剩 15%；大戰期間不放手；全部賣完還不夠才欠錢', () => {
  const g = world(), u = player(g, '甲', 0), f = firm(g, u.id, '甲公司', 1e5), e = (g as unknown as { blankCompany(k: string, n: string, i: string, m: string): Company }).blankCompany('studio', '乙公司', 'food', ''); Object.assign(e, { ownerId: u.id, treasury: 1e5 / 0.7, status: 'listed', shares: 10_000, founderShares: 7000, trust: 100, lp: f.lp, mean: f.mean });
  u.owed = 1.2e5; sellOff(g, u); assert.deepEqual([f.founderShares < 5000, e.founderShares < 5000, f.ownerId, e.ownerId], [true, true, u.id, u.id]); assert.equal(u.owed, 0);
  g.meta.battles = [{ id: 1, companyId: f.id, attacker: 99, until: Infinity, spend: { atk: {}, def: {} }, votes: {} }]; u.owed = 1e7; sellOff(g, u); assert.equal(f.founderShares, 1500); assert.equal(f.ownerId, u.id); assert.equal(e.kind, 'npc'); assert.ok(u.owed > 9e6); g.meta.battles = []; oweHour(g); assert.equal(f.kind, 'npc'); assert.ok(u.owed > 9e6); near(u.cash, 30_000, 1);
});
test('欠款：之後的收入全部先還，沒有利息；還清以前不能再投資；還清就恢復', () => {
  const g = world(), u = player(g, '甲', 0), v = player(g, '乙', 1e6), c = npc(g), f = g.found(u.id, '甲公司', 'food'); u.owed = 1000; const worth = g.networth(u.id);
  g.credit(u.id, 400, 'collect', f); assert.deepEqual([u.cash, u.owed], [0, 600]); near(g.networth(u.id), worth + 400); oweHour(g); assert.equal(u.owed, 600);
  for (const fn of [() => open(g, u.id, c, 1, 2, 10), () => g.trade(u.id, c.id, 'buy', 1), () => g.placeOrder(u.id, c.id, 'buy', 1, 1), () => openShort(g, u.id, c.id, 1), () => g.pay(u, 1, 'ad', null), () => g.needOwn(u, 1)]) throws(fn, /槓桿欠款/);
  g.credit(u.id, 1000, 'dividend', c); assert.deepEqual([u.cash, u.owed], [400, 0]); g.credit(v.id, 5, 'dividend', c); assert.equal(v.cash, 1e6 + 5); u.cash = 1e4; g.trade(u.id, c.id, 'buy', 1);
});
test('賣不掉的股票，每小時再試一次', () => {
  const g = world(), u = player(g), d = npc(g, 1); g.trade(u.id, d.id, 'buy', 100); u.cash = 0; u.owed = g.price(d) * 10; oweHour(g); assert.equal(u.owed, 0); const { qty } = g.holding(u.id, d.id); assert.ok(qty >= 85 && qty < 91, `${qty}`);
});
test('公司倒閉、東山再起金都洗不掉欠款，東山再起金可以拿去重開；補助金不會因為欠債多給', () => {
  const g = world(), u = player(g, '甲', 0), f = g.found(u.id, '甲公司', 'food'); u.owed = 50_000; g.goBust(f, '{c}倒了'); assert.equal(u.owed, 50_000); near(u.cash, 30_000); assert.equal(u.aid, 0); oweHour(g); near(u.cash, 30_000);
  g.found(u.id, '甲二公司', 'food'); g.inject(u.id, 20_000); near(u.cash, 10_000);
});
test('公司倒閉時還有賠很多的單：先結清變成欠款，東山再起金不會幫忙付', () => {
  const g = world(), u = player(g, '甲', 5000), c = npc(g), f = g.found(u.id, '甲公司', 'food'); f.treasury += 1e5; open(g, u.id, c, 1, 100, 1000); u.cash = 0; move(c, 0.6); assert.ok(g.networth(u.id) > 0); g.goBust(f, '{c}倒了'); assert.deepEqual(u.levers, {}); assert.ok(u.owed > 35_000, `${u.owed}`); near(u.cash, 30_000, 1);
});
test('一多一空：兩個小號加起來賺不到；開倉後把錢給別人，會提早強制平倉', () => {
  const g = world(), a = player(g, '甲', 9000), b = player(g, '乙', 9000), c = npc(g); throws(() => open(g, a.id, c, 1, 50, 3001), /押金最多 3,000/); throws(() => open(g, a.id, c, 1, 100, 1801), /資產的 20 倍，100 倍現在押金最多 1,800/); open(g, a.id, c, 1, 50, 3000); open(g, b.id, c, -1, 50, 3000); throws(() => open(g, a.id, npc(g, 1), 1, 100, 100), /資產不夠/);
  move(c, 1.057); leverStep(g); closeLever(g, a.id, c.id); assert.deepEqual(b.levers, {}); assert.equal(b.owed, 0); assert.ok(a.cash + b.cash < 18_000);
  const h = world(), x = player(h, '丙', 9000), k = npc(h); open(h, x.id, k, 1, 50, 3000); x.cash = 0; near(leverLimit(h, x), 2700, 300); move(k, 0.98); leverStep(h); assert.deepEqual(x.levers, {}); // 錢給了別人就提早平倉
});
test('押金賠光只通知一次；借錢的費用照持有時間收，從押金扣，不動現金', () => {
  const g = world(), u = player(g), c = npc(g); open(g, u.id, c, 1, 5); const l = u.levers[c.id]!, paid = l.paid, cash = u.cash;
  g.meta.now += DAY; for (let i = 0; i < 3; i++) leverFees(g); near(l.paid - paid, l.qty * g.price(c) * LEVER.daily, 0.2); assert.equal(u.cash, cash);
  l.paid = paid; move(c, 0.79); leverStep(g); leverStep(g); assert.equal(g.dirty.logs.filter((x) => /押金賠光了/.test(x.text)).length, 1);
});
test('看得出接下來會往哪邊走的時候不能開；還沒公開的不能透露', () => {
  const g = world(), u = player(g), c = npc(g), { meta } = g, now = meta.now, ok = () => needLever(g, u, c), no = (m: RegExp) => throws(ok, m); ok();
  meta.hot = [{ id: c.id, from: now, until: now + 2 * HOUR }]; c.lendAt = now + HOUR; ok(); meta.hot = []; c.lendAt = 0; // 飆漲中、剛大漲過都能開（使用者 2026-12-31）
  meta.crises = [{ id: c.id, until: now + DAY, dies: false }]; no(/財務危機/); meta.crises = [];
  meta.drifts = [{ target: 'tide', id: c.id, perMs: -1e-9, from: now, until: now + HOUR }]; ok(); meta.drifts = [];
  c.dealAt = now; no(/換老闆/); c.dealAt = 0;
  g.advance(now + 12 * 60_000, 60_000); calm(g); g.advance(meta.now + 60_000); assert.ok(g.swing(c.id, 10) < 0.1);
  meta.pulse = { [c.id]: [[meta.now, Math.exp(c.lp)]], 0: [[meta.now, meta.index.v]] }; ok(); c.lp += LEVER.fast[0]![1] * 1.05; no(/股價剛剛動得太快/); g.meta.now += 3 * 60_000; ok(); g.meta.now -= 3 * 60_000; c.lp -= LEVER.fast[0]![1] * 1.05; meta.index.v *= Math.exp(LEVER.tide * 1.05); no(/整個股市/);
});
test('黑天鵝凶兆出現後照樣能開，真的假的都一樣（使用者 2026-12-31）', () => {
  for (let s = 1; s < 9; s++) { const g = world(s); spawnSwan(g); needLever(g, player(g), npc(g)); }
});
test('只有電腦公司能開；買過新聞、已經有單、倍數和押金亂填、股價變了都擋下來', () => {
  const g = world(), u = player(g), c = npc(g), f = g.found(player(g, '乙', 5e6).id, '乙公司', 'food'), p = g.price(c);
  throws(() => open(g, u.id, f, 1, 2), /電腦公司/); throws(() => openLever(g, u.id, c.id, { dir: 2, times: 5, margin: 100 }), /做多或做空/);
  for (const times of [1, 3, 101, 1000, '100', NaN, undefined]) throws(() => openLever(g, u.id, c.id, { dir: 1, times, margin: 1000 }), /倍數/);
  for (const margin of [0, -5, 1.5, NaN, Infinity, '1000', undefined]) throws(() => openLever(g, u.id, c.id, { dir: 1, times: 5, margin }), /押金/);
  throws(() => open(g, u.id, c, 1, 2, 1), /押金太少/); throws(() => open(g, u.id, c, 1, 100, 1000, p * 0.998), /剛剛變成/); throws(() => open(g, u.id, c, -1, 100, 1000, p * 1.002), /剛剛變成/); open(g, u.id, c, 1, 100, 1000, p * 1.002);
  throws(() => open(g, u.id, c, -1, 100), /加碼的方向和倍數要一樣/); throws(() => open(g, u.id, c, 1, 5), /加碼的方向和倍數要一樣/); throws(() => closeLever(g, u.id, npc(g, 1).id), /沒有槓桿單/); u.cash = 10; throws(() => open(g, u.id, npc(g, 1), 1, 5), /現金不夠/);
});
test('抱不滿一小時也要付利息；整點前後開倉付的一樣多', () => {
  const pay = (skip: number) => { const g = world(), u = player(g), c = npc(g); g.meta.now += skip; open(g, u.id, c, 1, 5, 1e5); const l = u.levers[c.id]!, paid = l.paid; g.meta.now += 30 * 60_000; const { sale } = closeLever(g, u.id, c.id); return sale.lever!.paid - paid - l.qty * g.price(c) * LEVER.fee; };
  near(pay(0), pay(59 * 60_000), 0.1); near(pay(0), (5e5 * LEVER.daily) / 48, 10);
});
test('全部股票一起動時，股價一動就不能開；還沒動的時候不透露', () => {
  const g = world(), u = player(g), c = npc(g), { meta } = g, now = meta.now;
  meta.drifts = [{ target: 'tide', id: c.id, perMs: -1e-6, from: now + 1000, until: now + 181_000 }]; needLever(g, u, c); meta.now += 1000; needLever(g, u, c); meta.now += 1; throws(() => needLever(g, u, c), /整個股市/); meta.now += 180_000; needLever(g, u, c);
});
test('大的好消息後六小時不能做多、可以做空；整個產業都算；小消息不擋', () => {
  const g = world(), u = player(g), c = npc(g), other = g.active().find((x) => x.kind === 'npc' && x.industry !== c.industry)!, now = g.meta.now;
  g.meta.tips = [{ industry: c.industry, dir: 1, from: now, until: now + LEVER.loudMs }]; throws(() => open(g, u.id, c, 1, 5), /現在只能做空/); open(g, u.id, c, -1, 5); open(g, u.id, other, 1, 5); closeLever(g, u.id, c.id);
  g.meta.tips.push({ id: c.id, dir: -1, from: now, until: now + HOUR }); throws(() => open(g, u.id, c, -1, 5), /晚點/); g.meta.now += LEVER.loudMs; open(g, u.id, c, 1, 5);
  let loud = 0; for (let s = 1; s < 4; s++) { const w = world(s), seen: GameEvent[] = []; w.onEvent = (e) => void seen.push(e); w.advance(w.meta.now + 5 * HOUR); const big = seen.flatMap((e) => (e.kind === 'industry' || e.kind === 'company' || e.kind === 'meme' ? (e.impact ?? []).filter((i, _, all) => all.every((x) => !x.text.includes('股價')) && Number(/([\d.]+)%/.exec(i.text)?.[1]) > LEVER.loud * 100 + 0.5) : [])).length; const tips = w.meta.tips.filter((x) => x.dir).length; assert.ok(tips >= big, `${tips} ${big}`); loud += big; } assert.ok(loud > 0);
});
test('突發抉擇挑中的股票：贏的人漲完前不能開；別人公開前後都能開', () => {
  const g = world(), u = player(g), v = player(g, '乙'), f = g.found(u.id, '甲公司', 'food'), [x] = (g as unknown as { risers(c: Company, n: number): { c: Company }[] }).risers(f, 40).map((p) => p.c).filter((c) => c.kind === 'npc'), t = g.meta.now;
  throws(() => needLever(g, u, x!), /先知道/); needLever(g, v, x!); g.meta.now = t + 5 * 60_000; needLever(g, v, x!); throws(() => needLever(g, u, x!), /先知道/); g.meta.now = t + 16 * 60_000; needLever(g, u, x!); needLever(g, v, x!);
});
test('補助金不能拿來開；自己賺到的部分可以；開公司的估值不算', () => {
  { const g = world(), u = player(g, '新人', 1e5); u.aid = 1e5; g.found(u.id, '新人公司', 'food'); assert.ok(g.ownWorth(u) > 2000); throws(() => open(g, u.id, npc(g), 1, 100, 1000), /補助金/); }
  const g = world(), u = player(g); u.aid = 1e6; assert.equal(leverView(g, u, npc(g)).ok, false); throws(() => open(g, u.id, npc(g), 1, 5), /補助金/); u.cash += LEVER.part * 1500; assert.equal(leverView(g, u, npc(g)).own, 1500); open(g, u.id, npc(g), 1, 5); throws(() => open(g, u.id, npc(g, 1), 1, 5), /押金最多/);
});
test('開多大只看自己的資產，沒有股數上限；會推動股價，不占市場上的股數', () => {
  const g = world(), c = npc(g), lp = c.lp, p = g.price(c), u = player(g, '富', 1e9); open(g, u.id, c, 1, 10, 3e8); assert.ok(u.levers[c.id]!.qty > g.float(c) * 5); assert.ok(g.price(c) > p * 1.05); open(g, player(g, '尾', 1e9).id, c, -1, 10, 3e8);
  assert.equal(c.lp, lp); assert.equal(g.heldTotal(c.id), 0);
});
test('股票金額超過資產 4 倍的單，同一檔同方向合計最多流通股四成；4 倍以內沒有名額；反方向不受影響', () => {
  const g = world(), c = npc(g), size = g.float(c) * g.price(c), high = (n: string, dir: 1 | -1, x: number) => open(g, player(g, n, size * x / 15).id, c, dir, 50, Math.floor((size * x) / 50));
  high('甲', 1, 0.25); assert.throws(() => high('乙', 1, 0.25), /高倍單太多/); high('丙', 1, 0.1); high('丁', -1, 0.02); const rich = player(g, '富', size); open(g, rich.id, c, 1, 10, Math.floor(size * 0.33)); assert.throws(() => open(g, rich.id, c, 1, 10, Math.floor(size * 0.3)), /押金最多/);
  const v = leverView(g, player(g, '戊', size / 100), c); assert.ok(v.book[0] < size * 0.07 && v.book[1] > v.book[0]);
});
test('大事件倒數中最高 20 倍；預告前就開好的高倍單留著，照結果算，倒數中不能加碼', () => {
  const g = world(), c = npc(g), a = player(g, '甲'), b = player(g, '乙'), d = player(g, '丙'); open(g, a.id, c, 1, 100); open(g, b.id, c, 1, 20);
  g.meta.mega = { id: 1, companyId: c.id, name: c.name, up: true, odds: 0.5, rise: 0.1, fall: 0.1, at: g.meta.now, text: 'x' }; assert.equal(leverMost(g, c), LEVER.mega); assert.equal(leverMost(g, npc(g, 1)), 100); throws(() => open(g, d.id, c, 1, 50), /最高 20 倍/); open(g, d.id, c, -1, 20);
  throws(() => open(g, a.id, c, 1, 100), /最高 20 倍/); open(g, b.id, c, 1, 20); const p = g.price(c), q = a.levers[c.id]!.qty; settleMega(g); near(g.networth(a.id), 1e6 + q * (g.price(c) - p), 300); assert.ok(a.levers[c.id] && b.levers[c.id] && d.levers[c.id]); assert.ok(g.networth(b.id) > 1e6 !== g.networth(d.id) > 1e6); assert.ok(g.dirty.logs.some((x) => x.userId === b.id && /槓桿單/.test(x.text)));
  // 最高倍數碰上最大的反向，剛好賠光全部資產，才不會賠的有底、賺的沒底
  assert.ok(LEVER.mega * Math.max(...MEGA.big) <= LEVER.part);
});
test('有人買新聞：別人的單不受影響，也照樣能開；買的人要先平倉才能買，買完一天內不能對那檔開', () => {
  const g = world(), c = npc(g), rich = player(g, '老闆', 5e7), v = player(g, '別人'), f = g.found(rich.id, '老闆公司', 'food'); f.status = 'listed'; f.shares = 1000; f.founderShares = 700; f.lp = f.mean = Math.log(1000); f.listedAt = 0;
  open(g, v.id, c, 1, 50); open(g, rich.id, c, 1, 5); const buy = () => buyAd(g, rich.id, c.id, true, 'front'), cash = rich.cash; throws(buy, /先平倉才能買它的新聞/); assert.equal(rich.cash, cash); closeLever(g, rich.id, c.id); buy();
  assert.ok(v.levers[c.id]); open(g, player(g, '丙').id, c, -1, 100); throws(() => open(g, rich.id, c, 1, 5), /24 小時內不能對它開槓桿/); throws(() => g.trade(rich.id, c.id, 'buy', 1), /半小時內/);
  g.meta.ads[0]!.t -= MEDIA.noTradeMs; g.trade(rich.id, c.id, 'buy', 1); throws(() => needLever(g, rich, c), /24 小時內/); needLever(g, rich, npc(g, 1)); g.meta.ads[0]!.t -= MEDIA.noLeverMs; needLever(g, rich, c);
});
test('加碼：同方向同倍數合成一張，開倉價照股數平均，賺賠和分開算一樣；每一條限制都重新檢查', () => {
  for (const dir of [1, -1] as const) {
    const g = world(), u = player(g), c = npc(g), t = g.meta.now; open(g, u.id, c, dir, 10, 10_000); const e = u.levers[c.id]!.entry, a = { ...u.levers[c.id]! }; u.levers[c.id]!.warned = true;
    move(c, 1.05); g.meta.now += HOUR; const q = g.price(c), x = forceOf(c), { stop, total } = open(g, u.id, c, dir, 10, 30_000), l = u.levers[c.id]!, n = l.qty - a.qty, f = pathPrice(q, x, (dir * n) / g.float(c)), rent = (a.qty * q * LEVER.daily) / 24;
    assert.equal(total, 40_000 - 10_000); assert.equal(l.margin, 40_000); near(l.entry, (a.qty * e + n * f) / l.qty); near(l.paid, a.paid + rent + n * f * LEVER.fee, 0.1); assert.deepEqual([l.at, l.last, l.fed, l.warned], [t, t + HOUR, t + HOUR, false]); near(u.cash, 960_000);
    near(leverWorth(l, q), leverWorth({ ...a, paid: a.paid + rent }, q) + leverWorth({ dir, qty: n, margin: 30_000, entry: f, paid: n * f * LEVER.fee }, q), 5);
    const to = (y: number) => { c.lp += Math.log(y / g.price(c)); leverStep(g); }; if (stop > 0) { to(stop * (1 + dir * 1e-3)); assert.ok(u.levers[c.id]); to(stop * (1 - dir * 1e-3)); assert.deepEqual(u.levers, {}); assert.deepEqual(g.dirty.ledger.findLast((r) => r.kind === 'unlever')!.bought, [t, t + HOUR]); }
  }
  const g = world(), u = player(g, '甲', 9000), c = npc(g); open(g, u.id, c, 1, 10, 2000); throws(() => open(g, u.id, c, 1, 10, 1500), /押金最多/); g.meta.crises = [{ id: c.id, until: g.meta.now + DAY, dies: false }]; throws(() => open(g, u.id, c, 1, 10, 100), /財務危機/); assert.equal(u.levers[c.id]!.margin, 2000);
});
test('公司倒閉：做多賠股票金額，做空全賺；不會留下孤兒單', () => {
  const g = world(), c = npc(g), a = player(g, '甲'), b = player(g, '乙'); open(g, a.id, c, 1, 2); open(g, b.id, c, -1, 50); g.goBust(c, '{c}倒了');
  near(a.cash, 1e6 - 2002, 300); assert.ok(b.cash > 1e6 + 49 * 1000); assert.deepEqual([a.levers, b.levers], [{}, {}]); g.advance(g.meta.now + HOUR); assert.equal(broken(g), null);
});
test('存檔讀回來一樣；舊存檔沒有槓桿單、空單照舊；資產變動加得起來', async () => {
  const db = await openEmbedded(), s = new Store(db), g = calm(await s.load(Date.now(), makeRng(3))), u = player(g), c = npc(g, 2);
  await s.commit(g, [{ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, 'a', 'a', 'a', JSON.stringify(u)] }]);
  const from = snap(g, u.id); open(g, u.id, c, 1, 2); g.advance(g.meta.now + 5 * 60_000); assert.ok(u.levers[c.id]); await s.commit(g, [], true);
  const g2 = await new Store(db).load(g.meta.now, makeRng(4)); assert.deepEqual(g2.user(u.id).levers, u.levers); assert.ok(Object.keys(g2.meta.pulse).length > 5); assert.deepEqual(g2.meta.pulse, g.meta.pulse); near(g2.networth(u.id), g.networth(u.id));
  const rows = (await db.query('SELECT data FROM ledger WHERE user_id = $1', [u.id])).map((r) => r.data), list = whyChanged(g, u, from, new Map(), rows, []); assert.ok(Math.abs(list.reduce((n, x) => n + x.amount, 0) - (g.networth(u.id) - from.worth)) <= 2); assert.ok(list[1]!.lines.some((x) => /槓桿/.test(x.text)));
  closeLever(g, u.id, c.id); await s.commit(g, [], true); const got = await gainsOf(db, g, u.id); assert.equal(got[0]!.lever!.times, 2);
  await db.query(`UPDATE users SET data = data - 'levers'`); await db.query(`UPDATE meta SET value = value #- '{state,tips}' #- '{state,pulse}' WHERE key = 'game'`);
  const g3 = await new Store(db).load(g.meta.now, makeRng(5)); assert.deepEqual(g3.user(u.id).levers, {}); assert.deepEqual(g3.meta.tips, []); assert.equal(broken(g3), null); calm(g3); open(g3, u.id, npc(g3), -1, 100);
});
