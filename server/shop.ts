// 鑽石商店與兌換碼。鑽石只能買方便、加成與外觀；買新聞和獻金在 politics.ts。
import { randomBytes } from 'node:crypto';
import { GEMS, SHOP } from '../shared/arena.ts';
import { headcount, seats } from '../shared/economy.ts';
import { need, type Company, type Game } from './game.ts';

export function buyPass(g: Game, userId: number) {
  const u = g.user(userId);
  need(u.passUntil - g.meta.now < SHOP.passMs, '月卡還有一個月以上，不用再買');
  g.payGems(u, 'pass', GEMS.pass);
  u.passUntil = Math.max(u.passUntil, g.meta.now) + SHOP.passMs;
}
export function sprint(g: Game, userId: number) {
  const c = g.ownStudio(userId);
  need(!c.buffs.some((b) => b.name === '衝刺券' && b.until > g.meta.now), '衝刺券還在作用中');
  g.payGems(g.user(userId), 'sprint', GEMS.sprint);
  g.addBuff(c, '衝刺券', SHOP.sprintPct, SHOP.sprintHours);
  g.onUserChange(userId);
}
export function finish(g: Game, userId: number) {
  const c = g.ownStudio(userId);
  need(c.buildUntil, '沒有正在加蓋的樓層');
  g.payGems(g.user(userId), 'finish', GEMS.finish);
  c.buildUntil = g.meta.now;
}
export function buyResumes(g: Game, userId: number) {
  const u = g.user(userId);
  g.payGems(u, 'resumes', GEMS.resumes);
  u.resumes += SHOP.resumes;
}
export function insure(g: Game, userId: number) {
  const u = g.user(userId);
  need(!u.insured, '已經有破產保險了');
  g.payGems(u, 'insure', GEMS.insure);
  u.insured = true;
}
/** 破產保險：開新公司時拿回一半的樓層與員工。 */
export function rescue(c: Company, saved: { floors: number; people: number }) {
  c.floors = Math.max(1, Math.floor(saved.floors / 2));
  const n = Math.min(seats(c.floors), Math.floor(saved.people / 2));
  while (headcount(c) < n) { c.people.push({ id: c.nextPerson++, d: c.people.length % 3 === 2 ? 'rd' : 'sales' }); c.dept.sales.n = c.people.filter((p) => p.d === 'sales').length; c.dept.rd.n = c.people.filter((p) => p.d === 'rd').length; }
}

/** 兌換碼：去掉容易看錯的字元。 */
export const newCode = () => { const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', b = randomBytes(12); return [...b].map((x, i) => A[x % A.length] + (i % 4 === 3 && i < 11 ? '-' : '')).join(''); };
export const cleanCode = (v: unknown) => (typeof v === 'string' ? v.toUpperCase().replace(/[^A-Z0-9]/g, '') : '');
