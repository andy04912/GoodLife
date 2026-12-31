// 小動作：六招的效果、費用、限制，以及被打的人怎麼擋。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TRICK, TRICKS, TRICK_IDS, trickCost, type TrickId } from '../shared/arena.ts';
import { DAY, HOUR } from '../shared/economy.ts';
import { GOALS } from '../shared/goals.ts';
import { TROUBLE } from '../shared/trouble.ts';
import { comboFor, hurt } from '../server/delist.ts';
import { Game, GameError, companyDefaults, makeRng, type Company, type User } from '../server/game.ts';
import * as pol from '../server/politics.ts';
import { openShort } from '../server/short.ts';
import { darkFor, fixPower, huntMole, matchWar, playTrick, plotView, tricksView } from '../server/tricks.ts';

const throws = (fn: () => unknown, msg: RegExp) => assert.throws(fn, (e) => e instanceof GameError && msg.test(e.message));
function world(seed = 1) { const g = new Game(makeRng(seed)); g.seed(Date.UTC(2026, 11, 23, 4), 2 * HOUR); g.meta.nextSwan = g.meta.nextCrisis = Infinity; return g; }
function boss(g: Game, name: string, industry: 'food' | 'tech' = 'food') {
  const u = g.addUser(name), c = g.found(u.id, `${name}公司`, industry);
  c.floors = 6;
  for (let i = 0; i < 20; i++) c.people.push({ id: c.nextPerson++, d: i % 3 ? 'sales' : 'rd' });
  g.recount(c); c.ema = g.steady(c); g.ipo(u.id, 0.2);
  c.listedAt -= 30 * DAY; c.lastRaise = 0; c.nextTrouble = c.nextOffer = Infinity;
  u.cash = 5e6; u.goals = GOALS.map((x) => x.id);
  return { u, c };
}
function rig<T>(g: Game, v: number, fn: () => T): T { const old = g.rng.uniform; g.rng.uniform = () => v; try { return fn(); } finally { g.rng.uniform = old; } }
const pair = (seed = 1, industry: 'food' | 'tech' = 'food') => { const g = world(seed); return { g, a: boss(g, '甲'), v: boss(g, '苦主', industry) }; };
/** 用一招；lucky：沒有被抓到。 */
const play = (g: Game, u: User, c: Company, id: TrickId, lucky = true) => rig(g, lucky ? 0.99 : 0, () => playTrick(g, u.id, c.id, id, undefined));

test('每一招都從個人現金付，錢直接消失，對方的現金不會變多', () => {
  for (const id of TRICK_IDS) {
    const { g, a, v } = pair(), had = { a: a.u.cash, v: v.u.cash, t: v.c.treasury, home: a.c.treasury }, { cost } = tricksView(g, a.u, v.c)!.list[id];
    play(g, a.u, v.c, id);
    assert.equal(a.u.cash, Math.round((had.a - cost) * 100) / 100, id); assert.equal(v.u.cash, had.v); assert.equal(v.c.treasury, had.t); assert.equal(a.c.treasury, had.home);
    assert.equal(v.c.trust, 100 - TRICKS[id].hit); assert.equal(g.dirty.ledger.at(-1)!.kind, 'trick');
  }
});
test('看得到的價錢變了就不扣錢，請玩家再確認', () => {
  const { g, a, v } = pair(), had = a.u.cash;
  throws(() => playTrick(g, a.u.id, v.c.id, 'plug', 1), /費用變成/); throws(() => playTrick(g, a.u.id, v.c.id, 'toString', 1), /沒有這一招/); assert.equal(a.u.cash, had);
});
test('不能打自己、盟友、沒上市、剛上市、被全城聲援的公司', () => {
  const { g, a, v } = pair(); a.u.cash = 5e8;
  throws(() => playTrick(g, a.u.id, a.c.id, 'karen', undefined), /其他玩家/);
  throws(() => playTrick(g, a.u.id, [...g.companies.values()].find((c) => c.kind === 'npc')!.id, 'karen', undefined), /其他玩家/);
  v.c.fansUntil = g.meta.now + HOUR; throws(() => playTrick(g, a.u.id, v.c.id, 'karen', undefined), /聲援/); v.c.fansUntil = 0;
  g.meta.pacts.push({ a: a.c.id, b: v.c.id, at: g.meta.now, ok: true, by: a.c.id }); throws(() => playTrick(g, a.u.id, v.c.id, 'karen', undefined), /盟友/); g.meta.pacts = [];
  const t = v.c.listedAt; v.c.listedAt = g.meta.now; throws(() => playTrick(g, a.u.id, v.c.id, 'karen', undefined), /剛上市/); v.c.listedAt = t;
  v.c.status = 'private'; throws(() => playTrick(g, a.u.id, v.c.id, 'karen', undefined), /還沒上市/); assert.equal(tricksView(g, a.u, v.c), null);
});
test('派奧客：對方馬上多一個狀況，原本排好的不變；沒被認出來就不寫是誰', () => {
  const { g, a, v } = pair(); v.c.nextTrouble = g.meta.now + 3 * HOUR; const next = v.c.nextTrouble;
  play(g, a.u, v.c, 'karen'); assert.ok(v.c.trouble); assert.equal(v.c.nextTrouble, next);
  const said = () => g.dirty.logs.filter((l) => l.userId === v.u.id).map((l) => l.text).join(); assert.doesNotMatch(said(), /甲/);
  throws(() => playTrick(g, a.u.id, v.c.id, 'karen', undefined), /已經有狀況/);
  v.c.trouble = null; play(g, a.u, v.c, 'karen', false); assert.match(said(), /是甲派來/);
});
test('喝通宵與負評：一天內對同一家再用會變貴，隔天恢復原價；沒有冷卻時間', () => {
  const { g, a, v } = pair(), cost = () => tricksView(g, a.u, v.c)!.list, first = cost().booze.cost;
  v.c.tired = 20; v.c.brand = 60; play(g, a.u, v.c, 'booze'); assert.equal(v.c.tired, 20 + TRICK.tired); assert.ok(Math.abs(cost().booze.cost / first - TRICK.again) < 0.01);
  play(g, a.u, v.c, 'booze'); play(g, a.u, v.c, 'booze'); assert.equal(v.c.tired, 95); throws(() => playTrick(g, a.u.id, v.c.id, 'booze', undefined), /累壞/);
  play(g, a.u, v.c, 'stars'); assert.equal(v.c.brand, 60 - TRICK.brand);
  const brand = a.c.brand; play(g, a.u, v.c, 'stars', false); assert.equal(a.c.brand, brand - TRICK.shame); assert.match(g.dirty.events.at(-1)!.text, /甲/);
  g.meta.now += DAY; assert.ok(cost().booze.ok === false || cost().booze.cost <= first * 1.01);
});
test('削價大戰：要同產業；對方與自己都少賺；跟進降價後換發動的人扣更多', () => {
  const x = pair(1, 'tech'); throws(() => playTrick(x.g, x.a.u.id, x.v.c.id, 'war', undefined), /同產業/);
  const { g, a, v } = pair(), pct = (c: Company, name: string) => c.buffs.find((b) => b.name === name)?.pct;
  play(g, a.u, v.c, 'war'); const cut = v.c.plot.war!.cut; assert.ok(cut > TRICK.met && cut <= TRICK.warCut);
  assert.equal(pct(v.c, '被削價搶客'), -cut); assert.equal(pct(a.c, '削價大戰'), -TRICK.warOwn);
  throws(() => playTrick(g, a.u.id, v.c.id, 'war', undefined), /正在打/); throws(() => playTrick(g, v.u.id, a.c.id, 'war', undefined), /正在被/);
  const until = v.c.buffs.find((b) => b.name === '被削價搶客')!.until; matchWar(g, v.u.id);
  assert.equal(pct(v.c, '被削價搶客'), -TRICK.met); assert.equal(pct(a.c, '削價大戰'), -TRICK.metOwn); assert.ok(Math.abs(v.c.buffs.at(-1)!.until - until) < 1000, '結束時間不變');
  throws(() => matchWar(g, v.u.id), /已經跟進/); g.advance(g.meta.now + 13 * HOUR); assert.equal(v.c.plot.war, null); throws(() => matchWar(g, v.u.id), /結束/);
});
test('臥底：打掉的市場信心變多、看得到內部；抓到後失效，派的人形象扣分', () => {
  const { g, a, v } = pair(); play(g, a.u, v.c, 'mole'); assert.equal(v.c.trust, 100);
  assert.ok(comboFor(g, v.c, a.u.id).mole); assert.equal(tricksView(g, a.u, v.c)!.inside!.treasury, v.c.treasury); assert.equal(tricksView(g, a.u, v.c)!.inside!.shieldUntil, 0);
  hurt(g, v.c, a.u.id, 8, 'ad'); assert.equal(v.c.trust, 100 - 8 * (1 + TRICK.moleHit));
  v.c.treasury = 1e6; assert.equal(rig(g, 0.99, () => huntMole(g, v.u.id)).found, null); assert.equal(v.c.plot.moles.length, 1);
  const brand = a.c.brand; assert.equal(rig(g, 0, () => huntMole(g, v.u.id)).found, '甲'); assert.equal(a.c.brand, brand - TRICK.shame); assert.equal(plotView(g, v.c).moles, null); assert.equal(tricksView(g, a.u, v.c)!.inside, null);
  throws(() => playTrick(g, a.u.id, v.c.id, 'mole', undefined), /一天只能/); throws(() => huntMole(g, v.u.id), /沒有可疑/);
  throws(() => openShort(g, a.u.id, v.c.id, 1), /剛對這家公司出手/);
});
test('拉電源：停工的時間沒有收入，不多不少；租發電機馬上復工；一天一次', () => {
  const one = pair(5), two = pair(5);
  for (const w of [one, two]) { w.v.c.pending = 0; w.v.c.lastCollect = w.g.meta.now; }
  play(one.g, one.a.u, one.v.c, 'plug'); assert.equal(darkFor(one.v.c, one.g.meta.now, one.g.meta.now + DAY), TRICK.plugMs);
  const rate = one.g.rate(one.v.c); one.g.advance(one.g.meta.now + HOUR); assert.equal(one.v.c.pending, 0);
  one.g.advance(one.g.meta.now + 2 * HOUR); assert.ok(one.v.c.pending > 0 && one.v.c.pending < rate * 1.6); assert.equal(one.v.c.plot.dark, null);
  throws(() => playTrick(one.g, one.a.u.id, one.v.c.id, 'plug', undefined), /停過電/); const b = boss(one.g, '丙'); throws(() => playTrick(one.g, one.a.u.id, b.c.id, 'plug', undefined), /你今天已經/);
  play(two.g, two.a.u, two.v.c, 'plug'); const full = plotView(two.g, two.v.c).dark!.fix; two.g.advance(two.g.meta.now + HOUR); const half = plotView(two.g, two.v.c).dark!.fix; assert.ok(half < full * 0.7);
  two.v.c.treasury = 1e6; fixPower(two.g, two.v.u.id); assert.equal(two.v.c.treasury, 1e6 - half); two.g.advance(two.g.meta.now + HOUR); assert.ok(two.v.c.pending > 0); throws(() => fixPower(two.g, two.v.u.id), /電已經來/);
});
test('費用看兩家公司的規模；舊存檔讀進來沒有任何小動作；換老闆後清空', () => {
  assert.ok(trickCost('karen', 1e7, 1e7) > trickCost('karen', 1e5, 1e7)); assert.equal(trickCost('karen', 1, 1), TRICKS.karen.min);
  assert.deepEqual(companyDefaults({ id: 1, name: '老店', industry: 'food' }).plot, { war: null, dark: null, moles: [], log: [] });
  const { g, a, v } = pair(); play(g, a.u, v.c, 'mole'); play(g, a.u, v.c, 'plug'); g.goBust(v.c, '{c}倒了'); assert.equal(v.c.plot.moles.length, 0); assert.equal(v.c.plot.dark, null);
});
test('派奧客沒處理會被罰，但公司現金不會變負的，只靠罰款不會倒', () => {
  const { g, a, v } = pair(); v.c.treasury = 10; play(g, a.u, v.c, 'karen'); g.user(v.u.id).seen.t = g.meta.now; g.advance(g.meta.now + TROUBLE.waitMs + HOUR);
  assert.equal(v.c.trouble, null); assert.ok(v.c.treasury >= 0); assert.equal(v.c.status, 'listed'); assert.ok(pol.cap(g, v.c) > 0);
});
