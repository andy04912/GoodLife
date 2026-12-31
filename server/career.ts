// 公司形象與工時。
import { BONUS, CAREER, HOURS, LEAVE, tiredGoal, bonusCost, bonusGain, brandGoal, calmAgain, calmNow, overtime, restless, type Hours, type Leaning } from '../shared/career.ts';
import { DAY, HOUR, payroll, personPay, round2 } from '../shared/economy.ts';
import { personInfo, type Bonus } from '../shared/talents.ts';
import { need, type Company, type Game } from './game.ts';

/** 公司形象馬上加減，之後會慢慢回到平常的水準。 */
export function fame(g: Game, c: Company | null | undefined, delta: number) {
  if (!c || c.kind !== 'studio' || c.status === 'retired') return;
  c.brand = Math.max(0, Math.min(100, c.brand + delta));
  g.dirty.companies.add(c.id);
  if (c.ownerId) g.onUserChange(c.ownerId);
}
export const overtimeOf = (c: Company) => overtime(c.hours, c.tired);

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
  need(c.treasury >= cost, `公司現金不夠，需要 ${cost.toLocaleString('zh-TW')}`);
  c.brandAt = g.meta.now;
  g.fund(c, -cost, '形象廣告');
  fame(g, c, CAREER.adGain);
  return { cost, brand: Math.round(c.brand) };
}

// ───────── 員工獎金 ─────────

/** 玩家輸入金額，畫面換算成獎金上限的百分之幾，所以可以有小數。 */
export const checkPct = (v: unknown) => { need(typeof v === 'number' && v >= 1 && v <= 100, '獎金要在薪水的 1～100% 之間'); return v; };
/** 從公司現金付獎金；own：不夠的用個人現金補。其他條件都要先檢查完才呼叫。 */
export function payBonus(g: Game, userId: number, c: Company, cost: number, why: string, own: boolean) {
  if (own) g.cover(userId, cost);
  need(c.treasury >= cost, `公司現金不夠，需要 ${cost.toLocaleString('zh-TW')}`);
  g.fund(c, -cost, why);
}
/** 全公司發獎金：公司形象與每個人的忠誠度都加；一般員工比較不會想離職。已經提離職的人還是要另外處理。 */
export function bonusAll(g: Game, userId: number, raw: unknown, own = false) {
  const c = g.ownStudio(userId), pct = checkPct(raw), cost = bonusCost(payroll(c), pct), { now } = g.meta;
  need(c.people.length + c.team.length, '公司還沒有員工');
  const team = g.meta.pros.filter((p) => p.owner === userId && p.at === c.id), brand = bonusGain(BONUS.all.brand, pct, c.brand), calm = (BONUS.all.calm * pct) / 100;
  need(brand > 0 || team.some((p) => bonusGain(BONUS.all.loy, pct, p.loy) > 0) || (c.people.length && calm > calmNow(c.bonus, now)), '形象和忠誠都滿了，先不用發');
  payBonus(g, userId, c, cost, `全公司發獎金（${BONUS.hours} 小時薪水的 ${Math.round(pct * 10) / 10}%）`, own);
  c.bonus = calmAgain(c.bonus, calm, now);
  for (const p of team) p.loy = round2(p.loy + bonusGain(BONUS.all.loy, pct, p.loy));
  fame(g, c, brand);
  return { cost, brand };
}
/** 單獨發給一般員工：這段時間比較不會想離職；「有點想走」的人發滿 100% 會留下來。 */
export function bonusPerson(g: Game, userId: number, id: unknown, raw: unknown, own = false) {
  const c = g.ownStudio(userId), p = c.people.find((k) => k.id === id), pct = checkPct(raw), { now } = g.meta;
  need(p, '找不到這名員工');
  const x = c.leaving.find((k) => k.id === p.id), cost = bonusCost(personPay(c, p.d) + (p.up ?? 0), pct), { name } = personInfo(c.id, p.id), calm = (BONUS.one.calm * pct) / 100;
  if (x) checkStay(x.level, pct);
  else need(calm >= calmNow(p.bonus, now), '上次的獎金還有效，要發得比上次多才有用');
  payBonus(g, userId, c, cost, `發獎金給${name}（${BONUS.hours} 小時薪水的 ${Math.round(pct * 10) / 10}%）`, own);
  p.bonus = { at: now, calm };
  c.leaving = c.leaving.filter((k) => k !== x);
  g.touchCompany(c);
  return { cost, stay: Boolean(x) };
}
/** 想離職的人：只有「有點想走」可以用獎金留，而且要發滿。 */
export function checkStay(level: Leaning, pct: number) {
  need(level < 2, '他心意已決，發獎金也留不住');
  need(level < 1, '他很想走，要加薪才留得住');
  need(pct === 100, '他有點想走，要發 100% 才留得住');
}
/** 獎金讓他想離職的機率剩幾成。 */
const calmLeft = (b: Bonus | undefined, now: number) => 1 - calmNow(b, now);

/** 疲勞與形象慢慢靠近平常的水準。 */
export function careerStep(g: Game, prev: number) {
  const h = (g.meta.now - prev) / HOUR;
  for (const c of g.companies.values()) if (c.kind === 'studio' && c.status !== 'retired') {
    c.tired += (tiredGoal(c) - c.tired) * (1 - 0.94 ** h);
    c.brand += (brandGoal({ ...c, listed: c.status === 'listed' }) - c.brand) * (1 - 0.97 ** h);
    staffStep(g, c, prev);
  }
}

// ───────── 自請離職 ─────────

const WHY: Record<'tired' | 'pay' | 'brand' | 'life' | 'firm', string[]> = {
  tired: ['他說已經三天沒看到太陽了', '他在影印機旁邊站著睡著了', '他的黑眼圈比公司標誌還明顯'],
  pay: ['隔壁公司每小時多給五塊錢', '他算了一下，薪水剛好等於便當錢', '房東漲房租了，他也想漲'],
  brand: ['他媽媽看到新聞，叫他快點換工作', '同學會上，他說自己沒有工作', '他把公司名字從履歷上塗掉了'],
  life: ['他想試試看不用打卡的人生', '他說公司的咖啡一直都是溫的', '他覺得自己的才能被影印機埋沒了', '他想換一個離家近一點的地方', '他說椅子坐起來沒有靈魂'],
  firm: ['他要回家接手阿公的橘子園', '他中了樂透，金額不大，但決心很大', '他要去環島，單車已經買了', '他要出國念書，機票是明天的', '他決定當全職的貓奴'],
};
export const reason = (g: Game, c: { tired: number; brand: number }, level: Leaning, cheap: boolean) => g.pick(WHY[level === 2 && c.tired < 60 ? 'firm' : c.tired > 45 && g.rng.uniform() < 0.7 ? 'tired' : cheap && g.rng.uniform() < 0.5 ? 'pay' : c.brand < 40 && g.rng.uniform() < 0.5 ? 'brand' : 'life']);
/** 越累、公司名聲越差，越容易一去不回。 */
export function leaningOf(g: Game, c: { tired: number; brand: number }): Leaning {
  const firm = 0.15 + (c.tired > 70 ? 0.25 : c.tired > 45 ? 0.1 : 0) + (c.brand < 30 ? 0.15 : 0), r = g.rng.uniform();
  return r < firm ? 2 : r < firm + 0.35 ? 1 : 0;
}
/** 老闆最近還有在玩，才會有新的人想走；免得放假回來公司空了。 */
export const present = (g: Game, userId: number | null) => userId !== null && g.meta.now - (g.users.get(userId)?.seen.t ?? 0) <= LEAVE.awayMs;
function remove(g: Game, c: Company, id: number) {
  c.people = c.people.filter((p) => p.id !== id);
  c.leaving = c.leaving.filter((x) => x.id !== id);
  g.recount(c);
}
function staffStep(g: Game, c: Company, prev: number) {
  const { now } = g.meta, hours = Math.floor(now / HOUR) - Math.floor(prev / HOUR);
  for (const x of c.leaving.filter((k) => k.until <= now)) {
    const who = personInfo(c.id, x.id).name;
    remove(g, c, x.id);
    if (x.level < 2) fame(g, c, -1); // 本來留得住卻沒人理
    g.notice(c.ownerId!, `${who}離職了${x.level < 2 ? '，因為沒有人慰留他' : ''}`, 'down', { tab: 'company', firm: c.id });
  }
  const staying = c.people.filter((p) => !c.leaving.some((x) => x.id === p.id));
  if (!hours || staying.length < 2 || !present(g, c.ownerId)) return;
  const odds = staying.map((p) => calmLeft(p.bonus, now) * calmLeft(c.bonus, now)), sum = odds.reduce((n, x) => n + x, 0); // 領過獎金的人比較不會想走
  if (g.rng.uniform() >= 1 - Math.exp((-(staying.length ** 0.75) * (sum / staying.length) * LEAVE.staff * restless(c) * hours) / 24)) return;
  let at = g.rng.uniform() * sum;
  const p = staying.find((_, i) => (at -= odds[i]!) < 0) ?? staying.at(-1)!, level = leaningOf(g, c), up = level === 2 ? 0 : Math.max(0.5, Math.round((personPay(c, p.d) + (p.up ?? 0)) * LEAVE.up[level]! * 10) / 10);
  c.leaving.push({ id: p.id, until: now + LEAVE.waitMs, level, why: reason(g, c, level, c.wage === 0), up });
  g.touchCompany(c);
  g.notice(c.ownerId!, `${personInfo(c.id, p.id).name}想離職（${LEAVE.names[level]}）${level < 2 ? '，加薪可以留住他' : ''}`, 'down', { tab: 'company', firm: c.id });
}
const leaver = (g: Game, userId: number, id: unknown) => { const c = g.ownStudio(userId), x = c.leaving.find((k) => k.id === id); need(x, '他已經做出決定了'); return { c, x }; };
/** 加薪留下一般員工；加的薪水以後每小時都要付。 */
export function keepPerson(g: Game, userId: number, id: unknown) {
  const { c, x } = leaver(g, userId, id), p = c.people.find((k) => k.id === x.id)!;
  need(x.level < 2, '他心意已決，加薪也留不住');
  p.up = round2((p.up ?? 0) + x.up);
  c.leaving = c.leaving.filter((k) => k !== x);
  g.log(userId, `加薪留住${personInfo(c.id, p.id).name}，每小時多付 ${x.up}`, c, null, 'up');
  g.touchCompany(c);
  return { up: x.up };
}
/** 不留他，馬上離開；自己要走的不用付資遣費。 */
export function releasePerson(g: Game, userId: number, id: unknown) {
  const { c, x } = leaver(g, userId, id);
  g.log(userId, `${personInfo(c.id, x.id).name}離職了`, c, null, null);
  remove(g, c, x.id);
}
