import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAREER, NEEDS, fairPay } from '../shared/career.ts';
import { COMPANY_NEWS, MEMES, NPC, RUMORS, STUDIO_NEWS, SURGE, SWANS } from '../server/content.ts';
import { CFG, DAY, DEPT_IDS, HOUR, earnings, type Staffing, INDUSTRIES, INDUSTRY_IDS, SYNERGY, execPrice, floorTimeMs, headcount, hireCost, moveCost, trainCost, worthHiring, WAGES, newStaffing, payroll, personPay, power, revenue, round2, seats, tradeBill, bigCut, floorCost, studioRate, talentPay, weekIndex, weekStart, payoutOf, styleOf } from '../shared/economy.ts';
import { TALENTS, personInfo } from '../shared/talents.ts';
import { GAMBLES, NEWCOMERS, TIERS, type Tier } from '../server/gambles.ts';
import { LOGO_ICONS, defaultLogo, validLogo } from '../shared/logos.ts';
import { Game, GameError, makeRng, type Company } from '../server/game.ts';
import { spawnSwan } from '../server/waves.ts';
import * as pros from '../server/pros.ts';
import { stage } from './help.ts';
import { borrow, callLine, creditCap } from '../server/money.ts';
import { delist } from '../server/delist.ts';
import { GUIDE, GUIDE_REWARD } from '../shared/guide.ts';

const T0 = Date.UTC(2026, 11, 23, 4); // 週三中午（台北）

function world(seed = 1) {
  const g = new Game(makeRng(seed));
  g.seed(T0, 2 * HOUR);
  return g;
}
const listedCount = (g: Game) => g.active().filter((c) => c.status === 'listed').length;
const npc = (g: Game) => g.active().find((c) => c.kind === 'npc')!;
/** 直接給足條件並上市。 */
function listStudio(g: Game, name = '阿金工坊', pct = 0.2) {
  const u = g.addUser(`老闆${name}`);
  const c = g.found(u.id, name, 'food');
  c.floors = 5;
  const r = g.ipo(u.id, pct);
  return { u, c, r };
}
const throws = (fn: () => unknown, msg: RegExp) => assert.throws(fn, (e) => e instanceof GameError && msg.test(e.message));

test('新世界有 20 家上市公司，暖機後價格合理', () => {
  const g = world();
  assert.equal(listedCount(g), 20);
  for (const c of g.active()) assert.ok(g.price(c) > 10 && g.price(c) < 1000, `${c.name} ${g.price(c)}`);
});

test('買進再賣出只會虧手續費與滑價，現金與持股對得上', () => {
  const g = world(), u = g.addUser('甲'), c = npc(g);
  const b = g.trade(u.id, c.id, 'buy', 50);
  assert.equal(u.cash, round2(CFG.startCash - b.total));
  assert.equal(g.holding(u.id, c.id).qty, 50);
  g.trade(u.id, c.id, 'sell', 50);
  assert.ok(u.cash < CFG.startCash && u.cash > CFG.startCash * 0.99);
  assert.equal(g.holding(u.id, c.id).qty, 0);
});

test('不合法的買賣全部擋下，而且不改變現金', () => {
  const g = world(), u = g.addUser('甲'), c = npc(g);
  for (const q of [0, -5, 1.5, NaN, Infinity, '10', null]) throws(() => g.trade(u.id, c.id, 'buy', q), /股數/);
  throws(() => g.trade(u.id, c.id, 'buy', 5000), /現金不夠/);
  throws(() => g.trade(u.id, c.id, 'sell', 1), /可賣/);
  throws(() => g.trade(u.id, c.id, 'hack', 1), /買進或賣出/);
  throws(() => g.trade(u.id, 9999, 'buy', 1), /找不到/);
  assert.equal(u.cash, CFG.startCash);
});

test('單一玩家不能超過流通股上限', () => {
  const g = world(), u = g.addUser('甲'), c = npc(g);
  u.cash = 1e12;
  const cap = Math.floor(g.float(c) * CFG.holdCap);
  throws(() => g.trade(u.id, c.id, 'buy', cap + 1), /最多持有/);
  g.trade(u.id, c.id, 'buy', cap);
  throws(() => g.trade(u.id, c.id, 'buy', 1), /最多持有/);
});

test('全部玩家合計買不超過流通股', () => {
  const g = world(), c = npc(g);
  for (const n of ['甲', '乙', '丙']) g.addUser(n).cash = 1e12;
  const cap = Math.floor(g.float(c) * CFG.holdCap);
  g.trade(1, c.id, 'buy', cap);
  g.trade(2, c.id, 'buy', cap);
  throws(() => g.trade(3, c.id, 'buy', cap), /市場上只剩/);
});

test('掛買單會先凍結現金，成交後退回差額；取消則全數退回', () => {
  const g = world(), u = g.addUser('甲'), c = npc(g), p = g.price(c);
  const low = g.placeOrder(u.id, c.id, 'buy', 10, p * 0.5);
  assert.equal(u.cash, round2(CFG.startCash - g.reserve(low)));
  g.cancelOrder(u.id, low.id);
  assert.equal(u.cash, CFG.startCash);
  g.placeOrder(u.id, c.id, 'buy', 10, p * 1.2);
  g.advance(g.meta.now + 1000);
  assert.equal(g.orders.size, 0);
  const h = g.holding(u.id, c.id);
  assert.equal(h.qty, 10);
  assert.equal(round2(u.cash + h.cost), CFG.startCash);
});

test('掛賣單會鎖住股數，不能重複賣', () => {
  const g = world(), u = g.addUser('甲'), c = npc(g);
  g.trade(u.id, c.id, 'buy', 20);
  g.placeOrder(u.id, c.id, 'sell', 15, g.price(c) * 3);
  throws(() => g.trade(u.id, c.id, 'sell', 10), /可賣的只有 5/);
  throws(() => g.placeOrder(u.id, c.id, 'sell', 10, 1), /可賣的股數不夠/);
  g.trade(u.id, c.id, 'sell', 5);
});

test('不能取消別人的掛單；過期掛單自動退款', () => {
  const g = world(), a = g.addUser('甲'), b = g.addUser('乙'), c = npc(g);
  const o = g.placeOrder(a.id, c.id, 'buy', 1, 1);
  throws(() => g.cancelOrder(b.id, o.id), /找不到/);
  g.advance(g.meta.now + CFG.orderTtlMs + HOUR);
  assert.equal(g.orders.size, 0);
  assert.equal(a.cash, CFG.startCash);
});

test('離線收入有累積上限，收成按 30/70 分配', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food'); c.nextTrouble = Infinity;
  g.advance(g.meta.now + g.offlineCap(c));
  // 每次離線免費自動收成一次，之後滿了就停
  g.advance(g.meta.now + 1000);
  assert.ok(c.autoUsed && c.totalProfit > 0 && c.pending < 1);
  g.advance(g.meta.now + g.offlineCap(c) + 5 * HOUR);
  const full = c.pending, cash = u.cash, fund = c.treasury;
  g.advance(g.meta.now + 24 * HOUR);
  assert.ok(Math.abs(c.pending - full) < 1e-6);
  const r = g.collect(u.id);
  assert.ok(Math.abs(r.income - r.profit * 0.3) < 0.02);
  assert.equal(c.treasury, round2(fund + r.treasury));
  assert.equal(u.cash, round2(cash + r.income));
  g.touch(u.id);
  assert.equal(c.autoUsed, false, '上線後重新計算');
  throws(() => g.collect(u.id), /還沒有獲利/);
});

test('第二間要先有一間上市；名稱、產業要合法且不重複', () => {
  const g = world(), a = g.addUser('甲'), b = g.addUser('乙');
  throws(() => g.found(a.id, '一', 'food'), /2 到 8/);
  throws(() => g.found(a.id, '重開機電腦', 'food'), /同名/);
  throws(() => g.found(a.id, '好公司', 'constructor'), /產業/);
  g.found(a.id, '好公司', 'food');
  throws(() => g.found(a.id, '第二間', 'food'), /先讓一間公司上市/);
  throws(() => g.found(b.id, '好公司', 'tech'), /同名/);
});

test('招募與培訓扣公司現金；座位滿了不能再請人', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food');
  throws(() => g.hire(u.id, 'sales'), /公司現金不夠/);
  for (const bad of ['__proto__', 'constructor', '', null, 3]) throws(() => g.hire(u.id, bad), /沒有這個部門/);
  g.inject(u.id, 50_000);
  throws(() => g.train(u.id, 'rd'), /還沒有人/);
  g.hire(u.id, 'sales');
  g.hire(u.id, 'rd');
  assert.equal(c.treasury, 50_000 - 1200 - 1356);
  assert.equal(u.cash, 50_000);
  for (const d of ['mkt', 'fin', 'hr'] as const) g.hire(u.id, d);
  assert.equal(headcount(c), seats(c.floors));
  throws(() => g.hire(u.id, 'sales'), /座位滿了/);
  g.train(u.id, 'sales');
  assert.equal(c.dept.sales.lv, 2);
});

test('調職與資遣：公司現金不夠時，可以用個人現金補差額', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food');
  g.inject(u.id, 40_000);
  g.hire(u.id, 'sales'); g.hire(u.id, 'sales');
  const [a, b] = c.people, cost = moveCost(c);
  c.treasury = 100;
  throws(() => g.fire(u.id, a!.id), /公司現金不夠/);
  throws(() => g.move(u.id, a!.id, 'rd'), /公司現金不夠/);
  let cash = u.cash;
  throws(() => g.move(u.id, a!.id, 'sales', true), /已經在這個部門/);
  assert.equal(u.cash, cash, '沒調成就不能先扣個人現金');
  g.move(u.id, a!.id, 'rd', true);
  assert.equal(a!.d, 'rd'); assert.equal(cash - u.cash, cost - 100, '只補差額'); assert.equal(c.treasury, 0);
  cash = u.cash;
  const pay = moveCost(c);
  g.fire(u.id, b!.id, true);
  assert.equal(cash - u.cash, pay); assert.ok(!c.people.includes(b!));
  u.cash = 1;
  throws(() => g.fire(u.id, a!.id, true), /還是不夠/);
  assert.ok(c.people.includes(a!)); assert.equal(u.cash, 1);
});

test('加蓋要等工期，完工才有新座位，不能同時蓋兩層', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food');
  g.inject(u.id, 50_000);
  g.build(u.id);
  throws(() => g.build(u.id), /已經在加蓋/);
  g.advance(c.buildUntil - 1000);
  assert.equal(c.floors, 1);
  g.advance(c.buildUntil + 1000);
  assert.equal(c.floors, 2);
  assert.equal(c.buildUntil, 0);
  assert.ok(floorTimeMs({ floors: 20, team: [] }) <= 24 * HOUR);
});

test('加薪提高產能也提高支出；減薪會讓士氣低落 6 小時', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food');
  throws(() => g.setWage(u.id, 0), /已經是/);
  throws(() => g.setWage(u.id, 3), /沒有這個薪資/);
  g.setWage(u.id, 2);
  assert.equal(g.morale(c), 1);
  g.setWage(u.id, 0);
  assert.equal(g.morale(c), CFG.payCutOutput);
  g.advance(g.meta.now + 6 * HOUR + 1000);
  assert.equal(g.morale(c), 1);
  // 人少時頂級薪資不划算，規模大了才划算
  const big = { ...c, dept: { ...c.dept, sales: { n: 20, lv: 5 }, rd: { n: 10, lv: 4 } } };
  assert.ok(studioRate({ ...c, wage: 2 }) < studioRate({ ...c, wage: 0 }));
  assert.ok(studioRate({ ...big, wage: 2 }) > studioRate({ ...big, wage: 0 }));
});

test('調職不增加人數，沒人的部門不能調', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food');
  g.inject(u.id, 10_000);
  throws(() => g.move(u.id, 99, 'rd'), /找不到這名員工/);
  throws(() => g.move(u.id, 1, 'sales'), /已經在這個部門/);
  g.move(u.id, 1, 'rd');
  assert.deepEqual([c.dept.sales.n, c.dept.rd.n, headcount(c)], [0, 1, 1]);
  assert.ok(g.rate(c) > 0, '只剩老闆跑業務也還有收入');
});

test('上市後市場維持 20 家，被換掉的公司以溢價收購持股', () => {
  const g = world(), inv = g.addUser('投資人');
  inv.cash = 1e9;
  for (const c of g.active()) if (c.kind === 'npc') g.trade(inv.id, c.id, 'buy', 10);
  const before = new Map([...g.holdings.get(inv.id)!].map(([id]) => [id, g.price(g.company(id))]));
  const cash = inv.cash;
  listStudio(g);
  assert.equal(listedCount(g), 20);
  const gone = [...g.companies.values()].find((c) => c.status === 'retired')!;
  assert.equal(g.holding(inv.id, gone.id).qty, 0);
  assert.equal(round2(inv.cash - cash), round2(10 * round2(before.get(gone.id)! * 1.05)));
  throws(() => g.trade(inv.id, gone.id, 'buy', 1), /下市/);
});

test('募資只進公司現金；老闆不能買賣自家股票', () => {
  const g = world(), { u, c, r } = listStudio(g);
  assert.equal(u.cash, CFG.startCash);
  assert.equal(c.treasury, r.raised);
  assert.ok(Math.abs(c.founderShares / c.shares - 0.8) < 0.001);
  throws(() => g.trade(u.id, c.id, 'buy', 1), /自家股票/);
  throws(() => g.placeOrder(u.id, c.id, 'sell', 1, 1), /自家股票/);
  throws(() => g.ipo(u.id, 0.2), /已經上市/);
  throws(() => g.raise(u.id, 0.1), /3 天/);
});

test('上市後收成，股東依持股拿分紅，總額不超過三成', () => {
  const g = world(), { u, c } = listStudio(g), inv = g.addUser('投資人');
  const qty = Math.floor(g.float(c) * 0.4);
  g.trade(inv.id, c.id, 'buy', qty);
  g.advance(g.meta.now + 6 * HOUR);
  const before = inv.cash, r = g.collect(u.id);
  const got = round2(inv.cash - before);
  assert.ok(Math.abs(got - (r.profit * 0.3 * qty) / c.shares) < 0.02);
  assert.ok(got + r.income <= r.profit * 0.3 + 0.02);
});

test('增資不能讓老闆持股低於 15%', () => {
  const g = world(), { u, c } = listStudio(g, '阿金工坊', 0.25);
  let n = 0;
  for (; n < 12; n++) {
    g.advance(g.meta.now + 3 * DAY + HOUR);
    try { g.raise(u.id, 0.25); } catch (e) { assert.match((e as Error).message, /15%/); break; }
  }
  assert.ok(n > 0 && n < 12);
  assert.ok(c.founderShares / c.shares >= 0.15);
});

test('上市後投入個人現金是純現金：不發新股、持股不變、錢全進公司，再小的金額也可以', () => {
  const g = world(), { u, c } = listStudio(g), { shares, founderShares, treasury } = c;
  g.inject(u.id, 10_000); g.inject(u.id, 1);
  assert.deepEqual([c.shares, c.founderShares], [shares, founderShares]);
  assert.ok(Math.abs(c.treasury - treasury - 10_001) < 0.02);
  assert.ok(g.dirty.ledger.filter((r) => r.kind === 'inject').every((r) => !r.qty));
});

test('週一 00:00（台北）結算：頒金冠、重設基準、資產保留', () => {
  const g = world(), a = g.addUser('甲'), b = g.addUser('乙');
  a.cash += 50_000;
  const w = weekIndex(g.meta.now), end = weekStart(w + 1);
  assert.equal(new Date(end).toISOString(), '2026-12-27T16:00:00.000Z');
  g.advance(end - 1000);
  assert.equal(g.dirty.weeks.length, 0);
  g.advance(end + 1000);
  assert.deepEqual(g.dirty.weeks.map((r) => [r.week, r.rank, r.name]), [[w, 11, '甲'], [w, 12, '乙'], [w, 1, '甲']], '1～3 是各組冠軍，11 以後是總名次');
  assert.equal(a.crowns, 1);
  assert.equal(a.cash, 150_000);
  assert.equal(b.baseline, g.networth(b.id));
  g.advance(end + 2 * HOUR);
  assert.equal(g.dirty.weeks.length, 3);
});

test('開業不會讓當週成長率灌水', () => {
  const g = world(), u = g.addUser('甲');
  g.found(u.id, '阿金工坊', 'bio');
  assert.ok(Math.abs(g.growth(u.id)) < 0.001);
});

test('長時間運作後數值仍然正常，現金不為負', () => {
  const g = world(7), rng = makeRng(99);
  const users = Array.from({ length: 10 }, (_, i) => g.addUser(`玩家${i}`));
  users.forEach((u, i) => g.found(u.id, `工作室${i}`, (['tech', 'bio', 'food', 'show', 'ship', 'energy', 'farm', 'sport'] as const)[i % 8]!));
  const attempt = (fn: () => unknown) => { try { fn(); } catch (e) { if (!(e instanceof GameError)) throw e; } };
  for (let h = 0; h < 24 * 21; h += 2) {
    g.advance(g.meta.now + 2 * HOUR);
    for (const u of users) {
      const cs = g.active(), c = cs[Math.floor(rng.uniform() * cs.length)]!, q = 1 + Math.floor(rng.uniform() * 200);
      attempt(() => g.trade(u.id, c.id, rng.uniform() < 0.6 ? 'buy' : 'sell', q));
      attempt(() => g.placeOrder(u.id, c.id, rng.uniform() < 0.5 ? 'buy' : 'sell', q, g.price(c) * (0.9 + 0.2 * rng.uniform())));
      attempt(() => g.collect(u.id));
      attempt(() => g.inject(u.id, 1 + Math.floor(rng.uniform() * 5000)));
      const d = DEPT_IDS[Math.floor(rng.uniform() * 5)]!, e = DEPT_IDS[Math.floor(rng.uniform() * 5)]!;
      attempt(() => g.build(u.id));
      attempt(() => g.hire(u.id, d));
      attempt(() => g.hire(u.id, 'sales'));
      attempt(() => g.train(u.id, d));
      attempt(() => g.move(u.id, g.studioOf(u.id)?.people[0]?.id, e));
      { const c = g.studioOf(u.id); if (c) attempt(() => pros.signMany(g, u.id, pros.bestPicks(g, u, c).map((p) => p.id))); }
      attempt(() => pros.offer(g, u.id, g.pick(g.meta.pros).id, 5 + 40 * rng.uniform()));
      if (rng.uniform() < 0.1) attempt(() => pros.bench(g, u.id, pros.prosOf(g, u.id)[0]?.id));
      if (rng.uniform() < 0.1) attempt(() => g.fire(u.id, g.studioOf(u.id)?.people[0]?.id));
      attempt(() => g.decide(u.id, Math.floor(rng.uniform() * 3)));
      attempt(() => g.found(u.id, `重開${Math.floor(rng.uniform() * 9999)}`, 'food'));
      attempt(() => g.setWage(u.id, Math.floor(rng.uniform() * 3)));
      attempt(() => g.ipo(u.id, 0.15));
      attempt(() => g.raise(u.id, 0.05));
    }
  }
  assert.equal(listedCount(g), 20);
  for (const u of users) { const s = g.studioOf(u.id); if (s) { assert.ok(headcount(s) <= seats(s.floors)); for (const d of DEPT_IDS) assert.equal(s.dept[d].n, s.people.filter((p) => p.d === d).length); } assert.ok(u.gems >= 0); }
  for (const u of users) assert.ok(u.cash >= 0 && Number.isFinite(g.networth(u.id)), `${u.name} ${u.cash}`);
  for (const c of g.active()) {
    assert.ok(Number.isFinite(c.lp) && Number.isFinite(c.treasury) && (c.treasury >= 0 || c.debtUntil > 0), c.name);
    if (c.status !== 'listed') continue;
    assert.ok(g.heldTotal(c.id) <= g.float(c), c.name);
    for (const u of users) assert.ok(g.lockedQty(u.id, c.id) <= g.holding(u.id, c.id).qty);
  }
});

test('滑價隨單量增加，但有上限', () => {
  assert.equal(execPrice(100, 'buy', 1, 1e6), 100);
  assert.ok(execPrice(100, 'buy', 50_000, 1e6) > execPrice(100, 'buy', 10_000, 1e6));
  assert.equal(execPrice(100, 'buy', 9e5, 1e6), 103);
  assert.equal(execPrice(100, 'sell', 9e5, 1e6), 97);
});

test('下單明細加起來等於實際付的錢，大量交易費就是滑價', () => {
  const g = world(), u = g.addUser('甲'), c = g.active().find((x) => x.kind === 'npc')!; u.cash = 1e9;
  for (const share of [0.0001, 0.01, 0.04, 0.2]) for (const side of ['buy', 'sell'] as const) {
    const qty = Math.max(1, Math.floor(g.float(c) * share)), unit = g.price(c), b = tradeBill(unit, execPrice(unit, side, qty, g.float(c), g.prior(u.id, c.id, side)), side, qty), k = side === 'buy' ? 1 : -1;
    assert.equal(b.stock + k * (b.fee + b.big), b.total); assert.ok(b.fee >= 0 && b.big >= 0);
    assert.equal(round2(b.paid), g.trade(u.id, c.id, side, qty).total);
    assert.ok(b.big <= Math.ceil(unit * qty * CFG.maxSlip + qty * 0.005) + 1); // 成交單價四捨五入到分
  }
  assert.deepEqual(tradeBill(43.37, 42.07, 'sell', 84), { stock: 3643, big: 109, fee: 11, total: 3523, paid: 3533.88 - 10.6 });
});

test('飆股會急漲；炒作的會回落，真利多會守住大半', () => {
  const kept = { real: [] as number[], fake: [] as number[] };
  for (let i = 0; i < 40; i++) {
    const g = world(200 + i), r = g.spawnSurge()!, before = g.price(r.company);
    assert.equal(g.meta.hot.length, 1);
    g.advance(r.peak);
    const gain = g.price(r.company) / before - 1;
    assert.ok(gain > 0.1 && gain < 1.1, `漲幅 ${gain}`);
    g.advance(r.top + 3 * HOUR);
    if (r.company.kind === 'npc') kept[r.real ? 'real' : 'fake'].push((g.price(r.company) / before - 1) / (Math.exp(r.size) - 1));
  }
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  assert.ok(avg(kept.real) > 0.6, `真利多留住 ${avg(kept.real)}`);
  assert.ok(avg(kept.fake) < 0.3, `炒作留住 ${avg(kept.fake)}`);
});

test('黑天鵝讓市場重挫，之後逐漸回穩，並排定下一次', () => {
  for (let i = 0; i < 12; i++) {
    const g = world(300 + i), cap = () => g.active().filter((c) => c.status === 'listed').reduce((s, c) => s + c.shares * g.price(c), 0);
    const r = spawnSwan(g);
    g.advance(r.start);
    const before = cap();
    g.advance(r.end);
    const low = cap() / before;
    assert.ok(low < 0.9 && low > 0.7, `${r.swan.name} 剩 ${low}`);
    assert.equal(g.meta.swan?.name, r.swan.name);
    g.meta.nextBull = g.meta.nextSwan + 30 * DAY; const deep = () => { const all = g.active().filter((c) => c.status === 'listed'); return all.reduce((n, c) => n + c.tide, 0) / all.length; };
    g.advance(r.end + 12 * HOUR);
    const then = deep(), next = g.meta.nextSwan;
    g.advance(r.end + 60 * HOUR);
    assert.ok(then < -0.05 && deep() > then * 0.9, `${r.swan.name} 慢慢補回來 ${then} → ${deep()}`); assert.equal(g.meta.nextSwan, next);
    assert.equal(g.meta.swan, null);
    assert.ok(g.meta.nextSwan - r.start >= CFG.swanMinDays * DAY);
  }
});

test('開服前三天不會有黑天鵝，之後一定會來', () => {
  const g = world(9), t = g.meta.now;
  assert.ok(g.meta.nextSwan - t >= 3 * DAY);
  g.advance(t + 9 * DAY);
  assert.ok(g.dirty.events.some((e) => e.kind === 'swan' && e.t > t));
});

test('阿公捏爆橘子：農產跌、運動漲，而且趣聞短期內不重複', () => {
  const g = world(3), said: string[] = [];
  g.onEvent = (e) => { if (e.kind === 'meme') said.push(e.text); };
  g.advance(g.meta.now + 3 * DAY);
  assert.ok(said.length > 25, `三天 ${said.length} 則`);
  for (let i = 1; i < said.length; i++) assert.ok(!said.slice(Math.max(0, i - 20), i).includes(said[i]!), said[i]);
  const orange = MEMES.find((m) => m.text.includes('恰恰'))!;
  assert.ok(orange.hit.farm! < 0 && orange.hit.sport! > 0);
});

test('所有新聞文字都有套用到公司名稱，產業設定完整', () => {
  assert.equal(NPC.length, CFG.marketSize);
  assert.equal(new Set(NPC.map((n) => n[0])).size, NPC.length);
  for (const n of NPC) assert.ok([...n[0]].length <= 8, n[0]);
  for (const i of INDUSTRY_IDS) {
    assert.ok(NPC.some((n) => n[1] === i), `${i} 沒有公司`);
    assert.ok(MEMES.some((m) => (m.hit[i] ?? 0) > 0) && MEMES.some((m) => (m.hit[i] ?? 0) < 0), `${i} 的趣聞要有漲有跌`);
    assert.ok(SWANS.some((s) => s.hard.includes(i)) , `${i} 至少在一個劇本裡受災最重`);
    assert.equal(SYNERGY.filter((x) => x.pair.includes(i)).length, 2, `${i} 的相關產業`);
  }
  for (const list of [COMPANY_NEWS, STUDIO_NEWS, RUMORS]) for (const s of [...list.up, ...list.down]) assert.ok(s.includes('{c}'), s);
  for (const s of [...SURGE.start, ...SURGE.fade, ...SURGE.hold]) assert.ok(s.includes('{c}'), s);
});

test('長期來看景氣沒有偏多或偏空，單日漲跌大多在合理範圍', () => {
  const sums = new Map<string, number>(), moves: number[] = [];
  let n = 0;
  for (let k = 0; k < 12; k++) { // 只跑 6 個世界時，單一產業的平均偶爾會剛好超過 0.45
    const g = world(500 + k);
    for (let d = 0; d < 20; d++) {
      const before = new Map(g.active().map((c) => [c.id, g.price(c)]));
      g.advance(g.meta.now + DAY);
      for (const c of g.active()) if (before.has(c.id)) moves.push(Math.abs(g.price(c) / before.get(c.id)! - 1));
      for (const i of INDUSTRY_IDS) sums.set(i, (sums.get(i) ?? 0) + g.meta.cycles[i] / INDUSTRIES[i].amp);
      n++;
    }
  }
  for (const [i, s] of sums) assert.ok(Math.abs(s / n) < 0.45, `${i} 平均 ${(s / n).toFixed(2)}`);
  moves.sort((a, b) => a - b);
  assert.ok(moves[Math.floor(moves.length * 0.5)]! < 0.2, `中位數 ${moves[Math.floor(moves.length * 0.5)]}`);
  // 飆股平均一天 3 次，所以每天約有一檔會超過四成，這是刻意的
  assert.ok(moves[Math.floor(moves.length * 0.95)]! < 0.7, `95% ${moves[Math.floor(moves.length * 0.95)]}`);
});

/** 讓公司手上有一個指定等級的突發事件。 */
function offerOf(g: Game, c: Company, tier: Tier) {
  const gamble = GAMBLES.findIndex((x) => !x.only && x.choices.some((o) => o.tier === tier));
  c.offer = { gamble, until: g.meta.now + HOUR, base: 10_000 };
  return GAMBLES[gamble]!.choices.findIndex((o) => o.tier === tier);
}

test('突發抉擇：會自動出現、過期無損失，跳過也沒有代價', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food');
  throws(() => g.decide(u.id, 0), /已經過去/);
  g.advance(g.meta.now + HOUR);
  assert.ok(c.offer);
  for (const bad of [9, -1, 0.5, '0', {}]) throws(() => g.decide(u.id, bad), /沒有這個選項/);
  g.advance(c.offer.until + 1000);
  assert.equal(c.offer, null);
  assert.equal(c.treasury, 0);
  g.advance(c.nextOffer + 1000);
  assert.equal(g.decide(u.id, null), null);
  assert.equal(c.treasury, 0);
});

test('突發抉擇的頻率：一直在線一天十二次以上，小事約六成；沒看到的過期後一小時內再來；每種產業最近 24 題都不重複', () => {
  for (const id of INDUSTRY_IDS) {
    const g = world(), u = g.addUser('甲'), c = g.found(u.id, `測試${id}`, id), seen: number[] = [], days = 6;
    for (let m = 0; m < days * 24 * 12; m++) { g.touch(u.id); c.trouble = null; c.nextTrouble = Infinity; g.advance(g.meta.now + 5 * 60_000); if (c.offer) { seen.push(c.offer.gamble); g.decide(u.id, null); assert.ok(c.nextOffer - g.meta.now >= HOUR); } }
    assert.ok(seen.length / days >= 12 && seen.length / days <= 17, `${id} 一天 ${seen.length / days} 次`);
    const small = seen.filter((k) => GAMBLES[k]!.small).length / seen.length; assert.ok(small > 0.4 && small < 0.78, `${id} 小事 ${small}`);
    seen.forEach((k, i) => assert.ok(GAMBLES[k]!.tip || !seen.slice(Math.max(0, i - 24), i).includes(k), id));
    g.advance(c.nextOffer + 1000); const { until } = c.offer!; g.advance(until + 1000); assert.equal(c.offer, null); assert.ok(c.nextOffer - g.meta.now <= HOUR);
  }
});

test('小事的賭注是平常的四成，不影響自家股價也不上快報；離開三小時以上，等著的一定是大機會', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food'); c.trouble = null; c.nextTrouble = Infinity;
  const next = (away: boolean) => { c.offer = null; if (!away) g.touch(u.id); else u.seen.t = g.meta.now - CFG.offerAwayMs; c.nextOffer = g.meta.now; g.advance(g.meta.now + 60_000); return GAMBLES[c.offer!.gamble]!; };
  for (let i = 0; i < 80; i++) assert.ok(!next(true).small);
  let small = 0; for (let i = 0; i < 80; i++) if (next(false).small) { small++; assert.equal(c.offer!.base, Math.round(CFG.offerSmallBet * Math.max(3000, c.ema * 10, Math.min(c.treasury, c.ema * 24)))); }
  assert.ok(small > 30 && small < 65, `${small}`);
  c.floors = 5; c.treasury = 300_000; g.ipo(u.id, 0.3);
  const x = GAMBLES.findIndex((k) => k.small && !k.choices.some((o) => o.boost || o.bane)); c.offer = { gamble: x, until: g.meta.now + HOUR, base: 1000 };
  const v = g.offerView(c)!; assert.ok(v.small && v.choices.every((o) => !o.win.length && !o.lose.length && !o.quit));
  const drifts = g.meta.drifts.length, r = g.decide(u.id, 1)!; assert.equal(g.meta.drifts.length, drifts); assert.equal(r.effects.length, 1); assert.ok(!g.dirty.events.some((e) => e.text.includes(r.text)));
});

test('抉擇的輸贏符合標示的機率與金額', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food');
  for (const tier of ['safe', 'risky', 'insane'] as const) {
    let wins = 0;
    for (let i = 0; i < 1500; i++) {
      c.treasury = 1e6; c.cold = 0; // 連敗保底另外測
      const r = g.decide(u.id, offerOf(g, c, tier))!;
      wins += Number(r.win);
      assert.equal(c.treasury, 1e6 + r.delta);
      assert.equal(r.delta, Math.round(10_000 * (r.win ? TIERS[tier].gain : -TIERS[tier].loss)));
    }
    assert.ok(Math.abs(wins / 1500 - TIERS[tier].chance) < 0.045, `${tier} ${wins / 1500}`);
  }
  assert.ok(c.people.length >= 1);
});

test('連敗保底：每連輸一次成功率多 10%，可以超過專長上限到 100%，賭贏歸零；穩穩來和跳過不影響', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food');
  const odds = (tier: Tier) => { const i = offerOf(g, c, tier), x = g.offerView(c)!.choices[i]!; return [x.chance, x.pity].map((n) => Math.round(n * 100)); };
  const roll = (n: number, f: () => unknown) => { const old = g.rng.uniform; g.rng.uniform = () => n; try { return f(); } finally { g.rng.uniform = old; } };
  assert.deepEqual(odds('risky'), [55, 0]); assert.deepEqual(odds('insane'), [30, 0]);
  c.treasury = 1e6; roll(0.999, () => g.decide(u.id, offerOf(g, c, 'risky'))); roll(0.999, () => g.decide(u.id, offerOf(g, c, 'insane')));
  assert.equal(c.cold, 2); assert.deepEqual(odds('risky'), [75, 20]); assert.deepEqual(odds('insane'), [50, 20]); assert.deepEqual(odds('safe'), [100, 0]);
  g.decide(u.id, offerOf(g, c, 'safe')); offerOf(g, c, 'risky'); g.decide(u.id, null); assert.equal(c.cold, 2);
  c.cold = 9; assert.deepEqual(odds('risky'), [100, 45]); assert.deepEqual(odds('insane'), [100, 70]);
  assert.ok((roll(0.999, () => g.decide(u.id, offerOf(g, c, 'insane'))) as { win: boolean }).win); assert.equal(c.cold, 0);
});

/** 讓玩家全押失敗而負債。 */
function ruin(g: Game, userId: number, c: Company) {
  for (let i = 0; i < 100; i++) {
    c.treasury = 5000;
    if (!g.decide(userId, offerOf(g, c, 'insane'))!.win) return;
  }
  assert.fail('一直沒賭輸');
}

test('負債後不能花錢，補上就解除', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food');
  ruin(g, u.id, c);
  assert.equal(c.treasury, -11_000);
  assert.ok(c.debtUntil > g.meta.now);
  throws(() => g.hire(u.id, 'sales'), /公司現金不夠/);
  g.inject(u.id, 5000);
  assert.ok(c.debtUntil > 0);
  g.inject(u.id, 6000);
  assert.equal(c.debtUntil, 0);
  g.advance(g.meta.now + 30 * HOUR);
  assert.equal(c.status, 'private');
});

test('負債 24 小時沒補就倒閉：股票歸零、市場補回 20 家、老闆可以東山再起', () => {
  const g = world(), { u, c } = listStudio(g), inv = g.addUser('苦主');
  g.trade(inv.id, c.id, 'buy', 10);
  g.placeOrder(inv.id, c.id, 'buy', 1, 1);
  u.cash = 100;
  ruin(g, u.id, c);
  const cash = inv.cash;
  throws(() => g.raise(u.id, 0.1), /負債/);
  g.advance(c.debtUntil + 1000);
  assert.equal(c.status, 'retired');
  assert.equal(listedCount(g), 20);
  assert.equal(g.holding(inv.id, c.id).qty, 0);
  assert.ok(inv.cash - cash < 5, '股票歸零，只退回掛單凍結的錢');
  assert.equal(g.orders.size, 0);
  assert.equal(g.networth(u.id), CFG.comeback);
  assert.ok(g.shielded(u), '倒閉後有保護期');
  assert.equal(u.busts, 1);
  assert.equal(g.studioOf(u.id), null);
  assert.equal(g.found(u.id, '東山再起', 'tech').floors, 1);
});

test('只掛機、不賭博，永遠不會倒閉', () => {
  const g = world(21), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'bio');
  g.inject(u.id, 90_000);
  g.setWage(u.id, 2);
  for (let d = 0; d < 30; d++) { g.advance(g.meta.now + DAY); assert.ok(c.treasury >= 0 && c.status === 'private'); }
});

test('財務危機：不是倒閉歸零就是大反彈，市場始終 20 家', () => {
  let died = 0, saved = 0;
  for (let i = 0; i < 24; i++) {
    const g = world(700 + i), u = g.addUser('賭徒'), before = new Map(g.active().map((c) => [c.id, g.price(c)])), x = g.spawnCrisis()!;
    g.advance(g.meta.now + 2 * HOUR);
    const low = g.price(x.company);
    assert.ok(low < before.get(x.id)! * 0.8, `跌到 ${low / before.get(x.id)!}`);
    g.trade(u.id, x.id, 'buy', 10);
    g.advance(x.until + HOUR);
    if (x.dies) { died++; assert.equal(x.company.status, 'retired'); assert.equal(g.holding(u.id, x.id).qty, 0); }
    else { saved++; assert.ok(g.price(x.company) > low * 1.2, `反彈 ${g.price(x.company) / low}`); }
    assert.equal(listedCount(g), 20);
  }
  assert.ok(died > 4 && saved > 4);
});

test('抉擇文字完整：每個都有跳過以外的賭注，產業專屬也齊全', () => {
  assert.equal(GAMBLES.filter((x) => x.tip).length, 1);
  for (const x of GAMBLES.filter((k) => !k.tip)) {
    assert.ok(x.choices.length >= 2 && x.choices.some((o) => o.tier !== 'safe'), x.title);
    for (const o of x.choices) assert.ok(o.win && (o.tier === 'safe' || o.lose), x.title);
  }
  for (const i of INDUSTRY_IDS) assert.ok(GAMBLES.some((x) => x.only === i), `${i} 沒有專屬抉擇`);
  assert.equal(new Set(GAMBLES.map((x) => x.title)).size, GAMBLES.length, '題目重複');
  for (const x of GAMBLES.filter((k) => k.small)) for (const o of x.choices) assert.ok(o.tier !== 'insane' && !o.picks && (o.boost?.[0] ?? 0) <= 0.05 && (o.bane?.[0] ?? 0) >= -0.05, x.title);
  for (const i of INDUSTRY_IDS) for (const small of [true, false]) assert.ok(GAMBLES.filter((x) => !x.tip && Boolean(x.small) === small && (!x.only || x.only === i)).length > CFG.offerSkip, `${i} 題目不夠`);
  const used = new Set(NPC.map((n) => n[0]));
  for (const n of NEWCOMERS) assert.ok(!used.has(n[0]) && [...n[0]].length <= 8, n[0]);
});

test('囤積公司現金不會讓抉擇的金額無限放大', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food');
  c.treasury = 1e9;
  g.advance(c.nextOffer + 1000);
  assert.ok(c.offer!.base <= Math.max(3000, c.ema * 24) + 1, `基準 ${c.offer!.base}`);
});

test('剛開張只有老闆和一名員工；老闆不占座位、不領薪水', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food');
  assert.equal(headcount(c), 1);
  assert.equal(c.dept.sales.n, 1);
  assert.equal(power(c, 'sales'), 2);
  assert.equal(payroll(c), WAGES[0]!.pay);
  assert.equal(hireCost(c), 1200);
});

test('人才占座位、提升獲利；倒閉後各自離開，先休息一天再找工作，星等跟著人走', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food'), before = g.rate(c);
  const team = (['jobs', 'million', 'cat', 'engineer'] as const).map((id) => stage(g, id, c, { star: id === 'million' ? 2 : 1 })), monk = stage(g, 'monk', null, { owner: u.id, idle: g.meta.now });
  assert.equal(headcount(c), 5); assert.ok(g.rate(c) > before * 2, `${before} → ${g.rate(c)}`);
  throws(() => pros.assign(g, u.id, team[0]!.id), /已經在這間公司/); throws(() => pros.assign(g, u.id, 99999), /離開這座城市/);
  pros.assign(g, u.id, monk.id); assert.equal(headcount(c), 6); throws(() => g.hire(u.id, 'sales', true), /座位滿了/);
  pros.bench(g, u.id, monk.id); throws(() => pros.bench(g, u.id, monk.id), /在家待命/);
  ruin(g, u.id, c); assert.equal(c.team.length, 4, '賭輸時離職的是一般員工');
  u.cash = 0; c.pending = 0; c.lastCollect = g.meta.now; c.treasury = -1e9;
  g.advance(c.debtUntil + 1000);
  assert.equal(c.status, 'retired');
  for (const p of team) { assert.equal(p.owner, null); assert.equal(pros.statusOf(g, p), 'rest'); }
  assert.equal(pros.starsOf(team[1]!), 2, '星等跟著人走');
  g.advance(g.meta.now + DAY + HOUR); assert.ok(team.every((p) => pros.statusOf(g, p) !== 'rest'));
});

test('貓主任會在累積滿時自動收成', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food'); c.nextTrouble = Infinity;
  stage(g, 'cat', c, { pay: 1 });
  g.advance(g.meta.now + 40 * HOUR);
  assert.ok(c.treasury > 0 && c.totalProfit > 0);
  assert.equal(u.stats.collect, 0, '自動收成不算任務');
});

test('員工離職空出座位；每個人的名字固定', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food');
  g.inject(u.id, 50_000);
  g.hire(u.id, 'rd');
  assert.deepEqual(c.people.map((p) => p.d), ['sales', 'rd']);
  assert.deepEqual(personInfo(c.id, 2), personInfo(c.id, 2));
  g.fire(u.id, 1);
  assert.deepEqual([c.dept.sales.n, headcount(c)], [0, 1]);
  throws(() => g.fire(u.id, 1), /找不到這名員工/);
  g.hire(u.id, 'sales');
  assert.equal(c.people.at(-1)!.id, 3, '編號不重複使用');
});

test('每日任務給鑽石、隔天重置；成就只給一次', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food'), npcId = npc(g).id;
  g.inject(u.id, 50_000);
  const start = u.gems;
  g.hire(u.id, 'rd');
  assert.ok(u.goals.includes('hire1'));
  g.hire(u.id, 'rd');
  assert.equal(u.goals.filter((x) => x === 'hire1').length, 1);
  g.trade(u.id, npcId, 'buy', 1);
  g.trade(u.id, npcId, 'sell', 1);
  g.train(u.id, 'rd');
  g.decide(u.id, offerOf(g, c, 'safe'));
  for (let i = 0; i < 2; i++) { g.advance(g.meta.now + HOUR); g.collect(u.id); }
  const p = stage(g, 'talker'); pros.sign(g, u.id, p.id, pros.askFor(g, u, p));
  assert.ok(g.tasks(u).list.every((x) => x.now === x.goal) && g.tasks(u).bonus);
  assert.ok(u.gems > start + 6); assert.equal(g.dirty.gems.reduce((n, x) => n + x.amount, 0), u.gems, '每一筆都有帳本');
  g.advance(g.meta.now + DAY);
  assert.ok(g.tasks(u).list.every((x) => x.now === 0));
});

test('已實現損益：買賣、收購、倒閉都算進去；分紅另計', () => {
  const g = world(), u = g.addUser('甲'), c = npc(g);
  g.trade(u.id, c.id, 'buy', 40);
  const cost = g.holding(u.id, c.id).cost;
  const s = g.trade(u.id, c.id, 'sell', 10);
  assert.ok(Math.abs(u.realized - (s.total - cost / 4)) < 0.02);
  assert.equal(s.sale!.gain, u.realized);
  assert.ok(s.sale!.gain! < 0, '馬上賣會賠手續費與滑價');
  const before = u.realized, left = g.holding(u.id, c.id).cost;
  g.advance(g.meta.now + 3 * HOUR);
  assert.ok(u.dividends > 0);
  g.meta.crises.push({ id: c.id, until: g.meta.now + 1000, dies: true });
  g.advance(g.meta.now + 2000);
  assert.ok(Math.abs(u.realized - (before - left)) < 0.02, '倒閉時虧掉全部成本');
});

test('資產組成加總等於淨資產，每 10 分鐘記錄一次', () => {
  const g = world(), u = g.addUser('甲');
  g.found(u.id, '阿金工坊', 'food');
  g.trade(u.id, npc(g).id, 'buy', 10);
  g.placeOrder(u.id, npc(g).id, 'buy', 1, 1);
  const p = g.worthParts(u.id);
  assert.ok(Math.abs(p.cash + p.stocks + p.company - g.networth(u.id)) < 0.02);
  g.advance(g.meta.now + HOUR);
  assert.equal(g.dirty.worths.filter((w) => w.userId === u.id).length, 6);
});

test('大盤指數跟著市場走，上市與倒閉不會造成跳動', () => {
  const g = world();
  assert.equal(g.meta.index.v, 10_000);
  listStudio(g);
  const a = g.meta.index.v;
  g.meta.crises.push({ id: npc(g).id, until: g.meta.now, dies: true });
  g.advance(g.meta.now + 1000);
  assert.ok(Math.abs(g.meta.index.v / a - 1) < 0.005);
  const r = spawnSwan(g);
  g.advance(r.start);
  const before = g.meta.index.v;
  g.advance(r.end);
  assert.ok(g.meta.index.v < before * 0.93, `黑天鵝後 ${g.meta.index.v / before}`);
});

test('總損益：開業估值與東山再起金不算賺的', () => {
  const g = world(), u = g.addUser('甲'), pl = () => g.networth(u.id) - u.capital;
  assert.equal(pl(), 0);
  const c = g.found(u.id, '阿金工坊', 'food');
  assert.ok(Math.abs(pl()) < 0.02);
  g.inject(u.id, 90_000);
  assert.ok(Math.abs(pl()) < 0.02, '投進自己的公司只是換口袋');
  ruin(g, u.id, c);
  c.pending = 0;
  c.lastCollect = g.meta.now;
  g.advance(c.debtUntil + 1000);
  assert.equal(u.busts, 1);
  assert.equal(u.cash, CFG.comeback);
  assert.ok(pl() < -80_000, `賠了 ${pl()}`);
});

test('每個人的薪水加起來就是公司的薪水支出；人才照合約，薪資水準只影響一般員工', () => {
  const c = newStaffing();
  assert.equal(personPay(c, 'sales'), 4);
  assert.equal(talentPay({ id: 'jobs', star: 1 }), 40);
  c.dept.sales = { n: 3, lv: 4 }; c.dept.rd = { n: 2, lv: 2 }; c.wage = 1;
  c.team = [{ id: 'jobs', star: 2, pay: 40 }, { id: 'beethoven', star: 1 }, { id: 'million', star: 1 }];
  assert.ok(Math.abs(payroll(c) - (3 * 14.5 + 2 * 11.5 + 40 + 40 + 10) * 0.65) < 1e-9); // 貝多煩讓總薪水少 35%
  const plain = { ...c, team: [], wage: 0 as const };
  assert.ok(revenue({ ...plain, wage: 2 }) > revenue(plain));
});

/** 指定突發事件與輸贏。 */
function decideAs(g: Game, uid: number, title: string, label: string, win: boolean) {
  const c = g.studioOf(uid)!, gamble = GAMBLES.findIndex((x) => x.title === title), uniform = g.rng.uniform;
  c.offer = { gamble, until: g.meta.now + HOUR, base: 1000 };
  let first = true;
  g.rng.uniform = () => (first ? ((first = false), win ? 0 : 0.999) : uniform());
  const r = g.decide(uid, GAMBLES[gamble]!.choices.findIndex((x) => x.label === label))!;
  g.rng.uniform = uniform;
  return r;
}

test('橘貓踩中的股票真的會漲，而且寫出是哪幾檔', () => {
  const g = world(3), u = g.addUser('甲');
  g.found(u.id, '貓貓公司', 'food');
  const r = decideAs(g, u.id, '貓來了', '讓牠決定投資標的', true), picks = r.effects.filter((e) => e.companyId);
  assert.equal(picks.length, 3);
  assert.equal(new Set(picks.map((e) => e.companyId)).size, 3);
  for (const e of picks) assert.ok(r.text.includes(g.company(e.companyId!).name) && e.text.includes(g.company(e.companyId!).name));
  assert.ok(!r.text.includes('{p}'));
  const before = picks.map((e) => g.price(g.company(e.companyId!))), events = g.dirty.events.length;
  assert.ok(!g.dirty.events.some((e) => e.text.includes('橘貓')), '五分鐘後才公開');
  g.advance(g.meta.now + 17 * 60_000);
  assert.ok(g.dirty.events.slice(events).some((e) => e.text.includes('橘貓')));
  const gain = picks.map((e, i) => g.price(g.company(e.companyId!)) / before[i]! - 1);
  assert.ok(gain.reduce((a, b) => a + b) / 3 > 0.05, gain.join());
});

test('突發抉擇的每個效果都列出來並寫進公司紀錄；加成真的影響營收、時間到就消失', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '貓貓公司', 'food'), before = g.rate(c);
  const r = decideAs(g, u.id, '貓來了', '請牠當吉祥物', true);
  assert.deepEqual(r.effects.map((e) => e.text), ['公司現金 +80', '營收 +10%，持續 12 小時']);
  assert.ok(Math.abs(g.boost(c) - 1.1) < 1e-9 && g.rate(c) > before);
  assert.ok(g.dirty.logs.some((l) => l.userId === u.id && l.amount === 80 && l.text.includes('吉祥物')));
  assert.ok(g.dirty.logs.some((l) => l.text === '營收 +10%，持續 12 小時'));
  decideAs(g, u.id, '再多一點電', '擠！', false);
  assert.ok(Math.abs(g.boost(c) - 0.95) < 1e-9);
  g.advance(g.meta.now + 13 * HOUR);
  assert.equal(c.buffs.length, 0);
  assert.equal(g.boost(c), 1);
});

test('台詞提到上漲的股票時一定真的有股票會漲', () => {
  for (const x of GAMBLES) for (const o of x.choices) {
    assert.equal(o.win.includes('{p}'), Boolean(o.picks), `${x.title}・${o.label}`);
    assert.ok(!o.lose?.includes('{p}'));
    if (o.boost) assert.ok(o.boost[0] > 0 && o.boost[0] <= 0.25 && o.boost[1] <= 24);
    if (o.bane) assert.ok(o.bane[0] < 0 && o.bane[0] >= -0.15 && o.lose);
  }
});

test('公司現金的每一筆進出都有紀錄，加總等於公司現金', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'tech');
  g.inject(u.id, 60_000);
  g.hire(u.id, 'rd'); g.train(u.id, 'sales'); g.build(u.id); g.move(u.id, 1, 'hr');
  g.advance(g.meta.now + 3 * HOUR);
  g.collect(u.id);
  c.floors = 5;
  g.ipo(u.id, 0.2);
  decideAs(g, u.id, '貓來了', '讓牠決定投資標的', false);
  const sum = g.dirty.logs.filter((l) => l.companyId === c.id).reduce((n, l) => n + (l.amount ?? 0), 0);
  assert.ok(Math.abs(sum - c.treasury) < 0.05, `${sum} ${c.treasury}`);
});

test('公司標誌：電腦公司都有專屬標誌，玩家可以自選，亂填會被擋', () => {
  const g = world(), u = g.addUser('甲');
  const all = [...NPC.map((n) => [n[0], n[1]] as const), ...NEWCOMERS.map((n) => [n[0], n[1]] as const)].map(([name, i]) => defaultLogo(name, i, 1));
  assert.ok(all.every(validLogo));
  assert.equal(new Set(all.map((l) => l.i)).size, all.length, '電腦公司的圖案不重複');
  for (const bad of [{ i: 'nope', c: 0, s: 0 }, { i: 'cat', c: 99, s: 0 }, { i: 'cat', c: 0, s: -1 }, { i: 'constructor', c: 0, s: 0 }, 'cat', null]) throws(() => g.found(u.id, '貓貓公司', 'food', '', bad), /沒有這個標誌/);
  const c = g.found(u.id, '貓貓公司', 'food', '', { i: 'cat', c: 7, s: 3, extra: '<script>' });
  assert.deepEqual(c.logo, { i: 'cat', c: 7, s: 3 });
  throws(() => g.setLogo(u.id, { i: 'cat', c: 1.5, s: 0 }), /沒有這個標誌/);
  g.setLogo(u.id, { i: 'dog', c: 1, s: 0 });
  assert.equal(c.logo.i, 'dog');
  assert.ok(Object.keys(LOGO_ICONS).length >= 48);
});

// ───────── 自動補款與新手教學 ─────────

test('公司現金不夠時可以用個人現金補差額；不夠就什麼都不動', () => {
  const g = world(), u = g.addUser('新手'), c = g.found(u.id, '小店', 'food'), price = hireCost(c);
  throws(() => g.hire(u.id, 'sales'), /公司現金不夠/);
  g.hire(u.id, 'sales', true);
  assert.equal(u.cash, CFG.startCash - price); assert.equal(c.treasury, 0); assert.equal(c.dept.sales.n, 2);
  c.treasury = 1000; const cash = u.cash, train = trainCost(c, 'sales');
  g.train(u.id, 'sales', true);
  assert.equal(u.cash, cash - (train - 1000)); assert.equal(c.treasury, 0); assert.equal(c.dept.sales.lv, 2);
  // 錢夠的時候只用公司現金
  c.treasury = 1e6; const before = u.cash; g.hire(u.id, 'rd', true); assert.equal(u.cash, before);
  // 現金也不夠：錢和公司都不變
  c.treasury = 0; u.cash = 10; const n = c.people.length;
  throws(() => g.build(u.id, true), /還是不夠/);
  assert.equal(u.cash, 10); assert.equal(c.treasury, 0); assert.equal(c.people.length, n); assert.equal(c.buildUntil, 0);
  // 座位滿了：不會先把現金投進去
  u.cash = 1e5; c.treasury = 1e6; while (headcount(c) < seats(c.floors)) g.hire(u.id, 'sales'); c.treasury = 0;
  throws(() => g.hire(u.id, 'sales', true), /座位滿了/); assert.equal(u.cash, 1e5);
});

test('上市公司用個人現金補差額：只補差多少，不發新股', () => {
  const g = world(), u = g.addUser('老闆'), c = g.found(u.id, '大店', 'food');
  c.floors = 5; g.ipo(u.id, 0.2); c.treasury = 0;
  const cash = u.cash, cost = hireCost(c), mine = c.founderShares, all = c.shares;
  g.hire(u.id, 'sales', true);
  assert.deepEqual([c.founderShares, c.shares], [mine, all]); assert.equal(cash - u.cash, cost); assert.equal(c.treasury, 0);
});

test('新手教學：照實際做過的事打勾，全部做完才有獎勵而且只發一次', () => {
  const g = world(), u = g.addUser('新手');
  assert.deepEqual(g.guide(u), []);
  const c = g.found(u.id, '小店', 'food'); g.hire(u.id, 'sales', true);
  assert.deepEqual(g.guide(u), ['found', 'hire']);
  const best = pros.bestPicks(g, u, c).map((p) => p.id); assert.ok(best.length > 0); pros.signMany(g, u.id, best); assert.ok(g.guide(u)!.includes('team'));
  for (const p of pros.prosOf(g, u.id)) pros.letGo(g, u.id, p.id);
  while (headcount(c) < seats(c.floors)) g.hire(u.id, 'sales', true);
  assert.ok(g.guide(u)!.includes('team'), '沒有座位時不會卡住');
  c.pending = 100; g.collect(u.id); g.build(u.id, true);
  assert.ok(!g.guide(u)!.includes('trade'));
  g.trade(u.id, g.active().find((x) => x.status === 'listed')!.id, 'buy', 1);
  assert.deepEqual(g.guide(u), [...GUIDE]);
  const n = u.gems;
  assert.equal(g.endGuide(u.id).reward, GUIDE_REWARD); assert.equal(g.endGuide(u.id).reward, 0);
  assert.equal(u.gems, n + GUIDE_REWARD); assert.equal(g.guide(u), null);
});

test('新手教學：可以略過，但略過就沒有獎勵', () => {
  const g = world(), u = g.addUser('老手');
  throws(() => g.skipStep(u.id, '__proto__'), /沒有這個步驟/);
  g.skipStep(u.id, 'found'); g.skipStep(u.id, 'found');
  assert.deepEqual(u.skipped, ['found']);
  assert.equal(g.endGuide(u.id).reward, 0); assert.equal(g.guide(u), null);
});

test('推薦人才只挑會讓公司多賺的：小公司不會被推薦賠本的人', () => {
  const c = newStaffing(), all = TALENTS.map((t) => ({ id: t.id, star: 1 }));
  for (const free of [0, 1, 4]) {
    let team: Company['team'] = [], rate = studioRate(c);
    const picked = worthHiring(c, all, free);
    assert.ok(picked.length <= free);
    for (const m of picked) { team = [...team, m as Company['team'][number]]; const next = studioRate({ ...c, team }); assert.ok(next > rate, `${m.id} 要多賺`); rate = next; }
  }
  // 已經請到比多賺的還貴，就不推薦
  assert.deepEqual(worthHiring(c, all.map((m) => ({ ...m, pay: 1000 })), 4), []);
  // 不會重複，也不會改到傳進來的清單
  const many = worthHiring({ ...c, floors: 10 }, all, 20); assert.equal(new Set(many.map((m) => m.id)).size, many.length); assert.equal(all.length, TALENTS.length);
});

test('每位人才都直接讓公司每小時多賺，扣掉薪水還是賺；五個部門帶進的錢加起來就是營收', () => {
  const firm = (floors: number, sales: number, rd: number, lv: number): Staffing => { const c = newStaffing(); c.floors = floors; c.dept.sales = { n: sales, lv }; c.dept.rd = { n: rd, lv }; return c; };
  for (const c of [firm(1, 1, 0, 1), firm(3, 9, 3, 2), firm(8, 24, 10, 5)]) for (const t of TALENTS) {
    if (NEEDS[t.rarity] && c.floors < NEEDS[t.rarity]!.floors) continue; // 請不到的不用算
    for (const star of [1, 5]) {
      const top = t.rarity === 'R' ? CAREER.mood[1]! * 1.25 : 1, pay = fairPay(c, { id: t.id, star }) * top, full = { ...c, team: [{ id: t.id, star, pay }] }; // 稀有的算最貴的開價：形象 0、最貪心
      assert.ok(studioRate(full) > studioRate(c), `${t.name} ${star} 星在 ${c.floors} 層的公司沒有多賺`);
      const by = earnings(full, 1.1); assert.ok(Math.abs(DEPT_IDS.reduce((n, d) => n + by[d], 0) - revenue(full, 1.1)) < 1e-6); assert.ok(by[t.dept] > 0);
    }
  }
});

test('改版前的存檔：既有人才的薪水跟著行情調，公司只會賺更多，而且只調一次', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '老店', 'food'), p = (talent: string, pay: number) => ({ id: ++g.meta.serial, talent, xp: 0, owner: u.id, at: c.id, pay, loy: 60, term: 0, since: 0, rest: 0, idle: 0, free: 0, mood: 1, lock: false, quit: 0, contest: null, eye: null, no: {}, stirs: [], study: 0 });
  c.floors = 8; for (let i = 0; i < 30; i++) c.people.push({ id: c.nextPerson++, d: i % 3 ? 'sales' : 'rd' });
  c.dept.sales.lv = c.dept.rd.lv = 5; g.meta.pros = [p('actuary', 10), p('operator', 12), p('million', 60), p('wuzetian', 80)]; pros.syncAll(g);
  const old = { ...c, team: c.team.filter((m) => m.id === 'million') }, was = new Map(g.meta.pros.map((x) => [x.talent, x.pay]));
  pros.repay(g); const pay = (id: string) => g.meta.pros.find((x) => x.talent === id)!.pay;
  assert.ok(pay('actuary') > was.get('actuary')! && pay('operator') > was.get('operator')!); assert.ok(pay('million') < 60 * 1.2, '業務部的人本來就算在內');
  assert.ok(studioRate(c) > studioRate(old)); for (const m of c.team) { assert.equal(m.pay, pay(m.id)); assert.ok(studioRate(c) > studioRate({ ...c, team: c.team.filter((x) => x !== m) }), `${m.id} 還是要多賺`); }
  assert.equal(g.meta.earners, true); assert.ok(g.dirty.logs.some((l) => l.text.startsWith('人才改版')));
});

test('公司收支累計對得起來：投入＋收入＋募資－支出－分給老闆的錢＝公司現金＋待收成', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '小店', 'food'), near = (what: string, others = 0) => { const t = c.tally, left = t.put + t.income + t.raised - t.spent - t.mine - others; assert.ok(Math.abs(left - c.treasury - c.pending + c.loan) < 2, `${what}：${left} ≠ ${c.treasury + c.pending}`); };
  near('開業'); assert.equal(c.tally.put, 0, '免費開業不算投入');
  g.hire(u.id, 'sales', true); assert.equal(c.tally.put, 1200); assert.equal(c.tally.spent, 1200); near('用個人現金請人');
  g.inject(u.id, 30_000); g.train(u.id, 'sales'); g.build(u.id); near('投入、升級、加蓋');
  g.advance(g.meta.now + 5 * HOUR); assert.ok(c.tally.income > c.pending, '營收比淨賺多，差別就是薪水'); near('經營五小時');
  const got = g.collect(u.id).income; assert.equal(c.tally.mine, got); near('收成');
  borrow(g, u.id, 1000); const { income } = c.tally; near('借款不算收入'); assert.equal(c.tally.income, income);
  g.fund(c, -500, '簽約金'); const { spent } = c.tally; g.fund(c, 500, '退回', 'back'); assert.equal(c.tally.spent, spent - 500); near('退回的簽約金');
  c.floors = 5; g.ipo(u.id, 0.2); assert.ok(c.tally.raised > 0); near('上市募資不算收入');
});

test('分紅與波動相反：變動小的產業多分紅、少出事；玩家公司固定三成', () => {
  const by = [...INDUSTRY_IDS].sort((a, b) => INDUSTRIES[a].vol - INDUSTRIES[b].vol); for (let i = 1; i < by.length; i++) assert.ok(INDUSTRIES[by[i]!].pay <= INDUSTRIES[by[i - 1]!].pay, `${by[i]}`);
  assert.equal(styleOf('food'), 'steady'); assert.equal(styleOf('energy'), 'steady'); assert.equal(styleOf('bio'), 'wild'); assert.equal(payoutOf({ kind: 'studio', industry: 'bio' }), CFG.payout); assert.ok(payoutOf({ kind: 'npc', industry: 'food' }) > 2 * payoutOf({ kind: 'npc', industry: 'bio' }));
  const move = { steady: [] as number[], wild: [] as number[] }, pay = { steady: 0, wild: 0 };
  for (let seed = 1; seed <= 4; seed++) { const g = world(4000 + seed), u = g.addUser('存股族'), cs = g.active().filter((c) => c.kind === 'npc'), qty = 10; for (const c of cs) g.setHolding(u.id, c.id, qty, 1);
    for (let d = 0; d < 12; d++) { const p0 = new Map(cs.map((c) => [c.id, g.price(c)])); g.advance(g.meta.now + DAY, 10 * 60_000); for (const c of cs) { const k = styleOf(c.industry); if (c.status === 'listed' && k !== 'middle') move[k].push(Math.abs(g.price(c) / p0.get(c.id)! - 1)); } }
    for (const r of g.dirty.ledger) if (r.kind === 'dividend') { const c = cs.find((x) => x.id === r.companyId)!, k = styleOf(c.industry); if (k !== 'middle') pay[k] += r.amount / (Math.exp(c.mean) * qty); } }
  for (const i of ['food', 'energy'] as const) assert.ok(INDUSTRIES[i].pay / CFG.peDays > 0.03, `${i} 每天配不到 3%`);
  const mid = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1]!; assert.ok(mid(move.steady) < mid(move.wild) / 2, `${mid(move.steady)} ${mid(move.wild)}`); assert.ok(pay.steady > pay.wild * 1.5, `${pay.steady} ${pay.wild}`);
});

test('電腦公司股價忽冷忽熱：變動大的產業幅度大，長期平均是 0；玩家公司沒有', () => {
  const g = world(77), u = g.addUser('甲'); g.found(u.id, '不冷不熱', 'food'); const c = g.studioOf(u.id)!; c.floors = 5; g.ipo(u.id, 0.2);
  const seen = { steady: [] as number[], wild: [] as number[] };
  for (let h = 0; h < 24 * 60; h++) { g.advance(g.meta.now + HOUR, HOUR); assert.equal(c.whim, 0); for (const x of g.active()) { const k = styleOf(x.industry); if (x.kind === 'npc' && k !== 'middle') seen[k].push(x.whim); } }
  const mean = (a: number[]) => a.reduce((n, x) => n + x, 0) / a.length, sd = (a: number[]) => Math.sqrt(mean(a.map((x) => x * x)));
  assert.ok(Math.abs(mean(seen.wild)) < 0.15 && Math.abs(mean(seen.steady)) < 0.06, `${mean(seen.wild)} ${mean(seen.steady)}`); assert.ok(sd(seen.wild) > 2 * sd(seen.steady), `${sd(seen.wild)} ${sd(seen.steady)}`);
});

/** 一間上市公司，本來該是 raw 元。 */
const big = (raw: number) => { const g = world(), u = g.addUser('甲'), c = g.found(u.id, '大公司', 'food'); Object.assign(c, { status: 'listed', shares: 4000, founderShares: 3000, ema: 10_000, treasury: 0, works: 0, pending: 0 }); c.treasury = raw * 4000 - g.rawValue(c); c.lp = c.mean = Math.log(raw); c.tide = c.tideMean = 0; return { g, u, c }; };

test('股價超過 1,000 才會越來越難漲，以下完全照舊', () => {
  assert.equal(bigCut(999), 999); assert.equal(bigCut(1000), 1000); assert.ok(bigCut(1001) > 1000 && bigCut(1001) < 1001);
  for (let p = 1000; p < 50_000; p += 100) assert.ok(bigCut(p + 100) > bigCut(p), '本來越高的還是越高');
  const a = big(900); assert.equal(a.g.fairValue(a.c), a.g.rawValue(a.c)); assert.equal(a.g.size(a.c), 1); assert.equal(trainCost(a.c, 'sales', a.g.size(a.c)), trainCost(a.c, 'sales'));
  const { g, c } = big(3000); assert.ok(Math.abs(g.fairValue(c) / c.shares - bigCut(3000)) < 0.01); assert.ok(Math.abs(g.size(c) - 3) < 1e-9); assert.ok(Math.abs(floorCost(5, g.size(c)) - 3 * floorCost(5)) <= 2);
  Object.assign(c, { status: 'private', shares: 0, founderShares: 0 }); assert.equal(g.fairValue(c), g.rawValue(c), '沒上市的照舊'); assert.equal(g.size(c), 1);
});

test('已經超過 1,000 的公司慢慢過渡；銀行催收線不變，借款額度照新的市值', () => {
  const { g, c } = big(3000), now = g.meta.now; g.meta.bigAt = now;
  assert.equal(g.fairValue(c), g.rawValue(c)); assert.equal(g.size(c), 1);
  g.meta.bigAt = now - CFG.bigEaseMs / 2; assert.ok(Math.abs(g.size(c) - 2) < 1e-9); const half = g.fairValue(c); assert.ok(half < g.rawValue(c));
  const at = (p: number) => { c.lp = c.mean = Math.log(p); return [callLine(g, c), creditCap(g, c)] as const; };
  g.meta.bigAt = now; const [line, cap] = at(3000); g.meta.bigAt = 0; assert.ok(g.fairValue(c) < half); const [line2, cap2] = at(g.fairValue(c) / c.shares); assert.ok(Math.abs(line - line2) <= 2); assert.ok(cap2 < cap);
});

test('抉擇的賭注：股價超過 1,000 後，現金再多上限也會降到十小時獲利', () => {
  const bet = (raw: number) => { const { g, c } = big(raw); Object.assign(c, { ema: 10_000, treasury: 1e7, offer: null, offered: GAMBLES.flatMap((x, i) => (x.tip ? [i] : [])) }); g.user(c.ownerId!).seen.t = g.meta.now - CFG.offerAwayMs; for (;;) { (g as unknown as { makeOffer: (x: typeof c) => void }).makeOffer(c); if (!GAMBLES[c.offer!.gamble]!.tip) return c.offer!.base; } };
  assert.equal(bet(900), 240_000); assert.ok(Math.abs(bet(2000) - 120_000) <= 1); assert.equal(bet(5000), 100_000);
});

test('躲不掉 1,000 的規則：養大再上市股數有上限，下市後估值照原本的股數算', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '養大公司', 'food'); c.floors = 5; c.ema = 30_000; const value = g.fairValue(c); g.ipo(u.id, 0.2);
  assert.ok(c.shares <= CFG.ipoShares + 1); assert.ok(Math.abs(g.price(c) - value / c.founderShares) < 0.02);
  const s = g.found(g.addUser('乙').id, '小公司', 'food'); s.floors = 5; s.ema = 1000; g.ipo(s.ownerId!, 0.2); assert.ok(Math.abs(g.price(s) - CFG.ipoPrice) < 1, '一般公司照舊 50 元上市');
  const x = big(3000), before = x.g.fairValue(x.c); delist(x.g, x.c); assert.equal(x.c.oldShares, 4000); assert.ok(x.g.fairValue(x.c) <= before + 1);
});
