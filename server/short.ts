// 做空：先借股票來賣，之後買回來還。跌了賺、漲了賠。數值在 shared/economy.ts 的 SHORT。
// 押金和賣股票的錢都鎖在空單裡，所以最多賠光押金，玩家不會因為做空欠錢；電腦公司的股價會被做空往下壓、回補時推回來，見 force.ts。
import { needClear } from './owe.ts';
import type { Can, GainView } from '../shared/api.ts';
import { CFG, DAY, SHORT, pathPrice, pushOf, round2, shortStop, shortWorth, type Short } from '../shared/economy.ts';
import { needBear, needHold } from './gang.ts';
import { forceOf, pushBy } from './force.ts';
import { skillAll } from '../shared/talents.ts';
import { gainView } from './gains.ts';
import { GameError, MOST, int, need, needSeen, type Company, type Game, type ShortEnd, type User } from './game.ts';
import { banned } from './politics.ts';

const num = (n: number) => Math.round(n).toLocaleString('zh-TW');
/** 所有人在這家公司的空單。 */
export const shortsOn = (g: Game, companyId: number) => [...g.users.values()].flatMap((u) => { const s = u.shorts[companyId]; return s ? [{ u, s }] : []; });
/** 還能再做空幾股：每人、全部玩家各有上限。 */
export function shortRoom(g: Game, u: User, c: Company) {
  const float = g.float(c), all = shortsOn(g, c.id).reduce((n, x) => n + x.s.qty, 0);
  return Math.max(0, Math.floor(Math.min(float * SHORT.cap - (u.shorts[c.id]?.qty ?? 0), float * SHORT.total[c.kind] - all)));
}
/** 能不能做空。看得出來接下來會跌的時候一律借不到股票，否則就是穩賺：飆漲、危機、黑天鵝正在跌的那幾分鐘，以及短時間漲太多。
 *  理由只能用已經公開的消息，還沒發快報的飆漲不能擋，擋了等於洩漏。 */
export function needShort(g: Game, u: User, c: Company) {
  const { meta } = g, { now } = meta;
  need(c.status === 'listed', '上市的公司才能做空');
  need(c.ownerId !== u.id, '老闆不能做空自家股票');
  need(!banned(g, u.id, c.id), '你剛買過這家公司的新聞，半小時內不能買賣它的股票');
  need(![...c.foes, ...c.plot.log].some((f) => f.by === u.id && now - f.t < DAY), '你剛對這家公司出手，24 小時內不能做空它');
  need(!g.holding(u.id, c.id).qty, '你手上有這檔股票，先賣掉才能做空');
  need(![...g.orders.values()].some((o) => o.userId === u.id && o.companyId === c.id), '這檔股票還有掛單，先取消才能做空');
  need(!meta.crises.some((x) => x.id === c.id), '財務危機中，借不到股票');
  need(!meta.hot.some((h) => h.id === c.id && h.from <= now), '正在飆漲，借不到股票');
  need(!meta.drifts.some((d) => d.target === 'tide' && d.perMs < 0 && (d.from ?? 0) < now), '全部股票正在急跌，借不到股票');
  need(c.lendAt <= now, `股價剛大漲過，${Math.ceil((c.lendAt - now) / 3_600_000)} 小時後才借得到股票`);
  if (c.kind === 'studio') return needBear(g, u, c);
  const top = g.calmAverage(c) * SHORT.heat;
  need(g.calmPrice(c) <= top, `最近漲太多，借不到股票。跌回 ${(top * Math.exp(c.tide + pushOf(forceOf(c)))).toFixed(2)} 以下才能做空`);
}
export function shortView(g: Game, u: User, c: Company): Can & { room: number } {
  if (c.status !== 'listed') return { ok: false, room: 0 };
  try { needShort(g, u, c); return { ok: true, room: shortRoom(g, u, c) }; } catch (e) { if (e instanceof GameError) return { ok: false, why: e.message, room: 0 }; throw e; }
}

/** 做空：押金等於股票金額。 */
export function openShort(g: Game, userId: number, companyId: number, rawQty: unknown, seen?: unknown) {
  const u = g.user(userId), c = g.company(companyId);
  needClear(u);
  needShort(g, u, c);
  const qty = int(rawQty, '股數要是 1 以上的整數', MOST), room = shortRoom(g, u, c), now = g.price(c), margin = round2(now * qty);
  needSeen(now, seen, 'down');
  need(qty <= room, room ? `現在最多再做空 ${room.toLocaleString('zh-TW')} 股` : '這檔股票已經借光了');
  need(u.cash >= margin, '現金不夠付押金');
  const price = g.deal(userId, c, 'sell', qty), gross = round2(price * qty), old = u.shorts[c.id];
  g.filled(userId, c.id, 'sell', qty);
  u.shorts[c.id] = {
    qty: qty + (old?.qty ?? 0), margin: round2(margin + (old?.margin ?? 0)), open: round2(gross - round2(gross * CFG.fee) + (old?.open ?? 0)), paid: old?.paid ?? 0,
    at: [old?.at[0] ?? g.meta.now, g.meta.now], warned: false,
  };
  g.credit(userId, -margin, 'short', c, qty, price);
  const stop = shortStop(u.shorts[c.id]!);
  pushBy(g, c, -1, qty, 'open');
  g.count(userId, 'trade');
  return { side: 'short', qty, price, total: margin, stop };
}

/** 結束空單（全部或一部分），把剩下的錢還給玩家。賠超過押金的部分由系統吸收，所以拿回的錢最少是 0。 */
function close(g: Game, u: User, c: Company, qty: number, price: number, fee: number, end: ShortEnd): GainView {
  const s = u.shorts[c.id]!, k = qty / s.qty, margin = round2(s.margin * k), open = round2(s.open * k), paid = round2(s.paid * k), back = Math.max(0, round2(margin + open - paid - round2(price * qty) - fee));
  if (qty === s.qty) delete u.shorts[c.id];
  else u.shorts[c.id] = { ...s, qty: s.qty - qty, margin: round2(s.margin - margin), open: round2(s.open - open), paid: round2(s.paid - paid) };
  u.realized = round2(u.realized + back - margin);
  g.credit(u.id, back, 'cover', c, qty, price, { cost: margin, bought: s.at, short: { open, paid, end } });
  return gainView(g.dirty.ledger.at(-1)!, c.name);
}
/** 回補：買回來還，拿回押金和賺賠。 */
export function coverShort(g: Game, userId: number, companyId: number, rawQty: unknown, seen?: unknown) {
  const u = g.user(userId), c = g.company(companyId), s = u.shorts[c.id];
  need(s, '你沒有做空這檔股票');
  need(!banned(g, userId, c.id), '你剛買過這家公司的新聞，半小時內不能買賣它的股票');
  needHold(userId, c);
  const qty = int(rawQty, '股數要是 1 以上的整數', MOST);
  needSeen(g.price(c), seen, 'up');
  need(qty <= s.qty, `你只做空了 ${s.qty.toLocaleString('zh-TW')} 股`);
  const price = g.deal(userId, c, 'buy', qty);
  g.filled(userId, c.id, 'buy', qty);
  const sale = close(g, u, c, qty, price, round2(price * qty * CFG.fee), 'self');
  pushBy(g, c, -1, qty, 'close');
  g.count(userId, 'trade');
  return { side: 'cover', qty, price, sale, total: sale.amount };
}

/** 公司下市、倒閉、被換掉，或做空的人當上老闆：照指定的價格結束空單，不收手續費。 */
export function settleShorts(g: Game, c: Company, price: number, end: ShortEnd, only?: number) {
  for (const { u, s } of shortsOn(g, c.id)) {
    if (only !== undefined && u.id !== only) continue;
    const { gain } = close(g, u, c, s.qty, price, 0, end);
    g.notice(u.id, `「${c.name}」${{ bust: '倒閉了', delist: '下市了', retire: '下市了', boss: '現在是你的公司' }[end as 'bust']}，空單自動結束，這筆${gain! < 0 ? '賠' : '賺'} ${num(Math.abs(gain!))}`, gain! < 0 ? 'down' : 'up', { tab: 'assets' });
  }
}

/** 公司發分紅：借來的股票，分紅要由做空的人付。 */
export function chargeShorts(g: Game, c: Company, perShare: number) {
  for (const { u, s } of shortsOn(g, c.id)) { s.paid = round2(s.paid + s.qty * perShare); g.dirty.users.add(u.id); }
}
/** 每小時收一次借股票的費用。 */
export function shortFees(g: Game) {
  for (const u of g.users.values()) for (const [id, s] of Object.entries(u.shorts)) { s.paid = round2(s.paid + (s.qty * g.price(g.company(Number(id))) * SHORT.daily * (1 - skillAll(g.studiosOf(u.id), 'borrow'))) / 24); g.dirty.users.add(u.id); }
}
/** 每一步都看：賠到押金只剩兩成就自動回補，離線也一樣；賠到剩一半先通知一次。 */
export function shortStep(g: Game) {
  for (const u of g.users.values()) for (const [id, s] of Object.entries(u.shorts) as [string, Short][]) {
    const c = g.company(Number(id)), price = g.price(c), out = c.kind === 'npc' ? pathPrice(price, forceOf(c), s.qty / g.float(c)) : price, left = shortWorth(s, price) / s.margin;
    if (left <= SHORT.keep) {
      const { gain, amount } = close(g, u, c, s.qty, out, round2(out * s.qty * CFG.fee), 'auto');
      g.notice(u.id, `「${c.name}」漲太多，空單自動回補，賠 ${num(-gain!)}，拿回 ${num(amount)}`, 'down', { tab: 'assets' });
    } else if (left <= SHORT.warn && !s.warned) {
      s.warned = true;
      g.dirty.users.add(u.id);
      g.notice(u.id, `你做空的「${c.name}」一直漲，漲到 ${shortStop(s).toFixed(2)} 就會自動回補`, 'down', { sheet: c.id });
    }
  }
}
