// 銀行、買賣公司、經營權大戰與集團。
import { needClear } from './owe.ts';
import { BANK, BUYBACK, CASHOUT, DEAL, DECREE, GOV, GROUP, SLOTS, groupPct, groupTitle } from '../shared/arena.ts';
import { CFG, DAY, HOUR, LEVER, round2 } from '../shared/economy.ts';
import { validLogo, type Logo } from '../shared/logos.ts';
import { onSales } from './impact.ts';
import { MOST, int, need, needSeen, newTally, type Company, type Game, type User } from './game.ts';
import { allied, banned, breakPacts } from './politics.ts';
import { freshStart } from './delist.ts';
import { addBuy } from './gains.ts';
import { settleShorts } from './short.ts';
import { handPros, syncAll } from './pros.ts';

export interface Battle {
  id: number; companyId: number; attacker: number; until: number;
  spend: { atk: Record<number, number>; def: Record<number, number> }; // 每個人出的宣傳費；開票前不公開
  votes: Record<number, 'atk' | 'def'>;
}
/** 打贏後可以加價買下原老闆股份的權利。 */
export interface Claim { companyId: number; buyer: number; from: number; until: number }

// ───────── 銀行 ─────────

const kind = (c: Company) => (c.status === 'listed' ? 'listed' as const : 'private' as const);
/** 借款額度看的公司價值：上市看 24 小時平均市值（不算黑天鵝與牛市），沒上市看估值。銀行頁會直接列出來，不要再加別的東西。 */
export const creditBase = (g: Game, c: Company) => Math.max(0, c.status === 'listed' ? c.shares * g.calmAverage(c) : g.fairValue(c));
/** 催收看的公司價值：再把離線折價、股價超過 1,000 被打掉的、投資人還沒反映的市值加回來，睡一覺或公司變大不會被催收。只用在催收，不影響能借多少。 */
export const collateral = (g: Game, c: Company) => creditBase(g, c) + Math.max(0, g.steady(c) - c.ema) * 24 * CFG.peDays + g.rawValue(c) - g.fairValue(c);
export const debtRatio = (g: Game, c: Company) => (c.loan > 0 ? c.loan / Math.max(1, collateral(g, c)) : 0);
/** 為什麼現在不能借；可以借就是 null。 */
export const creditStop = (g: Game, c: Company) => c.callUntil ? '被銀行催收中，不能再借' : c.squeezeUntil > g.meta.now ? '金管會正在關切，銀行不敢借' : c.treasury < 0 && -c.treasury >= creditBase(g, c) * BANK.short ? `公司現金負到${c.status === 'listed' ? '平均市值' : '公司估值'}的 ${BANK.short * 100}%，銀行不借` : c.wind ? '正在還股東的錢，銀行不借' : g.meta.now - c.dealAt < BANK.newOwnerMs ? '剛接手的公司 7 天內不能借錢' : null;
/** 總共最多借多少，包含已經欠的。 */
export const creditCap = (g: Game, c: Company) => Math.floor(creditBase(g, c) * BANK.limit[kind(c)]);
/** 還能借多少＝最多能借 − 已經欠的。已經超過的人不用馬上還，只是不能再借。 */
export const creditLeft = (g: Game, c: Company) => creditStop(g, c) ? 0 : Math.max(0, creditCap(g, c) - Math.ceil(c.loan));
/** 欠到多少會被催收、催收後要還到多少以下。 */
export const callLine = (g: Game, c: Company) => Math.floor(collateral(g, c) * BANK.callAt);
export const safeLine = (g: Game, c: Company) => Math.floor(collateral(g, c) * BANK.safeAt);
export const loanRate = (g: Game, c: Company) => BANK.daily[kind(c)] * (g.meta.gov.ruling === 'chill' ? GOV.loan : 1) * (c.squeezeUntil > g.meta.now ? DECREE.squeeze : 1);

export function borrow(g: Game, userId: number, rawAmount: unknown) {
  const c = g.ownStudio(userId), amount = int(rawAmount, '請輸入借款金額');
  const stop = creditStop(g, c);
  need(!stop, stop ?? '');
  need(amount >= BANK.min, `最少借 ${BANK.min.toLocaleString('zh-TW')}`);
  need(c.loan <= creditCap(g, c), `欠款超過額度，還到 ${creditCap(g, c).toLocaleString('zh-TW')} 以下才能再借`);
  need(amount <= creditLeft(g, c), `最多還能借 ${creditLeft(g, c).toLocaleString('zh-TW')}`);
  if (!c.loan) c.repaid = 0; // 上一筆還清了，重新算
  c.loan = round2(c.loan + amount);
  g.fund(c, amount, '向銀行借款', 'none');
  g.count(userId, 'borrow');
  return { loan: c.loan };
}
export function repay(g: Game, userId: number, rawAmount: unknown) {
  const c = g.ownStudio(userId);
  need(c.loan > 0, '沒有欠款');
  const amount = Math.min(int(rawAmount, '請輸入還款金額'), Math.ceil(c.loan));
  need(c.treasury >= amount, '公司現金不夠');
  pay(g, c, amount, '償還銀行貸款');
  return { loan: c.loan };
}
export function setAutoPay(g: Game, userId: number, on: unknown) {
  g.ownStudio(userId).autoPay = on === true;
}
/** 用公司現金還款；回傳還了多少。 */
export function pay(g: Game, c: Company, amount: number, why: string) {
  const paid = Math.min(amount, c.loan);
  g.fund(c, -paid, why, 'none');
  c.loan = round2(c.loan - paid);
  c.repaid = round2(c.repaid + paid);
  if (c.loan < 0.01) c.loan = 0;
  if (c.callUntil && debtRatio(g, c) <= BANK.safeAt) { c.callUntil = 0; g.notice(c.ownerId!, `${c.name}還款後恢復正常，銀行停止催收`, 'up', { tab: 'bank' }); }
  return round2(paid);
}
/** 計息、催收與斷頭。 */
export function bankStep(g: Game, c: Company, dt: number) {
  if (!c.loan) { c.callUntil = 0; return; }
  if (g.meta.now - c.bailoutAt > GOV.bailoutMs) { const interest = (c.loan * loanRate(g, c) * dt) / DAY; c.loan += interest; c.tally.spent += interest; } // 紓困期間不計息
  if (c.wind) return; // 先還股東的錢，這段時間銀行不催收
  const ratio = debtRatio(g, c);
  if (!c.callUntil) {
    if (ratio > BANK.callAt) { c.callUntil = g.meta.now + BANK.callMs; g.notice(c.ownerId!, `銀行催收「${c.name}」：欠款超過催收線，一天內要還到 ${safeLine(g, c).toLocaleString('zh-TW')} 以下`, 'down', { tab: 'bank' }); g.onUserChange(c.ownerId!); }
    return;
  }
  if (ratio <= BANK.safeAt) { c.callUntil = 0; g.notice(c.ownerId!, `「${c.name}」的價值回升，銀行停止催收`, 'up', { tab: 'bank' }); return; }
  if (g.meta.now < c.callUntil) return;
  c.callUntil = 0;
  g.sweep(c);
  if (c.treasury > 0) pay(g, c, Math.min(c.treasury, c.loan), '銀行扣款抵債');
  if (debtRatio(g, c) <= BANK.callAt) return;
  if (c.status === 'listed') { // 斷頭：賣老闆的股份抵債；剛好遇到黑天鵝時照平常的股價賣
    const price = Math.max(g.price(c), g.calmPrice(c)) * BANK.seize, most = Math.max(0, c.founderShares - Math.ceil(c.shares * BANK.seizeKeep));
    const want = Math.ceil((c.loan - collateral(g, c) * BANK.safeAt) / price), n = Math.min(most, Math.max(0, want));
    if (n > 0) {
      c.founderShares -= n;
      const paid = Math.min(c.loan, n * price);
      c.loan = round2(c.loan - paid);
      c.repaid = round2(c.repaid + paid);
      g.listVersion++;
      g.notice(c.ownerId!, `銀行賣掉你 ${n.toLocaleString('zh-TW')} 股「${c.name}」抵債，你的持股剩 ${((c.founderShares / c.shares) * 100).toFixed(1)}%`, 'down', { tab: 'bank' });
      g.event('crisis', 'down', `${c.name}還不出錢，銀行賣掉老闆的股份抵債`, c);
    }
    if (debtRatio(g, c) <= BANK.callAt) return;
  }
  g.goBust(c, '{c}欠銀行的錢還不出來，連招牌都被搬走了');
}

// ───────── 多間公司與集團 ─────────

/** 開下一間公司要準備的資金。 */
export const slotFee = (g: Game, u: User) => { const n = g.studiosOf(u.id).length; return n >= SLOTS.length ? null : SLOTS[n]!; };
export function needSlot(g: Game, u: User) {
  const fee = slotFee(g, u), list = g.studiosOf(u.id);
  need(fee !== null, `最多同時經營 ${SLOTS.length} 間公司`);
  need(!list.length || list.some((c) => c.status === 'listed'), '先讓一間公司上市，才能經營第二間');
  return fee;
}
/** 集團裡其他公司給這一間的加成。 */
export function groupBonus(g: Game, c: Company) {
  const u = c.ownerId ? g.users.get(c.ownerId) : null;
  return u?.group ? groupPct(c, g.studiosOf(u.id).filter((x) => x !== c)) : 0;
}
export function setGroup(g: Game, userId: number, rawName: unknown, logo: unknown) {
  const u = g.user(userId), first = !u.group, name = typeof rawName === 'string' ? rawName.trim() : '';
  need([...name].length >= 2 && [...name].length <= 8, '集團名稱要 2 到 8 個字');
  need(validLogo(logo), '沒有這個標誌');
  need(![...g.users.values()].some((x) => x !== u && x.group?.name === name), '已經有同名的集團');
  if (!u.group) {
    need(g.studiosOf(userId).length >= 2, '要有兩間以上的公司才能成立集團');
    needClear(u);
    need(u.cash >= GROUP.cost, '個人現金不夠');
    g.credit(userId, -GROUP.cost, 'fee', null);
  }
  const l = logo as Logo;
  u.group = { name, logo: { i: l.i, c: l.c, s: l.s } };
  if (first) {
    const firms = g.studiosOf(userId);
    g.event('group', 'up', `${u.name}成立「${groupTitle(name)}」，旗下有 ${firms.map((c) => c.name).join('、')}`, null, { impact: firms.flatMap((c) => { const x = groupBonus(g, c); return x ? [onSales(x, { of: c })] : []; }) });
  }
  g.listVersion++;
  g.dirty.users.add(userId);
}

// ───────── 買賣公司 ─────────

/** 用現在這批人馬估的價值；賣掉前先把人才叫回家，估價會立刻跟著掉。 */
const present = (g: Game, c: Company) => Math.max(0, g.fairValue({ ...c, ema: Math.min(c.ema, g.steady(c)) }));
/** 老闆的股份每股賣多少：現價、24 小時均價與目前人馬的價值取最低。賣公司和套現都用這個。 */
export const ownerPrice = (g: Game, c: Company) => Math.min(g.price(c), g.average(c), present(g, c) / c.shares);
/** 老闆全部股份的成交價。不能自己喊價，免得用高價或低價送錢。 */
export const salePrice = (g: Game, c: Company) => round2(c.founderShares * ownerPrice(g, c));
/** 整間賣給其他玩家的價錢：照公司真正的價值，不然股價還沒反映時等於半買半送。賣給創投是系統出錢，照股價。 */
export const dealPrice = (g: Game, c: Company) => round2(salePrice(g, c) * g.lift(c));
function needSellable(g: Game, c: Company) {
  need(c.status === 'listed', '上市的公司才能賣');
  need(g.meta.now - c.listedAt >= DEAL.listedMs, '上市滿 7 天才能賣');
  need(g.meta.now - c.dealAt >= DEAL.lockMs, '剛換手的公司 3 天後才能再賣');
  need(!g.meta.battles.some((b) => b.companyId === c.id), '經營權大戰還沒結束');
  need(!c.debtUntil && !c.callUntil, '負債或被催收中不能賣');
}
export function setForSale(g: Game, userId: number, on: unknown) {
  const c = g.ownStudio(userId);
  if (on === true) needSellable(g, c);
  c.forSale = on === true;
  if (c.forSale) g.event('deal', null, `${g.user(userId).name}要賣掉「${c.name}」，老闆的股份 ${Math.round((c.founderShares / c.shares) * 100)}% 等人接手`, c);
  g.touchCompany(c);
}
/** 公司換老闆：人才、員工、大樓、資金與貸款全部跟著公司走，盟約解除。沒有新老闆（賣給創投）時，人才回到市場。 */
function handOver(g: Game, c: Company, buyer: User | null) {
  const old = c.ownerId ? g.user(c.ownerId) : null;
  handPros(g, c, buyer);
  c.team = [];
  c.offer = null;
  c.cold = 0;
  c.forSale = false;
  c.dealAt = g.meta.now;
  c.repaid = 0; // 新老闆從接手時的欠款開始算
  freshStart(c);
  breakPacts(g, c);
  if (buyer) settleShorts(g, c, g.price(c), 'boss', buyer.id);
  if (buyer) { // 新老闆原本買的股票併進老闆股份
    const h = g.holding(buyer.id, c.id);
    if (h.qty) { c.founderShares += h.qty; g.setHolding(buyer.id, c.id, 0, 0); }
    c.tally = newTally(h.cost); // 收支從新老闆接手開始算；原本買股票的錢算投入
    for (const o of [...g.orders.values()]) if (o.companyId === c.id && o.userId === buyer.id) g.dropOrder(o);
  }
  c.ownerId = buyer?.id ?? null;
  Object.assign(c, { trouble: null, nextTrouble: 0, slack: 0, due: 0, leaving: [] }); // 前任老闆的麻煩不留給新老闆
  syncAll(g);
  if (old) { g.dirty.users.add(old.id); g.onUserChange(old.id); if (old.group && g.studiosOf(old.id).length < 2) old.group = null; }
  if (buyer) g.onUserChange(buyer.id);
  g.touchCompany(c);
}
export function buyCompany(g: Game, userId: number, companyId: unknown) {
  const u = g.user(userId), c = g.company(int(companyId, '找不到這家公司'));
  need(c.kind === 'studio' && c.forSale && c.ownerId, '這家公司沒有要賣');
  need(c.ownerId !== userId, '這是你自己的公司');
  needSellable(g, c);
  const seller = g.user(c.ownerId), price = dealPrice(g, c);
  needSlot(g, u);
  need(!u.deals.some((d) => d.with === seller.id && g.meta.now - d.t < 30 * DAY), '30 天內已經跟同一個人買賣過公司');
  need(u.cash >= price, `需要 ${Math.ceil(price).toLocaleString('zh-TW')}，個人現金不夠`);
  g.needOwn(u, price);
  g.credit(userId, -price, 'acquire', c);
  g.credit(seller.id, round2(price * (1 - DEAL.tax)), 'sold', c);
  seller.sold++;
  for (const [a, b] of [[u, seller], [seller, u]] as const) a.deals = [...a.deals, { with: b.id, t: g.meta.now }].slice(-10);
  handOver(g, c, u);
  c.tally.put += price;
  g.count(userId, 'deal');
  g.count(seller.id, 'deal');
  g.notice(seller.id, `${u.name}買下「${c.name}」，你拿到 ${Math.round(price * (1 - DEAL.tax)).toLocaleString('zh-TW')}`, 'up', { tab: 'assets' });
  g.event('deal', 'up', `${u.name}買下「${c.name}」，成為新老闆`, c);
  return { price };
}
/** 創投接手上市公司：之後由電腦經營，人才回到市場。 */
function toFund(g: Game, c: Company) {
  const worth = present(g, c);
  g.meta.claims = g.meta.claims.filter((k) => k.companyId !== c.id);
  handOver(g, c, null);
  c.kind = 'npc';
  c.leap = null;
  c.fund = c.report = Math.max(100, worth / CFG.peDays / g.cycle(c.industry));
  c.founderShares = 0;
  c.loan = 0;
  c.treasury = c.pending = c.works = 0;
  c.debtUntil = c.callUntil = c.buildUntil = 0;
  c.buffs = [];
}
/** 賣給創投：立刻成交，公司之後由電腦經營。 */
export function sellToFund(g: Game, userId: number) {
  const u = g.user(userId), c = g.ownStudio(userId);
  needSellable(g, c);
  const got = round2(salePrice(g, c) * DEAL.fund);
  toFund(g, c);
  u.sold++;
  g.credit(userId, got, 'sold', c);
  g.count(userId, 'deal');
  g.event('deal', null, `創投收購了「${c.name}」，之後由電腦經營`, c);
  return { got };
}

const num = (n: number) => n.toLocaleString('zh-TW');
/** 占全部股數的幾成，無條件進位；減掉一點點，免得小數誤差多算一股。 */
const part = (c: Company, x: number) => Math.ceil(c.shares * x - 1e-6);
const share = (n: number, c: Company) => `${Math.round((n / c.shares) * 1000) / 10}%`;
/** 套現一次最少、最多賣幾股。 */
export const cashRoom = (c: Company) => ({ least: part(c, CASHOUT.min), most: Math.max(0, Math.min(Math.floor(c.shares * CASHOUT.max), c.founderShares - part(c, CFG.founderFloor))) });
/** 老闆套現：賣掉自己一部分股份給市場，錢進個人口袋；持股變少，更容易被搶經營權。 */
export function cashOut(g: Game, userId: number, pct: unknown, qty?: unknown, seen?: unknown) {
  const c = g.ownStudio(userId);
  need(c.status === 'listed', '上市後才能賣老闆的股份');
  const n = qty === undefined ? Math.floor(c.shares * Number(pct)) : int(qty, '股數要是 1 以上的整數', MOST), { least, most } = cashRoom(c);
  need(qty !== undefined ? n >= least && n <= c.shares * CASHOUT.max : typeof pct === 'number' && pct >= CASHOUT.min && pct <= CASHOUT.max, qty !== undefined ? `一次可以賣 ${num(least)} 到 ${num(Math.floor(c.shares * CASHOUT.max))} 股` : `一次可以賣 ${CASHOUT.min * 100}% 到 ${CASHOUT.max * 100}% 的股份`);
  need(!c.debtUntil && !c.callUntil, '負債或被催收中不能套現');
  need(!c.warnUntil, '收到下市警告時不能套現');
  need(!c.forSale && !g.meta.battles.some((b) => b.companyId === c.id), '掛牌出售或經營權大戰期間不能套現');
  need(g.meta.now - c.dealAt >= DEAL.lockMs, '剛接手的公司 3 天後才能套現');
  const price = ownerPrice(g, c);
  need(price > 0, '公司現在不值錢，沒有人要買');
  needSeen(price, seen, 'down');
  need(n <= most, `賣完持股會低於 ${CFG.founderFloor * 100}%${most >= least ? `，現在最多賣 ${num(most)} 股` : ''}`);
  const got = round2(n * price * (1 - CASHOUT.tax));
  c.founderShares -= n;
  c.tally.mine += got;
  g.credit(userId, got, 'sold', c, n, round2(price));
  g.event('raise', 'down', `${g.user(userId).name}賣掉「${c.name}」${share(n, c)} 的股份套現，持股剩 ${Math.round((c.founderShares / c.shares) * 100)}%`, c);
  g.touchCompany(c);
  return { got, ownership: c.founderShares / c.shares };
}

/** 散戶手上的股數：沒有被任何玩家持有的流通股。 */
export const retailQty = (g: Game, c: Company) => Math.max(0, g.float(c) - g.heldTotal(c.id));
/** 買回一股多少錢：現價、最近 7 天最高的均價、目前人馬的價值取最高，再加一成。
 *  老闆決定得了自己公司的好壞，所以不能先把股價弄低再便宜買回，也不能先套現再低價接回來。 */
export const backPrice = (g: Game, c: Company) => round2(Math.max(g.price(c), g.average(c), Math.exp(c.peak.v), g.trueValue({ ...c, ema: Math.max(c.ema, g.steady(c)) }) / c.shares) * (1 + BUYBACK.premium));
/** 現在最多可以買回幾股：散戶手上有多少、外面至少要留多少。 */
const backMost = (g: Game, c: Company) => Math.max(0, Math.min(retailQty(g, c), g.float(c) - Math.ceil(c.shares * BUYBACK.float)));
/** 公司現金是負的也可以買回（使用者 2026-12-30）：花的是老闆自己的錢，畫面會提醒沒補上就會倒閉。 */
const backStop = (g: Game, c: Company) => c.callUntil ? '銀行催收中不能買回，先還銀行' : c.warnUntil ? '收到下市警告時不能買回' : c.forSale ? '掛牌出售中不能買回' : g.meta.battles.some((b) => b.companyId === c.id) ? '經營權大戰期間不能買回' : banned(g, c.ownerId!, c.id) ? '你剛買過自家的新聞，半小時內不能買回' : g.float(c) - Math.ceil(c.shares * BUYBACK.float) < part(c, BUYBACK.min) ? `外面至少要留 ${BUYBACK.float * 100}% 的股票，不能再買回` : retailQty(g, c) < part(c, BUYBACK.min) ? '散戶手上沒有股票可以買回了' : null;
/** 現在能不能買回、每股多少、最多幾股。 */
export const backRoom = (g: Game, c: Company) => ({ price: backPrice(g, c), least: part(c, BUYBACK.min), most: backMost(g, c), stop: backStop(g, c) });
/** 老闆用個人現金買回散戶的股票：總股數不變，錢付給散戶，不會進公司。其他玩家的股票動不到。 */
export function buyBack(g: Game, userId: number, pct: unknown, qty?: unknown, seen?: unknown) {
  const u = g.user(userId), c = g.ownStudio(userId);
  need(c.status === 'listed', '上市後才能買回股票');
  const { price, least, most, stop } = backRoom(g, c), want = qty === undefined ? Math.floor(c.shares * Number(pct)) : int(qty, '股數要是 1 以上的整數', MOST);
  need(qty !== undefined || (typeof pct === 'number' && pct >= BUYBACK.min && pct <= 1), `一次最少買回 ${BUYBACK.min * 100}% 的股份`);
  need(!stop, stop ?? '');
  need(qty === undefined || want >= least, `一次最少買回 ${num(least)} 股`);
  need(qty === undefined || want <= most, `現在最多只能再買回 ${num(most)} 股`);
  needSeen(price, seen, 'up');
  const n = Math.min(want, most);
  // 畫面上選的是整數百分比，散戶手上差幾股湊不滿也能成交
  need(n > 0 && want - most <= c.shares * 0.0002, `現在最多只能再買回 ${((most / c.shares) * 100).toFixed(1)}%`);
  const cost = round2(n * price);
  needClear(u);
  need(u.cash >= cost, `需要 ${Math.ceil(cost).toLocaleString('zh-TW')}，個人現金不夠`);
  c.founderShares += n;
  c.tally.put += cost;
  g.credit(userId, -cost, 'buyback', c, n, price);
  g.event('raise', 'up', `${u.name}自掏腰包買回「${c.name}」${share(n, c)} 的股份，持股變成 ${Math.round((c.founderShares / c.shares) * 100)}%`, c);
  g.touchCompany(c);
  return { qty: n, cost, ownership: c.founderShares / c.shares };
}

// ───────── 槓桿賠不出來，賣自己的公司 ─────────
// 使用者 2026-12-30：「我覺得應該是直接就把公司的股份賣掉啊」。上市的賣股份給散戶，價錢和老闆套現一樣；沒上市的沒有股份可以賣，先拿公司現金，不夠就整間賣給創投。

/** 沒上市的公司，創投願意付多少：估值扣掉開公司就有的 3 萬，再打 75 折。開張滿 7 天才有人買：新公司頭幾個小時估值就會漲好幾倍，不擋的話一直免費開、一直賣就能賺。 */
const privatePrice = (g: Game, c: Company, cash = 0) => g.meta.now - c.foundedAt < DEAL.listedMs ? 0 : round2(Math.max(0, present(g, c) - cash - LEVER.founding) * DEAL.fund);
const tillOf = (c: Company) => (c.wind ? 0 : Math.floor(Math.max(0, c.treasury)));
const fighting = (g: Game, c: Company) => g.meta.battles.some((b) => b.companyId === c.id); // 經營權大戰期間最多賣到剩 15%，開票後再賣
/** 這間公司現在賣掉能拿多少來還。 */
export const cashable = (g: Game, c: Company) => (c.status === 'listed' ? Math.max(0, c.founderShares - (fighting(g, c) ? part(c, CFG.founderFloor) : 0)) * ownerPrice(g, c) * (1 - CASHOUT.tax) : tillOf(c) + privatePrice(g, c, tillOf(c)));
/** 賣老闆的股份來還，最少留 keep 股；回傳賣了幾股。 */
function sellStake(g: Game, u: User, c: Company, keep: number) {
  const price = ownerPrice(g, c), n = price > 0 ? Math.min(c.founderShares - keep, Math.ceil(u.owed / (price * (1 - CASHOUT.tax)))) : 0;
  if (n <= 0) return 0;
  const got = round2(n * price * (1 - CASHOUT.tax));
  c.founderShares -= n;
  c.tally.mine += got;
  g.credit(u.id, got, 'sold', c, n, round2(price));
  return n;
}
/** 賣到夠還為止。先保住經營權：每間上市公司先賣到剩 15%，再拿沒上市公司的現金，還不夠才從便宜的開始整間放手。 */
export function sellFirms(g: Game, u: User) {
  const firms = g.studiosOf(u.id).sort((a, b) => cashable(g, a) - cashable(g, b));
  for (const c of firms) if (u.owed && c.status === 'listed') {
    const n = sellStake(g, u, c, part(c, CFG.founderFloor));
    if (!n) continue;
    g.notice(u.id, `槓桿賠的錢不夠付，賣掉你 ${num(n)} 股「${c.name}」，你的持股剩 ${share(c.founderShares, c)}`, 'down', { tab: 'company', firm: c.id });
    g.event('raise', 'down', `${u.name}開槓桿賠錢，「${c.name}」${share(n, c)} 的股份被賣掉，持股剩 ${Math.round((c.founderShares / c.shares) * 100)}%`, c);
    g.touchCompany(c);
  }
  for (const c of firms) if (u.owed && c.status === 'private') {
    if (c.pending >= 1 && !c.wind) g.at(c.id, () => g.collect(u.id)); // 先收成，能少賣就少賣
    const n = Math.min(tillOf(c), Math.ceil(u.owed));
    if (!n) continue;
    g.fund(c, -n, '拿去付槓桿賠的錢', 'none');
    c.tally.mine += n;
    g.credit(u.id, n, 'collect', c);
    g.notice(u.id, `槓桿賠的錢不夠付，從「${c.name}」拿了 ${num(n)} 公司現金`, 'down', { tab: 'company', firm: c.id });
  }
  for (const c of firms) if (u.owed && !fighting(g, c)) {
    if (c.status === 'listed') {
      const price = g.price(c);
      if (!sellStake(g, u, c, 0)) continue;
      const kept = c.founderShares;
      toFund(g, c);
      if (kept) { const h = g.holding(u.id, c.id); g.setHolding(u.id, c.id, h.qty + kept, round2(h.cost + kept * price), addBuy(h, g.meta.now)); } // 剩下的變成一般持股，和經營權大戰輸了一樣
      g.notice(u.id, `你的持股不到 ${CFG.founderFloor * 100}%，「${c.name}」由創投接手${kept ? `。你剩下的 ${num(kept)} 股變成一般持股` : ''}`, 'down', { tab: 'assets' });
      g.event('deal', 'down', `${u.name}開槓桿賠掉了「${c.name}」，之後由電腦經營`, c);
    } else {
      const got = privatePrice(g, c);
      if (got <= 0) continue;
      handOver(g, c, null);
      Object.assign(c, { status: 'retired', loan: 0, callUntil: 0, debtUntil: 0, wind: null });
      g.listVersion++;
      g.credit(u.id, got, 'sold', c);
      g.notice(u.id, `槓桿賠的錢不夠付，「${c.name}」整間賣給創投，賣了 ${num(Math.round(got))}`, 'down', { tab: 'assets' });
      g.event('deal', 'down', `${u.name}開槓桿賠掉了「${c.name}」，創投買走併進自己的公司`, c);
    }
  }
  if (firms.length && !g.studiosOf(u.id).length) backUp(g, u, firms[0]!);
}

// ───────── 經營權大戰 ─────────

const marketCap = (g: Game, c: Company) => c.shares * g.calmPrice(c) * g.lift(c); // 照公司真正的價值，股價還沒反映時也不會變便宜； 黑天鵝時不會變便宜，免得有人趁機搶公司
export const contestable = (c: Company) => c.status === 'listed' && c.kind === 'studio' && c.founderShares / c.shares < 0.5;

/** 發動挑戰要付的宣傳費。 */
export const billing = (g: Game, c: Company) => Math.round(marketCap(g, c) * DEAL.launchFee);
export function needLaunch(g: Game, u: User, c: Company) {
  const userId = u.id;
  need(c.ownerId !== userId, '這是你自己的公司');
  need(c.kind === 'studio' && c.ownerId, '只能挑戰其他玩家的公司');
  g.needFight(u, c);
  need(!allied(g, u, c), '盟友之間不能搶經營權，要先解除結盟');
  need(contestable(c), '老闆還握有一半以上的股份，搶不走');
  need(!c.forSale, '老闆正在賣公司，直接買下來就好');
  need(!g.meta.battles.some((b) => b.companyId === c.id), '已經有人在挑戰了，你可以選邊站');
  need(g.meta.now - c.battleAt >= DEAL.restMs, '剛打完一場，24 小時後才能再挑戰');
  need((c.losers[userId] ?? 0) <= g.meta.now, '你上次挑戰輸了，7 天後才能再來');
  need(g.studiosOf(userId).length < SLOTS.length, `最多同時經營 ${SLOTS.length} 間公司`);
  need(g.holding(userId, c.id).qty / c.shares >= DEAL.holdMin, `至少要持有 ${DEAL.holdMin * 100}% 的股份`);
  need(g.ownQty(userId, c) / c.shares >= DEAL.holdMin, '用補助金買的股份，不能拿來搶經營權');
  need(u.cash >= billing(g, c), `需要宣傳費 ${billing(g, c).toLocaleString('zh-TW')}，個人現金不夠`);
}
export function launch(g: Game, userId: number, companyId: unknown) {
  const u = g.user(userId), c = g.company(int(companyId, '找不到這家公司'));
  needLaunch(g, u, c);
  const fee = billing(g, c);
  g.pay(u, fee, 'battle', c);
  const b: Battle = { id: ++g.meta.serial, companyId: c.id, attacker: userId, until: g.meta.now + DEAL.battleMs, spend: { atk: { [userId]: fee }, def: {} }, votes: {} };
  g.meta.battles.push(b);
  g.count(userId, 'fight');
  g.notice(c.ownerId!, `${u.name}要搶走「${c.name}」的經營權！${DEAL.battleMs / HOUR} 小時後開票，快去拉票或出宣傳費`, 'down', { tab: 'power' });
  for (const [uid, m] of g.holdings) if (uid !== userId && uid !== c.ownerId && m.has(c.id)) g.notice(uid, `「${c.name}」爆發經營權大戰，你是股東，可以投票決定誰當老闆`, null, { tab: 'power' });
  g.event('battle', 'down', `經營權大戰開打！${u.name}挑戰「${c.name}」的老闆${g.user(c.ownerId!).name}`, c);
  g.touchCompany(c);
  return b;
}
const battleOf = (g: Game, id: unknown) => { const b = g.meta.battles.find((x) => x.id === id); need(b, '這場大戰已經結束了'); return b; };
export function vote(g: Game, userId: number, battleId: unknown, side: unknown) {
  const b = battleOf(g, battleId), c = g.company(b.companyId);
  need(side === 'atk' || side === 'def', '請選擇支持哪一邊');
  need(userId !== b.attacker && userId !== c.ownerId, '雙方老闆的票已經自動算進去了');
  need(!g.shielded(g.user(userId)), '保護期間不能投票');
  need(g.holding(userId, c.id).qty > 0, '你沒有這家公司的股票');
  need(g.ownQty(userId, c) > 0, '用補助金買的股份不能投票');
  b.votes[userId] = side;
}
/** 出宣傳費爭取散戶；雙方金額開票才公開。 */
export function campaign(g: Game, userId: number, battleId: unknown, side: unknown, rawAmount: unknown) {
  const b = battleOf(g, battleId), c = g.company(b.companyId), u = g.user(userId), amount = int(rawAmount, '請輸入金額');
  need(side === 'atk' || side === 'def', '請選擇支持哪一邊');
  need(!(userId === b.attacker && side === 'def') && !(userId === c.ownerId && side === 'atk'), '不能幫對手出錢');
  if (userId !== c.ownerId) g.needFighter(u); // 被打的人隨時能出錢；其他人跟別的出手一樣，免得開小號拿補助金灌宣傳費
  const room = Math.round(marketCap(g, c) * DEAL.campaignCap - total(b.spend[side]));
  need(amount <= room, `這一邊的宣傳費最多再出 ${Math.max(0, room).toLocaleString('zh-TW')}`);
  g.pay(u, amount, 'battle', c);
  b.spend[side][userId] = (b.spend[side][userId] ?? 0) + amount;
}
const total = (m: Record<number, number>) => Object.values(m).reduce((a, b) => a + b, 0);
/** 計票：玩家一股一票，散戶依雙方宣傳費的平方根比例分。 */
export function tally(g: Game, b: Battle) {
  const c = g.company(b.companyId), side = (s: 'atk' | 'def') => Object.entries(b.votes).reduce((n, [uid, v]) => n + (v === s ? g.ownQty(Number(uid), c) : 0), 0);
  const retail = Math.max(0, g.float(c) - g.heldTotal(c.id)), a = total(b.spend.atk), d = total(b.spend.def) + marketCap(g, c) * DEAL.retailBase, share = Math.sqrt(a) / (Math.sqrt(a) + Math.sqrt(d)); // 花四倍的錢只多一倍效果
  return { atk: g.ownQty(b.attacker, c) + side('atk') + retail * share, def: c.founderShares + side('def') + retail * (1 - share), retail, share, spendAtk: a, spendDef: total(b.spend.def) };
}
/** 公開的持股比例與每一邊還能出多少宣傳費；不透露雙方已經花了多少。 */
export function battleStakes(g: Game, b: Battle) {
  const c = g.company(b.companyId), side = (s: 'atk' | 'def') => Object.entries(b.votes).reduce((n, [uid, v]) => n + (v === s ? g.ownQty(Number(uid), c) : 0), 0), max = Math.round(marketCap(g, c) * DEAL.campaignCap);
  return { stake: { atk: (g.ownQty(b.attacker, c) + side('atk')) / c.shares, def: (c.founderShares + side('def')) / c.shares, retail: Math.max(0, g.float(c) - g.heldTotal(c.id)) / c.shares }, room: { atk: max, def: max } };
}
/** 唯一的公司被搶走，總資產不到東山再起金就補到那個數。要在股份變回一般持股之後才算，免得多發。
 *  公司現金會跟著公司給贏家，所以兩個人可以先把錢投進公司再互相搶，一直領補助；用領取間隔和「補助金不能付給其他玩家」擋住。 */
function backUp(g: Game, u: User, c: Company) {
  if (g.studiosOf(u.id).length || (u.rescuedAt && g.meta.now - u.rescuedAt < DEAL.rescueMs)) return;
  const gift = g.comeback(u, c);
  if (!gift) return;
  u.rescuedAt = g.meta.now;
  u.aid = Math.max(0, Math.min(round2(u.aid + gift), g.networth(u.id)));
  g.notice(u.id, `你的總資產不到 ${CFG.comeback.toLocaleString('zh-TW')}，補給你 ${Math.round(gift).toLocaleString('zh-TW')} 東山再起金。現在可以免費開一間新公司`, 'up', { tab: 'company' });
}
function settle(g: Game, b: Battle) {
  const c = g.companies.get(b.companyId), u = g.user(b.attacker);
  if (!c || c.status !== 'listed' || c.kind !== 'studio' || !c.ownerId) return;
  const t = tally(g, b), old = g.user(c.ownerId), pct = Math.round((t.atk / (t.atk + t.def)) * 100);
  c.battleAt = g.meta.now;
  if (t.atk <= t.def || g.studiosOf(u.id).length >= SLOTS.length) {
    c.losers[u.id] = g.meta.now + DEAL.loserMs;
    g.count(old.id, 'defend');
    g.notice(u.id, `經營權大戰輸了，得票 ${pct}%。7 天內不能再挑戰「${c.name}」`, 'down', { tab: 'power' });
    g.notice(old.id, `守住了！「${c.name}」還是你的，得票 ${100 - pct}%`, 'up', { tab: 'power' });
    g.event('battle', 'up', `${old.name}守住「${c.name}」，得票 ${100 - pct}%`, c);
    return g.touchCompany(c);
  }
  // 原老闆的股份變成一般持股，沒有被沒收
  const kept = c.founderShares, price = g.price(c);
  c.founderShares = 0;
  handOver(g, c, u);
  if (kept) { const h = g.holding(old.id, c.id); g.setHolding(old.id, c.id, h.qty + kept, round2(h.cost + kept * price), addBuy(h, g.meta.now)); } // 成本照開票當時的股價算，買入時間也算這一刻
  g.meta.claims.push({ companyId: c.id, buyer: u.id, from: old.id, until: g.meta.now + DEAL.takeMs });
  if (!g.studiosOf(old.id).length) old.safeUntil = Math.max(old.safeUntil, g.meta.now + DAY);
  g.count(u.id, 'conquer');
  g.notice(u.id, `你贏了！得票 ${pct}%，「${c.name}」連同人才都是你的了。48 小時內可以加價一成買下原老闆的股份`, 'up', { tab: 'power' });
  g.notice(old.id, `「${c.name}」和裡面的人才被${u.name}搶走了。你的 ${kept.toLocaleString('zh-TW')} 股還在，變成一般持股`, 'down', { tab: 'assets' });
  backUp(g, old, c);
  g.event('battle', 'down', `變天了！${u.name}以 ${pct}% 得票搶下「${c.name}」`, c);
}
/** 收購原老闆的股份，一股多少錢。 */
export const claimPrice = (g: Game, c: Company) => round2(Math.max(g.price(c), g.average(c)) * g.lift(c) * (1 + DEAL.takePremium));
/** 贏家加價一成，買下原老闆剩下的股份。 */
export function claimShares(g: Game, userId: number, companyId: unknown) {
  const x = g.meta.claims.find((k) => k.companyId === companyId && k.buyer === userId), u = g.user(userId);
  need(x, '收購權已經過期');
  const c = g.company(x.companyId), h = g.holding(x.from, c.id), locked = g.lockedQty(x.from, c.id);
  need(h.qty > 0, '對方已經沒有股份了');
  const price = claimPrice(g, c), cost = round2(h.qty * price);
  need(u.cash >= cost, `需要 ${Math.ceil(cost).toLocaleString('zh-TW')}，個人現金不夠`);
  g.needOwn(u, cost);
  if (locked) for (const o of [...g.orders.values()]) if (o.userId === x.from && o.companyId === c.id) g.dropOrder(o);
  const seller = g.user(x.from);
  seller.realized = round2(seller.realized + cost - h.cost);
  g.setHolding(x.from, c.id, 0, 0);
  g.credit(x.from, cost, 'buyout', c, h.qty, price, { cost: h.cost, bought: h.bought });
  g.credit(userId, -cost, 'acquire', c, h.qty, price);
  c.founderShares += h.qty;
  c.tally.put += cost;
  g.meta.claims = g.meta.claims.filter((k) => k !== x);
  g.notice(x.from, `${u.name}加價一成買走你在「${c.name}」的 ${h.qty.toLocaleString('zh-TW')} 股`, 'up', { tab: 'assets' });
  g.touchCompany(c);
  return { qty: h.qty, cost };
}
export function battleStep(g: Game) {
  const { meta } = g, due = meta.battles.filter((b) => b.until <= meta.now);
  if (due.length) { meta.battles = meta.battles.filter((b) => b.until > meta.now); for (const b of due) settle(g, b); }
  if (meta.claims.length) meta.claims = meta.claims.filter((k) => k.until > meta.now);
}
