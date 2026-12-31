// 多空力道：大家買進、做多會把股價推高，賣出、做空會壓低；兩邊抵銷，散得慢慢的。數值與防刷的原因在 shared/economy.ts 的 FORCE。
// 只有電腦公司。玩家公司的老闆和對手都能操弄股價，加上力道會動到下市、搶公司和銀行抵押。
// 力道另外記，不算進 Company.lp：公司價值、均價、大盤、黑天鵝、大事件、內線情報都照原本的走，力道疊在上面，散掉就沒了。
import { pathPrice, pullOf, pushOf, type Lever } from '../shared/economy.ts';
import type { Company, Game, User } from './game.ts';
import { leverStep, leversOn } from './lever.ts';

/** 多空相抵後剩多少（占流通股幾成）；正的是做多比較多。 */
export const forceOf = (c: Pick<Company, 'bulls' | 'bears'>) => c.bulls - c.bears;
/** 給成交價公式用的力道；玩家公司沒有力道，照原本的大量交易費算。 */
export const xOf = (c: Company) => (c.kind === 'npc' ? forceOf(c) : undefined);
/** 這張槓桿單現在平倉的成交價：已經算進自己平倉會推動多少。 */
export const outPrice = (g: Game, c: Company, l: Pick<Lever, 'dir' | 'qty'>) => pathPrice(g.price(c), forceOf(c), (-l.dir * l.qty) / g.float(c));

const STEP = 0.003; // 一次最多推動多少就要看一次有沒有人該強制平倉；推太多才看的話，會賠超過付得起的
/** 成交並推動股價，回傳平均成交價。dir：1 是做多的單、-1 是做空的單；平倉先抵掉同一邊剩下的力道，不夠的才算到另一邊。
 *  分成很多小段成交，每段推動一樣多，推完就看有沒有人該強制平倉。強制平倉也會推動股價，後面幾段就照推動後的價錢成交；
 *  強制平倉不推、或成交價先照原本的算好，同夥就能讓小號在半路倒下，自己賣在好價錢，差額由系統付（scripts/force.ts 的 KNOWN）。 */
export function pushBy(g: Game, c: Company, dir: 1 | -1, qty: number, act: 'open' | 'close', skip?: User): number {
  const part = qty / g.float(c), move = act === 'open' ? dir * part : -dir * part;
  if (c.kind !== 'npc' || c.status !== 'listed') return pathPrice(g.price(c), forceOf(c), move);
  const side = dir > 0 ? 'bulls' : 'bears', other = dir > 0 ? 'bears' : 'bulls', from = pushOf(forceOf(c)), to = pushOf(forceOf(c) + move), x0 = forceOf(c);
  const n = leversOn(g, c.id).length ? Math.max(1, Math.ceil(Math.abs(to - from) / STEP)) : 1;
  let done = 0, sum = 0;
  for (let i = 1; i <= n; i++) {
    const end = i === n ? part : Math.min(part, Math.max(done, Math.abs(pullOf(from + ((to - from) * i) / n) - x0))), size = end - done;
    done = end;
    sum += size * pathPrice(g.price(c), forceOf(c), Math.sign(move) * size);
    if (act === 'open') c[side] += size; else { const less = Math.min(c[side], size); c[side] -= less; c[other] += size - less; }
    if (n > 1) leverStep(g, skip);
  }
  if (n === 1) leverStep(g, skip);
  g.dirty.companies.add(c.id);
  return part > 0 ? sum / part : g.price(c);
}
