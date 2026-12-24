// 平衡模擬：用幾種固定打法跑四週，比較淨資產。用法：npm run balance
import { DAY, DEPTS, DEPT_IDS, HOUR, INDUSTRIES, floorCost, headcount, hireCost, seats, studioRate, trainCost, type Staffing } from '../shared/economy.ts';
import { talentById, talentPower } from '../shared/talents.ts';
import { Game, GameError, makeRng, type Company, type User } from '../server/game.ts';
import { draw } from '../server/roster.ts';

const attempt = (fn: () => unknown) => { try { fn(); return true; } catch (e) { if (e instanceof GameError) return false; throw e; } };

const clone = (c: Staffing): Staffing => ({ floors: c.floors, wage: c.wage, dept: structuredClone(c.dept), people: c.people, team: c.team });
/** 有履歷就抽，座位滿了就用人才換掉普通員工。 */
function cards(g: Game, u: User, c: Company) {
  while (u.resumes > 0) draw(g, u.id, u.resumes >= 10 ? 10 : 1);
  const best = Object.keys(u.talents).map((id) => ({ id, star: u.talents[id]! })).filter((m) => ['sales', 'rd'].includes(talentById.get(m.id)!.dept) || m.id === 'cat').sort((a, b) => talentPower(b) - talentPower(a));
  for (const m of best.slice(0, seats(c.floors) - 2)) {
    if (c.team.some((x) => x.id === m.id)) continue;
    if (headcount(c) >= seats(c.floors) && c.people.length > 1) attempt(() => g.fire(u.id, c.people[0]!.id));
    attempt(() => g.assign(u.id, m.id));
  }
}

/** 每次都買「回本最快」的項目，直到錢不夠；薪資也選當下最划算的。 */
function grow(g: Game, u: User, c: Company) {
  cards(g, u, c);
  for (let i = 0; i < 200; i++) {
    const now = studioRate(c), options: { run: () => unknown; gain: number; cost: number }[] = [];
    const room = seats(c.floors) - headcount(c);
    for (const d of ['sales', 'rd'] as const) {
      const hired = clone(c), trained = clone(c);
      hired.dept[d].n++;
      trained.dept[d].lv++;
      if (room > 0) options.push({ run: () => g.hire(u.id, d), gain: studioRate(hired) - now, cost: hireCost(c) });
      if (c.dept[d].n) options.push({ run: () => g.train(u.id, d), gain: studioRate(trained) - now, cost: trainCost(c, d) });
    }
    if (room <= 0 && !c.buildUntil) {
      const next = clone(c);
      next.dept.sales.n += 3;
      next.dept.rd.n += 3;
      options.push({ run: () => g.build(u.id), gain: studioRate(next) - now, cost: floorCost(c.floors) + 6 * hireCost(c) });
    }
    const best = options.sort((a, b) => b.gain / b.cost - a.gain / a.cost)[0];
    if (!best || best.gain <= 0 || !attempt(best.run)) break;
  }
  const wage = ([0, 1, 2] as const).toSorted((a, b) => studioRate({ ...c, wage: b }) - studioRate({ ...c, wage: a }))[0]!;
  if (wage > c.wage) attempt(() => g.setWage(u.id, wage));
}

const sellAll = (g: Game, u: User) => { for (const [cid, h] of [...(g.holdings.get(u.id) ?? [])]) attempt(() => g.trade(u.id, cid, 'sell', h.qty)); };

/** 用 cash 的一部分分散買進指定公司。 */
function spread(g: Game, u: User, cs: Company[], budget: number) {
  for (const c of cs) {
    const q = Math.floor(budget / cs.length / (g.price(c) * 1.03));
    if (q > 0) attempt(() => g.trade(u.id, c.id, 'buy', q));
  }
}
/** 看得懂景氣的人：低檔買、熱絡賣（只看公開的景氣指標）。 */
function cycleTrade(g: Game, u: User, keepCash = 0) {
  const z = (c: Company) => g.meta.cycles[c.industry] / INDUSTRIES[c.industry].amp;
  for (const [cid, h] of [...(g.holdings.get(u.id) ?? [])]) if (z(g.company(cid)) > 0.5) attempt(() => g.trade(u.id, cid, 'sell', h.qty));
  const lows = g.active().filter((c) => c.status === 'listed' && c.ownerId !== u.id && z(c) < -0.7);
  if (lows.length && u.cash > 5000) spread(g, u, lows, (u.cash - keepCash) * 0.95);
}

type Bot = { name: string; every: number; found: boolean; play(g: Game, u: User, c: Company | null, day: number): void };
const bots: Bot[] = [
  { name: '先茁壯（全押工作室）', every: 6, found: true, play(g, u, c) { attempt(() => g.collect(u.id)); if (u.cash >= 1) attempt(() => g.inject(u.id, Math.floor(u.cash))); grow(g, u, c!); attempt(() => g.ipo(u.id, 0.2)); } },
  { name: '先投資，第 5 天轉工作室', every: 6, found: true, play(g, u, c, day) { attempt(() => g.collect(u.id)); if (day < 5) cycleTrade(g, u); else { sellAll(g, u); if (u.cash >= 1) attempt(() => g.inject(u.id, Math.floor(u.cash))); } grow(g, u, c!); attempt(() => g.ipo(u.id, 0.2)); } },
  { name: '全押＋每次都賭最大', every: 6, found: true, play(g, u, c) { if (!c) { attempt(() => g.found(u.id, `重開${Math.floor(g.rng.uniform() * 1e4)}`, 'food')); return; } attempt(() => g.collect(u.id)); if (u.cash >= 1) attempt(() => g.inject(u.id, Math.floor(u.cash))); if (c.offer) attempt(() => g.decide(u.id, g.offerView(c)!.choices.length - 1)); grow(g, u, c); attempt(() => g.ipo(u.id, 0.2)); } },
  { name: '全押＋賠得起才賭', every: 6, found: true, play(g, u, c) { attempt(() => g.collect(u.id)); if (u.cash >= 1) attempt(() => g.inject(u.id, Math.floor(u.cash))); const v = c && g.offerView(c); if (v) { const k = v.choices.findLastIndex((x) => !x.debt); attempt(() => g.decide(u.id, k < 0 ? null : k)); } grow(g, u, c!); attempt(() => g.ipo(u.id, 0.2)); } },
  { name: '兩邊各半', every: 6, found: true, play(g, u, c, day) { attempt(() => g.collect(u.id)); if (day < 0.3) attempt(() => g.inject(u.id, 50_000)); cycleTrade(g, u); grow(g, u, c!); attempt(() => g.ipo(u.id, 0.2)); } },
  { name: '工作室＋存股領息', every: 12, found: true, play(g, u, c, day) { attempt(() => g.collect(u.id)); if (day < 0.6) attempt(() => g.inject(u.id, 50_000)); if (u.cash > 3000) spread(g, u, g.active().filter((x) => x.status === 'listed' && x.ownerId !== u.id && x.industry === 'food'), u.cash * 0.95); grow(g, u, c!); attempt(() => g.ipo(u.id, 0.2)); } },
  { name: '一天只上線一次', every: 24, found: true, play(g, u, c) { attempt(() => g.collect(u.id)); if (u.cash >= 1) attempt(() => g.inject(u.id, Math.floor(u.cash))); grow(g, u, c!); attempt(() => g.ipo(u.id, 0.2)); } },
  { name: '只炒股看景氣', every: 6, found: false, play(g, u) { cycleTrade(g, u); } },
  { name: '亂買亂賣', every: 6, found: false, play(g, u) { const cs = g.active().filter((c) => c.status === 'listed'); sellAll(g, u); spread(g, u, [cs[Math.floor(g.rng.uniform() * cs.length)]!], u.cash * 0.9); } },
  { name: '買了就不動', every: 24, found: false, play(g, u, _c, day) { if (day < 1.1) spread(g, u, g.active().filter((c) => c.status === 'listed').slice(0, 8), u.cash * 0.95); } },
];

const marks = [1, 3, 7, 14, 28], RUNS = 4;
const sum = bots.map(() => marks.map(() => 0)), ipoDay = bots.map(() => [] as number[]), last = bots.map(() => '');
for (let r = 0; r < RUNS; r++) {
  const g = new Game(makeRng(100 + r));
  const t0 = Date.UTC(2026, 11, 27, 16);
  g.seed(t0, DAY);
  const us = bots.map((b, i) => { const u = g.addUser(b.name); if (b.found) g.found(u.id, `工作室${i}`, 'food'); return u; });
  for (let h = 6; h <= 28 * 24; h += 6) {
    g.advance(t0 + h * HOUR);
    bots.forEach((b, i) => { if (h % b.every === 0) { const c = g.studioOf(us[i]!.id), was = c?.status; b.play(g, us[i]!, c, h / 24); if (c && was !== c.status) ipoDay[i]!.push(h / 24); } });
    const m = marks.indexOf(h / 24);
    if (m >= 0) bots.forEach((_b, i) => (sum[i]![m]! += g.networth(us[i]!.id) / RUNS));
  }
  bots.forEach((_b, i) => { const c = g.studioOf(us[i]!.id); if (c) last[i] = `${c.floors} 層 薪資${c.wage} ` + DEPT_IDS.filter((d) => c.dept[d].n).map((d) => `${DEPTS[d].name[0]}${c.dept[d].n}人${c.dept[d].lv}級`).join(' '); });
}
console.log(`平均淨資產（萬），${RUNS} 次模擬，起始現金 10 萬`);
bots.forEach((b, i) => console.log(marks.map((d, m) => `D${d} ${(sum[i]![m]! / 1e4).toFixed(1).padStart(7)}`).join('  '), '│', b.name, ipoDay[i]!.length ? `｜平均第 ${(ipoDay[i]!.reduce((a, b) => a + b, 0) / ipoDay[i]!.length).toFixed(1)} 天上市` : '', last[i] ? `｜${last[i]}` : ''));
