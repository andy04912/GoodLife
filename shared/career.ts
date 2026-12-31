// 人才網：談薪水、合約、忠誠度、公司形象與工時。前後端共用的數值與公式。
import { DAY, HOUR, talentValue, type Staffing } from './economy.ts';
import { basePay, skillSum, talentById, type Bonus, type Member, type Rarity } from './talents.ts';

export const CAREER = {
  value: { R: 0.35, SR: 0.45, SSR: 0.65 } as Record<Rarity, number>, // 人才期待拿到「他幫公司多賺的錢」的幾成；越稀有的越貴。改了之後，既有人才讀檔時會照漲幅調薪（pros.ts 的 reprice）
  low: { R: 0.6, SR: 0.8, SSR: 1 } as Record<Rarity, number>, // 公開搶人時，最低要開到行情的幾成
  star: 0.15, // 每多一星，行情多多少
  mood: [1, 1.35], // 直接談時，開價是行情的幾倍，每個人不一樣
  walk: 0.85, // 主動應徵的人開的價錢打幾折
  haggle: 0.6, // 直接談時，最低可以殺到開價的幾成
  same: 5, // 同一位玩家最多有幾位一樣的人才，所有公司加起來
  most: { R: 15, SR: 10, SSR: Infinity } as Record<Rarity, number>, // 只有一間公司時，同一位玩家各種稀有度總共最多幾位；傳說不限。實際上限用 mostOf 算
  more: { R: 5, SR: 3, SSR: 0 } as Record<Rarity, number>, // 每多一間公司，總共可以多幾位；所有公司共用，放哪間由玩家決定（使用者 2026-12-31：「不能是兩倍，要讓他決定員工怎麼分配」）
  hunting: 14, // 隨時至少有幾位稀有人才在找工作（使用者 2026-12-29：7 → 10；2026-12-30 稀有從 12 種變 30 種，跟著 10 → 14，才不會找不到想要的）
  earners: 4, // 其中至少有幾位的專長是全公司營收
  tries: 3, // 殺價失敗幾次就不想再跟你談
  huntMs: 6 * HOUR, // 史詩和傳說找工作時，公開搶人多久
  poachMs: 8 * HOUR, // 挖別人的員工時，對方有多久可以加薪留人
  lateMs: 10 * 60_000, // 最後這段時間有人出價，就再延長這麼久
  holdMs: HOUR, // 做決定前這段時間不能放棄出價，免得有人喊高價嚇跑別人，最後一刻才收手
  dropMs: DAY, // 放棄之後，多久內不能再對同一個人出價
  eyeMs: 6 * HOUR, // 主動應徵的人等你多久
  restMs: DAY, // 離職後休息多久
  idleMs: DAY, // 簽了卻沒上班，多久後離開
  settleMs: 12 * HOUR, // 剛到職、或有人來挖但留下來之後，多久不會被挖角、強制收買、挑撥
  victimMs: 4 * HOUR, // 同一位玩家多久內最多被「挖角」走一位，強制收買不受限（使用者 2026-12-31：12 → 4 小時）
  raise: 1.1, // 挖角至少要比現在的薪水高多少
  signing: { R: 24, SR: 36, SSR: 72 } as Record<Rarity, number>, // 簽約金：幾小時的薪水
  poachFee: 24, // 挖角的簽約金再加上他幾小時幫你多賺的錢
  locks: 2, // 可以鎖定幾位不給挖
  guard: 0.8, guardBase: 2, // 自動留人：最多加到他每小時幫公司多賺的八成，至少底薪兩倍；要比 value 高，不然連行情都加不到
  termMs: 7 * DAY, longMs: 14 * DAY, longFee: 48, // 一般合約、長約；簽長約要先付幾小時薪水
  start: { ask: 70, walk: 82, won: 65, poach: 55, moved: 45, buyout: [15, 50] }, // 剛來時的忠誠度
  drift: 0.04, // 忠誠度每小時往目標靠近多少
  quitAt: 25, breakAt: 10, // 忠誠度低於 quitAt 又沒有合約就可能離職；低於 breakAt 連合約都不管了
  openAt: 40, // 低於這個忠誠度，合約綁不住人，別人可以直接挖
  renewAt: 45, // 合約到期時，忠誠度夠高就自動續約
  remindMs: DAY, // 忠誠度不夠自動續約的人，合約到期前多久提醒老闆
  quitMs: 12 * HOUR, // 提離職後，老闆有多久可以慰留
  quitHours: 10, // 平均多少小時會提離職
  stir: { hours: 24, min: 1500, hit: [14, 24], caught: 0.35 }, // 挑撥：花費、忠誠度掉多少、被抓機率。不限次數（使用者 2026-12-30：「不限制。有錢就挑」），被抓到才扣自己公司的形象（FAME.stir）
  again: { ms: DAY, fee: 1.5, pay: 1.2 }, // 強制收買沒有次數限制，但越搶越貴（使用者 2026-12-30）：同一間公司 ms 內每被收買過一位，下一位的費用、薪水再乘這個倍數
  buyout: 2, // 買斷：一般簽約金的幾倍，另外付清剩下的合約
  amends: 0.7, // 強制收買的違約金，幾成付給原公司（使用者 2027-01-01：「70%」），其餘消失
  amendsPay: 2, // 算付給原公司的錢時，薪水最多算到行情的幾倍；不然朋友先把薪水調到天價再來收買，一次就能把整間公司的錢搬走
  adHours: 8, adMin: 2000, adGain: 12, // 形象廣告：花費是幾小時的獲利、加多少形象
  xp: [0, 24, 96, 264, 600], // 累積上班幾小時升到 1～5 星
  study: { hours: 12, cost: 8, min: 500 }, // 進修：等於上班幾小時、花費是他幾小時的薪水加貢獻；一天一次
};
/** 員工獎金：用滑桿選一天薪水的 1～100%，效果照比例。沒有冷卻，加到 100 為止（使用者 2026-12-30：「都要無限制，有錢就是一直發一直賺名聲」）。one、all：發滿 100% 時加多少，之後會慢慢退掉；lastMs：想離職機率變低的效果維持多久。 */
export const BONUS = {
  hours: 24, lastMs: 3 * DAY,
  one: { loy: 20, calm: 1 }, // 單獨發：人才加忠誠；一般員工沒有忠誠度，改成 lastMs 內比較不會想離職，不影響公司形象
  all: { loy: 10, calm: 0.5, brand: 10 }, // 全公司發：每個人的效果是單獨發的一半，再加公司形象
};
/** 全部加薪：一次最少、最多加幾成（%）；pay 是每小時薪水最高多少。加了就不能減，所以最多一次加一倍。 */
export const RAISE = { min: 1, max: 100, pay: 1e5 };
/** 加 pct% 之後的薪水；已經到最高薪水就不變。 */
export const raisedPay = (pay: number, pct: number) => Math.max(pay, Math.min(RAISE.pay, Math.round(pay * (100 + pct)) / 100));
/** 加薪馬上多多少忠誠：照加了幾成算，一次最多 25。分很多次小幅加，合起來不會比一次加到同樣薪水多（25 以內）。 */
export const raiseLoyalty = (from: number, to: number) => Math.min(25, 50 * (to / from - 1));
export const bonusCost = (perHour: number, pct: number) => Math.max(1, Math.round((perHour * BONUS.hours * pct) / 100));
/** 獎金現在讓一般員工想離職的機率少幾成；過期就是 0。 */
export const calmNow = (b: Bonus | undefined, now: number) => (b && now - (b.from ?? b.at) < BONUS.lastMs ? b.calm : 0);
/** 全公司再發一次：比上次少的話，維持上次的效果和到期時間，免得愈發愈差，也不能用 1% 一直延長。 */
export const calmAgain = (b: Bonus | undefined, calm: number, now: number): Bonus => (b && calmNow(b, now) > calm ? { at: now, calm: b.calm, from: b.from ?? b.at } : { at: now, calm });
/** 加多少分；now 是現在的分數，加到 100 為止。
 *  玩家輸入的金額不是整數百分比時一律捨去，免得專挑剛好進位的小金額一直發。 */
export const bonusGain = (full: number, pct: number, now: number) => (Number.isInteger(pct) ? Math.round : (x: number) => Math.floor(x + 1e-9))(Math.min((full * pct) / 100, 100 - now) * 10) / 10;
/** 自請離職：工時正常也會有人想走。程度 0 有點想走、1 很想走（加薪留得住）、2 心意已決（留不住）。 */
export type Leaning = 0 | 1 | 2;
export const LEAVE = {
  names: ['有點想走', '很想走', '心意已決'],
  staff: 0.02, // 一般員工每人每天想離職的機率（不累、標準薪水、形象普通時）；人越多增加得越慢
  pro: 0.025, // 人才因為個人因素想離職的機率（每人每天）
  calm: 80, // 人才忠誠度到這裡，就不會因為個人因素想離職
  waitMs: 12 * HOUR, // 給老闆多久決定
  up: [0.25, 0.6], // 留一般員工要加幾成薪水
  ask: [1.1, 1.3], // 留人才要加到現在薪水的幾倍
  awayMs: 3 * DAY, // 老闆超過這麼久沒上線，不再有新的人想走
};
/** 人才每天因為個人因素想離職的機率：忠誠度越高越少，到 LEAVE.calm 就完全不會。照畫面上的整數算，才不會寫著 80 還走。 */
export const proItch = (loy: number) => (Math.round(loy) >= LEAVE.calm ? 0 : LEAVE.pro * (1.6 - loy / 80));
/** 一般員工想離職的機率倍數：累、薪水低、形象差都會提高。 */
export const restless = (c: { tired: number; brand: number; wage: number }) => (1 + Math.max(0, c.tired - 25) / 18) * [1.3, 0.8, 0.5][c.wage]! * (1.35 - c.brand / 140);

/** 工時：做越多賺越多，但會累；累過頭加成就沒了，人也想走。 */
export const HOURS: { name: string; boost: number; tired: number; about: string }[] = [
  { name: '準時下班', boost: -0.05, tired: 0, about: '恢復最快，形象加分' },
  { name: '正常', boost: 0, tired: 20, about: '長期最穩' },
  { name: '加班', boost: 0.15, tired: 70, about: '衝一下可以，久了會累' },
  { name: '爆肝', boost: 0.3, tired: 100, about: '短時間衝刺用' },
];
export type Hours = 0 | 1 | 2 | 3;
/** 疲勞最後會停在哪裡。 */
export const tiredGoal = (c: Pick<Staffing, 'team'> & { hours: Hours }) => Math.max(0, HOURS[c.hours]!.tired - skillSum(c.team, 'tired'));
/** 疲勞超過 50 之後，加班的效果越來越差，到 100 就完全沒有。 */
export const overtime = (h: Hours, tired: number) => { const { boost } = HOURS[h]!; return boost > 0 ? Math.round(boost * (1 - Math.min(1, Math.max(0, tired - 50) / 50)) * 100) / 100 : boost; };

/** 發生這些事時，公司形象馬上加減多少，之後慢慢回到平常的水準。 */
export const FAME = { adUp: 4, adDown: -6, caught: -8, audit: -8, betray: -10, buyout: -5, stir: -6, quit: -2 };

/** 公司要先做到這些，史詩和傳說才願意談。care：最在意形象、工時或薪水的人，那一項要求更高。 */
export const NEEDS: Record<Rarity, { listed: boolean; floors: number; brand: number; tired: number; care: { brand: number; tired: number; pay: number } } | null> = {
  R: null,
  SR: { listed: false, floors: 3, brand: 45, tired: 75, care: { brand: 55, tired: 60, pay: 1 } },
  SSR: { listed: true, floors: 7, brand: 65, tired: 50, care: { brand: 75, tired: 35, pay: 1.3 } },
};

/** 每位人才最在意的事；沒寫的都最在意薪水。 */
const CARE: Record<string, 'brand' | 'rest'> = {
  jobs: 'brand', curie: 'brand', liubei: 'brand', shakespeare: 'brand', beethoven: 'brand', nightingale: 'brand', operator: 'brand', connector: 'brand', designer: 'brand', meme: 'brand', gossip: 'brand',
  guanyu: 'brand', confucius: 'brand', publicist: 'brand', spokesman: 'brand', lecturer: 'brand', complaint: 'brand', slogan: 'brand', senior: 'brand', hawker: 'brand', mediator: 'brand',
  einstein: 'rest', newton: 'rest', vangogh: 'rest', cat: 'rest', night: 'rest', ontime: 'rest', retired: 'rest', monk: 'rest', chair: 'rest',
  huatuo: 'rest', saiweng: 'rest', cheer: 'rest', architect: 'rest', supporter: 'rest', lunch: 'rest', intern: 'rest', saver: 'rest', scheduler: 'rest',
};
/** 有 firms 間公司的玩家，這種稀有度的人才總共最多幾位，所有公司和在家等座位的加起來。 */
export const mostOf = (rarity: Rarity, firms: number) => CAREER.most[rarity] + CAREER.more[rarity] * Math.max(0, firms - 1);
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
export type Care = 'pay' | 'brand' | 'rest';
export const careOf = (id: string): Care => CARE[id] ?? 'pay';
/** 滿分 100 分怎麼分給薪水、公司形象與工時。 */
export const CARES: Record<Care, { name: string; pay: number; brand: number; rest: number }> = { pay: { name: '薪水', pay: 60, brand: 25, rest: 15 }, brand: { name: '公司形象', pay: 35, brand: 50, rest: 15 }, rest: { name: '不要太累', pay: 35, brand: 25, rest: 40 } };
export const FULL = { pay: 1.8, brand: 90 }; // 薪水到行情的幾倍、形象到多少就拿滿分
export const DOG_SCORE = 12; // 小公司有夢最美：黑馬加成乘上這個數，加進分數
type Part = { got: number; max: number };
/** 他給一份條件打幾分，拆成三項；ratio：薪水是行情的幾倍。 */
export function offerParts(id: string, ratio: number, brand: number, tired: number): Record<Care, Part> {
  const w = CARES[careOf(id)], part = (max: number, x: number): Part => ({ max, got: Math.round(max * clamp(x, 0, 1)) });
  return { pay: part(w.pay, ratio / FULL.pay), brand: part(w.brand, brand / FULL.brand), rest: part(w.rest, (100 - tired) / 100) };
}
export const offerScore = (id: string, ratio: number, brand: number, tired: number) => { const p = offerParts(id, ratio, brand, tired); return p.pay.got + p.brand.got + p.rest.got; };
/** 其他條件不變，薪水要開到多少才會超過 target 分；怎麼加都不夠時回傳 null。extra：黑馬多拿的分數。 */
export function payToBeat(id: string, fair: number, brand: number, tired: number, extra: number, target: number): number | null {
  const p = offerParts(id, 0, brand, tired), want = target + 1 - p.brand.got - p.rest.got - extra;
  if (want > p.pay.max) return null;
  return Math.max(0.1, Math.ceil((((want - 0.5) / p.pay.max) * FULL.pay * fair + 1e-6) * 10) / 10);
}
export interface Want { key: 'listed' | 'floors' | 'brand' | 'tired'; text: string; now: string; ok: boolean; how: string }
/** 這間公司達到他的要求了嗎？一條一條列出來。 */
export function wantsOf(id: string, c: { floors: number; brand: number; tired: number; listed: boolean }): Want[] {
  const n = NEEDS[talentById.get(id)!.rarity], care = careOf(id);
  if (!n) return [];
  const brand = care === 'brand' ? n.care.brand : n.brand, tired = care === 'rest' ? n.care.tired : n.tired;
  return [
    ...(n.listed ? [{ key: 'listed' as const, text: '上市公司', now: c.listed ? '已上市' : '還沒上市', ok: c.listed, how: '大樓蓋到 4 層就能上市' }] : []),
    { key: 'floors', text: `大樓 ${n.floors} 層以上`, now: `${c.floors} 層`, ok: c.floors >= n.floors, how: `再加蓋 ${n.floors - c.floors} 層` },
    { key: 'brand', text: `公司形象 ${brand} 以上`, now: `${Math.floor(c.brand)}`, ok: c.brand >= brand, how: '提高薪資水準、多請行銷部，打形象廣告，或全公司發獎金' },
    { key: 'tired', text: `員工疲勞 ${tired} 以下`, now: `${Math.ceil(c.tired)}`, ok: c.tired <= tired, how: '工時改成「正常」或「準時下班」' },
  ];
}
export const wantsMet = (id: string, c: { floors: number; brand: number; tired: number; listed: boolean }) => wantsOf(id, c).every((x) => x.ok);
/** 公開搶人最低要開到行情的幾倍。 */
export const lowRatio = (id: string) => { const { rarity } = talentById.get(id)!; return careOf(id) === 'pay' ? Math.max(CAREER.low[rarity], NEEDS[rarity]?.care.pay ?? 0) : CAREER.low[rarity]; };
/** 他給現在的公司打幾分：條件加上感情。 */
export const stayScore = (id: string, ratio: number, brand: number, tired: number, loy: number) => offerScore(id, ratio, brand, tired) + Math.round((loy - 50) * 0.4);
export const starOf = (xp: number) => CAREER.xp.filter((x) => xp >= x).length;

const tenth = (x: number) => Math.round(x * 10) / 10;
/** 行情（value：他幫這間公司多賺多少，已經算過就傳進來）：底薪和「他幫公司多賺的幾成」取高的。公司越大，行情越高。 */
export const fairPay = (c: Staffing | null, m: Member, value?: number, share = CAREER.value) => tenth(Math.max(basePay(m.id) * (1 + CAREER.star * (Math.max(1, m.star) - 1)), c ? (value ?? talentValue(c, { ...m, star: Math.max(1, m.star) })) * share[talentById.get(m.id)!.rarity] : 0));
/** 期望薪水：公司形象好可以少付，形象差要多付。 */
export const askPay = (fair: number, mood: number, brand: number, walk: boolean) => tenth(fair * mood * (1.25 - brand / 200) * (walk ? CAREER.walk : 1));
/** 殺價成功的機率；照他開的條件一定成。 */
export const dealChance = (pay: number, ask: number, brand: number) => (pay >= ask ? 1 : pay < ask * CAREER.haggle - 1e-9 ? 0 : clamp(1 - (1 - pay / ask) * (2.4 - brand / 100), 0.05, 0.95));
/** 忠誠度最後會停在哪裡。extra：同公司人才的專長多加多少。 */
export const loyaltyGoal = (pay: number, fair: number, brand: number, tired: number, extra: number) => Math.round(clamp(55 + extra + clamp(60 * (pay / Math.max(0.1, fair) - 1), -40, 25) + (brand - 50) * 0.3 - Math.max(0, tired - 30) * 0.6, 0, 100));
/** 公司形象最後會停在哪裡，逐項列出來。 */
export const brandParts = (c: Staffing & { listed: boolean; tired: number }): { name: string; v: number }[] => [
  { name: '基本', v: 48 }, { name: '薪資水準', v: [0, 10, 18][c.wage]! }, { name: '上市公司', v: c.listed ? 6 : 0 }, { name: '大樓', v: Math.min(10, c.floors) },
  { name: '行銷部', v: Math.round(Math.min(14, c.dept.mkt.n * 1.5 * (1 + 0.2 * (c.dept.mkt.lv - 1)))) }, { name: '人才專長', v: Math.round(skillSum(c.team, 'brand')) }, { name: '員工太累', v: -Math.round(Math.max(0, c.tired - 25) * 0.4) },
].filter((x) => x.v);
export const brandGoal = (c: Staffing & { listed: boolean; tired: number }) => clamp(brandParts(c).reduce((n, x) => n + x.v, 0), 0, 100);
/** 平均一天有幾個人主動來應徵。 */
export const walkRate = (brand: number) => 0.2 + 2.4 * (brand / 100) ** 2;
export const brandWord = (x: number, b = Math.round(x)) => (b >= 80 ? '夢幻企業' : b >= 65 ? '口碑很好' : b >= 45 ? '普通' : b >= 28 ? '名聲不好' : '血汗工廠');
export const loyaltyWord = (x: number, n = Math.round(x)) => (n >= 75 ? '死忠' : n >= 55 ? '穩定' : n >= CAREER.openAt ? '普通' : n >= CAREER.quitAt ? '不滿' : '想走');
/** 簽約金：找工作中的人只算薪水，越稀有的要先付越多；挖角再加上他能幫你多賺的錢。 */
export const signingOf = (id: string, pay: number, value = 0) => Math.round(pay * CAREER.signing[talentById.get(id)!.rarity] + value * CAREER.poachFee);
/** 買斷合約：一般簽約金加倍，再付清剩下的合約。 */
export const buyoutFee = (signing: number, pay: number, leftMs: number) => Math.round(signing * CAREER.buyout + pay * (Math.max(0, leftMs) / HOUR));
export const stirFee = (pay: number, value: number) => Math.max(CAREER.stir.min, Math.round((pay + value) * CAREER.stir.hours));
