// 抓內線交易：同一組人一個開槓桿、一個買同方向的新聞，兩天內第三次平倉當場沒收加罰款。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, HOUR } from '../shared/economy.ts';
import { RING } from '../shared/arena.ts';
import { GOALS } from '../shared/goals.ts';
import { Game, makeRng, type Company, type User } from '../server/game.ts';
import { closeLever, openLever } from '../server/lever.ts';

const MINUTE = 60_000;
function world() { const g = new Game(makeRng(1)); g.seed(Date.UTC(2026, 11, 23, 4), 2 * HOUR); Object.assign(g.meta, { drifts: [], hot: [], crises: [], mega: null, pulse: {}, tips: [] }); return g; }
const player = (g: Game, name: string) => { const u = g.addUser(name); Object.assign(u, { cash: 1e6, aid: 0, goals: GOALS.map((x) => x.id) }); return u; };
const npc = (g: Game, i = 0) => g.active().filter((c) => c.kind === 'npc')[i]!;
/** 開倉 → 別人買新聞 → 股價動 → 平倉。gap：買新聞的時間比開倉晚幾分鐘。 */
function play(g: Game, a: User, bs: User[], c: Company, { up = true, dir = 1 as 1 | -1, win = true, gap = 1, caught = false } = {}) {
  const t0 = g.meta.now; openLever(g, a.id, c.id, { dir, times: 5, margin: 1000 });
  for (const b of bs) g.meta.ads.push({ id: ++g.meta.serial, t: t0 + gap * MINUTE, buyer: b.id, target: c.id, up, hit: 0.08, caught, known: caught });
  g.meta.now += 20 * MINUTE; const was = c.lp; c.lp += Math.log(win ? 1.05 : 0.95) * dir; const { sale } = closeLever(g, a.id, c.id); c.lp = was; c.bulls = c.bears = 0; g.meta.now += MINUTE; return sale;
}
test('第三次平倉當下就抓，不分股票；前幾次賺的一起沒收，兩個人都罰，現金可以變負的', () => {
  const g = world(), a = player(g, '甲'), b = player(g, '乙'), gains: number[] = [];
  for (const i of [0, 1]) { const s = play(g, a, [b], npc(g, i)); assert.equal(s.seized, 0); gains.push(s.gain!); }
  assert.equal(b.cash, 1e6); assert.ok(!g.dirty.logs.some((x) => /聯手/.test(x.text)), '沒抓以前不提示'); b.cash = 10; const cash = a.cash, s = play(g, a, [b], npc(g, 2)); gains.push(s.gain!);
  const all = gains.reduce((x, y) => x + y, 0), fine = all * RING.fine; assert.ok(Math.abs(s.seized - all - fine) < 0.05); assert.ok(Math.abs(a.cash - (cash + s.gain! - s.seized)) < 0.05); assert.ok(Math.abs(b.cash - (10 - fine)) < 0.05 && b.cash < 0);
  assert.ok(g.dirty.logs.some((x) => x.userId === b.id && /聯手.*現金變成 −/.test(x.text)));
  const again = play(g, a, [b], npc(g, 3)); assert.ok(Math.abs(again.seized - again.gain! * (1 + RING.fine)) < 0.05, '再犯只沒收新的這一次');
  g.meta.now += RING.ms; assert.equal(play(g, a, [b], npc(g, 4)).seized, 0, '過兩天重新算');
});
test('兩個人輪流開也算同一組；做空配壞消息一樣算；先買新聞、十分鐘內開也算', () => {
  const g = world(), a = player(g, '甲'), b = player(g, '乙'); assert.equal(play(g, a, [b], npc(g, 0)).seized, 0); assert.equal(play(g, b, [a], npc(g, 1), { dir: -1, up: false }).seized, 0); assert.ok(play(g, a, [b], npc(g, 2), { gap: -9 }).seized > 0);
});
test('不算的：賠錢、方向相反、新聞被抓包、開倉前十分鐘以上買的、不同的人、同一張單好幾則只算一次', () => {
  const g = world(), [a, b, c, d] = ['甲', '乙', '丙', '丁'].map((n) => player(g, n)) as [User, User, User, User];
  for (const o of [{ win: false }, { dir: -1 as const }, { caught: true }, { gap: -11 }]) for (let i = 0; i < 3; i++) assert.equal(play(g, a, [b], npc(g, i), o).seized, 0, JSON.stringify(o));
  g.meta.ads = []; assert.equal(g.meta.ring.length, 0); for (const x of [b, c, d]) assert.equal(play(g, a, [x, x, x], npc(g, 0)).seized, 0); g.meta.now += 2 * DAY;
});
test('三個人一起：一張單只沒收一次，三個人都罰', () => {
  const g = world(), a = player(g, '甲'), b = player(g, '乙'), c = player(g, '丙'); let sum = 0; for (let i = 0; i < 3; i++) { const s = play(g, a, [b, c], npc(g, i)); sum += s.gain!; if (i === 2) assert.ok(Math.abs(s.seized - sum * (1 + RING.fine)) < 0.05); }
  for (const x of [b, c]) assert.ok(Math.abs(1e6 - x.cash - sum * RING.fine) < 0.05);
});
