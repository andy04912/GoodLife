// 政府的新招：挖馬路、金管會關切、傳喚質詢、拔樁，以及入閣當部長、推法案、選前爆料。
// 都不打市場信心，所以不算進下市的手法（見 delist.ts）。數字在 shared/arena.ts 的 DECREE。
import { DECREE, GOV, LAWS, PARTIES, STRIKES, type LawId, type PartyId, type StrikeId } from '../shared/arena.ts';
import { DAY, HOUR } from '../shared/economy.ts';
import { DECREE_LINES } from './content.ts';
import { onSales } from './impact.ts';
import { num } from './owe.ts';
import { allied, giver, useFavor } from './politics.ts';
import { int, need, type Company, type Game, type User } from './game.ts';

export interface Vote { kind: LawId; by: number; until: number; votes: Record<number, boolean> }
export interface Decrees {
  hits: { t: number; kind: StrikeId; target: number }[]; // 最近成功的出手，算多久以後才能再來
  minister: { id: number; party: PartyId } | null;
  vote: Vote | null; // 投票中的法案
  law: { kind: LawId; until: number; who: number[] } | null; // 實施中的法案；who：富人稅要繳的玩家，通過時就決定
  laws: { t: number; kind: LawId }[]; // 最近推過的法案
  leaks: { by: number; party: PartyId; hit: boolean }[]; // 這一屆的爆料
}
export const newDecrees = (): Decrees => ({ hits: [], minister: null, vote: null, law: null, laws: [], leaks: [] });

// ───────── 打人的四招 ─────────

/** 被傳喚的人不能買新聞，也不能請政府對付別人。 */
export const needFree = (g: Game, u: User) => need(u.summonUntil <= g.meta.now, `你被傳喚質詢，還有 ${Math.max(1, Math.ceil((u.summonUntil - g.meta.now) / HOUR))} 小時才能出手`);
export const digOf = (g: Game, c: Company) => c.buffs.find((b) => b.name === DECREE.digName && b.until > g.meta.now) ?? null;

export function checkStrike(g: Game, u: User, c: Company, kind: StrikeId) {
  need(c.kind === 'studio' && c.ownerId && c.ownerId !== u.id, '只能對其他玩家的公司');
  needFree(g, u);
  g.needFight(u, c);
  need(!allied(g, u, c), '盟友之間不能互打，要先解除結盟');
  need(c.fansUntil <= g.meta.now, `全城都在聲援「${c.name}」，政府不敢動它`);
  need(kind !== 'squeeze' || !c.wind, '它已經下市，本來就不能借錢');
  if (kind === 'summon') { const t = g.user(c.ownerId).summonAt; need(!t || g.meta.now - t >= DECREE.rest.summon, `它的老闆 ${DECREE.rest.summon / HOUR} 小時內已經被傳喚過了`); return; }
  need(!g.meta.decrees.hits.some((h) => h.kind === kind && h.target === c.id && g.meta.now - h.t < DECREE.rest[kind]), `${DECREE.rest[kind] / HOUR} 小時內已經有人用過這招了`);
}

export function strike(g: Game, userId: number, companyId: unknown, rawKind: unknown) {
  need(typeof rawKind === 'string' && Object.hasOwn(STRIKES, rawKind), '沒有這一招');
  const kind = rawKind as StrikeId, u = g.user(userId), c = g.company(int(companyId, '找不到這家公司')), { now } = g.meta;
  checkStrike(g, u, c, kind);
  useFavor(g, u, STRIKES[kind].cost);
  const owner = g.user(c.ownerId!), go = { tab: 'power' }, line = (k: 'dig' | 'squeeze' | 'summon') => g.fresh(DECREE_LINES[k]).replace('{c}', c.name).replace('{u}', owner.name);
  if (kind === 'uproot') {
    if (c.shieldUntil <= now) return { result: 'none' as const, effects: [{ text: `「${c.name}」根本沒有靠山，你白忙一場`, tone: 'down' as const }] };
    if (now - (c.shieldUntil - GOV.shieldMs) < DECREE.rootMs) return { result: 'firm' as const, effects: [{ text: `「${c.name}」的靠山剛上任，拔不動`, tone: 'down' as const }] };
    c.shieldUntil = 0;
    g.dirty.companies.add(c.id);
    g.notice(owner.id, `「${c.name}」的靠山被人拔掉了，現在擋不了檢舉`, 'down', go);
    return { result: 'done' as const, effects: [{ text: `「${c.name}」的靠山沒了`, tone: 'up' as const }] };
  }
  if (c.shieldUntil > now) {
    c.shieldUntil = 0;
    g.dirty.companies.add(c.id);
    g.notice(owner.id, `${u.name}想對「${c.name}」${STRIKES[kind].name}，被你的靠山擋下來了`, 'up', go);
    return { result: 'blocked' as const, effects: [{ text: `「${c.name}」有靠山，被擋下，對方知道是你`, tone: 'down' as const }] };
  }
  g.meta.decrees.hits.push({ t: now, kind, target: c.id });
  if (kind === 'dig') {
    g.addBuff(c, DECREE.digName, -DECREE.dig, DECREE.digMs / HOUR);
    g.event('gov', 'down', line('dig'), c, { impact: [onSales(-DECREE.dig, { hours: DECREE.digMs / HOUR })] });
    g.notice(owner.id, `「${c.name}」門口被挖馬路，營收 −${DECREE.dig * 100}%。可以花錢催工`, 'down', go);
    return { result: 'done' as const, effects: [{ text: `「${c.name}」營收 −${DECREE.dig * 100}%，${DECREE.digMs / HOUR} 小時`, tone: 'up' as const, foe: true }] };
  }
  if (kind === 'squeeze') {
    c.squeezeUntil = now + DECREE.squeezeMs;
    g.dirty.companies.add(c.id);
    g.event('gov', 'down', line('squeeze'), c);
    g.notice(owner.id, `金管會盯上「${c.name}」：${DECREE.squeezeMs / HOUR} 小時不能借錢，貸款利息 ×${DECREE.squeeze}`, 'down', { tab: 'bank' });
    return { result: 'done' as const, effects: [{ text: `「${c.name}」${DECREE.squeezeMs / HOUR} 小時不能借錢`, tone: 'up' as const }, { text: `貸款利息 ×${DECREE.squeeze}`, tone: 'up' as const }] };
  }
  owner.summonAt = now;
  owner.summonUntil = now + DECREE.summonMs;
  g.dirty.users.add(owner.id);
  g.event('gov', 'down', line('summon'), c);
  g.notice(owner.id, `你被傳喚質詢：${DECREE.summonMs / HOUR} 小時不能買新聞、不能檢舉。可以花 ${DECREE.sick} 點人情請病假`, 'down', go);
  return { result: 'done' as const, effects: [{ text: `${owner.name} ${DECREE.summonMs / HOUR} 小時不能買新聞、不能檢舉`, tone: 'up' as const }] };
}
/** 催工費：剩下的時間會少賺多少，付一半。 */
export const rushFee = (g: Game, c: Company) => { const d = digOf(g, c); return d ? Math.max(DECREE.rushMin, Math.round((Math.max(0, g.steady(c)) * DECREE.dig * (d.until - g.meta.now)) / HOUR * DECREE.rush)) : 0; };
export function rush(g: Game, userId: number) {
  const c = g.ownStudio(userId), d = digOf(g, c);
  need(d, '門口沒有在挖馬路');
  const fee = rushFee(g, c);
  need(c.treasury >= fee, '公司現金不夠');
  g.fund(c, -fee, '催工費');
  c.buffs = c.buffs.filter((b) => b !== d);
  g.onUserChange(userId);
  return { fee };
}
export function sickLeave(g: Game, userId: number) {
  const u = g.user(userId);
  need(u.summonUntil > g.meta.now, '你沒有被傳喚');
  useFavor(g, u, DECREE.sick);
  u.summonUntil = 0;
}

// ───────── 部長 ─────────

/** 選贏那一黨裡，捐款占身家比例最高的人當部長，任期到下次選舉。 */
export function appoint(g: Game, party: PartyId) {
  const best = Object.entries(g.meta.gov.gifts).filter(([, x]) => x[party] > 0).map(([id, x]) => ({ id: Number(id), part: x[party] / Math.max(1, giver(g, Number(id), x)) })).sort((a, b) => b.part - a.part || a.id - b.id)[0];
  g.meta.decrees.minister = best ? { id: best.id, party } : null;
  if (!best) return;
  const u = g.user(best.id);
  g.event('gov', 'up', `${u.name}入閣當${PARTIES[party].post}，上任第一件事是換一張更大的椅子`);
  g.notice(u.id, `你當上${PARTIES[party].post}了：用人情每次少花 ${DECREE.minister} 點，到下次選舉`, 'up', { tab: 'power' });
}

// ───────── 法案 ─────────

const bosses = (g: Game) => [...g.users.values()].filter((u) => g.studiosOf(u.id).some((c) => c.status === 'listed'));
const refresh = (g: Game) => { for (const id of g.users.keys()) g.onUserChange(id); };
export function checkLaw(g: Game, u: User, kind: LawId) {
  const { decrees: d, now } = g.meta;
  g.needFighter(u);
  need(!d.vote, '另一個法案還在投票');
  need(!d.law, '等現在的法案結束');
  const last = d.laws.findLast((x) => x.kind === kind);
  need(!last || now - last.t >= DECREE.lawRestMs, `${DECREE.lawRestMs / DAY} 天內推過了`);
  need(kind !== 'tax' || bosses(g).length > DECREE.rich, `要超過 ${DECREE.rich} 位老闆才能推`);
}
export function propose(g: Game, userId: number, rawKind: unknown) {
  need(typeof rawKind === 'string' && Object.hasOwn(LAWS, rawKind), '沒有這個法案');
  const kind = rawKind as LawId, u = g.user(userId), { decrees: d, now } = g.meta;
  checkLaw(g, u, kind);
  useFavor(g, u, DECREE.law);
  d.vote = { kind, by: userId, until: now + DECREE.voteMs, votes: { [userId]: true } };
  d.laws = [...d.laws.filter((x) => now - x.t < DECREE.lawRestMs), { t: now, kind }];
  g.event('gov', null, `${u.name}提出「${LAWS[kind].name}」，全城投票 ${DECREE.voteMs / HOUR} 小時`);
  for (const x of bosses(g)) if (x.id !== userId) g.notice(x.id, `「${LAWS[kind].name}」投票中，去投一票`, null, { tab: 'power' });
  refresh(g);
}
export function castVote(g: Game, userId: number, yes: unknown) {
  const { vote } = g.meta.decrees;
  need(vote, '投票已經結束了');
  need(typeof yes === 'boolean', '請選擇贊成或反對');
  g.needFighter(g.user(userId));
  vote.votes[userId] = yes;
  refresh(g);
}
/** 贊成比反對多就通過，平手不過。 */
function count(g: Game) {
  const d = g.meta.decrees, v = d.vote!, all = Object.values(v.votes), yes = all.filter(Boolean).length, no = all.length - yes, { name } = LAWS[v.kind];
  d.vote = null;
  if (yes <= no) return g.event('gov', null, `「${name}」${yes}：${no} 沒過，立委們早早下班`);
  const who = v.kind === 'tax' ? bosses(g).map((u) => ({ u, n: g.networth(u.id) })).sort((a, b) => b.n - a.n).slice(0, DECREE.rich).map((x) => x.u) : [];
  d.law = { kind: v.kind, until: g.meta.now + DECREE.lawMs, who: who.map((u) => u.id) };
  if (v.kind === 'tax') {
    g.event('gov', 'down', `「${name}」${yes}：${no} 通過！${who.map((u) => u.name).join('、')}被點名多繳稅`, null, { impact: [onSales(-DECREE.tax, { hours: DECREE.lawMs / HOUR })] });
    for (const u of who) g.notice(u.id, `「${name}」通過，你的公司營收 −${DECREE.tax * 100}%，${DECREE.lawMs / HOUR} 小時`, 'down', { tab: 'power' });
  } else g.event('gov', 'up', `「${name}」${yes}：${no} 通過！全城的燈今晚都不會關`, null, { impact: [onSales(DECREE.over, { hours: DECREE.lawMs / HOUR })] });
}
/** 實施中的法案對這家公司的營收加減。 */
export function lawPct(g: Game, c: Company) {
  const { law } = g.meta.decrees;
  if (!law || law.until <= g.meta.now || !c.ownerId) return 0;
  return law.kind === 'over' ? DECREE.over : law.who.includes(c.ownerId) ? -DECREE.tax : 0;
}

// ───────── 選前爆料 ─────────

export const leakFee = (g: Game, u: User) => Math.max(DECREE.leakMin, Math.round(g.networth(u.id) * DECREE.leakRate));
/** 爆料讓躺著賺黨的民調加減多少；每一黨合計有上限。 */
export function leakLean(g: Game) {
  const by = (p: PartyId) => Math.max(-DECREE.leakCap, Math.min(DECREE.leakCap, g.meta.decrees.leaks.reduce((n, x) => n + (x.party === p ? (x.hit ? -1 : 1) * DECREE.leak : 0), 0)));
  return by('chill') - by('grind');
}
/** 還沒投票、可以投的人才要提醒。 */
export const toVote = (g: Game, u: User) => { const { vote } = g.meta.decrees; if (!vote || u.id in vote.votes) return false; try { g.needFighter(u); return true; } catch { return false; } };
export function checkLeak(g: Game, u: User) {
  g.needFighter(u);
  need(!g.meta.decrees.leaks.some((x) => x.by === u.id), '這一屆你已經爆過料了');
  need(u.cash >= leakFee(g, u), `現金還差 ${num(leakFee(g, u) - Math.max(0, u.cash))}`);
}
export function leak(g: Game, userId: number, party: unknown) {
  need(party === 'chill' || party === 'grind', '請選擇政黨');
  const u = g.user(userId), fee = leakFee(g, u), { name } = PARTIES[party];
  checkLeak(g, u);
  g.pay(u, fee, 'leak', null);
  const hit = g.rng.uniform() >= DECREE.leakFail;
  g.meta.decrees.leaks.push({ by: userId, party, hit });
  // 成功是匿名的；失敗會被點名
  g.event('gov', hit ? 'down' : 'up', hit ? g.fresh(DECREE_LINES.leak).replace('{p}', name) : `${u.name}爆${name}的料，照片裡的人卻是自己，支持者更團結了`);
  refresh(g);
  return { hit };
}

export function decreeStep(g: Game) {
  const { decrees: d, now } = g.meta;
  if (d.law && now >= d.law.until) { g.event('gov', null, `「${LAWS[d.law.kind].name}」到期了`); d.law = null; refresh(g); }
  if (d.vote && now >= d.vote.until) { count(g); refresh(g); }
  if (d.hits.length && now - d.hits[0]!.t > 3 * DAY) d.hits = d.hits.filter((h) => now - h.t <= 3 * DAY);
}
