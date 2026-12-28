// 把對手打到下市、倒閉：市場信心、下市警告、還債、自救與獎勵。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DOOM, MEDIA, blowOf, trustAfter } from '../shared/arena.ts';
import { DAY, HOUR } from '../shared/economy.ts';
import { GOALS } from '../shared/goals.ts';
import { delist, hurt, poached, rally, restore, reward, settleWind } from '../server/delist.ts';
import { Game, GameError, broken, companyDefaults, makeRng, type User } from '../server/game.ts';
import * as money from '../server/money.ts';
import * as pol from '../server/politics.ts';

const throws = (fn: () => unknown, msg: RegExp) => assert.throws(fn, (e) => e instanceof GameError && msg.test(e.message));
function world(seed = 1) { const g = new Game(makeRng(seed)); g.seed(Date.UTC(2026, 11, 23, 4), 2 * HOUR); g.meta.nextSwan = g.meta.nextCrisis = Infinity; return g; }
function boss(g: Game, name: string, { pct = 0.2, cash = 5e6 } = {}) {
  const u = g.addUser(name), c = g.found(u.id, `${name}公司`, 'food');
  c.floors = 6;
  for (let i = 0; i < 20; i++) c.people.push({ id: c.nextPerson++, d: i % 3 ? 'sales' : 'rd' });
  g.recount(c); c.ema = g.steady(c); g.ipo(u.id, pct);
  c.listedAt -= 30 * DAY; c.lastRaise = 0; c.nextTrouble = c.nextOffer = Infinity;
  u.cash = u.purse = cash; u.goals = GOALS.map((x) => x.id);
  return { u, c };
}
function rig<T>(g: Game, values: number[], fn: () => T): T { const old = g.rng.uniform; g.rng.uniform = () => (values.length ? values.shift()! : old()); try { return fn(); } finally { g.rng.uniform = old; } }
const notes = (g: Game, u: User) => g.dirty.logs.filter((l) => l.userId === u.id).map((l) => l.text).join('\n');
const attempt = (fn: () => unknown) => { try { fn(); return true; } catch (e) { if (e instanceof GameError) return false; throw e; } };
const smear = (g: Game, u: User, id: number) => rig(g, [0.5, 0.99], () => pol.buyAd(g, u.id, id, false, 'blitz'));
/** 直接擺成剛下市的樣子。 */
function fallen(seed = 1, opt = {}) { const g = world(seed), v = boss(g, '苦主', opt), a = boss(g, '甲'), b = boss(g, '乙'); v.c.trust = 31; hurt(g, v.c, a.u.id, 20, 'ad'); hurt(g, v.c, b.u.id, 10, 'ad'); delist(g, v.c); return { g, v, a, b }; }

test('壞消息與查稅會打掉市場信心；每人每天有上限，會慢慢恢復', () => {
  const g = world(), v = boss(g, '苦主'), a = boss(g, '甲');
  const r = smear(g, a.u, v.c.id);
  assert.equal(v.c.trust, 100 - DOOM.ad.blitz); assert.match(r.effects.map((x) => x.text).join(), /市場信心剩/);
  for (let i = 0; i < 5; i++) hurt(g, v.c, a.u.id, 20, 'ad');
  assert.ok(Math.abs(v.c.trust - (100 - DOOM.perDay)) < 1e-6, '一個人一天到上限就打不下去');
  const t = v.c.trust; g.advance(g.meta.now + DAY); assert.ok(Math.abs(v.c.trust - trustAfter(t, DAY)) < 0.01);
  a.u.favor = 9; rig(g, [0], () => pol.audit(g, a.u.id, v.c.id)); assert.ok(Math.abs(v.c.trust - (trustAfter(t, DAY) - DOOM.audit * (1 + DOOM.combo))) < 0.01, '第二種手法威力更大');
  assert.deepEqual(hurt(g, v.c, v.u.id, 50, 'ad'), [], '自己打自己不算');
});
test('挖走人才會打掉一點信心；還不能出手的人挖的不算', () => {
  const g = world(), v = boss(g, '苦主'), a = boss(g, '甲'), n = g.addUser('沒公司');
  poached(g, v.c, n.id); assert.equal(v.c.trust, 100);
  poached(g, v.c, a.u.id); assert.equal(v.c.trust, 100 - DOOM.poach);
});
test('搭配越多種手法，威力越大、每天的上限越高；所有人加起來也有上限', () => {
  const none = { mine: 0, all: 0 };
  assert.equal(blowOf({ ...none, used: [] }, 'ad', 10), 10); assert.equal(blowOf({ ...none, used: ['ad'] }, 'ad', 10), 10, '重複同一招不加成也不打折');
  assert.ok(blowOf({ ...none, used: ['ad'] }, 'audit', 10) > 10); assert.ok(blowOf({ ...none, used: ['ad', 'stir'] }, 'audit', 10) > blowOf({ ...none, used: ['ad'] }, 'audit', 10));
  assert.equal(blowOf({ used: ['ad'], mine: DOOM.perDay, all: DOOM.perDay }, 'ad', 10), 0); assert.ok(blowOf({ used: ['ad'], mine: DOOM.perDay, all: DOOM.perDay }, 'stir', 10) > 0);
  assert.equal(blowOf({ used: [], mine: 0, all: DOOM.allDay }, 'ad', 10), 0);
});
test('一個人只靠買壞消息，也能把不上線的老闆打到下市、倒閉', () => {
  const g = world(3), v = boss(g, '苦主'), a = boss(g, '甲'); a.u.cash = a.u.purse = 5e8; let warned = 0;
  for (let h = 0; h < 20 * 24 && v.c.status !== 'retired'; h += 4) { v.c.treasury = Math.min(v.c.treasury, 1000); v.c.pending = 0; attempt(() => pol.buyAd(g, a.u.id, v.c.id, false, 'blitz')); if (v.c.warnUntil) warned ||= h / 24; g.advance(g.meta.now + 4 * HOUR); }
  assert.equal(v.c.status, 'retired'); assert.ok(warned > 4, `一個人一招要花好幾天，這次第 ${warned} 天收到警告`);
});
test('一個晚上再多人打，也不會直接下市；收到警告後有一天可以救', () => {
  const g = world(), v = boss(g, '苦主'), gang = Array.from({ length: 6 }, (_, i) => boss(g, `打手${i}`));
  const night = () => { for (const x of gang) { x.u.favor = 20; attempt(() => pol.audit(g, x.u.id, v.c.id)); attempt(() => smear(g, x.u, v.c.id)); } };
  for (let h = 0; h < 8; h++) { night(); g.advance(g.meta.now + HOUR); }
  assert.equal(v.c.warnUntil, 0); assert.ok(v.c.trust > DOOM.warn);
  const t0 = g.meta.now; while (!v.c.warnUntil) { night(); g.advance(g.meta.now + HOUR); assert.ok(g.meta.now - t0 < 4 * DAY); }
  assert.match(notes(g, v.u), /下市警告/); assert.ok(g.dirty.events.some((e) => /下市警告/.test(e.text)));
  g.advance(v.c.warnUntil - 1000); assert.equal(v.c.status, 'listed'); g.advance(g.meta.now + 2000); assert.equal(v.c.status, 'private'); assert.ok(v.c.wind);
});
test('全城聲援只擋一陣子；收到警告後就沒有人聲援', () => {
  assert.equal(MEDIA.fansMs, 12 * HOUR);
  const g = world(), v = boss(g, '苦主'), gang = ['甲', '乙', '丙'].map((n) => boss(g, n));
  v.c.trust = 35;
  for (const x of gang) attempt(() => smear(g, x.u, v.c.id));
  assert.ok(v.c.warnUntil > 0); assert.equal(v.c.fansUntil, 0);
});
test('記者會、好消息可以解除警告；記者會一天一次，要花公司的錢', () => {
  const g = world(), v = boss(g, '苦主'), a = boss(g, '甲');
  throws(() => rally(g, v.u.id), /已經滿了/);
  v.c.trust = 39; hurt(g, v.c, a.u.id, 10, 'ad'); v.c.trust = 38; assert.ok(v.c.warnUntil); v.c.treasury = 0;
  throws(() => rally(g, v.u.id), /公司現金不夠/); assert.equal(v.c.rallyAt, 0);
  const cash = v.u.cash, w = g.networth(v.u.id); rally(g, v.u.id, true); assert.ok(v.u.cash < cash && g.networth(v.u.id) > w * 0.9); assert.ok(v.c.warnUntil, '還不夠');
  throws(() => rally(g, v.u.id, true), /24 小時內/);
  rig(g, [0.5, 0.99], () => pol.buyAd(g, v.u.id, v.c.id, true, 'front')); assert.equal(v.c.warnUntil, 0); assert.match(notes(g, v.u), /警告解除/);
  g.advance(g.meta.now + 2 * DAY); assert.equal(v.c.status, 'listed');
});
test('下市：股東拿回現價的錢，掛單取消，公司欠一筆債；數字都正常', () => {
  const g = world(), v = boss(g, '苦主', { pct: 0.3 }), a = boss(g, '甲'), inv = g.addUser('股東'); inv.cash = 1e6;
  g.trade(inv.id, v.c.id, 'buy', 50); g.placeOrder(inv.id, v.c.id, 'buy', 5, 1); g.advance(g.meta.now + HOUR);
  const price = Math.min(g.price(v.c), g.average(v.c)), cash = inv.cash + 5 * 1 * 1.003, worth = g.networth(v.u.id), value = g.fairValue(v.c);
  v.c.trust = 31; hurt(g, v.c, a.u.id, 10, 'ad'); delist(g, v.c);
  assert.ok(Math.abs(inv.cash - cash - 50 * price) < 0.1); assert.equal(g.holding(inv.id, v.c.id).qty, 0); assert.equal([...g.orders.values()].filter((o) => o.companyId === v.c.id).length, 0);
  assert.ok(Math.abs(v.c.wind!.owe / Math.max(value, v.c.wind!.value) - 0.3 * DOOM.owe) < 0.01);
  assert.ok(g.networth(v.u.id) <= worth * 1.01, '故意下市不會變有錢'); assert.equal(broken(g), null);
  throws(() => g.ipo(v.u.id, 0.2), /先還清/); throws(() => money.borrow(g, v.u.id, 1000), /銀行不借/); throws(() => g.trade(inv.id, v.c.id, 'buy', 1), /還沒上市/);
  g.advance(g.meta.now + HOUR); assert.equal(broken(g), null);
});
test('還不出錢就倒閉：人才回市場、老闆有保護期、出力的人拿到加成', () => {
  const { g, v, a, b } = fallen(), extra = boss(g, '路人'); v.c.treasury = 0; v.u.cash = 0;
  g.advance(v.c.wind!.until + 1000);
  assert.equal(v.c.status, 'retired'); assert.equal(v.u.busts, 1); assert.ok(g.shielded(v.u)); assert.ok(g.networth(v.u.id) >= 30_000);
  const got = (c: typeof a.c) => c.buffs.find((x) => x.name === '接收倒閉對手的客人')?.pct ?? 0;
  assert.ok(got(a.c) > 0 && got(a.c) <= DOOM.prize && got(b.c) > 0 && got(extra.c) === 0); assert.match(notes(g, a.u), /你有出力/);
  assert.equal(broken(g), null);
});
test('打倒自己開的空殼小號沒有好處', () => {
  const g = world(), v = boss(g, '小號'), a = boss(g, '甲'); hurt(g, v.c, a.u.id, 9, 'ad'); reward(g, v.c, pol.cap(g, a.c) * 0.01);
  assert.ok(!a.c.buffs.some((b) => b.name === '接收倒閉對手的客人'));
});
test('還債期間繼續打，要還的錢會變多；沒有股價也不會壞', () => {
  const { g, v, a } = fallen(), owe = v.c.wind!.owe;
  g.meta.now += DAY; const r = smear(g, a.u, v.c.id); assert.ok(v.c.wind!.owe > owe); assert.doesNotMatch(r.effects.map((x) => x.text).join(), /苦主公司」股價/);
  a.u.favor = 9; const o2 = v.c.wind!.owe; rig(g, [0], () => pol.audit(g, a.u.id, v.c.id)); assert.ok(v.c.wind!.owe > o2);
  throws(() => pol.buyAd(g, a.u.id, v.c.id, true, 'front'), /買好消息沒有用/); throws(() => money.launch(g, a.u.id, v.c.id), GameErrorText);
  g.advance(g.meta.now + 6 * HOUR); assert.equal(broken(g), null);
});
const GameErrorText = /./;
test('還清就活下來，三天後可以重新上市，不會帶著舊的壞消息', () => {
  const { g, v, a } = fallen(); smear(g, a.u, v.c.id); v.c.treasury = 100; v.u.cash = 5000;
  const r = settleWind(g, v.u.id, true); assert.equal(r.paid, 5100); assert.equal(v.u.cash, 0); throws(() => settleWind(g, v.u.id, true), /沒有錢可以還/);
  v.u.cash = 1e8; settleWind(g, v.u.id, true); assert.equal(v.c.wind, null); assert.ok(v.c.treasury < 1);
  throws(() => g.ipo(v.u.id, 0.2), /3 天才能重新上市/); throws(() => pol.buyAd(g, a.u.id, v.c.id, false, 'whisper'), /上市的公司/);
  g.advance(g.meta.now + 3 * DAY); g.ipo(v.u.id, 0.2); assert.equal(v.c.trust, 100); assert.ok(Math.abs(pol.smear(g, v.c)) < 1e-9 && v.c.hype === 0);
  const p = g.price(v.c); g.advance(g.meta.now + HOUR); assert.ok(g.price(v.c) > p * 0.85);
});
test('收成的錢會自動拿去還；公司現金是負的也不會算錯', () => {
  const { g, v } = fallen(), owe = v.c.wind!.owe; v.c.pending = 1000; const before = v.c.treasury; g.collect(v.u.id);
  assert.equal(v.c.wind!.owe, owe - 700); assert.ok(Math.abs(v.c.treasury - before) < 0.02);
  v.c.treasury = -500; v.c.debtUntil = g.meta.now + DAY; v.u.cash = 1e8; settleWind(g, v.u.id, true); assert.equal(v.c.wind, null); assert.ok(v.c.treasury >= 0); assert.equal(v.c.debtUntil, 0);
});
test('有貸款也先還股東，還債期間銀行不催收', () => {
  const g = world(), v = boss(g, '苦主'), a = boss(g, '甲'); v.c.loan = g.fairValue(v.c) * 0.5; v.c.trust = 20; hurt(g, v.c, a.u.id, 1, 'ad'); delist(g, v.c);
  g.advance(g.meta.now + 30 * HOUR); assert.equal(v.c.callUntil, 0); assert.ok(v.c.wind);
});
test('換老闆會重新給信心並取消警告；大戰沒打完不會下市', () => {
  const g = world(), v = boss(g, '苦主', { pct: 0.4 }), a = boss(g, '甲'); v.c.founderShares = Math.floor(v.c.shares * 0.3); g.setHolding(a.u.id, v.c.id, Math.floor(v.c.shares * 0.6), 1);
  v.c.trust = 20; hurt(g, v.c, a.u.id, 1, 'ad'); v.c.warnUntil = g.meta.now + HOUR; money.launch(g, a.u.id, v.c.id);
  g.advance(g.meta.now + 2 * HOUR); assert.equal(v.c.status, 'listed'); g.advance(g.meta.battles[0]!.until + 1000);
  assert.equal(v.c.ownerId, a.u.id); assert.equal(v.c.status, 'listed'); assert.equal(v.c.warnUntil, 0); assert.ok(v.c.trust >= DOOM.fresh);
});
test('沒被打的公司不會掉信心：掛機三週，信心一直是滿的', () => {
  const g = world(5), list = ['甲', '乙', '丙'].map((n) => boss(g, n)); for (const x of list) x.c.nextTrouble = 0;
  g.meta.nextSwan = g.meta.now + DAY; for (let d = 0; d < 21; d++) { g.advance(g.meta.now + DAY, 5 * 60_000); for (const x of list) { assert.equal(x.c.trust, 100); assert.equal(x.c.status, 'listed'); } }
});
test('舊存檔沒有新欄位也讀得到', () => {
  const d = companyDefaults({ id: 1, name: '老店', industry: 'food' }); assert.equal(d.trust, 100); assert.equal(d.wind, null); assert.deepEqual(d.foes, []);
  const g = world(), v = boss(g, '苦主'); restore(g, v.c, 10); assert.equal(v.c.trust, 100);
});
