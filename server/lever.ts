// 槓桿：放一筆押金，賺賠照押金的好幾倍算，做多做空都可以。數值在 shared/economy.ts 的 LEVER。
// 這是跟系統對賭的單子，不是真的股票：沒有分紅、沒有投票權、不占股數，但會推動股價：開倉、平倉都照自己推動後的平均價成交，見 force.ts。
// 所有單子合計賠到個人資產的 90% 就全部強制平倉：押金先賠，再扣現金、賣股票、賣自己公司的股份（server/owe.ts）。賺錢沒有上限。
// 個人資產就是畫面上的總資產（現金、股票、自己的公司，扣掉欠款），公司照現在賣得掉的價錢算，不然會賠到付不出來；隨時照現在的算：開倉後把錢給別人，會提早強制平倉。
import type { Can, GainView } from '../shared/api.ts';
import { DAY, LEVER, leverMerge, leverStop, leverQty, leverWorth, round2, type Lever } from '../shared/economy.ts';
import { outPrice, pushBy } from './force.ts';
import { gainView } from './gains.ts';
import { GameError, int, MOST, need, needSeen, type Company, type Game, type LeverEnd, type User } from './game.ts';
import { cashable } from './money.ts';
import { charge, needClear, sellOff } from './owe.ts';
import { pressed } from './politics.ts';
import { ringStep } from './ring.ts';

const FAST = '股價剛剛動得太快，等幾分鐘再開', WILD = '整個股市剛剛動得太快，等幾分鐘再開';
const num = (n: number) => Math.round(n).toLocaleString('zh-TW'), side = (l: Pick<Lever, 'dir'>) => (l.dir > 0 ? '做多' : '做空');
/** 所有人在這家公司的槓桿單。 */
export const leversOn = (g: Game, companyId: number) => [...g.users.values()].flatMap((u) => { const l = u.levers[companyId]; return l ? [{ u, l }] : []; });
/** 真的賠得起多少：全部身家（槓桿單照現在的賺賠算）；領過補助金的人扣掉補助金，再扣掉開公司就有的估值，不扣的話開一間公司就能把補助金洗成自己的錢。 */
export const leverOff = (g: Game, u: User) => u.aid + g.studiosOf(u.id).reduce((n, c) => n + Math.max(0, g.stake(c) - cashable(g, c)), 0);
const means = (g: Game, u: User) => g.networth(u.id) - leverOff(g, u);
/** 一張單現在賺賠多少；全部單子合計賺賠多少。 */
const pnl = (g: Game, id: string | number, l: Lever) => leverWorth(l, outPrice(g, g.company(Number(id)), l)) - l.margin;
const paperOf = (g: Game, u: User) => Object.entries(u.levers).reduce((n, [id, l]) => n + pnl(g, id, l), 0);
/** 全部槓桿單合計最多賠多少。個人資產不算槓桿單現在的賺賠；領過補助金的人不算補助金。網頁的 store.ts 有一樣的算式。 */
export const leverLimit = (g: Game, u: User) => Math.max(0, round2(LEVER.lose * (means(g, u) - paperOf(g, u))));
/** 還能放多少押金。 */
const spare = (g: Game, u: User) => Math.floor(means(g, u) - LEVER.part * Object.values(u.levers).reduce((n, l) => n + l.margin, 0));
export const leverOwn = (g: Game, u: User) => Math.max(0, Math.floor(spare(g, u) / LEVER.part));
/** 還能再開多少股票金額。 */
const notional = (g: Game, u: User) => Object.entries(u.levers).reduce((n, [id, l]) => n + l.qty * g.price(g.company(Number(id))), 0);
/** 全部單子的股票金額在個人資產幾倍以內：股價被推到底也賠得起，不管開多大都可以。 */
const wideRoom = (g: Game, u: User) => Math.floor(LEVER.wide * means(g, u) - notional(g, u));
export const leverBook = (g: Game, u: User) => Math.max(0, Math.floor(LEVER.book * means(g, u) - notional(g, u)));
/** 超過的人，同一檔同方向加起來只能占流通股的幾成；這個人手上每一檔都要看。 */
function crowdRoom(g: Game, u: User, c: Company, dir: Lever['dir']) {
  const left = (x: Company, d: Lever['dir']) => LEVER.crowd * g.float(x) * g.price(x) - leversOn(g, x.id).reduce((n, o) => n + (o.l.dir === d && (o.u === u || notional(g, o.u) > LEVER.wide * means(g, o.u)) ? o.l.qty * g.price(x) : 0), 0);
  return Object.entries(u.levers).some(([id, l]) => Number(id) !== c.id && left(g.company(Number(id)), l.dir) < 0) ? 0 : Math.floor(left(c, dir));
}
/** 這一檔、這個方向，還能再開多少股票金額。 */
export const sideBook = (g: Game, u: User, c: Company, dir: Lever['dir']) => Math.max(0, Math.min(leverBook(g, u), Math.max(crowdRoom(g, u, c, dir), wideRoom(g, u))));
const shortOf = (g: Game, u: User) => `${u.aid ? '補助金不能拿來開槓桿' : '你的資產不夠'}。再賺 ${num(LEVER.part - spare(g, u))} 就能開`;
/** 現在最高幾倍：大事件倒數中的那一檔會降低。 */
export const leverMost = (g: Game, c: Company) => (g.meta.mega?.companyId === c.id ? LEVER.mega : Math.max(...LEVER.times));

/** 能不能開。看得出接下來往哪邊走的時候都不能開，不然高倍數就是穩賺。
 *  理由只能用已經公開的消息和看得到的股價；還沒發快報的飆漲不能直接擋，擋了等於洩漏。 */
export function needLever(g: Game, u: User, c: Company, dir?: Lever['dir']) {
  const { meta } = g, { now } = meta;
  needClear(u);
  need(c.kind === 'npc', '只有電腦公司的股票能開槓桿');
  need(c.status === 'listed', '上市的公司才能開槓桿');
  need(now - c.dealAt >= 7 * DAY, '這家公司剛換老闆，7 天內不能開槓桿');
  need(!pressed(g, u.id, c.id), '你買過這家公司的新聞，24 小時內不能對它開槓桿');
  need(!meta.crises.some((x) => x.id === c.id), '財務危機中，不能開槓桿');
  need(!meta.drifts.some((d) => d.target === 'tide' && d.from! < now && now < d.until && d.until - d.from! <= 5 * 60_000), WILD); // 黑天鵝、反彈、牛市結束：股價一動就擋，不然跟著追幾乎必中。剛排好、還沒動的那一秒不能擋，擋了等於洩漏
  need(g.swing(0, 5) <= LEVER.tide, WILD);
  need(LEVER.fast.every(([m, x]) => g.swing(c.id, m) <= x), FAST);
  const tips = meta.tips.filter((x) => (x.id === c.id || x.industry === c.industry) && now < x.until);
  need(!tips.some((x) => x.by === u.id), '這檔的消息是你先知道的，漲完才能開槓桿');
  const ways = new Set(tips.filter((x) => x.dir && x.from <= now).map((x) => x.dir));
  need(dir ? !ways.has(dir) : ways.size < 2, ways.size > 1 ? '好消息、壞消息都剛出來，晚點才能開槓桿' : `剛有${ways.has(1) ? '好消息，現在只能做空' : '壞消息，現在只能做多'}`);
}
/** 剛有大消息，哪個方向先不能開；0 是都可以。 */
export const leverShut = (g: Game, c: Company) => g.meta.tips.find((x) => x.dir && (x.id === c.id || x.industry === c.industry) && x.from <= g.meta.now && g.meta.now < x.until)?.dir ?? 0;
export function leverView(g: Game, u: User, c: Company): Can & { most: number; shut: 0 | 1 | -1; own: number; book: [long: number, short: number] } {
  const base = { book: [sideBook(g, u, c, 1), sideBook(g, u, c, -1)] as [number, number], most: leverMost(g, c), shut: leverShut(g, c), own: leverOwn(g, u) };
  try { needLever(g, u, c); need(base.own !== 0, shortOf(g, u)); return { ...base, ok: true }; } catch (e) { if (e instanceof GameError) return { ...base, ok: false, why: e.message }; throw e; }
}

/** 開倉；已經有單就是加碼：方向和倍數要一樣，開倉價拉成平均。raw 是玩家送來的：dir 做多或做空、times 倍數、margin 押金、seen 他看到的股價。 */
export function openLever(g: Game, userId: number, companyId: number, raw: { dir?: unknown; times?: unknown; margin?: unknown; seen?: unknown }) {
  const u = g.user(userId), c = g.company(companyId), { dir, times } = raw;
  need(dir === 1 || dir === -1, '請選擇做多或做空');
  needLever(g, u, c, dir);
  need(typeof times === 'number' && (LEVER.times as readonly number[]).includes(times), '請選擇倍數');
  const old = u.levers[c.id];
  need(!old || (old.dir === dir && old.times === times), old ? `你在這檔已經${side(old)} ${old.times} 倍，加碼的方向和倍數要一樣` : '');
  need(times <= leverMost(g, c), `大事件倒數中，這檔最高 ${LEVER.mega} 倍`);
  const margin = int(raw.margin, '押金要是 1 以上的整數', MOST), now = g.price(c), qty = leverQty(margin, times, now), all = leverBook(g, u), book = sideBook(g, u, c, dir);
  needSeen(now, raw.seen, dir > 0 ? 'up' : 'down', Math.min(0.02, 0.1 / times));
  need(u.cash >= margin, '現金不夠付押金');
  const own = leverOwn(g, u);
  need(own >= margin, own ? `你的押金最多 ${num(own)}` : shortOf(g, u));
  need(qty >= 1, `押金太少，至少要 ${Math.ceil(now / times).toLocaleString('zh-TW')}`);
  need(margin * times <= all, `槓桿單的股票金額合計最多是你資產的 ${LEVER.book} 倍，${times} 倍現在押金最多 ${num(Math.floor(all / times))}`);
  need(margin * times <= book, `這檔${side({ dir })}的高倍單太多了，${times} 倍現在押金最多 ${num(Math.floor(book / times))}。全部槓桿單的股票金額在資產 ${LEVER.wide} 倍以內就不受限`);
  const at = pushBy(g, c, dir, qty, 'open', u), l: Lever = { dir, times, qty, margin, entry: at, paid: round2(qty * at * LEVER.fee), at: g.meta.now, fed: g.meta.now, warned: false }; // 先成交，才知道真的開在多少
  if (old) { feed(g, old, now); Object.assign(l, leverMerge(old, l), { at: old.at, last: l.at }); } // 舊的利息先算到現在，再合成一張
  u.levers[c.id] = l;
  g.credit(userId, -margin, 'lever', c, qty, at);
  g.count(userId, 'trade');
  leverStep(g);
  return { ...l, total: margin, stop: leverStop(l, leverLimit(g, u) + paperOf(g, u) - (u.levers[c.id] ? pnl(g, c.id, l) : 0)) * (g.price(c) / outPrice(g, c, l)) };
}

/** 平倉。拿回的錢是負的，代表賠超過押金：先扣現金，再賣股票，還不夠的變成欠款。帳本記全部要付的錢，和總資產少掉的一樣多。 */
function close(g: Game, u: User, c: Company, end: LeverEnd, set?: number): GainView & { seized: number } {
  const l = u.levers[c.id]!;
  feed(g, l, set ?? outPrice(g, c, l));
  delete u.levers[c.id];
  const price = set ?? pushBy(g, c, l.dir, l.qty, 'close', u), back = round2(leverWorth(l, price)); // set：公司倒閉、下市，照指定的價格，不推動股價
  u.realized = round2(u.realized + back - l.margin);
  const rest = back < 0 ? charge(g, u, -back) : 0, lever = { dir: l.dir, times: l.times, entry: l.entry, paid: round2(l.paid + l.qty * price * LEVER.fee), end, owed: rest };
  g.credit(u.id, back, 'unlever', c, l.qty, price, { cost: l.margin, bought: [l.at, l.last ?? l.at], lever });
  const row = g.dirty.ledger.at(-1)!;
  if (rest) {
    sellOff(g, u);
    lever.owed = Math.min(rest, u.owed);
    g.notice(u.id, u.owed ? `槓桿賠的錢還不夠付，欠 ${num(u.owed)}。之後的收入會全部拿來還` : '槓桿賠的錢，現金不夠付，賣了你的資產來還', 'down', { tab: 'assets' });
  }
  return { ...gainView(row, c.name), seized: set === undefined ? ringStep(g, u, c, l, round2(back - l.margin)) : 0 };
}
export function closeLever(g: Game, userId: number, companyId: number) {
  const u = g.user(userId), c = g.company(companyId);
  need(u.levers[c.id], '你在這檔股票沒有槓桿單，可能已經自動平倉');
  const sale = close(g, u, c, 'self');
  leverStep(g);
  g.count(userId, 'trade');
  return { sale, total: sale.amount };
}
const told = (g: Game, u: User, c: Company, gain: number, why: string) => g.notice(u.id, `「${c.name}」${why}，槓桿單自動平倉，這筆${gain < 0 ? '賠' : '賺'} ${num(Math.abs(gain))}`, gain < 0 ? 'down' : 'up', { tab: 'assets' });

/** 公司倒閉、讓出席位：照指定的價格結束。 */
export function settleLevers(g: Game, c: Company, price: number, end: 'bust' | 'retire') {
  for (const { u } of leversOn(g, c.id)) if (u.levers[c.id]) told(g, u, c, close(g, u, c, end, price).gain!, end === 'bust' ? '倒閉了' : '下市了');
}
/** 借錢的費用：照持有的時間算，算到現在。 */
function feed(g: Game, l: Lever, price: number) { l.paid += (l.qty * price * LEVER.daily * (g.meta.now - l.fed)) / DAY; l.fed = g.meta.now; }
/** 每分鐘算一次借錢的費用，平倉時再補算不到一分鐘的。 */
export function leverFees(g: Game) {
  for (const u of g.users.values()) for (const [id, l] of Object.entries(u.levers)) { feed(g, l, g.price(g.company(Number(id)))); g.dirty.users.add(u.id); }
}
const busy = new Set<User>(); // 正在成交到一半的人：錢還沒算清楚，先不看他該不該強制平倉
/** 全部照現價平倉；賺的先平，拿回的錢才能付賠的。 */
function closeAll(g: Game, u: User, why: string) {
  busy.add(u);
  try { for (const [id, l] of Object.entries(u.levers).sort((a, b) => pnl(g, ...b) - pnl(g, ...a))) if (u.levers[Number(id)]) { const c = g.company(Number(id)); told(g, u, c, close(g, u, c, 'auto').gain!, `${side(l)} ${l.times} 倍，${why}`); } } finally { busy.delete(u); }
}
/** 領東山再起金之前：有單子賠超過押金的先全部結清，不然補助會照負的身家算，等於系統幫忙付賠的錢。 */
export const cutForBust = (g: Game, u: User) => { if (Object.values(u.levers).length && Object.entries(u.levers).some(([id, l]) => pnl(g, id, l) < -l.margin)) closeAll(g, u, '你的公司沒了'); };
/** 每一步、每次有人推動股價都看：合計賠到個人資產的 90% 就全部強制平倉，離線也一樣；押金賠光先通知一次。skip：正在開倉的人，推到一半時還不能算他。 */
export function leverStep(g: Game, skip?: User) {
  if (skip && !busy.has(skip)) { busy.add(skip); try { return leverStep(g); } finally { busy.delete(skip); } } // 別人倒下時又會再看一次，那時也要跳過他
  for (const u of g.users.values()) {
    if (busy.has(u) || !Object.keys(u.levers).length) continue;
    const loss = -paperOf(g, u);
    if (loss > 0 && loss >= leverLimit(g, u)) { closeAll(g, u, `槓桿合計賠了 ${num(loss)}，到上限了`); continue; }
    for (const [id, l] of Object.entries(u.levers)) if (!l.warned && pnl(g, id, l) <= -l.margin) {
      l.warned = true;
      g.dirty.users.add(u.id);
      g.notice(u.id, `你${side(l)}的「${g.company(Number(id)).name}」${l.times} 倍，押金賠光了。再賠會扣你的現金，不夠就賣你的股票和公司股份，合計賠到 ${num(leverLimit(g, u))} 才強制平倉`, 'down', { sheet: Number(id) });
    }
  }
}
