// 揪團抵制、放空報告、營收被打股價跟著跌，以及玩家公司的做空規則。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GANG } from '../shared/arena.ts';
import { DAY, HOUR } from '../shared/economy.ts';
import { GOALS } from '../shared/goals.ts';
import { delist } from '../server/delist.ts';
import { Game, GameError, broken, companyDefaults, makeRng, type Company, type User } from '../server/game.ts';
import { boycott, coupon, gangView, guardView, newGang, openBooks, publish, rumor } from '../server/gang.ts';
import * as pol from '../server/politics.ts';
import { coverShort, openShort, shortView } from '../server/short.ts';

const throws = (fn: () => unknown, msg: RegExp) => assert.throws(fn, (e) => e instanceof GameError && msg.test(e.message));
function boss(g: Game, name: string) {
  const u = g.addUser(name), c = g.found(u.id, `${name}公司`, 'food');
  c.floors = 6;
  for (let i = 0; i < 20; i++) c.people.push({ id: c.nextPerson++, d: i % 3 ? 'sales' : 'rd' });
  g.recount(c); c.ema = g.steady(c); g.ipo(u.id, 0.2);
  c.listedAt -= 30 * DAY; c.lastRaise = 0; c.nextTrouble = c.nextOffer = Infinity; c.treasury = 20_000; c.ema = g.steady(c); c.lp = c.mean = Math.log(Math.max(1, g.fairValue(c)) / c.shares);
  u.cash = 5e6; u.goals = GOALS.map((x) => x.id);
  return { u, c };
}
/** 苦主和幾個對手；雜訊關掉。 */
function world(n = 1) {
  const g = new Game(makeRng(1)); g.seed(Date.UTC(2026, 11, 23, 4), 2 * HOUR);
  const v = boss(g, '苦主'), foes = Array.from({ length: n }, (_, i) => boss(g, `對手${i}`));
  g.rng = { uniform: () => 0.5, normal: () => 0 }; g.meta.nextSwan = g.meta.nextCrisis = g.meta.nextBull = g.meta.nextMega = Infinity; g.meta.drifts = []; g.meta.hot = [];
  return { g, v, foes, a: foes[0]! };
}
const later = (g: Game, h: number) => g.advance(g.meta.now + h * HOUR, 5 * 60_000);
const bear = (g: Game, u: User, c: Company) => openShort(g, u.id, c.id, Math.ceil(g.float(c) * 0.02));
/** 和沒被打的同一個世界比，股價差幾成。 */
function gap(h: number, hit: (w: ReturnType<typeof world>) => void, n = 1) {
  const price = (go: boolean) => { const w = world(n); if (go) hit(w); later(w.g, h); assert.equal(broken(w.g), null); return w.g.price(w.v.c); };
  return price(true) / price(false) - 1;
}

test('營收被打，股價跟著跌；限時的加分不會推高股價；拿來借錢、賣公司的獲利不受影響', () => {
  const cut = gap(12, ({ g, v }) => g.addBuff(v.c, '測試', -0.25, 12)), small = gap(12, ({ g, v }) => g.addBuff(v.c, '測試', -0.1, 12));
  assert.ok(cut < -0.05 && cut > -0.15, String(cut)); assert.ok(small < 0 && small > cut);
  const { g, v } = world(), had = g.steady(v.c); g.addBuff(v.c, '加分', 0.4, 12); assert.equal(g.outlook(v.c), had); g.addBuff(v.c, '測試', -0.25, 12); assert.equal(g.steady(v.c), had); assert.ok(g.outlook(v.c) < had);
  g.addBuff(v.c, '測試二', -0.9, 12); assert.ok(g.outlook(v.c) > 0, '最多只算四成');
});

test('抵制：最多五人，每人加重，出手的人公開、自己也要付代價，錢直接消失', () => {
  const { g, v, foes } = world(6);
  for (const [i, f] of foes.slice(0, GANG.most).entries()) {
    const had = f.u.cash, { cost } = gangView(g, f.u, v.c)!.join, t = v.c.treasury, r = boycott(g, f.u.id, v.c.id, cost);
    assert.equal(r.n, i + 1); assert.equal(f.u.cash, had - cost); assert.equal(v.c.treasury, t);
    assert.ok(Math.abs(g.factors(v.c).find((x) => x.name === '全城抵制')!.pct + GANG.each * (i + 1)) < 1e-9); assert.ok(g.factors(f.c).some((x) => x.pct === -GANG.own));
  }
  throws(() => boycott(g, foes[5]!.u.id, v.c.id), /已經滿了/); throws(() => boycott(g, foes[0]!.u.id, v.c.id), /已經在抵制/);
  assert.deepEqual(gangView(g, foes[5]!.u, v.c)!.boycott!.who, foes.slice(0, 5).map((f) => f.u.name)); assert.equal(v.c.trust, 100, '不打市場信心');
  later(g, 25); assert.equal(v.c.gang.boycott, null); throws(() => boycott(g, foes[5]!.u.id, v.c.id), /剛被抵制過/);
  later(g, 24); boycott(g, foes[5]!.u.id, v.c.id);
});
test('五個人抵制一天，股價大約少一成多，之後慢慢回來', () => {
  const go = ({ g, v, foes }: ReturnType<typeof world>) => { for (const f of foes) boycott(g, f.u.id, v.c.id); };
  const day = gap(24, go, 5), after = gap(72, go, 5); assert.ok(day < -0.08 && day > -0.2, String(day)); assert.ok(after > -0.04, String(after));
});
test('抵制的限制：盟友、自己、手上有股票、聲援中、價錢變了都不行；加入的人 48 小時內不能買', () => {
  const { g, v, a } = world(); throws(() => boycott(g, v.u.id, v.c.id), /其他玩家/); throws(() => boycott(g, a.u.id, v.c.id, 1), /費用變成/);
  throws(() => boycott(g, a.u.id, [...g.companies.values()].find((c) => c.kind === 'npc')!.id), /其他玩家/);
  v.c.fansUntil = g.meta.now + HOUR; throws(() => boycott(g, a.u.id, v.c.id), /聲援/); v.c.fansUntil = 0;
  g.meta.pacts.push({ a: a.c.id, b: v.c.id, at: g.meta.now, ok: true, by: a.c.id }); throws(() => boycott(g, a.u.id, v.c.id), /盟友/); g.meta.pacts = [];
  g.trade(a.u.id, v.c.id, 'buy', 10); throws(() => boycott(g, a.u.id, v.c.id), /先賣掉/); g.trade(a.u.id, v.c.id, 'sell', 10);
  boycott(g, a.u.id, v.c.id); throws(() => g.trade(a.u.id, v.c.id, 'buy', 10), /48 小時/); throws(() => g.placeOrder(a.u.id, v.c.id, 'buy', 10, 1), /48 小時/); throws(() => bear(g, a.u, v.c), /24 小時內不能做空/);
  later(g, 48.2); g.trade(a.u.id, v.c.id, 'buy', 10);
});
test('折扣券：馬上結束，花公司現金，人少也不會太便宜；參加的人還是要付代價', () => {
  const { g, v, a } = world(), had = v.c.treasury; throws(() => coupon(g, v.u.id), /沒有人在抵制/);
  boycott(g, a.u.id, v.c.id); const { coupon: fee } = guardView(g, v.c); assert.ok(fee >= GANG.couponMin && fee >= Math.floor(g.steady(v.c) * GANG.couponLeast * 24 * GANG.coupon));
  coupon(g, v.u.id); assert.equal(v.c.treasury, had - fee); assert.ok(!v.c.buffs.some((b) => b.name === '全城抵制')); assert.ok(a.c.buffs.some((b) => b.pct === -GANG.own)); assert.equal(guardView(g, v.c).boycott, null);
  throws(() => boycott(g, a.u.id, v.c.id), /剛被抵制過/);
});

test('放空報告：要先做空；沒回應會跌兩次，揭曉前不能回補，結束後慢慢回來', () => {
  const { g, v, a } = world(); throws(() => publish(g, a.u.id, v.c.id), /先做空/);
  bear(g, a.u, v.c); const had = a.u.cash, r = publish(g, a.u.id, v.c.id); assert.equal(a.u.cash, had - r.cost); throws(() => publish(g, a.u.id, v.c.id), /已經有人/);
  throws(() => coverShort(g, a.u.id, v.c.id, 1), /還沒揭曉/); throws(() => bear(g, a.u, v.c), /24 小時內不能做空/);
  later(g, 1); assert.ok(Math.abs(rumor(g, v.c) - Math.log(1 - GANG.first)) < 1e-9);
  later(g, 12); assert.equal(v.c.gang.report!.won, false); assert.ok(Math.abs(rumor(g, v.c) - Math.log((1 - GANG.first) * (1 - GANG.next))) < 1e-9); assert.equal(v.c.trust, 100);
  coverShort(g, a.u.id, v.c.id, a.u.shorts[v.c.id]!.qty); bear(g, boss(g, '路人').u, v.c); later(g, 25); assert.equal(rumor(g, v.c), 0); throws(() => { bear(g, a.u, v.c); publish(g, a.u.id, v.c.id); }, /才能再發/);
  const go = ({ g, v, a }: ReturnType<typeof world>) => { bear(g, a.u, v.c); publish(g, a.u.id, v.c.id); }, hit = gap(13, go), late = gap(72, go); assert.ok(hit < -0.12 && hit > -0.17, String(hit)); assert.ok(late > -0.03, String(late));
});
test('公開帳本：結果等揭曉才決定；拆穿會漲回去、寫的人形象扣分，沒拆穿一樣再跌', () => {
  for (const won of [true, false]) {
    const { g, v, a } = world(); throws(() => openBooks(g, v.u.id), /沒有還沒揭曉/); bear(g, a.u, v.c); publish(g, a.u.id, v.c.id); let brand = 0; const had = v.c.treasury, { cost } = openBooks(g, v.u.id);
    assert.equal(v.c.treasury, had - cost); throws(() => openBooks(g, v.u.id), /已經公開/); assert.equal(gangView(g, a.u, v.c)!.report!.result, null);
    const old = GANG.win; GANG.win = won ? 1 : 0; try { later(g, 11.9); brand = a.c.brand; later(g, 0.6); } finally { GANG.win = old; }
    assert.equal(gangView(g, a.u, v.c)!.report!.result, won ? 'won' : 'lost'); assert.ok(won ? a.c.brand < brand - GANG.shame + 2 : a.c.brand >= brand - 1);
    assert.ok(Math.abs(rumor(g, v.c) - Math.log(won ? 1 + GANG.back : (1 - GANG.first) * (1 - GANG.next))) < 1e-9);
    if (won) { const x = boss(g, '路人'); throws(() => bear(g, x.u, v.c), /好消息撐著/); later(g, 37); assert.equal(v.c.gang.report, null); bear(g, x.u, v.c); }
  }
});
test('做空玩家公司：最近漲很多也可以，買過好消息、報告快揭曉時不行；電腦公司照舊', () => {
  const { g, v, a } = world(), x = boss(g, '路人'); v.c.mean = v.c.lp - 0.5; assert.equal(shortView(g, x.u, v.c).ok, true);
  const n = [...g.companies.values()].find((c) => c.kind === 'npc' && c.status === 'listed')!; n.lendAt = 0; n.mean = n.lp - 0.5; assert.match(shortView(g, x.u, n).why!, /漲太多/);
  bear(g, a.u, v.c); publish(g, a.u.id, v.c.id); assert.equal(shortView(g, x.u, v.c).ok, true); later(g, 9.5); assert.match(shortView(g, x.u, v.c).why!, /快揭曉/); later(g, 3);
  pol.buyAd(g, v.u.id, v.c.id, true, 'front'); assert.match(shortView(g, x.u, v.c).why!, /好消息/); later(g, 37); assert.equal(shortView(g, x.u, v.c).ok, true);
});
test('舊存檔補得上；下市就清掉；沒上市的公司看不到', () => {
  assert.deepEqual(companyDefaults({ id: 1, name: '老店', industry: 'food' }).gang, newGang());
  const { g, v, a } = world(); bear(g, a.u, v.c); publish(g, a.u.id, v.c.id); boycott(g, a.u.id, v.c.id); delist(g, v.c); assert.deepEqual(v.c.gang, newGang()); assert.equal(gangView(g, a.u, v.c), null); guardView(g, v.c);
});
