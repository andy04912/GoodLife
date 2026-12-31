// 總資產變動的原因：每一項加起來要剛好等於總數，而且說得出是誰造成的。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WhyGroup } from '../shared/api.ts';
import { DAY, HOUR } from '../shared/economy.ts';
import { Game, makeRng } from '../server/game.ts';
import { buyBack } from '../server/money.ts';
import { snap, whyChanged, type Snap } from '../server/why.ts';

function start(seed: number, listed = true) {
  const g = new Game(makeRng(seed)); g.seed(Date.UTC(2026, 11, 28), 2 * HOUR);
  const u = g.addUser('甲'), c = g.found(u.id, '致生活', 'tech'); c.floors = 5; for (let i = 0; i < 12; i++) c.people.push({ id: c.nextPerson++, d: i % 3 ? 'sales' : 'rd' }); g.recount(c); c.ema = g.steady(c); u.cash = 200_000; c.nextOffer = Infinity;
  if (listed) g.ipo(u.id, 0.2);
  for (const x of g.active().filter((k) => k.kind === 'npc').slice(0, 7)) g.trade(u.id, x.id, 'buy', 20);
  g.touch(u.id);
  return { g, u, c };
}
const why = (g: Game, u: ReturnType<typeof start>['u'], bucket: 'away' | 'day' = 'away') => { const from = (bucket === 'away' ? u.seen : u.day) as Snap; return { from, list: whyChanged(g, u, from, new Map(g.studiosOf(u.id).map((c) => [c.id, c.sway[bucket]])), g.dirty.ledger.filter((r) => r.userId === u.id && r.t > from.t), []) }; };
const add = (list: WhyGroup[]) => { for (const k of list) assert.equal(k.lines.reduce((n, x) => n + x.amount, 0), k.lines.length ? k.amount : 0, `${k.name} 的明細加不起來`); return list.reduce((n, k) => n + k.amount, 0); };

test('離線後的變動：現金、股票、公司加起來等於總數，每一組的明細也加得起來', () => {
  for (let seed = 1; seed <= 12; seed++) for (const listed of [true, false]) {
    const { g, u } = start(seed, listed); g.advance(g.meta.now + (1 + (seed % 5) * 6) * HOUR);
    const { from, list } = why(g, u); assert.deepEqual(list.map((x) => x.key), ['cash', 'stocks', 'company']); assert.ok(Math.abs(add(list) - (g.networth(u.id) - from.worth)) <= 2, `種子 ${seed}`); assert.ok(!list.some((k) => k.lines.some((x) => !Number.isFinite(x.amount))));
    const cash = list[0]!; if (cash.amount) assert.ok(cash.lines.some((x) => x.text === '股票分紅'));
  }
});

test('說得出原因：股價被事件打下來、大盤下跌、只是買賣起伏，分得開', () => {
  const hit = (f: (g: Game, c: ReturnType<typeof start>['c']) => void) => { const { g, u, c } = start(5); g.meta.drifts = []; Object.assign(g, { spawnNews: () => {}, spawnSurge: () => {} }); f(g, c); /* 不讓亂數剛好發新聞 */ g.advance(g.meta.now + 30 * 60_000); const x = why(g, u).list[2]!; return { x, of: (re: RegExp) => x.lines.find((k) => re.test(k.text))?.amount ?? 0 }; };
  const bad = hit((g, c) => g.meta.drifts.push({ target: 'price', id: c.id, perMs: -0.3 / (10 * 60_000), until: g.meta.now + 10 * 60_000 })); assert.ok(bad.of(/新聞和事件/) < 0 && Math.abs(bad.of(/新聞和事件/)) > Math.abs(bad.of(/科技股整體/)) * 2, JSON.stringify(bad.x)); assert.match(bad.x.note!, /自家股價 .* → .*−/);
  const calm = hit(() => {}); assert.equal(calm.of(/新聞和事件/), 0, '沒事發生就不提'); assert.ok(calm.x.lines.every((x) => x.text !== '其他'));
});

test('回來上線就重新計算；每天 0 點另外記一份；公司倒閉、持股歸零也說得出來', () => {
  const { g, u, c } = start(3); g.advance(g.meta.now + 5 * HOUR); assert.ok(Object.values(c.sway.away).some((x) => x)); g.touch(u.id); assert.deepEqual(c.sway.away, { event: 0, market: 0, noise: 0, value: 0 }); assert.ok(Object.values(c.sway.day).some((x) => x), '今天的不受影響');
  g.advance(g.meta.now + DAY); assert.ok(u.day); const today = why(g, u, 'day'); assert.ok(Math.abs(add(today.list) - (g.networth(u.id) - today.from.worth)) <= 2);
  g.touch(u.id); const npc = g.company([...g.holdings.get(u.id)!.keys()][0]!); g.goBust(npc, '{c}倒了'); g.goBust(c, '{c}倒了'); const x = why(g, u).list; assert.ok(x[1]!.lines.some((k) => k.text === npc.name && /倒閉/.test(k.note!) && k.amount < 0)); assert.ok(x[2]!.lines.some((k) => /倒閉了/.test(k.text) && k.amount < 0)); add(x);
});

test('追加投資、買回自家股票、買賣股票時，明細一樣加得起來', () => {
  const { g, u, c } = start(8); g.advance(g.meta.now + 1000); g.inject(u.id, 20_000); buyBack(g, u.id, 0.01); const h = [...g.holdings.get(u.id)!.keys()]; g.trade(u.id, h[0]!, 'sell', 20); g.trade(u.id, h[1]!, 'buy', 5); g.advance(g.meta.now + 3 * HOUR);
  const { from, list } = why(g, u); assert.ok(Math.abs(add(list) - (g.networth(u.id) - from.worth)) <= 2); assert.ok(list[0]!.lines.some((x) => x.text === '投進公司' && Math.abs(x.amount + 20_000) <= 4)); assert.ok(list[0]!.lines.some((x) => x.text === '買回自家股票' && x.amount < 0)); assert.ok(list[1]!.lines.some((x) => x.note === '賣掉了')); assert.ok(c.founderShares > from.firms[c.id]!.shares && list[2]!.lines.some((x) => /股份變多/.test(x.text)));
  assert.equal(snap(g, u.id).worth, g.networth(u.id));
});
