// 人才網：談薪水、強制收買、挑撥、忠誠度、離職、主動應徵、公司形象與工時。
import { BANK } from '../shared/arena.ts';
import { CAREER, FAME, HOURS, askPay, brandGoal, dealChance, fairPay, loyaltyGoal, overtime, stirFee, walkRate, type Hours } from '../shared/career.ts';
import { DAY, HOUR, headcount, round2, seats, talentValue, worthHiring } from '../shared/economy.ts';
import { GACHA, RARITY, TALENTS, shared, talentById, type Member, type Rarity } from '../shared/talents.ts';
import { need, type Company, type Game, type User } from './game.ts';
import { askOf, bestFirm, bondOf, bound, buyoutCost, free, gain, guardLimit, holds, lose, nameOf, newMood, payOf, reachable, take, type Lead } from './roster.ts';

const money = (n: number) => Math.round(n).toLocaleString('zh-TW');
const workplace = (g: Game, u: User, id: string) => g.studiosOf(u.id).find((c) => c.team.some((m) => m.id === id)) ?? null;
/** 公司形象馬上加減，之後會慢慢回到平常的水準。 */
export function fame(g: Game, c: Company | null | undefined, delta: number) {
  if (!c || c.kind !== 'studio' || c.status === 'retired') return;
  c.brand = Math.max(0, Math.min(100, c.brand + delta));
  g.dirty.companies.add(c.id);
  if (c.ownerId) g.onUserChange(c.ownerId);
}
export const overtimeOf = (c: Company) => overtime(c.hours, c.tired);

// ───────── 簽約 ─────────

const leadOf = (u: User, talent: unknown, employed: boolean) => { const l = u.leads.find((x) => x.talent === talent); need(l, '這份履歷已經過期了'); need(Boolean(l.from) === employed, employed ? '他還沒有工作，直接談就好' : '他已經去別家公司上班了，要用挖的'); return l; };
/** 簽到人：有座位就馬上上班，沒座位先在家等。 */
function join(g: Game, u: User, c: Company, l: Lead, pay: number, loy: number) {
  const id = l.talent, first = !u.talents[id];
  gain(g, u, id, pay, loy);
  if (headcount(c) < seats(c.floors)) { c.team.push({ id, star: u.talents[id]!, pay }); g.recount(c); }
  if (first && talentById.get(id)!.rarity === 'SSR') g.event('talent', 'up', `「${c.name}」簽下傳說人才「${nameOf(id)}」`, c);
}
export function sign(g: Game, userId: number, talent: unknown, rawPay: unknown) {
  const u = g.user(userId), c = g.ownStudio(userId), l = leadOf(u, talent, false), id = l.talent, ask = askOf(g, u, l);
  need(typeof rawPay === 'number' && Number.isFinite(rawPay) && rawPay > 0 && rawPay <= 1e5, '請輸入薪水');
  need(!holds(u, id), '他已經是你的人了');
  need(!shared(id) || free(g, id) > 0, '他剛被別家公司簽走了');
  const pay = round2(Math.min(rawPay, ask * 3)), chance = dealChance(pay, ask, bestFirm(g, u, id, 1)?.brand ?? 50);
  need(chance > 0, `太低了，至少要開到每小時 ${Math.ceil(ask * CAREER.low * 10) / 10}`);
  g.dirty.users.add(userId);
  if (chance < 1 && g.rng.uniform() >= chance) {
    l.left = (l.left ?? CAREER.tries) - 1;
    if (l.left > 0) return { state: 'refused' as const, left: l.left };
    u.leads = u.leads.filter((x) => x !== l);
    return { state: 'gone' as const, left: 0 };
  }
  const start = l.walk ? CAREER.start.walk : CAREER.start.ask;
  join(g, u, c, l, pay, Math.round(Math.max(35, Math.min(90, start * Math.min(1.2, pay / ask)))));
  g.count(userId, 'sign');
  return { state: 'signed' as const, left: 0, working: c.team.some((m) => m.id === id) };
}
/** 手上的履歷裡，照他們開的價錢簽下來會讓公司多賺的人。 */
export function worthSigning(g: Game, u: User, c: Company) {
  const list: Member[] = u.leads.filter((l) => !l.from && !holds(u, l.talent) && (!shared(l.talent) || free(g, l.talent) > 0)).map((l) => ({ id: l.talent, star: Math.min(GACHA.maxStar, (u.talents[l.talent] ?? 0) + 1), pay: askOf(g, u, l) }));
  return worthHiring(c, list, seats(c.floors) - headcount(c), g.cycle(c.industry) * g.boost(c));
}
/** 一次簽下多位，全部照他們開的條件。 */
export function signMany(g: Game, userId: number, talents: unknown) {
  need(Array.isArray(talents) && talents.length > 0 && talents.length <= TALENTS.length, '請選擇人才');
  const joined: string[] = [], u = g.user(userId), c = g.ownStudio(userId);
  for (const t of new Set(talents)) {
    const l = u.leads.find((x) => x.talent === t && !x.from);
    if (!l || holds(u, l.talent) || headcount(c) >= seats(c.floors) || (shared(l.talent) && free(g, l.talent) <= 0)) continue;
    sign(g, userId, t, askOf(g, u, l));
    joined.push(l.talent);
  }
  need(joined.length, headcount(c) >= seats(c.floors) ? '座位滿了，先加蓋樓層' : '他們都被別家公司簽走了');
  return { joined };
}

// ───────── 對別人的員工出手 ─────────

/** 強制收買：替他付清違約金，馬上過來，對方不能留人；但是人不一定甘願。 */
export function buyout(g: Game, userId: number, talent: unknown) {
  const u = g.user(userId), c = g.ownStudio(userId), l = leadOf(u, talent, true), id = l.talent, owner = g.user(l.from);
  need(!g.shielded(u), '保護期間不能挖角');
  need(reachable(g, u, id).includes(owner), '現在挖不到他了，可以換回徵才券');
  need(g.meta.now - c.dealAt >= BANK.newOwnerMs, '剛接手的公司 7 天內不能強制收買');
  const cost = buyoutCost(g, u, owner, id), pay = Math.ceil(payOf(owner, id) * 1.5 * 10) / 10, [lo, hi] = CAREER.start.buyout as [number, number], loy = Math.round(lo + (hi - lo) * g.rng.uniform());
  need(c.treasury >= cost, `公司現金不夠付違約金 ${money(cost)}`);
  g.count(userId, 'poach');
  g.fund(c, -cost, `買斷${nameOf(id)}的合約`);
  take(g, { id: ++g.meta.serial, talent: id, from: owner.id, to: userId, companyId: c.id, pay, cost, until: g.meta.now }, loy);
  fame(g, c, FAME.buyout);
  return { cost, pay, loy };
}
/** 挑撥：放話讓他對現任老闆失望。忠誠度夠低時，合約就綁不住他。 */
export function stir(g: Game, userId: number, talent: unknown) {
  const u = g.user(userId), l = leadOf(u, talent, true), id = l.talent, owner = g.user(l.from), at = workplace(g, owner, id), home = g.studiosOf(userId).find((c) => c.status === 'listed') ?? null;
  need(at, '他現在沒有在上班');
  g.needFighter(u);
  need(reachable(g, u, id).includes(owner), '現在動不了他');
  owner.stirs = owner.stirs.filter((x) => g.meta.now - x.t < DAY);
  need(owner.stirs.filter((x) => x.talent === id).length < CAREER.stir.perDay, '他今天已經聽太多閒話了，明天再來');
  g.spendEarned(u, stirFee(payOf(owner, id), talentValue(at, id, owner.talents[id]!)), 'ad', at);
  const { rng } = g, [lo, hi] = CAREER.stir.hit as [number, number], hit = Math.round(lo + (hi - lo) * rng.uniform()), caught = rng.uniform() < CAREER.stir.caught, b = (owner.bonds[id] ??= bondOf(owner, id));
  b.loy = Math.max(0, b.loy - hit);
  owner.stirs.push({ talent: id, t: g.meta.now });
  g.dirty.users.add(owner.id);
  if (caught) { fame(g, home, FAME.stir); g.event('expose', 'down', `${u.name}私下對「${at.name}」的員工放話，被人錄音了`, home); }
  g.notice(owner.id, caught ? `${u.name}在挑撥你的${nameOf(id)}，忠誠度掉到 ${Math.round(b.loy)}` : `有人在跟你的${nameOf(id)}說閒話，忠誠度掉到 ${Math.round(b.loy)}`, 'down', { tab: 'talent' });
  g.onUserChange(userId);
  return { hit, caught, loy: Math.round(b.loy), open: !bound(g, owner, id) };
}

// ───────── 照顧自己的人 ─────────

const mine = (g: Game, userId: number, talent: unknown) => { const u = g.user(userId); need(typeof talent === 'string' && holds(u, talent), '這位人才不在你手上'); u.bonds[talent] ??= { loy: 60, until: 0 }; g.dirty.users.add(userId); return { u, id: talent, b: u.bonds[talent]!, at: workplace(g, u, talent) }; };
function setPay(g: Game, u: User, id: string, pay: number) {
  u.pay[id] = pay;
  for (const c of g.studiosOf(u.id)) for (const m of c.team) if (m.id === id) { m.pay = pay; g.dirty.companies.add(c.id); }
}
export function raise(g: Game, userId: number, talent: unknown, pay: unknown) {
  const { u, id, b } = mine(g, userId, talent), old = payOf(u, id);
  need(typeof pay === 'number' && Number.isFinite(pay) && pay <= 1e5 && round2(pay) > old, `要比現在的 ${old} 高`);
  const up = Math.min(25, 50 * (pay / old - 1));
  setPay(g, u, id, round2(pay));
  b.loy = Math.min(100, b.loy + up);
  return { loy: Math.round(b.loy) };
}
/** 把正在上班、薪水低於行情的人一次加到行情。 */
export function raiseAll(g: Game, userId: number) {
  const u = g.user(userId), list = g.studiosOf(userId).flatMap((c) => c.team.map((m) => ({ id: m.id, fair: fairPay(c, m.id, m.star) }))).filter((x) => x.fair > payOf(u, x.id));
  need(list.length, '大家的薪水都不低於行情');
  for (const x of list) raise(g, userId, x.id, x.fair);
  return { n: list.length };
}
/** 簽長約：先付一筆簽約獎金，兩週內別人只能用買斷的。 */
export function renew(g: Game, userId: number, talent: unknown) {
  const { u, id, b } = mine(g, userId, talent), c = g.ownStudio(userId), cost = Math.round(payOf(u, id) * CAREER.longFee);
  need(b.loy >= CAREER.quitAt, '他現在不想簽，先加薪或讓他休息');
  need(b.until - g.meta.now < CAREER.longMs - DAY, '他的合約還很長');
  need(c.treasury >= cost, `公司現金不夠付簽約獎金 ${money(cost)}`);
  g.fund(c, -cost, `${nameOf(id)}的長約獎金`);
  b.until = g.meta.now + CAREER.longMs; b.loy = Math.min(100, b.loy + 6);
  return { cost };
}
/** 提離職之後：答應他的條件，或讓他走。 */
export function answerQuit(g: Game, userId: number, talent: unknown, stay: unknown) {
  const u = g.user(userId), q = u.quits.find((x) => x.talent === talent);
  need(q, '這件事已經結束了');
  settleQuit(g, u, q.talent, stay === true ? q.ask : null);
}
function settleQuit(g: Game, u: User, id: string, pay: number | null) {
  u.quits = u.quits.filter((q) => q.talent !== id);
  g.dirty.users.add(u.id);
  if (pay === null) { const at = workplace(g, u, id); lose(g, u, id); fame(g, at, FAME.quit); return; }
  setPay(g, u, id, Math.max(payOf(u, id), pay));
  u.bonds[id] = { loy: Math.max(55, bondOf(u, id).loy + 30), until: g.meta.now + CAREER.termMs };
}

export function setHours(g: Game, userId: number, hours: unknown) {
  const c = g.ownStudio(userId);
  need(typeof hours === 'number' && Object.hasOwn(HOURS, hours) && Number.isInteger(hours), '沒有這種工時');
  c.hours = hours as Hours;
  g.touchCompany(c);
}
export const imageCost = (c: Company) => Math.max(CAREER.adMin, Math.round(c.ema * CAREER.adHours));
/** 形象廣告：讓更多人想來上班。一天一次。 */
export function imageAd(g: Game, userId: number) {
  const c = g.ownStudio(userId), cost = imageCost(c);
  need(g.meta.now - c.brandAt >= DAY, '一天只能打一次形象廣告');
  need(c.treasury >= cost, `公司現金不夠，需要 ${money(cost)}`);
  c.brandAt = g.meta.now;
  g.fund(c, -cost, '形象廣告');
  fame(g, c, CAREER.adGain);
  return { cost, brand: Math.round(c.brand) };
}

// ───────── 時間推進 ─────────

/** 履歷上的人換了工作：被別家簽走的要改用挖的；回到市場的又可以直接談。 */
function refreshLeads(g: Game, u: User) {
  for (const l of [...u.leads]) {
    if (!shared(l.talent)) continue;
    if (l.from && holds(g.user(l.from), l.talent)) continue;
    if (holds(u, l.talent)) { u.leads = u.leads.filter((x) => x !== l); g.dirty.users.add(u.id); continue; }
    const open = free(g, l.talent) > 0;
    if (!l.from && open) continue;
    g.dirty.users.add(u.id);
    g.onUserChange(u.id);
    if (open) { l.from = 0; l.mood = newMood(g); l.left = CAREER.tries; continue; }
    const next = [...g.users.values()].filter((x) => x !== u && holds(x, l.talent)).sort((a, b) => (b.moved[l.talent] ?? 0) - (a.moved[l.talent] ?? 0))[0];
    if (!next) { u.leads = u.leads.filter((x) => x !== l); continue; }
    if (!l.from) g.notice(u.id, `${next.name}先簽走了${nameOf(l.talent)}。現在要請他，得付更多錢去挖`, 'down', { tab: 'talent' });
    l.from = next.id; l.walk = false;
  }
}
/** 有人看到公司形象好，主動來應徵。 */
function walkIn(g: Game, u: User, c: Company) {
  if (u.leads.filter((l) => l.walk).length >= CAREER.walkins) return;
  const { rng } = g, roll = rng.uniform(), top = RARITY.SSR.rate * (c.brand / 60), rarity: Rarity = roll < top ? 'SSR' : roll < top + RARITY.SR.rate ? 'SR' : 'R';
  const pool = TALENTS.filter((t) => t.rarity === rarity && !holds(u, t.id) && free(g, t.id) > 0 && !u.leads.some((l) => l.talent === t.id));
  if (!pool.length) return;
  const { id } = g.pick(pool);
  u.leads.push({ talent: id, from: 0, until: g.meta.now + CAREER.leadMs, mood: newMood(g), left: CAREER.tries, walk: true });
  g.dirty.users.add(u.id);
  g.notice(u.id, `${nameOf(id)}聽說「${c.name}」是好公司，主動來應徵`, 'up', { tab: 'talent' });
}
/** 每小時檢查一次每位人才的心情。 */
function moodStep(g: Game, u: User, hours: number) {
  const { now } = g.meta;
  for (const c of g.studiosOf(u.id)) for (const m of [...c.team]) {
    const b = (u.bonds[m.id] ??= { loy: 60, until: now + CAREER.termMs }), fair = fairPay(c, m.id, m.star), goal = loyaltyGoal(payOf(u, m.id), fair, c.brand, c.tired);
    b.loy = round2(b.loy + (goal - b.loy) * (1 - (1 - CAREER.drift) ** hours));
    if (b.until && b.until <= now) { if (b.loy >= CAREER.renewAt) b.until = now + CAREER.termMs; else if (u.guard && Math.max(fair, payOf(u, m.id)) <= guardLimit(g, u, m.id)) { settleQuit(g, u, m.id, fair); g.log(u.id, `${nameOf(m.id)}合約到期，自動加薪到每小時 ${payOf(u, m.id)} 續約`, c, null, 'down'); continue; } else { b.until = 0; g.notice(u.id, `${nameOf(m.id)}的合約到期了，他還不想續約`, 'down', { tab: 'talent' }); } }
    if (b.loy >= CAREER.quitAt || (b.until > now && b.loy >= CAREER.breakAt) || u.quits.some((q) => q.talent === m.id) || g.meta.poaches.some((p) => p.from === u.id && p.talent === m.id)) continue;
    if (g.rng.uniform() >= 1 - Math.exp(-hours / CAREER.quitHours)) continue;
    const ask = Math.max(round2(payOf(u, m.id) * 1.1), askPay(fair, 1.1, c.brand, false));
    // 自動留人：沒上線也不會無緣無故少人
    if (u.guard && ask <= guardLimit(g, u, m.id)) { settleQuit(g, u, m.id, ask); g.log(u.id, `${nameOf(m.id)}想離職，自動加薪到每小時 ${ask} 留住他`, c, null, 'down'); continue; }
    u.quits.push({ talent: m.id, ask, until: now + CAREER.quitMs });
    g.notice(u.id, `${nameOf(m.id)}想離職：${c.tired > 55 ? '他說太累了' : '他覺得薪水太低'}。12 小時內可以慰留`, 'down', { tab: 'talent' });
  }
  g.dirty.users.add(u.id);
}
export function careerStep(g: Game, prev: number) {
  const { now } = g.meta, h = (now - prev) / HOUR, hourly = Math.floor(now / HOUR) - Math.floor(prev / HOUR);
  for (const c of g.companies.values()) if (c.kind === 'studio' && c.status !== 'retired') {
    c.tired += (HOURS[c.hours]!.tired - c.tired) * (1 - 0.94 ** h);
    c.brand += (brandGoal({ ...c, listed: c.status === 'listed' }) - c.brand) * (1 - 0.97 ** h);
  }
  for (const u of g.users.values()) {
    if (u.leads.length) refreshLeads(g, u);
    for (const q of [...u.quits]) if (q.until <= now) { g.notice(u.id, `${nameOf(q.talent)}離職了。星等還在，之後再請回來可以接著升`, 'down', { tab: 'talent' }); settleQuit(g, u, q.talent, null); }
    if (!hourly) continue;
    moodStep(g, u, hourly);
    const firms = g.studiosOf(u.id), best = firms.sort((a, b) => b.brand - a.brand)[0];
    if (best && g.rng.uniform() < 1 - Math.exp((-walkRate(best.brand) * hourly) / 24)) walkIn(g, u, best);
  }
}
