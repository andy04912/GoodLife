// 玩家公司的股價：有大突破才一次往上跳，太久沒有突破就不定時往下跌。
// 使用者 2027-01-01：「讓玩家公司的股價不一直靠攏該有的合理股價，除非真的一次突破什麼營收或事件發生，才可以一次往上」「不能是用一個固定時間」。
// 做法：另外記「投資人相信到的獲利」seen；股價照 公司真正的價值 × seen ÷ 長期獲利 走。電腦公司和從沒上市過的公司不受影響。
import { CFG, HOUR, signedPct, studioRate } from '../shared/economy.ts';
import { boostOf } from '../shared/arena.ts';
import type { Company, Game } from './game.ts';

/** 數字都是 Claude 提的，改完跑 node scripts/leap.ts。玩家的畫面不寫這些，所以不放在 shared。 */
export const LEAP = {
  need: 0.45, // 獲利要比上次突破多多少，每次隨機（指數分布，這是平均的對數，約 1.57 倍）；指數分布才不會「快到了」，看獲利也算不出來
  up: [0.15, 0.4], // 突破時股價一次漲多少
  calmH: [12, 48], // 突破後至少隔多久，投資人才開始失望
  everyH: 12, // 開始失望後，平均隔多久跌一次
  down: [0.03, 0.1], // 每次跌多少
  floor: 0.7, // 最多跌到上次突破時的幾成
  lookMs: 10 * 60_000, // 多久看一次
} as const;

/** core：長期獲利，不算產業景氣與限時加成；seen：股價反映到的獲利；top：上次突破時的 seen；best：上次突破時的 core；need、rest 是還沒公開的答案，不能送到畫面。 */
export interface Leap { at: number; core: number; seen: number; top: number; best: number; need: number; last: number; rest: number }

/** 股價反映了公司真正價值的幾成，0～1。 */
export const faith = (c: Pick<Company, 'leap'>) => (c.leap ? Math.min(1, c.leap.seen / c.leap.core) : 1);
const between = (g: Game, [a, b]: readonly [number, number]) => a + (b - a) * g.rng.uniform();
const draw = (g: Game) => ({ need: Math.exp(-Math.log(1 - g.rng.uniform()) * LEAP.need), rest: between(g, LEAP.calmH) * HOUR });
const coreOf = (g: Game, c: Company) => Math.max(1, studioRate(c, boostOf(g.factors(c).filter((f) => f.lasting))));

/** 從外面進來的錢（老闆投入、增資）一塊錢算一塊錢，不打折；不然一增資股價就會跌，同夥可以先做空。在錢加進公司之後呼叫。 */
export function addMoney(g: Game, c: Company, amount: number) {
  const x = c.leap, now = g.rawValue(c), old = now - amount;
  if (!x || amount <= 0 || faith(c) >= 1 || now <= 0) return;
  const k = Math.min(1, (Math.max(0, old) * faith(c) + amount) / now) / faith(c);
  x.seen *= k; x.top *= k;
}

/** 看有沒有突破或失望；有的話回傳股價要立刻跳多少（對數），沒有就是 0。 */
export function leapStep(g: Game, c: Company): number {
  const { now } = g.meta, listed = c.status === 'listed';
  if (!c.leap) { // 剛上市，或這個規則上線前就上市的：從現在的股價開始，不會突然跳
    if (listed) { const core = coreOf(g, c); c.leap = { at: now, core, seen: core, top: core, best: core, last: now, ...draw(g) }; }
    return 0;
  }
  const x = c.leap, ms = now - x.at;
  if (ms < LEAP.lookMs) return 0;
  const before = g.fairValue(c), keep = 2 ** (-ms / HOUR / CFG.emaHalfLifeH);
  x.at = now;
  x.core = x.core * keep + coreOf(g, c) * (1 - keep);
  if (!listed) return 0;
  const up = x.core >= x.best * x.need; // 只跟最高紀錄比，把人才調走再調回來不算突破
  if (up) {
    x.seen = Math.min(x.core, x.seen * (1 + between(g, LEAP.up)));
    Object.assign(x, { top: x.seen, best: x.core, last: now }, draw(g));
  } else {
    if (now - x.last < x.rest || g.rng.uniform() >= ms / HOUR / LEAP.everyH) return 0;
    // 調走人才時 seen 可能比 core 高，這時股價已經跟著獲利跌了，從 core 往下算會跌兩次
    if (x.seen <= x.top * LEAP.floor || x.seen >= x.core) return 0;
    x.seen = Math.max(x.top * LEAP.floor, x.seen * (1 - between(g, LEAP.down)));
  }
  const after = g.fairValue(c);
  if (before <= 0 || after <= 0) return 0;
  const move = Math.log(after / before), pct = Math.exp(move) - 1;
  if (Math.abs(pct) < 0.005) return move;
  const text = up ? `「${c.name}」獲利大突破，投資人搶著買` : `「${c.name}」好一陣子沒有新突破，投資人失望`;
  g.event('leap', up ? 'up' : 'down', text, c, { move: pct, impact: [{ text: `股價 ${signedPct(pct)}`, tone: up ? 'up' : 'down' }] });
  g.notice(c.ownerId!, `${text}，股價 ${signedPct(pct)}`, up ? 'up' : 'down', { tab: 'company', firm: c.id });
  return move;
}
