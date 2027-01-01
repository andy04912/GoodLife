// 數值設定與純計算公式，前後端共用。所有平衡調整都集中在這個檔案。

import { basePay, skillSum, talentById, talentPower, type Member, type Person } from './talents.ts';

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const TAIPEI = 8 * HOUR;

export const CFG = {
  startCash: 100_000,
  payout: 0.3, // 獲利發給股東的比例，其餘留在公司
  fee: 0.003,
  slip: 0.6, // 滑價＝slip × 成交股數／流通股數
  maxSlip: 0.03, // 使用者 2026-12-29：8% 太重，最多扣 3%
  holdCap: 0.4, // 單一玩家最多持有流通股的比例
  peDays: 14, // 合理市值＝日獲利 × peDays
  bigPrice: 1000, // 使用者 2026-12-31：「超過一千的股票就有」。玩家公司股價超過這麼多才會越來越難漲、蓋樓升級變貴、抉擇賭注變小；以下完全照舊
  bigPower: 0.6, // 超過 bigPrice 後，本來該漲到 x 倍的只漲到 x 的幾次方倍
  bigEaseMs: 14 * DAY, // 上線時已經超過的公司，花多久慢慢過渡
  ipoShares: 10_000, // 上市時總股數最多這麼多；不然養大了再上市，股數很多、股價很低，永遠到不了 bigPrice
  salesRate: 34, // 每位業務每小時帶來的營收
  rdBoost: 0.07, // 每點研發戰力提高的營收比例
  help: { R: 0.25, SR: 0.35, SSR: 0.6 }, // 行銷、財務、人資的人才也會帶進營收，戰力打幾折算
  helpRd: 0.1, // 研發的人才另外還會放大營收，所以折扣比較多
  offlineH: 12, // 離線最多累積幾小時
  trainBoost: 0.2, // 每升一級，該部門戰力加多少
  trainPay: 0.15, // 每升一級，該部門薪水加多少
  seatsPerFloor: 6,
  moveCost: 0.3, // 調職費用＝招募費用 × moveCost
  payCutMs: 6 * HOUR, // 減薪後士氣低落的時間
  payCutOutput: 0.8,
  idleRate: 0.5, // 離線收入滿了之後，市場只用一半獲利評價
  emaHalfLifeH: 4, // 獲利反映到股價的速度
  priceHalfLifeH: 8, // 股價回到合理價值的速度
  cycleHalfLifeH: 18,
  whimHalfLifeH: 48, // 電腦公司的股價忽冷忽熱，過多久消退一半；幅度是各產業的 whim
  marketVol: 0.015,
  marketSize: 20,
  minNpc: 8, // 電腦公司至少幾家，新手才有安全的投資
  buyoutPremium: 0.05,
  ipoFloors: 4,
  ipoPrice: 50,
  ipoMinPct: 0.1,
  ipoMaxPct: 0.4,
  raiseMinPct: 0.05,
  raiseMaxPct: 0.25,
  raiseCooldownMs: 3 * DAY,
  founderFloor: 0.15, // 低於 50% 就可能被搶走經營權
  orderTtlMs: 7 * DAY,
  maxOrders: 10,
  newsPerHour: 1.7,
  hypeHalfLifeH: 12, // 飆漲與恐慌的情緒消退速度
  surgesPerDay: 3,
  surgeReal: 0.4, // 飆股裡真的有利多的比例
  offerTtlMs: 6 * HOUR, // 突發抉擇的有效時間
  offerGapH: [1, 2.2], // 處理完上一次抉擇後，隔幾小時再來一次
  offerSmall: 0.6, // 抉擇裡小事的比例；小事的賭注是平常的 offerSmallBet 倍
  offerSmallBet: 0.4,
  offerAwayMs: 3 * HOUR, // 離開這麼久的人，等著他的一定是大機會；不然不常上線的人只會變少
  offerTip: 0.1, // 大機會裡，有多少是賣內線情報的
  offerPity: 0.1, // 突發抉擇每連輸一次，下一次的成功率多加多少；賭贏歸零。不算在專長上限裡，加到 100% 為止
  offerMissH: [0.3, 1], // 沒看到就過期的，隔這麼久就再來；不常上線的人一打開遊戲，多半有一個在等
  offerSkip: 24, // 最近出現過的這麼多題先不重複；每種產業都有 30 題大機會、30 題小事，要比 30 少
  debtMs: 24 * HOUR, // 負債多久沒補上就倒閉
  comeback: 30_000, // 東山再起金：全部身家（不只現金）補到這個數
  slipMs: HOUR, // 滑價累計多久內的成交
  crisisMinDays: 3, // 電腦公司財務危機的間隔
  crisisMaxDays: 7,
  crisisDeath: 0.5, // 危機後真的倒閉的機率
  swanMinDays: 4,
  swanMaxDays: 10,
  rankMinMs: 2 * DAY,
  minuteKeepMs: 3 * DAY,
} as const;

/** 做空的數值。押金固定等於股票金額，所以最多賠光押金。改完跑 node scripts/short.ts，看有沒有變成穩賺。 */
export const SHORT = {
  cap: 0.1, // 一個人最多做空流通股的幾成
  total: { npc: 0.3, studio: 0.15 }, // 全部玩家加起來最多幾成。玩家公司比較少，免得先找朋友做空、再買壞消息打它來賺，見 scripts/shortwar.ts
  keep: 0.2, // 押金賠到剩幾成就自動回補
  warn: 0.5, // 賠到剩幾成先通知一次
  daily: 0.01, // 借股票的費用，每天占股票金額多少；公司發的分紅另外付
  heat: 1.1, // 股價超過 24 小時均價的幾倍就借不到股票：漲多了通常會回落，擋住才不會穩賺
  surgeMs: 3 * HOUR, // 飆漲結束後多久才借得到；真漲、炒作都一樣，不會透露是哪一種
  savedMs: DAY, // 撐過財務危機、大反彈之後多久才借得到
} as const;
/** 一張空單。margin：押金；open：賣掉借來的股票拿到的錢（已扣手續費與大量交易費）；paid：付過的借股費用與分紅；at：第一次與最後一次做空的時間。 */
export interface Short { qty: number; margin: number; open: number; paid: number; at: [first: number, last: number]; warned: boolean }
/** 空單現在值多少＝押金＋賣掉的錢−費用−買回來要花的錢，最少是 0。 */
export const shortWorth = (s: Pick<Short, 'qty' | 'margin' | 'open' | 'paid'>, price: number) => Math.max(0, s.margin + s.open - s.paid - s.qty * price);
/** 股價漲到多少會自動回補。 */
export const shortStop = (s: Pick<Short, 'qty' | 'margin' | 'open' | 'paid'>) => Math.max(0, (s.margin * (1 - SHORT.keep) + s.open - s.paid) / s.qty);

/** 槓桿的數值。只有電腦公司能開；押金以外的錢都是跟系統借的。使用者 2026-12-30：「要可以欠債，槓桿就是高風險高報酬」，所以賠超過押金要付，賺錢沒有上限。改完跑 node scripts/lever.ts，看有沒有變成穩賺。 */
export const LEVER = {
  times: [2, 5, 10, 20, 50, 100], // 使用者 2026-12-30：最高 100 倍
  fee: 0.001, // 開倉、平倉各收一次，占股票金額多少
  daily: 0.06, // 借錢的費用，每天占股票金額多少，照持有的時間算。股票放著平均會慢慢漲，太低的話高倍數抱著就穩賺
  lose: 0.9, // 所有槓桿單合計賠到個人資產的幾成，就全部強制平倉。使用者 2026-12-30：「賠到個人資產90%可以吧？不用特別設定」
  part: 3, // 全部押金加起來，最多是個人資產的幾分之一。大事件一口氣反著跳 15% 時，20 倍剛好賠光全部，再多就變成賠的有底、賺的沒底
  founding: 30_000, // 沒上市的公司賣給創投時，估值先扣掉這麼多：公司一開張就有兩三萬的估值
  book: 20, // 全部單子的股票金額，最多是個人資產的幾倍。沒有上限的話，拿很少錢開滿的人一推就倒，同夥可以靠他強制平倉來賺
  wide: 4, // 全部單子的股票金額在個人資產幾倍以內，就不看下面那條。力道一來一回最多讓股價差兩成，4 倍以內怎麼推都賠得起
  crowd: 0.4, // 超過上面那個倍數的單，同一檔同方向全部人加起來最多占流通股的幾成。沒有這兩條，同夥把股價推來推去，賠不起的小號由系統買單，一次就能印出上千萬
  mega: 20, // 大事件倒數中最高幾倍；最多反著跳 15%，押金又最多三分之一，20 倍剛好賠光，倍數再高就變成賠的有底、賺的沒底
  fast: [[1, 0.0225], [3, 0.0375], [10, 0.06]], // 幾分鐘內漲跌超過多少，就先不能開
  tide: 0.012, // 大盤五分鐘內漲跌超過多少，也先不能開
  loud: 0.06, // 快報寫的獲利、產業營收影響有這麼大，就先不能順著消息開
  loudMs: 6 * HOUR, // 多久後才能順著開；股價要好幾個小時才反應完
} as const;
/** 一張槓桿單。dir：1 做多、-1 做空；entry：開倉時的股價，加碼過就是平均；last：最後一次加碼的時間；paid：付過的手續費與借錢費用；fed：費用算到什麼時候。 */
export interface Lever { dir: 1 | -1; times: number; qty: number; margin: number; entry: number; paid: number; at: number; last?: number; fed: number; warned: boolean }
type LeverSum = Pick<Lever, 'dir' | 'qty' | 'margin' | 'entry' | 'paid'>;
/** 加碼：兩張方向、倍數一樣的單合成一張，開倉價照股數平均，賺賠和分開算一樣。 */
export const leverMerge = (a: LeverSum, b: LeverSum) => ({ qty: a.qty + b.qty, margin: a.margin + b.margin, entry: (a.entry * a.qty + b.entry * b.qty) / (a.qty + b.qty), paid: a.paid + b.paid });
/** 照某個股價平倉，扣掉平倉手續費後拿回多少；負的是要再付多少。 */
export const leverWorth = (l: LeverSum, price: number) => l.margin - l.paid + l.dir * l.qty * (price - l.entry) - l.qty * price * LEVER.fee;
/** 股價到多少，拿回的錢會剛好是押金的 k 倍。 */
export const leverAt = (l: LeverSum, k: number) => Math.max(0, (l.margin * k - l.margin + l.paid + l.dir * l.qty * l.entry) / (l.qty * (l.dir - LEVER.fee)));
/** 這張單賠到 loss 就強制平倉的股價；0 是賠不到那麼多。 */
export const leverStop = (l: LeverSum, loss: number) => leverAt(l, 1 - loss / l.margin);
/** 押金、倍數換成股數；不滿一股的不算。 */
export const leverQty = (margin: number, times: number, price: number) => Math.floor((margin * times) / price);

/** 全服大事件裡玩家看得到的數字；機率也公開（使用者 2027-01-01：「要直接揭露出機率，然後不要是固定機率了，要讓大家真的去賭」）。間隔在 server/mega.ts 的 ODDS，不能搬過來：這個檔案會打包進網頁。改完跑 node scripts/mega.ts。 */
export const MEGA = {
  leadMs: 0.5 * HOUR, // 提前多久預告
  odds: [0.2, 0.8], // 上漲的機率最低、最高多少，每次隨機，每 5% 一格
  big: [0.1, 0.12, 0.15], // 機率比較低的那一邊動多少，每次抽一個。最大的 × LEVER.mega 不能超過 LEVER.part，不然會賠的有底、賺的沒底
  showMs: 10 * 60_000, // 揭曉後，結果在跑馬燈上留多久
} as const;
/** 一次大事件的賭局。odds：上漲的機率；rise、fall：漲了、跌了各動幾成，都是正的。 */
export interface MegaOdds { odds: number; rise: number; fall: number }
/** 機率低的那一邊動 big，機率高的那一邊照比例縮小，平均剛好是 0：買漲、買跌長期都不賺不賠。四捨五入到 0.1%，畫面寫多少就是多少；加 1e-6 是讓 3.75% 這種剛好一半的，漲跌都進位。 */
export const megaOdds = (odds: number, big: number): MegaOdds => {
  const small = (p: number) => Math.round(((big * p) / (1 - p)) * 1000 + 1e-6) / 1000;
  return odds <= 0.5 ? { odds, rise: big, fall: small(odds) } : { odds, rise: small(1 - odds), fall: big };
};

export type IndustryId = 'tech' | 'bio' | 'food' | 'show' | 'ship' | 'energy' | 'farm' | 'sport';

export type DeptId = 'sales' | 'rd' | 'mkt' | 'fin' | 'hr';
export const DEPTS: Record<DeptId, { name: string; train: number; about: string }> = {
  sales: { name: '業務部', train: 2500, about: '帶進營收，公司的主力' },
  rd: { name: '研發部', train: 3000, about: '放大業務帶來的營收，人多時最有感' },
  mkt: { name: '行銷部', train: 3000, about: '提高市場評價，股價更高、募資更多' },
  fin: { name: '財務部', train: 2500, about: '每小時少付薪水，募資手續費更低' },
  hr: { name: '人資部', train: 2000, about: '請人和部門升級比較便宜' },
};
export const DEPT_IDS = Object.keys(DEPTS) as DeptId[];

export type Wage = 0 | 1 | 2;
export const WAGES: { name: string; output: number; pay: number }[] = [
  { name: '標準', output: 1, pay: 4 }, // pay：每人每小時薪水
  { name: '優渥', output: 1.15, pay: 10 },
  { name: '頂級', output: 1.3, pay: 18 },
];

export interface Staffing {
  floors: number;
  dept: Record<DeptId, { n: number; lv: number }>; // n：一般員工人數，跟 people 一致
  people: Person[];
  team: Member[]; // 派駐的人才
  wage: Wage;
}

// amp：景氣起伏；vol：每日股價波動；base：長期獲利倍率（起伏大的略高，補償風險）
// pay、grow 只用在電腦公司：獲利拿幾成出來分紅、獲利每天成長多少。變動小的多分紅、少成長；變動大的相反
// whim 也只用在電腦公司：股價平常比公司價值高或低約幾成（對數），長期平均是 0。改完跑 node scripts/invest.ts
export const INDUSTRIES: Record<IndustryId, { name: string; amp: number; vol: number; base: number; pay: number; grow: number; whim: number; trait: string }> = {
  tech: { name: '科技', amp: 0.14, vol: 0.065, base: 1.04, pay: 0.54, grow: -0.001, whim: 0.3, trait: '起伏偏大，長期略高' },
  bio: { name: '生技', amp: 0.2, vol: 0.085, base: 1.08, pay: 0.3, grow: 0.007, whim: 0.35, trait: '大起大落，看準景氣才賺' },
  food: { name: '餐飲', amp: 0.035, vol: 0.018, base: 1.0, pay: 0.71, grow: 0.001, whim: 0.1, trait: '最穩定，適合長期掛機' },
  show: { name: '娛樂', amp: 0.17, vol: 0.075, base: 1.06, pay: 0.38, grow: 0.005, whim: 0.32, trait: '跟著話題走，波動明顯' },
  ship: { name: '航運', amp: 0.12, vol: 0.055, base: 1.03, pay: 0.62, grow: -0.004, whim: 0.25, trait: '循環清楚，中等風險' },
  energy: { name: '能源', amp: 0.055, vol: 0.026, base: 1.01, pay: 0.69, grow: 0.001, whim: 0.12, trait: '偏穩，偶爾有大行情' },
  farm: { name: '農產', amp: 0.12, vol: 0.055, base: 1.03, pay: 0.62, grow: -0.004, whim: 0.25, trait: '看天吃飯，也看阿公心情' },
  sport: { name: '運動', amp: 0.15, vol: 0.06, base: 1.04, pay: 0.55, grow: -0.002, whim: 0.27, trait: '贏球就漲，輸球就跌' },
};
/** 獲利拿幾成出來分紅：玩家公司固定三成，電腦公司看產業。 */
export const payoutOf = (c: { kind: 'npc' | 'studio'; industry: IndustryId }) => (c.kind === 'npc' ? INDUSTRIES[c.industry].pay : CFG.payout);
/** 股價變動分三級，只給程式判斷用；畫面上直接寫每天配多少 %，不貼標籤。 */
export type StockStyle = 'steady' | 'middle' | 'wild';
export const styleOf = (i: IndustryId): StockStyle => (INDUSTRIES[i].vol < 0.05 ? 'steady' : INDUSTRIES[i].vol < 0.07 ? 'middle' : 'wild');
export const INDUSTRY_IDS = Object.keys(INDUSTRIES) as IndustryId[];

/** 相關產業：成立集團後，這兩種公司互相加成比較多。 */
export const SYNERGY: { pair: [IndustryId, IndustryId]; bonus: number; why: string }[] = [
  { pair: ['food', 'farm'], bonus: 0.12, why: '自己種、自己煮、自己誇好吃' },
  { pair: ['tech', 'bio'], bonus: 0.12, why: '運算加速新藥研發' },
  { pair: ['show', 'sport'], bonus: 0.12, why: '轉播、周邊、應援曲一次包辦' },
  { pair: ['ship', 'energy'], bonus: 0.12, why: '加油不用排隊' },
  { pair: ['tech', 'show'], bonus: 0.08, why: '特效與線上播映' },
  { pair: ['bio', 'sport'], bonus: 0.08, why: '痠痛貼布吃到飽' },
  { pair: ['farm', 'ship'], bonus: 0.08, why: '產地直送，真的直送' },
  { pair: ['food', 'energy'], bonus: 0.08, why: '瓦斯自己來' },
];

export const round2 = (n: number) => Math.round(n * 100) / 100;

// ───────── 工作室 ─────────

const soft = (max: number, k: number, power: number) => max * (1 - Math.exp(-k * power));

/** 一般員工人數。 */
export const regulars = (c: Staffing) => DEPT_IDS.reduce((n, d) => n + c.dept[d].n, 0);
/** 占用的座位：一般員工加上派駐的人才。 */
export const headcount = (c: Staffing) => regulars(c) + c.team.length;
export const stars = (c: Staffing, d: DeptId) => c.team.reduce((n, m) => n + (talentById.get(m.id)!.dept === d ? talentPower(m) : 0), 0);
export const cut = (x: number) => Math.max(0.3, 1 - x); // 折扣最多打三折
export const seats = (floors: number) => floors * CFG.seatsPerFloor;
/** 部門戰力：人數 × 等級加成。老闆自己也跑業務，算一個人，不領薪水也不占座位。 */
export const power = (c: Staffing, d: DeptId) => (c.dept[d].n + stars(c, d) + (d === 'sales' ? 1 : 0)) * (1 + CFG.trainBoost * (c.dept[d].lv - 1));

export const marketBoost = (c: Staffing) => soft(0.8, 0.04, power(c, 'mkt')) + skillSum(c.team, 'market');
/** 財務部讓總薪水便宜幾成。 */
export const finDiscount = (c: Staffing) => soft(0.3, 0.06, power(c, 'fin'));
export const underwriteFee = (c: Staffing) => 0.05 * Math.exp(-0.05 * power(c, 'fin'));
export const hrDiscount = (c: Staffing) => soft(0.3, 0.06, power(c, 'hr'));

export const hireCost = (c: Staffing) => Math.round(1200 * 1.13 ** (regulars(c) - 1) * (1 - hrDiscount(c)) * cut(skillSum(c.team, 'hire')));
export const moveCost = (c: Staffing) => Math.round(hireCost(c) * CFG.moveCost);
/** 本來該是 raw 的股價，超過 bigPrice 的部分打折。剛好 bigPrice 時不變，越高折越多，但本來越高的還是越高。 */
export const bigCut = (raw: number) => (raw <= CFG.bigPrice ? raw : CFG.bigPrice * (raw / CFG.bigPrice) ** CFG.bigPower);
/** 加蓋與升級的價錢；size：均價是 bigPrice 的幾倍，沒超過的是 1。 */
export const trainCost = (c: Staffing, d: DeptId, size = 1) => Math.round(size * DEPTS[d].train * 1.95 ** (c.dept[d].lv - 1) * (1 - hrDiscount(c)) * cut(skillSum(c.team, 'train')));
export const floorCost = (floors: number, size = 1) => Math.round(size * 6000 * 1.75 ** (floors - 1));
export const floorTimeMs = (c: Pick<Staffing, 'floors' | 'team'>) => Math.min(24, 0.25 * 2 ** (c.floors - 1)) * HOUR * cut(skillSum(c.team, 'build'));

/** 人才直接帶進營收的戰力：業務部全算，其他部門打折。 */
export const seller = (m: Member) => { const { dept, rarity } = talentById.get(m.id)!; return talentPower(m) * (dept === 'sales' ? 1 : dept === 'rd' ? CFG.helpRd : CFG.help[rarity]); };
/** 每個部門每小時帶進多少營收，加起來就是總營收；cycle 是產業景氣倍率（1＝持平）。 */
export function earnings(c: Staffing, cycle = 1): Record<DeptId, number> {
  const { n, lv } = c.dept.sales, each = (1 + CFG.trainBoost * (lv - 1)) * CFG.salesRate * (1 + skillSum(c.team, 'revenue')) * cycle;
  const by: Record<DeptId, number> = { sales: 0, rd: 0, mkt: 0, fin: 0, hr: 0 };
  for (const m of c.team) by[talentById.get(m.id)!.dept] += seller(m); // 每家公司每次推進都要算好幾次，人才可能有上百位，只走一遍
  for (const d of DEPT_IDS) by[d] *= each;
  by.sales += (n * WAGES[c.wage]!.output + 1) * each; // 薪資水準只影響一般員工；人才照合約、老闆不領薪
  by.rd += DEPT_IDS.reduce((sum, d) => sum + by[d], 0) * CFG.rdBoost * power(c, 'rd'); // 研發放大全公司帶進來的營收
  return by;
}
/** 每小時營收。 */
export const revenue = (c: Staffing, cycle = 1) => { const by = earnings(c, cycle); return DEPT_IDS.reduce((sum, d) => sum + by[d], 0); };
/** 一名一般員工每小時的薪水；部門等級越高、薪資水準越好就越貴。 */
export const personPay = (c: Staffing, d: DeptId) => (1 + CFG.trainPay * (c.dept[d].lv - 1)) * WAGES[c.wage]!.pay;
/** 一位人才每小時的薪水：固定金額，被挖角競價後會變貴。 */
export const talentPay = (m: Member) => m.pay ?? basePay(m.id);
/** 財務部和有「薪水支出減少」技能的人才，讓總薪水打幾折。 */
export const payCut = (c: Staffing) => cut(finDiscount(c) + skillSum(c.team, 'pay'));
/** 全公司每小時薪水支出。 */
export const payroll = (c: Staffing) => (DEPT_IDS.reduce((n, d) => n + c.dept[d].n * personPay(c, d), 0) + c.people.reduce((n, p) => n + (p.up ?? 0), 0) + c.team.reduce((n, m) => n + talentPay(m), 0)) * payCut(c);
/** 每小時獲利，最低為 0；morale 是士氣倍率。 */
export const studioRate = (c: Staffing, cycle = 1, morale = 1) => Math.max(0, revenue(c, cycle) * morale - payroll(c));

/** 除了他以外的人才。同一種人才可以有好幾位，所以認的是「哪一位」；沒有編號或不在這間公司的人，就是全部。 */
export const teamWithout = (team: Member[], pro: number | undefined) => (pro === undefined ? team : team.filter((m) => m.pro !== pro));
/** 這位人才每小時替公司多賺多少（還沒扣他的薪水）。 */
export function talentValue(c: Staffing, m: Member) {
  const rest = teamWithout(c.team, m.pro);
  return Math.max(0, studioRate({ ...c, team: [...rest, { ...m, pay: 0 }] }) - studioRate({ ...c, team: rest }));
}

/** 現在請誰來上班最划算：一位一位挑多賺最多的，薪水比多賺的還高就不請。 */
export function worthHiring(c: Staffing, idle: Member[], free: number, cycle = 1): Member[] {
  const joined: Member[] = [], left = [...idle];
  while (joined.length < free && left.length) {
    const team = [...c.team, ...joined], base = studioRate({ ...c, team }, cycle), gains = left.map((m) => studioRate({ ...c, team: [...team, m] }, cycle) - base), top = Math.max(...gains);
    if (top <= 0) break;
    joined.push(...left.splice(gains.indexOf(top), 1));
  }
  return joined;
}

export const newStaffing = (): Staffing => ({
  floors: 1, wage: 0, people: [{ id: 1, d: 'sales' }], team: [],
  dept: { sales: { n: 1, lv: 1 }, rd: { n: 0, lv: 1 }, mkt: { n: 0, lv: 1 }, fin: { n: 0, lv: 1 }, hr: { n: 0, lv: 1 } },
});

export const slipFor = (qty: number, float: number) => Math.min(CFG.maxSlip, (CFG.slip * qty) / Math.max(1, float));

/**
 * 多空力道：買進、做多、回補把電腦公司的股價往上推，賣出、做空、平掉多單往下推。改完跑 node scripts/force.ts。
 * 不能變成印錢，靠的是這三件事，少一件就會被刷：
 *  1. 每一筆都用「自己從頭推到尾」的平均價成交，不能用推之前的價錢。
 *  2. 股票、做空、槓桿推動的力道一樣大、消退一樣快；不然會有人用推得動的去拉、用推不動的去賣。
 *  3. 消退的是累積的股數，不是漲跌幅。這樣一群人不管怎麼輪流買賣，全部平掉之後，力道賺賠合計一定 ≤ 0。
 */
export const FORCE = {
  max: 0.1, // 最多把股價推高或壓低多少（對數）
  slope: 0.25, // 剛開始推的時候，每買進流通股的 1% 推多少
  halfH: 3, // 過多久散掉一半
} as const;
/** 力道把股價推了多少（對數）。x：多空相抵後剩下的股數占流通股幾成，做空多是負的。 */
export const pushOf = (x: number) => FORCE.max * Math.tanh((FORCE.slope * x) / FORCE.max);
/** pushOf 反過來：推動這麼多，力道是多少。 */
export const pullOf = (y: number) => (Math.atanh(Math.max(-1 + 1e-12, Math.min(1 - 1e-12, y / FORCE.max))) * FORCE.max) / FORCE.slope;
/** 力道從 a 推到 b，整段平均推了多少（對數）。 */
export const pushMean = (a: number, b: number) => {
  if (Math.abs(b - a) < 1e-7) return pushOf((a + b) / 2);
  const k = FORCE.slope / FORCE.max, area = (x: number) => { const z = Math.abs(k * x); return (FORCE.max / k) * (z + Math.log1p(Math.exp(-2 * z)) - Math.LN2); }; // 就是 log(cosh)；直接算 cosh，單子大到流通股的兩百多倍時會變成無限大，錢就壞了
  return (area(b) - area(a)) / (b - a);
};
/** 現在股價 price、力道 x，買進 move（占流通股幾成，賣出是負的）的平均成交價。 */
export const pathPrice = (price: number, x: number, move: number) => price * Math.exp(pushMean(x, x + move) - pushOf(x));

/** 含滑價的成交單價。prior 是同一方向最近一小時已成交的股數：拆成很多小單，總成本跟一次買一樣。x 是現在的力道：自己把股價推動的比大量交易費還多時，照推動的算。 */
export const execPrice = (price: number, side: 'buy' | 'sell', qty: number, float: number, prior = 0, x?: number) => {
  const move = (side === 'buy' ? qty : -qty) / Math.max(1, float), s = Math.max(slipFor(qty + 2 * prior, float), x === undefined ? 0 : Math.abs(pathPrice(1, x, move) - 1));
  return Math.max(0.01, round2(price * (side === 'buy' ? 1 + s : 1 - s)));
};

/** 在現金、持股上限與市場剩餘股數（limit）內最多能買幾股；畫面和伺服器共用。 */
export function maxBuy(cash: number, price: number, float: number, limit: number, prior: number, x?: number) {
  let lo = 0, hi = Math.max(0, limit);
  while (lo < hi) {
    const q = Math.ceil((lo + hi) / 2), gross = round2(execPrice(price, 'buy', q, float, prior, x) * q);
    if (gross + round2(gross * CFG.fee) <= cash) lo = q;
    else hi = q - 1;
  }
  return lo;
}

/**
 * 下單前給玩家看的明細，全部是整數：stock ± fee ± big ＝ total，買進用加的，賣出用減的。
 * big 是大量交易費，也就是滑價換成的錢；unit 是現在股價，deal 是含滑價的成交單價。
 */
export function tradeBill(unit: number, deal: number, side: 'buy' | 'sell', qty: number) {
  const gross = round2(deal * qty), exact = round2(gross * CFG.fee), paid = side === 'buy' ? gross + exact : gross - exact;
  const stock = Math.round(unit * qty), total = Math.round(paid), gap = Math.abs(total - stock), big = Math.min(gap, Math.round(Math.abs(deal - unit) * qty));
  return { stock, big, fee: gap - big, total, paid };
}

export const decay = (halfLifeH: number, dtMs: number) => Math.exp((-Math.LN2 * dtMs) / (halfLifeH * HOUR));

export const dayIndex = (t: number) => Math.floor((t + TAIPEI) / DAY);
/** 帶正負號的百分比：+15%、−22.5%。 */
export const signedPct = (x: number) => `${x >= 0 ? '+' : '−'}${Number((Math.abs(x) * 100).toFixed(1))}%`;
/** 大事件的賭局怎麼說：兩邊的機率和幅度都寫出來。 */
export const megaPitch = ({ odds, rise, fall }: MegaOdds) => `${Math.round(odds * 100)}% 機率 ${signedPct(rise)}，${Math.round((1 - odds) * 100)}% 機率 ${signedPct(-fall)}`;
/** 揭曉時開出哪一邊；機率不到四成的算爆冷。 */
export const megaLuck = (odds: number, move: number) => { const p = Math.round((move > 0 ? odds : 1 - odds) * 100); return `${p < 40 ? '爆冷，' : ''}開出 ${p}% 的機率`; };
/** 台北時間的週次。1970-01-01 是週四，加 3 對齊週一。 */
export const weekIndex = (t: number) => Math.floor((dayIndex(t) + 3) / 7);
export const weekStart = (w: number) => (w * 7 - 3) * DAY - TAIPEI;
