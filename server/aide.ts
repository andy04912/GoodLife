// 老闆月卡的秘書：時間快到、老闆還沒處理的事，照老闆的設定代勞。
// 只在最後一刻才動手，不會搶走老闆自己決定的機會；每一項都能關掉，做過什麼、花多少都記下來。月卡到期就停，設定留著。
import { HOUR } from '../shared/economy.ts';
import { AIDES, TOWERS, type AideId, type TowerId } from '../shared/perks.ts';
import { GAMBLES } from './gambles.ts';
import { need, type Company, type Game } from './game.ts';

export const AIDE = { renewMs: 2 * HOUR, keep: 30 }; // renewMs：合約剩多久才代簽；keep：紀錄留幾筆

/** 做過的一件事。cost：花了公司多少錢；gain：進帳多少。 */
export interface AideNote { t: number; text: string; cost: number; gain: number; companyId: number }
/** offer：突發抉擇選穩的（不花錢）；renew：幫可能不續約的人才簽長約（花公司現金，所以預設關著，老闆自己打開）。 */
export interface Aide { look: AideId; offer: boolean; renew: boolean; log: AideNote[] }
export const newAide = (): Aide => ({ look: 'lin', offer: true, renew: false, log: [] });
type Job = 'offer' | 'renew';

export const helps = (g: Game, userId: number | null, job: Job) => userId !== null && g.vip(userId) && g.user(userId).aide[job];
export function noteAide(g: Game, c: Company, text: string, { cost = 0, gain = 0 } = {}) {
  const u = g.user(c.ownerId!);
  u.aide.log = [{ t: g.meta.now, text, cost, gain, companyId: c.id }, ...u.aide.log].slice(0, AIDE.keep);
  g.dirty.users.add(u.id);
  g.onUserChange(u.id);
}

/** 突發抉擇要過期了：選穩的那一個。沒有穩的選項、或秘書沒在管，就照舊當作錯過。回傳有沒有處理。 */
export function aideOffer(g: Game, c: Company) {
  if (!c.offer || !helps(g, c.ownerId, 'offer')) return false;
  const topic = GAMBLES[c.offer.gamble]!, k = topic.choices.findIndex((x) => x.tier === 'safe');
  if (k < 0) return false;
  const r = g.at(c.id, () => g.decide(c.ownerId!, k, false, true))!;
  noteAide(g, c, `${topic.title}：選「${topic.choices[k]!.label}」`, { gain: Math.max(0, r.delta) });
  return true;
}

/** 換秘書、開關每一項。 */
export function setAide(g: Game, userId: number, b: { look?: unknown; offer?: unknown; renew?: unknown }) {
  const u = g.user(userId);
  need(g.vip(userId), '要有老闆月卡才有秘書');
  need(b.look === undefined || (typeof b.look === 'string' && Object.hasOwn(AIDES, b.look)), '沒有這位秘書');
  for (const k of ['offer', 'renew'] as const) need(b[k] === undefined || typeof b[k] === 'boolean', '設定不對');
  if (b.look !== undefined) u.aide.look = b.look as AideId;
  for (const k of ['offer', 'renew'] as const) if (b[k] !== undefined) u.aide[k] = b[k] as boolean;
  g.dirty.users.add(userId);
  g.onUserChange(userId);
}

/** 換大樓外觀；每間公司各選各的。 */
export function setTower(g: Game, userId: number, tower: unknown) {
  const c = g.ownStudio(userId);
  need(typeof tower === 'string' && Object.hasOwn(TOWERS, tower), '沒有這種外觀');
  need(!tower || g.vip(userId), '要有老闆月卡才能換大樓外觀');
  c.tower = tower as TowerId;
  g.listVersion++;
  g.touchCompany(c);
}
/** 大家看到的樣子：老闆沒有月卡時是原本的大樓；選過的留著，續卡就恢復。 */
export const towerOf = (g: Game, c: Company): TowerId => (g.vip(c.ownerId) ? c.tower : '');

/** 月卡剛到期：告訴老闆哪些停了，別人看到的大樓也要換回來。 */
export function passStep(g: Game, prev: number) {
  for (const u of g.users.values()) if (u.passUntil > prev && u.passUntil <= g.meta.now) {
    g.listVersion++;
    g.notice(u.id, '老闆月卡到期了，秘書先放假，大樓變回原本的樣子。續卡就會照原本的設定恢復', 'down', { tab: 'company' });
  }
}
