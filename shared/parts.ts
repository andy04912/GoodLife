// 公司的數字由什麼組成：逐項列出，加起來等於畫面上的總數。只負責拆開，不改算法；改了 economy.ts 的公式，這裡要一起改（test/parts.test.ts 會擋）。
import type { Factor, StudioView } from './api.ts';
import { BRIEF_LOW, boostOf } from './arena.ts';
import { CFG, DEPT_IDS, WAGES, cut, earnings, finDiscount, marketBoost, payCut, payroll, personPay, power, revenue, seller, type DeptId, type Staffing } from './economy.ts';
import { SKILL_CAP, skillRaw, skillSum, skillValue, talentById, type Member, type SkillKind } from './talents.ts';

export interface Part { name: string; v: number; pct?: number; note?: string; until?: number }
/** 加成：raw 加起來多少、max 最多算多少（Infinity 是沒有上限）。low：最多扣多少，沒寫就是不限。 */
export interface Limit { raw: number; max: number; low?: number }
/** 差不到 0.05% 畫面上看起來就是一樣，算到頂。 */
export const isFull = (x: Limit) => x.raw >= x.max - 5e-4 || (x.low !== undefined && x.raw <= x.low + 5e-4);

/** 營收加減分兩種：有期限的是限時，其他是長期。加多少都算；限時的扣分有下限。 */
export function limits(factors: Factor[]): { long: Limit; brief: Limit } {
  const sum = (on: boolean) => factors.reduce((n, f) => n + (Boolean(f.until) === on ? f.pct : 0), 0);
  return { long: { raw: sum(false), max: Infinity }, brief: { raw: sum(true), max: Infinity, low: BRIEF_LOW } };
}
/** 產業景氣的倍率：伺服器給的 cycle 已經乘上加成，除回來。 */
const heatOf = (s: StudioView) => s.cycle / boostOf(s.factors);

/** 每小時營收。base：各部門帶進的，還沒加專長與景氣；over：扣太多、沒算進去的部分。 */
export function incomeParts(s: StudioView, morale: number) {
  const heat = heatOf(s), skill = skillSum(s.team, 'revenue'), by = earnings(s), raw = revenue(s) / (1 + skill), own = raw * (1 + skill) * heat, { long, brief } = limits(s.factors);
  const list = (on: boolean): Part[] => s.factors.filter((f) => Boolean(f.until) === on).map((f) => ({ name: f.name, pct: f.pct, v: own * f.pct, ...(f.until && { until: f.until }) }));
  const over = (x: Limit) => own * (Math.max(x.low ?? -Infinity, Math.min(x.max, x.raw)) - x.raw);
  return {
    base: DEPT_IDS.map((d) => ({ d, v: by[d] / (1 + skill) })), skill: { pct: skill, v: raw * skill }, heat: { pct: heat - 1, v: raw * (1 + skill) * (heat - 1) },
    long: { list: list(false), limit: long, over: over(long) }, brief: { list: list(true), limit: brief, over: over(brief) },
    morale: { pct: morale - 1, v: own * boostOf(s.factors) * (morale - 1) }, total: revenue(s, s.cycle) * morale,
  };
}

/** 一個部門每小時帶進多少。 */
export function deptParts(s: StudioView, d: DeptId, morale: number) {
  const skill = skillSum(s.team, 'revenue'), heat = heatOf(s), boost = boostOf(s.factors), each = (1 + CFG.trainBoost * (s.dept.sales.lv - 1)) * CFG.salesRate, raw = earnings(s)[d] / (1 + skill);
  const team = s.team.filter((m) => talentById.get(m.id)!.dept === d), n = s.dept[d].n, talents = team.reduce((x, m) => x + seller(m), 0) * each, rows: Part[] = [];
  if (d === 'sales') rows.push({ name: '老闆自己', v: each }, { name: `一般員工 ${n} 人`, v: n * WAGES[s.wage]!.output * each });
  if (team.length) rows.push({ name: `人才 ${team.length} 位`, v: talents });
  if (d === 'rd') rows.push({ name: '放大全公司營收', pct: CFG.rdBoost * power(s, 'rd'), v: raw - talents });
  const own = raw * (1 + skill) * heat;
  rows.push({ name: '營收專長', pct: skill, v: raw * skill }, { name: '產業與景氣', pct: heat - 1, v: raw * (1 + skill) * (heat - 1) }, { name: '營收加成', pct: boost - 1, v: own * (boost - 1) }, { name: '士氣低落', pct: morale - 1, v: own * boost * (morale - 1) });
  return { rows: rows.filter((x) => Math.abs(x.v) >= 0.5), total: earnings(s, s.cycle)[d] * morale };
}

/** 每小時薪水。off：最後打折掉的部分；財務部和專長加起來最多打三折。 */
export function payParts(c: Staffing) {
  const staff = DEPT_IDS.map((d) => ({ d, n: c.dept[d].n, v: c.dept[d].n * personPay(c, d) })).filter((x) => x.n > 0), raised = c.people.reduce((n, p) => n + (p.up ?? 0), 0);
  const full = payroll(c) / payCut(c), regular = staff.reduce((n, x) => n + x.v, 0) + raised, fin = finDiscount(c), skill = skillSum(c.team, 'pay'), max = 1 - cut(Infinity), used = 1 - payCut(c);
  return { staff, raised, team: full - regular, fin: { pct: fin, v: -full * fin }, skill: { pct: skill, v: -full * skill }, over: { max, v: full * (fin + skill - used) }, total: payroll(c) };
}

/** 沒上市的公司估值；已上市看股價，回傳 null。 */
export function worthParts(s: StudioView) {
  if (!s.worth) return null;
  const profit = s.worth.rate * 24 * CFG.peDays, market = marketBoost(s);
  const rows: Part[] = [{ name: `${CFG.peDays} 天的獲利`, v: profit }, { name: '評價加成', pct: market, v: profit * market }, { name: '公司現金', v: s.treasury }, { name: '蓋樓投入', v: s.worth.works }, { name: `待收成的 ${Math.round((1 - CFG.payout) * 100)}%`, v: s.pending * (1 - CFG.payout) }, { name: '貸款', v: -s.loan.owed }, { name: '欠繳罰款', v: -s.due }, { name: '還股東的錢', v: -(s.wind?.owe ?? 0) }, { name: `股價超過 ${CFG.bigPrice.toLocaleString('zh-TW')} 的打折`, v: -s.worth.cut }, { name: '投資人還沒反映', v: -s.worth.lag }];
  return { rows: rows.filter((x) => Math.abs(x.v) >= 0.5), total: rows.reduce((n, x) => n + x.v, 0) };
}

/** 每一種人才專長：加起來多少、最多算多少、是誰帶來的；沒有人有的就不列。firms：老闆所有的公司。分公司專長看其他公司，集團、股票專長看全部公司。 */
export const skillLimits = (c: Pick<StudioView, 'id' | 'team'>, firms: Pick<StudioView, 'id' | 'team'>[], group: boolean) => (Object.keys(SKILL_CAP) as SkillKind[]).map((kind) => {
  const from = kind === 'branch' ? firms.filter((x) => x.id !== c.id) : kind === 'group' ? (group ? firms : []) : kind === 'divi' || kind === 'borrow' ? firms : [c];
  const team = from.flatMap((x) => x.team);
  return { kind, raw: skillRaw(team, kind), max: SKILL_CAP[kind], from: skillFrom(team, kind) };
}).filter((x) => x.raw > 0);
/** 帶來專長的每一位人才，各帶來多少；多的在前面，同一種排在一起。 */
export interface Giver { m: Member; v: number }
export const skillFrom = (team: Member[], kind: SkillKind): Giver[] => team.filter((m) => talentById.get(m.id)!.skill.kind === kind).map((m) => ({ m, v: skillValue(m) })).sort((a, b) => b.v - a.v || a.m.id.localeCompare(b.m.id));
