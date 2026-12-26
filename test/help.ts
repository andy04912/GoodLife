// 測試共用：直接安排一位人才在哪裡、什麼狀態。
import { CAREER } from '../shared/career.ts';
import type { Company, Game } from '../server/game.ts';
import { leave, syncAll, type Pro } from '../server/pros.ts';

/** 讓這位人才變成找工作中，或直接在某間公司上班。 */
export function stage(g: Game, talent: string, c: Company | null = null, o: Partial<Pro> & { star?: number } = {}): Pro {
  const { star, ...rest } = o, same = g.meta.pros.filter((p) => p.talent === talent);
  let p = same.find((x) => x.owner === null) ?? same[0];
  if (!p) { p = { ...structuredClone(g.meta.pros[0]!), id: ++g.meta.serial, talent }; g.meta.pros.push(p); }
  leave(g, p, false);
  Object.assign(p, { xp: CAREER.xp[(star ?? 1) - 1], mood: 1, stirs: [], study: 0, pay: 5, since: 0 }, c && { owner: c.ownerId, at: c.id, loy: 70, term: g.meta.now + 5 * 86_400_000 }, rest);
  syncAll(g);
  return p;
}
