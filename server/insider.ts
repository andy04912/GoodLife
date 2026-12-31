// 內線情報：突發抉擇花錢買，馬上知道哪一檔電腦公司的股票十分鐘內會漲或會跌。數值只改這裡。
// 準的是「沒有多空力道的股價」；很多人跟他對做時，畫面上的股價會漲不上去、跌不下去（使用者 2026-12-31 要的，見 force.ts）。
// 誰買到是公開的，哪一檔、漲還是跌只有買的人知道：這些內容不能出現在公告、股市畫面，也不能從哪一檔不能買賣看出來。
// 開槓桿沒有另外限制，買的人和聽到消息的朋友都能開：使用者 2026-12-31 看過數字後選的。
import { CFG, DAY, HOUR, pushOf, round2 } from '../shared/economy.ts';
import { forceOf } from './force.ts';
import { need, type Company, type Game } from './game.ts';
import { leversOn } from './lever.ts';
import { banned } from './politics.ts';
import { shortView } from './short.ts';

export const INSIDER = {
  ms: HOUR / 6, // 使用者 2026-12-31：10 分鐘內
  move: [0.06, 0.1], // 至少漲跌多少
  bet: 0.3, // 價格：賭注基準（大約是幾小時的獲利）的幾成，
  cap: 0.0015, // 但最多是電腦公司平均流通市值的這麼多。賺多少看股票有多大，不看公司多大；不設上限的話，大公司買了一定虧
} as const;
/** 一則情報。from：買的時候的股價（對數）；move：時間到時至少要動多少（對數，負的是跌）。 */
export interface Insider { id: number; by: number; at: number; until: number; from: number; move: number }

/** 現在有人手上有內線情報。 */
export const insiders = (g: Game) => g.meta.insider.some((x) => g.meta.now < x.until);
export const isTipped = (g: Game, id: number) => g.meta.insider.some((x) => x.id === id && g.meta.now < x.until);

/** 情報賣多少。base：這間公司的賭注基準。 */
export function tipPrice(g: Game, base: number) {
  const list = g.active().filter((c) => c.kind === 'npc' && c.status === 'listed'), size = list.reduce((n, c) => n + g.float(c) * g.price(c), 0) / Math.max(1, list.length);
  return Math.max(1, Math.round(Math.min(base * INSIDER.bet, size * INSIDER.cap)));
}

/** 挑一檔，買的人一定用得上：會漲的買得到，會跌的他手上有，或借得到股票做空。
 *  正在大動或有大事的不挑；已經排好的黑天鵝、牛市會在十分鐘內動到股價時，方向就跟著它。 */
export function pickTip(g: Game, userId: number): Insider & { c: Company } {
  const { meta, rng } = g, { now } = meta, until = now + INSIDER.ms, u = g.user(userId);
  const pool = g.active().filter((c) => c.kind === 'npc' && c.status === 'listed' && now - c.dealAt >= 7 * DAY && c.id !== meta.mega?.companyId && !meta.crises.some((x) => x.id === c.id) && !isTipped(g, c.id) && !banned(g, userId, c.id)
    && !meta.drifts.some((d) => d.target === 'price' && d.id === c.id && (d.from ?? 0) < until));
  const held = (c: Company) => g.holding(userId, c.id).qty, usable = (c: Company, dir: number) => {
    const tide = meta.drifts.find((d) => d.target === 'tide' && d.id === c.id && (d.from ?? 0) < until);
    if (tide && Math.sign(tide.perMs) !== dir) return false;
    return dir < 0 ? held(c) > 0 || shortView(g, u, c).room > 0 : Math.min(g.float(c) - g.heldTotal(c.id), g.float(c) * CFG.holdCap - held(c)) >= 1;
  };
  const first = rng.uniform() < 0.5 ? 1 : -1;
  for (const dir of [first, -first]) {
    const can = pool.filter((c) => usable(c, dir)), calm = can.filter((c) => !leversOn(g, c.id).length); // 先挑沒有人開槓桿的：事先每一檔都開好再來買情報，才賺不到
    if (!can.length) continue;
    const c = g.pick(calm.length ? calm : can), size = INSIDER.move[0] + (INSIDER.move[1] - INSIDER.move[0]) * rng.uniform();
    return { c, id: c.id, by: userId, at: now, until, from: c.lp, move: Math.log(1 + dir * Math.ceil(size * 100) / 100) };
  }
  need(false, '現在問不到可靠的消息，晚點再來');
}
/** 時間到時至少到哪個股價：照現在的多空力道算，之後有人對做就不一定到得了。 */
export const goalOf = (x: Insider, c: Company) => round2(Math.exp(x.from + x.move + pushOf(forceOf(c))));

/** 每一步都看：股價落後預定的路線就補上，補的算進情緒溢價，之後跟其他急漲急跌一樣慢慢退。超前的不動。回傳補了多少（對數）。 */
export function keepTip(g: Game, c: Company, prev: number) {
  let add = 0;
  for (const x of g.meta.insider) if (x.id === c.id && prev < x.until) {
    const line = x.from + x.move * Math.min(1, (g.meta.now - x.at) / (x.until - x.at)), gap = line - c.lp - add;
    if (gap * x.move > 0) add += gap;
  }
  return add;
}
