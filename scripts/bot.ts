// 模擬與試玩用：一般玩家會怎麼找人才。
import { lowRatio, signingOf, wantsMet } from '../shared/career.ts';
import { floorCost, headcount, hireCost, seats, studioRate, talentValue, trainCost, type DeptId, type Staffing } from '../shared/economy.ts';
import { GameError, type Company, type Game, type User } from '../server/game.ts';
import * as pros from '../server/pros.ts';
import { keepPerson } from '../server/career.ts';
import { TROUBLES, handle } from '../server/troubles.ts';

const attempt = (fn: () => unknown) => { try { fn(); return true; } catch (e) { if (e instanceof GameError) return false; throw e; } };
/** 先簽能直接談又划算的人，再去搶付得起、貢獻最大的；最多同時搶 most 位。 */
export function recruit(g: Game, u: User, c: Company, ratio = 1.2, most = 3) {
  for (const p of pros.prosOf(g, u.id)) if (p.at === null) attempt(() => pros.assign(g, u.id, p.id));
  const picks = pros.bestPicks(g, u, c).map((p) => p.id);
  if (picks.length) attempt(() => pros.signMany(g, u.id, picks));
  const bidding = () => g.meta.pros.filter((p) => p.contest?.offers.some((o) => o.user === u.id)).length, room = () => Math.min(most, seats(c.floors) - headcount(c)) - bidding();
  if (room() <= 0) return;
  const list = g.meta.pros.filter((p) => ['hunt', 'bid', 'quit', 'open'].includes(pros.statusOf(g, p)) && p.owner !== u.id && !p.eye && wantsMet(p.talent, { ...c, listed: c.status === 'listed' })).map((p) => { const value = talentValue(c, pros.memberOf(p)), hired = p.at !== null || p.owner !== null, pay = Math.ceil(Math.max(pros.fairFor(g, u, p) * Math.max(ratio, lowRatio(p.talent)), hired ? p.pay * 1.2 : 0) * 10) / 10; return { p, pay, net: value - pay, fee: signingOf(p.talent, pay, hired ? value : 0) }; });
  for (const x of list.filter((k) => k.net > 0 && k.fee < c.treasury * 0.4).sort((a, b) => b.net - a.net).slice(0, 8)) if (attempt(() => pros.offer(g, u.id, x.p.id, x.pay)) && room() <= 0) return;
}
/** 處理公司的事：留得住的人加薪留下來；出狀況先花錢處理，錢不夠就選不用錢的。 */
export function cope(g: Game, u: User, c: Company) {
  for (const x of [...c.leaving]) if (x.level < 2) attempt(() => keepPerson(g, u.id, x.id));
  for (const p of pros.prosOf(g, u.id)) if (p.quit && p.at === c.id && p.quit <= pros.guardLimit(g, p)) attempt(() => pros.stay(g, u.id, p.id));
  if (!c.trouble) return;
  const { ways } = TROUBLES[c.trouble.id]!;
  if (!attempt(() => handle(g, u.id, ways.findIndex((w) => w.pay)))) attempt(() => handle(g, u.id, ways.findIndex((w) => !w.pay)));
}
const copy = (c: Company): Staffing => ({ floors: c.floors, wage: c.wage, dept: structuredClone(c.dept), people: c.people, team: c.team });
/** 每次都買「回本最快」的項目，直到錢不夠。 */
export function grow(g: Game, u: User, c: Company) {
  for (let i = 0; i < 120; i++) {
    const now = studioRate(c), room = seats(c.floors) - headcount(c), options: { run: () => unknown; gain: number; cost: number }[] = [];
    for (const d of ['sales', 'rd'] as DeptId[]) {
      const hired = copy(c), trained = copy(c);
      hired.dept[d].n++; trained.dept[d].lv++;
      if (room > 0) options.push({ run: () => g.hire(u.id, d), gain: studioRate(hired) - now, cost: hireCost(c) });
      options.push({ run: () => g.train(u.id, d), gain: studioRate(trained) - now, cost: trainCost(c, d, g.size(c)) });
    }
    if (room <= 0 && !c.buildUntil) { const next = copy(c); next.dept.sales.n += 3; next.dept.rd.n += 3; options.push({ run: () => g.build(u.id), gain: studioRate(next) - now, cost: floorCost(c.floors, g.size(c)) + 6 * hireCost(c) }); }
    const best = options.sort((a, b) => b.gain / b.cost - a.gain / a.cost)[0];
    if (!best || best.gain <= 0 || !attempt(best.run)) break;
  }
}
