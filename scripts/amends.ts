// 違約金付給原公司的搬錢檢查：朋友或小號故意收買，能搬走多少、兩個人合計有沒有變多。改 CAREER.amends、amendsPay、套現或補助金後要跑。
// 用法：node scripts/amends.ts。「不防」是整筆違約金都照比例付，拿來比較。
import { CAREER } from '../shared/career.ts';
import { CFG, DAY, HOUR } from '../shared/economy.ts';
import { Game, GameError, makeRng, type Company, type User } from '../server/game.ts';
import { cashOut } from '../server/money.ts';
import * as pros from '../server/pros.ts';
import { stage } from '../test/help.ts';

const wan = (x: number) => `${(x / 1e4).toFixed(1)} 萬`, IDS = ['million', 'engineer', 'foreman', 'talker', 'phone', 'ontime'];
const attempt = (fn: () => unknown) => { try { fn(); return true; } catch (e) { if (e instanceof GameError) return false; throw e; } };
function firm(g: Game, name: string, cash: number) {
  const u = g.addUser(name); u.aid = 0; u.cash = 0; const c = g.found(u.id, `${name}公司`, 'food'); c.floors = 8;
  for (let i = 0; i < 24; i++) c.people.push({ id: c.nextPerson++, d: i % 3 ? 'sales' : 'rd' });
  g.recount(c); c.ema = g.steady(c); g.ipo(u.id, 0.3); c.listedAt -= 30 * DAY; c.brand = 90; c.treasury = cash; settle(g, c); return { u, c };
}
/** 讓股價、均價直接到合理的位置，省掉等待。 */
function settle(g: Game, c: Company) { c.lp = c.mean = Math.log(Math.max(0.5, g.fairValue(c) / c.shares)); }
function take(g: Game, u: User, from: Company, p: pros.Pro, open: boolean) {
  const cost = pros.buyoutCost(g, u, p), had = from.treasury; if (!attempt(() => pros.buyout(g, u.id, p.id))) return [0, 0];
  if (open) g.fund(from, Math.floor(cost * CAREER.amends) - (from.treasury - had), '比較用');
  return [cost, from.treasury - had];
}
for (const open of [true, false]) {
  console.log(open ? '── 不防' : '── 有防');
  for (const n of [1, 3, 6]) for (const rich of [true, false]) {
    const g = new Game(makeRng(7)); g.seed(Date.UTC(2026, 11, 28), 2 * HOUR);
    const a = firm(g, '付錢', 5e6), b = firm(g, '收錢', 0), team = IDS.slice(0, n).map((id) => stage(g, id, b.c, { loy: 80, pay: 1, term: g.meta.now + 7 * DAY, since: 0 }));
    for (const p of team) p.pay = Math.round(pros.fairFor(g, b.u, p));
    if (rich) { let lo = 1, hi = 1e5; const p = team.at(-1)!; for (let i = 0; i < 40; i++) { p.pay = (lo + hi) / 2; if (pros.buyoutCost(g, a.u, p) * CAREER.again.fee ** (n - 1) > 4e6) hi = p.pay; else lo = p.pay; } p.pay = lo; }
    const before = g.networth(a.u.id) + g.networth(b.u.id); for (let i = 0; i < 4; i++) attempt(() => g.at(a.c.id, () => cashOut(g, a.u.id, Math.min(0.2, a.c.founderShares / a.c.shares - CFG.founderFloor))));
    let cost = 0, got = 0; for (const p of team) { const [x, y] = take(g, a.u, b.c, p, open) as [number, number]; cost += x; got += y; }
    settle(g, a.c); settle(g, b.c); const after = g.networth(a.u.id) + g.networth(b.u.id);
    console.log(`${n} 位，${rich ? '最後一位薪水調到天價' : '薪水照行情'}：付 ${wan(cost)}，對方收到 ${wan(got)}；付錢的人先套現，兩人合計身家 ${wan(before)} → ${wan(after)}`);
  }
  const g = new Game(makeRng(7)); g.seed(Date.UTC(2026, 11, 28), 2 * HOUR); const b = firm(g, '本尊', 0), alt = g.addUser('小號'), c = g.found(alt.id, '小號公司', 'food'), p = stage(g, 'talker', b.c, { loy: 80, term: g.meta.now + 7 * DAY });
  const gift = alt.aid; attempt(() => g.inject(alt.id, Math.floor(alt.cash))); let lo = 1, hi = 1e5; for (let i = 0; i < 40; i++) { p.pay = (lo + hi) / 2; if (pros.buyoutCost(g, alt, p) > c.treasury) hi = p.pay; else lo = p.pay; } p.pay = lo;
  const [cost, got] = take(g, alt, b.c, p, open) as [number, number]; console.log(`剛註冊的小號（補助金 ${wan(gift)}）：付 ${wan(cost)}，本尊收到 ${wan(got)}`);
}
