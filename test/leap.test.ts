// 玩家公司的股價：突破才漲，太久沒突破會跌。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BANK, BUYBACK, CASHOUT, DEAL } from '../shared/arena.ts';
import { DAY, HOUR } from '../shared/economy.ts';
import { delist } from '../server/delist.ts';
import { Game, companyDefaults, makeRng, type Company } from '../server/game.ts';
import { LEAP, faith, leapStep } from '../server/leap.ts';
import * as money from '../server/money.ts';

const near = (a: number, b: number, by = 0.01, what = '') => assert.ok(Math.abs(a / b - 1) < by, `${what} ${a} ≠ ${b}`);
function firm(name = '甲', g = new Game(makeRng(1))) {
  if (!g.companies.size) g.seed(Date.UTC(2027, 0, 1), 2 * HOUR);
  const u = g.addUser(name), c = g.found(u.id, `${name}公司`, 'food'); c.floors = 6;
  for (let i = 0; i < 20; i++) c.people.push({ id: c.nextPerson++, d: i % 3 ? 'sales' : 'rd' });
  g.recount(c); c.ema = g.steady(c); g.ipo(u.id, 0.3); c.listedAt -= 30 * DAY; c.lastRaise = 0; u.cash = 1e8; leapStep(g, c);
  return { g, u, c };
}
/** 投資人只相信 k 成，股價也跟著設好。 */
const doubt = (g: Game, c: Company, k: number) => { const x = c.leap!; x.seen = x.top = x.core * k; x.need = Infinity; x.rest = Infinity; c.lp = c.mean = Math.log(g.fairValue(c) / c.shares); c.peak = { v: c.mean, t: g.meta.now }; };
const look = (g: Game, c: Company, ms: number = LEAP.lookMs) => { c.leap!.at = g.meta.now - ms; return leapStep(g, c); };
const leaps = (g: Game) => g.dirty.events.filter((e) => e.kind === 'leap');

test('舊存檔的上市公司從現在的股價開始記，不會突然跳；電腦公司和沒上市的不受影響', () => {
  const { g, c } = firm(), value = g.fairValue(c);
  assert.equal(companyDefaults(c).leap, null); c.leap = null; assert.equal(g.fairValue(c), value); assert.equal(leapStep(g, c), 0); assert.equal(faith(c), 1); near(g.fairValue(c), value, 1e-9);
  const npc = g.active().find((x) => x.kind === 'npc')!, solo = g.found(g.addUser('乙').id, '小店', 'food'); g.advance(g.meta.now + HOUR);
  assert.equal(npc.leap, null); assert.equal(solo.leap, null); assert.equal(g.fairValue(solo), g.rawValue(solo));
});

test('公司變好但還沒突破，股價不動；突破時一次漲 15～40%，之後不會再慢慢補漲', () => {
  const { g, c } = firm(), x = c.leap!; x.need = 2; x.rest = Infinity;
  for (let i = 0; i < 8; i++) c.people.push({ id: c.nextPerson++, d: 'sales' }); g.recount(c);
  const old = g.fairValue({ ...c, ema: c.ema }), now = g.steady(c); c.ema = now; x.core *= now / (now / 1.3); const k = faith(c); assert.ok(k < 1 && k > 0.7); assert.equal(look(g, c), 0); assert.ok(old > 0);
  x.need = 0; const before = g.fairValue(c), best = x.best, move = look(g, c); near(Math.log(g.fairValue(c) / before), move, 1e-6);
  assert.ok(move > 0 && Math.exp(move) - 1 <= LEAP.up[1]); assert.ok(x.seen <= x.core); assert.ok(x.best !== best && x.need >= 1); assert.equal(leaps(g).length, 1); assert.equal(leaps(g)[0]!.tone, 'up');
  assert.ok(g.dirty.logs.some((l) => l.userId === c.ownerId && /獲利大突破/.test(l.text)));
  const { g: g2, c: c2 } = firm('丙'); doubt(g2, c2, 0.3); c2.leap!.need = 0; const d = Math.exp(look(g2, c2)) - 1; assert.ok(d >= LEAP.up[0] - 1e-6 && d <= LEAP.up[1] + 1e-6, `${d}`);
});

test('把人才調走再調回來不算突破', () => {
  const { g, c } = firm(), x = c.leap!; x.need = 1.05; x.rest = Infinity; const people = c.people;
  for (const list of [people.slice(0, 5), people]) { c.people = list; g.recount(c); for (let i = 0; i < 40; i++) look(g, c, HOUR); }
  assert.equal(leaps(g).length, 0);
});

test('太久沒突破會跌，最多比上次突破低三成；突破後一段時間內不會', () => {
  const { g, c } = firm(); doubt(g, c, 0.5); const x = c.leap!; x.last = g.meta.now; x.rest = 12 * HOUR;
  assert.equal(look(g, c, 20 * HOUR), 0, '剛突破'); x.last -= 13 * HOUR; const top = x.top;
  const first = look(g, c, 400 * HOUR); assert.ok(first < 0 && Math.exp(first) - 1 >= -LEAP.down[1] - 1e-9); assert.match(leaps(g)[0]!.text, /失望/);
  for (let i = 0; i < 40; i++) look(g, c, 400 * HOUR); near(x.seen, top * LEAP.floor, 1e-9); assert.equal(look(g, c, 400 * HOUR), 0, '到底了就不再跌');
});

test('外面股東的分紅照股價反映的比例，差額留在公司；老闆的照舊', () => {
  const take = (k: number) => { const { g, c, u } = firm(), v = g.addUser('股東'); doubt(g, c, k); g.setHolding(v.id, c.id, 100, 0); c.pending = 10_000; c.treasury = 0; const cash = v.cash, r = g.collect(u.id); return { out: v.cash - cash, own: r.income, kept: c.treasury, part: g.float(c) / c.shares }; };
  const all = take(1), half = take(0.5); near(half.out, all.out * 0.5, 0.02); assert.equal(half.own, all.own); near(half.kept - all.kept, 3000 * all.part * 0.5, 0.01);
});

test('買賣整間公司、搶經營權、買回股票、催收照真正的價值；創投、套現、借款額度照股價', () => {
  const { g, c, u } = firm(), all = () => ({ deal: money.dealPrice(g, c), bill: money.billing(g, c), claim: money.claimPrice(g, c), back: money.backPrice(g, c), call: money.callLine(g, c), fund: money.salePrice(g, c), cap: money.creditCap(g, c) });
  doubt(g, c, 1); const a = all(); doubt(g, c, 0.25); const b = all();
  for (const k of ['deal', 'bill', 'claim', 'back', 'call'] as const) near(b[k], a[k], 0.02, k);
  for (const k of ['fund', 'cap'] as const) near(b[k], a[k] * 0.25, 0.02, k);
  assert.ok(b.back >= (g.trueValue(c) / c.shares) * (1 + BUYBACK.premium) - 0.02);
  const buyer = g.addUser('買家'); buyer.cash = 1e8; g.at(c.id, () => money.setForSale(g, u.id, true)); const cash = u.cash; near(money.buyCompany(g, buyer.id, c.id).price, b.deal, 1e-6); near(u.cash - cash, b.deal * (1 - DEAL.tax), 1e-6);
  const s = firm('丁', g); doubt(g, s.c, 0.25); const price = money.ownerPrice(g, s.c), had = s.u.cash, n = Math.ceil(s.c.shares * CASHOUT.min); money.cashOut(g, s.u.id, null, n); near(s.u.cash - had, n * price * (1 - CASHOUT.tax), 1e-4);
});

test('借到滿之後股價一直失望，也不會因此被催收', () => {
  const { g, c, u } = firm(); c.autoPay = false; money.borrow(g, u.id, Math.floor(money.creditLeft(g, c))); doubt(g, c, LEAP.floor); assert.ok(c.loan > 0 && money.debtRatio(g, c) < BANK.callAt); doubt(g, c, 0.1); assert.ok(money.debtRatio(g, c) < BANK.callAt);
});

test('投入現金和增資一塊錢算一塊錢；重新上市接著原本的記', () => {
  const { g, c, u } = firm(); doubt(g, c, 0.25); let value = g.fairValue(c); g.inject(u.id, 50_000); near(g.fairValue(c), value + 50_000, 1e-6);
  value = g.fairValue(c); c.lp = c.mean = Math.log(value / c.shares); const each = value / c.shares, { raised } = g.raise(u.id, 0.25); near(g.fairValue(c), value + raised, 1e-6); near(g.fairValue(c) / c.shares, each, 0.02);
  const k = faith(c); delist(g, c); assert.ok(faith(c) === k && g.fairValue(c) < g.trueValue(c)); c.wind = null; c.relistAt = 0; const seen = g.fairValue(c); g.ipo(u.id, 0.2); near(g.price(c) * c.founderShares, seen, 0.001); assert.ok(faith(c) < 0.9);
  const f = firm('戊', g); doubt(g, f.c, 0.25); const worth = g.fairValue(f.c); money.sellToFund(g, f.u.id); assert.equal(f.c.leap, null); assert.ok(g.fairValue(f.c) <= worth * 1.01, '創投接手後股價不會跳回真正的價值');
});
