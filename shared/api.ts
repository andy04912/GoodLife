// 前後端共用的資料格式。
import type { Pack } from './sale.ts';
import type { IndustryId, Lever, Short, Staffing } from './economy.ts';
import type { TrickId, AdId, Combo, LawId, PartyId, StrikeId } from './arena.ts';
import type { Logo } from './logos.ts';
import type { GuideStep } from './guide.ts';
import type { AideId, TowerId } from './perks.ts';
import type { Hours, Leaning } from './career.ts';
import type { Bonus } from './talents.ts';

export type Heat = Record<IndustryId, number>; // 產業景氣，約 -2（寒冬）到 2（熱絡）

export interface CompanyView {
  id: number;
  name: string;
  logo: Logo;
  tower: TowerId; // 大樓外觀；老闆沒有月卡是 ''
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
  trust: number; // 市場信心；太低會收到下市警告
  warnUntil: number; // 下市警告到什麼時候；0＝沒有
  wind: { until: number; owe: number } | null; // 下市後的還債期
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
  short: Can & { room: number }; // 能不能做空、還能做空幾股
  lever: Can & { most: number; shut: 0 | 1 | -1; own: number; book: [long: number, short: number] }; // 能不能開槓桿、現在最高幾倍、剛有大消息先不能開的方向、賠得起的押金最多多少、做多和做空各還能再開多少股票金額
  prior: { buy: number; sell: number }; // 你最近一小時的成交股數，影響滑價
  banned: boolean; // 你剛買過它的新聞，暫時不能交易
  sale: { price: number; rate: number; talents: number; lost: number } | null; // 掛牌出售：老闆全部股份的成交價、每小時淨賺、一起過來的人才數、你到上限所以不會過來的人才數
  /** 你能對這家公司做的事；why 是不能做的原因。 */
  media: { up: AdQuote; down: AdQuote } | null;
  combo: Combo; // 你最近對它用過的手法
  gang: GangView | null; // 抵制與放空報告；只有上市的玩家公司有
  tricks: TricksView | null; // 小動作；自己的公司與電腦公司沒有
  audit: Can & { cost: number; chance: number };
  strikes: Record<StrikeId, Can & { cost: number }>;
  pact: Can & { state: 'none' | 'asked' | 'invited' | 'allied' };
  fight: Can & { stake: number; fee: number };
}
export interface Can { ok: boolean; why?: string }
/** 對這家公司能用的小動作。cut：削價大戰能搶走多少營收；war：正在打的削價大戰；dark：停工到什麼時候；inside：臥底看到的內部情況。 */
export interface TricksView {
  list: Record<TrickId, Can & { cost: number }>;
  cut: number; home: string | null; war: { by: string; cut: number; until: number } | null; dark: number;
  inside: { until: number; treasury: number; rate: number; tired: number; brand: number; shieldUntil: number } | null;
}
/** 自己的公司正在被用的小動作。moles：還沒抓到的可疑人物；fix：發電機多少錢。 */
export interface PlotView {
  war: { by: string; companyId: number; cut: number; until: number; met: boolean } | null;
  dark: { until: number; fix: number } | null;
  moles: { n: number; until: number; cost: number } | null;
}
/** 正在發生的抵制與放空報告，每個人都看得到。cut：營收少多少；result：won 是老闆拆穿了，null 是還沒揭曉。 */
export interface SiegeView {
  boycott: { until: number; who: string[]; cut: number; mine: boolean } | null;
  report: { by: string; mine: boolean; due: number; open: boolean; result: 'won' | 'lost' | null } | null;
}
/** need：發報告至少要做空幾股；short：我做空了幾股；noBuy：剛出過手，不能買它的股票。 */
export interface GangView extends SiegeView {
  noBuy: boolean;
  join: Can & { cost: number; home: string | null };
  write: Can & { cost: number; need: number; short: number };
}
/** 買新聞的報價：每個方案的現金價、鑽石價與預估漲跌範圍。 */
export interface AdQuote extends Can { room: number | null; team: number; plans: Record<AdId, { cost: number; gems: number; hit: [number, number] }> }
export interface PactView { id: number; name: string; logo: Logo; boss: string; ok: boolean; mine: boolean; share: number }
/** 權謀頁的公開與個人資料。 */
export interface ArenaView {
  gov: { ruling: PartyId; term: number; poll: number; last: { winner: PartyId; share: number } | null; gift: { chill: number; grind: number }; tired: number; daily: 'got' | 'wait' | 'no'; donors: { name: string; party: PartyId; amount: number }[];
    minister: { name: string; party: PartyId; mine: boolean } | null;
    vote: { kind: LawId; by: string; until: number; yes: number; no: number; mine: boolean | null; why: string | null } | null; // 投票中的法案；why：不能投的原因
    law: { kind: LawId; until: number; who: string[] } | null; // 實施中的法案；who：要繳富人稅的人
    laws: Record<LawId, Can>; lawCost: number; leak: Can & { fee: number };
  };
  battles: { id: number; companyId: number; company: string; logo: Logo; attacker: string; defender: string; until: number; role: 'atk' | 'def' | 'holder' | 'none'; vote: 'atk' | 'def' | null; stake: { atk: number; def: number; retail: number; mine: number }; noPay: string | null; mySpend: number; room: { atk: number; def: number } }[];
  claims: { companyId: number; company: string; from: string; qty: number; cost: number; until: number }[];
  traces: { companyId: number; company: string; n: number }[]; // 還沒查出是誰買的壞消息
  sales: { companyId: number; price: number }[];
}
/** 倒數中的大事件。up、size：預告的方向與幅度；結果要到 at 才抽，之前伺服器也不知道。 */
export interface MegaView { id: number; companyId: number; name: string; up: boolean; size: number; at: number; text: string }
/** 剛揭曉的大事件。hit：有沒有照預告走；move：股價實際變動幾成。 */
export interface MegaDone extends MegaView { hit: boolean; move: number; from: number; to: number }

/** 剛發布的黑天鵝或牛市快報。move：大盤已經動了幾成。 */
export interface WaveView { id: number; up: boolean; move: number; at: number; text: string }
/** 正在飆漲的公司、財務危機中的公司、進行中的黑天鵝與牛市、大事件 */
export interface Mood { hot: number[]; crises: number[]; swan: string | null; bull: string | null; wave: WaveView | null; mega: MegaView | null; megaDone: MegaDone | null }
export interface OfferView {
  title: string;
  text: string;
  until: number;
  small: boolean; // 小事：賭注小、不影響自家股價
  // pity：chance 裡有多少是連敗加的
  choices: { tier: 'safe' | 'risky' | 'insane' | 'buy'; label: string; chance: number; pity: number; gain: number; loss: number; quit: number; debt: boolean; win: Effect[]; lose: Effect[] }[];
}
/** 想離職的一般員工。up：每小時要多加多少薪水才留得住；level 2 留不住。 */
export interface LeaveView { id: number; until: number; level: Leaning; why: string; up: number }
/** 公司狀況：要限時處理的麻煩事。late：放著不管的後果；cost：要花多少；chance＜1 代表看機率，bad：沒成功的後果。 */
export interface TroubleView { title: string; text: string; tip: string; until: number; slack: number; late: Effect[]; ways: { label: string; cost: number; chance: number; why: string; good: Effect[]; bad: Effect[] }[] }
export interface HandleResult { win: boolean; text: string; effects: Effect[] }
/** 一條看得懂的結果，例如「營收 +10%，12 小時」。companyId 有值時可以點過去看那檔股票；foe：發生在對手身上，他的損失對你有利。 */
export interface Effect { text: string; tone: 'up' | 'down'; companyId?: number; foe?: boolean }
/** 一項營收加減，用來回答「營收為什麼是這個數字」。 */
export interface Factor { name: string; pct: number; lasting: boolean; until?: number }
/** 一位人才現在的樣子。fair：對你來說的行情；ask：直接談的開價；min：最低要開多少；worth：挖他時簽約金要多算的部分；stay：他對現在公司的評分；why：為什麼現在不能找他；full：你到上限了，請不了他，只能挑撥；寫的是到了哪個上限；buyout、buyoutPay：強制收買要付的錢和薪水；bought：他的公司最近被收買走幾位，越多越貴；calm：到什麼時候才能挖角，0＝現在就可以；stirLoy：挑撥會掉多少忠誠度；canStir：能不能挑撥（不看錢夠不夠）；stirHit：挑撥會讓他的公司掉多少市場信心，已經下市的是多還多少錢。 */
export interface ProView {
  id: number; talent: string; star: number; status: 'hunt' | 'open' | 'quit' | 'bound' | 'bid' | 'rest'; care: 'pay' | 'brand' | 'rest'; mine: boolean;
  company: string | null; companyId: number | null; boss: string | null; pay: number; happy: boolean; term: number; rest: number; idle: number; lock: boolean;
  fair: number; ask: number; min: number; direct: boolean; walk: number; left: number; why: string | null; stay: number | null; buyout: number; buyoutPay: number; bought: number; calm: number; stir: number; canStir: boolean; stirLoy: [number, number]; stirHit: { trust: number; owe: number } | null; full: string | null; worth: number; wait: number; // wait：放棄過，到什麼時候才能再出價；0＝沒有
  contest: { why: 'hunt' | 'poach' | 'quit'; until: number; offers: { name: string; mine: boolean; score: number; pay: number | null; back: number }[] } | null; // back：我現在放棄可以拿回多少簽約金
  own?: { loy: number; xp: number; quit: number; level: Leaning; why: string; study: number; studyAt: number; keep: number | null; end: { pay: number | null; aide: number | null } | null }; // 自己的人才才看得到；keep：加到多少可以留住；end：合約一天內到期、忠誠度又不夠自動續約，pay 是自動留人到時會付的薪水，null＝不會續約；aide 是月卡秘書到時會花多少公司現金代簽長約，null＝秘書不會處理
}
/** 暫時的營收加減。 */
export interface Buff { name: string; pct: number; until: number }
/** 總資產變動的原因：每一組加起來是小計，三組加起來是總數。 */
export interface WhyLine { text: string; amount: number; note?: string; companyId?: number }
export interface WhyGroup { key: 'cash' | 'stocks' | 'company'; name: string; amount: number; lines: WhyLine[]; note?: string }
/** 離線報告。 */
export interface AwayView { why: WhyGroup[]; ms: number; worthFrom: number; worthTo: number; pending: number; full: boolean; dividend: number; collected: number; aide: AideLog[]; lost: string[]; news: NewsView[]; mine: LogView[] }
export interface DecideResult { win: boolean; tier: 'safe' | 'risky' | 'insane' | 'buy'; delta: number; quit: number; text: string; debt: boolean; effects: Effect[] }
export interface MarketView extends Mood { f: Forces; index: number; indexOpen: number; t: number; v: number; heat: Heat; companies: CompanyView[] }
/** 多空力道：做多、做空各占流通股幾成；都是 0 的公司不列。 */
export type Forces = Record<number, [bulls: number, bears: number]>;
export interface TickMessage extends Mood { b: string; i: number; t: number; v: number; p: Record<number, number>; f: Forces; heat: Heat }
export interface WorthPoint { t: number; cash: number; stocks: number; company: number }
export interface Candle2 { t: number; o: number; h: number; l: number; c: number }

export interface StudioView extends Staffing {
  id: number;
  name: string;
  logo: Logo;
  tower: TowerId; // 大家看到的大樓外觀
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
  trouble: TroubleView | null;
  due: number; // 欠繳的罰款
  leaving: LeaveView[]; // 想離職的一般員工
  debtUntil: number;
  at: number; // pending 的計算時間
  fullAt: number; // 離線累積滿的時間
  value: number;
  size: number; // 24 小時均價是 1,000 的幾倍，沒超過的是 1；加蓋、升級的價錢要乘它
  worth: { rate: number; works: number; cut: number } | null; // 沒上市的估值怎麼組成：平均每小時獲利、蓋樓投入、下市前股價超過 1,000 要打掉的；上市後看股價，合理價值不公開，所以是 null
  price: number; // 自家股價；沒上市是 0
  ownership: number;
  tally: { put: number; income: number; spent: number; raised: number; mine: number }; // 你接手到現在：投入、收入、支出、募資、分給你的錢
  brand: number; // 公司形象
  tired: number;
  hours: Hours;
  adAt: number; // 最早什麼時候可以再打形象廣告
  adCost: number;
  bonus: Bonus; // 上次的全公司獎金，用來算員工想離職的機率
  raiseAt: number;
  totalProfit: number;
  factors: Factor[]; // 營收加減的明細
  /** 借款：base（24 小時平均市值或估值）× 成數＝cap，cap − owed＝left。stop：為什麼不能借。call、safe：欠到多少會被催收、要還到多少以下。 */
  loan: { owed: number; rate: number; base: number; cap: number; left: number; stop: string | null; call: number; safe: number; callUntil: number; autoPay: boolean; bailoutAt: number };
  issue: number; // 增資用的公司價值：現價與 24 小時均價取低
  cashValue: number; // 套現用的公司價值：再跟目前人馬的價值取最低
  shares: number; // 總股數；沒上市是 0
  out: { least: number; most: number }; // 套現一次最少、最多賣幾股
  back: { price: number; least: number; most: number; stop: string | null }; // 買回散戶的股票：每股多少、一次最少與現在最多買幾股；stop：為什麼不能買
  cashAt: number; // 最早什麼時候可以套現；只有剛接手的公司要等
  sale: { on: boolean; price: number; from: number }; // from：最早什麼時候可以賣
  pacts: PactView[];
  shieldUntil: number;
  squeezeUntil: number; // 金管會關切到什麼時候
  dig: { until: number; fee: number } | null; // 門口在挖馬路；fee 是催工費
  fansUntil: number;
  battle: boolean;
  trust: number; // 市場信心
  warnUntil: number; // 下市警告到什麼時候；0＝沒有
  rally: { cost: number; at: number }; // 記者會費用、最早什麼時候可以再開
  guard: SiegeView & { coupon: number; books: number }; // 抵制與放空報告，和擋下來要多少錢
  plot: PlotView; // 別人正在對它用的小動作
  wind: { until: number; owe: number } | null; // 下市後的還債期
  relistAt: number; // 最早什麼時候可以重新上市
}
/** 秘書。offer、renew：這一項有沒有打開；log：做過的事，新的在前面。 */
export interface AideView { look: AideId; offer: boolean; renew: boolean; log: AideLog[] }
export interface AideLog { t: number; text: string; cost: number; gain: number; companyId: number }
export interface OrderView { id: number; companyId: number; side: 'buy' | 'sell'; qty: number; limit: number; createdAt: number }
export interface MeView {
  id: number;
  name: string;
  cash: number;
  crowns: number;
  busts: number;
  tasks: { bonus: boolean; list: { text: string; goal: number; now: number }[] };
  goals: string[];
  guide: GuideStep[] | null; // 新手教學完成的步驟；null＝教學結束了
  realized: number;
  dividends: number;
  capital: number; // 本金：開局的補助金、開業時的公司估值、東山再起金
  dayWorth: number; // 今天 00:00 的淨資產
  baseline: number; // 本週開始的淨資產
  networth: number;
  growth: number;
  weekEnds: number;
  studios: StudioView[];
  safeUntil: number; // 保護期到什麼時候；0＝已經結束
  dog: number; // 今天的黑馬加成
  favor: number;
  cheaper: number; // 用人情每次少花幾點（黑馬、部長）
  summonUntil: number; // 被傳喚質詢到什麼時候；0＝沒有
  toVote: boolean; // 有法案還沒投票
  group: { name: string; logo: Logo } | null;
  slotFee: number | null; // 開下一間公司的名額費；null＝滿了
  guard: boolean;
  mates: ProView[]; // 我的人才
  bids: ProView[]; // 我正在搶的人，以及主動來應徵的人
  players: number; // 全城玩家數，決定史詩人才有幾位
  gems: number;
  passUntil: number;
  aide: AideView; // 月卡的秘書；沒有月卡時設定留著，但不會做事
  insured: boolean;
  gemsUsed: Record<string, number>; // 今天各項目用過幾次
  holdings: { companyId: number; qty: number; cost: number; locked: number }[];
  shorts: (Short & { companyId: number })[]; // 空單
  owed: number; // 現金負多少（含槓桿欠款）；cash 是能動用的，最少是 0
  leverOff: number; // 算槓桿最多賠多少時，總資產要先扣掉多少：補助金，還有公司賣掉時拿不到的部分
  levers: (Lever & { companyId: number })[]; // 槓桿單
  orders: OrderView[];
}
/** 消息的一項影響，例如「股價 −8%」。companyId：影響的是哪一家公司，只有寫出公司名稱時才有。 */
export interface Impact { text: string; tone: 'up' | 'down'; companyId?: number }
export interface NewsView {
  id: number;
  t: number;
  kind: 'industry' | 'company' | 'rumor' | 'founded' | 'floor' | 'ipo' | 'raise' | 'retire' | 'crown' | 'surge' | 'swan' | 'bull' | 'meme' | 'gossip' | 'gamble' | 'crisis' | 'bust' | 'talent' | 'ad' | 'expose' | 'gov' | 'pact' | 'deal' | 'battle' | 'group' | 'mega' | 'insider';
  tone: 'up' | 'down' | null;
  text: string;
  companyId: number | null;
  industry: IndustryId | null;
  effects?: Partial<Record<IndustryId, 'up' | 'down'>>;
  move?: number; // 大事件揭曉時，股價變動幾成
  impact?: Impact[]; // 這則消息當下造成的影響；舊消息和沒有影響的消息沒有這一項
  name?: string; // 新聞主角的公司名稱；倒閉或下市後名單上就查不到了
}
/** 買鑽石：沒有開放時 packs 是空的。 */
export interface PayView { packs: Pack[]; contact: string; stage: boolean; orders: { no: string; twd: number; gems: number; status: 'pending' | 'paid' | 'failed' | 'refund' | 'refunded'; t: number }[] }
export interface RankingView {
  now: { userId: number; name: string; group: { name: string; logo: Logo } | null; firms: number; dog: number; league: number; crowns: number; busts: number; networth: number; growth: number; eligible: boolean }[];
  past: { week: number; rank: number; name: string; growth: number; networth: number }[]; // rank 1～3 是三組冠軍
  lord: { userId: number; name: string; since: number } | null;
}
export interface LedgerView {
  t: number;
  kind: 'buy' | 'sell' | 'dividend' | 'collect' | 'inject' | 'buyback' | 'buyout' | 'expire' | 'bust' | 'comeback' | 'fee' | 'ad' | 'fine' | 'donate' | 'battle' | 'acquire' | 'sold' | 'bonus' | 'short' | 'cover' | 'lever' | 'unlever' | 'leak' | 'trick';
  amount: number;
  company: string;
  qty: number;
  price: number;
}
/** 已實現損益的一筆；分紅是同一家公司一天的合計。 */
export interface GainView {
  t: number;
  kind: 'sell' | 'buyout' | 'bust' | 'dividend' | 'cover' | 'unlever';
  company: string;
  amount: number; // 實際拿到的錢
  gain: number | null; // 賺賠；舊紀錄推不出成本時是 null
  qty: number;
  price: number; // 成交單價
  quote: number | null; // 賣出當下的股價；舊紀錄沒有
  cost: number | null; // 這些股份的買進成本
  bought: [first: number, last: number] | null; // 第一次與最後一次買進的時間；舊紀錄查不到時是 null
  short?: { open: number; paid: number; end: 'self' | 'auto' | 'bust' | 'delist' | 'retire' | 'boss' }; // 空單才有：cost 是押金，bought 是做空的時間，price 是買回的價格；open：賣掉拿到的錢；paid：付過的費用；end：怎麼結束的
  lever?: Pick<Lever, 'dir' | 'times' | 'entry' | 'paid'> & { end: 'self' | 'auto' | 'mega' | 'ad' | 'bust' | 'retire'; owed: number }; // 槓桿單才有：owed 是現金不夠付、變成欠款的錢，cost 是押金，price 是平倉的股價，paid 是全部費用
}
/** 公司紀錄：每一筆公司現金變動與發生在你身上的事。 */
export interface LogView { t: number; text: string; amount: number | null; tone: 'up' | 'down' | null; companyId: number | null; go?: { tab?: string; sheet?: number; firm?: number; pro?: number } }
/** 一次收成的結果；全部收成時是每間加起來。treasury 是扣掉還款、罰款後，公司現金真正多了多少；income 含月卡多給的。 */
export interface Harvest { profit: number; treasury: number; income: number; due: number; wind: number; loan: { paid: number; repaid: number; owed: number } | null }
