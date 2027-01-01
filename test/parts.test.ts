// 明細加起來要等於伺服器算出來的數字；公式改了沒跟著改 shared/parts.ts，這裡會失敗。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StudioView } from '../shared/api.ts';
import { boostOf } from '../shared/arena.ts';
import { DEPT_IDS, HOUR, earnings, payroll } from '../shared/economy.ts';
import { deptParts, incomeParts, limits, payParts, skillLimits, worthParts } from '../shared/parts.ts';
import type { Member } from '../shared/talents.ts';
import { Game, makeRng } from '../server/game.ts';

const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${what}：${a}，應該是 ${b}`);
const sum = (list: { v: number }[]) => list.reduce((n, x) => n + x.v, 0);

for (const [name, team, buffs] of [
  ['沒有人才', [], []],
  ['加成與專長都超過上限', [...Array(30).fill({ id: 'engineer', star: 5 }), ...Array(12).fill({ id: 'negotiator', star: 5 }), ...Array(12).fill({ id: 'operator', star: 3 })], [['衝刺', 0.35], ['標案', 0.3]]],
  ['限時扣分超過上限', [{ id: 'million', star: 2 }, { id: 'sheet', star: 1 }], [['壞消息', -0.3], ['罰款', -0.25]]],
] as [string, Member[], [string, number][]][]) test(`明細加起來等於總數：${name}`, () => {
  const g = new Game(makeRng(7)); g.seed(1_800_000_000_000, 2 * HOUR); const u = g.addUser("明細"), c = g.found(u.id, "明細公司", "tech");
  Object.assign(c, { floors: 12, team, wage: 1, hours: 2, tired: 60, treasury: 54_321, pending: 1234, works: 9876, loan: 5000, due: 77, moraleUntil: g.meta.now + HOUR });
  for (const d of DEPT_IDS) c.dept[d] = { n: 3, lv: 4 };
  c.people = [{ id: 1, d: 'sales', up: 6 }];
  for (const [n, p] of buffs) g.addBuff(c, n, p, 5);
  if (team.length > 2) (g as unknown as { factors: unknown }).factors = ((old) => (x: typeof c) => [...old(x), { name: '大集團', pct: 0.8, lasting: true }])(g.factors.bind(g));
  if (team.length) (g as unknown as { factors: unknown }).factors = ((old) => (x: typeof c) => [...old(x), { name: '分公司人才', pct: 0.12, lasting: true }, { name: '集團人才', pct: 0.06, lasting: true }])(g.factors.bind(g));
  const s = { ...c, factors: g.factors(c), cycle: g.cycle(c.industry) * g.boost(c), loan: { owed: c.loan }, worth: { rate: c.ema, works: c.works, cut: g.bigLoss(c), lag: 0 } } as unknown as StudioView, m = g.morale(c);
  const p = incomeParts(s, m), pay = payParts(s);
  near(sum(p.base) + p.skill.v + p.heat.v + sum(p.long.list) + p.long.over + sum(p.brief.list) + p.brief.over + p.morale.v, p.total, '營收');
  near(Math.max(0, p.total - pay.total), g.rate(c), '淨賺');
  near(sum(pay.staff) + pay.raised + pay.team + pay.fin.v + pay.skill.v + pay.over.v, payroll(c), '薪水');
  near(worthParts(s)!.total, g.fairValue(c), '估值');
  for (const d of DEPT_IDS) { const x = deptParts(s, d, m); assert.ok(Math.abs(sum(x.rows) - x.total) < 5, d); near(x.total, earnings(s, s.cycle)[d] * m, d); }
  if (team.length > 2) { assert.ok(p.long.over === 0 && p.brief.over === 0 && pay.over.v >= 0, '加多少都算'); assert.ok(limits(s.factors).long.raw > 0.6 && limits(s.factors).brief.raw > 0.4); }
  if (buffs.some(([, x]) => x < 0)) { near(boostOf(s.factors), 1 + limits(s.factors).long.raw - 0.4, '限時最多扣 40%'); assert.ok(p.brief.over > 0); }
});

test('加成上限：分公司專長看其他公司，集團專長要有集團，股票專長看全部公司', () => {
  const a = { id: 1, team: [{ id: 'zhenghe', star: 1 }, { id: 'huatuo', star: 1 }] }, b = { id: 2, team: [{ id: 'qinshihuang', star: 1 }, { id: 'lubuwei', star: 1 }] }, of = (c: typeof a, group: boolean) => Object.fromEntries(skillLimits(c, [a, b], group).map((x) => [x.kind, x.raw]));
  assert.deepEqual(of(a, true), { tired: 35, group: 0.06, divi: 0.35 }); assert.deepEqual(of(b, false), { branch: 0.12, divi: 0.35 });
});
