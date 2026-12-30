// 槓桿欠款：賠到押金和現金都不夠付，剩下的記在玩家身上。數值在 shared/economy.ts 的 OWE。
// 欠款跟著人，不跟著公司：公司倒閉、被搶走、重開都還在。總資產會扣掉欠款。
import type { Company, Game, LedgerRow, User } from './game.ts';
import { CFG, DAY, HOUR, OWE, round2 } from '../shared/economy.ts';
import { int, MOST, need } from './game.ts';
import { closeLever } from './lever.ts';
import { coverShort } from './short.ts';

const num = (n: number) => Math.ceil(n).toLocaleString('zh-TW');
/** 還清以前不能再投資，也不能把錢搬去別的地方。 */
export const needClear = (u: User) => need(!u.owed, `你還有槓桿欠款 ${num(u.owed)}，先還清才能做這件事`);

function drop(g: Game, u: User, amount: number) {
  u.owed = round2(u.owed - amount);
  if (u.owed < 0.01) { u.owed = u.oweUntil = 0; g.notice(u.id, '槓桿欠款還清了，可以再投資了', 'up', { tab: 'assets' }); }
  g.dirty.users.add(u.id);
}
/** 從現金拿去還；還的錢和少掉的欠款一樣多，總資產不變，所以不記帳本。 */
function give(g: Game, u: User, most: number) {
  const n = round2(Math.min(u.owed, u.cash, most));
  if (n <= 0) return 0;
  u.cash = round2(u.cash - n);
  drop(g, u, n);
  return n;
}
/** 要付的錢：先扣現金，掛單凍結的錢也拿出來，還不夠的變成欠款。回傳欠了多少。 */
export function charge(g: Game, u: User, amount: number) {
  if (u.cash < amount) for (const o of g.userOrders(u.id)) if (o.side === 'buy') g.dropOrder(o);
  const paid = Math.min(Math.max(0, u.cash), amount), rest = round2(amount - paid);
  u.cash = round2(u.cash - paid);
  if (rest > 0) { if (!u.owed) u.oweUntil = g.meta.now + OWE.graceMs; u.owed = round2(u.owed + rest); }
  g.dirty.users.add(u.id);
  return rest;
}
/** 欠款期間，進個人現金的錢先拿一部分去還；過了期限全部拿去還。東山再起金不扣，才能重新開始。 */
export function skim(g: Game, u: User, amount: number, kind: LedgerRow['kind']) {
  if (!u.owed || amount <= 0 || kind === 'comeback') return;
  give(g, u, amount * (g.meta.now < u.oweUntil ? OWE.share : 1));
}
export function repayOwed(g: Game, userId: number, raw: unknown) {
  const u = g.user(userId), amount = int(raw, '金額要是 1 以上的整數', MOST);
  need(u.owed, '你沒有槓桿欠款');
  need(u.cash >= Math.min(amount, u.owed), '現金不夠');
  return { paid: give(g, u, amount), left: u.owed };
}
/** 期限到了還沒還清：空單、槓桿單、持股全部結束，現金只留東山再起金的數目。 */
function seize(g: Game, u: User) {
  for (const o of g.userOrders(u.id)) g.dropOrder(o);
  const each = (id: string | number, fn: (c: Company) => void) => { if (u.owed) try { fn(g.company(Number(id))); } catch { /* 剛買過新聞、停止交易的先跳過，下個小時再試 */ } };
  for (const id of Object.keys(u.levers)) each(id, (c) => closeLever(g, u.id, c.id));
  for (const [id, s] of Object.entries(u.shorts)) each(id, (c) => coverShort(g, u.id, c.id, s.qty));
  for (const [id, h] of [...(g.holdings.get(u.id) ?? [])]) each(id, (c) => { if (c.status === 'listed') g.trade(u.id, c.id, 'sell', h.qty); });
  give(g, u, Math.max(0, u.cash - CFG.comeback));
}
/** 每小時：算利息；過了期限就強制還。 */
export function oweHour(g: Game) {
  for (const u of g.users.values()) if (u.owed) {
    const more = round2((u.owed * OWE.daily * HOUR) / DAY);
    u.owed = round2(u.owed + more);
    g.dirty.users.add(u.id);
    g.dirty.ledger.push({ userId: u.id, t: g.meta.now, kind: 'owe', amount: -more, companyId: null, qty: 0, price: 0 });
    if (g.meta.now < u.oweUntil) continue;
    const before = u.owed;
    seize(g, u);
    if (u.owed && before - u.owed > 1) g.notice(u.id, `欠款過期沒還，賣掉你的股票還了 ${num(before - u.owed)}，還欠 ${num(u.owed)}。之後的收入會全部拿去還`, 'down', { tab: 'assets' });
  }
}
