// 人才網：談薪水、合約、忠誠度、公司形象與工時。前後端共用的數值與公式。
import { DAY, HOUR, talentValue, type Staffing } from './economy.ts';
import { basePay } from './talents.ts';

export const CAREER = {
  leadMs: 2 * DAY, // 一份履歷保留多久
  value: 0.2, // 人才期待拿到「他幫公司多賺的錢」的幾成
  star: 0.15, // 每多一星，行情多多少
  mood: [1, 1.35], // 期望薪水是行情的幾倍，每個人不一樣
  walk: 0.85, // 主動應徵的人開的價錢打幾折
  low: 0.6, // 最低可以殺到期望薪水的幾成
  tries: 3, // 殺價失敗幾次就走人
  termMs: 7 * DAY, longMs: 14 * DAY, longFee: 48, // 一般合約、長約；簽長約要先付幾小時薪水
  start: { ask: 70, walk: 82, poach: 55, moved: 45, buyout: [15, 50] }, // 剛來時的忠誠度
  drift: 0.04, // 忠誠度每小時往目標靠近多少
  quitAt: 25, breakAt: 10, // 忠誠度低於 quitAt 又沒有合約就可能離職；低於 breakAt 連合約都不管了
  openAt: 40, // 低於這個忠誠度，合約綁不住人，別人可以直接挖
  renewAt: 45, // 合約到期時，忠誠度夠高就自動續約
  quitMs: 12 * HOUR, // 提離職後，老闆有多久可以慰留
  quitHours: 10, // 平均多少小時會提離職
  stir: { hours: 24, min: 1500, hit: [14, 24], caught: 0.35, perDay: 2 }, // 挑撥：花費、忠誠度掉多少、被抓機率
  buyout: 2, // 買斷：一般簽約金的幾倍，另外付清剩下的合約
  walkins: 3, // 最多同時有幾位主動應徵
  adHours: 8, adMin: 2000, adGain: 12, // 形象廣告：花費是幾小時的獲利、加多少形象
};
/** 工時：做越多賺越多，但會累；累過頭加成就沒了，人也想走。 */
export const HOURS: { name: string; boost: number; tired: number; about: string }[] = [
  { name: '準時下班', boost: -0.05, tired: 0, about: '恢復最快，形象加分' },
  { name: '正常', boost: 0, tired: 20, about: '長期最穩' },
  { name: '加班', boost: 0.15, tired: 70, about: '衝一下可以，久了會累' },
  { name: '爆肝', boost: 0.3, tired: 100, about: '短時間衝刺用' },
];
export type Hours = 0 | 1 | 2 | 3;
/** 疲勞超過 50 之後，加班的效果越來越差，到 100 就完全沒有。 */
export const overtime = (h: Hours, tired: number) => { const { boost } = HOURS[h]!; return boost > 0 ? Math.round(boost * (1 - Math.min(1, Math.max(0, tired - 50) / 50)) * 100) / 100 : boost; };

/** 發生這些事時，公司形象馬上加減多少，之後慢慢回到平常的水準。 */
export const FAME = { adUp: 4, adDown: -6, caught: -8, audit: -8, betray: -10, buyout: -5, stir: -6, quit: -2 };

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x)), tenth = (x: number) => Math.round(x * 10) / 10;
/** 行情：底薪和「他幫公司多賺的幾成」取高的。公司越大，行情越高。 */
export const fairPay = (c: Staffing | null, id: string, star: number) => tenth(Math.max(basePay(id) * (1 + CAREER.star * (Math.max(1, star) - 1)), c ? talentValue(c, id, Math.max(1, star)) * CAREER.value : 0));
/** 期望薪水：公司形象好可以少付，形象差要多付。 */
export const askPay = (fair: number, mood: number, brand: number, walk: boolean) => tenth(fair * mood * (1.25 - brand / 200) * (walk ? CAREER.walk : 1));
/** 殺價成功的機率；照他開的條件一定成。 */
export const dealChance = (pay: number, ask: number, brand: number) => (pay >= ask ? 1 : pay < ask * CAREER.low - 1e-9 ? 0 : clamp(1 - (1 - pay / ask) * (2.4 - brand / 100), 0.05, 0.95));
/** 忠誠度最後會停在哪裡。 */
export const loyaltyGoal = (pay: number, fair: number, brand: number, tired: number) => Math.round(clamp(55 + clamp(60 * (pay / Math.max(0.1, fair) - 1), -40, 25) + (brand - 50) * 0.3 - Math.max(0, tired - 30) * 0.6, 0, 100));
/** 公司形象最後會停在哪裡，逐項列出來。 */
export const brandParts = (c: Staffing & { listed: boolean; tired: number }): { name: string; v: number }[] => [
  { name: '基本', v: 48 }, { name: '薪資水準', v: [0, 10, 18][c.wage]! }, { name: '上市公司', v: c.listed ? 6 : 0 }, { name: '大樓', v: Math.min(10, c.floors) },
  { name: '行銷部', v: Math.round(Math.min(14, c.dept.mkt.n * 1.5 * (1 + 0.2 * (c.dept.mkt.lv - 1)))) }, { name: '員工太累', v: -Math.round(Math.max(0, c.tired - 25) * 0.4) },
].filter((x) => x.v);
export const brandGoal = (c: Staffing & { listed: boolean; tired: number }) => clamp(brandParts(c).reduce((n, x) => n + x.v, 0), 0, 100);
/** 平均一天有幾個人主動來應徵。 */
export const walkRate = (brand: number) => 0.2 + 2.4 * (brand / 100) ** 2;
export const brandWord = (x: number, b = Math.round(x)) => (b >= 80 ? '夢幻企業' : b >= 65 ? '口碑很好' : b >= 45 ? '普通' : b >= 28 ? '名聲不好' : '血汗工廠');
export const loyaltyWord = (x: number, n = Math.round(x)) => (n >= 75 ? '死忠' : n >= 55 ? '穩定' : n >= CAREER.openAt ? '普通' : n >= CAREER.quitAt ? '不滿' : '想走');
/** 買斷合約：一般簽約金加倍，再付清剩下的合約。 */
export const buyoutFee = (signing: number, pay: number, leftMs: number) => Math.round(signing * CAREER.buyout + pay * (Math.max(0, leftMs) / HOUR));
export const stirFee = (pay: number, value: number) => Math.max(CAREER.stir.min, Math.round((pay + value) * CAREER.stir.hours));
