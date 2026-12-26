// 公司形象與工時。
import { CAREER, HOURS, LEAVE, brandGoal, overtime, restless, type Hours, type Leaning } from '../shared/career.ts';
import { DAY, HOUR, personPay, round2 } from '../shared/economy.ts';
import { personInfo } from '../shared/talents.ts';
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

/** 疲勞與形象慢慢靠近平常的水準。 */
export function careerStep(g: Game, prev: number) {
  const h = (g.meta.now - prev) / HOUR;
  for (const c of g.companies.values()) if (c.kind === 'studio' && c.status !== 'retired') {
    c.tired += (HOURS[c.hours]!.tired - c.tired) * (1 - 0.94 ** h);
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
  if (!hours || staying.length < 2 || !present(g, c.ownerId) || g.rng.uniform() >= 1 - Math.exp((-(staying.length ** 0.75) * LEAVE.staff * restless(c) * hours) / 24)) return;
  const p = g.pick(staying), level = leaningOf(g, c), up = level === 2 ? 0 : Math.max(0.5, Math.round((personPay(c, p.d) + (p.up ?? 0)) * LEAVE.up[level]! * 10) / 10);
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
