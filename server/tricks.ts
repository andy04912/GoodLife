// 小動作：派奧客、灌酒、負評、削價大戰、臥底、拉電源。都花個人現金，付出去的錢直接消失，不會跑到任何人手上。
import type { Effect, PlotView, TricksView } from '../shared/api.ts';
import { TRICK, TRICKS, TRICK_IDS, trickCost, warCut, type TrickId } from '../shared/arena.ts';
import { DAY, HOUR } from '../shared/economy.ts';
import { TROUBLE } from '../shared/trouble.ts';
import { fame } from './career.ts';
import { hurt } from './delist.ts';
import { GameError, int, need, type Company, type Game, type User } from './game.ts';
import { onSales } from './impact.ts';
import { allied, cap, flagship } from './politics.ts';
import { startTrouble } from './troubles.ts';

/** 別人對一家公司用的小動作。log：誰在什麼時候用過，留 24 小時，用來算變貴與間隔。 */
export interface Plot {
  war: { by: number; from: number; cut: number; until: number; met: boolean } | null; // by 是發動的公司，from 是發動的人
  dark: { from: number; until: number } | null; // 停工的時間
  moles: { by: number; until: number }[];
  log: { id: TrickId; by: number; t: number }[];
}
export const newPlot = (): Plot => ({ war: null, dark: null, moles: [], log: [] });

const money = (n: number) => Math.round(n).toLocaleString('zh-TW'), pct = (x: number) => `${Math.round(x * 100)}%`;
/** 這段時間裡停工了多久（毫秒）。 */
export const darkFor = (c: Company, from: number, to: number) => (c.plot.dark ? Math.max(0, Math.min(to, c.plot.dark.until) - Math.max(from, c.plot.dark.from)) : 0);
export const moleOf = (c: Company, by: number, now: number) => c.plot.moles.some((m) => m.by === by && m.until > now);
const uses = (g: Game, c: Company, by: number, id: TrickId) => c.plot.log.filter((x) => x.by === by && x.id === id && g.meta.now - x.t < DAY).length;
const war = (g: Game, c: Company) => (c.plot.war && c.plot.war.until > g.meta.now ? c.plot.war : null);

const costOf = (g: Game, u: User, c: Company, id: TrickId) => {
  const home = flagship(g, u) ?? c;
  return trickCost(id, cap(g, home), cap(g, c), id === 'karen' || id === 'booze' || id === 'stars' ? uses(g, c, u.id, id) : 0);
};
/** 削價大戰由哪一間公司出手：同產業裡最大的上市公司。 */
const rivalOf = (g: Game, u: User, c: Company) => g.studiosOf(u.id).filter((x) => x.status === 'listed' && x.industry === c.industry).sort((a, b) => cap(g, b) - cap(g, a))[0] ?? null;

/** 能不能用這一招；不行就丟出原因。 */
function check(g: Game, u: User, c: Company, id: TrickId) {
  const { now } = g.meta;
  need(c.kind === 'studio' && c.ownerId && c.ownerId !== u.id, '只能對其他玩家的公司用');
  g.needFight(u, c);
  need(!allied(g, u, c), '盟友之間不能出手，要先解除結盟');
  need(c.fansUntil <= now, `全城都在聲援「${c.name}」，現在動不了它`);
  if (id === 'karen') need(!c.trouble, '它已經有狀況要處理了');
  if (id === 'booze') { need(c.people.length + c.team.length, '它還沒有員工'); need(c.tired < TRICK.tiredMax, '它的員工已經累壞了'); }
  if (id === 'stars') need(c.brand > TRICK.brandMin, '它的形象已經爛到底了');
  if (id === 'mole') { need(!moleOf(c, u.id, now), '你的臥底已經在裡面了'); need(!uses(g, c, u.id, 'mole'), '同一家公司一天只能派一次臥底'); }
  if (id === 'plug') {
    need(!c.plot.log.some((x) => x.id === 'plug' && now - x.t < TRICK.restMs), '它今天已經停過電了');
    need(![...g.companies.values()].some((x) => uses(g, x, u.id, 'plug')), '你今天已經拉過電源了');
  }
  if (id === 'war') {
    need(c.status === 'listed', '它已經下市，沒有客人可以搶');
    const home = rivalOf(g, u, c);
    need(home, '要有同產業的上市公司');
    need(!war(g, c), '它正在打削價大戰');
    need(!war(g, home), '你的公司正在被削價搶客');
    need(![...g.companies.values()].some((x) => war(g, x)?.by === home.id), '你的公司正在打另一場削價大戰');
    need(warCut(cap(g, home), cap(g, c)) >= TRICK.warLeast, '你的公司太小，搶不走它的客人');
  }
}

export function playTrick(g: Game, userId: number, companyId: unknown, raw: unknown, seen: unknown) {
  const u = g.user(userId), c = g.company(int(companyId, '找不到這家公司'));
  need(typeof raw === 'string' && Object.hasOwn(TRICKS, raw), '沒有這一招');
  const id = raw as TrickId, { now } = g.meta;
  check(g, u, c, id);
  const cost = costOf(g, u, c, id), home = flagship(g, u)!, owner = c.ownerId!, here = { tab: 'company', firm: c.id }, many = g.studiosOf(owner).length > 1 ? `「${c.name}」` : '你的公司';
  if (typeof seen === 'number') need(cost <= seen * 1.05, `費用變成 ${money(cost)} 了，請再確認一次`);
  g.pay(u, cost, 'trick', c);
  const caught = g.rng.uniform() < TRICKS[id].caught, effects: Effect[] = [], foe = (text: string) => effects.push({ text, tone: 'up', foe: true });
  c.plot.log = [...c.plot.log.filter((x) => now - x.t < DAY), { id, by: userId, t: now }];
  if (id === 'karen') {
    const next = c.nextTrouble;
    startTrouble(g, c);
    c.nextTrouble = next; // 原本排好的狀況照舊，不會因為被派奧客而變少
    foe(`${TROUBLE.waitMs / HOUR} 小時內沒處理會被罰錢`);
    if (caught) { g.notice(owner, `奧客說漏嘴：是${u.name}派來${many}鬧的`, 'down', here); effects.push({ text: '奧客說漏嘴，對方知道是你', tone: 'down' }); }
  } else if (id === 'booze') {
    c.tired = Math.min(100, c.tired + TRICK.tired);
    foe(`員工疲勞 +${TRICK.tired}`);
    g.notice(owner, `有人請${many}的員工喝到天亮，疲勞 +${TRICK.tired}。把工時調成準時下班會恢復得比較快`, 'down', here);
  } else if (id === 'stars') {
    fame(g, c, -TRICK.brand);
    foe(`公司形象 −${TRICK.brand}`);
    g.notice(owner, `${many}一夜之間多了三千則一星負評，公司形象 −${TRICK.brand}。打形象廣告可以救回來`, 'down', here);
    if (caught) shame(g, u, home, `買水軍灌爆「${c.name}」的負評，帳號名稱全部叫 user001`, effects);
  } else if (id === 'war') {
    const mine = rivalOf(g, u, c)!, cut = warCut(cap(g, mine), cap(g, c)), hours = TRICK.warMs / HOUR;
    c.plot.war = { by: mine.id, from: userId, cut, until: now + TRICK.warMs, met: false };
    g.addBuff(c, '被削價搶客', -cut, hours);
    g.addBuff(mine, '削價大戰', -TRICK.warOwn, hours);
    g.touchCompany(mine);
    foe(`「${c.name}」營收 −${pct(cut)}，${hours} 小時`);
    effects.push({ text: `「${mine.name}」營收 −${pct(TRICK.warOwn)}，${hours} 小時`, tone: 'down' });
    g.event('company', 'down', `「${mine.name}」全面半價，跟「${c.name}」打起削價大戰`, c, { impact: [onSales(-cut, { of: c, hours }), onSales(-TRICK.warOwn, { of: mine, hours })] });
    g.notice(owner, `「${mine.name}」削價搶${many}的客人，營收 −${pct(cut)}。可以跟進降價`, 'down', here);
  } else if (id === 'mole') {
    c.plot.moles = [...c.plot.moles.filter((m) => m.until > now), { by: userId, until: now + TRICK.moleMs }];
    effects.push({ text: `之後打掉的市場信心多 ${pct(TRICK.moleHit)}`, tone: 'up' }, { text: '看得到它的內部情況', tone: 'up' });
    g.notice(owner, `${many}來了一個可疑的新人，一直在影印機旁邊抄東西。可以花錢抓臥底`, 'down', here);
  } else {
    c.plot.dark = { from: now, until: now + TRICK.plugMs };
    foe(`停工 ${TRICK.plugMs / HOUR} 小時，沒有收入`);
    g.event('company', 'down', `「${c.name}」的總電源被人拉掉，全公司一片漆黑`, c, { impact: [{ text: `停工 ${TRICK.plugMs / HOUR} 小時`, tone: 'down' }] });
    g.notice(owner, `有人拉掉${many}的總電源，停工 ${TRICK.plugMs / HOUR} 小時。租發電機可以馬上復工`, 'down', here);
    if (caught) shame(g, u, home, `拉掉「${c.name}」的總電源，被監視器拍到正臉`, effects);
  }
  if (TRICKS[id].hit) effects.push(...hurt(g, c, userId, TRICKS[id].hit, 'trick'));
  g.touchCompany(c);
  return { caught, cost, effects };
}
/** 做壞事被抓到：全城都知道，自己最大的公司形象扣分。 */
function shame(g: Game, u: User, home: Company, text: string, effects?: Effect[]) {
  fame(g, home, -TRICK.shame);
  g.event('expose', 'down', `${u.name}${text}`, home, { impact: [{ text: `「${home.name}」公司形象 −${TRICK.shame}`, tone: 'down', companyId: home.id }] });
  effects?.push({ text: `「${home.name}」公司形象 −${TRICK.shame}`, tone: 'down' });
}

// ───────── 被打的人怎麼擋 ─────────

/** 跟進降價：不用錢，自己少扣一點，換發動的人扣更多。 */
export function matchWar(g: Game, userId: number) {
  const c = g.ownStudio(userId), w = war(g, c);
  need(w, '削價大戰已經結束了');
  need(!w.met, '已經跟進降價了');
  need(w.cut > TRICK.met, '現在這樣扣得比較少，不用跟進');
  const hours = (w.until - g.meta.now) / HOUR, foe = g.companies.get(w.by);
  w.met = true;
  w.cut = TRICK.met;
  g.addBuff(c, '被削價搶客', -TRICK.met, hours);
  if (foe && foe.status !== 'retired') {
    g.addBuff(foe, '削價大戰', -TRICK.metOwn, hours);
    g.touchCompany(foe);
    if (foe.ownerId) g.notice(foe.ownerId, `「${c.name}」跟進降價，「${foe.name}」的營收變成 −${pct(TRICK.metOwn)}`, 'down', { tab: 'company', firm: foe.id });
  }
  g.touchCompany(c);
}
const huntCost = (g: Game, c: Company) => Math.round(Math.max(TRICK.huntMin, cap(g, c) * TRICK.huntRate));
/** 抓臥底：一次最多抓到一個，沒抓到錢也不退。 */
export function huntMole(g: Game, userId: number, own = false) {
  const c = g.ownStudio(userId), list = c.plot.moles.filter((m) => m.until > g.meta.now), cost = huntCost(g, c);
  need(list.length, '公司裡沒有可疑的人了');
  if (own) g.cover(userId, cost);
  need(c.treasury >= cost, '公司現金不夠');
  g.fund(c, -cost, '抓臥底');
  if (g.rng.uniform() >= TRICK.hunt) return { found: null };
  const m = g.pick(list), u = g.user(m.by), home = flagship(g, u);
  c.plot.moles = list.filter((x) => x !== m);
  if (home) shame(g, u, home, `派去「${c.name}」的臥底被抓到，口袋裡還有名片`);
  g.notice(u.id, `你派去「${c.name}」的臥底被抓到了`, 'down', { sheet: c.id });
  g.touchCompany(c);
  return { found: u.name };
}
const fixCost = (g: Game, c: Company) => Math.max(1, Math.round(((c.plot.dark!.until - g.meta.now) / HOUR) * Math.max(TROUBLE.min, g.rate(c)) * TRICK.fix));
/** 租發電機，馬上復工。 */
export function fixPower(g: Game, userId: number, own = false) {
  const c = g.ownStudio(userId);
  need(c.plot.dark && c.plot.dark.until > g.meta.now, '電已經來了');
  const cost = fixCost(g, c);
  if (own) g.cover(userId, cost);
  need(c.treasury >= cost, '公司現金不夠');
  g.fund(c, -cost, '租發電機');
  c.plot.dark = null;
  g.touchCompany(c);
  return { cost };
}

/** 到期的收掉，畫面才會更新。 */
export function tricksStep(g: Game) {
  const { now } = g.meta;
  for (const c of g.companies.values()) {
    const p = c.plot;
    if (p.dark && p.dark.until <= now) { p.dark = null; g.touchCompany(c); if (c.ownerId) g.notice(c.ownerId, `「${c.name}」的電來了，恢復上班`, 'up', { tab: 'company', firm: c.id }); }
    if (p.war && p.war.until <= now) { p.war = null; g.touchCompany(c); }
    if (p.moles.some((m) => m.until <= now)) { p.moles = p.moles.filter((m) => m.until > now); g.touchCompany(c); }
  }
}

// ───────── 畫面 ─────────

export function tricksView(g: Game, u: User, c: Company): TricksView | null {
  if (c.kind !== 'studio' || !c.ownerId || c.ownerId === u.id || (c.status !== 'listed' && !c.wind)) return null;
  const why = (id: TrickId) => { try { check(g, u, c, id); return { ok: true }; } catch (e) { if (e instanceof GameError) return { ok: false, why: e.message }; throw e; } };
  const home = rivalOf(g, u, c), w = war(g, c), spy = c.plot.moles.find((m) => m.by === u.id && m.until > g.meta.now);
  return {
    list: Object.fromEntries(TRICK_IDS.map((id) => [id, { ...why(id), cost: costOf(g, u, c, id) }])) as TricksView['list'],
    cut: home ? warCut(cap(g, home), cap(g, c)) : 0, home: home?.name ?? null, war: w && { by: g.companies.get(w.by)?.name ?? '', cut: w.cut, until: w.until }, dark: c.plot.dark?.until ?? 0,
    inside: spy ? { until: spy.until, treasury: c.treasury, rate: g.rate(c), tired: c.tired, brand: c.brand, shieldUntil: c.shieldUntil } : null,
  };
}
export function plotView(g: Game, c: Company): PlotView {
  const { now } = g.meta, w = war(g, c), moles = c.plot.moles.filter((m) => m.until > now);
  return {
    war: w && { by: g.companies.get(w.by)?.name ?? '', companyId: w.by, cut: w.cut, until: w.until, met: w.met },
    dark: c.plot.dark && c.plot.dark.until > now ? { until: c.plot.dark.until, fix: fixCost(g, c) } : null,
    moles: moles.length ? { n: moles.length, until: Math.max(...moles.map((m) => m.until)), cost: huntCost(g, c) } : null,
  };
}
