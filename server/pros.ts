// 人才池：城市裡每一位人才現在在哪裡、什麼狀態；直接談、公開搶人、挖角、強制收買、挑撥、留人、升星。
import { BANK, DOOM, copiesOf } from '../shared/arena.ts';
import type { ProView } from '../shared/api.ts';
import { BONUS, CAREER, DOG_SCORE, FAME, LEAVE, RAISE, askPay, bonusCost, bonusGain, buyoutFee, careOf, dealChance, fairPay, lowRatio, loyaltyGoal, mostOf, offerScore, proItch, raiseLoyalty, raisedPay, signingOf, starOf, stayScore, stirFee, walkRate, wantsMet, wantsOf, type Leaning } from '../shared/career.ts';
import { CFG, DAY, HOUR, LEVER, WAGES, headcount, moveCost, payCut, payroll, power, revenue, round2, seats, talentValue, teamWithout, worthHiring, type Wage } from '../shared/economy.ts';
import { RARITY, TALENTS, basePay, skillSum, talentById, talentPower, type Member, type Rarity } from '../shared/talents.ts';
import { checkPct, checkStay, fame, leaningOf, payBonus, present, reason } from './career.ts';
import { poached, stirHit } from './delist.ts';
import { GameError, need, type Company, type Game, type User } from './game.ts';
import { flagship } from './politics.ts';

/** 一份條件。user 是 null 代表電腦公司；fee 是先付的簽約金，沒被選上會退回；電腦公司的 pay 是行情的幾倍。分數每次重算。 */
export interface Offer { user: number | null; company: number; pay: number; fee: number }
/** 正在搶這個人。hunt：他在找工作；poach：挖別人的員工；quit：他提了離職。 */
export interface Contest { why: 'hunt' | 'poach' | 'quit'; until: number; offers: Offer[] }
export interface Pro {
  id: number;
  talent: string;
  xp: number; // 累積上班幾小時，決定星等；跟著他自己走
  owner: number | null; // 老闆是哪位玩家；在電腦公司上班或沒有工作時是 null
  at: number | null; // 在哪間公司上班；有老闆但沒有上班＝在家待命
  pay: number;
  loy: number;
  term: number; // 合約到期時間；0＝沒有合約
  since: number; // 到職時間
  rest: number; // 休息到什麼時候；0＝沒有在休息
  idle: number; // 從什麼時候開始待命；0＝沒有
  free: number; // 從什麼時候開始找工作
  mood: number; // 直接談時，開價是行情的幾倍
  lock: boolean;
  quit: number; // 提了離職，要加到多少才留；0＝沒有
  level?: Leaning; // 想離職的程度；2＝心意已決，留不住
  why?: string; // 為什麼想走
  contest: Contest | null;
  eye: { user: number; until: number } | null; // 主動應徵哪一位玩家
  no: Record<number, number>; // 每位玩家殺價失敗幾次
  study: number; // 上次進修的時間
  told?: number; // 已經提醒過老闆快到期的那份合約（記它的到期時間）；換了新合約就會再提醒
  eased?: boolean; // 調薪多加的部分已經退回過，只退一次（easePay）
  drops?: Record<number, number>; // 放棄過出價的玩家，到什麼時候才能再出價
}
export type ProStatus = 'hunt' | 'open' | 'quit' | 'bound' | 'bid' | 'rest';

const money = (n: number) => Math.round(n).toLocaleString('zh-TW'), tenth = (x: number) => Math.ceil(x * 10 - 1e-6) / 10;
export const nameOf = (p: Pro) => talentById.get(p.talent)!.name;
export const rarityOf = (p: Pro) => talentById.get(p.talent)!.rarity;
export const starsOf = (p: Pro) => starOf(p.xp);
/** 放進公司名單的樣子；pro 是他自己的編號，有好幾位一樣的人才時才分得出是哪一位。 */
export const memberOf = (p: Pro, pay = p.pay): Member => ({ id: p.talent, star: starsOf(p), pay, pro: p.id });
export const prosOf = (g: Game, userId: number) => g.meta.pros.filter((p) => p.owner === userId);
/** 這位玩家有幾位這種稀有度的人才；所有公司和在家等座位的都算。 */
export const countOf = (g: Game, userId: number, rarity: Rarity) => g.meta.pros.reduce((n, p) => n + (p.owner === userId && rarityOf(p) === rarity ? 1 : 0), 0);
/** 這位玩家現在的上限：公司越多越高。公司變少時，超過的人都留著，降到上限以下才能再請。 */
const mostFor = (g: Game, userId: number, rarity: Rarity) => mostOf(rarity, g.studiosOf(userId).length);
/** 還能再請幾位一樣的人才：同一種的上限和同一種稀有度的上限，取比較少的。 */
export const spare = (g: Game, userId: number, talent: string) => { const { rarity } = talentById.get(talent)!; return Math.min(CAREER.same - g.meta.pros.reduce((n, p) => n + (p.owner === userId && p.talent === talent ? 1 : 0), 0), mostFor(g, userId, rarity) - countOf(g, userId, rarity)); };
/** 為什麼不能再請這種人才；還請得了就是 null。 */
const fullOf = (g: Game, userId: number, talent: string) => {
  if (spare(g, userId, talent) > 0) return null;
  const { name, rarity } = talentById.get(talent)!, kind = `${RARITY[rarity].name}人才`, max = mostFor(g, userId, rarity), n = countOf(g, userId, rarity);
  if (g.meta.pros.filter((p) => p.owner === userId && p.talent === talent).length >= CAREER.same) return `已經有 ${CAREER.same} 位${name}，到上限了`;
  return n > max ? `${kind}有 ${n} 位，超過上限 ${max} 位` : `${kind}已經有 ${max} 位，到上限了`;
};
const bossOf = (g: Game, p: Pro) => (p.owner === null ? null : g.user(p.owner));
const firmOf = (g: Game, p: Pro) => (p.at === null ? null : g.companies.get(p.at) ?? null);
/** 合約還綁得住他嗎？忠誠度太低時，合約形同虛設。 */
export const isBound = (g: Game, p: Pro) => p.at !== null && p.term > g.meta.now && p.loy >= CAREER.openAt;
export function statusOf(g: Game, p: Pro): ProStatus {
  if (p.quit) return 'quit';
  if (p.contest) return 'bid';
  if (p.at === null && p.owner === null) return p.rest > g.meta.now ? 'rest' : 'hunt';
  return isBound(g, p) ? 'bound' : 'open';
}

// ───────── 行情與分數 ─────────

/** 電腦公司的形象固定在 45～80 之間。 */
const npcBrand = (c: Company) => 45 + ((c.id * 37) % 36);
/** 一次算整個人才池時，種類和星等一樣、又不在這間公司的人，去了多賺的錢都一樣，不用每位重算；算完就丟掉。 */
let memo: Map<string, number> | null = null;
function valueAt(c: Company, p: Pro, m: Member) {
  if (!memo || p.at === c.id) return talentValue(c, m);
  const key = `${c.id} ${m.id} ${m.star}`, old = memo.get(key), v = old ?? talentValue(c, m);
  if (old === undefined) memo.set(key, v);
  return v;
}
/** 這位玩家名下，他去了最能賺的那間公司；不能開小公司來便宜請人。 */
export function bestFirm(g: Game, u: User, p: Pro) {
  const m = memberOf(p);
  return g.studiosOf(u.id).reduce<{ c: Company | null; v: number }>((a, c) => { const v = valueAt(c, p, m); return !a.c || v > a.v ? { c, v } : a; }, { c: null, v: 0 });
}
/** 對這位玩家來說的行情：公司越大，本來就該給越多。 */
export const fairFor = (g: Game, u: User, p: Pro) => { const { c, v } = bestFirm(g, u, p); return fairPay(c, memberOf(p), v); };
/** 直接談的開價。 */
export const askFor = (g: Game, u: User, p: Pro) => askPay(fairFor(g, u, p), p.mood, bestFirm(g, u, p).c?.brand ?? 50, p.eye?.user === u.id);
const scoreOf = (g: Game, p: Pro, o: Offer) => {
  const c = g.companies.get(o.company);
  if (!c) return 0;
  if (o.user === null) return offerScore(p.talent, o.pay, npcBrand(c), 30);
  return offerScore(p.talent, o.pay / fairFor(g, g.user(o.user), p), c.brand, c.tired) + Math.round(g.dog(o.user) * DOG_SCORE); // 小公司有夢最美，加一點分
};
/** 他對現在這間公司打的分數。 */
function stayOf(g: Game, p: Pro, pay = p.pay) {
  const c = firmOf(g, p), u = bossOf(g, p);
  if (!c) return u ? 25 : 0; // 在家待命的人很容易被帶走
  return c.kind === 'npc' ? stayScore(p.talent, pay / fairPay(null, memberOf(p)), npcBrand(c), 30, p.loy) : stayScore(p.talent, pay / fairPay(c, memberOf(p)), c.brand, c.tired, p.loy);
}
/** 自動留人最多加到多少。 */
export function guardLimit(g: Game, p: Pro) {
  const c = firmOf(g, p);
  return round2(Math.max(basePay(p.talent) * CAREER.guardBase, c && c.kind === 'studio' ? talentValue(c, memberOf(p)) * CAREER.guard : 0));
}
/** 忠誠度不夠自動續約的人，合約到期時自動留人會付多少薪水續約；null＝不會續約。 */
const renewPay = (g: Game, p: Pro, fair: number) => { const pay = Math.max(p.pay, fair); return bossOf(g, p)?.guard && pay <= guardLimit(g, p) ? pay : null; };
/** 合約快到期、他又可能不續約，要提醒老闆。 */
const ending = (g: Game, p: Pro) => { const left = p.term - g.meta.now; return p.at !== null && p.owner !== null && !p.contest && left > 0 && left <= CAREER.remindMs && p.loy < CAREER.renewAt; };
/** 要加到多少，他才會覺得留下來比較好。加太多也留不住時回傳 null。 */
function payToStay(g: Game, p: Pro, best: number) {
  const top = fairPay(firmOf(g, p)?.kind === 'studio' ? firmOf(g, p) : null, memberOf(p)) * 1.85;
  for (let pay = p.pay; pay <= top * 1.05; pay = pay * 1.04 + 0.05) if (stayOf(g, p, pay) > best) return round2(tenth(pay));
  return null;
}

// ───────── 進出公司 ─────────

/** 公司的人才名單以人才池為準。 */
function sync(g: Game, id: number | null) {
  const c = id === null ? null : g.companies.get(id);
  if (!c || c.kind !== 'studio' || c.status === 'retired') return;
  c.team = g.meta.pros.filter((p) => p.at === id && p.owner === c.ownerId).map((p) => memberOf(p));
  g.recount(c);
}
export const syncAll = (g: Game) => { for (const c of g.companies.values()) if (c.kind === 'studio') sync(g, c.id); };
/** 簽約金退給當初付錢的公司；公司已經倒閉或換老闆就退不了，回傳 null。 */
const payer = (g: Game, o: Offer) => { const c = g.companies.get(o.company); return o.user !== null && c && c.status !== 'retired' && c.ownerId === o.user ? c : null; };
const refund = (g: Game, p: Pro, o: Offer) => { const c = payer(g, o); if (c && o.fee) g.fund(c, o.fee, `${nameOf(p)}的簽約金退回`, 'back'); };
function cancel(g: Game, p: Pro, except: Offer | null = null) {
  for (const o of p.contest?.offers ?? []) if (o !== except) refund(g, p, o);
  p.contest = null;
  p.quit = 0;
}
/** 離開現在的公司。rest：要不要先休息一天。 */
export function leave(g: Game, p: Pro, rest: boolean) {
  const old = p.at, boss = p.owner;
  cancel(g, p);
  Object.assign(p, { owner: null, at: null, term: 0, lock: false, idle: 0, eye: null, no: {}, loy: 60, rest: rest ? g.meta.now + CAREER.restMs : 0, free: g.meta.now, mood: newMood(g) });
  sync(g, old);
  if (boss !== null) g.onUserChange(boss);
}
const newMood = (g: Game) => round2(CAREER.mood[0]! + (CAREER.mood[1]! - CAREER.mood[0]!) * g.rng.uniform());
/** 到新公司報到；沒有座位就先在家待命。 */
function join(g: Game, p: Pro, c: Company, pay: number, loy: number) {
  const old = p.at, boss = p.owner, room = c.kind === 'npc' || headcount(c) < seats(c.floors);
  Object.assign(p, { owner: c.kind === 'npc' ? null : c.ownerId, at: room ? c.id : null, idle: room ? 0 : g.meta.now, pay: round2(pay), loy, term: g.meta.now + CAREER.termMs, since: g.meta.now, rest: 0, lock: false, quit: 0, contest: null, eye: null, no: {}, bonus: 0 });
  if (old !== null) sync(g, old);
  if (room) sync(g, c.id);
  if (boss !== null) g.onUserChange(boss);
  if (p.owner !== null) {
    const u = g.user(p.owner);
    if (!u.met.includes(p.talent)) u.met.push(p.talent);
    g.dirty.users.add(u.id);
    g.onUserChange(u.id);
    if (rarityOf(p) === 'SSR') g.event('talent', 'up', `傳說人才「${nameOf(p)}」加入「${c.name}」`, c);
  }
  return room;
}

const find = (g: Game, id: unknown) => { const p = g.meta.pros.find((x) => x.id === id); need(p, '他已經離開這座城市了'); return p; };
const mine = (g: Game, userId: number, id: unknown) => { const p = find(g, id); need(p.owner === userId, '這位人才不在你手上'); return p; };
/** 別人的員工受什麼保護，連挑撥都不行；沒有就回傳 null。 */
function guarded(g: Game, p: Pro): string | null {
  const u = bossOf(g, p);
  if (p.lock) return '老闆把他鎖定了，現在挖不動';
  if (g.meta.now - p.since < CAREER.settleMs) return `他剛到職，${Math.ceil((CAREER.settleMs - (g.meta.now - p.since)) / HOUR)} 小時後才挖得動`;
  if (u && g.shielded(u)) return '他的老闆還在保護期';
  return null;
}
/** 老闆剛被搶走一位，到什麼時候才能再挖角；0＝現在就可以。只管挖角，強制收買和挑撥不受限。 */
const calmUntil = (g: Game, p: Pro) => { const u = bossOf(g, p), t = u ? u.poachedAt + CAREER.victimMs : 0; return u?.poachedAt && t > g.meta.now ? t : 0; };
const asFirm = (c: Company) => ({ floors: c.floors, brand: c.brand, tired: c.tired, listed: c.status === 'listed' });
/** 史詩和傳說會挑公司：條件沒到，付再多錢也不來。 */
function picky(p: Pro, c: Company) {
  const miss = wantsOf(p.talent, asFirm(c)).filter((x) => !x.ok);
  need(!miss.length, `「${c.name}」還達不到${nameOf(p)}的要求：${miss.map((x) => `${x.text}（現在${/^\d/.test(x.now) ? ` ${x.now}` : x.now}）`).join('、')}`);
}
/** 出手找人之前共同的檢查。 */
function ready(g: Game, userId: number, p: Pro) {
  const u = g.user(userId), c = g.ownStudio(userId);
  need(p.owner !== userId, '他已經是你的人了');
  const max = fullOf(g, userId, p.talent); need(!max, max ?? '');
  need(p.owner === null || !g.shielded(u), '保護期間不能挖其他玩家的員工'); // 找工作的人、電腦公司的人都可以找，不然新人一個都請不到
  need(p.rest <= g.meta.now, '他想先休息，還不找工作');
  need(!p.eye || p.eye.user === userId, '他正在跟別家公司談');
  return { u, c };
}

// ───────── 直接談 ─────────

/** 可以直接談的人：找工作中的稀有人才，或主動來應徵你的人。 */
const direct = (g: Game, userId: number, p: Pro) => statusOf(g, p) === 'hunt' && (p.eye ? p.eye.user === userId : rarityOf(p) === 'R');
export function sign(g: Game, userId: number, id: unknown, rawPay: unknown) {
  const p = find(g, id), { u, c } = ready(g, userId, p), ask = askFor(g, u, p), brand = bestFirm(g, u, p).c?.brand ?? 50;
  need(direct(g, userId, p), statusOf(g, p) === 'hunt' ? '這麼搶手的人要公開搶，先開出你的條件' : '他現在沒有在找工作');
  need((p.no[userId] ?? 0) < CAREER.tries, '他不想再跟你談了');
  need(typeof rawPay === 'number' && Number.isFinite(rawPay) && rawPay > 0 && rawPay <= 1e5, '請輸入薪水');
  const pay = round2(Math.min(rawPay, ask * 3)), chance = dealChance(pay, ask, brand);
  need(chance > 0, `太低了，至少要開到每小時 ${tenth(ask * CAREER.haggle)}`);
  g.count(userId, 'scout');
  if (chance < 1 && g.rng.uniform() >= chance) {
    p.no[userId] = (p.no[userId] ?? 0) + 1;
    const left = CAREER.tries - p.no[userId]!;
    if (!left) p.eye = null;
    return { state: left ? 'refused' as const : 'gone' as const, left };
  }
  const start = p.eye ? CAREER.start.walk : CAREER.start.ask, working = join(g, p, c, pay, Math.round(Math.max(35, Math.min(90, start * Math.min(1.2, pay / ask)))));
  g.count(userId, 'sign');
  return { state: 'signed' as const, left: 0, working };
}
/** 能直接談、而且照開價簽下來會讓公司多賺的人。 */
export function bestPicks(g: Game, u: User, c: Company): Pro[] {
  const list = g.meta.pros.filter((p) => direct(g, u.id, p) && (p.no[u.id] ?? 0) < CAREER.tries).sort((a, b) => a.mood - b.mood).filter((p, i, all) => all.slice(0, i).filter((x) => x.talent === p.talent).length < spare(g, u.id, p.talent));
  const picks = worthHiring(c, list.map((p) => memberOf(p, askFor(g, u, p))), seats(c.floors) - headcount(c), g.cycle(c.industry) * g.boost(c));
  const left = { R: mostFor(g, u.id, 'R') - countOf(g, u.id, 'R'), SR: mostFor(g, u.id, 'SR') - countOf(g, u.id, 'SR'), SSR: Infinity }; // 先挑到最划算的，那種稀有度滿了就跳過
  return picks.map((m) => list.find((p) => p.id === m.pro)!).filter((p) => left[rarityOf(p)]-- > 0);
}
/** 一次簽下多位，全部照他們開的條件。 */
export function signMany(g: Game, userId: number, ids: unknown) {
  need(Array.isArray(ids) && ids.length > 0 && ids.length <= 40, '請選擇人才');
  const u = g.user(userId), c = g.ownStudio(userId), joined: string[] = [];
  for (const id of new Set(ids)) {
    const p = g.meta.pros.find((x) => x.id === id);
    if (!p || !direct(g, userId, p) || spare(g, userId, p.talent) <= 0 || headcount(c) >= seats(c.floors)) continue;
    sign(g, userId, p.id, askFor(g, u, p));
    joined.push(p.talent);
  }
  need(joined.length, headcount(c) >= seats(c.floors) ? '座位滿了，先加蓋樓層' : '他們都被別家公司簽走了');
  return { joined };
}

// ───────── 搶人 ─────────

/** 放棄過出價，到什麼時候才能再出價；0＝現在就可以。 */
const waitOf = (g: Game, userId: number, p: Pro) => { const t = p.drops?.[userId] ?? 0; return t > g.meta.now ? t : 0; };
/** 最低要開多少。 */
const minPay = (g: Game, u: User, p: Pro) => (p.at === null && p.owner === null ? tenth(fairFor(g, u, p) * lowRatio(p.talent)) : tenth(p.pay * (p.quit ? 1 : CAREER.raise)));
/** 開出條件：找工作中的史詩與傳說、想跳槽的人、提了離職的人都用這個。 */
export function offer(g: Game, userId: number, id: unknown, rawPay: unknown) {
  const p = find(g, id), { u, c } = ready(g, userId, p), status = statusOf(g, p), poach = p.at !== null || p.owner !== null, best = bestFirm(g, u, p);
  need(!direct(g, userId, p), '他可以直接談，不用搶');
  need(status !== 'bound', '他還有合約。可以強制收買，或先讓他對老闆失望');
  need(!waitOf(g, userId, p), `你放棄過他，${Math.ceil((waitOf(g, userId, p) - g.meta.now) / HOUR)} 小時後才能再出價`);
  if (poach && !p.contest) { const why = guarded(g, p), t = calmUntil(g, p); need(!why, why ?? ''); need(!t, `他的老闆剛被搶走一位，${Math.ceil((t - g.meta.now) / HOUR)} 小時後才能挖角；現在只能強制收買`); }
  need(g.meta.now - c.dealAt >= BANK.newOwnerMs, '剛接手的公司 7 天內不能搶人');
  if (!p.contest?.offers.some((o) => o.user === userId)) picky(p, c); // 已經在搶的人，只是加價就不再檢查
  need(typeof rawPay === 'number' && Number.isFinite(rawPay) && rawPay <= 1e5, '請輸入薪水');
  const pay = round2(rawPay), low = minPay(g, u, p), old = p.contest?.offers.find((o) => o.user === userId) ?? null, fee = signingOf(p.talent, pay, poach ? best.v : 0);
  need(pay >= low, `至少要開到每小時 ${low}`);
  need(!old || pay > old.pay, '新的條件要比上次好');
  need(c.treasury + (old && old.company === c.id ? old.fee : 0) >= fee, `公司現金不夠付簽約金 ${money(fee)}`);
  const k = (p.contest ??= { why: poach ? 'poach' : 'hunt', until: g.meta.now + (poach ? CAREER.poachMs : CAREER.huntMs), offers: [] }), before = [...k.offers].sort((a, b) => scoreOf(g, p, b) - scoreOf(g, p, a))[0];
  if (old) { refund(g, p, old); k.offers = k.offers.filter((o) => o !== old); }
  g.fund(c, -fee, `搶人才「${nameOf(p)}」的簽約金`);
  const mineNow: Offer = { user: userId, company: c.id, pay, fee };
  k.offers.push(mineNow);
  if (k.why !== 'quit' && k.until - g.meta.now < CAREER.lateMs) k.until = g.meta.now + CAREER.lateMs;
  g.count(userId, 'scout', ...(poach && !old ? ['poach' as const] : []));
  const score = scoreOf(g, p, mineNow), rivals = k.offers.filter((o) => o !== mineNow).map((o) => scoreOf(g, p, o)), lead = rivals.every((x) => x < score);
  if (lead && before && before.user !== null && before.user !== userId) g.notice(before.user, `「${c.name}」搶人才「${nameOf(p)}」的條件超過你了`, 'down', { tab: 'talent' });
  if (poach && !old && p.owner !== null) g.notice(p.owner, `「${c.name}」在挖你的人才「${nameOf(p)}」，${Math.round((k.until - g.meta.now) / HOUR)} 小時內可以加薪留人`, 'down', { tab: 'talent' });
  g.onUserChange(userId);
  return { score, lead, stay: k.why === 'poach' ? stayOf(g, p) : null, until: k.until };
}
/** 放棄搶他：收回自己的條件，簽約金全額退給當初付錢的公司。沒有別人在搶，這場就結束。 */
export function drop(g: Game, userId: number, id: unknown) {
  const p = find(g, id), k = p.contest, o = k?.offers.find((x) => x.user === userId), name = nameOf(p);
  need(k && o, '你沒有在搶他');
  need(k.until - g.meta.now > CAREER.holdMs, `他做決定前 ${CAREER.holdMs / HOUR} 小時不能放棄`);
  const c = payer(g, o);
  need(c, '當初出價的公司已經不是你的了');
  refund(g, p, o);
  k.offers = k.offers.filter((x) => x !== o);
  p.drops = { ...Object.fromEntries(Object.entries(p.drops ?? {}).filter(([, t]) => t > g.meta.now)), [userId]: g.meta.now + CAREER.dropMs };
  for (const x of k.offers) if (x.user !== null) g.notice(x.user, `「${c.name}」放棄搶人才「${name}」了`, 'up', { tab: 'talent' });
  if (!k.offers.length && k.why !== 'quit') { // 提離職的人還是要走，等時間到
    if (p.owner !== null) g.notice(p.owner, `「${c.name}」放棄挖你的人才「${name}」了`, 'up', { tab: 'talent' });
    cancel(g, p);
  }
  g.onUserChange(userId);
  return { back: o.fee, company: c.name };
}
/** 時間到了，他做決定。 */
export function settle(g: Game, p: Pro, go = false) {
  const k = p.contest!, good = (o: Offer) => { const c = g.companies.get(o.company); return c && c.status !== 'retired' && (o.user === null ? c.kind === 'npc' : c.ownerId === o.user && spare(g, o.user, p.talent) > 0); };
  const rank = k.offers.filter(good).map((o) => ({ o, s: scoreOf(g, p, o) })).sort((a, b) => b.s - a.s), top = rank[0], name = nameOf(p), boss = bossOf(g, p), tell = (o: Offer, text: string, tone: 'up' | 'down') => { if (o.user !== null) g.notice(o.user, text, tone, { tab: 'talent' }); };
  if (k.why === 'quit' && !go && boss?.guard && p.level !== 2 && p.quit <= guardLimit(g, p)) { // 自動留人：老闆沒空處理，時間到才加薪
    p.pay = Math.max(p.pay, p.quit);
    g.notice(boss.id, `你沒空處理，自動幫${name}加薪到每小時 ${p.pay}，把人留住了`, null, { tab: 'talent' });
    keep(g, p);
    return sync(g, p.at);
  }
  for (const o of k.offers) if (o.user !== null && g.companies.get(o.company)?.ownerId === o.user) { const full = fullOf(g, o.user, p.talent); if (full) tell(o, `${full}，沒有搶${name}，簽約金退回`, 'down'); } // 同時搶好幾位、先搶到別位就滿了
  if (!top) {
    if (k.why === 'quit') { if (boss) g.notice(boss.id, `${name}離職了，先去休息一天`, 'down', { tab: 'talent' }); const at = firmOf(g, p); leave(g, p, true); fame(g, at, FAME.quit); } else cancel(g, p);
    return;
  }
  if (k.why === 'poach' && calmUntil(g, p)) { // 同時挖好幾位的話，也只會走一位，免得一個晚上被搬空
    for (const o of k.offers) tell(o, `${name}的老闆剛被搶走一位，這次沒挖成，簽約金退回`, 'down');
    cancel(g, p);
    return sync(g, p.at);
  }
  if (k.why === 'poach') {
    const stay = stayOf(g, p), need2 = top.s > stay ? payToStay(g, p, top.s) : p.pay, npc = p.owner === null, limit = npc ? fairPay(null, memberOf(p)) * (1.15 + ((p.id * 7) % 30) / 100) : boss!.guard ? guardLimit(g, p) : 0;
    if (top.s <= stay || (need2 !== null && need2 <= limit)) { // 他決定留下來
      for (const o of k.offers) tell(o, `${name}決定留在原公司，簽約金退回`, 'down');
      if (need2 !== null && need2 > p.pay) { if (boss) g.notice(boss.id, `有人想挖${name}，自動加薪到每小時 ${need2} 把人留下來了`, 'down', { tab: 'talent' }); p.pay = need2; }
      cancel(g, p);
      Object.assign(p, { loy: Math.min(100, p.loy + 8), term: Math.max(p.term, g.meta.now + CAREER.termMs), since: g.meta.now });
      return sync(g, p.at);
    }
  }
  const c = g.companies.get(top.o.company)!, from = k.why === 'poach' ? firmOf(g, p) : null;
  for (const o of k.offers) if (o !== top.o && (o.user === null || !fullOf(g, o.user, p.talent))) tell(o, `${name}選了「${c.name}」，簽約金退回`, 'down');
  cancel(g, p, top.o);
  if (boss && from && top.o.user !== null) poached(g, from, top.o.user);
  if (boss) { boss.poachedAt = g.meta.now; g.dirty.users.add(boss.id); g.notice(boss.id, `${name}跳槽到「${c.name}」了`, 'down', { tab: 'talent' }); }
  const pay = top.o.user === null ? fairPay(null, memberOf(p)) * Math.max(0.9, top.o.pay) : top.o.pay, working = join(g, p, c, pay, k.why === 'poach' ? CAREER.start.poach : CAREER.start.won);
  if (top.o.user !== null) { g.count(top.o.user, 'won'); g.notice(top.o.user, `搶到人才「${name}」了${working ? '，已經到公司報到' : '。公司座位滿了，他只等你一天'}`, 'up', { tab: 'talent' }); }
  if (k.why !== 'hunt' || rarityOf(p) === 'SSR') g.event('talent', null, `${name}被「${c.name}」搶走了`, c);
}

/** 他的公司最近被強制收買走幾位；在家等座位的人算老闆的第一間公司。 */
const source = (g: Game, p: Pro) => firmOf(g, p) ?? (p.owner === null ? null : g.studiosOf(p.owner)[0] ?? null);
const boughtFrom = (g: Game, p: Pro) => source(g, p)?.bought.filter((t) => g.meta.now - t < CAREER.again.ms).length ?? 0;
export const buyoutPay = (g: Game, p: Pro) => tenth(p.pay * 1.5 * CAREER.again.pay ** boughtFrom(g, p));
export const buyoutCost = (g: Game, u: User, p: Pro) => Math.round(buyoutFee(signingOf(p.talent, tenth(p.pay * 1.5), bestFirm(g, u, p).v), p.pay, p.term - g.meta.now) * CAREER.again.fee ** boughtFrom(g, p));
/** 違約金付給原公司多少：不管多少都照 CAREER.amends 的比例（使用者 2027-01-01 選的，知道朋友可以把薪水調高來搬錢）。
 *  補助金和開公司就有的估值不能付給其他玩家，有槓桿欠款的人也不能付錢給別人，這些照舊消失。電腦公司沒有公司現金，不用付。 */
export function amendsOf(g: Game, u: User, p: Pro) {
  const c = source(g, p);
  if (!c || c.kind !== 'studio' || u.owed) return 0;
  return Math.floor(Math.min(buyoutCost(g, u, p) * CAREER.amends, u.aid ? Math.max(0, g.ownWorth(u) - LEVER.founding) : Infinity));
}
/** 強制收買：替他付清違約金，馬上過來，對方不能留人；但是人不一定甘願。
 *  seen：畫面上寫的薪水；被別人先買走一位、變貴了就不買，免得多付。 */
export function buyout(g: Game, userId: number, id: unknown, seen?: unknown) {
  const p = find(g, id), { u, c } = ready(g, userId, p), boss = bossOf(g, p), why = guarded(g, p), name = nameOf(p), from = firmOf(g, p), lost = source(g, p);
  need(p.at !== null || p.owner !== null, '他沒有工作，不用收買');
  need(!why, why ?? '');
  need(g.meta.now - c.dealAt >= BANK.newOwnerMs, '剛接手的公司 7 天內不能強制收買');
  picky(p, c);
  const cost = buyoutCost(g, u, p), pay = buyoutPay(g, p), [lo, hi] = CAREER.start.buyout as [number, number], loy = Math.round(lo + (hi - lo) * g.rng.uniform());
  need(typeof seen !== 'number' || pay <= seen, '剛剛有人先收買走一位，他變貴了，請再看一次價錢');
  need(c.treasury >= cost, `公司現金不夠付違約金 ${money(cost)}`);
  const back = amendsOf(g, u, p); // 要在扣錢、換公司之前算
  g.fund(c, -cost, `強制收買${name}`);
  if (lost && back) g.fund(lost, back, `${name}被強制收買，收到違約金`);
  if (lost) { lost.bought = [...lost.bought.filter((t) => g.meta.now - t < CAREER.again.ms), g.meta.now]; g.dirty.companies.add(lost.id); }
  cancel(g, p);
  if (boss && from) poached(g, from, userId);
  if (boss) { boss.poachedAt = g.meta.now; g.dirty.users.add(boss.id); g.notice(boss.id, `「${c.name}」付清違約金，把${name}強制收買走了${lost && back ? `，「${lost.name}」公司現金 +${money(back)}` : ''}`, 'down', { tab: 'talent' }); }
  join(g, p, c, pay, loy);
  fame(g, c, FAME.buyout);
  g.count(userId, 'scout', 'poach', 'won');
  g.event('talent', null, `「${c.name}」砸錢強制收買${name}`, c);
  return { cost, pay, loy };
}
/** 現在能不能挑撥他（不看錢夠不夠），不能就丟出原因；可以的話回傳他上班的公司。不用請人，所以自己有好幾間公司也沒關係。 */
function mayStir(g: Game, u: User, p: Pro) {
  const at = firmOf(g, p), why = guarded(g, p);
  need(p.owner !== u.id, '他已經是你的人了');
  need(p.owner === null || !g.shielded(u), '保護期間不能挖其他玩家的員工');
  need(at, '他現在沒有在上班');
  need(!why, why ?? '');
  g.needFighter(u);
  return at;
}
/** 一樣的人才已經到上限時，為什麼連挑撥都不行；可以挑撥就回傳 null。電腦公司的人挑撥了也沒好處，不給按。 */
function noStir(g: Game, u: User, p: Pro) {
  if (p.owner === null) return fullOf(g, u.id, p.talent);
  try { mayStir(g, u, p); return null; } catch (e) { if (e instanceof GameError) return e.message; throw e; }
}
/** 同公司的人才能讓挑撥的效果剩幾成。 */
const calmed = (c: Company) => 1 - skillSum(c.team, 'calm');
/** 挑撥：放話讓他對現任老闆失望。忠誠度夠低時，合約就綁不住他。 */
export function stir(g: Game, userId: number, id: unknown) {
  const p = find(g, id), u = g.user(userId), at = mayStir(g, u, p), home = flagship(g, u)!, name = nameOf(p); // 一定有上市公司，mayStir 檢查過了
  g.pay(u, stirCost(g, u, p), 'ad', at);
  const { rng } = g, [lo, hi] = CAREER.stir.hit as [number, number], hit = Math.round((lo + (hi - lo) * rng.uniform()) * calmed(at)), caught = rng.uniform() < CAREER.stir.caught;
  p.loy = Math.max(0, p.loy - hit);
  if (caught) { fame(g, home, FAME.stir); g.event('expose', 'down', `${u.name}私下對「${at.name}」的員工放話，被人錄音了`, home); }
  const effects = p.owner !== null && at.ownerId === p.owner ? poached(g, at, userId, DOOM.stir, 'stir') : [];
  if (p.owner !== null) g.notice(p.owner, caught ? `${u.name}在挑撥你的${name}，忠誠度掉到 ${Math.round(p.loy)}` : `有人在跟你的${name}說閒話，忠誠度掉到 ${Math.round(p.loy)}`, 'down', { tab: 'talent' });
  g.onUserChange(userId);
  return { hit, caught, loy: Math.round(p.loy), open: !isBound(g, p), effects };
}
const stirCost = (g: Game, u: User, p: Pro) => { const c = firmOf(g, p); return stirFee(p.pay, c && c.kind === 'studio' ? talentValue(c, memberOf(p)) : bestFirm(g, u, p).v * 0.5); };

// ───────── 照顧自己的人 ─────────

export function assign(g: Game, userId: number, id: unknown) {
  const p = mine(g, userId, id), c = g.ownStudio(userId), old = p.at;
  need(old !== c.id, '他已經在這間公司上班了');
  need(headcount(c) < seats(c.floors), '座位滿了，先加蓋樓層或請一名員工離職');
  p.at = c.id; p.idle = 0;
  sync(g, old); sync(g, c.id);
}
/** 請他先回家待命；超過一天沒上班，他就會去找別的工作。 */
export function bench(g: Game, userId: number, id: unknown) {
  const p = mine(g, userId, id), old = p.at;
  need(old !== null, '他本來就在家待命');
  p.at = null; p.idle = g.meta.now;
  sync(g, old);
}
/** 一次請好幾位先回家待命：公司賺不夠付薪水時用。不花錢，公司現金是負的也可以。先全部檢查完才動手。 */
export function benchMany(g: Game, userId: number, ids: unknown) {
  const c = g.ownStudio(userId);
  need(Array.isArray(ids) && ids.length > 0 && ids.length <= 200 && new Set(ids).size === ids.length, '請選要先回家的人才');
  const list = (ids as unknown[]).map((id) => mine(g, userId, id));
  need(list.every((p) => p.at === c.id), '有人已經不在這間公司，請再看一次');
  for (const p of list) { p.at = null; p.idle = g.meta.now; }
  sync(g, c.id);
  return { n: list.length };
}
/** 座位上的人才直接換成另一位：在家等的來坐他的位子，他回家等；在別間公司上班的，兩人互換。
 *  還沒簽約的人，先照 pay（畫面上寫的開價）簽下來再換；開價漲了就不簽，免得玩家多付。 */
export function swap(g: Game, userId: number, id: unknown, toId: unknown, pay: unknown) {
  const out = mine(g, userId, id), c = g.ownStudio(userId), p = find(g, toId);
  need(out.at === c.id, '他不在這間公司上班');
  need(p.at !== c.id || p.owner !== userId, '他已經在這間公司上班了');
  if (p.owner !== userId) signAsked(g, userId, p, pay);
  const old = p.at === c.id ? null : p.at; // 剛簽約的人如果先坐了空位，被換下來的人還是回家等
  Object.assign(p, { at: c.id, idle: 0 });
  Object.assign(out, { at: old, idle: old === null ? g.meta.now : 0 });
  sync(g, old); sync(g, c.id);
}
function signAsked(g: Game, userId: number, p: Pro, pay: unknown) {
  const { u } = ready(g, userId, p), ask = askFor(g, u, p);
  need(direct(g, userId, p), '他現在不能直接簽約');
  need(typeof pay === 'number' && pay >= ask, `他的開價變成每小時 ${ask}，請再選一次`);
  sign(g, userId, p.id, ask);
}
/** 一般員工的座位換成人才：付資遣費請他離職，人才坐他的位子。人才原本在自己別間公司的話，那邊會空出一個座位。
 *  own：公司現金不夠時，用個人現金補。錢和人都先檢查過才動手，免得簽了約、位子卻沒空出來。 */
export function swapStaff(g: Game, userId: number, personId: unknown, toId: unknown, pay: unknown, own: boolean) {
  const c = g.ownStudio(userId), p = find(g, toId), cost = moveCost(c);
  need(c.people.some((x) => x.id === personId), '找不到這名員工', 404);
  need(p.at !== c.id || p.owner !== userId, '他已經在這間公司上班了');
  if (own) g.lack(userId, cost); else need(c.treasury >= cost, '公司現金不夠');
  if (p.owner !== userId) signAsked(g, userId, p, pay);
  g.fire(userId, personId, own);
  const old = p.at === c.id ? null : p.at;
  Object.assign(p, { at: c.id, idle: 0 });
  sync(g, old); sync(g, c.id);
  return { cost };
}
export function raise(g: Game, userId: number, id: unknown, pay: unknown) {
  const p = mine(g, userId, id);
  need(typeof pay === 'number' && Number.isFinite(pay) && pay <= RAISE.pay && round2(pay) > p.pay, `要比現在的 ${p.pay} 高`);
  p.loy = Math.min(100, p.loy + raiseLoyalty(p.pay, pay));
  p.pay = round2(pay);
  if (p.quit && p.level !== 2 && p.pay >= p.quit) keep(g, p);
  sync(g, p.at);
  return { loy: Math.round(p.loy) };
}
/** 把正在上班、薪水低於行情的人一次加到行情。 */
export function raiseAll(g: Game, userId: number) {
  const list = prosOf(g, userId).map((p) => ({ p, c: firmOf(g, p) })).filter((x) => x.c).map(({ p, c }) => ({ p, fair: fairPay(c, memberOf(p)) })).filter((x) => x.fair > x.p.pay);
  need(list.length, '大家的薪水都不低於行情');
  for (const x of list) raise(g, userId, x.p.id, x.fair);
  return { n: list.length };
}
/** 全部加薪：所有公司正在上班的人才，不管高於或低於行情，都照現在的薪水加 pct%；心意已決的人留不住，不浪費錢。
 *  staff：一般員工一起加，薪資水準升一級（一般員工沒有個別薪水可以談）。先全部檢查完才動手。 */
export function raiseEveryone(g: Game, userId: number, pct: unknown, staff: boolean) {
  need(typeof pct === 'number' && Number.isInteger(pct) && pct >= RAISE.min && pct <= RAISE.max, `加薪要在 ${RAISE.min}～${RAISE.max}% 之間`);
  const team = prosOf(g, userId).filter((p) => firmOf(g, p) && !(p.quit && p.level === 2) && raisedPay(p.pay, pct) > p.pay);
  const firms = staff ? g.studiosOf(userId).filter((c) => c.people.length && c.wage < WAGES.length - 1) : [];
  need(team.length || firms.length, '沒有可以加薪的員工');
  for (const c of firms) g.applyWage(c, (c.wage + 1) as Wage);
  const quit = team.filter((p) => p.quit);
  for (const p of team) raise(g, userId, p.id, raisedPay(p.pay, pct));
  return { pros: team.length, staff: firms.reduce((n, c) => n + c.people.length, 0), kept: quit.filter((p) => !p.quit).length };
}
/** 簽長約：先付一筆簽約獎金，兩週內別人只能用買斷的。 */
export function renew(g: Game, userId: number, id: unknown) {
  const p = mine(g, userId, id), c = g.ownStudio(userId), cost = Math.round(p.pay * CAREER.longFee);
  need(!p.contest, '先處理完別人的挖角');
  need(p.loy >= CAREER.quitAt, '他現在不想簽，先加薪或讓他休息');
  need(p.term - g.meta.now < CAREER.longMs - DAY, '他的合約還很長');
  need(c.treasury >= cost, `公司現金不夠付簽約獎金 ${money(cost)}`);
  g.fund(c, -cost, `${nameOf(p)}的長約獎金`);
  p.term = g.meta.now + CAREER.longMs; p.loy = Math.min(100, p.loy + 6);
  return { cost };
}
export const studyCost = (g: Game, p: Pro) => { const c = firmOf(g, p); return Math.max(CAREER.study.min, Math.round((p.pay + (c ? talentValue(c, memberOf(p)) : 0)) * CAREER.study.cost)); };
/** 送他去進修：等於多上好幾小時的班，比較快升星。一天一次。 */
export function study(g: Game, userId: number, id: unknown) {
  const p = mine(g, userId, id), c = firmOf(g, p), cost = studyCost(g, p), star = starsOf(p);
  need(c, '要先來上班才能進修');
  need(star < CAREER.xp.length, '他已經滿星了');
  need(g.meta.now - p.study >= DAY, '一天只能進修一次');
  need(c.treasury >= cost, `公司現金不夠，需要 ${money(cost)}`);
  g.fund(c, -cost, `${nameOf(p)}的進修費`);
  p.study = g.meta.now; p.loy = Math.min(100, p.loy + 4);
  grow(g, p, CAREER.study.hours);
  return { cost, star: starsOf(p), up: starsOf(p) > star };
}
/** 單獨發獎金：只加他的忠誠度。「有點想走」的人發滿 100% 會留下來；很想走、心意已決的要加薪或留不住。 */
export function bonusPro(g: Game, userId: number, id: unknown, raw: unknown, own = false) {
  const p = mine(g, userId, id), pct = checkPct(raw), c = firmOf(g, p), stays = p.quit > 0, cost = bonusCost(p.pay, pct);
  need(c && c === g.ownStudio(userId), '他要在這間公司上班才能領獎金');
  if (stays) checkStay(p.level ?? 0, pct);
  const loy = bonusGain(BONUS.one.loy, pct, p.loy);
  need(stays || loy > 0, '他的忠誠度已經滿了');
  payBonus(g, userId, c, cost, `發獎金給${nameOf(p)}（一天薪水的 ${Math.round(pct * 10) / 10}%）`, own);
  if (stays) { for (const o of p.contest?.offers ?? []) if (o.user !== null) g.notice(o.user, `${nameOf(p)}被原公司慰留了，簽約金退回`, 'down', { tab: 'talent' }); cancel(g, p); }
  p.loy = round2(p.loy + loy);
  sync(g, p.at);
  return { cost, loy, stay: stays };
}
function grow(g: Game, p: Pro, hours: number) {
  const star = starsOf(p);
  p.xp = round2(p.xp + hours);
  if (starsOf(p) === star) return;
  sync(g, p.at);
  if (p.owner !== null) g.notice(p.owner, `${nameOf(p)}升到 ${starsOf(p)} 星了`, 'up', { tab: 'talent' });
}
function keep(g: Game, p: Pro) {
  for (const o of p.contest?.offers ?? []) if (o.user !== null) g.notice(o.user, `${nameOf(p)}被原公司慰留了，簽約金退回`, 'down', { tab: 'talent' });
  cancel(g, p);
  Object.assign(p, { loy: Math.max(55, p.loy + 25), term: g.meta.now + CAREER.termMs });
}
/** 慰留提離職的人：照他要的加薪。 */
export function stay(g: Game, userId: number, id: unknown) {
  const p = mine(g, userId, id);
  need(p.quit, '他沒有要離職');
  need(p.level !== 2, '他心意已決，加薪也留不住');
  p.pay = Math.max(p.pay, p.quit);
  keep(g, p);
  sync(g, p.at);
}
/** 放人：有人在挖就讓他過去，沒有就回到市場找工作。 */
export function letGo(g: Game, userId: number, id: unknown) {
  const p = mine(g, userId, id);
  if (p.contest?.offers.length) { p.contest.why = 'quit'; return settle(g, p, true); }
  leave(g, p, false);
}
export function toggleLock(g: Game, userId: number, id: unknown) {
  const p = mine(g, userId, id);
  if (!p.lock) { need(prosOf(g, userId).filter((x) => x.lock).length < CAREER.locks, `最多鎖定 ${CAREER.locks} 位`); need(!p.contest, '已經有人在挖他了'); }
  p.lock = !p.lock;
}
export function setGuard(g: Game, userId: number, on: unknown) {
  g.user(userId).guard = on === true;
  g.dirty.users.add(userId);
}

// ───────── 公司換手與倒閉 ─────────

/** 買下這間公司時，哪些人才會一起過來：超過新老闆上限的不會（上限把這間也算進去），星等高的優先。 */
export function comeAlong(g: Game, c: Company, buyer: User) {
  const own = g.meta.pros.filter((p) => p.owner === buyer.id && p.at !== c.id), count = (f: (p: Pro) => boolean) => own.filter(f).length, firms = g.studiosOf(buyer.id).filter((x) => x !== c).length + 1;
  for (const p of g.meta.pros.filter((x) => x.at === c.id).sort((a, b) => starsOf(b) - starsOf(a))) if (count((x) => x.talent === p.talent) < CAREER.same && count((x) => rarityOf(x) === rarityOf(p)) < mostOf(rarityOf(p), firms)) own.push(p);
  return own.filter((p) => p.at === c.id && p.owner !== buyer.id);
}
/** 公司換老闆：人才跟著公司走；新老闆已經到上限，多的就回到市場。沒有新老闆＝之後在電腦公司上班。 */
export function handPros(g: Game, c: Company, buyer: User | null) {
  const stay = buyer && new Set(comeAlong(g, c, buyer));
  for (const p of g.meta.pros.filter((x) => x.at === c.id)) {
    if (stay && !stay.has(p)) { leave(g, p, false); continue; }
    cancel(g, p);
    Object.assign(p, { owner: buyer?.id ?? null, loy: CAREER.start.moved, term: g.meta.now + CAREER.termMs, since: g.meta.now, lock: false });
    if (buyer && !buyer.met.includes(p.talent)) buyer.met.push(p.talent);
  }
}
export function scatter(g: Game, c: Company) { for (const p of g.meta.pros.filter((x) => x.at === c.id)) leave(g, p, true); }

// ───────── 人才池 ─────────

function spawn(g: Game, talent: string, o: Partial<Pro> = {}): Pro {
  const p: Pro = { id: ++g.meta.serial, talent, xp: 0, owner: null, at: null, pay: basePay(talent), loy: 60, term: 0, since: 0, rest: 0, idle: 0, free: g.meta.now, mood: newMood(g), lock: false, quit: 0, contest: null, eye: null, no: {}, study: 0, ...o };
  g.meta.pros.push(p);
  return p;
}
/** 在電腦公司上班的樣子。 */
function atNpc(g: Game, p: Pro, c: Company) {
  Object.assign(p, { at: c.id, owner: null, loy: 40 + Math.round(40 * g.rng.uniform()), term: g.rng.uniform() < 0.75 ? g.meta.now + CAREER.termMs * g.rng.uniform() : 0, since: g.meta.now - 9 * DAY, idle: 0, rest: 0, contest: null, eye: null });
  p.pay = round2(fairPay(null, memberOf(p)) * (0.95 + 0.35 * g.rng.uniform()));
}
const npcs = (g: Game) => g.active().filter((c) => c.kind === 'npc' && c.status === 'listed');
/** 人才池改版前的存檔：公司裡原本的人才照星等留下來。 */
export function adopt(g: Game) {
  for (const c of g.companies.values()) if (c.kind === 'studio' && c.status !== 'retired' && c.ownerId !== null) for (const m of c.team) {
    spawn(g, m.id, { xp: CAREER.xp[m.star - 1] ?? 0, owner: c.ownerId, at: c.id, pay: m.pay ?? basePay(m.id), term: g.meta.now + CAREER.termMs, since: g.meta.now }); const u = g.user(c.ownerId); if (!u.met.includes(m.id)) u.met.push(m.id); }
  fillPool(g, true);
  syncAll(g);
}
/** 改版前，這位人才每小時幫公司多賺多少：只有業務部的人直接帶進營收，原本專長是離線的五位和財務部都不會多賺。 */
function oldValue(c: Company, { id, star, pro }: Member) {
  const idle = ['nightingale', 'actuary', 'night', 'sheet', 'stamp'], rest = teamWithout(c.team, pro), { n, lv } = c.dept.sales;
  const profit = (team: Member[]) => {
    const x = { ...c, team }, crew = n * WAGES[c.wage]!.output + 1 + team.reduce((sum, m) => sum + (talentById.get(m.id)!.dept === 'sales' ? talentPower(m) : 0), 0);
    const income = crew * (1 + CFG.trainBoost * (lv - 1)) * CFG.salesRate * (1 + CFG.rdBoost * power(x, 'rd')) * (1 + skillSum(team.filter((m) => !idle.includes(m.id)), 'revenue'));
    return Math.max(0, income - (payroll(x) / payCut(x)) * Math.max(0.3, 1 - skillSum(team, 'pay')));
  };
  return Math.max(0, profit([...rest, { id, star, pay: 0 }]) - profit(rest));
}
/** 每位人才都直接帶進營收之後，行情跟著變高。既有人才的薪水照行情的漲幅調，才不會一更新就全部嫌薪水低想走；調的錢最多是他多帶進來的六成。只在讀到改版前的存檔時做一次。 */
export function repay(g: Game) {
  for (const u of g.users.values()) {
    const list = prosOf(g, u.id).flatMap((p) => {
      const c = firmOf(g, p);
      if (!c) return [];
      const old = oldValue(c, memberOf(p)), now = talentValue(c, memberOf(p)), base = fairPay(null, memberOf(p)), rate = fairPay(c, memberOf(p)) / Math.max(base, old * CAREER.value[rarityOf(p)]);
      return [{ p, pay: tenth(p.pay + Math.max(0, Math.min(p.pay * (rate - 1), (now - old) * CAREER.guard))) }];
    }).filter((x) => x.pay > x.p.pay); // 全部算完再一起改，順序才不會影響結果
    for (const { p, pay } of list) p.pay = pay;
    if (list.length) g.log(u.id, `人才改版：每位人才現在都直接帶進營收，${list.map(({ p }) => nameOf(p)).join('、')}的薪水跟著行情調高`);
  }
  g.meta.earners = true;
  syncAll(g);
}
/** 還沒記錄過行情比例的存檔，用的是這一組。 */
const FIRST: Record<Rarity, number> = { R: 0.2, SR: 0.28, SSR: 0.45 };
/** 行情比例（CAREER.value）調高之後，既有人才的薪水照各自的漲幅調，忠誠度才不會一更新就一起掉。比例存在 meta.value，和現在不同才調，重開機不會重複調。 */
export function reprice(g: Game) {
  const old = g.meta.value ?? FIRST;
  g.meta.value = { ...CAREER.value };
  if ((Object.keys(old) as Rarity[]).every((k) => old[k] === CAREER.value[k])) return;
  for (const u of g.users.values()) {
    const list = prosOf(g, u.id).flatMap((p) => {
      const c = firmOf(g, p) ?? bestFirm(g, u, p).c, m = memberOf(p), fair = fairPay(c, m), up = c ? fair / fairPay(c, m, undefined, old) : 1; // 在家等座位的人，照他最能賺的那間公司算
      const rate = Math.min(up, fair / p.pay); // 最多補到新行情；本來就比新行情高的不用再加，不然公司會付不出薪水（2027-01-02）
      return rate > 1 ? [{ p, rate }] : [];
    }); // 全部算完再一起改，順序才不會影響結果
    if (!list.length) continue;
    const sum = () => list.reduce((n, { p }) => n + p.pay, 0), was = sum();
    for (const { p, rate } of list) { p.pay = round2(Math.max(p.pay, Math.min(RAISE.pay, p.pay * rate))); if (p.quit) p.quit = round2(p.quit * rate); } // 正在談離職的，他要的薪水一起調，不然會比現薪還低
    g.notice(u.id, `人才的行情調高了，你的 ${list.length} 位人才薪水跟著調，每小時一共多 ${Math.round(sum() - was).toLocaleString('zh-TW')}，忠誠度不受影響`, null, { tab: 'talent' });
  }
  syncAll(g);
}
/** 扣掉薪水之後，這間公司每小時賺多少；賺不夠付薪水是負的。 */
export const netOf = (g: Game, c: Company) => revenue(c, g.cycle(c.industry) * g.boost(c)) * g.morale(c) - payroll(c);
/** 2027-01-01 那次調薪，把本來就高於行情的薪水也一起乘上去，有公司因此從賺錢變虧錢（使用者 2027-01-02 回報）。
 *  公司虧錢或現金是負的時候，那次之前就在職的人退回調薪前的薪水，但不低於行情；這樣還是賺太少的話直接退到行情。還債和銀行催收的期限延長成三天。每個人只退一次，所以不能靠它一直延期。 */
const EASE_MS = 3 * DAY, EASE_LEFT = 0.2; // 收入剛恢復，只給一天常常來不及補；退到調薪前，每小時賺的還不到原本薪水的兩成，就直接退到行情
export function easePay(g: Game) {
  if (!g.meta.raisedAt) return;
  for (const u of g.users.values()) for (const c of g.studiosOf(u.id)) {
    if (!c.debtUntil && netOf(g, c) >= 0) continue;
    const people = prosOf(g, u.id).filter((p) => p.at === c.id && !p.eased && p.since < g.meta.raisedAt);
    // 虧錢的公司算不出行情（多賺的錢會被當成 0），先當大家都領行情，公司有賺錢的時候再算
    const team = (f: (m: Member) => number) => ({ ...c, team: c.team.map((m) => ({ ...m, pay: f(m) })) }), free = team(() => 0), fine = team((m) => fairPay(free, m)), low = new Map(people.map((p) => [p.id, fairPay(fine, memberOf(p))]));
    // 全部算完再一起改，順序才不會影響結果。fair：直接退到行情
    const plan = (fair: boolean) => people.flatMap((p) => { const k = rarityOf(p), pay = round2(Math.max(low.get(p.id)!, fair ? 0 : (p.pay * FIRST[k]) / CAREER.value[k])); return pay < p.pay ? [{ p, pay }] : []; });
    const then = (x: ReturnType<typeof plan>) => netOf(g, team((m) => x.find(({ p }) => p.id === m.pro)?.pay ?? m.pay!));
    let list = plan(false);
    if (then(list) < payroll(c) * EASE_LEFT) list = plan(true); // 只剛好打平的話還是還不了錢
    if (!list.length) continue;
    const saved = list.reduce((n, { p, pay }) => n + p.pay - pay, 0);
    for (const { p, pay } of list) { if (p.quit) p.quit = round2((p.quit * pay) / p.pay); p.pay = pay; p.eased = true; }
    sync(g, c.id);
    const late = c.debtUntil > 0 || c.callUntil > 0;
    if (c.debtUntil) c.debtUntil = Math.max(c.debtUntil, g.meta.now + EASE_MS);
    if (c.callUntil) c.callUntil = Math.max(c.callUntil, g.meta.now + EASE_MS);
    g.notice(u.id, `上次調薪調太多，「${c.name}」有 ${list.length} 位人才的薪水退回來了，每小時一共少付 ${money(saved)}${late ? '，還錢的期限延長成 3 天' : ''}`, 'up', { tab: 'company', firm: c.id });
  }
}
/** 到職保護期從 48 小時縮短成 12 小時：原本還剩超過 12 小時的，改成還剩 12 小時；剩不到 12 小時的直接開放。只在讀到改版前的存檔時做一次。 */
export function resettle(g: Game) {
  const { now } = g.meta;
  for (const p of g.meta.pros) if (2 * DAY - (now - p.since) > CAREER.settleMs) p.since = now;
  g.meta.settle12 = true;
}
/** 人數不夠時補上：傳說各一位、史詩看玩家人數、稀有隨時有幾位在找工作。 */
export function fillPool(g: Game, first = false) {
  const { pros } = g.meta, { rng } = g, count = new Map<string, number>();
  for (const p of pros) count.set(p.talent, (count.get(p.talent) ?? 0) + 1);
  const xp = () => { const r = rng.uniform(); return r < 0.5 ? 0 : r < 0.8 ? 30 : r < 0.95 ? 110 : 280; };
  for (const t of TALENTS) if (t.rarity !== 'R') for (let n = count.get(t.id) ?? 0; n < copiesOf(t.rarity, g.users.size); n++) {
    const p = spawn(g, t.id, { xp: xp() }), firms = npcs(g);
    if (first && firms.length && rng.uniform() < (t.rarity === 'SSR' ? 0.75 : 0.6)) atNpc(g, p, g.pick(firms));
  }
  const hunting = pros.filter((p) => rarityOf(p) === 'R' && statusOf(g, p) === 'hunt'), dept = (p: Pro) => talentById.get(p.talent)!.dept, earns = (id: string) => talentById.get(id)!.skill.kind === 'revenue', add = (d?: string, earn = false) => { const same = TALENTS.filter((t) => t.rarity === 'R' && (!d || t.dept === d) && (!earn || earns(t.id)) && !hunting.some((p) => p.talent === t.id)); if (same.length) hunting.push(spawn(g, g.pick(same).id, { xp: xp() * (rng.uniform() < 0.5 ? 1 : 0) })); };
  while (hunting.filter((p) => dept(p) === 'sales').length < 2) add('sales');
  while (hunting.filter((p) => dept(p) === 'rd').length < 1) add('rd');
  while (hunting.filter((p) => earns(p.talent)).length < CAREER.earners) add(undefined, true); // 種類變多之後，直接加營收的人還是隨時找得到
  while (hunting.length < CAREER.hunting) add();
}
/** 離開城市：找工作太久、又不缺人的稀有人才。 */
function thin(g: Game) {
  const old = g.meta.pros.filter((p) => rarityOf(p) === 'R' && statusOf(g, p) === 'hunt' && !p.eye && g.meta.now - p.free > 2 * DAY);
  const settled = g.meta.pros.filter((p) => rarityOf(p) === 'R' && p.owner === null && p.at !== null && !p.contest); // 電腦公司裡的稀有人才最多留 12 位，其他的搬走了
  // 史詩的種類變多、每種的位數變少（2026-12-30），多出來又沒有玩家老闆的慢慢搬走，全城的史詩才不會變多
  const extra = TALENTS.filter((t) => t.rarity === 'SR').flatMap((t) => { const all = g.meta.pros.filter((p) => p.talent === t.id), n = all.length - copiesOf('SR', g.users.size); return n > 0 ? all.filter((p) => p.owner === null && !p.contest && !p.eye).slice(0, n) : []; });
  const gone = new Set([...extra, ...old, ...settled.slice(0, Math.max(0, settled.length - 12))].map((p) => p.id));
  if (gone.size) g.meta.pros = g.meta.pros.filter((p) => !gone.has(p.id));
}

/** 電腦公司也會搶人。 */
function npcMoves(g: Game, p: Pro, h: number) {
  const { rng } = g, rare: Rarity = rarityOf(p), chance = (perHour: number) => rng.uniform() < 1 - Math.exp(-perHour * h), k = p.contest, status = statusOf(g, p);
  const bid = (ratio: number, c: Company): Offer => ({ user: null, company: c.id, pay: ratio, fee: 0 });
  if (status === 'hunt' && !p.eye) {
    const firms = npcs(g);
    if (!firms.length) return;
    if (rare === 'R') { if (g.meta.now - p.free > 6 * HOUR && chance(0.03)) atNpc(g, p, g.pick(firms)); } else if (chance(0.03)) { const c = g.pick(firms); p.contest = { why: 'hunt', until: g.meta.now + CAREER.huntMs, offers: [bid(0.8 + 0.4 * rng.uniform(), c)] }; if (rare === 'SSR') g.event('talent', null, `「${c.name}」開始搶傳說人才「${nameOf(p)}」`, c); }
  } else if (k && k.why !== 'poach' && chance(rare === 'SSR' ? 0.4 : 0.25)) {
    const own = k.offers.filter((o) => o.user === null), top = Math.max(0, ...k.offers.map((o) => scoreOf(g, p, o)));
    if (own.length < 2) { const firms = npcs(g).filter((c) => c.id !== p.at && !own.some((o) => o.company === c.id)); if (firms.length) k.offers.push(bid(0.8 + 0.5 * rng.uniform(), g.pick(firms))); } else {
      const o = g.pick(own), c = g.companies.get(o.company);
      if (c && scoreOf(g, p, o) < top && o.pay < 1.45) Object.assign(o, bid(Math.min(1.5, o.pay + 0.06 + 0.12 * rng.uniform()), c));
    }
    const lead = [...k.offers].sort((a, b) => scoreOf(g, p, b) - scoreOf(g, p, a))[0]!;
    if (lead.user === null && scoreOf(g, p, lead) > top) for (const o of k.offers) if (o.user !== null) g.notice(o.user, `「${g.companies.get(lead.company)!.name}」搶${nameOf(p)}的條件超過你了`, 'down', { tab: 'talent' });
  }
}
/** 每小時：心情、經驗、合約與離職。 */
/** 同公司其他人才讓他升星快多少；自己教自己不算。 */
const teachFor = (c: Company, p: Pro) => skillSum(teamWithout(c.team, p.id), 'teach');
function mood(g: Game, p: Pro, h: number) {
  const { now } = g.meta, { rng } = g, c = firmOf(g, p), u = bossOf(g, p);
  if (!c) return;
  const npc = c.kind === 'npc';
  grow(g, p, npc ? h * 0.5 : h * (1 + teachFor(c, p)));
  const fair = fairPay(npc ? null : c, memberOf(p)), goal = npc ? 48 + ((p.id * 13) % 28) : loyaltyGoal(p.pay, fair, c.brand, c.tired, skillSum(c.team, 'loyal'));
  p.loy = round2(p.loy + (goal - p.loy) * (1 - (1 - CAREER.drift) ** h));
  if (npc && rng.uniform() < 0.016 * h) p.loy = Math.max(5, p.loy - 20 - 25 * rng.uniform()); // 電腦公司的員工偶爾也會對公司失望
  if (p.contest) return;
  if (p.term && p.term <= now) {
    const pay = p.loy >= CAREER.renewAt ? null : renewPay(g, p, fair);
    if (p.loy >= CAREER.renewAt) p.term = now + CAREER.termMs;
    else if (u && pay !== null) { p.pay = pay; keep(g, p); sync(g, p.at); g.log(u.id, `${nameOf(p)}合約到期，自動加薪到每小時 ${p.pay} 續約`, c, null, 'down'); } else { p.term = 0; if (u) g.notice(u.id, `${nameOf(p)}的合約到期了，他還不想續約`, 'down', { tab: 'talent', pro: p.id }); }
  }
  if (!npc && u!.guard && p.loy < CAREER.openAt && p.pay < fair && fair <= guardLimit(g, p)) { // 自動留人：薪水低於行情又快留不住，先加到行情
    p.loy = Math.min(100, p.loy + Math.min(25, 50 * (fair / p.pay - 1))); p.pay = fair; sync(g, p.at);
    g.log(u!.id, `${nameOf(p)}覺得薪水太低，自動加到行情每小時 ${fair}`, c, null, 'down');
  }
  if (u && ending(g, p) && p.told !== p.term) { // 合約快到期：一份合約只提醒一次；自動留人會處理的，寫清楚不用擔心
    const pay = renewPay(g, p, fair), soon = `${nameOf(p)}的合約再 ${Math.ceil((p.term - now) / HOUR)} 小時到期`;
    p.told = p.term;
    g.notice(u.id, pay === null ? `${soon}，他可能不續約，${p.loy >= CAREER.quitAt ? '可以先續約或加薪' : '要先加薪'}` : `${soon}，到時會自動${pay > p.pay ? `加薪到每小時 ${pay} ` : '照現在的薪水'}續約，不用處理`, pay === null ? 'down' : null, { tab: 'talent', pro: p.id });
  }
  // 個人因素：工時正常、薪水也夠，還是可能有人想走；忠誠度越高越少，80 以上完全不會
  const life = !npc && present(g, u!.id) && rng.uniform() < 1 - Math.exp((-proItch(p.loy) * h) / 24);
  if (!life && (p.loy >= CAREER.quitAt || (p.term > now && p.loy >= CAREER.breakAt) || rng.uniform() >= 1 - Math.exp(-h / CAREER.quitHours))) return;
  const level: Leaning = npc ? 0 : life && p.loy >= CAREER.openAt ? (rng.uniform() < 0.1 ? 2 : rng.uniform() < 0.4 ? 1 : 0) : leaningOf(g, c), ask = life && p.loy >= CAREER.openAt ? round2(p.pay * LEAVE.ask[level === 1 ? 1 : 0]!) : Math.max(round2(p.pay * LEAVE.ask[level === 1 ? 1 : 0]!), askPay(fair, 1.1, npc ? 60 : c.brand, false));
  if (npc && rng.uniform() < 0.4) { p.pay = ask; keep(g, p); return sync(g, p.at); }
  Object.assign(p, { quit: ask, level, why: npc ? '' : reason(g, c, level, p.pay < fair) });
  p.contest = { why: 'quit', until: now + CAREER.quitMs, offers: [] };
  if (u) g.notice(u.id, `${nameOf(p)}想離職（${LEAVE.names[level]}）：${p.why}${level < 2 ? '。12 小時內可以加薪留他' : ''}`, 'down', { tab: 'talent' });
  else if (rarityOf(p) === 'SSR') g.event('talent', null, `傳說人才「${nameOf(p)}」要離開「${c.name}」了`, c);
}
/** 有人看到公司形象好，主動來應徵。 */
function walkIn(g: Game, u: User) {
  const best = g.studiosOf(u.id).sort((a, b) => b.brand - a.brand)[0], { rng } = g;
  if (!best) return;
  const weight = (p: Pro) => ({ R: 1, SR: 0.8, SSR: 0.25 * (best.brand / 60) })[rarityOf(p)] * (u.met.includes(p.talent) ? 0.4 : 1), pool = g.meta.pros.filter((p) => statusOf(g, p) === 'hunt' && !p.eye && wantsMet(p.talent, asFirm(best)) && spare(g, u.id, p.talent) > 0 && (p.no[u.id] ?? 0) < CAREER.tries);
  if (!pool.length || g.meta.pros.some((p) => p.eye?.user === u.id)) return;
  let r = rng.uniform() * pool.reduce((n, p) => n + weight(p), 0);
  const p = pool.find((x) => (r -= weight(x)) <= 0) ?? pool.at(-1)!;
  p.eye = { user: u.id, until: g.meta.now + CAREER.eyeMs };
  g.notice(u.id, `${nameOf(p)}聽說「${best.name}」是好公司，主動來應徵，等你 ${CAREER.eyeMs / HOUR} 小時`, 'up', { tab: 'talent' });
}
export function prosStep(g: Game, prev: number) {
  const { now } = g.meta, hourly = Math.floor(now / HOUR) - Math.floor(prev / HOUR);
  if (!g.meta.pros.length) return; // 開城前暖機，還沒有人
  for (const p of [...g.meta.pros]) {
    const c = firmOf(g, p);
    if (p.at !== null && (!c || c.status === 'retired')) { leave(g, p, false); continue; }
    if (p.rest && p.rest <= now) { p.rest = 0; p.free = now; if (rarityOf(p) === 'SSR') g.event('talent', null, `傳說人才「${nameOf(p)}」開始找工作了`); }
    if (p.eye && p.eye.until <= now) { g.notice(p.eye.user, `${nameOf(p)}等不到你的回覆，去找別家公司了`, 'down', { tab: 'talent' }); p.eye = null; }
    if (p.owner !== null && p.at === null && now - p.idle >= CAREER.idleMs) { g.notice(p.owner, `${nameOf(p)}一天沒班可上，去找別的工作了`, 'down', { tab: 'talent' }); leave(g, p, false); continue; }
    if (p.contest && p.contest.until <= now) { settle(g, p); continue; }
    if (hourly) { npcMoves(g, p, Math.min(6, hourly)); mood(g, p, hourly); }
  }
  if (hourly) { easePay(g); thin(g); for (const u of g.users.values()) if (g.rng.uniform() < 1 - Math.exp((-walkRate(Math.max(0, ...g.studiosOf(u.id).map((c) => c.brand))) * hourly) / 24)) walkIn(g, u); }
  fillPool(g);
}

// ───────── 給畫面看的資料 ─────────

/** 整個人才池，給一位玩家看的樣子。 */
export function poolView(g: Game, me: User) { memo = new Map(); try { return g.meta.pros.map((p) => proView(g, me, p)); } finally { memo = null; } }
export function proView(g: Game, me: User, p: Pro): ProView {
  const c = firmOf(g, p), boss = bossOf(g, p), own = p.owner === me.id, hired = p.at !== null || p.owner !== null, k = p.contest, best = bestFirm(g, me, p), stay = own || k?.why === 'poach' || (hired && statusOf(g, p) === 'open') ? stayOf(g, p) : null;
  const full = own ? null : fullOf(g, me.id, p.talent), why = own ? null : full ? noStir(g, me, p) : p.eye && p.eye.user !== me.id ? '正在跟別家公司談' : (p.no[me.id] ?? 0) >= CAREER.tries ? '他不想再跟你談了' : hired && !k ? guarded(g, p) : null;
  return {
    id: p.id, talent: p.talent, star: starsOf(p), status: statusOf(g, p), care: careOf(p.talent), mine: own, company: c?.name ?? null, companyId: p.at, boss: boss?.name ?? null, pay: p.pay, happy: p.loy >= 50, term: p.term > g.meta.now ? p.term : 0, rest: p.rest, idle: p.owner !== null && p.at === null ? p.idle + CAREER.idleMs : 0, lock: p.lock,
    fair: fairFor(g, me, p), ask: askFor(g, me, p), min: own ? 0 : minPay(g, me, p), direct: direct(g, me.id, p), walk: p.eye?.user === me.id ? p.eye.until : 0, left: CAREER.tries - (p.no[me.id] ?? 0), why, stay,
    contest: k && { why: k.why, until: k.until, offers: k.offers.map((o) => ({ name: g.companies.get(o.company)?.name ?? '', mine: o.user === me.id, score: scoreOf(g, p, o), pay: o.user === me.id ? o.pay : null, back: o.user === me.id && payer(g, o) ? o.fee : 0 })).sort((a, b) => b.score - a.score) },
    buyout: own || !hired ? 0 : buyoutCost(g, me, p), buyoutPay: own || !hired ? 0 : buyoutPay(g, p), bought: own || !hired ? 0 : boughtFrom(g, p), calm: own || k ? 0 : calmUntil(g, p), stir: own || !c ? 0 : stirCost(g, me, p), stirHit: own || !c ? null : stirHit(g, c, me.id), stirLoy: CAREER.stir.hit.map((x) => Math.round(x * (own || !c ? 1 : calmed(c)))) as [number, number], canStir: !own && c !== null && (full ? !why : !guarded(g, p)), full, worth: own ? 0 : hired ? round2(best.v) : 0, wait: waitOf(g, me.id, p),
    ...(own && { own: { loy: Math.round(p.loy), xp: Math.floor(p.xp), quit: p.quit, level: p.level ?? 0, why: p.why ?? '', study: studyCost(g, p), studyAt: p.study + DAY, keep: k?.why === 'poach' && k.offers.length ? payToStay(g, p, Math.max(...k.offers.map((o) => scoreOf(g, p, o)))) : null, end: ending(g, p) ? { pay: renewPay(g, p, fairPay(c, memberOf(p))) } : null } }),
  };
}
