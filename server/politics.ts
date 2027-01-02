// 買新聞、政府與結盟。
import { appoint, leakLean, needFree } from './decrees.ts';
import { needClear, num } from './owe.ts';
import type { AdQuote, Effect, FansView } from '../shared/api.ts';
import { ADS, AD_IDS, ARENA, DECREE, DOG_MIN, DOOM, GEMS, GOV, MEDIA, PACT, PARTIES, adCost, favorOf, gemAd, upset, type AdId, type PartyId } from '../shared/arena.ts';
import { FAME } from '../shared/career.ts';
import { fame } from './career.ts';
import { DAY, HOUR, round2 } from '../shared/economy.ts';
import { AD_LINES } from './content.ts';
import { hurt, restore } from './delist.ts';
import { grow, onPrice, onSales } from './impact.ts';
import { int, need, type Company, type Game, type User } from './game.ts';

const MINUTE = 60_000;
/** 買過的新聞；hit 是實際造成的漲跌。 */
export interface Ad { id: number; t: number; buyer: number; target: number; up: boolean; hit: number; caught: boolean; known: boolean; faded?: boolean }
export interface Pact { a: number; b: number; at: number; ok: boolean; by: number } // a、b 是公司；by 是提出的公司；at 是提出或成立的時間
/** 一位玩家這一屆捐給兩黨的錢；early 是選前一天以前捐的。 */
export interface Gift { chill: number; grind: number; early: Record<PartyId, number> }
export interface Gov { ruling: PartyId; term: number; gifts: Record<number, Gift>; last: { t: number; winner: PartyId; share: number } | null; again?: number } // again 是連任幾次；舊存檔沒有
export interface Audit { t: number; target: number; by: number; hit: boolean }

/** 公司規模；下市還債中的沒有股價，看公司價值。 */
export const cap = (g: Game, c: Company) => (c.wind ? c.wind.value : c.shares * Math.min(g.calmPrice(c), g.calmAverage(c)));
/** 自己最大的上市公司；攻擊的本錢與被抓包時的代價都看它。 */
export const flagship = (g: Game, u: User) => g.studiosOf(u.id).filter((c) => c.status === 'listed').sort((a, b) => cap(g, b) - cap(g, a))[0] ?? null;
export const push = (g: Game, c: Company, move: number, keep = 1) => g.meta.drifts.push({ target: 'price', id: c.id, perMs: move / (20 * MINUTE), until: g.meta.now + 20 * MINUTE, keep });
const weight = (a: Ad) => Math.log(a.up ? 1 + a.hit : 1 - a.hit);
/** 買來的新聞在一天內持續壓著（或撐著）股價。 */
export const smear = (g: Game, c: Company) => g.meta.ads.reduce((n, a) => n + (a.target === c.id && !a.caught && !a.faded ? weight(a) * Math.min(1, (g.meta.now - a.t) / (20 * MINUTE)) : 0), 0);

// ───────── 買新聞 ─────────

const recent = (g: Game, c: Company, up: boolean, ms: number) => g.meta.ads.filter((a) => a.target === c.id && a.up === up && !a.caught && g.meta.now - a.t < ms);
const bought = (g: Game, c: Company, up: boolean) => recent(g, c, up, MEDIA.capMs).reduce((n, a) => n + a.hit, 0);
/** 這家公司今天還能被買出多少漲跌；電腦公司沒有上限。 */
export const adRoom = (g: Game, c: Company, up: boolean) => (c.kind === 'npc' ? Infinity : Math.max(0, (up ? MEDIA.up : MEDIA.down) - bought(g, c, up)));
/** 這則新聞多少錢。電腦公司沒有漲跌上限，改成一天內同方向被買出越多，下一則越貴；市值照沒有買新聞時的算，免得先打低再便宜買。 */
const costOf = (g: Game, home: Company, c: Company, up: boolean, id: AdId) => adCost(id, cap(g, home), cap(g, c)) + (c.kind === 'npc' ? Math.round(MEDIA.steep * bought(g, c, up) * cap(g, c) * Math.exp(-smear(g, c))) : 0);
/** 別人已經買了同方向的新聞，你再買會更有效。 */
export const teamwork = (g: Game, c: Company, up: boolean, me: number) => c.kind === 'npc' ? 1 : Math.min(MEDIA.allyMax, 1 + MEDIA.allyBonus * new Set(recent(g, c, up, MEDIA.windowMs).map((a) => a.buyer).filter((x) => x !== me)).size);
const boughtAd = (g: Game, userId: number, companyId: number, ms: number) => g.meta.ads.some((a) => a.buyer === userId && a.target === companyId && g.meta.now - a.t < ms);
/** 剛買過這家公司的新聞：先不能買賣它的股票。 */
export const banned = (g: Game, userId: number, companyId: number) => boughtAd(g, userId, companyId, MEDIA.noTradeMs);
/** 槓桿擋得比較久：槓桿加上買新聞是穩賺（使用者 2026-12-31：「要擋掉槓桿+買新聞」）。 */
export const pressed = (g: Game, userId: number, companyId: number) => boughtAd(g, userId, companyId, MEDIA.noLeverMs);

/** 檢查能不能買這則新聞；可以的話回傳出手的公司。 */
function checkAd(g: Game, u: User, c: Company, up: boolean) {
  const home = flagship(g, u), own = c.ownerId === u.id;
  need(c.status === 'listed' || (c.wind && !up), c.wind ? '已經下市，買好消息沒有用' : '上市的公司才上得了新聞');
  if (c.ownerId && !own && !up) g.needFight(u, c); else g.needFighter(u);
  needFree(g, u);
  need(home, '先讓一間公司上市，才能買新聞');
  need(!u.levers[c.id], '你在這檔有槓桿單，先平倉才能買它的新聞');
  need(up || !own, '不用買自己的壞消息');
  need(up || !allied(g, u, c), '盟友之間不能互相買壞消息，要先解除結盟');
  need(up || c.fansUntil <= g.meta.now, `全城都在聲援「${c.name}」，現在沒有媒體敢報壞消息`);
  need(adRoom(g, c, up) > 0.005, `「${c.name}」今天的${up ? '好' : '壞'}消息已經夠多了，明天再來`);
  return home;
}
export function buyAd(g: Game, userId: number, companyId: unknown, up: unknown, plan: unknown, gem = false) {
  const u = g.user(userId), c = g.company(int(companyId, '找不到這家公司'));
  need(typeof plan === 'string' && Object.hasOwn(ADS, plan), '沒有這種新聞');
  need(typeof up === 'boolean', '請選擇好消息或壞消息');
  const id = plan as AdId, ad = ADS[id], home = checkAd(g, u, c, up), own = c.ownerId === userId, room = adRoom(g, c, up);
  need(room >= ad.hit[0] / 2, '今天剩下的版面放不下這個方案，換小一點的');
  const cost = costOf(g, home, c, up, id);
  if (gem) g.payGems(u, 'ad', gemAd(id, cost)); else g.pay(u, cost, 'ad', c);
  const again = recent(g, c, up, MEDIA.capMs).filter((a) => a.buyer === userId).length, force = c.kind === 'npc' || own ? 1 : upset(cap(g, home), cap(g, c));
  const hit = Math.min(room, (ad.hit[0] + (ad.hit[1] - ad.hit[0]) * g.rng.uniform()) * teamwork(g, c, up, userId) * MEDIA.repeat ** again * force * (gem && up ? 1.25 : 1)), caught = g.rng.uniform() < ad.caught;
  g.meta.ads.push({ id: ++g.meta.serial, t: g.meta.now, buyer: userId, target: c.id, up, hit, caught, known: caught });
  g.count(userId, 'ad');
  const pct = `${Math.round(hit * 100)}%`;
  if (caught) {
    const bill = gem ? Math.round(cost / 2) : cost, short = bill > u.cash;
    g.credit(userId, -bill, 'fine', c); // 照罰，現金可以變成負的，之後的收入會補回來；不賣股票，也不賣公司（使用者 2026-12-31）
    if (!c.wind) push(g, c, (up ? -1 : 1) * hit * (MEDIA.rebound - 1));
    push(g, home, Math.log(1 - MEDIA.shame));
    fame(g, home, FAME.caught);
    g.event('expose', 'down', `${u.name}花錢買「${c.name}」的${up ? '好' : '壞'}消息被抓包，全城都在笑`, home, { impact: [onPrice(-MEDIA.shame, { of: home, about: true }), ...(c === home || c.wind ? [] : [onPrice(grow((up ? -1 : 1) * hit * (MEDIA.rebound - 1)), { of: c, about: true })])] });
    if (c.ownerId && !own) g.notice(c.ownerId, `${u.name}想買「${c.name}」的${up ? '好' : '壞'}消息，被抓包了`, up ? null : 'up', { sheet: c.id });
    return { caught: true, cost: gem ? 0 : cost, effects: [{ text: `被抓包！罰款 ${num(bill)}`, tone: 'down' as const }, ...(short ? [{ text: `個人現金變成 −${num(-u.cash)}`, tone: 'down' as const }] : []), { text: `「${home.name}」股價約 −${Math.round(MEDIA.shame * 100)}%`, tone: 'down' as const, companyId: home.id }, ...(c.wind ? [] : [{ text: `「${c.name}」反而${up ? '小跌' : '小漲'}`, tone: up ? 'down' as const : 'up' as const, companyId: c.id }])] };
  }
  if (c.wind) g.meta.ads.at(-1)!.faded = true; else push(g, c, up ? Math.log(1 + hit) : Math.log(1 - hit), 0);
  fame(g, c, up ? FAME.adUp : FAME.adDown);
  g.event('ad', up ? 'up' : 'down', g.fresh(AD_LINES[up ? 'up' : 'down']).replace('{c}', c.name), c, { impact: c.wind ? [] : [onPrice(up ? hit : -hit, { about: true })] }); // 營收和誰得利都不寫，免得看出是買的
  const effects: Effect[] = c.wind ? [] : [{ text: `「${c.name}」股價約 ${up ? '+' : '−'}${pct}，20 分鐘內發酵`, tone: up ? 'up' : 'down', companyId: c.id }];
  if (up) restore(g, c, hit * 100); else effects.push(...hurt(g, c, userId, DOOM.ad[id], 'ad'));
  if (ad.buff && c.kind === 'studio') { g.addBuff(c, up ? '上了頭版的好消息' : '上了頭版的壞消息', up ? ad.buff : -ad.buff, MEDIA.buffMs / HOUR); effects.push({ text: `「${c.name}」營收 ${up ? '+' : '−'}${ad.buff * 100}%，12 小時`, tone: 'up', foe: !up }); }
  if (!up && c.kind === 'studio') {
    g.addBuff(home, '搶到對手的客人', MEDIA.steal, MEDIA.buffMs / HOUR);
    effects.push({ text: `「${home.name}」搶到客人，營收 +${MEDIA.steal * 100}%，12 小時`, tone: 'up' });
    g.notice(c.ownerId!, `有人花錢買「${c.name}」的壞消息${c.wind ? '' : `，股價約 −${pct}，市場信心剩 ${Math.round(c.trust)}`}。可以請徵信社查是誰`, 'down', { tab: 'power' });
    struck(g, c, true);
  } else if (c.ownerId && !own) g.notice(c.ownerId, `有人幫「${c.name}」買了好消息，股價約 +${pct}`, 'up', { sheet: c.id });
  return { caught: false, cost: gem ? 0 : cost, effects };
}

/** 買新聞的報價；不能買時說明原因。 */
export function quote(g: Game, u: User, c: Company, up: boolean): AdQuote {
  const home = flagship(g, u), own = c.ownerId === u.id, force = c.kind === 'npc' || own || !home ? 1 : upset(cap(g, home), cap(g, c)), again = recent(g, c, up, MEDIA.capMs).filter((a) => a.buyer === u.id).length, team = teamwork(g, c, up, u.id), left = adRoom(g, c, up), room = Number.isFinite(left) ? left : null;
  const plans = Object.fromEntries(AD_IDS.map((id) => {
    const cost = costOf(g, home ?? c, c, up, id), k = team * MEDIA.repeat ** again * force;
    return [id, { cost, gems: gemAd(id, cost), hit: ADS[id].hit.map((h) => Math.min(left, h * k)) }];
  })) as AdQuote['plans'];
  try { checkAd(g, u, c, up); return { ok: true, room, team, plans }; } catch (e) { return { ok: false, why: (e as Error).message, room, team, plans }; }
}

const enough = ADS.whisper.hit[0] / 2; // 剩下的跌幅連最小的方案都放不下，就算跌滿
/** 一天內成功打中它的人，一次一筆。上一次聲援之後才算，免得聲援一結束，再被打一下又免疫。 */
function hitsOn(g: Game, c: Company) {
  const since = Math.max(g.meta.now - DAY, c.fansUntil);
  return [...recent(g, c, false, DAY).filter((a) => a.t >= since).map((a) => a.buyer), ...g.meta.audits.filter((a) => a.target === c.id && a.hit && a.t >= since).map((a) => a.by)];
}
/** 給想出手的人看：還能打跌多少、離全城聲援多近。只給次數和人數，不說是誰。 */
export function fansView(g: Game, c: Company): FansView | null {
  if (c.kind !== 'studio' || c.status !== 'listed') return null;
  const hits = hitsOn(g, c), room = adRoom(g, c, false);
  let again = 0, left = room;
  for (const a of recent(g, c, false, MEDIA.capMs).sort((x, y) => x.t - y.t)) { if (left >= enough) break; left += a.hit; again = a.t + MEDIA.capMs; }
  return { room, hits: hits.length, people: new Set(hits).size, until: c.fansUntil > g.meta.now ? c.fansUntil : 0, again: Math.max(again, again && c.fansUntil) };
}
/** 被打滿上限或一天內被成功攻擊三次，全城開始聲援：暫時免疫，營收增加。已經收到下市警告或下市，就沒有人聲援了。 */
function struck(g: Game, c: Company, ad = false) {
  if (c.warnUntil || c.wind) return;
  const hits = hitsOn(g, c);
  // 要兩個人以上打才算圍毆，免得找一個朋友假裝攻擊來換免疫
  if (c.fansUntil > g.meta.now || ((hits.length < MEDIA.fansHits || new Set(hits).size < MEDIA.fansPeople) && !(ad && adRoom(g, c, false) < enough))) return;
  c.fansUntil = g.meta.now + MEDIA.fansMs;
  g.addBuff(c, '全城聲援', MEDIA.fans, MEDIA.fansMs / HOUR);
  g.event('pact', 'up', `大家看不下去了！全城開始聲援「${c.name}」，${MEDIA.fansMs / HOUR} 小時內沒人能再打它`, c, { impact: [onSales(MEDIA.fans, { hours: MEDIA.fansMs / HOUR })] });
  g.notice(c.ownerId!, `全城開始聲援「${c.name}」：${MEDIA.fansMs / HOUR} 小時內不會再被買壞消息或查稅，營收 +${MEDIA.fans * 100}%`, 'up', { tab: 'power' });
}

export function investigate(g: Game, userId: number) {
  const c = g.ownStudio(userId), u = g.user(userId), list = g.meta.ads.filter((a) => a.target === c.id && !a.up && !a.known && a.buyer !== userId && g.meta.now - a.t < DAY);
  need(list.length, '這一天沒有查不到來源的壞消息');
  needClear(u);
  need(u.cash >= MEDIA.detective, '個人現金不夠');
  g.credit(userId, -MEDIA.detective, 'fee', c);
  if (g.rng.uniform() >= MEDIA.reveal) return { found: null, left: list.length };
  const a = g.pick(list);
  a.known = true;
  const name = g.user(a.buyer).name;
  g.notice(userId, `徵信社查到了：「${c.name}」的壞消息是${name}買的`, null, { tab: 'power' });
  return { found: name, left: list.length - 1 };
}

// ───────── 政府 ─────────

/** 每三天一次，台北 20:00；從 2027-01-03（週日）起算，跟改成三天一次以前排好的那次接得上。 */
const FIRST = Date.UTC(2027, 0, 3, 12);
export const nextElection = (t: number) => FIRST + (Math.floor((t - FIRST) / GOV.everyMs) + 1) * GOV.everyMs;
export const newGov = (t: number): Gov => ({ ruling: 'chill', term: nextElection(t), gifts: {}, last: null, again: 0 });
/** 執政黨連任太久，民調少多少。 */
export const tired = (gov: Gov) => Math.min(GOV.tiredMax, GOV.tired * (gov.again ?? 0));
const giftOf = (g: Game, id: number) => (g.meta.gov.gifts[id] ??= { chill: 0, grind: 0, early: { chill: 0, grind: 0 } });
/** 躺著賺黨目前的民調，也就是它選贏的機率。 */
export const poll = (g: Game) => {
  const lean = Object.values(g.meta.gov.gifts).reduce((n, x) => { const d = x.chill - x.grind; return n + (GOV.sway * d) / (Math.abs(d) + GOV.swayHalf); }, 0);
  // 先限制獻金和爆料能推多高，再扣連任包袱，所以大家都捐執政黨也不會永遠穩贏
  const { gov } = g.meta, base = Math.min(GOV.most, Math.max(1 - GOV.most, 0.5 + lean + leakLean(g)));
  return Math.min(GOV.most, Math.max(1 - GOV.most, base - (gov.ruling === 'chill' ? 1 : -1) * tired(gov)));
};
/** 換人情時看的身家：加回這一屆已經捐掉的，不然捐越多身家越小、人情反而越便宜，拆成很多筆也會佔便宜。 */
export const giver = (g: Game, id: number, x: Gift) => g.networth(id) + x.chill + x.grind;

export function donate(g: Game, userId: number, party: unknown, rawAmount: unknown, gem = false) {
  const u = g.user(userId), { gov } = g.meta;
  need(party === 'chill' || party === 'grind', '請選擇政黨');
  g.needFighter(u);
  const amount = gem ? 9000 : int(rawAmount, '請輸入金額');
  if (gem) g.payGems(u, 'donate', GEMS.donate);
  else {
    need(amount >= GOV.donateMin, `最少捐 ${GOV.donateMin.toLocaleString('zh-TW')}`);
    g.pay(u, amount, 'donate', null);
  }
  const x = giftOf(g, userId), had = x[party];
  x[party] += amount;
  if (gov.term - g.meta.now > GOV.lateMs) x.early[party] += amount;
  const gain = gem ? GOV.gemFavor : favorOf(x[party], giver(g, userId, x)) - favorOf(had, giver(g, userId, x));
  u.favor = round2(u.favor + gain);
  g.dirty.users.add(userId);
  g.count(userId, 'donate');
  return { gain: round2(gain) };
}
/** 開票：民調 75% 就是 75% 會贏；得票率只影響快報上寫幾 %。 */
function elect(g: Game) {
  const { gov } = g.meta, share = 0.5 + (poll(g) - 1 + g.rng.uniform()) / 2, winner: PartyId = share >= 0.5 ? 'chill' : 'grind', flip = winner !== gov.ruling;
  for (const u of g.users.values()) if (u.favor) { u.favor = round2(u.favor * GOV.keep); g.dirty.users.add(u.id); }
  if (flip) for (const [id, x] of Object.entries(gov.gifts)) if (x.early[winner] > 0) {
    const u = g.user(Number(id)), gain = round2(favorOf(x.early[winner], giver(g, u.id, x)) * GOV.bonus);
    u.favor = round2(u.favor + gain);
    g.dirty.users.add(u.id);
    g.notice(u.id, `你押的${PARTIES[winner].name}選贏了，人情 +${gain.toFixed(1)}`, 'up', { tab: 'power' });
  }
  const pct = Math.round((winner === 'chill' ? share : 1 - share) * 100);
  gov.last = { t: g.meta.now, winner, share: pct / 100 };
  gov.again = flip ? 0 : (gov.again ?? 0) + 1;
  gov.ruling = winner;
  appoint(g, winner);
  gov.gifts = {};
  g.meta.decrees.leaks = [];
  gov.term = nextElection(g.meta.now + HOUR);
  g.event('gov', 'up', `${PARTIES[winner].name}以 ${pct}% ${flip ? '拿下政權' : '繼續執政'}：${PARTIES[winner].perks.map((x) => x.join(' ')).join('、')}`);
  for (const id of g.users.keys()) g.onUserChange(id);
}
/** 每天第一次操作送一點人情；要有能出手的公司，光是註冊沒有。 */
export function dailyFavor(g: Game, userId: number) {
  const u = g.user(userId), d = g.today(u);
  if (d.favor || !canDaily(g, u)) return;
  d.favor = true;
  u.favor = round2(u.favor + GOV.daily);
  g.dirty.users.add(u.id);
}
export const canDaily = (g: Game, u: User) => g.studiosOf(u.id).some((c) => c.status === 'listed' && g.meta.now - c.listedAt >= ARENA.listedMs);
/** 舊規則捐在野黨要等選贏才有人情，改規則時補發當下那一份。只做一次。 */
function catchUp(g: Game) {
  const { gov } = g.meta, party: PartyId = gov.ruling === 'chill' ? 'grind' : 'chill';
  gov.again = 0;
  for (const [id, x] of Object.entries(gov.gifts)) if (x[party] > 0) {
    const u = g.user(Number(id)), gain = round2(favorOf(x[party], giver(g, u.id, x)));
    u.favor = round2(u.favor + gain);
    g.dirty.users.add(u.id);
    g.notice(u.id, `捐在野黨現在也馬上有人情，補給你 +${gain.toFixed(1)}`, 'up', { tab: 'power' });
  }
}
/** 花掉人情；黑馬和部長少花一點。 */
export function useFavor(g: Game, u: User, n: number) {
  const cost = favorCost(g, u, n);
  need(u.favor >= cost, `人情不夠，需要 ${cost} 點`);
  u.favor = round2(u.favor - cost);
  g.dirty.users.add(u.id);
  g.count(u.id, 'favor');
  return cost;
}
export function checkAudit(g: Game, u: User, c: Company) {
  need(c.kind === 'studio' && c.ownerId && c.ownerId !== u.id, '只能檢舉其他玩家的公司');
  needFree(g, u);
  g.needFight(u, c);
  need(!allied(g, u, c), '盟友之間不能互相檢舉，要先解除結盟');
  need(c.fansUntil <= g.meta.now, `全城都在聲援「${c.name}」，政府不敢動它`);
  const past = g.meta.audits.filter((a) => a.target === c.id && g.meta.now - a.t < GOV.auditMs);
  need(past.filter((a) => a.hit).length < GOV.auditMax, `這家公司 ${GOV.auditMs / HOUR} 小時內已經被查到 ${GOV.auditMax} 次了`);
  need(!past.some((a) => a.by === u.id), `${GOV.auditMs / HOUR} 小時內只能檢舉同一家公司一次`);
}
/** 這個人用人情每次少花幾點：黑馬少 1，部長再少 1。 */
export const cheaper = (g: Game, u: User) => (g.dog(u.id) >= DOG_MIN ? 1 : 0) + (g.meta.decrees.minister?.id === u.id ? DECREE.minister : 0);
export const favorCost = (g: Game, u: User, n: number) => Math.max(1, n - cheaper(g, u));
export function audit(g: Game, userId: number, companyId: unknown) {
  const u = g.user(userId), c = g.company(int(companyId, '找不到這家公司'));
  checkAudit(g, u, c);
  useFavor(g, u, GOV.audit);
  const owner = c.ownerId!, record: Audit = { t: g.meta.now, target: c.id, by: userId, hit: false };
  g.meta.audits.push(record);
  if (c.shieldUntil > g.meta.now) {
    c.shieldUntil = 0;
    g.notice(owner, `${u.name}檢舉「${c.name}」，被你的靠山擋下來了`, 'up', { tab: 'power' });
    return { result: 'blocked' as const, effects: [{ text: `「${c.name}」有靠山，檢舉被擋下，對方知道是你`, tone: 'down' as const }] };
  }
  const dirty = g.meta.ads.some((a) => a.buyer === owner && g.meta.now - a.t < DAY);
  if (g.rng.uniform() >= GOV.auditWin + (dirty ? GOV.auditDirty : 0)) {
    g.notice(owner, `有人檢舉「${c.name}」逃稅，國稅局什麼都沒查到`, null, { tab: 'power' });
    return { result: 'clean' as const, effects: [{ text: '國稅局什麼都沒查到', tone: 'down' as const }] };
  }
  // 先扣公司現金，再扣待收成；最多扣到零，罰款本身不會讓公司倒閉
  const want = Math.round(Math.min(cap(g, c) * GOV.auditCap, g.steady(c) * GOV.auditHours)), cash = Math.min(want, Math.max(0, Math.floor(c.treasury))), rest = Math.min(want - cash, Math.floor(c.pending)), fine = cash + rest;
  record.hit = true;
  if (cash) g.fund(c, -cash, '國稅局罰款');
  if (rest) { c.pending -= rest; g.log(owner, `國稅局從待收成扣走 ${rest.toLocaleString('zh-TW')}`, c, null, 'down'); }
  g.addBuff(c, '被國稅局查帳', -GOV.auditBuff, GOV.buffMs / HOUR);
  if (!c.wind) push(g, c, Math.log(1 - GOV.auditHit));
  fame(g, c, FAME.audit);
  g.event('gov', 'down', `國稅局突襲「${c.name}」，搬走三大箱帳冊和一盆仙人掌`, c, { impact: [...(c.wind ? [] : [onPrice(-GOV.auditHit, { about: true })]), onSales(-GOV.auditBuff, { hours: GOV.buffMs / HOUR })] });
  g.notice(owner, `「${c.name}」被人檢舉查稅：罰款 ${fine.toLocaleString('zh-TW')}，營收 −${GOV.auditBuff * 100}% 12 小時`, 'down', { tab: 'power' });
  const blow = hurt(g, c, userId, DOOM.audit, 'audit'), gone = Boolean(c.wind);
  struck(g, c);
  return { result: 'fined' as const, effects: [{ text: `「${c.name}」被罰 ${fine.toLocaleString('zh-TW')}`, tone: 'up' as const }, { text: `營收 −${GOV.auditBuff * 100}%，12 小時`, tone: 'up' as const, foe: true }, ...(gone ? [] : [{ text: `股價約 −${GOV.auditHit * 100}%`, tone: 'up' as const, companyId: c.id }]), ...blow] };
}
export function shield(g: Game, userId: number) {
  const c = g.ownStudio(userId);
  need(c.status === 'listed', '還沒上市的公司不會被查稅');
  need(c.shieldUntil <= g.meta.now, '已經有靠山了');
  useFavor(g, g.user(userId), GOV.shield);
  c.shieldUntil = g.meta.now + GOV.shieldMs;
}
export function contract(g: Game, userId: number) {
  const c = g.ownStudio(userId);
  need(!c.buffs.some((b) => b.name === '政府標案' && b.until > g.meta.now), '標案還在進行中');
  useFavor(g, g.user(userId), GOV.contract);
  g.addBuff(c, '政府標案', GOV.contractPct, GOV.buffMs / HOUR);
  g.event('gov', 'up', `「${c.name}」拿下政府標案，內容是全城的紅綠燈擦亮`, c, { impact: [onSales(GOV.contractPct, { hours: GOV.buffMs / HOUR })] });
}
export function bailout(g: Game, userId: number) {
  const c = g.ownStudio(userId);
  need(c.callUntil, '被銀行催收時才能申請紓困');
  need(g.meta.now - c.bailoutAt >= GOV.bailoutRestMs, '14 天內只能紓困一次');
  useFavor(g, g.user(userId), GOV.bailout);
  c.callUntil += GOV.bailoutMs;
  c.bailoutAt = g.meta.now;
  g.log(userId, '政府紓困：催收延後兩天，期間不計利息', c, null, 'up');
}

// ───────── 結盟 ─────────

const partner = (p: Pact, id: number) => (p.a === id ? p.b : p.b === id ? p.a : 0);
export const pactsOf = (g: Game, c: Company) => g.meta.pacts.filter((p) => partner(p, c.id)).map((p) => ({ p, other: g.company(partner(p, c.id)) }));
const active = (g: Game, c: Company) => pactsOf(g, c).filter((x) => x.p.ok);
export const allied = (g: Game, u: User, c: Company) => active(g, c).some((x) => x.other.ownerId === u.id);
/** 結盟加成：基本值加上盟友持有的股份比例；盟友太久沒上線就暫停。 */
export function pactBonus(g: Game, c: Company) {
  let sum = 0;
  for (const { other } of active(g, c)) {
    const boss = g.users.get(other.ownerId ?? 0);
    if (boss && g.meta.now - boss.seen.t < PACT.idleMs) sum += PACT.bonus + (g.holding(boss.id, c.id).qty / Math.max(1, c.shares)) * PACT.perShare;
  }
  return Math.round(Math.min(PACT.cap, sum) * 1000) / 1000;
}
export function checkPact(g: Game, c: Company, t: Company) {
  need(t.kind === 'studio' && t.ownerId && t.ownerId !== c.ownerId, '只能跟其他玩家的公司結盟');
  need(c.status === 'listed' && t.status === 'listed', '雙方都要上市才能結盟');
  need(!pactsOf(g, c).some((x) => x.other === t), '已經結盟或提過了');
  need(!g.meta.pacts.some((p) => p.ok && [p.a, p.b].every((id) => [c.ownerId, t.ownerId].includes(g.company(id).ownerId!))), '你們兩個已經有公司結盟了');
  need(active(g, c).length < PACT.max && active(g, t).length < PACT.max, `每家公司最多 ${PACT.max} 個盟友`);
}
export function propose(g: Game, userId: number, companyId: unknown) {
  const c = g.ownStudio(userId), t = g.company(int(companyId, '找不到這家公司'));
  checkPact(g, c, t);
  g.meta.pacts.push({ a: c.id, b: t.id, by: c.id, at: g.meta.now, ok: false });
  g.notice(t.ownerId!, `${g.user(userId).name}的「${c.name}」想跟「${t.name}」結盟`, null, { tab: 'power' });
}
export function replyPact(g: Game, userId: number, companyId: unknown, yes: unknown) {
  const p = g.meta.pacts.find((x) => !x.ok && x.by === companyId && g.company(partner(x, x.by)).ownerId === userId);
  need(p, '這個邀請已經不在了');
  const from = g.company(p.by), mine = g.company(partner(p, p.by));
  if (yes !== true) { g.meta.pacts = g.meta.pacts.filter((x) => x !== p); return g.notice(from.ownerId!, `「${mine.name}」婉拒了你的結盟邀請`, null, { tab: 'power' }); }
  need(active(g, from).length < PACT.max && active(g, mine).length < PACT.max, `每家公司最多 ${PACT.max} 個盟友`);
  const old = [from, mine].map((c) => pactBonus(g, c));
  p.ok = true;
  p.at = g.meta.now;
  g.count(userId, 'pact');
  g.count(from.ownerId!, 'pact');
  g.notice(from.ownerId!, `「${mine.name}」答應結盟了，雙方營收都增加`, 'up', { tab: 'power' });
  g.event('pact', 'up', `「${from.name}」和「${mine.name}」正式結盟`, mine, { impact: [from, mine].flatMap((c, i) => { const x = pactBonus(g, c) - old[i]!; return x > 0 ? [onSales(x, { of: c })] : []; }) });
}
/** 背刺：立刻解盟，自己的公司信用受損。還沒答應的邀請則是單純收回。 */
export function betray(g: Game, userId: number, companyId: unknown) {
  const c = g.ownStudio(userId), x = pactsOf(g, c).find((k) => k.other.id === companyId);
  need(x, '你們沒有結盟');
  g.meta.pacts = g.meta.pacts.filter((p) => p !== x.p);
  if (!x.p.ok) return;
  fame(g, c, FAME.betray);
  g.addBuff(c, '背刺盟友，信用破產', -PACT.betray, PACT.betrayMs / HOUR);
  g.count(userId, 'betray');
  g.notice(x.other.ownerId!, `「${c.name}」背刺了你，盟約解除！`, 'down', { tab: 'power' });
  g.event('pact', 'down', `背刺！「${c.name}」撕毀和「${x.other.name}」的盟約`, c, { impact: [onSales(-PACT.betray, { hours: PACT.betrayMs / HOUR })] });
}
/** 公司換手或倒閉時，盟約自動結束。 */
export function breakPacts(g: Game, c: Company) {
  for (const { p, other } of pactsOf(g, c)) if (p.ok && other.ownerId) g.notice(other.ownerId, `「${c.name}」換了老闆或已經不在，盟約結束`, null, { tab: 'power' });
  g.meta.pacts = g.meta.pacts.filter((p) => !partner(p, c.id));
}

export function politicsStep(g: Game) {
  const { meta } = g;
  if (meta.gov.again === undefined) catchUp(g);
  if (meta.now >= meta.gov.term) elect(g);
  for (const a of meta.ads) if (!a.caught && !a.faded && meta.now - a.t >= DAY) { a.faded = true; const c = g.companies.get(a.target); if (c) c.hype += weight(a); }
  if (meta.ads.length && meta.now - meta.ads[0]!.t > 2 * DAY) meta.ads = meta.ads.filter((a) => meta.now - a.t <= 2 * DAY);
  if (meta.audits.length && meta.now - meta.audits[0]!.t > GOV.auditMs) meta.audits = meta.audits.filter((a) => meta.now - a.t <= GOV.auditMs);
  for (const p of meta.pacts) if (!p.ok && meta.now - p.at > PACT.offerMs) { // 邀請兩天沒回應就失效
    meta.pacts = meta.pacts.filter((x) => x !== p);
    const from = g.companies.get(p.by), to = g.companies.get(partner(p, p.by));
    if (from?.ownerId) g.notice(from.ownerId, `「${to?.name}」一直沒回應，結盟邀請失效了`, null, { tab: 'power' });
  }
}
