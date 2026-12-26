// 模擬與試玩用：一般玩家會怎麼找人才。
import { signingOf } from '../shared/career.ts';
import { headcount, seats, talentValue } from '../shared/economy.ts';
import { GameError, type Company, type Game, type User } from '../server/game.ts';
import * as pros from '../server/pros.ts';

const attempt = (fn: () => unknown) => { try { fn(); return true; } catch (e) { if (e instanceof GameError) return false; throw e; } };
/** 先簽能直接談又划算的人，再去搶一位付得起、貢獻最大的。 */
export function recruit(g: Game, u: User, c: Company, ratio = 1.2) {
  for (const p of pros.prosOf(g, u.id)) if (p.at === null) attempt(() => pros.assign(g, u.id, p.id));
  const picks = pros.bestPicks(g, u, c).map((p) => p.id);
  if (picks.length) attempt(() => pros.signMany(g, u.id, picks));
  if (headcount(c) >= seats(c.floors) || g.meta.pros.some((p) => p.contest?.offers.some((o) => o.user === u.id))) return;
  const list = g.meta.pros.filter((p) => ['hunt', 'bid', 'quit', 'open'].includes(pros.statusOf(g, p)) && p.owner !== u.id && !p.eye).map((p) => { const value = talentValue(c, p.talent, pros.starsOf(p)), hired = p.at !== null || p.owner !== null, pay = Math.ceil(Math.max(pros.fairFor(g, u, p) * ratio, hired ? p.pay * 1.2 : 0) * 10) / 10; return { p, pay, net: value - pay, fee: signingOf(pay, hired ? value : 0) }; });
  for (const x of list.filter((k) => k.net > 0 && k.fee < c.treasury * 0.4).sort((a, b) => b.net - a.net).slice(0, 5)) if (attempt(() => pros.offer(g, u.id, x.p.id, x.pay))) return;
}
