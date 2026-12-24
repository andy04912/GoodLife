// 前後端共用的資料格式。
import type { IndustryId, Staffing } from './economy.ts';
import type { Logo } from './logos.ts';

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
/** 暫時的營收加減。 */
export interface Buff { name: string; pct: number; until: number }
export interface DrawnCard { id: string; star: number; fresh: boolean; refund: number; bonus: number }
/** 離線報告。 */
export interface AwayView { ms: number; worthFrom: number; worthTo: number; pending: number; full: boolean; dividend: number; collected: number; lost: string[]; news: NewsView[] }
export interface DecideResult { win: boolean; tier: 'safe' | 'risky' | 'insane'; delta: number; quit: number; text: string; debt: boolean; effects: Effect[] }
export interface MarketView extends Mood { index: number; indexOpen: number; t: number; v: number; heat: Heat; companies: CompanyView[] }
export interface TickMessage extends Mood { i: number; t: number; v: number; p: Record<number, number>; heat: Heat }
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
  raiseAt: number;
  totalProfit: number;
  resumePrice: number | null; // 用這間公司的資金買履歷的價錢；null＝今天買完了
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
  realized: number;
  dividends: number;
  capital: number; // 本金：起始資金、開業時的公司估值、東山再起金
  dayWorth: number; // 今天 00:00 的淨資產
  baseline: number; // 本週開始的淨資產
  networth: number;
  growth: number;
  weekEnds: number;
  studios: StudioView[];
  holdings: { companyId: number; qty: number; cost: number; locked: number }[];
  orders: OrderView[];
}
export interface NewsView {
  id: number;
  t: number;
  kind: 'industry' | 'company' | 'rumor' | 'founded' | 'floor' | 'ipo' | 'raise' | 'retire' | 'crown' | 'surge' | 'swan' | 'meme' | 'gossip' | 'gamble' | 'crisis' | 'bust' | 'talent';
  tone: 'up' | 'down' | null;
  text: string;
  companyId: number | null;
  industry: IndustryId | null;
  effects?: Partial<Record<IndustryId, 'up' | 'down'>>;
}
export interface RankingView {
  now: { userId: number; name: string; crowns: number; busts: number; networth: number; growth: number; eligible: boolean }[];
  past: { week: number; name: string; growth: number; networth: number }[];
}
export interface LedgerView {
  t: number;
  kind: 'buy' | 'sell' | 'dividend' | 'collect' | 'inject' | 'buyout' | 'expire' | 'bust' | 'comeback';
  amount: number;
  company: string;
  qty: number;
  price: number;
}
/** 公司紀錄：每一筆公司資金變動與發生在你身上的事。 */
export interface LogView { t: number; text: string; amount: number | null; tone: 'up' | 'down' | null; companyId: number | null }
