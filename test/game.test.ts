import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMPANY_NEWS, MEMES, NPC, RUMORS, STUDIO_NEWS, SURGE, SWANS } from '../server/content.ts';
import { CFG, DAY, DEPT_IDS, HOUR, INDUSTRIES, INDUSTRY_IDS, SYNERGY, execPrice, floorTimeMs, headcount, hireCost, trainCost, worthHiring, WAGES, newStaffing, payroll, personPay, power, revenue, round2, seats, studioRate, talentPay, weekIndex, weekStart } from '../shared/economy.ts';
import { GACHA, RARITY, TALENTS, personInfo, talentById } from '../shared/talents.ts';
import { GAMBLES, NEWCOMERS, TIERS, type Tier } from '../server/gambles.ts';
import { LOGO_ICONS, defaultLogo, validLogo } from '../shared/logos.ts';
import { Game, GameError, makeRng, type Company } from '../server/game.ts';
import { draw } from '../server/roster.ts';
import { signMany, worthSigning } from '../server/career.ts';
import { cashOut } from '../server/money.ts';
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
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food');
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

test('上市後注資換成新股，不影響其他股東的每股價值', () => {
  const g = world(), { u, c } = listStudio(g);
  const float = g.float(c), p = g.price(c);
  const r = g.inject(u.id, 10_000);
  assert.equal(r.newShares, Math.floor(10_000 / p));
  assert.equal(g.float(c), float);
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
      attempt(() => draw(g, u.id, 1));
      attempt(() => g.buyResume(u.id));
      attempt(() => g.assign(u.id, Object.keys(u.talents)[Math.floor(rng.uniform() * TALENTS.length)]));
      if (rng.uniform() < 0.1) attempt(() => g.recall(u.id, g.studioOf(u.id)?.team[0]?.id));
      if (rng.uniform() < 0.1) attempt(() => g.fire(u.id, g.studioOf(u.id)?.people[0]?.id));
      attempt(() => g.decide(u.id, Math.floor(rng.uniform() * 3)));
      attempt(() => g.found(u.id, `重開${Math.floor(rng.uniform() * 9999)}`, 'food'));
      attempt(() => g.setWage(u.id, Math.floor(rng.uniform() * 3)));
      attempt(() => g.ipo(u.id, 0.15));
      attempt(() => g.raise(u.id, 0.05));
    }
  }
  assert.equal(listedCount(g), 20);
  for (const u of users) { const s = g.studioOf(u.id); if (s) { assert.ok(headcount(s) <= seats(s.floors)); for (const d of DEPT_IDS) assert.equal(s.dept[d].n, s.people.filter((p) => p.d === d).length); } assert.ok(u.resumes >= 0); }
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
  assert.equal(execPrice(100, 'buy', 9e5, 1e6), 108);
  assert.equal(execPrice(100, 'sell', 9e5, 1e6), 92);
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
    const r = g.spawnSwan();
    g.advance(r.start);
    const before = cap();
    g.advance(r.end);
    const low = cap() / before;
    assert.ok(low < 0.92 && low > 0.5, `${r.swan.name} 剩 ${low}`);
    assert.equal(g.meta.swan?.name, r.swan.name);
    g.advance(r.end + 60 * HOUR);
    assert.ok(cap() / before > low + 0.02, `${r.swan.name} 回穩到 ${cap() / before}`);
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
    for (const s of SWANS) assert.ok(Number.isFinite(s.hit[i]), `${s.name} 缺 ${i}`);
    assert.equal(SYNERGY.filter((x) => x.pair.includes(i)).length, 2, `${i} 的相關產業`);
  }
  for (const list of [COMPANY_NEWS, STUDIO_NEWS, RUMORS]) for (const s of [...list.up, ...list.down]) assert.ok(s.includes('{c}'), s);
  for (const s of [...SURGE.start, ...SURGE.fade, ...SURGE.hold]) assert.ok(s.includes('{c}'), s);
});

test('長期來看景氣沒有偏多或偏空，單日漲跌大多在合理範圍', () => {
  const sums = new Map<string, number>(), moves: number[] = [];
  let n = 0;
  for (let k = 0; k < 6; k++) {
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
  assert.ok(moves[Math.floor(moves.length * 0.5)]! < 0.15, `中位數 ${moves[Math.floor(moves.length * 0.5)]}`);
  // 飆股平均一天 3 次，所以每天約有一檔會超過四成，這是刻意的
  assert.ok(moves[Math.floor(moves.length * 0.95)]! < 0.55, `95% ${moves[Math.floor(moves.length * 0.95)]}`);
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

test('抉擇的輸贏符合標示的機率與金額', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food');
  for (const tier of ['safe', 'risky', 'insane'] as const) {
    let wins = 0;
    for (let i = 0; i < 1500; i++) {
      c.treasury = 1e6;
      const r = g.decide(u.id, offerOf(g, c, tier))!;
      wins += Number(r.win);
      assert.equal(c.treasury, 1e6 + r.delta);
      assert.equal(r.delta, Math.round(10_000 * (r.win ? TIERS[tier].gain : -TIERS[tier].loss)));
    }
    assert.ok(Math.abs(wins / 1500 - TIERS[tier].chance) < 0.045, `${tier} ${wins / 1500}`);
  }
  assert.ok(c.people.length >= 1);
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
  for (const x of GAMBLES) {
    assert.ok(x.choices.length >= 2 && x.choices.some((o) => o.tier !== 'safe'), x.title);
    for (const o of x.choices) assert.ok(o.win && (o.tier === 'safe' || o.lose), x.title);
  }
  for (const i of INDUSTRY_IDS) assert.ok(GAMBLES.some((x) => x.only === i), `${i} 沒有專屬抉擇`);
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

test('抽卡機率符合公布的數字，保底確實有效', () => {
  const g = world(31), u = g.addUser('甲'), got = { R: 0, SR: 0, SSR: 0 };
  u.resumes = 1e6;
  let sr = 0, ssr = 0;
  for (let i = 0; i < 20_000; i++) {
    const { rarity } = talentById.get(draw(g, u.id, 1)[0]!.id)!;
    got[rarity]++;
    sr = rarity === 'R' ? sr + 1 : 0;
    ssr = rarity === 'SSR' ? 0 : ssr + 1;
    assert.ok(sr < GACHA.srPity && ssr < GACHA.ssrPity);
  }
  assert.ok(got.SSR / 20_000 > RARITY.SSR.rate && got.SSR / 20_000 < RARITY.SSR.rate + 0.015, `傳說 ${got.SSR / 20_000}`);
  assert.ok(got.SR / 20_000 > RARITY.SR.rate - 0.01 && got.SR / 20_000 < RARITY.SR.rate + 0.03, `史詩 ${got.SR / 20_000}`);
  assert.ok(Math.abs(RARITY.R.rate + RARITY.SR.rate + RARITY.SSR.rate - 1) < 1e-9);
});

test('徵才券不夠不能抽；重複會升星，滿星退券', () => {
  const g = world(), u = g.addUser('甲');
  assert.equal(u.resumes, GACHA.start);
  for (const bad of [0, 2, -1, '10', null]) throws(() => draw(g, u.id, bad), /一次只能抽/);
  draw(g, u.id, 10);
  const spare = u.resumes;
  if (spare < 10) throws(() => draw(g, u.id, 10), /徵才券不夠/);
  assert.equal(Object.keys(u.talents).length, 0); assert.ok(u.leads.length > 0, '抽到的只是履歷，要談成才會來');
  const c = g.found(u.id, '小店', 'food'); c.floors = 9; u.resumes = 5000;
  for (let i = 0; i < 400; i++) { draw(g, u.id, 10); if (u.leads.length) signMany(g, u.id, u.leads.map((l) => l.talent)); }
  assert.equal(Object.keys(u.talents).length, TALENTS.length);
  assert.ok(Object.values(u.talents).every((x) => x <= GACHA.maxStar));
  const before = u.resumes;
  for (let i = 0; i < 100; i++) draw(g, u.id, 10);
  assert.ok(u.resumes < before - 400, `全部滿星後抽 1000 次，履歷只少了 ${before - u.resumes}`);
});

test('人才派駐占座位、提升獲利；倒閉後史詩傳說回到市場，星等還記得', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food');
  throws(() => g.assign(u.id, 'jobs'), /不在你手上/);
  throws(() => g.assign(u.id, 'constructor'), /不在你手上/);
  u.talents = { jobs: 1, million: 2, cat: 1, engineer: 1, night: 1, monk: 1 };
  const before = g.rate(c);
  for (const id of ['jobs', 'million', 'cat', 'engineer', 'night']) g.assign(u.id, id);
  throws(() => g.assign(u.id, 'jobs'), /已經在公司/);
  throws(() => g.assign(u.id, 'monk'), /座位滿了/);
  assert.equal(headcount(c), 6);
  assert.ok(g.rate(c) > before * 2, `${before} → ${g.rate(c)}`);
  g.recall(u.id, 'night');
  throws(() => g.recall(u.id, 'night'), /不在公司/);
  ruin(g, u.id, c);
  assert.equal(c.team.length, 4, '賭輸時離職的是一般員工');
  u.cash = 0;
  c.pending = 0;
  c.lastCollect = g.meta.now;
  c.treasury = -1e9;
  g.advance(c.debtUntil + 1000);
  assert.equal(c.status, 'retired');
  assert.equal(u.talents.jobs, 1, '星等留在收藏');
  assert.ok(u.away.includes('jobs') && u.away.includes('million') && !u.away.includes('night'), '沒在公司的人不受影響');
});

test('貓主任會在累積滿時自動收成', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food');
  u.talents = { cat: 1 };
  g.assign(u.id, 'cat');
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

test('每日任務給履歷、隔天重置；成就只給一次', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food'), npcId = npc(g).id;
  g.inject(u.id, 50_000);
  const start = u.resumes;
  g.hire(u.id, 'rd');
  assert.ok(u.goals.includes('hire1'));
  g.hire(u.id, 'rd');
  assert.equal(u.goals.filter((x) => x === 'hire1').length, 1);
  g.trade(u.id, npcId, 'buy', 1);
  g.trade(u.id, npcId, 'sell', 1);
  g.train(u.id, 'rd');
  g.decide(u.id, offerOf(g, c, 'safe'));
  for (let i = 0; i < 2; i++) { g.advance(g.meta.now + HOUR); g.collect(u.id); }
  u.resumes = Math.max(1, u.resumes);
  draw(g, u.id, 1);
  assert.ok(g.tasks(u).list.every((x) => x.now === x.goal) && g.tasks(u).bonus);
  assert.ok(u.resumes > start + 3);
  g.advance(g.meta.now + DAY);
  assert.ok(g.tasks(u).list.every((x) => x.now === 0));
});

test('用公司現金買履歷：越買越貴、每天有上限', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '阿金工坊', 'food');
  c.treasury = 1e6;
  let last = 0;
  for (let i = 0; i < GACHA.buyPerDay; i++) { const { cost } = g.buyResume(u.id); assert.ok(cost > last); last = cost; }
  throws(() => g.buyResume(u.id), /明天再來/);
  g.advance(g.meta.now + DAY);
  g.buyResume(u.id);
});

test('已實現損益：買賣、收購、倒閉都算進去；分紅另計', () => {
  const g = world(), u = g.addUser('甲'), c = npc(g);
  g.trade(u.id, c.id, 'buy', 40);
  const cost = g.holding(u.id, c.id).cost;
  const s = g.trade(u.id, c.id, 'sell', 10);
  assert.ok(Math.abs(u.realized - (s.total - cost / 4)) < 0.02);
  assert.equal(s.profit, u.realized);
  assert.ok(s.profit < 0, '馬上賣會賠手續費與滑價');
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
  const r = g.spawnSwan();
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

test('一鍵請人才上班：強的優先、不超過座位、不會重複', () => {
  const g = world(), u = g.addUser('甲');
  u.talents = { ontime: 1, jobs: 1, million: 1, monk: 1, cat: 1, night: 1, phone: 1 };
  const all = Object.keys(u.talents);
  throws(() => g.assignMany(u.id, all), /還沒有公司/);
  const c = g.found(u.id, '阿金工坊', 'food');
  for (const bad of [null, 'jobs', ['constructor'], ['einstein'], [1]]) throws(() => g.assignMany(u.id, bad), /不在你手上/);
  const r = g.assignMany(u.id, [...all, ...all.slice(0, 2)]);
  assert.equal(r.joined.length, 5);
  assert.equal(r.waiting, 2);
  assert.equal(r.joined[0], 'jobs');
  assert.ok(['million', 'cat', 'night'].every((x) => r.joined.includes(x)));
  assert.equal(headcount(c), seats(c.floors));
  throws(() => g.assignMany(u.id, ['jobs']), /已經在公司/);
  throws(() => g.assignMany(u.id, all), /座位滿了/);
});

test('每個人的薪水加起來就是公司的薪水支出；人才照合約，薪資水準只影響一般員工', () => {
  const c = newStaffing();
  assert.equal(personPay(c, 'sales'), 4);
  assert.equal(talentPay({ id: 'jobs', star: 1 }), 14);
  c.dept.sales = { n: 3, lv: 4 }; c.dept.rd = { n: 2, lv: 2 }; c.wage = 1;
  c.team = [{ id: 'jobs', star: 2, pay: 40 }, { id: 'beethoven', star: 1 }, { id: 'million', star: 1 }];
  assert.ok(Math.abs(payroll(c) - (3 * 14.5 + 2 * 11.5 + 40 + 14 + 8) * 0.65) < 1e-9); // 貝多煩讓總薪水少 35%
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
  g.hire(u.id, 'rd'); g.train(u.id, 'sales'); g.build(u.id); g.move(u.id, 1, 'hr'); g.buyResume(u.id);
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

test('上市公司補款會照市價換成老闆的新股', () => {
  const g = world(), u = g.addUser('老闆'), c = g.found(u.id, '大店', 'food');
  c.floors = 5; g.ipo(u.id, 0.2); c.treasury = 0;
  const mine = c.founderShares, all = c.shares;
  g.hire(u.id, 'sales', true);
  assert.ok(c.founderShares > mine); assert.equal(c.founderShares - mine, c.shares - all); assert.ok(c.treasury >= 0);
});

test('新手教學：照實際做過的事打勾，全部做完才有獎勵而且只發一次', () => {
  const g = world(), u = g.addUser('新手');
  assert.deepEqual(g.guide(u), []);
  const c = g.found(u.id, '小店', 'food'); g.hire(u.id, 'sales', true);
  assert.deepEqual(g.guide(u), ['found', 'hire']);
  draw(g, u.id, 10); const best = worthSigning(g, u, c).map((m) => m.id); assert.ok(best.length > 0); assert.ok(!g.guide(u)!.includes('team')); signMany(g, u.id, best); assert.ok(g.guide(u)!.includes('team'));
  c.team = []; while (headcount(c) < seats(c.floors)) g.hire(u.id, 'sales', true);
  assert.ok(g.guide(u)!.includes('team'), '沒有座位時不會卡住');
  c.pending = 100; g.collect(u.id); g.build(u.id, true);
  assert.ok(!g.guide(u)!.includes('trade'));
  g.trade(u.id, g.active().find((x) => x.status === 'listed')!.id, 'buy', 1);
  assert.deepEqual(g.guide(u), [...GUIDE]);
  const n = u.resumes;
  assert.equal(g.endGuide(u.id).reward, GUIDE_REWARD); assert.equal(g.endGuide(u.id).reward, 0);
  assert.equal(u.resumes, n + GUIDE_REWARD); assert.equal(g.guide(u), null);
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
  // 財務和人資人才不會多賺錢，不主動推薦
  assert.deepEqual(worthHiring(c, all.filter((m) => talentById.get(m.id)!.dept === 'hr' && talentById.get(m.id)!.skill.kind === 'hire'), 4), []);
  // 不會重複，也不會改到傳進來的清單
  const many = worthHiring({ ...c, floors: 10 }, all, 20); assert.equal(new Set(many.map((m) => m.id)).size, many.length); assert.equal(all.length, TALENTS.length);
});

test('已實現損益只算真的進口袋的錢；投入公司、開業與股價漲跌都不算', () => {
  const g = world(), u = g.addUser('甲');
  const settled = () => u.cash + [...(g.holdings.get(u.id)?.values() ?? [])].reduce((n, h) => n + h.cost, 0) + g.studiosOf(u.id).reduce((n, c) => n + c.book, 0) - u.capital, near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1, `${what}：${a} ≠ ${b}`);
  const c = g.found(u.id, '小店', 'food'); near(settled(), 0, '開業');
  g.inject(u.id, 20_000); g.hire(u.id, 'sales'); g.train(u.id, 'sales'); near(settled(), 0, '投入現金與升級');
  c.pending = 1000; const got = g.collect(u.id).income; near(settled(), got, '收成只算分給老闆的');
  const x = npc(g); g.trade(u.id, x.id, 'buy', 50); near(settled(), got, '買股票還沒賣');
  x.lp += 0.5; near(settled(), got, '股價漲了也不算');
  const profit = g.trade(u.id, x.id, 'sell', 50).profit; assert.ok(profit > 0); near(settled(), got + profit, '賣掉才算');
  // 套現：賣掉的那一部分才算實現
  c.floors = 5; g.ipo(u.id, 0.2); near(settled(), got + profit, '上市不算');
  const before = c.book, n = c.founderShares; c.cashAt = c.dealAt = -1e15; const cash = cashOut(g, u.id, 0.1).got;
  near(settled(), got + profit + cash - (before - c.book), '套現'); near(c.book / before, c.founderShares / n, '成本等比例減少');
});
