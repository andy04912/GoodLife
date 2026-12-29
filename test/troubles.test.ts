// 公司狀況：會罰錢、要處理、放著不管越罰越重，但不會因此倒閉。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, HOUR, INDUSTRY_IDS } from '../shared/economy.ts';
import { TROUBLE } from '../shared/trouble.ts';
import { Game, GameError, broken, makeRng } from '../server/game.ts';
import { keepPerson, releasePerson } from '../server/career.ts';
import { LEAVE, restless } from '../shared/career.ts';
import { payroll } from '../shared/economy.ts';
import type { Person } from '../shared/talents.ts';
import { TROUBLES, charge, handle, startTrouble, troubleView } from '../server/troubles.ts';

const throws = (fn: () => unknown, msg: RegExp) => assert.throws(fn, (e) => e instanceof GameError && msg.test(e.message));
function shop(seed = 1, treasury = 50_000) {
  const g = new Game(makeRng(seed)); g.seed(Date.UTC(2026, 11, 28), 2 * HOUR);
  const u = g.addUser('甲'), c = g.found(u.id, '小店', 'food'); for (let i = 0; i < 5; i++) c.people.push({ id: c.nextPerson++, d: 'sales' }); g.recount(c); c.ema = g.steady(c); c.treasury = treasury; c.nextOffer = Infinity;
  return { g, u, c };
}
const at = (title: string) => TROUBLES.findIndex((t) => t.title === title), luck = (g: Game, v: number, fn: () => unknown) => { const old = g.rng.uniform; g.rng.uniform = () => v; try { return fn(); } finally { g.rng.uniform = old; } };
const books = (c: ReturnType<typeof shop>['c']) => c.tally.put + c.tally.income + c.tally.raised - c.tally.spent - c.tally.mine - (c.treasury + c.pending - c.loan - c.due);

test('文字與選項完整：每個都有花錢的路，每種產業都有專屬狀況', () => {
  for (const t of TROUBLES) { assert.ok(t.title && t.text && t.tip && t.late); assert.ok(t.ways.length >= 2 && t.ways.some((w) => w.pay), t.title); for (const w of t.ways) { assert.ok(w.label && w.done); assert.ok(w.pay || w.odds || w.boost || w.tired, `${t.title}・${w.label} 不能完全沒有代價`); if (w.odds) assert.ok(w.odds.why && w.odds.lose); } }
  for (const i of INDUSTRY_IDS) assert.ok(TROUBLES.some((t) => t.only === i), i); assert.equal(new Set(TROUBLES.map((t) => t.title)).size, TROUBLES.length);
});

test('有在處理的話平均一天大約三次；不會連續遇到同一件事；別的產業的事不會來', () => {
  const { g, u, c } = shop(3), seen: number[] = []; c.floors = 3;
  for (let h = 0; h < 20 * 24; h++) { g.advance(g.meta.now + HOUR, 10 * 60_000); g.touch(u.id); c.treasury = 1e6; if (c.trouble) { seen.push(c.trouble.id); handle(g, u.id, TROUBLES[c.trouble.id]!.ways.findIndex((w) => w.pay)); } }
  assert.ok(seen.length >= 52 && seen.length <= 66, `${seen.length} 次`); seen.forEach((k, i) => assert.ok(!seen.slice(Math.max(0, i - 8), i).includes(k))); assert.ok(seen.every((k) => !TROUBLES[k]!.only || TROUBLES[k]!.only === 'food')); assert.ok(new Set(seen).size > 8);
});

test('睡 8 小時最多被罰一次；放著不管的人還是一天兩次；剛處理完至少休息兩小時', () => {
  for (let seed = 1; seed <= 5; seed++) {
    const { g, u, c } = shop(seed), hits: number[] = [];
    for (let m = 0; m < 6 * 24 * 12; m++) { g.touch(u.id); const { slack } = c; g.advance(g.meta.now + 5 * 60_000); if (c.slack > slack) hits.push(g.meta.now); }
    hits.forEach((t, i) => i && assert.ok(t - hits[i - 1]! > 8 * HOUR, `隔 ${(t - hits[i - 1]!) / HOUR} 小時`)); assert.ok(hits.length >= 9 && hits.length <= 14, `6 天被罰 ${hits.length} 次`);
    startTrouble(g, c); c.nextTrouble = g.meta.now; c.treasury = 1e6; handle(g, u.id, 0); assert.ok(c.nextTrouble >= g.meta.now + TROUBLE.restH * HOUR);
  }
});

test('花錢處理：扣公司現金，不夠時可以用個人現金補；處理完就沒事', () => {
  const { g, u, c } = shop(), k = at('消防檢查'); startTrouble(g, c, k); const v = troubleView(c)!, cost = v.ways[0]!.cost; assert.ok(cost >= TROUBLE.min && v.ways[0]!.chance === 1 && v.late.length > 1);
  const cash = c.treasury, r = handle(g, u.id, 0); assert.ok(r.win); assert.equal(c.treasury, cash - cost); assert.equal(c.trouble, null); throws(() => handle(g, u.id, 0), /已經過去/);
  startTrouble(g, c, k); c.treasury = 10; throws(() => handle(g, u.id, 0), /公司現金不夠/); throws(() => handle(g, u.id, 9), /沒有這個選項/); throws(() => handle(g, u.id, null), /沒有這個選項/); assert.ok(c.trouble, '失敗不會把狀況弄不見');
  const mine = u.cash; handle(g, u.id, 0, true); assert.ok(u.cash < mine && c.treasury < 1 && !c.trouble);
});

test('賭一把：成功不用錢，失敗罰三小時的淨賺，還有其他後果；不累的公司勞檢比較容易過', () => {
  const { g, u, c } = shop(), k = at('勞檢員來了'), i = 1; c.tired = 10; startTrouble(g, c, k); const good = troubleView(c)!.ways[i]!.chance; c.tired = 90; const bad = troubleView(c)!.ways[i]!.chance; assert.ok(good > 0.8 && bad < 0.2);
  const cash = c.treasury, brand = c.brand, { base } = c.trouble!; luck(g, 0, () => handle(g, u.id, i)); assert.equal(c.treasury, cash); assert.equal(c.brand, brand);
  startTrouble(g, c, k); const r = luck(g, 0.99, () => handle(g, u.id, i)) as ReturnType<typeof handle>; assert.ok(!r.win); assert.ok(Math.abs(cash - c.treasury - base * TROUBLE.bet) < base * 0.1); assert.equal(c.brand, brand - 6); assert.ok(r.effects.some((e) => /罰/.test(e.text)));
});

test('放著不管：時間到就罰，連續不管越罰越重；處理一次就重新算', () => {
  const { g, u, c } = shop(5, 1e6), k = at('公務車被拖走'), fined: number[] = [];
  for (let i = 0; i < 4; i++) { startTrouble(g, c, k); c.nextTrouble = Infinity; const { base, until } = c.trouble!, before = c.tally.spent, pays = g.rate(c); g.advance(until - 60_000); assert.ok(c.trouble); g.advance(until + 60_000); assert.equal(c.trouble, null); assert.ok(pays > 0); const row = g.dirty.logs.filter((l) => /公務車被拖走沒處理/.test(l.text)).at(-1)!; fined.push(Math.round((-row.amount! / base) * 10) / 10); assert.ok(c.tally.spent > before); }
  assert.deepEqual(fined, [3, 4.5, 6, 6]); assert.equal(c.slack, 4); startTrouble(g, c, k); handle(g, u.id, 0); assert.equal(c.slack, 0);
});

test('公司沒錢時記成欠繳：公司現金不會變負數，有錢就先扣，帳對得起來', () => {
  const { g, u, c } = shop(), gap = books(c); charge(g, c, 80_000, '測試罰款'); assert.equal(c.treasury, 0); assert.ok(c.due > 0); const { due } = c; assert.ok(due < 30_000, '欠繳有上限'); assert.ok(!c.debtUntil); assert.ok(Math.abs(books(c) - gap) < 2);
  c.nextTrouble = Infinity; c.pending = 1000; c.tally.income += 1000; const r = g.collect(u.id); assert.ok(Math.abs(due - c.due - r.due - r.treasury) <= 1 && r.due > 0, '收成先補繳'); assert.ok(r.income > 0, '老闆的分紅不受影響'); assert.ok(Math.abs(books(c) - gap) < 2);
  g.inject(u.id, 50_000); g.advance(g.meta.now + 1000); assert.equal(c.due, 0); assert.ok(c.treasury > 0); assert.ok(Math.abs(books(c) - gap) < 2);
});

test('完全不管公司：第一天之後開始倒貼，但不會倒閉；太久沒上線就不再發生', () => {
  const { g, u, c } = shop(7, 5000); g.touch(u.id); const t0 = g.meta.now, worth: number[] = [];
  for (let d = 0; d < 12; d++) { g.advance(g.meta.now + DAY, 5 * 60_000); worth.push(c.treasury + c.pending - c.due); assert.ok(c.treasury >= 0 && c.status === 'private' && !c.debtUntil); }
  assert.ok(worth[2]! < worth[0]!, `${worth}`); assert.ok(c.nextTrouble > t0 + TROUBLE.awayMs); const { slack } = c; g.advance(g.meta.now + 3 * DAY, 5 * 60_000); assert.equal(c.slack, slack, '超過三天沒上線，不再有新的狀況'); assert.equal(broken(g), null);
  g.touch(u.id); g.advance(g.meta.now + 3 * HOUR); assert.ok(c.trouble, '回來之後又會遇到');
});

test('公司越多事情越多，但不會加倍；倒閉就一筆勾銷', () => {
  const { g, u, c } = shop(9, 1e6); u.cash = 1e6; c.floors = 5; g.ipo(u.id, 0.2); const d = g.found(u.id, '二店', 'tech'); let n = 0;
  for (let h = 0; h < 30 * 24; h++) { g.advance(g.meta.now + HOUR, 10 * 60_000); g.touch(u.id); for (const x of [c, d]) { x.treasury = 1e6; if (x.trouble) { n++; g.at(x.id, () => handle(g, u.id, TROUBLES[x.trouble!.id]!.ways.findIndex((w) => w.pay))); } } }
  assert.ok(n / 30 > 3.3 && n / 30 < 4.8, `一天 ${n / 30} 次`); startTrouble(g, c); c.due = 500; g.goBust(c, '{c}倒了'); assert.ok(c.due === 0 && c.trouble === null);
});

test('一般員工自請離職：不嚴重的加薪留得住，薪水以後照付；心意已決的留不住；沒人理就走了', () => {
  const { g, u, c } = shop(), [a, b, d] = c.people as [Person, Person, Person], until = g.meta.now + LEAVE.waitMs; c.nextTrouble = Infinity;
  c.leaving = [{ id: a.id, until, level: 0, why: '', up: 1.5 }, { id: b.id, until, level: 2, why: '', up: 0 }, { id: d.id, until, level: 1, why: '', up: 3 }];
  const pay = payroll(c); keepPerson(g, u.id, a.id); assert.equal(a.up, 1.5); assert.ok(Math.abs(payroll(c) - pay - 1.5) < 1e-9); throws(() => keepPerson(g, u.id, a.id), /已經做出決定/); throws(() => keepPerson(g, u.id, b.id), /心意已決/); throws(() => keepPerson(g, u.id, 9999), /已經做出決定/);
  const n = c.people.length, cash = c.treasury; releasePerson(g, u.id, b.id); assert.equal(c.people.length, n - 1); assert.equal(c.treasury, cash, '自己要走的不用付資遣費'); assert.equal(c.dept.sales.n, n - 1);
  g.touch(u.id); g.advance(until + 60_000); assert.ok(!c.people.some((p) => p.id === d.id)); assert.ok(c.people.some((p) => p.id === a.id)); assert.ok(g.dirty.logs.some((l) => /因為沒有人慰留他/.test(l.text)));
  c.leaving = [{ id: a.id, until: until + 1e9, level: 0, why: '', up: 1 }]; g.fire(u.id, a.id); assert.equal(c.leaving.length, 0, '被請走就不用再處理');
});

test('工時正常也有人想走；越累、薪水越低越常發生；放假太久就停', () => {
  assert.ok(restless({ tired: 80, brand: 50, wage: 0 }) > restless({ tired: 20, brand: 50, wage: 0 }) * 2.5); assert.ok(restless({ tired: 20, brand: 50, wage: 2 }) < restless({ tired: 20, brand: 50, wage: 0 }) / 2);
  const run = (tired: number, days: number, online: boolean) => { let n = 0; const levels = new Set<number>(); for (let seed = 1; seed <= 4; seed++) { const { g, u, c } = shop(seed); c.floors = 5; for (let i = 0; i < 15; i++) c.people.push({ id: c.nextPerson++, d: 'sales' }); g.recount(c); for (let h = 0; h < days * 24; h++) { if (online || !h) g.touch(u.id); c.tired = tired; c.trouble = null; c.nextTrouble = Infinity; for (const x of [...c.leaving]) { n++; levels.add(x.level); if (x.level < 2) keepPerson(g, u.id, x.id); else c.leaving = c.leaving.filter((k) => k !== x); } g.advance(g.meta.now + HOUR, 30 * 60_000); } } return { n: n / (4 * days), levels }; };
  const usual = run(20, 25, true), tired = run(85, 25, true); assert.ok(usual.n > 0.1 && usual.n < 0.5, `一天 ${usual.n}`); assert.ok(tired.n > usual.n * 2, `${tired.n}`); assert.equal(tired.levels.size, 3); assert.ok(run(20, 25, false).n < usual.n / 2);
});
