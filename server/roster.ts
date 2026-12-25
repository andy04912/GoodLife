// 全城共用的人才：抽卡、挖角、加薪留人。
// 星等是玩家自己的收藏，永遠記得；合約（人現在在誰那裡）才會被挖走。
import type { DrawnCard, LeadView } from '../shared/api.ts';
import { BANK, POACH, copiesOf, signingFee } from '../shared/arena.ts';
import { headcount, round2, seats, talentValue } from '../shared/economy.ts';
import { CAREER, askPay, buyoutFee, fairPay, stirFee } from '../shared/career.ts';
import { GACHA, RARITY, TALENTS, basePay, shared, talentById, type Rarity } from '../shared/talents.ts';
import { need, type Company, type Game, type User } from './game.ts';

/** 手上的一張徵才券。from：在哪位玩家那裡上班，0＝還沒有工作；mood：開價是行情的幾倍；left：還能談幾次。 */
export interface Lead { talent: string; from: number; until: number; mood?: number; left?: number; walk?: boolean }
/** 人才的合約：loy 是忠誠度，until 是合約到期時間。 */
export interface Bond { loy: number; until: number }
/** 進行中的挖角；cost 是先凍結的簽約金。 */
export interface Poach { id: number; talent: string; from: number; to: number; companyId: number; pay: number; cost: number; until: number }

/** 人才現在是不是在這位玩家手上。 */
export const holds = (u: User, id: string) => Object.hasOwn(u.talents, id) && !u.away.includes(id);
export const payOf = (u: User, id: string) => u.pay[id] ?? basePay(id);
export const bondOf = (u: User, id: string): Bond => u.bonds[id] ?? { loy: 60, until: 0 };
const holders = (g: Game, id: string) => [...g.users.values()].filter((u) => holds(u, id));
export const free = (g: Game, id: string) => copiesOf(talentById.get(id)!.rarity, g.users.size) - holders(g, id).length;
export const nameOf = (id: string) => talentById.get(id)!.name;

/** 合約還綁得住他嗎？忠誠度太低時，合約形同虛設。 */
export const bound = (g: Game, u: User, id: string) => { const b = bondOf(u, id); return b.until > g.meta.now && b.loy >= CAREER.openAt; };
/** 可以挖的人：不在保護期、沒被鎖定、沒有剛換公司、今天還沒被挖走過。 */
export const reachable = (g: Game, me: User, id: string) => holders(g, id).filter((u) => u !== me && !g.shielded(u) && !u.locks.includes(id) && g.meta.now - (u.moved[id] ?? 0) >= POACH.settleMs && g.meta.now - u.poachedAt >= POACH.restMs && !g.meta.poaches.some((p) => p.from === u.id && p.talent === id));

/** 人才到手；以前有過就從原本的星等再加一星。 */
export function gain(g: Game, u: User, id: string, pay?: number, loy: number = CAREER.start.ask) {
  u.talents[id] = Math.min(GACHA.maxStar, (u.talents[id] ?? 0) + 1);
  u.away = u.away.filter((x) => x !== id);
  u.moved[id] = g.meta.now;
  if (pay) u.pay[id] = pay; else delete u.pay[id];
  u.bonds[id] = { loy, until: g.meta.now + CAREER.termMs };
  u.quits = u.quits.filter((q) => q.talent !== id);
  u.leads = u.leads.filter((l) => l.talent !== id);
  g.dirty.users.add(u.id);
}
/** 人才離開：從公司撤出，合約結束；星等留在收藏裡。 */
export function lose(g: Game, u: User, id: string) {
  for (const c of g.studiosOf(u.id)) if (c.team.some((m) => m.id === id)) { c.team = c.team.filter((m) => m.id !== id); g.recount(c); }
  if (!u.away.includes(id)) u.away.push(id);
  u.locks = u.locks.filter((x) => x !== id);
  delete u.pay[id];
  delete u.moved[id];
  delete u.bonds[id];
  u.quits = u.quits.filter((q) => q.talent !== id);
  g.dirty.users.add(u.id);
}

/** 買下或搶到公司時接收裡面的人才；自己已經有的就合併成升一星。回傳這個人是不是留在公司。 */
export function receive(g: Game, u: User, m: { id: string; star: number; pay?: number }) {
  g.dirty.users.add(u.id);
  if (holds(u, m.id)) {
    u.talents[m.id] = Math.min(GACHA.maxStar, u.talents[m.id]! + 1);
    for (const c of g.studiosOf(u.id)) for (const x of c.team) if (x.id === m.id) { x.star = u.talents[m.id]!; g.dirty.companies.add(c.id); }
    return false;
  }
  u.talents[m.id] = Math.max(u.talents[m.id] ?? 0, m.star);
  u.away = u.away.filter((x) => x !== m.id);
  u.moved[m.id] = g.meta.now;
  if (m.pay) u.pay[m.id] = m.pay; else delete u.pay[m.id];
  u.bonds[m.id] = { loy: CAREER.start.moved, until: g.meta.now + CAREER.termMs };
  u.leads = u.leads.filter((l) => l.talent !== m.id);
  return true;
}

/** 抽履歷：抽到自己的人就升星；還沒有工作的可以談薪水；在別人公司的要用挖的。 */
export function draw(g: Game, userId: number, times: unknown, own = false): DrawnCard[] {
  const u = g.user(userId);
  need(times === 1 || times === 10, '一次只能抽 1 份或 10 份');
  if (times === 1 && u.resumes < 1 && g.studioOf(userId)) g.buyResume(userId, own); // 沒有徵才券就直接花錢
  need(u.resumes >= times, '徵才券不夠');
  u.resumes -= times;
  const cards: DrawnCard[] = [], studio = g.studioOf(userId), { rng } = g;
  for (let i = 0; i < times; i++) {
    u.pity.sr++;
    u.pity.ssr++;
    const roll = rng.uniform(), rarity: Rarity = u.pity.ssr >= GACHA.ssrPity || roll < RARITY.SSR.rate ? 'SSR' : u.pity.sr >= GACHA.srPity || roll < RARITY.SSR.rate + RARITY.SR.rate ? 'SR' : 'R';
    if (rarity !== 'R') u.pity.sr = 0;
    if (rarity === 'SSR') u.pity.ssr = 0;
    const same = TALENTS.filter((x) => x.rarity === rarity), open = same.filter((x) => holds(u, x.id) || free(g, x.id) > 0);
    // 史詩與傳說有一部分機率抽到別人的員工；全城都沒有空的人時一定是
    const busy = rarity !== 'R' && !g.shielded(u) && (!open.length || rng.uniform() < POACH.busy) ? same.flatMap((x) => reachable(g, u, x.id).filter((b) => !u.leads.some((l) => l.talent === x.id && l.from === b.id)).map((b) => ({ id: x.id, from: b.id }))) : [];
    if (busy.length) {
      const pick = g.pick(busy), lead = { talent: pick.id, from: pick.from, until: g.meta.now + CAREER.leadMs };
      u.leads = [...u.leads.filter((l) => l.talent !== pick.id), lead];
      cards.push({ id: pick.id, star: u.talents[pick.id] ?? 0, kind: 'lead', refund: 0, bonus: 0, lead: leadView(g, u, lead) });
      continue;
    }
    if (!open.length) { // 全城的都有工作，而且現在都挖不到
      const back = POACH.swap[rarity as 'SR' | 'SSR'], { id } = g.pick(same);
      u.resumes += back;
      cards.push({ id, star: u.talents[id] ?? 0, kind: 'none', refund: back, bonus: 0 });
      continue;
    }
    // 第一次抽保底有一位業務：新公司最需要，也才有划算的人可以簽
    const first = rarity === 'R' && u.stats.draw === 0 && !cards.some((c) => talentById.get(c.id)!.dept === 'sales') ? open.filter((x) => x.dept === 'sales') : [];
    const { id } = g.pick(first.length ? first : open), old = u.talents[id] ?? 0;
    if (!holds(u, id)) { // 拿到履歷，接下來要談條件；同一位又抽到，代表他對你更有興趣
      const known = u.leads.find((l) => l.talent === id), lead: Lead = { talent: id, from: 0, until: g.meta.now + CAREER.leadMs, mood: known?.mood ? Math.max(0.9, known.mood - 0.1) : newMood(g), left: CAREER.tries, walk: known?.walk };
      u.leads = [...u.leads.filter((l) => l !== known), lead];
      cards.push({ id, star: old, kind: 'lead', refund: 0, bonus: 0, lead: leadView(g, u, lead) });
      continue;
    }
    const full = old >= GACHA.maxStar, refund = full ? RARITY[rarity].refund : 0;
    // 退回的徵才券平均一定少於 1 張，否則滿星後可以無限抽
    const bonus = full && !refund && studio ? Math.round(Math.max(200, studio.ema * GACHA.bonusHours)) : 0;
    if (bonus) g.fund(studio!, bonus, `重複抽到${nameOf(id)}的獎金`);
    u.resumes += refund;
    if (!full) { u.talents[id] = old + 1; bondUp(u, id, 6); }
    cards.push({ id, star: u.talents[id]!, kind: full ? 'full' : 'star', refund, bonus });
  }
  // 公司裡的同一位人才跟著升星
  for (const s of g.studiosOf(userId)) for (const m of s.team) m.star = u.talents[m.id]!;
  g.dirty.users.add(userId);
  g.count(userId, ...Array.from({ length: times }, () => 'draw' as const));
  g.onUserChange(userId);
  return cards;
}
export const newMood = (g: Game) => round2(CAREER.mood[0]! + (CAREER.mood[1]! - CAREER.mood[0]!) * g.rng.uniform());
const bondUp = (u: User, id: string, n: number) => { const b = u.bonds[id]; if (b) b.loy = Math.min(100, b.loy + n); };
/** 名下最適合拿來開價的公司：看他去哪裡最能賺，不能開小公司來便宜請人。 */
export const bestFirm = (g: Game, u: User, id: string, star: number) => g.studiosOf(u.id).reduce<{ c: Company | null; v: number }>((a, c) => { const v = talentValue(c, id, star); return v > a.v || !a.c ? { c, v } : a; }, { c: null, v: 0 }).c;
/** 還沒有工作的人，現在開口要多少。 */
export function askOf(g: Game, u: User, l: Lead) {
  const star = Math.min(GACHA.maxStar, (u.talents[l.talent] ?? 0) + 1), c = bestFirm(g, u, l.talent, star);
  return askPay(fairPay(c, l.talent, star), l.mood ?? 1.15, c?.brand ?? 50, l.walk === true);
}

/** 一張徵才券的內容：還沒有工作的看期望薪水，在別人公司的看合約與忠誠度。 */
export function leadView(g: Game, me: User, l: Lead): LeadView {
  const base = { talent: l.talent, from: l.from, until: l.until, walk: l.walk === true, left: l.left ?? CAREER.tries };
  if (!l.from) return { ...base, boss: '', company: null, pay: 0, min: 0, ask: askOf(g, me, l), term: 0, loy: 0, bound: false, buyout: 0, stir: 0 };
  const u = g.user(l.from), at = g.studiosOf(u.id).find((c) => c.team.some((m) => m.id === l.talent)), pay = payOf(u, l.talent), b = bondOf(u, l.talent), min = Math.ceil(pay * POACH.raise * 10) / 10;
  return { ...base, boss: u.name, company: at?.name ?? null, pay, min, ask: min, term: at ? b.until : 0, loy: Math.round(b.loy), bound: Boolean(at) && bound(g, u, l.talent), buyout: buyoutCost(g, me, u, l.talent), stir: at ? stirFee(pay, talentValue(at, l.talent, u.talents[l.talent]!)) : 0 };
}
/** 買斷時直接給新薪水：行情價的一點五倍。 */
const buyoutPay = (u: User, id: string) => Math.ceil(payOf(u, id) * 1.5 * 10) / 10;
export function buyoutCost(g: Game, me: User, owner: User, id: string) {
  const star = Math.min(GACHA.maxStar, (me.talents[id] ?? 0) + 1);
  return buyoutFee(signingFee(g.studiosOf(me.id), id, star, buyoutPay(owner, id)), payOf(owner, id), bondOf(owner, id).until - g.meta.now);
}

/** 自動留人最多加到多少。 */
export function guardLimit(g: Game, u: User, id: string) {
  const c = g.studiosOf(u.id).find((x) => x.team.some((m) => m.id === id));
  return round2(Math.max(basePay(id) * POACH.guardBase, c ? talentValue(c, id, u.talents[id]!) * POACH.guard : 0));
}

export function bid(g: Game, userId: number, talent: unknown, from: unknown, rawPay: unknown) {
  const u = g.user(userId), c = g.ownStudio(userId), lead = u.leads.find((l) => l.talent === talent && l.from === from);
  need(lead, '這個挖角機會已經過了');
  need(!g.shielded(u), '保護期間不能挖角');
  const target = g.user(lead.from), id = lead.talent;
  need(reachable(g, u, id).includes(target), '現在挖不到他了，可以換回徵才券');
  need(!g.working(target.id).has(id) || !bound(g, target, id), '他還有合約。可以買斷合約，或先讓他對現任老闆失望');
  need(typeof rawPay === 'number' && Number.isFinite(rawPay) && rawPay <= 1e5, '請輸入薪水');
  const now = payOf(target, id), pay = round2(rawPay), cost = signingFee(g.studiosOf(userId), id, Math.min(GACHA.maxStar, (u.talents[id] ?? 0) + 1), pay);
  need(g.meta.now - c.dealAt >= BANK.newOwnerMs, '剛接手的公司 7 天內不能付簽約金');
  need(pay >= Math.ceil(now * POACH.raise * 10) / 10, `至少要開到每小時 ${Math.ceil(now * POACH.raise * 10) / 10}`);
  need(c.treasury >= cost, `公司現金不夠付簽約金 ${cost.toLocaleString('zh-TW')}`);
  u.leads = u.leads.filter((l) => l !== lead);
  g.dirty.users.add(userId);
  g.count(userId, 'poach');
  const p: Poach = { id: ++g.meta.serial, talent: id, from: target.id, to: userId, companyId: c.id, pay, cost, until: g.meta.now + POACH.answerMs };
  g.fund(c, -cost, `挖角${nameOf(id)}的簽約金`);
  if (!g.studiosOf(target.id).some((x) => x.team.some((m) => m.id === id))) { take(g, p); return { state: 'won' as const, pay }; } // 在家待業，沒有人留他
  if (target.guard && pay <= guardLimit(g, target, id)) { keep(g, p, true); return { state: 'kept' as const, pay }; }
  g.meta.poaches.push(p);
  g.notice(target.id, `${u.name}的「${c.name}」開每小時 ${pay} 挖你的${nameOf(id)}，一天內沒加薪他就會跳槽`, 'down', { tab: 'talent' });
  g.onUserChange(userId);
  return { state: 'waiting' as const, pay };
}

/** 對方加薪留人：薪水永久變貴，簽約金退給挖角的人。 */
function keep(g: Game, p: Poach, auto: boolean) {
  const from = g.user(p.from), to = g.user(p.to), c = g.companies.get(p.companyId), id = p.talent, back = swapOf(id);
  from.pay[id] = p.pay;
  from.moved[id] = g.meta.now; // 剛加薪的人一天內不會再被挖
  from.bonds[id] = { loy: Math.min(100, Math.max(50, bondOf(from, id).loy + 15)), until: g.meta.now + CAREER.termMs };
  to.resumes += back;
  g.dirty.users.add(to.id);
  for (const s of g.studiosOf(from.id)) for (const m of s.team) if (m.id === id) { m.pay = p.pay; g.dirty.companies.add(s.id); }
  if (c && c.status !== 'retired' && c.ownerId === to.id) g.fund(c, p.cost, `${nameOf(id)}沒挖到，簽約金退回`, 'back');
  g.dirty.users.add(from.id);
  g.notice(from.id, `${to.name}想挖${nameOf(id)}，你${auto ? '自動' : ''}加薪到每小時 ${p.pay} 把人留下來了`, 'down', { tab: 'talent' });
  g.notice(to.id, `${from.name}把${nameOf(id)}加薪到每小時 ${p.pay}，沒挖到。簽約金退回，另外換成 ${back} 張徵才券`, 'down', { tab: 'talent' });
}
export function take(g: Game, p: Poach, loy: number = CAREER.start.poach) {
  const from = g.user(p.from), to = g.user(p.to), id = p.talent, c = g.companies.get(p.companyId);
  if (!holds(from, id)) { // 等待期間人已經不在他那裡（例如公司倒閉）
    if (c && c.status !== 'retired' && c.ownerId === to.id) g.fund(c, p.cost, `${nameOf(id)}已經離開原公司，簽約金退回`, 'back');
    return g.notice(to.id, `${nameOf(id)}已經不在${from.name}那裡了，簽約金退回`, null, { tab: 'talent' });
  }
  lose(g, from, id);
  from.poachedAt = g.meta.now;
  const sorry = POACH.sorry[talentById.get(id)!.rarity as 'SR' | 'SSR'] ?? 0;
  from.resumes += sorry;
  const had = holds(to, id); // 等待期間自己又抽到同一種人才：合併成升星，不會出現兩位
  gain(g, to, id, had ? to.pay[id] : p.pay, loy);
  if (had) for (const s of g.studiosOf(to.id)) for (const m of s.team) if (m.id === id) m.star = to.talents[id]!;
  g.count(to.id, 'won');
  const home = !had && c && c.status !== 'retired' && c.ownerId === to.id && headcount(c) < seats(c.floors) ? c : null;
  if (home) { home.team.push({ id, star: to.talents[id]!, pay: p.pay }); g.recount(home); }
  g.notice(from.id, `${nameOf(id)}跳槽到${to.name}那邊了，補償你 ${sorry} 張徵才券。星等還在，挖回來就能接著升`, 'down', { tab: 'talent' });
  g.notice(to.id, `挖到${nameOf(id)}了${had ? '，你原本就有，直接升一星' : home ? '，已經到公司報到' : '。座位滿了，他先在家等'}`, 'up', { tab: 'talent' });
  g.event('talent', null, `${nameOf(id)}被「${c?.name ?? to.name}」高薪挖走`, c ?? null);
}

export function answer(g: Game, userId: number, poachId: unknown, stay: unknown) {
  const p = g.meta.poaches.find((x) => x.id === poachId && x.from === userId);
  need(p, '這件事已經結束了');
  g.meta.poaches = g.meta.poaches.filter((x) => x !== p);
  if (stay === true) keep(g, p, false); else take(g, p);
}
const swapOf = (id: string) => POACH.swap[talentById.get(id)!.rarity as 'SR' | 'SSR'] ?? 0;
/** 不挖了，換回徵才券。 */
export function dropLead(g: Game, userId: number, talent: unknown, from: unknown) {
  const u = g.user(userId), lead = u.leads.find((l) => l.talent === talent && l.from === from);
  need(lead, '這個挖角機會已經過了');
  u.leads = u.leads.filter((l) => l !== lead);
  const refund = lead.from ? swapOf(lead.talent) : 0; // 還沒有工作的人不用錢就能談，放棄沒有補償
  u.resumes += refund;
  g.dirty.users.add(userId);
  return { refund };
}
export function setGuard(g: Game, userId: number, on: unknown) {
  g.user(userId).guard = on === true;
  g.dirty.users.add(userId);
}
export function toggleLock(g: Game, userId: number, talent: unknown) {
  const u = g.user(userId);
  need(typeof talent === 'string' && holds(u, talent) && shared(talent), '這位人才不需要鎖定');
  if (u.locks.includes(talent)) u.locks = u.locks.filter((x) => x !== talent);
  else { need(u.locks.length < POACH.locks, `最多鎖定 ${POACH.locks} 位`); need(!g.meta.poaches.some((p) => p.from === userId && p.talent === talent), '已經有人在挖他了，先決定要不要留人'); u.locks.push(talent); }
  g.dirty.users.add(userId);
}
/** 讓人才離開，回到全城市場；薪水太貴時可以這樣做。 */
export function release(g: Game, userId: number, talent: unknown) {
  const u = g.user(userId);
  need(typeof talent === 'string' && holds(u, talent) && shared(talent), '這位人才不能放走');
  need(!g.meta.poaches.some((p) => p.from === userId && p.talent === talent), '有人正在挖他，先決定要不要留人');
  lose(g, u, talent);
  g.onUserChange(userId);
}

/** 到期的挖角與機會。 */
export function rosterStep(g: Game) {
  const { meta } = g, due = meta.poaches.filter((p) => p.until <= meta.now);
  if (due.length) { meta.poaches = meta.poaches.filter((p) => p.until > meta.now); for (const p of due) take(g, p); }
  for (const u of g.users.values()) for (const l of u.leads) if (l.until <= meta.now) {
    if (!l.from) { u.leads = u.leads.filter((x) => x !== l); g.dirty.users.add(u.id); continue; }
    const { refund } = dropLead(g, u.id, l.talent, l.from); g.notice(u.id, `挖角${nameOf(l.talent)}的機會過期，換成 ${refund} 張徵才券`, null); }
}
