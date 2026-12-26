// 公司形象與工時。
import { CAREER, HOURS, brandGoal, overtime, type Hours } from '../shared/career.ts';
import { DAY, HOUR } from '../shared/economy.ts';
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
  }
}
