// 遊戲核心：全部狀態放在記憶體，同步計算；變動記在 dirty，由 store.ts 依序寫進資料庫。
// 每個動作先檢查完所有條件才開始改狀態，所以丟出錯誤時狀態一定沒變。
import {
  CFG, DAY, DEPTS, HOUR, INDUSTRIES, INDUSTRY_IDS, WAGES,
  bigCut, dayIndex, decay, execPrice, maxBuy, floorCost, floorTimeMs, headcount, hireCost, marketBoost, moveCost, newStaffing, payroll, revenue, round2, seats,
  studioRate, trainCost, underwriteFee, weekIndex, weekStart,
  FORCE, LEVER, SHORT, leverWorth, pushOf, shortWorth, type DeptId, type IndustryId, type Lever, type Short, type Staffing, type Wage, payoutOf,
} from '../shared/economy.ts';
import { GOALS, TASKS, TASK_BONUS, TASK_REWARD, newStats, tasksOf, type Progress, type Stats } from '../shared/goals.ts';
import { GUIDE, GUIDE_REWARD, type GuideStep } from '../shared/guide.ts';
import { addBuy, gainView } from './gains.ts';
import { personInfo, skillAll, skillSum, talentById, type Bonus, type Rarity } from '../shared/talents.ts';
import { AID, openingCash, ARENA, BANK, BUYBACK, DOOM, DOG_ACTIVE, DOG_MIN, DOG_WIN, GEM_DAILY, GOV, LAWS, LEAGUES, LISTED, SHOP, boostOf, dogBonus, leagueOf } from '../shared/arena.ts';
import { payDue, troubleStep } from './troubles.ts';
import { gangStep, needBuy, newGang, rumor, shunned, type Gang } from './gang.ts';
import { darkFor, newPlot, tricksStep, type Plot } from './tricks.ts';
import { forceOf, outPrice, pushBy, xOf } from './force.ts';
import { grow, onIndustry, onPrice, onProfit, onSales, priceBetween } from './impact.ts';
import { calmSway, snap, type Snap, type Sway } from './why.ts';
import { BUST, GAMBLES, NEWCOMERS, TIERS, type Choice, type Tier } from './gambles.ts';
import type { Buff, Effect, Factor, GainView, Harvest, Impact, MegaDone, MegaView, WaveView } from '../shared/api.ts';
import { megaStep, settleMega } from './mega.ts';
import { WAVE, bullPerMs, waveStep, type Bull, type Shock } from './waves.ts';
import { bankStep, battleStep, groupBonus, needSlot, pay as payLoan, type Battle, type Claim } from './money.ts';
import { debtOf, needClear, oweHour, skim } from './owe.ts';
import type { Hit } from './ring.ts';
import { cutForBust, leverFees, leverStep, leversOn, settleLevers } from './lever.ts';
import { chargeShorts, settleShorts, shortFees, shortStep, shortsOn } from './short.ts';
import { delistStep, isTarget, payWind, reward, type Foe, type Wind } from './delist.ts';
import { decreeStep, lawPct, newDecrees, type Decrees } from './decrees.ts';
import { breakPacts, banned, newGov, pactBonus, politicsStep, smear, type Ad, type Audit, type Gov, type Pact } from './politics.ts';
import { rescue } from './shop.ts';
import { bestPicks, fillPool, prosOf, prosStep, scatter, starsOf, type Pro } from './pros.ts';
import { goalOf, isTipped, keepTip, pickTip, tipPrice, INSIDER, type Insider } from './insider.ts';
import { addMoney, faith, leapStep, type Leap } from './leap.ts';
import { careerStep, overtimeOf } from './career.ts';
import { CAREER, HOURS, type Hours, type Leaning } from '../shared/career.ts';
import { defaultLogo, validLogo, type Logo } from '../shared/logos.ts';
import { COMPANY_NEWS, INDUSTRY_NEWS, MEMES, NPC, RUMORS, STUDIO_NEWS, SURGE, SWANS } from './content.ts';

const MINUTE = 60_000, SAMPLE = 10 * MINUTE; // SAMPLE：多久記錄一次玩家資產
const CRASH = [-0.45, -0.75] as const, REBOUND = [0.6, 0.95] as const; // 財務危機的重挫與獲救後的反彈（對數），每次在範圍內隨機
const MEME_SHARE = 0.42, SWAY = [0.35, 0.45] as const; // 新聞對景氣的推力：下限與隨機範圍（以景氣幅度為單位）
/** 趣聞寫得好笑比較重要，利多利空不必剛好對等；這裡算出每則的平均偏移，在 step 裡抵銷。 */
const MEME_BIAS = Object.fromEntries(INDUSTRY_IDS.map((i) => [i, MEMES.reduce((n, m) => n + (m.hit[i] ?? 0), 0) / MEMES.length])) as Record<IndustryId, number>;

export interface User {
  id: number;
  name: string;
  cash: number;
  createdAt: number;
  baseline: number;
  baselineAt: number;
  crowns: number;
  busts: number; // 倒閉次數
  daily: { day: number; count: Stats; paid: number[]; bonus: boolean; favor?: boolean }; // favor 是今天送的人情領了沒
  stats: Stats;
  goals: string[]; // 已完成的成就
  realized: number; // 賣出、收購與倒閉的累計損益
  dividends: number; // 累計股票分紅
  capital: number; // 本金，總損益＝淨資產 − 本金；開業估值與東山再起金不算賺的
  aid: number; // 補助金：開局拿到的錢（舊帳號只記超過 10 萬的部分）；不能付給其他玩家，也不能拿來搶經營權
  dayWorth: number; // 今天 00:00 的淨資產
  safeUntil: number; // 倒閉後的保護期
  rescuedAt: number; // 上次因為公司被搶走，領到東山再起金的時間
  met: string[]; // 合作過的人才
  guard: boolean; // 自動加薪留人
  poachedAt: number; // 上次被挖走人的時間
  sold: number; // 賣過幾間公司
  deals: { with: number; t: number }[]; // 最近跟誰買賣過公司
  group: { name: string; logo: Logo } | null; // 集團
  favor: number; // 政府人情
  summonUntil: number; // 被傳喚質詢到什麼時候
  summonAt: number; // 上次被傳喚的時間
  dog: number; // 今天的黑馬加成
  gems: number; // 鑽石
  passUntil: number; // 月卡到期時間
  insured: boolean; // 破產保險
  saved: { floors: number; people: number } | null; // 保險留下來的規模，開下一間公司時用
  used: { day: number; n: Record<string, number> }; // 今天用過的課金項目次數
  seen: { t: number; worth: number } & Partial<Snap>; // 最後在線的時間與當時的資產
  day?: Snap; // 今天 00:00 的資產
  shorts: Record<number, Short>; // 空單，用公司編號查；結束就刪掉
  levers: Record<number, Lever>; // 槓桿單，用公司編號查；結束就刪掉
  owed: number; // 槓桿欠款；規則在 owe.ts
  skipped: string[]; // 新手教學略過的步驟
  taught: boolean; // 新手教學結束了
}

/** 公司收支累計。put：老闆從個人現金投入；income：營收與其他進帳；spent：薪水與所有花費；raised：上市與增資拿到的錢；mine：分給老闆的錢。 */
export interface Tally { put: number; income: number; spent: number; raised: number; mine: number }
export const newTally = (put = 0): Tally => ({ put, income: 0, spent: 0, raised: 0, mine: 0 });

export interface Company extends Staffing {
  id: number;
  kind: 'npc' | 'studio';
  ownerId: number | null;
  name: string;
  industry: IndustryId;
  motto: string;
  status: 'private' | 'listed' | 'retired';
  shares: number;
  founderShares: number;
  tally: Tally; // 從現任老闆接手到現在的收支累計
  lp: number; // 股價的自然對數
  fund: number; // 電腦公司的日獲利
  ema: number; // 工作室平滑後的每小時獲利
  hype: number; // 市場情緒造成的溢價（對數），會慢慢消退
  mean: number; // 股價對數的 24 小時均值；增資與賣公司都看這個，不看一時的高低
  tide: number; // 黑天鵝與牛市推動的股價（對數），已經算在 lp 裡，會慢慢消退
  tideMean: number; // tide 的 24 小時均值；已經算在 mean 裡
  bulls: number; bears: number; // 多空力道：最近做多、做空的股數占流通股幾成，會慢慢散掉；不算在 lp 裡，見 force.ts
  whim: number; // 電腦公司股價的忽冷忽熱（對數），已經算在 lp 裡；玩家公司是 0
  peak: { v: number; t: number }; // 最近 7 天最高的均價（對數，扣掉黑天鵝與牛市）和發生的時間；老闆買回股票看這個
  treasury: number;
  pending: number; // 還沒收成的獲利
  works: number; // 剛花掉的升級費用；隨獲利反映到市值而遞減，避免一升級市值就掉
  offer: { gamble: number; until: number; base: number } | null; // 等待決定的突發事件
  nextOffer: number;
  nextPerson: number; // 下一名員工的編號
  offered: number[]; // 最近出現過的事件
  cold: number; // 突發抉擇連輸幾次；賭贏或換老闆就歸零
  debtUntil: number; // 負債的最後期限；0＝沒有負債
  buildUntil: number; // 加蓋完工時間；0＝沒有在加蓋
  moraleUntil: number; // 減薪後士氣低落到什麼時候
  lastCollect: number;
  foundedAt: number;
  listedAt: number;
  lastRaise: number;
  dayOpen: number;
  report: number; // 每天 00:00 公布的日獲利
  totalProfit: number;
  crown: boolean;
  logo: Logo;
  buffs: Buff[]; // 暫時的營收加減
  loan: number; // 銀行欠款，含利息
  repaid: number; // 這筆貸款到目前還了多少；還清後再借才歸零
  autoPay: boolean; // 收成時自動還款
  callUntil: number; // 催收期限；0＝沒有被催收
  bailoutAt: number;
  forSale: boolean;
  dealAt: number; // 上次換老闆的時間
  battleAt: number; // 上次經營權大戰結束的時間
  losers: Record<number, number>; // 輸掉的挑戰者多久以後才能再來
  shieldUntil: number; // 政府靠山
  squeezeUntil: number; // 金管會關切到什麼時候
  fansUntil: number; // 全城聲援（免疫攻擊）
  trust: number; // 市場信心 0～100；只有被攻擊才會掉，見 delist.ts
  warnUntil: number; // 下市警告的期限；0＝沒有警告
  rallyAt: number; // 上次開記者會的時間
  foes: Foe[]; // 最近是誰打的
  plot: Plot; // 別人對這家公司用的小動作，見 tricks.ts
  gang: Gang; // 揪團抵制與放空報告，見 gang.ts
  wind: Wind | null; // 被打到下市，正在還股東的錢
  lendAt: number; // 飆漲或危機過後，最早什麼時候可以做空
  relistAt: number; // 下市後最早什麼時候可以重新上市
  autoUsed: boolean; // 這次離線已經自動收成過
  brand: number; // 公司形象 0～100，影響人才的開價、忠誠度與主動應徵
  tired: number; // 員工疲勞 0～100
  hours: Hours; // 工時
  oldShares: number; // 被打到下市前有幾股；沒下市過是 0
  leap: Leap | null; // 股價反映到多少獲利，見 leap.ts；沒上市過是 null
  brandAt: number; // 上次打形象廣告的時間
  bonus: Bonus; // 上次發全公司獎金
  bought: number[]; // 最近被強制收買走人的時間，用來算下一位要貴多少
  sway: { away: Sway; day: Sway }; // 股價變動的原因累計：從老闆離線、從今天 00:00
  trouble: { id: number; until: number; base: number } | null; // 等老闆處理的狀況；base：當時每小時淨賺多少
  nextTrouble: number; // 下一次狀況的時間；0＝還沒排
  troubled: number[]; // 最近遇過的狀況
  slack: number; // 連續幾次放著不管
  due: number; // 欠繳的罰款
  leaving: { id: number; until: number; level: Leaning; why: string; up: number }[]; // 想離職的一般員工
}

/** 後來才加的欄位；讀到舊存檔時用這些值補上。 */
export const userDefaults = () => ({
  safeUntil: 0, met: [] as string[], guard: true, poachedAt: 0,
  rescuedAt: 0, sold: 0, deals: [] as User['deals'], group: null as User['group'], favor: 0, summonUntil: 0, summonAt: 0, dog: 0, gems: 0, passUntil: 0, insured: false, saved: null as User['saved'], used: { day: 0, n: {} as Record<string, number> },
  realized: 0, dividends: 0, capital: CFG.startCash, aid: 0, dayWorth: CFG.startCash, shorts: {} as Record<number, Short>, levers: {} as Record<number, Lever>, owed: 0, skipped: [] as string[], taught: false });

export const companyDefaults = (c: { id: number; name: string; industry: IndustryId; lp?: number }) => ({ oldShares: 0, leap: null as Leap | null, tally: newTally(), cold: 0, brand: 50, tired: 20, hours: 1 as Hours, brandAt: 0, bonus: { at: 0, calm: 0 } as Bonus, bought: [] as number[], sway: { away: calmSway(), day: calmSway() }, trouble: null as Company['trouble'], nextTrouble: 0, troubled: [] as number[], slack: 0, due: 0, leaving: [] as Company['leaving'], logo: defaultLogo(c.name, c.industry, c.id), buffs: [] as Buff[], mean: c.lp ?? 0, tide: 0, tideMean: 0, bulls: 0, bears: 0, whim: 0, peak: { v: c.lp ?? 0, t: 0 }, loan: 0, repaid: 0, autoPay: true, callUntil: 0, bailoutAt: 0, forSale: false, dealAt: 0, battleAt: 0, losers: {} as Record<number, number>, shieldUntil: 0, squeezeUntil: 0, fansUntil: 0, trust: DOOM.full, warnUntil: 0, rallyAt: 0, foes: [] as Foe[], plot: newPlot(), gang: newGang(), wind: null as Wind | null, lendAt: 0, relistAt: 0, autoUsed: false });

/** 這批股份第一次與最後一次買進的時間；全部賣光後重新算。null 是舊紀錄查不到。 */
export type Bought = [first: number, last: number] | null;
export interface Holding { qty: number; cost: number; bought: Bought }
export interface Order {
  id: number;
  userId: number;
  companyId: number;
  side: 'buy' | 'sell';
  qty: number;
  limit: number;
  createdAt: number;
}
export interface GameEvent {
  id: number;
  t: number;
  kind: 'industry' | 'company' | 'rumor' | 'founded' | 'floor' | 'ipo' | 'raise' | 'retire' | 'crown' | 'surge' | 'swan' | 'bull' | 'leap' | 'meme' | 'gossip' | 'gamble' | 'crisis' | 'bust' | 'talent' | 'ad' | 'expose' | 'gov' | 'pact' | 'deal' | 'battle' | 'group' | 'mega' | 'insider';
  tone: 'up' | 'down' | null;
  text: string;
  companyId: number | null;
  industry: IndustryId | null;
  effects?: Partial<Record<IndustryId, 'up' | 'down'>>; // 對各產業的影響方向
  name?: string; // 主角公司當時的名稱
  move?: number; // 大事件揭曉時，股價變動幾成
  impact?: Impact[]; // 當下造成的影響，寫法見 impact.ts
}
/** 空單怎麼結束的：自己回補、漲太多自動回補、倒閉、被打到下市、讓出席位下市、自己當上老闆。 */
export type ShortEnd = 'self' | 'auto' | 'bust' | 'delist' | 'retire' | 'boss';
/** 槓桿單怎麼結束的：自己平倉、賠到上限、身家快賠光、大事件揭曉前、有人買新聞、倒閉、讓出席位下市。 */
export type LeverEnd = 'self' | 'auto' | 'mega' | 'ad' | 'bust' | 'retire';
export interface LedgerRow {
  userId: number;
  t: number;
  kind: 'buy' | 'sell' | 'dividend' | 'collect' | 'inject' | 'buyback' | 'buyout' | 'expire' | 'bust' | 'comeback' | 'fee' | 'ad' | 'fine' | 'donate' | 'battle' | 'acquire' | 'sold' | 'bonus' | 'short' | 'cover' | 'lever' | 'unlever' | 'leak' | 'trick';
  amount: number; // 個人現金的變化
  companyId: number | null;
  qty: number;
  price: number;
  cost?: number | null; // 賣出、收購、倒閉時，這些股份當初買進的成本；null 是舊紀錄推不出來
  quote?: number; // 賣出當下的股價；和 price 的差距就是大量交易費
  bought?: Bought; // 賣出、收購、倒閉時，這些股份是什麼時候買的
  short?: { open: number; paid: number; end: ShortEnd }; // 空單結束時才有，見 GainView
  lever?: Pick<Lever, 'dir' | 'times' | 'entry' | 'paid'> & { end: LeverEnd; owed: number }; // 槓桿單結束時才有，見 GainView
}
/** 公司紀錄：公司現金的進出，以及發生在玩家身上的事。 */
export interface LogRow { userId: number; t: number; text: string; amount: number | null; tone: 'up' | 'down' | null; companyId: number | null; go?: { tab?: string; sheet?: number; firm?: number; pro?: number } }
export interface Candle { companyId: number; res: 'm' | 'h'; t: number; o: number; h: number; l: number; c: number }
export interface WorthRow { userId: number; t: number; cash: number; stocks: number; company: number }
export interface WeekRow { week: number; rank: number; userId: number; name: string; growth: number; networth: number }
// target：industry＝景氣、company＝電腦公司獲利、price＝直接推動股價（keep 是算進情緒溢價的比例）、tide＝黑天鵝與牛市推動的股價
interface Drift { target: 'industry' | 'company' | 'price' | 'tide'; id: string | number; perMs: number; from?: number; until: number; keep?: number }
interface Scheduled { t: number; kind: GameEvent['kind']; tone: GameEvent['tone']; text: string; companyId: number | null; impact?: Impact[]; wave?: number } // wave：黑天鵝或牛市讓大盤動了幾成，發布時跑馬燈和推播要用
export interface Meta {
  now: number;
  cycles: Record<IndustryId, number>;
  bigAt: number; // 「股價超過 1,000」的規則從什麼時候開始過渡；新的世界是 0，一開始就有
  drifts: Drift[];
  queue: Scheduled[]; // 預定時間到了才發布的消息
  hot: { id: number; from: number; until: number }[]; // 正在飆漲的公司
  swan: { name: string; from: number; until: number } | null;
  nextSwan: number;
  shock: Shock | null; // 黑天鵝之後的反彈或餘震，時間和結果都不能傳給前端
  bull: Bull | null; // 牛市；什麼時候結束不能傳給前端
  nextBull: number; // 0＝還沒排
  wave: WaveView | null; // 最近一則黑天鵝或牛市快報，給跑馬燈和推播
  index: { v: number; open: number }; // 大盤指數與今日開盤
  crises: { id: number; until: number; dies: boolean }[]; // 財務危機中的電腦公司
  nextCrisis: number;
  mega: MegaView | null; // 倒數中的大事件；結果還沒抽，所以這裡沒有祕密
  megaDone: MegaDone | null; // 上一次的結果
  nextMega: number; // 下一次預告的時間；0＝還沒排。不能傳給前端
  megaPast: number[]; // 最近點名過的公司
  lines: string[]; // 最近用過的新聞句子
  told: number[]; // 最近講過的趣聞，避免太快重複
  tips: { id?: number; industry?: IndustryId; dir: 0 | 1 | -1; by?: number; from: number; until: number }[]; // 槓桿要避開的消息：dir 是消息的方向，0 是兩邊都不能開；from 是公開的時間，by 是提前知道的人
  insider: Insider[]; // 有人買到的內線情報，內容不能傳給其他人的前端
  pulse: Record<number, [t: number, v: number][]>; // 最近十分鐘每分鐘的股價，只用來看是不是動得太快；0 是大盤
  serial: number; // 挖角、新聞與大戰的流水號
  earners: boolean; // 「每位人才都直接帶進營收」改版後，既有人才的薪水調整過了
  value?: Record<Rarity, number>; // 既有人才的薪水是照哪一組行情比例（CAREER.value）調的
  settle12: boolean; // 到職保護期從 48 小時縮短成 12 小時後，既有人才的保護期調整過了
  pros: Pro[]; // 城市裡所有的人才
  battles: Battle[];
  claims: Claim[];
  pacts: Pact[];
  ads: Ad[];
  ring: Hit[]; // 兩天內槓桿配合買新聞的紀錄，抓內線交易用
  audits: Audit[];
  gov: Gov;
  decrees: Decrees;
  lord: { id: number; since: number } | null; // 城主：總資產第一名
}

export interface Rng { uniform(): number; normal(): number }

export const systemRng: Rng = seeded(Math.random);
export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  return seeded(() => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
}
function seeded(uniform: () => number): Rng {
  return {
    uniform,
    normal: () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform()),
  };
}

export class GameError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
export function need(ok: unknown, message: string, status?: number): asserts ok {
  if (!ok) throw new GameError(message, status);
}
/** 一次最多可以輸入多大的數字：再大，乘上股價就算不準了。 */
export const MOST = 1e12;
export const int = (v: unknown, message: string, max = 1e9): number => {
  need(typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= max, message);
  return v;
};

/** 玩家按下去的那一刻，價格可能已經和畫面上的不一樣。seen：他看到的價格；worse：往哪邊動對他不利；room：容許差幾成。
 *  往有利的方向變就照新價格成交；seen 沒帶（舊畫面）就不檢查。 */
export function needSeen(price: number, seen: unknown, worse: 'up' | 'down', room = 0.02) {
  if (seen === undefined) return;
  need(typeof seen === 'number' && Number.isFinite(seen) && seen > 0, '價格不對，請重新整理');
  need(worse === 'up' ? price <= seen * (1 + room) : price >= seen * (1 - room), `價格剛剛變成 ${price.toFixed(2)}，看一下再按一次`);
}

/** 比對名字用：全形半形、大小寫不同都算同一個。登入帳號也用這個，改了舊玩家會登不進來。 */
export const nameKey = (s: string) => s.normalize('NFKC').toLowerCase();
/** 公司名稱沒有限制字元，比對時再去掉空白和看不見的字，免得有人做出看起來一模一樣的名字。 */
const looks = (s: string) => nameKey(s).replace(/[\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '');

/** 有任何一個數字壞掉就不能存檔，否則重開後救不回來。 */
export function broken(g: Game): string | null {
  for (const c of g.companies.values()) if (c.status !== 'retired') for (const k of ['lp', 'mean', 'tide', 'tideMean', 'bulls', 'bears', 'whim', 'hype', 'ema', 'fund', 'treasury', 'pending', 'works', 'loan', 'repaid', 'shares', 'founderShares', 'brand', 'tired', 'due', 'trust'] as const) if (!Number.isFinite(c[k])) return `${c.name}.${k}`;
  for (const c of g.companies.values()) if (c.wind && !Number.isFinite(c.wind.owe)) return `${c.name}.wind`;
  for (const c of g.companies.values()) for (const [k, v] of Object.entries(c.tally)) if (!Number.isFinite(v)) return `${c.name}.tally.${k}`;
  for (const u of g.users.values()) for (const k of ['cash', 'baseline', 'capital', 'favor', 'gems', 'owed'] as const) if (!Number.isFinite(u[k])) return `玩家 ${u.id}.${k}`;
  for (const u of g.users.values()) for (const [id, s] of Object.entries(u.shorts)) for (const k of ['qty', 'margin', 'open', 'paid'] as const) if (!Number.isFinite(s[k])) return `玩家 ${u.id}.shorts.${id}.${k}`;
  for (const u of g.users.values()) for (const [id, l] of Object.entries(u.levers)) for (const k of ['qty', 'margin', 'entry', 'paid'] as const) if (!Number.isFinite(l[k])) return `玩家 ${u.id}.levers.${id}.${k}`;
  for (const p of g.meta.pros) for (const k of ['xp', 'pay', 'loy', 'mood'] as const) if (!Number.isFinite(p[k])) return `人才 ${p.talent}.${k}`;
  return Number.isFinite(g.meta.index.v) ? null : '大盤指數';
}

export const newDirty = () => ({
  users: new Set<number>(),
  companies: new Set<number>(),
  holdings: new Set<string>(),
  orders: new Set<number>(),
  events: [] as GameEvent[],
  ledger: [] as LedgerRow[],
  candles: [] as Candle[],
  weeks: [] as WeekRow[],
  worths: [] as WorthRow[],
  logs: [] as LogRow[],
  gems: [] as { userId: number; t: number; amount: number; why: string }[],
});
export type Dirty = ReturnType<typeof newDirty>;

export class Game {
  users = new Map<number, User>();
  companies = new Map<number, Company>();
  holdings = new Map<number, Map<number, Holding>>();
  orders = new Map<number, Order>();
  live = { m: new Map<number, Candle>(), h: new Map<number, Candle>() };
  meta: Meta = {
    now: 0, bigAt: 0,
    cycles: Object.fromEntries(INDUSTRY_IDS.map((i) => [i, 0])) as Record<IndustryId, number>,
    drifts: [], queue: [], hot: [], swan: null, nextSwan: Infinity, shock: null, bull: null, nextBull: 0, wave: null, index: { v: 10_000, open: 10_000 }, crises: [], nextCrisis: Infinity, mega: null, megaDone: null, nextMega: 0, megaPast: [], lines: [], told: [], tips: [], insider: [], pulse: {},
    serial: 0, earners: true, value: { ...CAREER.value }, settle12: true, pros: [], battles: [], claims: [], pacts: [], ads: [], ring: [], audits: [], gov: newGov(0), decrees: newDecrees(), lord: null,
  };
  nextId = { user: 1, company: 1, order: 1, event: 1 };
  dirty: Dirty = newDirty();
  urgent = false; // 剛預告或揭曉大事件：要馬上存檔，重開機才不會重抽
  listVersion = 1; // 公司清單或外觀有變時加一，通知前端重抓
  rng: Rng;
  /** 即時通知；由 HTTP 層接上推播。 */
  onEvent: (e: GameEvent) => void = () => {};
  onUserChange: (userId: number) => void = () => {};

  /** 發生在玩家身上的事；由 HTTP 層接上推播。 */
  onNotice: (row: LogRow) => void = () => {};

  constructor(rng: Rng = systemRng) {
    this.rng = rng;
  }

  // ───────── 建立新世界 ─────────

  seed(now: number, warmupMs = 7 * DAY) {
    this.meta.now = now - warmupMs;
    for (const i of INDUSTRY_IDS) this.meta.cycles[i] = INDUSTRIES[i].amp * this.rng.normal() * 0.8;
    for (const [name, industry, fund, price, motto] of NPC) {
      const c = this.blankCompany('npc', name, industry, motto);
      c.status = 'listed';
      c.fund = c.report = fund;
      c.shares = Math.round((fund * CFG.peDays) / price);
      c.lp = c.mean = Math.log(this.fairPrice(c));
      c.dayOpen = this.price(c);
    }
    this.advance(now, 20_000);
    // 開服時從平靜的市場開始，前三天不會有黑天鵝
    this.meta.index = { v: 10_000, open: 10_000 };
    this.dirty.candles = this.dirty.candles.filter((k) => k.companyId);
    this.live.m.delete(0);
    this.live.h.delete(0);
    this.meta.gov = newGov(now);
    Object.assign(this.meta, { drifts: [], queue: [], hot: [], swan: null, nextSwan: now + (3 + 5 * this.rng.uniform()) * DAY, shock: null, bull: null, nextBull: now + (1 + 3 * this.rng.uniform()) * DAY, wave: null, crises: [], nextCrisis: now + (2 + 3 * this.rng.uniform()) * DAY });
    fillPool(this, true);
  }

  private blankCompany(kind: Company['kind'], name: string, industry: IndustryId, motto: string): Company {
    const now = this.meta.now;
    const id = this.nextId.company++;
    const c: Company = {
      ...companyDefaults({ id, name, industry }), id, kind, ownerId: null, name, industry, motto, status: 'private',
      shares: 0, founderShares: 0, tally: newTally(), lp: 0, fund: 0, ema: 0, hype: 0, treasury: 0, pending: 0, works: 0,
      ...newStaffing(), offer: null, nextOffer: now + 0.4 * HOUR, offered: [], nextPerson: 2, debtUntil: 0, buildUntil: 0, moraleUntil: 0,
      lastCollect: now, foundedAt: now, listedAt: 0, lastRaise: 0, dayOpen: 0, report: 0, totalProfit: 0, crown: false,
    };
    this.companies.set(c.id, c);
    this.dirty.companies.add(c.id);
    this.listVersion++;
    return c;
  }

  addUser(name: string): User {
    const now = this.meta.now, cash = openingCash([...this.users.values()].filter((x) => now - x.createdAt >= AID.ageMs && now - x.seen.t < AID.activeMs).map((x) => this.networth(x.id)));
    const u: User = {
      id: this.nextId.user++, name, cash, createdAt: now,
      baseline: cash, baselineAt: now, crowns: 0, busts: 0,
      daily: { day: dayIndex(now), count: newStats(), paid: [], bonus: false }, stats: newStats(), goals: [], ...userDefaults(), capital: cash, aid: cash, dayWorth: cash, seen: { t: now, worth: cash },
    };
    this.users.set(u.id, u);
    this.log(u.id, `拿到補助金 ${cash.toLocaleString('zh-TW')}`, null, null, 'up');
    this.dirty.users.add(u.id);
    return u;
  }

  // ───────── 查詢 ─────────

  user(id: number) {
    const u = this.users.get(id);
    need(u, '找不到這位玩家', 404);
    return u;
  }
  company(id: number) {
    const c = this.companies.get(id);
    need(c, '找不到這家公司', 404);
    return c;
  }
  private listed(id: number) {
    const c = this.company(id);
    need(c.status === 'listed', c.status === 'private' ? `${c.name}還沒上市` : `${c.name}已經下市`);
    return c;
  }
  /** 玩家名下還在營運的公司，先開的在前面。 */
  studiosOf = (userId: number) => [...this.companies.values()].filter((c) => c.ownerId === userId && c.status !== 'retired');
  studioOf = (userId: number) => this.studiosOf(userId)[0] ?? null;
  private focus = 0;
  /** 指定接下來的公司動作要做在哪一間；沒指定時是第一間。 */
  at<T>(companyId: unknown, fn: () => T): T {
    const old = this.focus;
    this.focus = typeof companyId === 'number' ? companyId : 0;
    try { return fn(); } finally { this.focus = old; }
  }
  ownStudio(userId: number) {
    const list = this.studiosOf(userId);
    need(list.length, '你還沒有公司，先開一間吧');
    need(this.focus || list.length === 1, '畫面不是最新的，請重新整理再試一次');
    const c = this.focus ? list.find((x) => x.id === this.focus) : list[0];
    need(c, '這間公司已經不是你的了');
    return c;
  }
  active() {
    return [...this.companies.values()].filter((c) => c.status !== 'retired');
  }
  /** 畫面上的股價，也是買賣的價格：包含多空力道。公司價值、均價、大盤、銀行都看不含力道的 lp。 */
  price = (c: Company) => round2(Math.exp(c.lp + pushOf(forceOf(c))));
  /** 沒有多空力道的股價。 */
  plainPrice = (c: Company) => round2(Math.exp(c.lp));
  cycle(i: IndustryId) {
    const { amp, base } = INDUSTRIES[i];
    return base * Math.exp(this.meta.cycles[i] - (amp * amp) / 2);
  }
  morale = (c: Company) => (this.meta.now < c.moraleUntil ? CFG.payCutOutput : 1);
  /** 這家公司所有的營收加減，畫面會逐條列出。lasting 是常駐類，才會算進估值。 */
  factors(c: Company): Factor[] {
    const out: Factor[] = [], add = (name: string, pct: number, lasting: boolean, until?: number) => { if (pct) out.push({ name, pct, lasting, ...(until && { until }) }); };
    if (c.status === 'listed') {
      add('上市招牌', LISTED.sign, true);
      if (c.founderShares / c.shares < 0.5) add('開放經營權', LISTED.open, true);
    }
    add('集團綜效', groupBonus(this, c), true);
    if (c.ownerId !== null) {
      const firms = this.studiosOf(c.ownerId), skill = (name: string, pct: number) => { if (pct) out.push({ name, pct, lasting: true }); };
      if (firms.length > 1) skill('分公司人才', skillAll(firms.filter((x) => x !== c), 'branch'));
      if (this.users.get(c.ownerId)?.group) skill('集團人才', skillAll(firms, 'group'));
    }
    add('結盟', pactBonus(this, c), false);
    if (this.meta.gov.ruling === 'grind') add('衝衝衝黨執政', GOV.revenue, false);
    const law = lawPct(this, c);
    if (law) add(law > 0 ? LAWS.over.name : LAWS.tax.name, law, false, this.meta.decrees.law!.until);
    add('黑馬加成', this.dog(c.ownerId!), false);
    add(HOURS[c.hours]!.name, overtimeOf(c), false);
    for (const b of c.buffs) if (b.until > this.meta.now) add(b.name, b.pct, false, b.until);
    return out;
  }
  /** 加總後的營收倍率：加多少都算，限時的扣分最多扣 40%。 */
  boost = (c: Company) => boostOf(this.factors(c));
  /** 估值用的獲利：只算長期存在的加成，免得短短幾小時的加成被當成永久獲利。 */
  steady = (c: Company) => studioRate(c, this.cycle(c.industry) * boostOf(this.factors(c).filter((f) => f.lasting)));
  /** 推動股價用的獲利：限時的扣分也算，所以營收被打，股價會跟著跌；限時的加分不算，免得老闆用幾小時的加成灌股價。 */
  outlook = (c: Company) => studioRate(c, this.cycle(c.industry) * boostOf(this.factors(c).filter((f) => f.lasting || (f.until !== undefined && f.pct < 0))));
  rate = (c: Company) => studioRate(c, this.cycle(c.industry) * this.boost(c), this.morale(c));
  offlineCap = (c: Company) => CFG.offlineH * HOUR + (this.meta.gov.ruling === 'chill' ? GOV.offline : 0) + (this.vip(c.ownerId) ? SHOP.passHours * HOUR : 0);

  // ───────── 對抗玩法共用 ─────────

  /** 保護期：新帳號與剛倒閉的人不會被攻擊，也不能攻擊別人。 */
  shielded = (u: User) => this.meta.now < Math.max(u.createdAt + ARENA.rookieMs, u.safeUntil);
  dog = (userId: number) => this.users.get(userId)?.dog ?? 0;
  vip = (userId: number | null) => (this.users.get(userId ?? 0)?.passUntil ?? 0) > this.meta.now;
  needFighter(u: User) {
    need(!this.shielded(u), `保護期還有 ${Math.ceil((Math.max(u.createdAt + ARENA.rookieMs, u.safeUntil) - this.meta.now) / HOUR)} 小時，這段時間不會被攻擊，也不能出手`);
    need(this.studiosOf(u.id).some((c) => c.status === 'listed' && this.meta.now - c.listedAt >= ARENA.listedMs), `要有一間上市滿 ${ARENA.listedMs / HOUR} 小時的公司才能出手`);
  }
  needFight(u: User, c: Company) {
    this.needFighter(u);
    need(isTarget(c), '還沒上市的公司不能打');
    need(!c.ownerId || !this.shielded(this.user(c.ownerId)), `「${c.name}」的老闆還在保護期`);
    need(this.meta.now - c.listedAt >= ARENA.listedMs, `「${c.name}」剛上市，${ARENA.listedMs / HOUR} 小時內不能打`);
  }
  /** 出手付費（買新聞、獻金、挑撥、經營權大戰）：現金夠就行。擋小號靠 needFighter：要有上市滿 12 小時的公司。 */
  pay(u: User, amount: number, kind: LedgerRow['kind'], c: Company | null) {
    if (kind !== 'battle' || c?.ownerId !== u.id) needClear(u); // 守自己的公司可以
    need(u.cash >= amount, `需要 ${Math.ceil(amount).toLocaleString('zh-TW')}，個人現金不夠`);
    this.credit(u.id, -amount, kind, c);
  }
  /** 用鑽石付費；每種項目每天有次數上限。 */
  payGems(u: User, item: keyof typeof GEM_DAILY, price: number) {
    const day = dayIndex(this.meta.now), n = u.used.day === day ? u.used.n : {}, max = GEM_DAILY[item];
    need((n[item] ?? 0) < max, `每天最多 ${max} 次，明天再來`);
    need(u.gems >= price, `需要 ${price} 鑽，你只有 ${u.gems} 鑽`);
    this.addGems(u, -price, item);
    u.used = { day, n: { ...n, [item]: (n[item] ?? 0) + 1 } };
    this.dirty.users.add(u.id);
  }
  /** 鑽石進出都記在帳本，跟餘額在同一筆交易寫入。 */
  addGems(u: User, amount: number, why: string) {
    u.gems += amount;
    this.dirty.gems.push({ userId: u.id, t: this.meta.now, amount, why });
    this.dirty.users.add(u.id);
  }
  /** 公司現金進出，順便記錄。count：flow＝算進收入或支出；back＝退回先前的支出；none＝借還款這類不算收支的錢。 */
  fund(c: Company, amount: number, why: string, count: 'flow' | 'back' | 'none' = 'flow') {
    c.treasury = round2(c.treasury + amount);
    if (count === 'back') c.tally.spent -= amount; else if (count === 'flow') { if (amount > 0) c.tally.income += amount; else c.tally.spent -= amount; }
    this.log(c.ownerId!, why, c, amount);
    this.clearDebt(c);
    this.onUserChange(c.ownerId!);
  }
  /** 還債期限到了：待收成全部拿來抵債，不發分紅。 */
  sweep(c: Company) {
    const n = Math.floor(c.pending);
    if (n < 1) return;
    c.pending -= n;
    c.lastCollect = this.meta.now;
    this.fund(c, n, '待收成全部拿來抵債', 'none');
  }
  touchCompany(c: Company) {
    this.dirty.companies.add(c.id);
    this.listVersion++;
    if (c.ownerId) this.onUserChange(c.ownerId);
  }
  /** 通知玩家發生在他身上的事；離線時留在紀錄裡。 */
  notice(userId: number, text: string, tone: LogRow['tone'] = null, go?: LogRow['go']) {
    const row: LogRow = { userId, t: this.meta.now, text, amount: null, tone, companyId: null, ...(go && { go }) };
    this.dirty.logs.push(row);
    this.onNotice(row);
    this.onUserChange(userId);
  }

  addBuff(c: Company, name: string, pct: number, hours: number) {
    c.buffs = [...c.buffs.filter((b) => b.until > this.meta.now && b.name !== name), { // 同名的重新計時，不疊加
      name, pct, until: this.meta.now + hours * HOUR }];
    this.dirty.companies.add(c.id);
  }
  /** 寫進公司紀錄；amount 是公司現金的變化。 */
  log(userId: number, text: string, c: Company | null = null, amount: number | null = null, tone: LogRow['tone'] = amount === null ? null : amount >= 0 ? 'up' : 'down') {
    this.dirty.logs.push({ userId, t: this.meta.now, text, amount: amount === null ? null : round2(amount), tone, companyId: c?.id ?? null });
  }
  /** 「股價超過 1,000」的規則過渡到哪裡，0～1。 */
  bigEase = () => Math.min(1, Math.max(0, (this.meta.now - this.meta.bigAt) / CFG.bigEaseMs));
  /** 24 小時均價是 bigPrice 的幾倍，沒超過或沒上市的是 1。看均價（不算黑天鵝與牛市），免得有人短暫壓低股價來躲。 */
  size = (c: Company) => (c.kind === 'studio' && c.status === 'listed' ? 1 + Math.max(0, this.calmAverage(c) / CFG.bigPrice - 1) * this.bigEase() : 1);
  fairValue(c: Company) {
    return c.kind === 'npc'
      ? c.fund * this.cycle(c.industry) * CFG.peDays
      : this.seenValue(c) - this.bigLoss(c);
  }
  /** 股價還沒反映到的也算進去：買賣整間公司、搶經營權、買回股票、銀行催收用這個，免得有人撿便宜。 */
  trueValue(c: Company) { return c.kind === 'npc' ? this.fairValue(c) : this.rawValue(c) - this.bigLoss(c, this.rawValue(c)); }
  /** 公司真正的價值是股價反映的幾倍，最少 1 倍。 */
  lift = (c: Company) => { if (faith(c) >= 1) return 1; const seen = this.fairValue(c); return seen > 0 ? Math.max(1, this.trueValue(c) / seen) : 1; };
  /** 投資人相信的公司價值，還沒打折。 */
  private seenValue(c: Company) { const raw = this.rawValue(c); return raw > 0 ? raw * faith(c) : raw; }
  /** 股價超過 bigPrice 被打掉的市值。沒上市過的公司沒有股數，不受影響；下市的照下市前的股數算，免得故意下市躲掉。 */
  bigLoss(c: Company, value = this.seenValue(c)) {
    const n = c.shares || c.oldShares, raw = n ? value / n : 0;
    return Math.max(0, raw - bigCut(raw)) * n * this.bigEase();
  }
  /** 打折前、投資人全部相信時的公司價值。 */
  rawValue(c: Company) {
    return c.ema * 24 * CFG.peDays * (1 + marketBoost(c)) + c.treasury + c.works + c.pending * (1 - CFG.payout) - c.loan - c.due - (c.wind?.owe ?? 0);
  }
  /** 24 小時均價。 */
  average = (c: Company) => round2(Math.exp(c.mean));
  /** 扣掉黑天鵝與牛市的股價、均價：銀行抵押、下市要還的錢、宣傳費與各種費用都看這個。 */
  calmPrice = (c: Company) => Math.exp(c.lp - c.tide);
  calmAverage = (c: Company) => Math.exp(c.mean - c.tideMean);
  private fairPrice = (c: Company) => Math.max(0.5, this.fairValue(c) / c.shares);
  float = (c: Company) => c.shares - c.founderShares;
  heldTotal(companyId: number) {
    let n = 0;
    for (const m of this.holdings.values()) n += m.get(companyId)?.qty ?? 0;
    return n;
  }
  holding = (userId: number, companyId: number): Holding =>
    this.holdings.get(userId)?.get(companyId) ?? { qty: 0, cost: 0, bought: null };
  userOrders = (userId: number) => [...this.orders.values()].filter((o) => o.userId === userId);
  lockedQty = (userId: number, companyId: number) =>
    this.userOrders(userId).reduce((s, o) => s + (o.companyId === companyId && o.side === 'sell' ? o.qty : 0), 0);
  reserve = (o: Order) => (o.side === 'buy' ? round2(o.qty * o.limit * (1 + CFG.fee)) : 0);

  /** 老闆手上這間公司值多少。 */
  stake = (s: Company) => (s.status === 'listed' ? s.founderShares * this.price(s) : Math.max(0, this.fairValue(s)));

  /** 淨資產的組成；cash 包含掛單凍結的錢，stocks 包含空單與槓桿單（押金加賺賠）。 */
  worthParts(userId: number, plain = false) {
    const u = this.user(userId), price = plain ? this.plainPrice : this.price;
    let cash = u.cash - u.owed, stocks = 0;
    for (const [id, s] of Object.entries(u.shorts)) stocks += shortWorth(s, price(this.company(Number(id))));
    for (const [id, l] of Object.entries(u.levers)) stocks += leverWorth(l, outPrice(this, this.company(Number(id)), l));
    for (const o of this.userOrders(userId)) cash += this.reserve(o);
    for (const [cid, h] of this.holdings.get(userId) ?? []) stocks += h.qty * price(this.company(cid));
    const company = this.studiosOf(userId).reduce((n, s) => n + this.stake(s), 0);
    return { cash: round2(cash), stocks: round2(stocks), company: round2(company) };
  }
  /** plain：持股不算多空力道，每週比成長時用，免得有人在結算前一刻把股價推高。 */
  networth(userId: number, plain = false) {
    const p = this.worthParts(userId, plain);
    return round2(p.cash + p.stocks + p.company);
  }
  /** 扣掉補助金後的身家。付錢給其他玩家、搶經營權都只看這個，開小號領補助才沒有用。 */
  ownWorth = (u: User) => Math.max(0, this.networth(u.id) - u.aid);
  needOwn(u: User, amount: number) {
    needClear(u);
    need(!u.aid || this.ownWorth(u) >= amount, `補助金不能付給其他玩家。扣掉補助金，你的身家是 ${Math.floor(this.ownWorth(u)).toLocaleString('zh-TW')}`);
  }
  /** 在經營權大戰裡算數的股數。 */
  ownQty = (userId: number, c: Company) => { const u = this.user(userId), { qty } = this.holding(userId, c.id); return u.aid ? Math.min(qty, Math.floor(this.ownWorth(u) / this.price(c))) : qty; };
  growth(userId: number) {
    const u = this.user(userId);
    return this.networth(userId) / u.baseline - 1;
  }
  ranking() {
    const average = [...this.users.values()].reduce((n, u) => n + u.baseline, 0) / Math.max(1, this.users.size);
    return [...this.users.values()]
      .map((u) => ({ userId: u.id, name: u.name, group: u.group, firms: this.studiosOf(u.id).length, dog: u.dog, league: leagueOf(u.baseline, average), crowns: u.crowns, busts: u.busts, networth: this.networth(u.id), growth: this.growth(u.id), eligible: this.eligible(u) }))
      .sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.growth - a.growth);
  }
  /** 本週結算時入城滿兩天才列入排名。 */
  private eligible = (u: User) => weekStart(weekIndex(this.meta.now) + 1) - u.createdAt >= CFG.rankMinMs;

  // ───────── 工作室 ─────────

  /** 開公司與改名共用的名稱檢查；self 是正在改名的公司。 */
  companyName(raw: unknown, self?: Company) {
    need(typeof raw === 'string', '請輸入公司名稱');
    const name = raw.trim(), key = looks(name);
    need([...name].length >= 2 && [...name].length <= 8 && key, '名稱要 2 到 8 個字');
    need(!this.active().some((c) => c !== self && looks(c.name) === key), '已經有同名的公司');
    return name;
  }

  found(userId: number, rawName: unknown, industry: unknown, rawMotto: unknown = '', logo: unknown = undefined) {
    const u = this.user(userId);
    const name = this.companyName(rawName);
    need(typeof rawMotto === 'string', '標語格式不對');
    const motto = rawMotto.trim();
    need([...motto].length <= 30, '標語最多 30 個字');
    need(typeof industry === 'string' && Object.hasOwn(INDUSTRIES, industry), '請選擇產業');
    need(logo === undefined || validLogo(logo), '沒有這個標誌');
    const fee = needSlot(this, u);
    if (fee) needClear(u);
    need(!fee || u.cash >= fee, `開辦資金要 ${fee.toLocaleString('zh-TW')}，個人現金不夠`);
    const c = this.blankCompany('studio', name, industry as IndustryId, motto);
    c.ownerId = userId;
    if (logo) c.logo = { i: logo.i, c: logo.c, s: logo.s };
    if (u.saved) { rescue(c, u.saved); u.saved = null; }
    c.ema = this.steady(c);
    // 開業本身會讓淨資產增加，同步調高基準，免得開業當週的成長率灌水
    this.grant(u, this.fairValue(c));
    c.tally.put = fee;
    if (fee) { this.credit(userId, -fee, 'inject', c); this.fund(c, fee, '開辦資金', 'none'); }
    this.event('founded', null, `${u.name}的「${name}」開張了，進軍${INDUSTRIES[c.industry].name}業`, c);
    this.onUserChange(userId);
    return c;
  }

  setLogo(userId: number, logo: unknown) {
    const c = this.ownStudio(userId);
    need(validLogo(logo), '沒有這個標誌');
    c.logo = { i: logo.i, c: logo.c, s: logo.s };
    this.dirty.companies.add(c.id);
    this.listVersion++;
    this.onUserChange(userId);
  }

  /** 白得的資產（開業估值、東山再起金）算進本金，不算賺的。 */
  private grant(u: User, amount: number) {
    u.baseline = round2(u.baseline + amount);
    u.capital = round2(u.capital + amount);
    u.dayWorth = round2(u.dayWorth + amount);
    this.dirty.users.add(u.id);
  }

  collect(userId: number, auto = false): Harvest {
    const c = this.ownStudio(userId), before = c.treasury, due = c.due, wind = c.wind?.owe ?? 0;
    const raw = Math.floor(c.pending);
    need(raw > 0, '還沒有獲利可以收成');
    const cat = auto ? skillSum(c.team, 'auto') * 0.1 : 0, profit = Math.floor(raw * (1 + cat)); // 貓主任代收會多收一成
    const pool = profit * CFG.payout;
    const total = c.status === 'listed' ? c.shares : 1;
    const own = c.status === 'listed' ? c.founderShares : 1;
    const part = faith(c), kept = profit - pool + round2((pool * (total - own) * (1 - part)) / total); // 外面股東的分紅跟著股價反映的比例縮小，差額留在公司；不然股價低、分紅照舊，買來領分紅就穩賺
    const income = round2((pool * own) / total), extra = this.vip(userId) ? round2(pool * SHOP.passBonus) : 0; // 月卡照整筆分紅算，跟持股多少無關（使用者 2026-12-31）
    c.pending -= raw;
    c.treasury = round2(c.treasury + kept);
    c.totalProfit += profit;
    c.tally.income += profit - raw; // 營收在每次推進時就算過了，這裡只補多收的部分
    c.tally.mine += income + extra;
    c.lastCollect = this.meta.now;
    this.clearDebt(c);
    this.log(userId, auto ? '自動收成' : '收成', c, kept);
    payDue(this, c);
    if (c.wind) payWind(this, c, kept);
    let loan: Harvest['loan'] = null;
    if (c.loan > 0 && c.autoPay) {
      const most = Math.floor(Math.min(c.treasury, kept * BANK.autoPay)), paid = most > 0 ? payLoan(this, c, most, '收成自動還款') : 0; // 還整數，畫面上的數字才加得起來
      loan = { paid, repaid: c.repaid, owed: c.loan };
    }
    this.credit(userId, income, 'collect', c);
    if (extra) this.credit(userId, extra, 'bonus', c);
    if (c.status === 'listed') this.payDividend(c, (pool * part) / total);
    if (!auto) this.count(userId, 'collect');
    return { profit, treasury: round2(c.treasury - before), income: round2(income + extra), due: due - c.due, wind: wind - (c.wind?.owe ?? 0), loan };
  }

  /** 名下所有公司一次收成。 */
  collectAll(userId: number) {
    const sum: Harvest = { profit: 0, treasury: 0, income: 0, due: 0, wind: 0, loan: null }, ready = this.studiosOf(userId).filter((c) => c.pending >= 1);
    need(ready.length, '還沒有獲利可以收成');
    for (const c of ready) {
      const r = this.at(c.id, () => this.collect(userId));
      for (const k of ['profit', 'treasury', 'income', 'due', 'wind'] as const) sum[k] = round2(sum[k] + r[k]);
      if (r.loan) { const l = (sum.loan ??= { paid: 0, repaid: 0, owed: 0 }); l.paid = round2(l.paid + r.loan.paid); l.repaid = round2(l.repaid + r.loan.repaid); l.owed += r.loan.owed; }
    }
    return sum;
  }

  /** 老闆投入個人現金：純粹給公司錢，上市後也不發新股（使用者 2026-12-30），想提高持股要用 money.ts 的 buyBack。 */
  inject(userId: number, rawAmount: unknown) {
    const u = this.user(userId), c = this.ownStudio(userId);
    const amount = int(rawAmount, '金額要是 1 以上的整數', MOST);
    need(u.cash >= amount, '現金不夠');
    c.treasury = round2(c.treasury + amount);
    addMoney(this, c, amount);
    c.tally.put += amount;
    this.clearDebt(c);
    this.log(userId, '老闆投入個人現金', c, amount);
    this.credit(userId, -amount, 'inject', c);
    return { amount };
  }

  /** 公司現金不夠時，用老闆的個人現金補上差額。要先確認其他條件都符合才呼叫，免得錢投了事情卻沒做成。 */
  cover(userId: number, cost: number) {
    const amount = this.lack(userId, cost);
    if (amount > 0) this.inject(userId, amount);
  }
  /** 要用個人現金補多少；補了還是不夠就擋下來。只檢查，不動錢。 */
  lack(userId: number, cost: number) {
    const c = this.ownStudio(userId), gap = Math.ceil(cost - c.treasury);
    if (gap <= 0) return 0;
    need(this.user(userId).cash >= gap, '公司現金加上你的現金還是不夠');
    return gap;
  }
  private spend(c: Company, cost: number, what: string) {
    need(c.treasury >= cost, '公司現金不夠');
    c.treasury = round2(c.treasury - cost);
    c.tally.spent += cost;
    c.works += cost;
    this.log(c.ownerId!, what, c, -cost);
    this.dirty.companies.add(c.id);
    this.onUserChange(c.ownerId!);
  }
  private dept(v: unknown): DeptId {
    need(typeof v === 'string' && Object.hasOwn(DEPTS, v), '沒有這個部門');
    return v as DeptId;
  }

  /** 部門人數以 people 為準。 */
  recount(c: Company) {
    c.leaving = c.leaving.filter((x) => c.people.some((p) => p.id === x.id));
    for (const d of Object.keys(DEPTS) as DeptId[]) c.dept[d].n = c.people.filter((p) => p.d === d).length;
    this.dirty.companies.add(c.id);
    this.listVersion++;
    this.onUserChange(c.ownerId!);
  }

  hire(userId: number, dept: unknown, own = false) {
    const c = this.ownStudio(userId), d = this.dept(dept), cost = hireCost(c);
    need(headcount(c) < seats(c.floors), '座位滿了，先加蓋樓層');
    if (own) this.cover(userId, cost);
    const person = { id: c.nextPerson, d };
    this.spend(c, cost, `招募${personInfo(c.id, person.id).name}進${DEPTS[d].name}`);
    c.nextPerson++;
    c.people.push(person);
    this.recount(c);
    this.count(userId, 'hire', 'grow');
    return { cost, person };
  }

  train(userId: number, dept: unknown, own = false) {
    const c = this.ownStudio(userId), d = this.dept(dept), cost = trainCost(c, d, this.size(c));
    need(c.dept[d].n > 0 || c.team.some((m) => talentById.get(m.id)!.dept === d), `${DEPTS[d].name}還沒有人，先招募`);
    if (own) this.cover(userId, cost);
    this.spend(c, cost, `${DEPTS[d].name}升到 ${c.dept[d].lv + 1} 級`);
    c.dept[d].lv++;
    this.count(userId, 'grow');
    return { cost };
  }

  private personOf(c: Company, id: unknown) {
    const p = c.people.find((x) => x.id === id);
    need(p, '找不到這名員工', 404);
    return p;
  }
  /** 把一名員工調到別的部門。own：公司現金不夠時，用個人現金補。 */
  move(userId: number, personId: unknown, to: unknown, own = false) {
    const c = this.ownStudio(userId), p = this.personOf(c, personId), d = this.dept(to), cost = moveCost(c);
    need(p.d !== d, '他已經在這個部門了');
    if (own) this.cover(userId, cost);
    this.spend(c, cost, `${personInfo(c.id, p.id).name}調到${DEPTS[d].name}`);
    p.d = d;
    this.recount(c);
    return { cost };
  }
  /** 請員工離職，空出座位；資遣費跟調職費一樣。 */
  fire(userId: number, personId: unknown, own = false) {
    const c = this.ownStudio(userId), p = this.personOf(c, personId), cost = moveCost(c);
    if (own) this.cover(userId, cost);
    this.spend(c, cost, `${personInfo(c.id, p.id).name}的資遣費`);
    c.people = c.people.filter((x) => x !== p);
    c.leaving = c.leaving.filter((x) => x.id !== p.id);
    this.recount(c);
    return { cost };
  }

  // ───────── 新手教學 ─────────

  /** 已經完成（或略過）的步驟；教學結束後回傳 null。 */
  guide(u: User): GuideStep[] | null {
    if (u.taught) return null;
    const list = this.studiosOf(u.id), s = u.stats;
    const done: Record<GuideStep, boolean> = {
      found: list.length > 0, hire: s.hire > 0, collect: s.collect > 0, trade: s.trade > 0,
      team: prosOf(this, u.id).length > 0 || (list.length > 0 && list.every((c) => !bestPicks(this, u, c).length)), // 沒有座位，或現在沒有划算的人可以簽時，不用卡在這一步
      build: s.build > 0 || list.some((c) => c.floors > 1),
    };
    return GUIDE.filter((k) => done[k] || u.skipped.includes(k));
  }
  skipStep(userId: number, step: unknown) {
    const u = this.user(userId);
    need(GUIDE.includes(step as GuideStep), '沒有這個步驟');
    if (!u.skipped.includes(step as string)) u.skipped.push(step as string);
    this.dirty.users.add(userId);
  }
  /** 結束教學；全部親手做完才有獎勵，只發一次。 */
  endGuide(userId: number) {
    const u = this.user(userId), reward = !u.taught && !u.skipped.length && this.guide(u)!.length === GUIDE.length ? GUIDE_REWARD : 0;
    u.taught = true;
    if (reward) this.addGems(u, reward, '新手教學');
    this.dirty.users.add(userId);
    return { reward };
  }

  // ───────── 每日任務與成就 ─────────

  today(u: User) {
    const day = dayIndex(this.meta.now);
    if (u.daily.day !== day) u.daily = { day, count: newStats(), paid: [], bonus: false };
    return u.daily;
  }
  /** 記錄玩家做了什麼，順便發放完成的任務與成就。 */
  count(userId: number, ...keys: (keyof Stats)[]) {
    const u = this.user(userId), d = this.today(u);
    for (const k of keys) { u.stats[k]++; d.count[k]++; }
    const list = tasksOf(u.id, d.day);
    for (const i of list) if (!d.paid.includes(i) && d.count[TASKS[i]!.key] >= TASKS[i]!.goal) { d.paid.push(i); this.addGems(u, TASK_REWARD, '每日任務'); }
    if (!d.bonus && d.paid.length === list.length) { d.bonus = true; this.addGems(u, TASK_BONUS, '每日任務全部完成'); }
    this.checkGoals(u);
    this.dirty.users.add(userId);
  }
  tasks(u: User) {
    const d = this.today(u);
    return { bonus: d.bonus, list: tasksOf(u.id, d.day).map((i) => ({ text: TASKS[i]!.text, goal: TASKS[i]!.goal, now: Math.min(TASKS[i]!.goal, d.count[TASKS[i]!.key]) })) };
  }
  progress(u: User): Progress {
    const all = this.studiosOf(u.id), team = prosOf(this, u.id), top = (f: (c: Company) => number) => Math.max(0, ...all.map(f));
    return {
      stats: u.stats, floors: top((c) => c.floors), staff: top(headcount), listed: all.some((c) => c.status === 'listed'), worth: this.networth(u.id), crowns: u.crowns, busts: u.busts,
      cards: u.met.length, ssr: u.met.filter((id) => talentById.get(id)!.rarity === 'SSR').length, maxStar: Math.max(0, ...team.map(starsOf)), holdings: this.holdings.get(u.id)?.size ?? 0,
    };
  }
  private checkGoals(u: User) {
    if (u.goals.length === GOALS.length) return;
    const p = this.progress(u);
    for (const g of GOALS) if (!u.goals.includes(g.id) && g.done(p)) {
      u.goals.push(g.id);
      this.addGems(u, g.reward, `成就：${g.name}`);
      this.dirty.users.add(u.id);
      this.onGoal(u.id, g.name, g.reward);
      this.onUserChange(u.id);
    }
  }
  onGoal: (userId: number, name: string, reward: number) => void = () => {};

  /** 記下玩家在線的時間點，給離線報告比較用。 */
  touch(userId: number) {
    const u = this.user(userId);
    u.seen = snap(this, userId);
    for (const c of this.studiosOf(userId)) { c.autoUsed = false; c.sway.away = calmSway(); }
    this.dirty.users.add(userId);
  }

  /** 調整薪資水準；減薪會讓士氣低落一段時間。 */
  setWage(userId: number, wage: unknown) {
    const c = this.ownStudio(userId);
    need(wage === 0 || wage === 1 || wage === 2, '沒有這個薪資水準');
    need(wage !== c.wage, `已經是${WAGES[c.wage]!.name}了`);
    this.applyWage(c, wage);
  }

  /** 換薪資水準；要先檢查過。 */
  applyWage(c: Company, wage: Wage) {
    if (wage < c.wage) c.moraleUntil = this.meta.now + CFG.payCutMs;
    c.wage = wage;
    this.dirty.companies.add(c.id);
    if (c.ownerId) this.onUserChange(c.ownerId);
  }

  build(userId: number, own = false) {
    const c = this.ownStudio(userId), cost = floorCost(c.floors, this.size(c));
    need(!c.buildUntil, '已經在加蓋了');
    if (own) this.cover(userId, cost);
    this.spend(c, cost, `加蓋 ${c.floors + 1} 樓`);
    c.buildUntil = this.meta.now + floorTimeMs(c) * (this.meta.gov.ruling === 'grind' ? 1 - GOV.build : 1);
    this.count(userId, 'build');
    this.listVersion++;
    return { cost, until: c.buildUntil };
  }

  // ───────── 突發抉擇、負債與倒閉 ─────────

  private makeOffer(c: Company) {
    const { seen } = this.user(c.ownerId!), small = this.meta.now - seen.t < CFG.offerAwayMs && this.rng.uniform() < CFG.offerSmall;
    const pool = GAMBLES.map((_, k) => k).filter((k) => !GAMBLES[k]!.tip && Boolean(GAMBLES[k]!.small) === small && (!GAMBLES[k]!.only || GAMBLES[k]!.only === c.industry) && !c.offered.includes(k));
    const gamble = !small && this.rng.uniform() < CFG.offerTip ? GAMBLES.findIndex((x) => x.tip) : this.pick(pool);
    c.offered = [...c.offered, gamble].slice(-CFG.offerSkip);
    // 賭注基準跟著公司規模走，最多一天的獲利；不然囤一大筆錢就能每次穩拿 8%。股價超過 bigPrice 後這個上限慢慢降到十小時，免得越有錢賭越大
    const base = Math.round((small ? CFG.offerSmallBet : 1) * Math.max(3000, c.ema * 10, Math.min(c.treasury, c.ema * 24 / this.size(c))));
    c.offer = { gamble, until: this.meta.now + CFG.offerTtlMs, base: GAMBLES[gamble]!.tip ? tipPrice(this, base) : base };
    this.dirty.companies.add(c.id);
    this.onUserChange(c.ownerId!);
  }
  private closeOffer(c: Company, missed = false) {
    const [a, b] = missed ? CFG.offerMissH : CFG.offerGapH;
    c.offer = null;
    c.nextOffer = this.meta.now + (a + (b - a) * this.rng.uniform()) * HOUR;
    this.dirty.companies.add(c.id);
    this.onUserChange(c.ownerId!);
  }
  offerView(c: Company) {
    if (!c.offer) return null;
    const { gamble, until, base } = c.offer, g = GAMBLES[gamble]!;
    return {
      title: g.title, text: g.text, until, small: Boolean(g.small),
      choices: g.choices.map((x) => {
        const { tier, label } = x, t = TIERS[tier], loss = Math.round(base * t.loss);
        return { tier, label, chance: this.chance(c, tier), pity: this.chance(c, tier) - this.chance(c, tier, 0), gain: Math.round(base * t.gain * this.luck(c)), loss, quit: Math.floor(c.people.length * t.quit), debt: loss > 0 && loss > c.treasury, win: this.extras(c, x, true, g.small), lose: tier === 'safe' ? [] : this.extras(c, x, false, g.small) };
      }),
    };
  }

  /** 金額以外的效果，寫成看得懂的句子；選之前和揭曉時用同一份。 */
  private extras(c: Company, x: Choice, win: boolean, small = false): Effect[] {
    const out: Effect[] = [], change = win ? x.boost : x.bane, hype = small ? 0 : TIERS[x.tier].hype * (win ? 1 : -1.2), sign = (n: number) => `${n > 0 ? '+' : '−'}${Math.round(Math.abs(n) * 100)}%`;
    if (change) out.push({ text: `營收 ${sign(change[0])}，持續 ${change[1]} 小時`, tone: win ? 'up' : 'down' });
    if (x.tier === 'buy') return [{ text: '馬上知道哪一檔股票會漲或會跌', tone: 'up' }, { text: `${INSIDER.ms / MINUTE} 分鐘內一定發生；很多人跟你對做的話，會漲不上去或跌不下去`, tone: 'up' }, { text: '全城會知道你有內線情報', tone: 'down' }];
    if (win && x.picks) out.push({ text: `${x.picks} 檔股票會真的上漲，選完就告訴你是哪${x.picks > 1 ? '幾檔' : '一檔'}`, tone: 'up' });
    if (c.status === 'listed' && hype) out.push({ text: `自家股價 ${sign(hype)}`, tone: win ? 'up' : 'down' });
    return out;
  }
  /** 挑幾檔股票，十五分鐘內真的漲上去；消息晚五分鐘才公開，讓選的人有時間先買。 */
  private risers(c: Company, n: number) {
    const { meta, rng } = this, pool = this.active().filter((x) => x.status === 'listed' && x.id !== c.id && !isTipped(this, x.id) && !meta.crises.some((k) => k.id === x.id)), picks: { c: Company; pct: number }[] = [];
    while (picks.length < n && pool.length) picks.push({ c: pool.splice(Math.floor(rng.uniform() * pool.length), 1)[0]!, pct: 0.08 + 0.08 * rng.uniform() });
    for (const p of picks) meta.drifts.push({ target: 'price', id: p.c.id, perMs: Math.log(1 + p.pct) / (15 * MINUTE), from: meta.now + MINUTE, until: meta.now + 16 * MINUTE }), meta.tips.push({ id: p.c.id, dir: 0, by: c.ownerId!, from: meta.now + 5 * MINUTE, until: meta.now + 16 * MINUTE });
    return picks;
  }

  /** 黑馬賭贏時多拿一半。 */
  private luck = (c: Company) => (this.dog(c.ownerId!) >= DOG_MIN ? DOG_WIN : 1);
  /** 連敗保底疊在專長上面，不受專長上限限制，最高到 100%。 */
  private chance = (c: Company, tier: Tier, cold = c.cold) => Math.min(1, TIERS[tier].chance + (tier === 'safe' ? 0 : skillSum(c.team, 'luck') + cold * CFG.offerPity));

  /** 選擇突發事件的做法；choice 是 null 代表跳過。 */
  decide(userId: number, choice: unknown, own = false) {
    const c = this.ownStudio(userId);
    need(c.offer, '這個機會已經過去了');
    const { gamble, base } = c.offer, g = GAMBLES[gamble]!;
    if (choice === null) { this.closeOffer(c); return null; }
    need(typeof choice === 'number' && Number.isInteger(choice) && g.choices[choice], '沒有這個選項');
    if (g.choices[choice]!.tier === 'buy') return this.buyTip(userId, c, g.title, Math.round(base * TIERS.buy.loss), own);
    const pick = g.choices[choice]!, tier: Tier = pick.tier, t = g.small ? { ...TIERS[tier], hype: 0 } : TIERS[tier]; // 小事不影響自家股價
    const win = this.rng.uniform() < this.chance(c, tier), delta = Math.round(base * (win ? t.gain * this.luck(c) : -t.loss));
    if (tier !== 'safe') c.cold = win ? 0 : c.cold + 1; // 穩穩來和跳過不算輸贏
    c.treasury = round2(c.treasury + delta);
    if (delta > 0) c.tally.income += delta; else c.tally.spent -= delta;
    const quit = win ? 0 : Math.min(Math.floor(c.people.length * t.quit), Math.max(0, c.people.length - 1));
    for (let i = 0; i < quit; i++) { const p = this.pick(c.people); c.people = c.people.filter((x) => x !== p); }
    if (quit) this.recount(c);
    if (c.status === 'listed' && t.hype) {
      const span = 10 * MINUTE;
      this.meta.drifts.push({ target: 'price', id: c.id, perMs: ((win ? 1 : -1.2) * t.hype) / span, until: this.meta.now + span });
    }
    if (c.treasury < 0 && !c.debtUntil) c.debtUntil = this.meta.now + CFG.debtMs;
    else this.clearDebt(c);
    const picks = win && pick.picks ? this.risers(c, pick.picks) : [], change = win ? pick.boost : pick.bane;
    if (change) this.addBuff(c, g.title, change[0], change[1]);
    const hype = c.status === 'listed' ? t.hype * (win ? 1 : -1.2) : 0, impact = [...(change ? [onSales(change[0], { hours: change[1] })] : []), ...(hype ? [onPrice(grow(hype), { about: true })] : [])];
    const text = (win ? pick.win : pick.lose!).replace('{p}', picks.map((p) => `「${p.c.name}」`).join('')), tone = win ? 'up' as const : 'down' as const;
    if (picks.length) this.meta.queue.push({ t: this.meta.now + 5 * MINUTE, kind: 'gamble', tone, text: `${c.name}${text}`, companyId: picks[0]!.c.id, impact: picks.map((p) => onPrice((1 + p.pct) ** (4 / 15) - 1, { of: p.c })) }); // 發布時漲了十五分鐘裡的四分鐘
    else if (tier !== 'safe' && !g.small) this.event('gamble', tone, `${c.name}${text}`, c, { impact });
    const effects: Effect[] = [
      { text: `公司現金 ${delta >= 0 ? '+' : '−'}${Math.abs(delta).toLocaleString('zh-TW')}`, tone },
      ...picks.map((p) => ({ text: `${p.c.name}未來 15 分鐘約漲 ${Math.round(p.pct * 100)}%`, tone: 'up' as const, companyId: p.c.id })),
      ...this.extras(c, { ...pick, picks: 0 }, win, g.small),
      ...(quit ? [{ text: `員工 −${quit}`, tone: 'down' as const }] : []),
    ];
    this.log(userId, `${g.title}・${pick.label}：${text.replace(/^的/, '')}`, c, delta);
    for (const e of effects.slice(1)) this.log(userId, e.text, e.companyId ? this.company(e.companyId) : c, null, e.tone);
    this.closeOffer(c);
    if (tier === 'safe') this.count(userId, 'decide');
    else this.count(userId, 'decide', win ? 'win' : 'lose');
    return { win, tier, delta, quit, text, debt: c.treasury < 0, effects };
  }

  /** 買內線情報：內容只回給買的人，全城只知道是誰買的。own：公司現金不夠時，差額從老闆的個人現金付。 */
  private buyTip(userId: number, c: Company, title: string, cost: number, own: boolean) {
    const u = this.user(userId), { c: x, ...tip } = pickTip(this, userId), up = tip.move > 0, tone = up ? 'up' as const : 'down' as const, minutes = INSIDER.ms / MINUTE;
    if (own) this.cover(userId, cost);
    need(c.treasury >= cost, '公司現金不夠');
    c.treasury = round2(c.treasury - cost);
    c.tally.spent += cost;
    this.clearDebt(c);
    this.meta.insider.push(tip);
    this.log(userId, `${title}：買情報`, c, -cost);
    this.log(userId, `情報：${x.name} ${minutes} 分鐘內至少${up ? '漲' : '跌'} ${Math.round(Math.abs(grow(tip.move)) * 100)}%`, x, null, tone);
    this.event('insider', null, `${u.name}得到內線情報！${minutes} 分鐘內有一檔股票會大漲或大跌`);
    this.closeOffer(c);
    this.count(userId, 'decide');
    const effects: Effect[] = [
      { text: `${x.name} ${minutes} 分鐘內至少${up ? '漲' : '跌'} ${Math.round(Math.abs(grow(tip.move)) * 100)}%`, tone, companyId: x.id },
      { text: `股價 ${this.price(x).toFixed(2)} → ${goalOf(tip, x).toFixed(2)}`, tone },
      { text: up ? '很多人做空的話，會漲不上去' : '很多人做多的話，會跌不下去', tone: 'down', companyId: x.id },
      { text: `公司現金 −${cost.toLocaleString('zh-TW')}`, tone: 'down' },
    ];
    return { win: true, tier: 'buy' as const, delta: -cost, quit: 0, text: '買到內線情報', debt: false, effects };
  }

  private clearDebt(c: Company) {
    if (c.debtUntil && c.treasury >= 0) c.debtUntil = 0;
    this.dirty.companies.add(c.id);
  }

  /** 東山再起金：看全部身家，不只看現金；不然把現金換成股票再故意倒閉就能一直領。回傳補了多少。 */
  comeback(u: User, c: Company) {
    cutForBust(this, u);
    const gift = round2(CFG.comeback - this.networth(u.id) - debtOf(u)); // 欠款、負的現金不算，不然欠越多補越多
    if (gift <= 0) return 0;
    this.grant(u, gift);
    this.credit(u.id, gift, 'comeback', c);
    return gift;
  }

  /** 公司倒閉：下市、股票歸零；老闆領東山再起金重新開始。 */
  goBust(c: Company, text: string) {
    for (const o of [...this.orders.values()]) if (o.companyId === c.id) this.dropOrder(o);
    for (const [uid, m] of this.holdings) {
      const h = m.get(c.id);
      if (!h) continue;
      this.setHolding(uid, c.id, 0, 0);
      this.user(uid).realized = round2(this.user(uid).realized - h.cost);
      this.credit(uid, 0, 'bust', c, h.qty, 0, { cost: h.cost, bought: h.bought });
    }
    settleShorts(this, c, 0, 'bust');
    settleLevers(this, c, 0, 'bust');
    const listed = c.status === 'listed', beaten = c.wind;
    breakPacts(this, c);
    scatter(this, c); // 人才各自離開，先休息一天再找工作
    this.meta.battles = this.meta.battles.filter((b) => b.companyId !== c.id);
    this.meta.claims = this.meta.claims.filter((k) => k.companyId !== c.id);
    c.team = [];
    c.loan = c.callUntil = c.due = 0;
    c.status = 'retired';
    c.offer = c.trouble = c.wind = null;
    c.plot = newPlot();
    c.gang = newGang();
    c.debtUntil = 0;
    this.live.m.delete(c.id);
    this.live.h.delete(c.id);
    this.meta.hot = this.meta.hot.filter((h) => h.id !== c.id);
    this.dirty.companies.add(c.id);
    this.listVersion++;
    this.event('bust', 'down', text.replace('{c}', c.name), c, listed ? { impact: [{ text: '股價歸零', tone: 'down' }] } : {});
    if (c.ownerId) {
      this.log(c.ownerId, `${c.name}倒閉了`, c, null, 'down');
      const u = this.user(c.ownerId);
      u.busts++;
      if (!this.studiosOf(u.id).length) u.safeUntil = this.meta.now + ARENA.rebirthMs;
      if (u.insured) { u.insured = false; u.saved = { floors: c.floors, people: c.people.length }; this.notice(u.id, '破產保險生效：下一間公司會保留一半的樓層與員工', 'up', { tab: 'company' }); }
      if (!this.studiosOf(u.id).length) u.group = null;
      this.dirty.users.add(u.id);
      this.comeback(u, c);
      u.aid = Math.max(0, Math.min(u.aid, this.networth(u.id))); // 補助賠光了就不用再扣
      this.onUserChange(u.id);
    }
    if (beaten) reward(this, c, beaten.value);
    if (listed) this.refill();
  }

  /** 電腦公司不夠時補上新的：市場至少 20 家，而且電腦公司至少 8 家。 */
  refill() {
    const on = this.active().filter((c) => c.status === 'listed'), npcs = on.filter((c) => c.kind === 'npc').length;
    if (on.length < CFG.marketSize || npcs < CFG.minNpc) this.spawnNpc();
  }
  /** 遞補一間新的電腦公司。 */
  private spawnNpc() {
    const used = new Set(this.active().map((c) => c.name)), rivals = this.active().filter((c) => c.kind === 'npc');
    const all: [string, IndustryId, string][] = [...NEWCOMERS, ...NPC.map((n): [string, IndustryId, string] => [n[0], n[1], n[4]])];
    const [name, industry, motto] = this.pick(all.filter((n) => !used.has(n[0])));
    const average = rivals.length ? rivals.reduce((n, c) => n + c.fund, 0) / rivals.length : 200_000;
    const c = this.blankCompany('npc', name, industry, motto), price = 40 + 100 * this.rng.uniform();
    c.status = 'listed';
    c.fund = average * (0.5 + 0.6 * this.rng.uniform());
    c.report = c.fund;
    c.shares = Math.round((c.fund * CFG.peDays) / price);
    c.lp = c.mean = Math.log(this.fairPrice(c));
    c.dayOpen = this.price(c);
    c.listedAt = this.meta.now;
    this.event('ipo', 'up', `新公司「${name}」遞補上市`, c);
  }

  /** 電腦公司爆發財務危機：先重挫，幾小時後不是倒閉就是大反彈。 */
  spawnCrisis() {
    const { rng, meta } = this, now = meta.now;
    meta.nextCrisis = now + (CFG.crisisMinDays + (CFG.crisisMaxDays - CFG.crisisMinDays) * rng.uniform()) * DAY;
    const pool = this.active().filter((c) => c.kind === 'npc' && c.id !== meta.mega?.companyId && !isTipped(this, c.id) && !meta.hot.some((h) => h.id === c.id) && !meta.crises.some((x) => x.id === c.id));
    if (!pool.length) return null;
    const c = this.lively(pool, 1.5), span = (40 + 60 * rng.uniform()) * MINUTE;
    meta.drifts.push({ target: 'price', id: c.id, perMs: (CRASH[0] + (CRASH[1] - CRASH[0]) * rng.uniform()) / span, until: now + span });
    const crisis = { id: c.id, until: now + (3 + 6 * rng.uniform()) * HOUR, dies: rng.uniform() < CFG.crisisDeath };
    meta.crises.push(crisis);
    this.event('crisis', 'down', this.pick(BUST.crisis).replace('{c}', c.name), c, { impact: [priceBetween(...CRASH)] });
    return { company: c, ...crisis };
  }
  private settleCrises() {
    const { meta, rng } = this, due = meta.crises.filter((x) => x.until <= meta.now);
    if (!due.length) return;
    meta.crises = meta.crises.filter((x) => x.until > meta.now);
    for (const x of due) {
      const c = this.companies.get(x.id);
      if (!c || c.status !== 'listed') continue;
      if (x.dies) { this.goBust(c, this.pick(BUST.dead)); continue; }
      const span = 12 * MINUTE;
      meta.drifts.push({ target: 'price', id: c.id, perMs: (REBOUND[0] + (REBOUND[1] - REBOUND[0]) * rng.uniform()) / span, until: meta.now + span });
      c.lendAt = meta.now + SHORT.savedMs;
      this.event('crisis', 'up', this.pick(BUST.saved).replace('{c}', c.name), c, { impact: [priceBetween(...REBOUND)] });
    }
  }

  /** 上市：發行新股，資金進公司；市場超過 20 家時換掉一間電腦公司。 */
  ipo(userId: number, pct: unknown) {
    const c = this.ownStudio(userId);
    need(!c.debtUntil, '公司還在負債，先把錢補上');
    need(c.status === 'private', '已經上市了');
    need(!c.wind, '先還清股東的錢，才能重新上市');
    need(c.relistAt <= this.meta.now, `被打到下市後 ${DOOM.relistMs / DAY} 天才能重新上市`);
    need(c.floors >= CFG.ipoFloors, `大樓要蓋到 ${CFG.ipoFloors} 層才能上市`);
    need(typeof pct === 'number' && pct >= CFG.ipoMinPct && pct <= CFG.ipoMaxPct, `釋股比例要在 ${CFG.ipoMinPct * 100}% 到 ${CFG.ipoMaxPct * 100}% 之間`);
    const value = this.fairValue(c);
    const founder = Math.max(1000, Math.min(Math.round(value / CFG.ipoPrice), Math.round((c.oldShares || CFG.ipoShares) * (1 - pct))));
    const issued = Math.round((founder * pct) / (1 - pct));
    const price = value / founder;
    const raised = round2(issued * price * (1 - underwriteFee(c)));
    c.founderShares = founder;
    c.shares = founder + issued;
    c.treasury = round2(c.treasury + raised);
    addMoney(this, c, raised);
    c.tally.raised += raised;
    c.lp = c.mean = Math.log(price);
    c.tide = c.tideMean = 0;
    c.peak = { v: c.mean, t: this.meta.now };
    c.dayOpen = this.price(c);
    c.report = c.ema * 24;
    c.status = 'listed';
    c.trust = DOOM.full;
    c.foes = [];
    c.plot = newPlot();
    c.gang = newGang();
    c.listedAt = c.lastRaise = this.meta.now;
    this.dirty.companies.add(c.id);
    this.listVersion++;
    this.log(userId, '上市募得資金', c, raised);
    this.event('ipo', 'up', `${c.name}敲鐘上市，發行價 ${this.price(c).toFixed(2)}，募得 ${Math.round(raised).toLocaleString('zh-TW')}`, c, { impact: [onSales(LISTED.sign)] });
    this.trimMarket();
    this.onUserChange(userId);
    return { raised, price: this.price(c), issued };
  }

  raise(userId: number, pct: unknown) {
    const c = this.ownStudio(userId);
    need(!c.debtUntil, '公司還在負債，先把錢補上');
    need(c.status === 'listed', '上市後才能增資');
    need(typeof pct === 'number' && pct >= CFG.raiseMinPct && pct <= CFG.raiseMaxPct, `增資比例要在 ${CFG.raiseMinPct * 100}% 到 ${CFG.raiseMaxPct * 100}% 之間`);
    need(this.meta.now - c.lastRaise >= CFG.raiseCooldownMs, '距離上次募資還不到 3 天');
    const issued = Math.round((c.shares * pct) / (1 - pct));
    need(c.founderShares / (c.shares + issued) >= CFG.founderFloor, `增資後你的持股會低於 ${CFG.founderFloor * 100}%`);
    const price = Math.min(this.price(c), this.average(c)); // 拉高股價再增資沒有好處
    const raised = round2(issued * price * (1 - underwriteFee(c)));
    c.shares += issued;
    c.treasury = round2(c.treasury + raised);
    addMoney(this, c, raised);
    c.tally.raised += raised;
    c.lastRaise = this.meta.now;
    this.dirty.companies.add(c.id);
    this.listVersion++;
    this.log(userId, '增資募得資金', c, raised);
    this.event('raise', null, `${c.name}增資發行 ${issued.toLocaleString('zh-TW')} 股，募得 ${Math.round(raised).toLocaleString('zh-TW')}`, c, { impact: [{ text: `原股東持股比例稀釋 ${Math.round(pct * 100)}%`, tone: 'down' }] });
    this.onUserChange(userId);
    return { raised, price, issued };
  }

  private trimMarket() {
    const listed = this.active().filter((c) => c.status === 'listed');
    const npcs = listed.filter((c) => c.kind === 'npc');
    if (listed.length <= CFG.marketSize || npcs.length <= CFG.minNpc) return;
    const value = (c: Company) => (this.heldTotal(c.id) + shortsOn(this, c.id).reduce((n, x) => n + x.s.qty, 0) + leversOn(this, c.id).reduce((n, x) => n + x.l.qty, 0)) * this.price(c);
    // 大事件倒數中、內線情報點到、危機中、一天內被買過新聞或剛由創投接手的不換；換掉玩家持股市值最少的，同樣都沒人持有時換掉市值最小的
    const fair = npcs.filter((c) => c.id !== this.meta.mega?.companyId && !isTipped(this, c.id) && !this.meta.crises.some((x) => x.id === c.id) && !this.meta.ads.some((a) => a.target === c.id && this.meta.now - a.t < DAY) && this.meta.now - c.dealAt > 7 * DAY);
    if (!fair.length) return;
    const out = fair.sort((a, b) => value(a) - value(b) || a.shares * this.price(a) - b.shares * this.price(b))[0]!;
    for (const o of [...this.orders.values()]) if (o.companyId === out.id) this.dropOrder(o);
    const price = round2(this.plainPrice(out) * (1 + CFG.buyoutPremium));
    for (const [uid, m] of this.holdings) {
      const h = m.get(out.id);
      if (!h) continue;
      this.setHolding(uid, out.id, 0, 0);
      this.user(uid).realized = round2(this.user(uid).realized + h.qty * price - h.cost);
      this.credit(uid, round2(h.qty * price), 'buyout', out, h.qty, price, { cost: h.cost, bought: h.bought });
    }
    settleShorts(this, out, this.plainPrice(out), 'retire');
    settleLevers(this, out, this.plainPrice(out), 'retire');
    out.status = 'retired';
    this.live.m.delete(out.id);
    this.live.h.delete(out.id);
    this.dirty.companies.add(out.id);
    this.event('retire', null, `${out.name}讓出席位下市，持股以 ${price.toFixed(2)} 收購`, out, { impact: [{ text: `收購價比市價多 ${Math.round(CFG.buyoutPremium * 100)}%`, tone: 'up' }] });
  }

  // ───────── 買賣 ─────────

  private buyLimit(userId: number, c: Company) {
    const float = this.float(c), mine = this.holding(userId, c.id).qty;
    return { available: float - this.heldTotal(c.id), cap: Math.floor(float * CFG.holdCap) - mine };
  }

  trade(userId: number, companyId: number, side: unknown, rawQty: unknown, seen?: unknown) {
    const u = this.user(userId), c = this.listed(companyId);
    need(side === 'buy' || side === 'sell', '請選擇買進或賣出');
    need(c.ownerId !== userId, '老闆不能買賣自家股票');
    need(!banned(this, userId, c.id), '你剛買過這家公司的新聞，半小時內不能買賣它的股票');
    if (side === 'buy') needBuy(this, userId, c);
    const qty = int(rawQty, '股數要是 1 以上的整數', MOST);
    needSeen(this.price(c), seen, side === 'buy' ? 'up' : 'down');
    const price = this.deal(userId, c, side, qty);
    const gross = round2(price * qty), fee = round2(gross * CFG.fee);
    let sale: GainView | undefined;
    if (side === 'buy') {
      needClear(u);
      const { available, cap } = this.buyLimit(userId, c);
      need(!u.shorts[c.id], '你正在做空這檔股票，先回補才能買進');
      need(qty <= available, `市場上只剩 ${available.toLocaleString('zh-TW')} 股`);
      need(qty <= cap, `每人最多持有流通股的 ${CFG.holdCap * 100}%，你還能買 ${Math.max(0, cap).toLocaleString('zh-TW')} 股`);
      need(u.cash >= gross + fee, `現金不夠，照現在的股價最多買 ${maxBuy(u.cash, this.price(c), this.float(c), Math.min(available, cap), this.prior(userId, c.id, 'buy'), xOf(c)).toLocaleString('zh-TW')} 股`);
      this.fillBuy(userId, c, qty, price, gross + fee);
    } else {
      const free = this.holding(userId, c.id).qty - this.lockedQty(userId, c.id);
      need(qty <= free, `可賣的只有 ${free.toLocaleString('zh-TW')} 股`);
      sale = this.fillSell(userId, c, qty, price, gross - fee);
    }
    this.count(userId, 'trade');
    return { side, qty, price, fee, sale, total: round2(side === 'buy' ? gross + fee : gross - fee) };
  }

  /** 立即成交的單價：含大量交易費，和自己把股價推動的部分。 */
  deal = (userId: number, c: Company, side: 'buy' | 'sell', qty: number) => execPrice(this.price(c), side, qty, this.float(c), this.prior(userId, c.id, side), xOf(c));

  private fills = new Map<string, { t: number; qty: number }[]>(); // 最近一小時的成交，只用來算滑價
  /** 同一人、同一檔、同一方向最近一小時已經成交的股數。 */
  prior(userId: number, companyId: number, side: 'buy' | 'sell') {
    return (this.fills.get(`${userId}:${companyId}:${side}`) ?? []).reduce((n, f) => n + (this.meta.now - f.t < CFG.slipMs ? f.qty : 0), 0);
  }
  filled(userId: number, companyId: number, side: 'buy' | 'sell', qty: number) {
    const key = `${userId}:${companyId}:${side}`;
    this.fills.set(key, [...(this.fills.get(key) ?? []).filter((f) => this.meta.now - f.t < CFG.slipMs), { t: this.meta.now, qty }]);
  }

  private fillBuy(userId: number, c: Company, qty: number, price: number, total: number) {
    this.filled(userId, c.id, 'buy', qty);
    const h = this.holding(userId, c.id);
    this.setHolding(userId, c.id, h.qty + qty, round2(h.cost + total), addBuy(h, this.meta.now));
    this.credit(userId, -round2(total), 'buy', c, qty, price);
    pushBy(this, c, 1, qty, 'open');
  }
  private fillSell(userId: number, c: Company, qty: number, price: number, total: number): GainView {
    this.filled(userId, c.id, 'sell', qty);
    const h = this.holding(userId, c.id), u = this.user(userId);
    const gain = round2(total - (h.cost * qty) / h.qty);
    u.realized = round2(u.realized + gain);
    this.setHolding(userId, c.id, h.qty - qty, round2(h.cost * (1 - qty / h.qty)), h.bought);
    this.credit(userId, round2(total), 'sell', c, qty, price, { cost: round2(round2(total) - gain), quote: this.price(c), bought: h.bought });
    const row = this.dirty.ledger.at(-1)!;
    pushBy(this, c, 1, qty, 'close');
    return gainView(row, c.name);
  }

  placeOrder(userId: number, companyId: number, side: unknown, rawQty: unknown, rawLimit: unknown) {
    const u = this.user(userId), c = this.listed(companyId);
    need(side === 'buy' || side === 'sell', '請選擇買進或賣出');
    need(c.ownerId !== userId, '老闆不能買賣自家股票');
    const qty = int(rawQty, '股數要是 1 以上的整數', MOST);
    need(typeof rawLimit === 'number' && rawLimit > 0 && rawLimit < 1e7, '請輸入價格');
    const limit = round2(rawLimit);
    need(limit > 0, '請輸入價格');
    need(this.userOrders(userId).length < CFG.maxOrders, `最多同時掛 ${CFG.maxOrders} 張單`);
    const o: Order = { id: this.nextId.order, userId, companyId, side, qty, limit, createdAt: this.meta.now };
    if (side === 'buy') {
      needClear(u);
      needBuy(this, userId, c);
      need(!u.shorts[c.id], '你正在做空這檔股票，先回補才能買進');
      need(qty <= this.buyLimit(userId, c).cap, `每人最多持有流通股的 ${CFG.holdCap * 100}%`);
      need(u.cash >= this.reserve(o), '現金不夠');
      u.cash = round2(u.cash - this.reserve(o));
      this.dirty.users.add(userId);
    } else {
      need(qty <= this.holding(userId, c.id).qty - this.lockedQty(userId, c.id), '可賣的股數不夠');
    }
    this.nextId.order++;
    this.orders.set(o.id, o);
    this.dirty.orders.add(o.id);
    this.onUserChange(userId);
    return o;
  }

  cancelOrder(userId: number, orderId: number) {
    const o = this.orders.get(orderId);
    need(o && o.userId === userId, '找不到這張掛單', 404);
    this.dropOrder(o);
  }

  dropOrder(o: Order) {
    this.orders.delete(o.id);
    this.dirty.orders.add(o.id);
    if (o.side === 'buy') {
      const u = this.user(o.userId);
      u.cash = round2(u.cash + this.reserve(o));
      this.dirty.users.add(u.id);
    }
    this.onUserChange(o.userId);
  }

  private matchOrders() {
    for (const o of [...this.orders.values()]) {
      const c = this.company(o.companyId);
      if (this.meta.now - o.createdAt > CFG.orderTtlMs) {
        this.dropOrder(o);
        this.dirty.ledger.push({ userId: o.userId, t: this.meta.now, kind: 'expire', amount: 0, companyId: c.id, qty: o.qty, price: o.limit });
        continue;
      }
      if (banned(this, o.userId, c.id) || (o.side === 'buy' && shunned(this, o.userId, c))) continue;
      const price = this.deal(o.userId, c, o.side, o.qty);
      const gross = round2(price * o.qty), fee = round2(gross * CFG.fee);
      if (o.side === 'buy') {
        if (price > o.limit) continue;
        const { available, cap } = this.buyLimit(o.userId, c);
        if (o.qty > available) continue; // 等別人賣出
        this.dropOrder(o);
        if (o.qty <= cap) this.fillBuy(o.userId, c, o.qty, price, gross + fee);
      } else if (price >= o.limit) {
        this.dropOrder(o);
        const gain = Math.round(this.fillSell(o.userId, c, o.qty, price, gross - fee).gain!);
        this.notice(o.userId, `「${c.name}」到價賣出 ${o.qty.toLocaleString('zh-TW')} 股，這筆${gain < 0 ? '賠' : '賺'} ${Math.abs(gain).toLocaleString('zh-TW')}`, gain < 0 ? 'down' : 'up', { tab: 'assets' });
      }
    }
  }

  setHolding(userId: number, companyId: number, qty: number, cost: number, bought: Bought = null) {
    let m = this.holdings.get(userId);
    if (!m) this.holdings.set(userId, (m = new Map()));
    if (qty > 0) m.set(companyId, { qty, cost, bought });
    else m.delete(companyId);
    this.dirty.holdings.add(`${userId}:${companyId}`);
  }

  credit(userId: number, amount: number, kind: LedgerRow['kind'], c: Company | null, qty = 0, price = 0, extra: Pick<LedgerRow, 'cost' | 'quote' | 'bought' | 'short' | 'lever'> = {}) {
    const u = this.user(userId);
    if (amount > 0 || kind !== 'unlever') u.cash = round2(u.cash + amount); // 槓桿賠的錢 owe.ts 的 charge 已經扣了
    if (kind === 'dividend') u.dividends = round2(u.dividends + amount);
    this.dirty.users.add(userId);
    this.dirty.ledger.push({ userId, t: this.meta.now, kind, amount: round2(amount), companyId: c?.id ?? null, qty, price, ...extra });
    skim(this, u, amount, kind);
    this.onUserChange(userId);
  }

  private payDividend(c: Company, perShare: number) {
    chargeShorts(this, c, perShare);
    for (const [uid, m] of this.holdings) {
      const h = m.get(c.id);
      const amount = h ? round2(h.qty * perShare * (1 + skillAll(this.studiosOf(uid), 'divi'))) : 0; // 人才專長多領的由系統出
      if (h && amount > 0) this.credit(uid, amount, 'dividend', c, h.qty, 0);
    }
  }

  // ───────── 時間推進 ─────────

  /** 推進到指定時間。停機後補跑時用較大的步長。 */
  advance(to: number, maxStep = MINUTE) {
    while (this.meta.now < to) this.step(Math.min(maxStep, to - this.meta.now));
  }

  private step(dt: number) {
    const { rng, meta } = this;
    const prev = meta.now, now = (meta.now = prev + dt);
    const days = dt / DAY, root = Math.sqrt(days);

    const keep = decay(CFG.cycleHalfLifeH, dt), spread = Math.sqrt(1 - keep * keep);
    const offset = (CFG.newsPerHour * MEME_SHARE * (SWAY[0] + SWAY[1] / 2) * dt) / HOUR;
    for (const i of INDUSTRY_IDS) meta.cycles[i] = meta.cycles[i] * keep + INDUSTRIES[i].amp * (spread * rng.normal() - offset * MEME_BIAS[i]);
    const moved = new Map<number, number>(); // 這一步由事件直接推動的漲跌，算大盤時要計入
    const tides = new Map<number, number>(), wash = (c: Company, move: number) => { c.lp += move; c.tide += move; for (const m of [moved, tides]) m.set(c.id, (m.get(c.id) ?? 0) + move); };
    if (meta.drifts.length) {
      for (const d of meta.drifts) {
        const move = d.perMs * Math.max(0, Math.min(now, d.until) - Math.max(prev, d.from ?? 0));
        if (!move) continue;
        if (d.target === 'industry') meta.cycles[d.id as IndustryId] += move;
        else {
          const c = this.companies.get(d.id as number);
          if (!c || c.status === 'retired') continue;
          if (d.target === 'company') c.fund *= Math.exp(move);
          else if (d.target === 'tide') wash(c, move);
          else { c.lp += move; c.hype += move * (d.keep ?? 1); moved.set(c.id, (moved.get(c.id) ?? 0) + move); }
        }
      }
      meta.drifts = meta.drifts.filter((d) => d.until > now);
    }

    if (meta.bull) for (const c of this.companies.values()) if (c.status === 'listed') wash(c, bullPerMs(this, c.industry) * dt);

    const bang = settleMega(this);
    if (bang) moved.set(bang.id, (moved.get(bang.id) ?? 0) + bang.move);

    const market = CFG.marketVol * root * rng.normal();
    const sector = Object.fromEntries(INDUSTRY_IDS.map((i) => [i, INDUSTRIES[i].vol * 0.5 * root * rng.normal()]));
    const settle = 1 - decay(12, dt), pull = 1 - decay(CFG.priceHalfLifeH, dt), emaKeep = decay(CFG.emaHalfLifeH, dt), hypeKeep = decay(CFG.hypeHalfLifeH, dt), tideKeep = decay(WAVE.fadeH, dt), whimKeep = decay(CFG.whimHalfLifeH, dt), forceKeep = decay(FORCE.halfH, dt), whimStep = Math.sqrt(1 - whimKeep * whimKeep);
    const broke: Company[] = [];
    let capBefore = 0, capAfter = 0;
    for (const c of this.companies.values()) {
      if (c.status === 'retired') continue;
      if (c.kind === 'npc') {
        c.fund *= Math.exp(INDUSTRIES[c.industry].grow * days + 0.012 * root * rng.normal());
      } else {
        if (c.buildUntil && now >= c.buildUntil) {
          c.buildUntil = 0;
          c.floors++;
          this.dirty.companies.add(c.id);
          this.listVersion++;
          this.log(c.ownerId!, `${c.floors} 樓完工，多了 ${CFG.seatsPerFloor} 個座位`, c, null, 'up');
          this.event('floor', 'up', `${c.name}加蓋完工，現在有 ${c.floors} 層樓`, c, { impact: [{ text: `座位 +${CFG.seatsPerFloor}`, tone: 'up' }] });
          this.onUserChange(c.ownerId!);
        }
        if (c.buffs.length && c.buffs.some((b) => b.until <= now)) { c.buffs = c.buffs.filter((b) => b.until > now); this.onUserChange(c.ownerId!); }
        if (c.offer ? now >= c.offer.until : now >= c.nextOffer && this.studioOf(c.ownerId!) === c) c.offer ? this.closeOffer(c, true) : this.makeOffer(c); // 只有第一間公司會遇到突發事件
        if (c.debtUntil && now >= c.debtUntil) this.sweep(c);
        if (c.debtUntil && now >= c.debtUntil) { broke.push(c); continue; }
        bankStep(this, c, dt);
        if (c.status as string === 'retired') continue;
        const rate = this.rate(c);
        const full = c.lastCollect + this.offlineCap(c);
        if (now >= full && c.pending >= 1 && (!c.autoUsed || skillSum(c.team, 'auto') || this.vip(c.ownerId))) { // 每次離線免費自動收成一次；貓主任和月卡不限次數
          c.autoUsed = true;
          this.at(c.id, () => this.collect(c.ownerId!, true)); c.ema = c.ema * emaKeep + this.outlook(c) * (1 - emaKeep); c.works *= emaKeep; }
        else {
        const h = (Math.max(0, Math.min(now, full) - prev) - darkFor(c, prev, Math.min(now, full))) / HOUR, wages = rate > 0 ? payroll(c) : revenue(c, this.cycle(c.industry) * this.boost(c)) * this.morale(c); // 賺不夠發薪水時，營收全部拿去發薪水
        c.pending += rate * h;
        c.tally.income += (rate + wages) * h;
        c.tally.spent += wages * h;
        c.works *= emaKeep;
        c.ema = c.ema * emaKeep + this.outlook(c) * (now > full ? CFG.idleRate : 1) * (1 - emaKeep);
        }
      }
      if (c.status !== 'listed') { if (c.leap) leapStep(this, c); continue; }
      const own = INDUSTRIES[c.industry].vol * 0.8 * root * rng.normal();
      const before = Math.exp(c.lp - (moved.get(c.id) ?? 0));
      if (c.kind === 'studio') { const jump = leapStep(this, c); if (jump) { c.lp += jump; moved.set(c.id, (moved.get(c.id) ?? 0) + jump); } }
      c.hype *= hypeKeep;
      c.tide *= tideKeep;
      if (c.bulls || c.bears) { c.bulls *= forceKeep; c.bears *= forceKeep; if (c.bulls + c.bears < 1e-6) c.bulls = c.bears = 0; }
      if (c.kind === 'npc') { const mood = c.whim * (whimKeep - 1) + INDUSTRIES[c.industry].whim * whimStep * rng.normal(); c.whim += mood; c.lp += mood; }
      const back = (Math.log(this.fairPrice(c)) + c.hype + c.tide + c.whim + smear(this, c) + rumor(this, c) - c.lp) * pull, tide = market + sector[c.industry]!;
      c.lp += back + tide + own;
      if (meta.insider.length) { const add = keepTip(this, c, prev); c.lp += add; c.hype += add; }
      if (c.kind === 'studio') for (const k of [c.sway.away, c.sway.day]) { const wave = tides.get(c.id) ?? 0; k.event += (moved.get(c.id) ?? 0) - wave; k.market += tide + wave; k.noise += own; k.value += back; }
      c.mean += (c.lp - c.mean) * settle;
      c.tideMean += (c.tide - c.tideMean) * settle;
      if (c.mean - c.tideMean >= c.peak.v || this.meta.now - c.peak.t > BUYBACK.peakMs) c.peak = { v: c.mean - c.tideMean, t: this.meta.now };
      capBefore += c.shares * before;
      capAfter += c.shares * Math.exp(c.lp);
      for (const res of ['m', 'h'] as const) this.tickCandle(res, c.id, this.price(c), now);
    }
    // 大盤用同一批公司前後的市值變化連乘，上市、下市或增資都不會造成跳動
    if (capBefore) meta.index.v *= capAfter / capBefore;
    for (const res of ['m', 'h'] as const) this.tickCandle(res, 0, round2(meta.index.v), now);

    if (Math.floor(prev / MINUTE) !== Math.floor(now / MINUTE)) {
      for (const c of this.companies.values()) if (c.kind === 'npc') c.status === 'listed' ? this.beat(c.id, Math.exp(c.lp)) : delete meta.pulse[c.id];
      this.beat(0, meta.index.v);
      for (const u of this.users.values()) this.checkGoals(u);
    }
    if (Math.floor(prev / SAMPLE) !== Math.floor(now / SAMPLE)) for (const u of this.users.values()) this.dirty.worths.push({ userId: u.id, t: Math.floor(now / SAMPLE) * SAMPLE, ...this.worthParts(u.id) });
    if (Math.floor(prev / HOUR) !== Math.floor(now / HOUR)) { this.npcDividends(); shortFees(this); oweHour(this); }
    if (Math.floor(prev / MINUTE) !== Math.floor(now / MINUTE)) leverFees(this);
    if (dayIndex(prev) !== dayIndex(now)) this.newDay();
    if (weekIndex(prev) !== weekIndex(now)) this.settleWeek(weekIndex(prev));
    if (this.orders.size) this.matchOrders();
    shortStep(this);
    leverStep(this);
    if (rng.uniform() < (CFG.newsPerHour * dt) / HOUR) this.spawnNews();
    if (rng.uniform() < (CFG.surgesPerDay * dt) / DAY) this.spawnSurge();
    for (const c of broke) if (c.kind === 'studio' && c.status !== 'retired') this.goBust(c, this.pick(BUST.studio));
    careerStep(this, prev);
    troubleStep(this);
    prosStep(this, prev);
    battleStep(this);
    politicsStep(this);
    decreeStep(this);
    delistStep(this, dt);
    tricksStep(this);
    gangStep(this);
    megaStep(this);
    waveStep(this, dt);
    if (now >= meta.nextCrisis) this.spawnCrisis();
    if (meta.crises.length) this.settleCrises();
    if (meta.queue.length) {
      const due = meta.queue.filter((q) => q.t <= now);
      if (due.length) meta.queue = meta.queue.filter((q) => q.t > now);
      for (const q of due) {
        const c = q.companyId ? this.companies.get(q.companyId) : null;
        if (c?.status === 'retired') continue;
        this.event(q.kind, q.tone, q.text, c ?? null, { impact: q.impact });
        if (q.wave) { meta.wave = { id: ++meta.serial, up: q.wave > 0, move: q.wave, at: now, text: q.text }; this.urgent = true; }
      }
    }
    for (const h of meta.hot) { const c = h.until <= now && this.companies.get(h.id); if (c) c.lendAt = Math.max(c.lendAt, h.until + SHORT.surgeMs); }
    meta.hot = meta.hot.filter((h) => h.until > now);
    meta.tips = meta.tips.filter((x) => x.until > now);
    meta.insider = meta.insider.filter((x) => x.until > now);
    if (meta.swan && meta.swan.until <= now) meta.swan = null;
  }

  private beat(id: number, v: number) { this.meta.pulse[id] = [...(this.meta.pulse[id] ?? []), [this.meta.now, Math.round(v * 1e4) / 1e4] as [number, number]].slice(-11); }
  /** 現在的股價和最近這幾分鐘裡每一刻相比，最多差了多少（對數，不分漲跌）。 */
  swing(id: number, minutes: number) {
    const now = id ? this.company(id).lp : Math.log(this.meta.index.v);
    return (this.meta.pulse[id] ?? []).reduce((n, [t, v]) => (this.meta.now - t < (minutes + 1) * MINUTE ? Math.max(n, Math.abs(now - Math.log(v))) : n), 0);
  }

  private tickCandle(res: 'm' | 'h', id: number, price: number, now: number) {
    const size = res === 'm' ? MINUTE : HOUR, t = Math.floor(now / size) * size;
    const live = this.live[res], k = live.get(id);
    if (k && k.t === t) {
      k.h = Math.max(k.h, price);
      k.l = Math.min(k.l, price);
      k.c = price;
      return;
    }
    if (k) this.dirty.candles.push(k);
    live.set(id, { companyId: id, res, t, o: k?.c ?? price, h: Math.max(price, k?.c ?? price), l: Math.min(price, k?.c ?? price), c: price });
  }

  private npcDividends() {
    for (const c of this.companies.values())
      if (c.kind === 'npc' && c.status === 'listed')
        this.payDividend(c, ((c.fund * this.cycle(c.industry)) / 24) * payoutOf(c) / c.shares);
  }

  private newDay() {
    this.meta.index.open = this.meta.index.v;
    this.markDogs();
    this.crownLord();
    for (const u of this.users.values()) if (this.vip(u.id)) { this.addGems(u, SHOP.gems, '月卡每日回饋'); this.notice(u.id, `月卡今天回饋 ${SHOP.gems} 鑽`, 'up'); }
    for (const u of this.users.values()) { u.dayWorth = this.networth(u.id); u.day = snap(this, u.id); this.dirty.users.add(u.id); }
    for (const c of this.companies.values()) if (c.kind === 'studio' && c.status !== 'retired') c.sway.day = calmSway();
    for (const c of this.companies.values()) {
      if (c.status !== 'listed') continue;
      c.dayOpen = this.price(c);
      c.report = c.kind === 'npc' ? c.fund * this.cycle(c.industry) : c.ema * 24;
      this.dirty.companies.add(c.id);
    }
    this.listVersion++;
  }

  /** 黑馬加成：跟三天內上線過的玩家平均比，每天算一次。 */
  private markDogs() {
    const now = this.meta.now, live = [...this.users.values()].filter((u) => now - u.seen.t < DOG_ACTIVE), average = live.reduce((n, u) => n + this.networth(u.id), 0) / Math.max(1, live.length);
    for (const u of this.users.values()) u.dog = live.length >= 3 && live.includes(u) ? dogBonus(this.networth(u.id) + debtOf(u), average) : 0;
  }

  /** 每天 00:00 選城主。只有頭銜沒有獎勵，免得兩個人輪流刷。 */
  private crownLord() {
    const old = this.meta.lord, top = [...this.users.values()].filter((u) => !this.shielded(u)).sort((a, b) => this.networth(b.id) - this.networth(a.id))[0];
    if (!top || old?.id === top.id) return;
    this.meta.lord = { id: top.id, since: this.meta.now };
    this.notice(top.id, old ? '你把前任城主拉下來了！成為全城首富' : '你是全城首富，成為第一任城主', 'up', { tab: 'rank' });
    this.event('crown', 'up', old ? `改朝換代！${top.name}超越${this.users.get(old.id)?.name ?? '前任'}，成為新城主` : `${top.name}成為第一任城主`, this.studioOf(top.id));
  }

  private settleWeek(week: number) {
    const end = weekStart(week + 1);
    const rows = [...this.users.values()]
      .filter((u) => end - u.createdAt >= CFG.rankMinMs)
      .map((u) => ({ u, growth: this.networth(u.id, true) / u.baseline - 1, networth: this.networth(u.id, true) }))
      .sort((a, b) => b.growth - a.growth);
    for (const c of this.companies.values()) if (c.crown) { c.crown = false; this.dirty.companies.add(c.id); }
    rows.forEach(({ u, growth, networth }, i) => this.dirty.weeks.push({ week, rank: i + 11, userId: u.id, name: u.name, growth, networth })); // 1～3 留給三組冠軍
    // 依週一開始時的身家分三組，每組選一個成長王，不會永遠是新加入的人拿冠軍
    const average = rows.reduce((n, r) => n + r.u.baseline, 0) / Math.max(1, rows.length);
    LEAGUES.forEach(({ name }, k) => {
      const best = rows.find((r) => leagueOf(r.u.baseline, average) === k);
      if (!best || best.growth <= 0) return;
      best.u.crowns++;
      this.dirty.weeks.push({ week, rank: k + 1, userId: best.u.id, name: best.u.name, growth: best.growth, networth: best.networth });
      const s = this.studioOf(best.u.id);
      if (s) { s.crown = true; this.dirty.companies.add(s.id); }
      this.event('crown', 'up', `本週${name}冠軍：${best.u.name}，資產成長 ${(best.growth * 100).toFixed(1)}%`, s);
    });
    for (const u of this.users.values()) {
      const worth = this.networth(u.id, true);
      u.baseline = debtOf(u) || worth <= 0 ? Math.max(worth, CFG.comeback) : worth; // 欠債欠到總資產接近 0 或是負的，成長率會算錯
      u.baselineAt = this.meta.now;
      this.dirty.users.add(u.id);
    }
    this.listVersion++;
  }

  // ───────── 新聞 ─────────

  event(kind: GameEvent['kind'], tone: GameEvent['tone'], text: string, c: Company | null = null, { industry, effects, move, impact }: Partial<Pick<GameEvent, 'industry' | 'effects' | 'move' | 'impact'>> = {}) {
    const e: GameEvent = { id: this.nextId.event++, t: this.meta.now, kind, tone, text, companyId: c?.id ?? null, industry: industry ?? c?.industry ?? null, ...(effects && { effects }), ...(c && { name: c.name }), ...(move !== undefined && { move }), ...(impact?.length && { impact }) };
    this.dirty.events.push(e);
    this.onEvent(e);
  }

  /** 從文字裡挑一句最近沒講過的。 */
  fresh(lines: string[]) {
    const { meta } = this, unused = lines.filter((x) => !meta.lines.includes(x)), line = this.pick(unused.length ? unused : lines);
    meta.lines = [...meta.lines.filter((x) => x !== line), line].slice(-90);
    return line;
  }
  pick = <T>(a: T[]) => a[Math.floor(this.rng.uniform() * a.length)]!;

  /** 飆股：短時間急漲。少數有真利多，多數是炒作，衝高後會摔下來。 */
  /** 挑一家公司出事：平常變動越大的越容易被挑到，穩定的很少。 */
  lively(pool: Company[], power: number) {
    const w = pool.map((c) => (INDUSTRIES[c.industry].vol / 0.055) ** power);
    let r = this.rng.uniform() * w.reduce((n, x) => n + x, 0);
    return pool[Math.max(0, w.findIndex((x) => (r -= x) <= 0))]!;
  }
  spawnSurge() {
    const { rng, meta } = this, now = meta.now;
    const pool = this.active().filter((c) => c.status === 'listed' && c.id !== meta.mega?.companyId && !isTipped(this, c.id) && !meta.hot.some((h) => h.id === c.id) && !meta.crises.some((x) => x.id === c.id));
    if (!pool.length) return null;
    const c = this.lively(pool, 1.5), size = 0.2 + 0.33 * rng.uniform(), rise = (8 + 22 * rng.uniform()) * MINUTE, peak = now + rise;
    const real = rng.uniform() < CFG.surgeReal, say = (t: number, kind: GameEvent['kind'], tone: 'up' | 'down', text: string, impact: Impact[]) =>
      meta.queue.push({ t, kind, tone, text: text.replace('{c}', c.name), companyId: c.id, impact });
    const top = peak + (5 + 35 * rng.uniform()) * MINUTE, seen = now + (top - now) * (0.1 + 0.6 * rng.uniform()), ran = Math.min(1, (seen - now) / rise); // 快報隨機發（使用者 2026-12-29）：可能剛起漲，也可能已經漲完；範圍調成一看到就買大約不賺不賠
    if (real && c.kind === 'npc') {
      meta.drifts.push({ target: 'price', id: c.id, perMs: size / rise, until: peak, keep: 0.4 }, { target: 'company', id: c.id, perMs: (size * 0.6) / rise, until: peak });
    } else meta.drifts.push({ target: 'price', id: c.id, perMs: size / rise, until: peak });
    say(seen, 'surge', 'up', this.fresh(SURGE.start), [onPrice(grow(size * ran))]); // 只寫發布前已經漲的，不透露還會漲多少
    if (real) say(top, 'company', 'up', this.fresh(SURGE.hold), [onPrice(grow(size)), ...(c.kind === 'npc' ? [onProfit(grow(size * 0.6))] : [])]);
    else {
      const fall = (20 + 50 * rng.uniform()) * MINUTE, drop = -size * (0.8 + 0.35 * rng.uniform());
      meta.drifts.push({ target: 'price', id: c.id, perMs: drop / fall, from: top, until: top + fall });
      say(top + fall * 0.25, 'company', 'down', this.fresh(SURGE.fade), [onPrice(grow(drop * 0.25))]); // 發布時跌了四分之一
    }
    meta.hot.push({ id: c.id, from: seen, until: top });
    return { company: c, size, real, peak, top };
  }

  /** 快報寫了影響多大：影響大的，槓桿先不能順著開。 */
  private tip(who: { id?: number; industry?: IndustryId }, move: number) {
    const { now } = this.meta;
    if (Math.abs(grow(move)) >= LEVER.loud) this.meta.tips.push({ ...who, dir: move > 0 ? 1 : -1, from: now, until: now + LEVER.loudMs });
  }
  private spawnNews() {
    const { rng, meta, pick } = this;
    const tone = rng.uniform() < 0.52 ? 'up' : 'down', sign = tone === 'up' ? 1 : -1;
    const roll = rng.uniform(), span = (1 + 2 * rng.uniform()) * HOUR, until = meta.now + span;
    const sway = (i: IndustryId, k: number) => {
      const move = k * INDUSTRIES[i].amp * (SWAY[0] + SWAY[1] * rng.uniform());
      meta.drifts.push({ target: 'industry', id: i, perMs: move / span, until });
      this.tip({ industry: i }, move);
      return onIndustry(INDUSTRIES[i].name, grow(move));
    };

    if (roll < MEME_SHARE) { // 跨產業趣聞
      const fresh = MEMES.map((_, k) => k).filter((k) => !meta.told.includes(k)), k = pick(fresh), m = MEMES[k]!;
      meta.told = [...meta.told, k].slice(-Math.floor(MEMES.length * 0.7));
      const effects: GameEvent['effects'] = {}, impact: Impact[] = [];
      for (const [i, v] of Object.entries(m.hit) as [IndustryId, number][]) { impact.push(sway(i, v)); effects[i] = v > 0 ? 'up' : 'down'; }
      return this.event('meme', null, m.text, null, { effects, impact });
    }
    if (roll < 0.6) {
      const i = pick(INDUSTRY_IDS);
      const impact = [sway(i, sign)];
      return this.event('industry', tone, this.fresh(INDUSTRY_NEWS[i][tone]), null, { industry: i, effects: { [i]: tone }, impact });
    }
    if (roll < 0.7) { // 同事的公司上新聞，小幅影響股價
      const studios = this.active().filter((c) => c.kind === 'studio');
      if (studios.length) {
        const c = pick(studios);
        const move = c.status === 'listed' ? sign * (0.03 + 0.04 * rng.uniform()) : 0;
        if (move) meta.drifts.push({ target: 'price', id: c.id, perMs: move / span, until });
        return this.event('gossip', tone, this.fresh(STUDIO_NEWS[tone]).replace('{c}', c.name), c, move ? { impact: [onPrice(grow(move), { about: true })] } : {});
      }
    }
    if (roll > 0.985) return this.event('rumor', 'down', pick(SWANS).omen); // 虛驚一場的凶兆
    const npcs = this.active().filter((c) => c.kind === 'npc');
    if (!npcs.length) return;
    const c = pick(npcs), rumor = roll >= 0.86;
    let move = 0;
    if (!rumor || rng.uniform() < 0.5) {
      move = sign * (0.04 + 0.08 * rng.uniform()) * Math.min(1.5, (INDUSTRIES[c.industry].vol / 0.055) ** 1.5); // 穩定的公司受消息影響小
      meta.drifts.push({ target: 'company', id: c.id, perMs: move / span, until });
    }
    if (!rumor) this.tip({ id: c.id }, move); // 傳聞不能擋，擋了等於說出真假
    this.event(rumor ? 'rumor' : 'company', tone, this.fresh((rumor ? RUMORS : COMPANY_NEWS)[tone]).replace('{c}', c.name), c, rumor ? {} : { impact: [onProfit(grow(move))] }); // 傳聞不寫影響，寫了等於說出真假
  }
}
