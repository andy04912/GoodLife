// 人才的新專長：疲勞、形象、忠誠、升星、防挑撥、防信心下跌，以及結合股票、分公司、集團的四種。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copiesOf, boostOf } from '../shared/arena.ts';
import { CAREER, brandGoal, loyaltyGoal, tiredGoal } from '../shared/career.ts';
import { CFG, DAY, HOUR, SHORT, payoutOf } from '../shared/economy.ts';
import { GOALS } from '../shared/goals.ts';
import { SKILL_CAP, TALENTS, skillAll, skillText, type SkillKind } from '../shared/talents.ts';
import { openEmbedded } from '../server/db.ts';
import { hurt } from '../server/delist.ts';
import { Game, broken, makeRng, type Company, type User } from '../server/game.ts';
import * as money from '../server/money.ts';
import * as pros from '../server/pros.ts';
import { openShort, shortFees, shortView } from '../server/short.ts';
import { Store } from '../server/store.ts';

const near = (a: number, b: number, d = 1e-6) => assert.ok(Math.abs(a - b) <= d, `${a} 應該是 ${b}`);
function world(seed = 1) { const g = new Game(makeRng(seed)); g.seed(Date.UTC(2026, 11, 23, 4), 2 * HOUR); g.meta.nextSwan = g.meta.nextCrisis = g.meta.nextMega = Infinity; return g; }
function firm(g: Game, u: User, name: string, listed = true) {
  u.cash = 5e6; const c = g.found(u.id, name, 'food'); c.floors = 8;
  for (let i = 0; i < 20; i++) c.people.push({ id: c.nextPerson++, d: i % 3 ? 'sales' : 'rd' });
  g.recount(c); c.ema = g.steady(c); c.treasury = 1e6; c.nextTrouble = c.nextOffer = Infinity;
  if (listed) { g.at(c.id, () => g.ipo(u.id, 0.3)); c.listedAt -= 30 * DAY; }
  return c;
}
const player = (g: Game, name: string) => { const u = g.addUser(name); u.createdAt -= 30 * DAY; u.goals = GOALS.map((x) => x.id); u.cash = 5e6; return u; };
/** 直接讓這種人才到公司上班。 */
function join(g: Game, c: Company, talent: string) {
  const p = { ...structuredClone(g.meta.pros[0]!), id: ++g.meta.serial, talent, xp: 0, owner: c.ownerId, at: c.id, pay: 40, loy: 60, term: g.meta.now + 7 * DAY, since: g.meta.now - 9 * DAY, contest: null, eye: null, quit: 0, rest: 0, idle: 0, lock: false };
  g.meta.pros.push(p); pros.syncAll(g); return p;
}
const quiet = (g: Game, ms: number) => { const old = g.rng.uniform; g.rng.uniform = () => 0.999; try { g.advance(g.meta.now + ms, 5 * 60_000); } finally { g.rng.uniform = old; } };

test('十種新專長至少有兩種稀有度，越稀有越強；每個部門都有夠多種人才', () => {
  for (const kind of ['tired', 'brand', 'loyal', 'teach', 'calm', 'trust', 'branch', 'group', 'divi', 'borrow'] as SkillKind[]) {
    const list = TALENTS.filter((t) => t.skill.kind === kind); assert.ok(new Set(list.map((t) => t.rarity)).size >= 2, kind);
    const best = (r: string) => Math.max(0, ...list.filter((t) => t.rarity === r).map((t) => t.skill.value)); if (best('SR')) assert.ok(best('SR') > best('R')); if (best('SSR')) assert.ok(best('SSR') > best('SR'));
    for (const t of list) { assert.ok(t.skill.value <= SKILL_CAP[kind]); assert.doesNotMatch(skillText({ id: t.id, star: 3 }), /undefined|NaN/); }
  }
  for (const r of ['R', 'SR']) for (const d of ['sales', 'rd', 'mkt', 'fin', 'hr']) assert.ok(TALENTS.filter((t) => t.rarity === r && t.dept === d).length >= 3, `${r} ${d}`);
});

test('疲勞、形象、忠誠：平常的水準跟著變；疲勞不會低於 0', () => {
  const g = world(), u = player(g, '甲'), c = firm(g, u, '甲公司'), was = { tired: tiredGoal(c), brand: brandGoal({ ...c, listed: true }) };
  join(g, c, 'huatuo'); near(tiredGoal(c), Math.max(0, was.tired - 35)); c.hours = 2; near(tiredGoal(c), 35); c.hours = 3; near(tiredGoal(c), 65); c.hours = 1; join(g, c, 'lunch'); join(g, c, 'supporter'); assert.equal(tiredGoal(c), 0);
  join(g, c, 'publicist'); near(brandGoal({ ...c, listed: true }), was.brand + 10);
  assert.equal(loyaltyGoal(10, 10, 50, 20, 10) - loyaltyGoal(10, 10, 50, 20, 0), 10);
  const a = world(4), b = world(4), end = [a, b].map((x, i) => { const o = player(x, '乙'), k = firm(x, o, '乙公司'), p = join(x, k, 'talker'); if (i) join(x, k, 'guanyu'); quiet(x, 3 * DAY); return p.loy; }); assert.ok(end[1]! > end[0]! + 5, `${end}`);
});

test('升星：同公司其他人才變快，自己教自己沒有用', () => {
  const g = world(), c = firm(g, player(g, '甲'), '甲公司'), teacher = join(g, c, 'confucius'), kid = join(g, c, 'talker'); quiet(g, 10 * HOUR);
  near(teacher.xp, 10, 0.2); near(kid.xp, 18, 0.3);
});

test('防挑撥與市場信心：打到有這種人才的公司，效果變小', () => {
  const run = (guards: string[]) => { const g = world(2), a = player(g, '甲'), b = player(g, '乙'), A = firm(g, a, '甲公司'), B = firm(g, b, '乙公司'); void A; const p = join(g, B, 'talker'); for (const x of guards) join(g, B, x); const old = g.rng.uniform; g.rng.uniform = () => 0.5; const view = pros.proView(g, a, p), hit = pros.stir(g, a.id, p.id).hit; g.rng.uniform = old; B.foes = []; B.trust = 100; hurt(g, B, a.id, 10, 'ad'); return { hit, lost: 100 - B.trust, view }; };
  const plain = run([]), safe = run(['guard', 'spokesman']); near(safe.hit, Math.round(19 * 0.6)); assert.equal(plain.hit, 19); near(safe.lost, plain.lost * 0.75);
  assert.deepEqual(plain.view.stirLoy, CAREER.stir.hit); assert.ok(safe.hit >= safe.view.stirLoy[0] && safe.hit <= safe.view.stirLoy[1]);
});

test('分公司：只加其他間，不加自己；集團：成立集團後每一間都加，也算進公司估值', () => {
  const g = world(), u = player(g, '甲'), a = firm(g, u, '甲公司'), b = firm(g, u, '乙公司'), pct = (c: Company, name: string) => g.factors(c).find((f) => f.name === name)?.pct ?? 0;
  join(g, a, 'zhenghe'); assert.equal(pct(a, '分公司人才'), 0); near(pct(b, '分公司人才'), 0.12);
  join(g, a, 'qinshihuang'); assert.equal(pct(a, '集團人才'), 0, '還沒成立集團');
  u.cash = 1e6; const steady = g.steady(b); money.setGroup(g, u.id, '甲集團', { i: 'cat', c: 0, s: 0 }); near(pct(a, '集團人才'), 0.06); near(pct(b, '集團人才'), 0.06); assert.ok(g.steady(b) > steady);
  for (let i = 0; i < 5; i++) { join(g, a, 'treasurer'); join(g, a, 'architect'); join(g, a, 'expander'); } near(pct(b, '集團人才'), 0.06 + 10 * 0.03); near(pct(b, '分公司人才'), 0.12 + 5 * 0.06); // 沒有上限，請到多少算多少
  const f = { name: '', lasting: true }; near(boostOf([{ ...f, pct: 0.9 }, { ...f, pct: 0.5, until: 1 }]), 2.4); near(boostOf([{ ...f, pct: -0.9, until: 1 }]), 0.6); // 加多少都算，限時最多扣 40%
  const other = firm(g, player(g, '乙'), '丙公司'); assert.ok(!g.factors(other).some((x) => /人才/.test(x.name)));
});

test('股票：分紅多領、借股費少付，都看老闆所有公司的人才加起來；別人不受影響', () => {
  const g = world(), a = player(g, '甲'), b = player(g, '乙'), c = firm(g, a, '甲公司'), d = firm(g, a, '丁公司'), n = g.active().filter((x) => x.kind === 'npc' && x.status === 'listed'), x = n[0]!, y = n.find((s) => s !== x && shortView(g, a, s).ok)!; // 剛大漲的借不到，挑一檔借得到的
  join(g, c, 'lubuwei'); join(g, d, 'dividend'); join(g, d, 'saiweng'); near(skillAll(g.studiosOf(a.id), 'divi'), 0.5);
  for (const u of [a, b]) { g.trade(u.id, x.id, 'buy', 100); openShort(g, u.id, y.id, 100); }
  const paid = [a, b].map((u) => { u.dividends = 0; return u.shorts[y.id]!.paid; }), price = g.price(y); shortFees(g);
  near(b.shorts[y.id]!.paid - paid[1]!, (100 * price * SHORT.daily) / 24, 0.011); near(a.shorts[y.id]!.paid - paid[0]!, (20 * price * SHORT.daily) / 24, 0.011);
  a.dividends = b.dividends = 0; quiet(g, 24 * HOUR); assert.ok(b.dividends > 0 && payoutOf(x) > 0 && CFG.fee > 0); near(a.dividends / b.dividends, 1.5, 0.02);
});

test('舊存檔：史詩每種位數變少，多出來又沒有玩家老闆的會搬走；玩家手上的一位都不少', async () => {
  const db = await openEmbedded(), store = new Store(db), g = await store.load(Date.UTC(2026, 11, 23, 4), makeRng(6)), us = Array.from({ length: 7 }, (_, i) => player(g, `玩家${i}`)), c = firm(g, us[0]!, '甲公司'); await store.commit(g, us.map((u) => ({ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, u.name, 'a', 'a', JSON.stringify(u)] })));
  const added = new Set(TALENTS.slice(TALENTS.findIndex((t) => t.id === 'lecturer')).map((t) => t.id)); g.advance(g.meta.now + HOUR); g.meta.pros = g.meta.pros.filter((p) => !added.has(p.talent));
  const mine = Array.from({ length: 4 }, () => join(g, c, 'million').id); for (let i = 0; i < 4; i++) { const p = join(g, c, 'night'); Object.assign(p, { owner: null, at: null, free: g.meta.now }); } pros.syncAll(g);
  await store.commit(g); const back = await store.load(g.meta.now, makeRng(9)); back.advance(back.meta.now + 2 * HOUR, 60_000);
  const count = (id: string) => back.meta.pros.filter((p) => p.talent === id), want = copiesOf('SR', 7); assert.equal(want, 2);
  for (const id of mine) assert.ok(back.meta.pros.some((p) => p.id === id && p.owner === us[0]!.id), '玩家的人不能少');
  assert.ok(count('night').length <= want + 1, `${count('night').length}`); assert.ok(count('lecturer').length >= want && count('guanyu').length === 1); assert.equal(broken(back), null);
});
