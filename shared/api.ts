// 前後端共用的資料格式。
import type { IndustryId, Staffing } from './economy.ts';
import type { AdId, PartyId } from './arena.ts';
import type { Logo } from './logos.ts';
import type { GuideStep } from './guide.ts';
import type { Hours } from './career.ts';

export type Heat = Record<IndustryId, number>; // 產業景氣，約 -2（寒冬）到 2（熱絡）

export interface CompanyView {
  id: number;
  name: string;
  logo: Logo;
  industry: IndustryId;
  kind: 'npc' | 'studio';
  status: 'private' | 'listed' | 'retired';
  motto: string;
  owner: string | null;
  ownerId: number | null;
  group: string | null; // 所屬集團
  forSale: boolean;
  open: boolean; // 老闆持股低於一半，可以挑戰經營權
  battle: boolean; // 經營權大戰進行中
  fans: boolean; // 全城聲援中，不能被攻擊
  crown: boolean;
  floors: number;
  building: boolean;
  staff: number;
  price: number;
  dayOpen: number;
  shares: number;
  float: number;
  report: number;
}
export interface CompanyDetail extends CompanyView {
  holders: { name: string; pct: number; owner: boolean }[];
  available: number;
  prior: { buy: number; sell: number }; // 你最近一小時的成交股數，影響滑價
  banned: boolean; // 你剛買過它的新聞，暫時不能交易
  sale: { price: number; rate: number; talents: number } | null; // 掛牌出售：老闆全部股份的成交價、每小時淨賺、一起過來的人才數
  /** 你能對這家公司做的事；why 是不能做的原因。 */
  media: { up: AdQuote; down: AdQuote } | null;
  audit: Can & { cost: number; chance: number };
  pact: Can & { state: 'none' | 'asked' | 'invited' | 'allied' };
  fight: Can & { stake: number; fee: number };
}
export interface Can { ok: boolean; why?: string }
/** 買新聞的報價：每個方案的現金價、鑽石價與預估漲跌範圍。 */
export interface AdQuote extends Can { room: number; team: number; plans: Record<AdId, { cost: number; gems: number; hit: [number, number] }> }
export interface PactView { id: number; name: string; logo: Logo; boss: string; ok: boolean; mine: boolean; share: number }
export interface PoachView { id: number; talent: string; other: string; pay: number; until: number; incoming: boolean }
/** 權謀頁的公開與個人資料。 */
export interface ArenaView {
  gov: { ruling: PartyId; term: number; poll: number; last: { winner: PartyId; share: number } | null; gift: { chill: number; grind: number }; room: number; donors: { name: string; party: PartyId; amount: number }[] };
  battles: { id: number; companyId: number; company: string; logo: Logo; attacker: string; defender: string; until: number; role: 'atk' | 'def' | 'holder' | 'none'; vote: 'atk' | 'def' | null; stake: { atk: number; def: number; retail: number; mine: number }; mySpend: number; room: { atk: number; def: number } }[];
  claims: { companyId: number; company: string; from: string; qty: number; cost: number; until: number }[];
  traces: { companyId: number; company: string; n: number }[]; // 還沒查出是誰買的壞消息
  sales: { companyId: number; price: number }[];
}
/** 正在飆漲的公司、財務危機中的公司、進行中的黑天鵝 */
export interface Mood { hot: number[]; crises: number[]; swan: string | null }
export interface OfferView {
  title: string;
  text: string;
  until: number;
  choices: { tier: 'safe' | 'risky' | 'insane'; label: string; chance: number; gain: number; loss: number; quit: number; debt: boolean; win: Effect[]; lose: Effect[] }[];
}
/** 一條看得懂的結果，例如「營收 +10%，12 小時」。companyId 有值時可以點過去看那檔股票。 */
export interface Effect { text: string; tone: 'up' | 'down'; companyId?: number }
/** 一項營收加減，用來回答「營收為什麼是這個數字」。 */
export interface Factor { name: string; pct: number; lasting: boolean; until?: number }
/** 抽到別人的員工：在哪裡上班、現在薪水、至少要開多少。 */
/** 手上的一份履歷。from 是 0 代表還沒有工作：ask 是期望薪水、left 是還能談幾次。在別人公司上班的：min 是最低出價、bound 是合約綁住了、buyout 是買斷要多少、stir 是挑撥要多少。 */
export interface LeadView { talent: string; from: number; boss: string; company: string | null; pay: number; min: number; until: number; ask: number; walk: boolean; left: number; term: number; loy: number; bound: boolean; buyout: number; stir: number }
/** 暫時的營收加減。 */
export interface Buff { name: string; pct: number; until: number }
/** star＝自己的人升星；full＝已經滿星；lead＝拿到履歷，可以談或挖；none＝全城的都有工作，換回徵才券。 */
export interface DrawnCard { id: string; star: number; kind: 'star' | 'full' | 'lead' | 'none'; refund: number; bonus: number; lead?: LeadView }
/** 離線報告。 */
export interface AwayView { ms: number; worthFrom: number; worthTo: number; pending: number; full: boolean; dividend: number; collected: number; lost: string[]; news: NewsView[]; mine: LogView[] }
export interface DecideResult { win: boolean; tier: 'safe' | 'risky' | 'insane'; delta: number; quit: number; text: string; debt: boolean; effects: Effect[] }
export interface MarketView extends Mood { index: number; indexOpen: number; t: number; v: number; heat: Heat; companies: CompanyView[] }
export interface TickMessage extends Mood { b: string; i: number; t: number; v: number; p: Record<number, number>; heat: Heat }
export interface WorthPoint { t: number; cash: number; stocks: number; company: number }
export interface Candle2 { t: number; o: number; h: number; l: number; c: number }

export interface StudioView extends Staffing {
  id: number;
  name: string;
  logo: Logo;
  buffs: Buff[];
  industry: IndustryId;
  status: 'private' | 'listed' | 'retired';
  motto: string;
  crown: boolean;
  treasury: number;
  pending: number;
  rate: number; // 每小時獲利
  cycle: number; // 產業景氣與暫時加成合起來的倍率
  moraleUntil: number;
  buildUntil: number;
  offer: OfferView | null;
  debtUntil: number;
  at: number; // pending 的計算時間
  fullAt: number; // 離線累積滿的時間
  value: number;
  ownership: number;
  tally: { put: number; income: number; spent: number; raised: number; mine: number }; // 你接手到現在：投入、收入、支出、募資、分給你的錢
  brand: number; // 公司形象
  tired: number;
  hours: Hours;
  adAt: number; // 最早什麼時候可以再打形象廣告
  adCost: number;
  raiseAt: number;
  totalProfit: number;
  resumePrice: number | null; // 花公司現金抽一份履歷的價錢；null＝今天抽完了
  factors: Factor[]; // 營收加減的明細
  loan: { owed: number; rate: number; left: number; ratio: number; callUntil: number; autoPay: boolean; bailoutAt: number; fall: number }; // fall：股價再跌多少會被催收
  issue: number; // 增資與套現用的公司價值：現價與 24 小時均價取低
  cashAt: number; // 最早什麼時候可以套現
  sale: { on: boolean; price: number; from: number }; // from：最早什麼時候可以賣
  pacts: PactView[];
  shieldUntil: number;
  fansUntil: number;
  battle: boolean;
}
export interface OrderView { id: number; companyId: number; side: 'buy' | 'sell'; qty: number; limit: number; createdAt: number }
export interface MeView {
  id: number;
  name: string;
  cash: number;
  crowns: number;
  busts: number;
  talents: Record<string, number>;
  resumes: number;
  pity: { sr: number; ssr: number };
  tasks: { bonus: boolean; list: { text: string; goal: number; now: number }[] };
  goals: string[];
  guide: GuideStep[] | null; // 新手教學完成的步驟；null＝教學結束了
  realized: number;
  dividends: number;
  capital: number; // 本金：起始資金、開業時的公司估值、東山再起金
  dayWorth: number; // 今天 00:00 的淨資產
  baseline: number; // 本週開始的淨資產
  networth: number;
  growth: number;
  weekEnds: number;
  studios: StudioView[];
  safeUntil: number; // 保護期到什麼時候；0＝已經結束
  purse: number; // 出手預算：可以花在新聞、獻金與大戰的錢
  dog: number; // 今天的黑馬加成
  favor: number;
  group: { name: string; logo: Logo } | null;
  slotFee: number | null; // 開下一間公司的名額費；null＝滿了
  pay: Record<string, number>; // 人才的薪水
  away: string[];
  locks: string[];
  guard: boolean;
  leads: LeadView[];
  bonds: Record<string, { loy: number; until: number }>; // 忠誠度與合約到期時間
  quits: { talent: string; ask: number; until: number }[];
  poaches: PoachView[];
  players: number; // 全城玩家數，決定史詩人才有幾位
  gems: number;
  passUntil: number;
  insured: boolean;
  gemsUsed: Record<string, number>; // 今天各項目用過幾次
  holdings: { companyId: number; qty: number; cost: number; locked: number }[];
  orders: OrderView[];
}
export interface NewsView {
  id: number;
  t: number;
  kind: 'industry' | 'company' | 'rumor' | 'founded' | 'floor' | 'ipo' | 'raise' | 'retire' | 'crown' | 'surge' | 'swan' | 'meme' | 'gossip' | 'gamble' | 'crisis' | 'bust' | 'talent' | 'ad' | 'expose' | 'gov' | 'pact' | 'deal' | 'battle' | 'group';
  tone: 'up' | 'down' | null;
  text: string;
  companyId: number | null;
  industry: IndustryId | null;
  effects?: Partial<Record<IndustryId, 'up' | 'down'>>;
  name?: string; // 新聞主角的公司名稱；倒閉或下市後名單上就查不到了
}
export interface RankingView {
  now: { userId: number; name: string; group: { name: string; logo: Logo } | null; firms: number; dog: number; league: number; crowns: number; busts: number; networth: number; growth: number; eligible: boolean }[];
  past: { week: number; rank: number; name: string; growth: number; networth: number }[]; // rank 1～3 是三組冠軍
  lord: { userId: number; name: string; since: number } | null;
}
export interface LedgerView {
  t: number;
  kind: 'buy' | 'sell' | 'dividend' | 'collect' | 'inject' | 'buyout' | 'expire' | 'bust' | 'comeback' | 'fee' | 'ad' | 'fine' | 'donate' | 'battle' | 'acquire' | 'sold' | 'bonus';
  amount: number;
  company: string;
  qty: number;
  price: number;
}
/** 公司紀錄：每一筆公司現金變動與發生在你身上的事。 */
export interface LogView { t: number; text: string; amount: number | null; tone: 'up' | 'down' | null; companyId: number | null; go?: { tab?: string; sheet?: number } }
