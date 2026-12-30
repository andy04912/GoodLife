// 槓桿：放一筆押金，賺賠照押金的好幾倍算，做多做空都可以。數值在 shared/economy.ts 的 LEVER。
// 這是跟系統對賭的單子，不是真的股票：沒有分紅、沒有投票權、不占股數，也不會推動股價。
// 一張單最多賠押金的 3 倍：押金先賠，再扣現金，不夠的變成欠款（server/owe.ts）。賺錢沒有上限。
// 開之前要賠得起，賠到身家見底也強制平倉：不然用沒錢的小號一多一空，賺的拿走、賠的欠著不還，就能憑空生錢。
import type { Can, GainView } from '../shared/api.ts';
import { DAY, HOUR, LEVER, OWE, leverAt, leverQty, leverWorth, round2, type Lever } from '../shared/economy.ts';
import { gainView } from './gains.ts';
import { GameError, int, MOST, need, needSeen, type Company, type Game, type LeverEnd, type User } from './game.ts';
import { charge, needClear } from './owe.ts';
import { banned } from './politics.ts';

const FAST = '股價剛剛動得太快，等幾分鐘再開', WILD = '整個股市剛剛動得太快，等幾分鐘再開';
const num = (n: number) => Math.round(n).toLocaleString('zh-TW'), side = (l: Pick<Lever, 'dir'>) => (l.dir > 0 ? '做多' : '做空');
/** 所有人在這家公司的槓桿單。 */
export const leversOn = (g: Game, companyId: number) => [...g.users.values()].flatMap((u) => { const l = u.levers[companyId]; return l ? [{ u, l }] : []; });
/** 還能開到幾股：每人、全部玩家各有上限。 */
export function leverRoom(g: Game, c: Company) {
  const float = g.float(c), all = leversOn(g, c.id).reduce((n, x) => n + x.l.qty, 0);
  return Math.max(0, Math.floor(Math.min(float * LEVER.cap, float * LEVER.total - all)));
}
/** 真的賠得起多少：全部身家（槓桿單照現在的賺賠算）；領過補助金的人扣掉補助金，再扣掉開公司就有的估值，不扣的話開一間公司就能把補助金洗成自己的錢。 */
const means = (g: Game, u: User) => g.networth(u.id) - (u.aid ? u.aid + LEVER.founding : 0);
/** 其他槓桿單還可能再賠多少，要先留著。 */
const risk = (g: Game, u: User) => Object.entries(u.levers).reduce((n, [id, l]) => n + leverWorth(l, g.price(g.company(Number(id)))) + (LEVER.lose - 1) * l.margin, 0);
const spare = (g: Game, u: User) => Math.floor(means(g, u) - risk(g, u));
/** 押金最多多少：賠到底是押金的 3 倍，全部身家要付得出來。 */
export const leverOwn = (g: Game, u: User) => Math.max(0, Math.floor(spare(g, u) / LEVER.lose));
const shortOf = (g: Game, u: User) => `${u.aid ? '補助金不能拿來開槓桿' : '你的身家賠不起'}。再賺 ${num(LEVER.lose - spare(g, u))} 就能開`;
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
  need(!banned(g, u.id, c.id), '你剛買過這家公司的新聞，24 小時內不能買賣它的股票');
  need(!u.levers[c.id], '這檔股票你已經有槓桿單，先平倉才能再開');
  need(!meta.crises.some((x) => x.id === c.id), '財務危機中，不能開槓桿');
  need(!meta.hot.some((h) => h.id === c.id && h.from <= now), '正在飆漲，不能開槓桿');
  need(c.lendAt <= now, `股價剛大漲過，${Math.ceil((c.lendAt - now) / HOUR)} 小時後才能開槓桿`);
  need(!meta.ads.some((a) => a.target === c.id && now - a.t < LEVER.adMs), FAST); // 不說是新聞：說了等於告訴大家那則是買來的
  need(now - meta.omenAt >= LEVER.omenMs, '市場上有不好的傳聞，過幾個小時才能開槓桿');
  need(!meta.drifts.some((d) => d.target === 'tide' && d.from! < now && now < d.until && d.until - d.from! <= 5 * 60_000), WILD); // 黑天鵝、反彈、牛市結束：股價一動就擋，不然跟著追幾乎必中。剛排好、還沒動的那一秒不能擋，擋了等於洩漏
  need(g.swing(0, 5) <= LEVER.tide, WILD);
  need(LEVER.fast.every(([m, x]) => g.swing(c.id, m) <= x), FAST);
  const tips = meta.tips.filter((x) => (x.id === c.id || x.industry === c.industry) && now < x.until);
  need(!tips.some((x) => x.by === u.id), '這檔的消息是你先知道的，漲完才能開槓桿');
  need(!tips.some((x) => !x.dir && x.from <= now), '剛有快報，股價還在漲，晚點才能開槓桿');
  const ways = new Set(tips.filter((x) => x.dir && x.from <= now).map((x) => x.dir));
  need(dir ? !ways.has(dir) : ways.size < 2, ways.size > 1 ? '好消息、壞消息都剛出來，晚點才能開槓桿' : `剛有${ways.has(1) ? '好消息，現在只能做空' : '壞消息，現在只能做多'}`);
}
/** 剛有大消息，哪個方向先不能開；0 是都可以。 */
export const leverShut = (g: Game, c: Company) => g.meta.tips.find((x) => x.dir && (x.id === c.id || x.industry === c.industry) && x.from <= g.meta.now && g.meta.now < x.until)?.dir ?? 0;
export function leverView(g: Game, u: User, c: Company): Can & { room: number; most: number; shut: 0 | 1 | -1; own: number } {
  const base = { room: 0, most: leverMost(g, c), shut: leverShut(g, c), own: leverOwn(g, u) };
  try { needLever(g, u, c); need(base.own !== 0, shortOf(g, u)); return { ...base, ok: true, room: leverRoom(g, c) }; } catch (e) { if (e instanceof GameError) return { ...base, ok: false, why: e.message }; throw e; }
}

/** 開倉。raw 是玩家送來的：dir 做多或做空、times 倍數、margin 押金、seen 他看到的股價。 */
export function openLever(g: Game, userId: number, companyId: number, raw: { dir?: unknown; times?: unknown; margin?: unknown; seen?: unknown }) {
  const u = g.user(userId), c = g.company(companyId), { dir, times } = raw;
  need(dir === 1 || dir === -1, '請選擇做多或做空');
  needLever(g, u, c, dir);
  need(typeof times === 'number' && (LEVER.times as readonly number[]).includes(times), '請選擇倍數');
  need(times <= leverMost(g, c), `大事件倒數中，這檔最高 ${LEVER.mega} 倍`);
  const margin = int(raw.margin, '押金要是 1 以上的整數', MOST), entry = g.price(c), qty = leverQty(margin, times, entry), room = leverRoom(g, c);
  needSeen(entry, raw.seen, dir > 0 ? 'up' : 'down', Math.min(0.02, 0.1 / times));
  need(u.cash >= margin, '現金不夠付押金');
  const own = leverOwn(g, u);
  need(own >= margin, own ? `最多會賠押金的 ${LEVER.lose} 倍，你賠得起的押金最多 ${num(own)}` : shortOf(g, u));
  need(qty >= 1, `押金太少，至少要 ${Math.ceil(entry / times).toLocaleString('zh-TW')}`);
  need(qty <= room, room ? `這檔 ${times} 倍，押金最多 ${Math.floor((room * entry) / times).toLocaleString('zh-TW')}` : '這檔股票的槓桿額度用完了');
  const l: Lever = { dir, times, qty, margin, entry, paid: round2(qty * entry * LEVER.fee), at: g.meta.now, fed: g.meta.now, warned: false };
  u.levers[c.id] = l;
  g.credit(userId, -margin, 'lever', c, qty, entry);
  g.count(userId, 'trade');
  return { ...l, total: margin, stop: leverAt(l, 1 - LEVER.lose) };
}

/** 平倉。拿回的錢是負的，代表賠超過押金：先扣現金，不夠的變成欠款。帳本記全部要付的錢，和總資產少掉的一樣多。 */
function close(g: Game, u: User, c: Company, price: number, end: LeverEnd): GainView {
  const l = u.levers[c.id]!;
  feed(g, l, price);
  const back = round2(leverWorth(l, price));
  delete u.levers[c.id];
  u.realized = round2(u.realized + back - l.margin);
  const owed = back < 0 ? charge(g, u, -back) : 0;
  g.credit(u.id, back, 'unlever', c, l.qty, price, { cost: l.margin, bought: [l.at, l.at], lever: { dir: l.dir, times: l.times, entry: l.entry, paid: round2(l.paid + l.qty * price * LEVER.fee), end, owed } });
  if (owed) g.notice(u.id, `槓桿賠超過押金，現金不夠付，欠 ${num(u.owed)}。${OWE.graceMs / HOUR} 小時內沒還清，會賣掉你的股票來還`, 'down', { tab: 'assets' });
  return gainView(g.dirty.ledger.at(-1)!, c.name);
}
export function closeLever(g: Game, userId: number, companyId: number) {
  const u = g.user(userId), c = g.company(companyId);
  need(u.levers[c.id], '你在這檔股票沒有槓桿單，可能已經自動平倉');
  const sale = close(g, u, c, g.price(c), 'self');
  g.count(userId, 'trade');
  return { sale, total: sale.amount };
}
const told = (g: Game, u: User, c: Company, gain: number, why: string) => g.notice(u.id, `「${c.name}」${why}，槓桿單自動平倉，這筆${gain < 0 ? '賠' : '賺'} ${num(Math.abs(gain))}`, gain < 0 ? 'down' : 'up', { tab: 'assets' });

/** 公司倒閉、讓出席位：照指定的價格結束。 */
export function settleLevers(g: Game, c: Company, price: number, end: 'bust' | 'retire') {
  for (const { u } of leversOn(g, c.id)) told(g, u, c, close(g, u, c, price, end).gain!, end === 'bust' ? '倒閉了' : '下市了');
}
/** 大事件揭曉前一刻：倍數太高的先照現價平倉。 */
export function cutForMega(g: Game, c: Company) {
  for (const { u, l } of leversOn(g, c.id)) if (l.times > LEVER.mega) told(g, u, c, close(g, u, c, g.price(c), 'mega').gain!, `大事件要揭曉，超過 ${LEVER.mega} 倍的先結束`);
}
/** 有人買這家公司的新聞：股價還沒動之前全部照現價平倉。不然先用小號開好槓桿，再花小錢買新聞，就是穩賺。 */
export function cutForAd(g: Game, c: Company) {
  for (const { u } of leversOn(g, c.id)) told(g, u, c, close(g, u, c, g.price(c), 'ad').gain!, '股價突然要大動');
}
/** 借錢的費用：照持有的時間算，算到現在。 */
function feed(g: Game, l: Lever, price: number) { l.paid += (l.qty * price * LEVER.daily * (g.meta.now - l.fed)) / DAY; l.fed = g.meta.now; }
/** 每分鐘算一次借錢的費用，平倉時再補算不到一分鐘的。 */
export function leverFees(g: Game) {
  for (const u of g.users.values()) for (const [id, l] of Object.entries(u.levers)) { feed(g, l, g.price(g.company(Number(id)))); g.dirty.users.add(u.id); }
}
/** 每一步都看：賠到押金的 3 倍、或賠到身家見底就強制平倉，離線也一樣；押金賠光先通知一次。 */
export function leverStep(g: Game) {
  for (const u of g.users.values()) for (const [id, l] of Object.entries(u.levers) as [string, Lever][]) {
    const c = g.company(Number(id)), price = g.price(c), worth = leverWorth(l, price);
    if (worth <= (1 - LEVER.lose) * l.margin) told(g, u, c, close(g, u, c, price, 'auto').gain!, `${side(l)} ${l.times} 倍，賠到押金的 ${LEVER.lose} 倍`);
    else if (worth < 0 && means(g, u) <= 0) told(g, u, c, close(g, u, c, price, 'broke').gain!, `${side(l)} ${l.times} 倍，你的身家快賠光了`);
    else if (worth <= 0 && !l.warned) {
      l.warned = true;
      g.dirty.users.add(u.id);
      g.notice(u.id, `你${side(l)}的「${c.name}」${l.times} 倍，押金賠光了。再賠會扣你的現金，股價到 ${leverAt(l, 1 - LEVER.lose).toFixed(2)} 強制平倉`, 'down', { sheet: c.id });
    }
  }
}
