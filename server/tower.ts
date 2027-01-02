// 老闆月卡的大樓外觀：只有外觀，不影響任何數字。月卡到期變回原樣，選過的留著，續卡就恢復。
import { TOWERS, type TowerId } from '../shared/perks.ts';
import { need, type Company, type Game } from './game.ts';

/** 換大樓外觀；每間公司各選各的。 */
export function setTower(g: Game, userId: number, tower: unknown) {
  const c = g.ownStudio(userId);
  need(typeof tower === 'string' && Object.hasOwn(TOWERS, tower), '沒有這種外觀');
  need(!tower || g.vip(userId), '要有老闆月卡才能換大樓外觀');
  c.tower = tower as TowerId;
  g.listVersion++;
  g.touchCompany(c);
}
/** 大家看到的樣子：老闆沒有月卡時是原本的大樓。 */
export const towerOf = (g: Game, c: Company): TowerId => (g.vip(c.ownerId) ? c.tower : '');

/** 月卡剛到期：別人看到的大樓要換回來。換過外觀的老闆才通知。 */
export function passStep(g: Game, prev: number) {
  for (const u of g.users.values()) if (u.passUntil > prev && u.passUntil <= g.meta.now) {
    g.listVersion++;
    if (g.studiosOf(u.id).some((c) => c.tower)) g.notice(u.id, '老闆月卡到期了，大樓變回原本的樣子。續卡就會恢復', 'down', { tab: 'company' });
  }
}
