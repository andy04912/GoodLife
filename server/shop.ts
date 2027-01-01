// 鑽石商店與兌換碼。鑽石只能買方便、加成與外觀；買新聞和獻金在 politics.ts。
import { randomBytes } from 'node:crypto';
import { GEMS, SHOP } from '../shared/arena.ts';
import { headcount, seats } from '../shared/economy.ts';
import { need, type Company, type Game, type User } from './game.ts';

export function buyPass(g: Game, userId: number) {
  const u = g.user(userId);
  need(u.passUntil - g.meta.now < SHOP.passMs, '月卡還有一個月以上，不用再買');
  g.payGems(u, 'pass', GEMS.pass);
  u.passUntil = Math.max(u.passUntil, g.meta.now) + SHOP.passMs;
  g.listVersion++; // 選過的大樓外觀要馬上恢復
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
export function insure(g: Game, userId: number) {
  const u = g.user(userId);
  need(!u.insured, '已經有破產保險了');
  g.payGems(u, 'insure', GEMS.insure);
  u.insured = true;
}

// 改名：檢查、扣鑽、換名字都在同一步，中途不會停下來等資料庫；新名字跟現在一樣就擋下，所以連按兩次只扣一次。
// 已經寫出來的新聞與通知保留當時的名字，其他畫面都是照編號查，會直接顯示新名字。
function payRename(g: Game, u: User, why: string) {
  need(u.gems >= GEMS.rename, `改名要 ${GEMS.rename} 鑽，還差 ${GEMS.rename - u.gems} 鑽`);
  g.addGems(u, -GEMS.rename, why);
}
export function renameCompany(g: Game, userId: number, raw: unknown) {
  const c = g.ownStudio(userId), name = g.companyName(raw, c), old = c.name;
  need(name !== old, '這就是現在的名稱');
  payRename(g, g.user(userId), 'rename-company');
  c.name = name;
  // 已經排好、還沒發布的消息換成新名字
  for (const q of g.meta.queue) if (q.companyId === c.id || q.text.startsWith(old)) q.text = q.text.replace(old, () => name);
  g.log(userId, `公司改名：${old} → ${name}`, c);
  g.touchCompany(c);
}
/** name 要先檢查過格式與重複；登入帳號（name_key）由呼叫的人在同一筆交易裡更新。 */
export function renameUser(g: Game, userId: number, name: string) {
  const u = g.user(userId);
  need(name !== u.name, '這就是現在的名字');
  payRename(g, u, 'rename-user');
  u.name = name;
  g.listVersion++; // 股市清單上的老闆名字要更新
  g.onUserChange(userId);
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
