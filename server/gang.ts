// 大家一起壓低一家玩家公司的股價：揪團抵制、放空報告。數字在 shared/arena.ts 的 GANG。
// 出手的人都公開。費用付給系統直接消失，不會跑到任何人手上；都不打市場信心，所以不會讓公司更快下市。
import type { Effect, GangView, SiegeView } from '../shared/api.ts';
import { GANG } from '../shared/arena.ts';
import { HOUR } from '../shared/economy.ts';
import { fame } from './career.ts';
import { GameError, int, need, type Company, type Game, type User } from './game.ts';
import { grow, onPrice, onSales } from './impact.ts';
import { allied, cap, flagship, push } from './politics.ts';

const RAMP = 20 * 60_000; // 股價花多久反映，跟買新聞一樣
/** 一家公司正在被抵制、被放空的狀況。log：誰出過手，用來擋買賣。 */
export interface Gang {
  boycott: { until: number; who: number[] } | null;
  report: { by: number; at: number; due: number; open: boolean; done: number; won: boolean } | null; // done：揭曉的時間；won：老闆拆穿了
  rest: { boycott: number; report: number }; // 最早什麼時候可以再來一次
  log: { by: number; t: number }[];
}
export const newGang = (): Gang => ({ boycott: null, report: null, rest: { boycott: 0, report: 0 }, log: [] });

const money = (n: number) => Math.round(n).toLocaleString('zh-TW'), pct = (x: number) => `${Math.round(x * 100)}%`;
const BUFF = '全城抵制', OWN = '忙著抵制別人';
const DROP = Math.log(1 - GANG.first), MISS = Math.log(1 - GANG.next), BACK = Math.log(1 + GANG.back) - DROP;
const boycottOf = (g: Game, c: Company) => (c.gang.boycott && c.gang.boycott.until > g.meta.now ? c.gang.boycott : null);
const drop = (n: number) => GANG.each * n;
/** 放空報告壓著（或撐著）股價多少，對數；揭曉滿一天後放掉，股價自己慢慢回去。 */
export function rumor(g: Game, c: Company) {
  const r = c.gang.report, { now } = g.meta;
  if (!r || (r.done && now >= r.done + GANG.stayMs)) return 0;
  return DROP * Math.min(1, (now - r.at) / RAMP) + (r.done ? (r.won ? BACK : MISS) * Math.min(1, (now - r.done) / RAMP) : 0);
}
const recent = (g: Game, userId: number, c: Company, ms: number) => c.gang.log.some((x) => x.by === userId && g.meta.now - x.t < ms);
/** 剛抵制它或發過它的報告：先不能買它的股票，免得自己打低自己撿便宜。 */
export const shunned = (g: Game, userId: number, c: Company) => recent(g, userId, c, GANG.noBuyMs);
export const needBuy = (g: Game, userId: number, c: Company) => need(!shunned(g, userId, c), `你剛號召大家看衰「${c.name}」，${GANG.noBuyMs / HOUR} 小時內不能買它的股票`);
/** 做空玩家公司的規則：公司本來就一直成長，所以不看漲了多少，只擋「一定會退」的時候。 */
export function needBear(g: Game, u: User, c: Company) {
  const { now } = g.meta, r = c.gang.report;
  need(!recent(g, u.id, c, GANG.noShortMs), `你剛對這家公司出手，${GANG.noShortMs / HOUR} 小時內不能做空它`);
  need(!r || r.done || r.due - now > GANG.lateMs, '放空報告快揭曉了，借不到股票');
  need(!(r?.done && r.won && now - r.done < GANG.propMs) && !g.meta.ads.some((a) => a.target === c.id && a.up && !a.caught && now - a.t < GANG.propMs), '最近有好消息撐著股價，借不到股票');
}

function needEnemy(g: Game, u: User, c: Company) {
  need(c.kind === 'studio' && c.ownerId && c.ownerId !== u.id, '只能對其他玩家的公司用');
  need(c.status === 'listed', '它已經下市了');
  g.needFight(u, c);
  need(!allied(g, u, c), '盟友之間不能出手，要先解除結盟');
  need(c.fansUntil <= g.meta.now, `全城都在聲援「${c.name}」，現在動不了它`);
}
const wait = (g: Game, t: number) => `${Math.max(1, Math.ceil((t - g.meta.now) / HOUR))} 小時後`;
const sure = (cost: number, seen: unknown) => { if (typeof seen === 'number') need(cost <= seen * 1.05, `費用變成 ${money(cost)} 了，請再確認一次`); };

// ───────── 揪團抵制 ─────────

const joinFee = (g: Game, u: User, c: Company) => Math.round(Math.max(GANG.min, Math.sqrt(cap(g, flagship(g, u) ?? c) * cap(g, c)) * GANG.rate));
function checkBoycott(g: Game, u: User, c: Company) {
  needEnemy(g, u, c);
  need(!g.holding(u.id, c.id).qty, '你手上有它的股票，先賣掉才能抵制');
  const b = boycottOf(g, c);
  if (!b) return need(c.gang.rest.boycott <= g.meta.now, `剛被抵制過，${wait(g, c.gang.rest.boycott)}才能再發起`);
  need(!b.who.includes(u.id), '你已經在抵制它了');
  need(b.who.length < GANG.most, `最多 ${GANG.most} 個人一起抵制，已經滿了`);
}
/** 沒有人在抵制就發起，有就加入。 */
export function boycott(g: Game, userId: number, companyId: unknown, seen?: unknown) {
  const u = g.user(userId), c = g.company(int(companyId, '找不到這家公司')), { now } = g.meta;
  checkBoycott(g, u, c);
  const cost = joinFee(g, u, c), home = flagship(g, u)!, old = boycottOf(g, c);
  sure(cost, seen);
  g.pay(u, cost, 'trick', c);
  const b = c.gang.boycott = { until: old?.until ?? now + GANG.ms, who: [...(old?.who ?? []), userId] }, n = b.who.length, hours = (b.until - now) / HOUR;
  c.gang.log.push({ by: userId, t: now });
  g.addBuff(c, BUFF, -drop(n), hours);
  g.addBuff(home, OWN, -GANG.own, hours);
  g.touchCompany(c); g.touchCompany(home);
  g.event('company', 'down', n === 1 ? `${u.name}號召全城抵制「${c.name}」` : `${u.name}也加入抵制「${c.name}」，現在有 ${n} 個人`, c, { impact: [onSales(-drop(n), { hours: Math.round(hours) })] });
  g.notice(c.ownerId!, `${u.name}${n === 1 ? '發起' : '加入'}抵制「${c.name}」，營收 −${pct(drop(n))}。可以發折扣券提早結束`, 'down', { tab: 'company', firm: c.id });
  return { n, cost, effects: [{ text: `「${c.name}」營收 −${pct(drop(n))}`, tone: 'up', foe: true }, { text: `「${home.name}」營收 −${pct(GANG.own)}`, tone: 'down' }] as Effect[] };
}
const couponFee = (g: Game, c: Company) => { const b = boycottOf(g, c); return b ? Math.max(GANG.couponMin, Math.round((Math.max(0, g.steady(c)) * Math.max(GANG.couponLeast, drop(b.who.length)) * (b.until - g.meta.now)) / HOUR * GANG.coupon)) : 0; };
/** 發折扣券：客人馬上回來。參加的人原本說好的時間不變，還是要付代價。 */
export function coupon(g: Game, userId: number, own = false) {
  const c = g.ownStudio(userId), b = boycottOf(g, c), cost = couponFee(g, c);
  need(b, '沒有人在抵制了');
  if (own) g.cover(userId, cost);
  need(c.treasury >= cost, '公司現金不夠');
  g.fund(c, -cost, '發折扣券');
  c.buffs = c.buffs.filter((x) => x.name !== BUFF);
  c.gang.boycott = null;
  c.gang.rest.boycott = g.meta.now + GANG.restMs;
  g.event('company', 'up', `「${c.name}」全館大放送，抵制的人自己排隊去領折扣券了`, c);
  for (const id of b.who) if (g.users.has(id)) g.notice(id, `「${c.name}」發折扣券，抵制提早結束了`, null, { sheet: c.id });
  g.touchCompany(c);
  return { cost };
}

// ───────── 放空報告 ─────────

const bookFee = (g: Game, c: Company) => Math.round(Math.max(GANG.feeMin, cap(g, c) * (g.float(c) / c.shares) * GANG.fee));
const live = (c: Company) => (c.gang.report && !c.gang.report.done ? c.gang.report : null);
function checkReport(g: Game, u: User, c: Company) {
  needEnemy(g, u, c);
  need(!live(c), '已經有人發了它的放空報告');
  need(c.gang.rest.report <= g.meta.now, `剛發過它的報告，${wait(g, c.gang.rest.report)}才能再發`);
  need(![...g.companies.values()].some((x) => live(x)?.by === u.id), '你的另一份報告還沒揭曉');
  need((u.shorts[c.id]?.qty ?? 0) >= g.float(c) * GANG.stake, `先做空它 ${Math.ceil(g.float(c) * GANG.stake).toLocaleString('zh-TW')} 股以上`);
}
export function publish(g: Game, userId: number, companyId: unknown, seen?: unknown) {
  const u = g.user(userId), c = g.company(int(companyId, '找不到這家公司')), { now } = g.meta;
  checkReport(g, u, c);
  const cost = bookFee(g, c);
  sure(cost, seen);
  g.pay(u, cost, 'trick', c);
  c.gang.report = { by: userId, at: now, due: now + GANG.waitMs, open: false, done: 0, won: false };
  c.gang.log.push({ by: userId, t: now });
  push(g, c, DROP, 0);
  g.event('company', 'down', `${u.name}做空「${c.name}」，還發了一份報告說它的帳有問題`, c, { impact: [onPrice(-GANG.first, { about: true })] });
  g.notice(c.ownerId!, `${u.name}發了「${c.name}」的放空報告，股價約 −${pct(GANG.first)}。${GANG.waitMs / HOUR} 小時內沒公開帳本，會再跌約 ${pct(GANG.next)}`, 'down', { tab: 'company', firm: c.id });
  g.touchCompany(c);
  return { cost, effects: [{ text: `「${c.name}」股價約 −${pct(GANG.first)}，20 分鐘內發酵`, tone: 'up', foe: true }, { text: `${GANG.waitMs / HOUR} 小時後揭曉`, tone: 'up' }] as Effect[] };
}
/** 老闆公開帳本：結果等到揭曉的時間才決定，免得當下就知道該買還是該賣。 */
export function openBooks(g: Game, userId: number, own = false) {
  const c = g.ownStudio(userId), r = live(c), cost = bookFee(g, c);
  need(r, '沒有還沒揭曉的放空報告');
  need(!r.open, '帳本已經公開了');
  if (own) g.cover(userId, cost);
  need(c.treasury >= cost, '公司現金不夠');
  g.fund(c, -cost, '公開帳本');
  r.open = true;
  g.event('company', null, `「${c.name}」把帳本攤開給全城看，${wait(g, r.due)}揭曉誰說謊`, c);
  if (g.users.has(r.by)) g.notice(r.by, `「${c.name}」公開帳本了，你的報告有一半機會被拆穿`, null, { sheet: c.id });
  g.touchCompany(c);
  return { cost };
}
/** 發報告的人，揭曉前不能回補，免得一發就跑。 */
export const needHold = (userId: number, c: Company) => need(live(c)?.by !== userId, '你的報告還沒揭曉，揭曉後才能回補');

function reveal(g: Game, c: Company, r: NonNullable<Gang['report']>) {
  r.done = g.meta.now;
  r.won = r.open && g.rng.uniform() < GANG.win;
  c.gang.rest.report = r.done + GANG.reportRestMs;
  push(g, c, r.won ? BACK : MISS, 0);
  const by = g.users.get(r.by), home = by && flagship(g, by), who = by?.name ?? '有人';
  if (r.won) {
    if (home) fame(g, home, -GANG.shame);
    g.event('expose', 'up', `${who}的放空報告被拆穿，數字全是自己編的`, c, { impact: [onPrice(grow(BACK), { of: c, about: true }), ...(home ? [{ text: `「${home.name}」公司形象 −${GANG.shame}`, tone: 'down' as const, companyId: home.id }] : [])] });
  } else g.event('company', 'down', r.open ? `會計師翻完「${c.name}」的帳本，默默把報價加倍` : `「${c.name}」對放空報告一句話都沒說`, c, { impact: [onPrice(-GANG.next, { about: true })] });
  if (c.ownerId) g.notice(c.ownerId, r.won ? `放空報告被拆穿了，「${c.name}」股價反彈` : `「${c.name}」${r.open ? '沒能拆穿放空報告' : '沒有回應放空報告'}，股價約再 −${pct(GANG.next)}`, r.won ? 'up' : 'down', { tab: 'company', firm: c.id });
  if (by) g.notice(by.id, r.won ? `你對「${c.name}」的放空報告被拆穿了，股價反彈` : `你的放空報告應驗了，「${c.name}」股價約再 −${pct(GANG.next)}`, r.won ? 'down' : 'up', { sheet: c.id });
}

/** 到期的收掉、到時間的報告揭曉。 */
export function gangStep(g: Game) {
  const { now } = g.meta;
  for (const c of g.companies.values()) {
    const k = c.gang, r = k.report;
    if (k.boycott && k.boycott.until <= now) { k.boycott = null; k.rest.boycott = now + GANG.restMs; g.touchCompany(c); }
    if (r && !r.done && r.due <= now) { reveal(g, c, r); g.touchCompany(c); }
    if (r?.done && now >= r.done + GANG.propMs) { k.report = null; g.touchCompany(c); }
    if (k.log.length && now - k.log[0]!.t >= GANG.noBuyMs) { k.log = k.log.filter((x) => now - x.t < GANG.noBuyMs); g.dirty.companies.add(c.id); }
  }
}

// ───────── 畫面 ─────────

/** 正在發生的事，每個人都看得到。 */
export function siegeView(g: Game, c: Company, me: number): SiegeView {
  const b = boycottOf(g, c), r = c.gang.report, name = (id: number) => g.users.get(id)?.name ?? '離開的玩家';
  return {
    boycott: b && { until: b.until, who: b.who.map(name), cut: drop(b.who.length), mine: b.who.includes(me) },
    report: r && (!r.done || g.meta.now < r.done + GANG.stayMs) ? { by: name(r.by), mine: r.by === me, due: r.due, open: r.open, result: !r.done ? null : r.won ? 'won' : 'lost' } : null,
  };
}
export function gangView(g: Game, u: User, c: Company): GangView | null {
  if (c.kind !== 'studio' || c.status !== 'listed') return null;
  const can = (fn: () => void) => { try { fn(); return { ok: true }; } catch (e) { if (e instanceof GameError) return { ok: false, why: e.message }; throw e; } };
  return {
    ...siegeView(g, c, u.id), noBuy: shunned(g, u.id, c),
    join: { ...can(() => checkBoycott(g, u, c)), cost: joinFee(g, u, c), home: flagship(g, u)?.name ?? null },
    write: { ...can(() => checkReport(g, u, c)), cost: bookFee(g, c), need: Math.ceil(g.float(c) * GANG.stake), short: u.shorts[c.id]?.qty ?? 0 },
  };
}
/** 自己的公司：要花多少錢擋。 */
export const guardView = (g: Game, c: Company) => ({ ...siegeView(g, c, 0), coupon: couponFee(g, c), books: c.status === 'listed' ? bookFee(g, c) : 0 });
