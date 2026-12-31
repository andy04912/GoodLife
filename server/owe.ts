// 槓桿賠掉的錢先扣現金，不夠就賣股票，再不夠就賣自己公司的股份（money.ts 的 sellFirms）。
// 股價一次跳太多、賠超過全部資產時，剩下的才變成欠款：記在玩家身上，之後的收入全部拿去還，沒有利息和期限，公司倒閉也還在。
import type { Company, Game, LedgerRow, User } from './game.ts';
import { round2 } from '../shared/economy.ts';
import { need } from './game.ts';
import { sellFirms } from './money.ts';
import { coverShort } from './short.ts';

export const num = (n: number) => Math.ceil(n).toLocaleString('zh-TW');
/** 還清以前不能再投資，也不能付錢給別人。欠款期間手上的現金只會是東山再起金，可以投進公司重新開始。 */
export const needClear = (u: User) => need(!u.owed, `你還有槓桿欠款 ${num(u.owed)}，先還清才能做這件事`);

/** 現金負多少（被罰款扣成負的）加上槓桿欠款；補助金、黑馬、成長率都不看這個，免得欠越多拿越多。 */
export const debtOf = (u: User) => round2(u.owed + Math.max(0, -u.cash));

/** 要付的錢：先扣現金，掛單凍結的錢也拿出來，還不夠的變成欠款。回傳欠了多少。 */
export function charge(g: Game, u: User, amount: number) {
  if (u.cash < amount) for (const o of g.userOrders(u.id)) if (o.side === 'buy') g.dropOrder(o);
  const paid = Math.min(Math.max(0, u.cash), amount), rest = round2(amount - paid);
  u.cash = round2(u.cash - paid);
  u.owed = round2(u.owed + rest);
  g.dirty.users.add(u.id);
  return rest;
}
const selling = new WeakSet<User>(); // 正在當場賣東西付賠款的人：付完不用說欠款還清了
/** 欠款期間，進個人現金的錢全部先拿去還。還的錢和少掉的欠款一樣多，總資產不變，所以不記帳本。東山再起金不扣，才能重新開始。 */
export function skim(g: Game, u: User, amount: number, kind: LedgerRow['kind']) {
  const n = round2(Math.min(u.owed, amount)); // 現金是負的時候也先還欠款：不然賣掉的東西都拿去補現金，欠款還在，會一路賣到公司
  if (n <= 0 || kind === 'comeback') return;
  u.cash = round2(u.cash - n);
  u.owed = round2(u.owed - n);
  if (!u.owed && !selling.has(u)) g.notice(u.id, '槓桿欠款還清了，可以再投資了', 'up', { tab: 'assets' });
  g.dirty.users.add(u.id);
}
/** 賣股票來還，賣到夠還為止；再不夠就結束空單，最後賣自己的公司。賣到的錢進現金時會自動拿去還。 */
export function sellOff(g: Game, u: User) {
  const each = (id: string | number, fn: (c: Company) => void) => { if (u.owed) try { fn(g.company(Number(id))); } catch { /* 剛買過新聞、停止交易的先跳過，下個小時再試 */ } };
  if (!u.owed) return;
  selling.add(u);
  for (const o of g.userOrders(u.id)) g.dropOrder(o);
  for (const [id, h] of [...(g.holdings.get(u.id) ?? [])]) each(id, (c) => { const qty = Math.min(h.qty - g.lockedQty(u.id, c.id), Math.ceil((u.owed * 1.06) / g.price(c))); if (c.status === 'listed' && qty > 0) g.trade(u.id, c.id, 'sell', qty); }); // 多賣一點，付手續費和大量交易費
  for (const [id, s] of Object.entries(u.shorts)) each(id, (c) => coverShort(g, u.id, c.id, s.qty));
  if (u.owed) sellFirms(g, u);
  selling.delete(u);
}
/** 每小時：上次賣不掉的股票、公司再試一次。 */
export function oweHour(g: Game) { for (const u of g.users.values()) sellOff(g, u); }
