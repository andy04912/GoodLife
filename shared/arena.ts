// 對抗玩法的數值與純計算公式，前後端共用。規則說明在 docs/大亂鬥設計.md。
import { DAY, HOUR, SYNERGY, type IndustryId } from './economy.ts';

export const ARENA = {
  rookieMs: 3 * DAY, // 新帳號多久內不會被攻擊、也不能攻擊
  rebirthMs: 3 * DAY, // 倒閉後的保護期
  listedMs: DAY, // 上市後的保護期
};

/** 銀行。比例都是欠款占公司價值。 */
export const BANK = {
  limit: { private: 0.3, listed: 0.5 }, // 最多借到公司價值的幾成
  daily: { private: 0.06, listed: 0.04 }, // 每天利率
  callAt: 0.75, // 超過就催收
  safeAt: 0.6, // 還到這個比例才解除催收
  callMs: DAY,
  min: 1000,
};

/** 第 N 間公司的名額費（個人現金）；自己開或買別人的都一樣。 */
export const SLOTS = [0, 80_000, 250_000, 600_000, 1_500_000];
export const SLOT_FLOORS = 4; // 要先有一間蓋到幾層，才能有第二間
export const GROUP = { cost: 50_000, same: 0.06, other: 0.03, cap: 0.3 };
/** 集團裡兩間公司的加成；對方太小會打折，空殼公司沒有用。 */
export const synergyOf = (a: IndustryId, b: IndustryId) => (a === b ? GROUP.same : SYNERGY.find((x) => x.pair.includes(a) && x.pair.includes(b))?.bonus ?? GROUP.other);

/** 買賣公司與經營權。 */
export const DEAL = {
  listedMs: 7 * DAY, // 上市滿幾天才能賣
  tax: 0.05,
  fund: 0.75, // 創投收購價
  lockMs: 3 * DAY, // 成交後多久不能再轉手
  holdMin: 0.05, // 挑戰經營權要持有多少股份
  launchFee: 0.02, // 發動挑戰的宣傳費，占市值
  battleMs: DAY,
  restMs: DAY, // 一場打完後休息多久
  loserMs: 7 * DAY, // 輸掉的挑戰者多久不能再挑戰同一家
  retailBase: 0.02, // 散戶的基本盤，占市值；宣傳費要跟這個比
};

export type AdId = 'whisper' | 'front' | 'blitz';
/** 買新聞的三種方案；hit 是股價影響範圍。 */
export const ADS: Record<AdId, { name: string; rate: number; min: number; hit: [number, number]; caught: number; buff: number }> = {
  whisper: { name: '小道消息', rate: 0.01, min: 2000, hit: [0.03, 0.05], caught: 0.1, buff: 0 },
  front: { name: '報紙頭版', rate: 0.025, min: 5000, hit: [0.07, 0.1], caught: 0.2, buff: 0 },
  blitz: { name: '全台連播', rate: 0.05, min: 10_000, hit: [0.13, 0.18], caught: 0.35, buff: 0.08 },
};
export const AD_IDS = Object.keys(ADS) as AdId[];
export const MEDIA = {
  windowMs: 12 * HOUR, // 聯手的時間範圍
  allyBonus: 0.35, // 每多一位不同的買家，效果加多少
  allyMax: 2,
  repeat: 0.7, // 同一人重複買，效果打幾折
  capMs: DAY, down: 0.35, up: 0.15, npc: 0.12, // 24 小時內買來的漲跌上限
  buffMs: 12 * HOUR,
  noTradeMs: DAY, // 買了新聞的人多久不能買賣那檔股票
  rebound: 1.2, // 被抓包時目標反彈的倍數
  shame: 0.08, // 被抓包時自己公司跌多少
  detective: 0.01, detectiveMin: 1000, reveal: 0.6,
};
/** 以小博大：打比自己大的公司更有效，打小的比較弱。 */
export const upset = (mine: number, target: number) => Math.min(1.5, Math.max(0.7, (target / Math.max(1, mine)) ** 0.2));

export type PartyId = 'chill' | 'grind';
export const PARTIES: Record<PartyId, { name: string; slogan: string; perks: string[] }> = {
  chill: { name: '躺著賺黨', slogan: '能躺著賺，就不要站著賺。', perks: ['離線多累積 4 小時', '貸款利率打 75 折'] },
  grind: { name: '衝衝衝黨', slogan: '先衝再說，方向之後再決定。', perks: ['全城營收 +6%', '加蓋快 20%'] },
};
export const GOV = {
  offline: 4 * HOUR, loan: 0.75, revenue: 0.06, build: 0.2,
  donateMin: 1000, sway: 0.15, // 一個人最多影響民調多少
  underdogWin: 1.5, // 捐在野黨又選贏，人情幾倍
  lateMs: DAY, // 選前多久捐的不加倍
  keep: 0.5, // 每次選舉後人情留下幾成
  audit: 3, shield: 2, contract: 3, bailout: 4, // 花費的人情
  auditWin: 0.6, auditDirty: 0.3, auditHours: 6, auditCap: 0.05, auditHit: 0.06, auditBuff: 0.1, buffMs: 12 * HOUR, auditMax: 2,
  shieldMs: 2 * DAY, contractPct: 0.2,
  bailoutCut: 0.2, bailoutRestMs: 7 * DAY,
};
/** 本週累計獻金換人情；拆成很多筆不會比較多。 */
export const favorOf = (total: number) => Math.sqrt(Math.max(0, total) / 1000);

export const PACT = { bonus: 0.04, synergy: 0.5, max: 3, warmMs: DAY, idleMs: 7 * DAY, betray: 0.08, betrayMs: DAY, offerMs: 2 * DAY };

/** 黑馬：總資產低於全城平均的幾成，營收加多少。 */
export const DOG: [number, number][] = [[0.1, 0.5], [0.25, 0.3], [0.5, 0.15]];
export const dogBonus = (mine: number, average: number) => DOG.find(([below]) => mine < average * below)?.[1] ?? 0;
export const DOG_WIN = 1.5; // 黑馬賭贏時多拿幾倍

/** 挖角。 */
export const POACH = {
  raise: 1.25, // 出價至少是現在薪水的幾倍
  answerMs: 12 * HOUR,
  signing: 24, // 簽約金＝新薪水 × 幾小時，付給人才
  settleMs: DAY, // 剛換公司多久不會再被挖
  guard: 2, // 預設自動加薪到原本的幾倍
  spread: { R: 3, SR: 6, SSR: 0 }, // 每幾位玩家多一位分身；0＝永遠只有一位
};
export const copiesOf = (rarity: 'R' | 'SR' | 'SSR', players: number) => 1 + (POACH.spread[rarity] ? Math.floor(Math.max(0, players - 1) / POACH.spread[rarity]) : 0);
