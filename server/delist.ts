// 市場信心、下市與倒閉：被打到信心見底的公司先收到下市警告，沒救回來就下市，下市後還不出股東的錢就倒閉。
import { DOOM, blowOf, trustAfter, type Combo, type Way } from '../shared/arena.ts';
import { DAY, HOUR, round2 } from '../shared/economy.ts';
import { skillSum } from '../shared/talents.ts';
import { BUST } from './gambles.ts';
import { GameError, need, type Company, type Game } from './game.ts';
import { settleShorts } from './short.ts';
import { newGang } from './gang.ts';
import { moleOf, newPlot } from './tricks.ts';
import { breakPacts, cap, flagship } from './politics.ts';

/** 下市後的還債期。base：一開始要還多少；value：下市時公司值多少，用來算贏家的好處。 */
export interface Wind { until: number; base: number; owe: number; value: number }
export interface Foe { by: number; t: number; n: number; way: Way } // 誰在什麼時候用什麼手法打掉多少市場信心；還債期間的攻擊也記在這裡

const money = (n: number) => Math.round(n).toLocaleString('zh-TW');
export const isTarget = (c: Company) => c.status === 'listed' || Boolean(c.wind);

/** 這個人最近對這家公司出手的紀錄。 */
export function comboFor(g: Game, c: Company, by: number): Combo {
  const { now } = g.meta, sum = (list: Foe[]) => list.reduce((n, f) => n + f.n, 0), today = c.foes.filter((f) => now - f.t < DAY);
  return { used: [...new Set(c.foes.filter((f) => f.by === by && now - f.t < DOOM.comboMs).map((f) => f.way))], mine: sum(today.filter((f) => f.by === by)), all: sum(today), mole: moleOf(c, by, now) };
}
/** 這一招現在實際會打掉多少：已經算進搭配加成、每天的上限和剩下的信心。 */
function blast(g: Game, c: Company, by: number, points: number, way: Way) {
  const blow = blowOf(comboFor(g, c, by), way, points * (1 - skillSum(c.team, 'trust'))), n = c.wind ? blow : Math.min(blow, c.trust);
  return { n, owe: c.wind ? Math.round((c.wind.base * n) / 100) : 0 };
}
/** 攻擊成功：上市公司掉信心；已經下市的公司，股東催得更急，要還的錢變多。回傳寫給出手的人看的結果。 */
export function hurt(g: Game, c: Company, by: number, points: number, way: Way) {
  if (c.kind !== 'studio' || !c.ownerId || c.ownerId === by || !isTarget(c)) return [];
  const { n, owe: more } = blast(g, c, by, points, way);
  c.foes.push({ by, t: g.meta.now, n, way });
  if (c.wind) {
    c.wind.owe += more;
    g.notice(c.ownerId, `有人繼續打「${c.name}」，股東催得更急，要還的錢多了 ${money(more)}`, 'down', { tab: 'company', firm: c.id });
    g.touchCompany(c);
    return [{ text: `「${c.name}」現在要還 ${money(c.wind.owe)}，還不出來就倒閉`, tone: 'up' as const }];
  }
  c.trust -= n;
  if (c.trust < DOOM.warn && !c.warnUntil) {
    c.warnUntil = g.meta.now + DOOM.warnMs;
    g.event('crisis', 'down', `「${c.name}」收到下市警告！${DOOM.warnMs / HOUR} 小時內救不回市場信心，就要下市`, c);
    g.notice(c.ownerId, `「${c.name}」收到下市警告：${DOOM.warnMs / HOUR} 小時內，市場信心要回到 ${DOOM.safe} 以上，不然就會下市`, 'down', { tab: 'company', firm: c.id });
  }
  g.touchCompany(c);
  return [{ text: `「${c.name}」的市場信心剩 ${Math.round(c.trust)}${c.warnUntil ? '，已經收到下市警告' : `，低於 ${DOOM.warn} 就會收到下市警告`}${n < points && c.trust > 0 ? '（今天打到上限了，明天再來）' : ''}`, tone: 'up' as const }];
}
/** 人才被挖走或被挑撥，市場信心也會掉；保護期內，或還不能出手的人做的不算。 */
export function poached(g: Game, c: Company, by: number, points: number = DOOM.poach, way: Way = 'poach') {
  return canHit(g, c, by) ? hurt(g, c, by, points, way) : [];
}
function canHit(g: Game, c: Company, by: number) {
  try { g.needFight(g.user(by), c); return true; } catch (e) { if (e instanceof GameError) return false; throw e; }
}
/** 出手前先給玩家看：挑撥會讓這家公司掉多少市場信心，或多還多少錢；影響不到時回傳 null。 */
export function stirHit(g: Game, c: Company, by: number) {
  if (c.kind !== 'studio' || !c.ownerId || c.ownerId === by || !canHit(g, c, by)) return null;
  const { n, owe } = blast(g, c, by, DOOM.stir, 'stir');
  return c.wind ? { trust: 0, owe } : { trust: Math.round(n * 10) / 10, owe: 0 };
}
/** 信心回升；回到安全線以上，警告就解除。 */
export function restore(g: Game, c: Company, points: number) {
  if (c.kind !== 'studio' || c.status !== 'listed') return;
  c.trust = Math.min(DOOM.full, c.trust + points);
  if (c.warnUntil && c.trust >= DOOM.safe) {
    c.warnUntil = 0;
    g.event('company', 'up', `「${c.name}」救回市場信心，下市警告解除`, c);
    if (c.ownerId) g.notice(c.ownerId, `「${c.name}」的下市警告解除了`, 'up', { tab: 'company', firm: c.id });
  }
  g.touchCompany(c);
}
/** 換老闆：重新給市場一點信心。 */
export const freshStart = (c: Company) => Object.assign(c, { trust: Math.max(c.trust, DOOM.fresh), warnUntil: 0, foes: [], plot: newPlot(), gang: newGang() });

export const rallyCost = (g: Game, c: Company) => Math.round(Math.max(DOOM.rallyMin, cap(g, c) * DOOM.rallyFee));
/** 開記者會：花公司的錢，把市場信心救回來。 */
export function rally(g: Game, userId: number, own = false) {
  const c = g.ownStudio(userId), cost = rallyCost(g, c);
  need(c.status === 'listed', '上市的公司才需要開記者會');
  need(c.trust < DOOM.full, '市場信心已經滿了');
  need(g.meta.now - c.rallyAt >= DOOM.rallyMs, `${DOOM.rallyMs / HOUR} 小時內只能開一次記者會`);
  if (own) g.cover(userId, cost);
  need(c.treasury >= cost, '公司現金不夠');
  g.fund(c, -cost, '開記者會');
  c.rallyAt = g.meta.now;
  restore(g, c, DOOM.rally);
  return { trust: c.trust, safe: !c.warnUntil };
}

/** 下市：股東照現價拿回錢，公司改欠這筆債，期限內還清就能活下來。 */
export function delist(g: Game, c: Company) {
  const price = Math.min(g.price(c), g.average(c)), value = Math.max(g.fairValue(c), cap(g, c)), base = Math.round(value * Math.max(DOOM.oweMin, g.float(c) / c.shares) * DOOM.owe);
  for (const o of [...g.orders.values()]) if (o.companyId === c.id) g.dropOrder(o);
  settleShorts(g, c, price, 'delist');
  for (const [uid, m] of g.holdings) {
    const h = m.get(c.id);
    if (!h) continue;
    const u = g.user(uid), got = round2(h.qty * price);
    g.setHolding(uid, c.id, 0, 0);
    u.realized = round2(u.realized + got - h.cost);
    g.credit(uid, got, 'buyout', c, h.qty, price, { cost: h.cost, bought: h.bought });
    g.notice(uid, `「${c.name}」下市了，你的 ${h.qty.toLocaleString('zh-TW')} 股換回 ${money(got)}`, null, { tab: 'assets' });
  }
  breakPacts(g, c);
  c.gang = newGang();
  c.plot.war = null; // 沒有股價了，沒有客人可以搶
  const { meta } = g;
  meta.claims = meta.claims.filter((k) => k.companyId !== c.id);
  meta.hot = meta.hot.filter((h) => h.id !== c.id);
  meta.drifts = meta.drifts.filter((d) => (d.target !== 'price' && d.target !== 'tide') || d.id !== c.id);
  for (const a of meta.ads) if (a.target === c.id) a.faded = true; // 沒有股價了，之後再上市不要受影響
  g.live.m.delete(c.id); g.live.h.delete(c.id);
  Object.assign(c, { status: 'private', oldShares: c.shares, shares: 0, founderShares: 0, hype: 0, tide: 0, tideMean: 0, forSale: false, crown: false, warnUntil: 0, trust: 0, fansUntil: 0, callUntil: 0, relistAt: meta.now + DOOM.relistMs, wind: { until: meta.now + DOOM.windMs, base, owe: base, value } });
  g.event('retire', 'down', `「${c.name}」被打到下市！股東要求退錢，${DOOM.windMs / HOUR} 小時內還不出來就會倒閉`, c);
  g.notice(c.ownerId!, `「${c.name}」下市了。${DOOM.windMs / HOUR} 小時內要還股東 ${money(base)}，還不出來就會倒閉`, 'down', { tab: 'company', firm: c.id });
  g.touchCompany(c);
  g.refill();
}
/** 用公司現金還股東的錢，最多付 most。還清就活下來。 */
export function payWind(g: Game, c: Company, most: number) {
  const n = Math.min(c.wind?.owe ?? 0, Math.floor(Math.max(0, Math.min(most, c.treasury))));
  if (!c.wind || n < 1) return 0;
  c.wind.owe -= n;
  g.fund(c, -n, '還股東的錢');
  if (c.wind.owe < 1) {
    Object.assign(c, { wind: null, foes: [], trust: DOOM.full });
    g.event('company', 'up', `「${c.name}」還清股東的錢，活下來了`, c);
    g.notice(c.ownerId!, `「${c.name}」還清股東的錢，不會倒閉了，之後可以重新上市`, 'up', { tab: 'company', firm: c.id });
  }
  g.touchCompany(c);
  return n;
}
/** 老闆還債：先用公司現金，own 表示不夠的用個人現金補，有多少付多少。 */
export function settleWind(g: Game, userId: number, own = false) {
  const c = g.ownStudio(userId), u = g.user(userId);
  need(c.wind, '沒有要還的錢');
  const gap = Math.ceil(c.wind.owe - Math.max(0, c.treasury)), add = own ? Math.min(Math.max(0, Math.floor(u.cash)), gap - Math.min(0, Math.floor(c.treasury))) : 0;
  need(Math.max(0, c.treasury) + add >= 1, '現在沒有錢可以還');
  if (add > 0) g.inject(userId, add);
  const paid = payWind(g, c, Infinity);
  need(paid > 0, '公司現金是負的，要先補上');
  return { paid, left: c.wind?.owe ?? 0 };
}

/** 打倒公司的人接收客人：照出力比例，也照對方規模打折，打倒空殼公司沒有好處。 */
export function reward(g: Game, c: Company, value: number) {
  const total = c.foes.reduce((n, f) => n + f.n, 0);
  for (const by of new Set(c.foes.map((f) => f.by))) {
    const u = g.users.get(by), home = u && flagship(g, u);
    if (!u || !home) continue;
    const share = c.foes.reduce((n, f) => n + (f.by === by ? f.n : 0), 0) / Math.max(1, total), pct = Math.round(DOOM.prize * Math.min(1, value / Math.max(1, cap(g, home))) * Math.min(1, share * 2) * 100) / 100;
    if (pct > 0) g.addBuff(home, '接收倒閉對手的客人', pct, DOOM.prizeMs / HOUR);
    g.notice(by, `「${c.name}」倒閉了，你有出力${pct > 0 ? `：「${home.name}」營收 +${Math.round(pct * 100)}%，${DOOM.prizeMs / HOUR} 小時` : ''}。它的人才休息一天後，大家都能搶`, 'up', { tab: 'talent' });
  }
}
/** 每一步都看：信心慢慢恢復、警告到期、還債到期。只有被攻擊才會掉信心，沒被打的公司永遠不會走到這裡。 */
export function delistStep(g: Game, dt: number) {
  const { now } = g.meta;
  for (const c of g.companies.values()) {
    if (c.kind !== 'studio' || c.status === 'retired') continue;
    if (c.foes.length && now - c.foes[0]!.t > DOOM.memoryMs) c.foes = c.foes.filter((f) => now - f.t <= DOOM.memoryMs);
    if (c.wind) {
      if (now < c.wind.until) continue;
      g.sweep(c);
      payWind(g, c, Infinity);
      if (!c.wind) continue;
      g.goBust(c, g.pick(BUST.studio));
      continue;
    }
    if (c.status !== 'listed') continue;
    if (c.trust < DOOM.full) { const next = trustAfter(c.trust, dt); if (c.warnUntil && next >= DOOM.safe) restore(g, c, next - c.trust); else c.trust = next; }
    if (c.warnUntil && now >= c.warnUntil && !g.meta.battles.some((b) => b.companyId === c.id)) delist(g, c); // 大戰還沒打完，先等結果
  }
}
