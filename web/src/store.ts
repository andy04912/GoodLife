// 前端狀態、API 呼叫與每秒推播。
import { report } from './Modal.tsx';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ArenaView, CompanyView, DecideResult, Forces, Heat, MarketView, MegaDone, MegaView, MeView, NewsView, ProView, StudioView, TickMessage, WaveView } from '../../shared/api.ts';
import { CFG, HOUR, LEVER, SHORT, payoutOf, leverStop, leverWorth, pathPrice, shortWorth, type IndustryId, type Lever } from '../../shared/economy.ts';
import { skillAll } from '../../shared/talents.ts';
import type { Logo } from '../../shared/logos.ts';

export type Tab = 'company' | 'talent' | 'expand' | 'bank' | 'found' | 'market' | 'power' | 'assets' | 'rank' | 'log';
/** 公司分頁底下的子頁。 */
export const inCompany = (t: Tab) => t === 'company' || t === 'expand' || t === 'bank' || t === 'found';
export interface Toast { id: number; text: string; bad: boolean; go?: number | { offer: number } | { tab?: string; sheet?: number; firm?: number; pro?: number } }
/** studio 是目前選到的那一間公司。 */
export type Me = MeView & { studio: StudioView | null };
interface State {
  phase: 'loading' | 'guest' | 'ready';
  me: Me | null;
  companies: CompanyView[];
  prices: Record<number, number>;
  forces: Forces; // 多空力道
  heat: Heat | null;
  index: number; // 大盤指數
  indexOpen: number;
  sparks: Record<number, number[]>; // 每檔最近 24 小時
  news: NewsView[];
  now: number;
  version: number;
  online: boolean;
  tab: Tab;
  sheet: number | null; // 正在看的公司
  tall: boolean; // 手機面板是否拉高
  toasts: Toast[];
  hot: number[];
  crises: number[]; // 財務危機中的公司
  pool: ProView[]; // 人才池
  card: { pro: number } | { person: number } | null; // 正在看的員工卡
  seat: number | null; // 要帶玩家去看的人才，公司頁捲到他那裡就清掉
  reveal: { label: string; result: DecideResult | null } | null;
  swan: string | null;
  bull: string | null; // 進行中的牛市
  wave: WaveView | null; // 剛發布的黑天鵝或牛市快報
  mega: MegaView | null; // 倒數中的大事件
  megaDone: MegaDone | null; // 剛揭曉的大事件
  preview: { name: string; industry: IndustryId; logo: Logo } | null; // 開業前的大樓預覽
  low: boolean; // 省電模式
  note: boolean; tone: 'light' | 'dark' | 'auto'; // 記事本外觀與它的深淺，見 skin.ts
  replay: number | null; // 重看教學看到第幾步
}

/** 只記在這台裝置的偏好；無痕模式讀不到時當作沒有。 */
export function recall(key: string) { try { return localStorage.getItem(key); } catch { return null; } }
export function remember(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* 記不住就算了 */ } }
/** 分頁標題；記事本外觀不能出現遊戲名稱。 */
export const pageTitle = () => (state.note ? '工作紀錄.txt' : '股得人生 Good Life');
export function setLow(low: boolean) {
  remember('low', low ? '1' : '0');
  set({ low });
}

let state: State = {
  mega: null, megaDone: null,
  phase: 'loading', me: null, companies: [], prices: {}, forces: {}, heat: null, index: 0, indexOpen: 0, sparks: {}, news: [], now: Date.now(), version: 0,
  online: true, tab: 'company', sheet: null, tall: false, toasts: [], hot: [], crises: [], reveal: null, pool: [], card: null, seat: null, swan: null, bull: null, wave: null, preview: null, replay: null, low: recall('low') === '1', note: false, tone: 'auto',
};
const listeners = new Set<() => void>();
export const get = () => state;
export function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
/** selector 要回傳基本型別或 state 裡原有的參考，避免多餘的重繪。 */
export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}

let picked = Number(recall('at')) || 0;
const withStudio = (me: MeView): Me => ({ ...me, studio: me.studios.find((s) => s.id === picked) ?? me.studios[0] ?? null });
/** 切換要管理的公司。 */
export function manage(id: number) {
  picked = id;
  remember('at', String(id));
  if (state.me) set({ me: withStudio(state.me) });
}

// ───────── API ─────────

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError('連不上伺服器，請檢查網路', 0);
  }
  const data = await res.json().catch(() => ({ error: '伺服器暫時沒有回應' }));
  if (!res.ok) {
    if (res.status === 401 && state.phase === 'ready') leave();
    throw new ApiError(data.error ?? '發生錯誤', res.status);
  }
  return data;
}
export const load = <T>(path: string) => call<T>('GET', path);
export const post = <T>(path: string, body: object) => call<T>('POST', path, body);

let toastId = 0;
export function toast(text: string, bad = false, go?: Toast['go']) {
  const t = { id: ++toastId, text, bad, go };
  set({ toasts: [...state.toasts.slice(-2), t] });
  setTimeout(() => set({ toasts: state.toasts.filter((x) => x !== t) }), go ? 9000 : bad ? 5000 : 3500);
}

/** 執行動作；失敗時顯示原因並回傳 null。 */
export async function act<T = unknown>(path: string, body: object = {}): Promise<{ result: T } | null> {
  try {
    const r = await call<{ result: T; me: MeView }>('POST', path, { at: state.me?.studio?.id, ...body });
    set({ me: withStudio(r.me) });
    return r;
  } catch (e) {
    void report((e as Error).message, true);
    void refreshMe(); // 被擋下來多半是畫面上的數字舊了，換成新的再讓他按一次
    return null;
  }
}

/** 先向伺服器取得結果，但過 ms 毫秒才更新畫面，免得資產數字提前洩漏輸贏。 */
let holding = false;
const waiting: NewsView[] = [];
export async function suspense<T>(path: string, body: object, ms: number): Promise<T | null> {
  holding = true;
  const [r] = await Promise.all([call<{ result: T; me: MeView }>('POST', path, { at: state.me?.studio?.id, ...body }).catch((e: Error) => e), new Promise((ok) => setTimeout(ok, ms))]);
  holding = false;
  if (!(r instanceof Error)) set({ me: withStudio(r.me) });
  else void report(r.message, true);
  for (const n of waiting.splice(0)) onNews(n);
  return r instanceof Error ? null : r.result;
}

// ───────── 登入狀態與連線 ─────────

let source: EventSource | null = null, build = '', lastTick = 0;
let meTimer: ReturnType<typeof setTimeout> | undefined;

export async function start() {
  try {
    await enter(await load<MeView>('me'));
  } catch (e) {
    if ((e as ApiError).status === 401) return set({ phase: 'guest' });
    setTimeout(start, 3000);
  }
}
export async function sign(kind: 'login' | 'register', body: object) {
  await enter(await call<MeView>('POST', kind, body));
}
/** 登入完成後要做的事，以及登出時要一起交給伺服器的資料；由 push.tsx 登記。 */
export const session = { ready: () => {}, leaving: async (): Promise<object> => ({}) };
export async function logout() {
  await call('POST', 'logout', await session.leaving()).catch(() => {});
  leave();
}
function leave() {
  source?.close();
  source = null;
  set({ phase: 'guest', me: null, sheet: null, swan: null, bull: null, wave: null, mega: null, megaDone: null, hot: [], crises: [], reveal: null, pool: [], card: null });
}

async function enter(me: MeView) {
  const [market, news] = await Promise.all([load<MarketView>('market'), load<NewsView[]>('news')]);
  applyMarket(market);
  set({ me: withStudio(me), news, phase: 'ready', tab: 'company' });
  connect();
  session.ready();
}
function applyMarket(m: MarketView) {
  set({
    companies: m.companies, version: m.v, heat: m.heat, now: m.t, hot: m.hot, crises: m.crises, swan: m.swan, bull: m.bull, wave: m.wave, mega: m.mega, megaDone: m.megaDone, index: m.index, indexOpen: m.indexOpen, forces: m.f,
    prices: Object.fromEntries(m.companies.filter((c) => c.status === 'listed').map((c) => [c.id, c.price])),
  });
}
export async function refreshMe() {
  const me = await load<MeView>('me').catch(() => null);
  if (!me || state.phase !== 'ready' || holding) return;
  const old = state.me?.studios ?? [];
  set({ me: withStudio(me) });
  for (const s of me.studios) {
    const seen = s.offer && old.find((x) => x.id === s.id)?.offer?.until === s.offer.until, here = state.me?.studio?.id === s.id && state.tab === 'company' && !state.sheet;
    if (s.offer && !seen && !here) toast(`${me.studios.length > 1 ? `${s.name}・` : ''}突發抉擇：${s.offer.title}`, false, { offer: s.id });
  }
}

let fetching = false;
async function refreshMarket() {
  if (fetching) return;
  fetching = true;
  const m = await load<MarketView>('market').catch(() => null);
  if (m) applyMarket(m);
  fetching = false;
}

const same = (a: number[], b: number[]) => (a.join() === b.join() ? a : b); // 沒變就沿用舊的參考，避免重繪

const sameId = <T extends { id: number }>(a: T | null, b: T | null) => (a?.id === b?.id ? a : b);

export const newsListeners = new Set<(n: NewsView) => void>();

function connect() {
  source?.close();
  source = new EventSource('/api/stream');
  source.onopen = () => {
    if (!state.online) void refreshMe();
    set({ online: true });
  };
  source.onerror = () => {
    set({ online: false });
    // 被伺服器拒絕時瀏覽器不會自動重連
    if (source?.readyState === EventSource.CLOSED) setTimeout(() => { if (state.phase === 'ready') connect(); }, 3000);
  };
  source.addEventListener('tick', (e) => {
    const m = JSON.parse((e as MessageEvent).data) as TickMessage;
    lastTick = Date.now();
    if (m.b && build && m.b !== build) { toast('遊戲更新了，馬上重新整理'); build = ''; setTimeout(() => location.reload(), 2500); } else if (m.b) build ||= m.b;
    set({ prices: m.p, forces: m.f, heat: m.heat, now: m.t, index: m.i, swan: m.swan, bull: m.bull, wave: sameId(state.wave, m.wave), mega: state.mega?.bet === m.mega?.bet && state.mega?.miss === m.mega?.miss ? sameId(state.mega, m.mega) : m.mega, megaDone: sameId(state.megaDone, m.megaDone), hot: same(state.hot, m.hot), crises: same(state.crises, m.crises) });
    if (m.v !== state.version) void refreshMarket();
  });
  source.addEventListener('notice', (e) => {
    const n = JSON.parse((e as MessageEvent).data) as { text: string; tone: 'up' | 'down' | null; go?: { tab?: string; sheet?: number; firm?: number; pro?: number } };
    toast(n.text, n.tone === 'down', n.go);
  });
  source.addEventListener('goal', (e) => {
    const g = JSON.parse((e as MessageEvent).data) as { name: string; reward: number };
    toast(`成就達成：${g.name}，鑽石 +${g.reward}`);
  });
  source.addEventListener('me', () => {
    clearTimeout(meTimer);
    meTimer = setTimeout(refreshMe, 150);
  });
  source.addEventListener('news', (e) => {
    const n = JSON.parse((e as MessageEvent).data) as NewsView;
    holding ? waiting.push(n) : onNews(n);
  });
}
function onNews(n: NewsView) {
    if (state.news.some((x) => x.id === n.id)) return;
    set({ news: [n, ...state.news].slice(0, 60) });
    if (n.kind === 'bust' && state.me?.holdings.some((h) => h.companyId === n.companyId)) toast(`${n.text}。你的持股歸零了`, true);
    if (n.kind === 'surge' || n.kind === 'crisis' || n.kind === 'insider') toast(n.text, false, n.companyId ?? undefined);
    // 分頁在背景時，用標題提醒重大消息
    if (document.hidden && !state.note && (n.kind === 'surge' || n.kind === 'swan' || n.kind === 'bull' || n.kind === 'mega')) document.title = `${n.tone === 'up' ? '▲' : '▼'} ${n.text}`;
    for (const l of newsListeners) l(n);
}
setInterval(() => { if (state.phase === 'ready' && !document.hidden) void refreshMe(); }, 30_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) document.title = pageTitle(); if (!document.hidden && state.phase === 'ready') { void refreshMe(); if (Date.now() - lastTick > 5000) connect(); } }); // 手機把遊戲凍結在背景時連線會默默斷掉，切回來就重新接上

// ───────── 由即時股價推算的數字 ─────────

/** 老闆手上這間公司現在值多少。 */
export function liveStake(s: State, st: StudioView) {
  const c = st.status === 'listed' ? s.companies.find((x) => x.id === st.id) : undefined;
  return c && s.prices[c.id] ? c.shares * st.ownership * s.prices[c.id]! : Math.max(0, st.value);
}
/** 做多的力道減掉做空的，占流通股幾成；玩家公司沒有力道，是 undefined。 */
export const forceAt = (s: State, id: number) => { const f = s.forces[id]; return f ? f[0] - f[1] : s.companies.find((c) => c.id === id)?.kind === 'npc' ? 0 : undefined; };
/** 槓桿單現在平倉的成交價，算進自己平倉會推動多少；跟 server/force.ts 一樣。 */
export const outPrice = (s: State, id: number, l: Pick<Lever, 'dir' | 'qty'>) => { const c = s.companies.find((x) => x.id === id); return pathPrice(s.prices[id] ?? 0, forceAt(s, id) ?? 0, c?.float ? (-l.dir * l.qty) / c.float : 0); };
/** 總資產的三個部分，跟著股價每秒變動。 */
export function liveParts(s: State) {
  const { me, prices } = s;
  if (!me) return { cash: 0, stocks: 0, company: 0, total: 0 };
  let cash = me.cash - me.owed, stocks = 0, company = 0;
  for (const o of me.orders) if (o.side === 'buy') cash += o.qty * o.limit * (1 + CFG.fee);
  for (const h of me.holdings) stocks += h.qty * (prices[h.companyId] ?? 0);
  for (const x of me.shorts) stocks += shortWorth(x, prices[x.companyId] ?? 0);
  for (const x of me.levers) stocks += leverWorth(x, outPrice(s, x.companyId, x));
  for (const st of me.studios) company += liveStake(s, st);
  return { cash, stocks, company, total: cash + stocks + company };
}
/** 股票的未實現損益：現在的市值減掉買進成本。只有股票才分已實現與未實現。 */
export const livePaper = (s: State) => liveParts(s).stocks - (s.me ? spentOn(s.me) : 0);
/** 放在股票上的本錢：持股的買進成本，加上空單和槓桿單的押金。 */
export const spentOn = (me: MeView) => me.holdings.reduce((n, h) => n + h.cost, 0) + me.shorts.reduce((n, x) => n + x.margin, 0) + me.levers.reduce((n, x) => n + x.margin, 0);
/** 我有幾筆：持股、空單、槓桿單。 */
export const countOf = (me: MeView) => me.holdings.length + me.shorts.length + me.levers.length;
/** 持股、空單、槓桿單列在一起，值得多的在前面。cost：成本或押金；each：買進均價或賣出均價、開倉價；tag：寫在名稱旁邊的標籤。 */
export const positions = (me: MeView, prices: State['prices'], s: State = state) => [
  ...me.holdings.map((h) => ({ companyId: h.companyId, qty: h.qty, cost: h.cost, each: h.cost / h.qty, price: prices[h.companyId] ?? 0, value: h.qty * (prices[h.companyId] ?? 0), short: null, lever: null, tag: '' })),
  ...me.shorts.map((x) => ({ companyId: x.companyId, qty: x.qty, cost: x.margin, each: x.open / x.qty, price: prices[x.companyId] ?? 0, value: shortWorth(x, prices[x.companyId] ?? 0), short: x, lever: null, tag: '做空' })),
  ...me.levers.map((x) => ({ companyId: x.companyId, qty: x.qty, cost: x.margin, each: x.entry, price: prices[x.companyId] ?? 0, value: leverWorth(x, outPrice(s, x.companyId, x)), short: null, lever: x, tag: `${x.dir > 0 ? '做多' : '做空'} ${x.times} 倍` })),
].sort((a, b) => b.value - a.value);
/** 全部槓桿單合計最多賠多少，跟 server/lever.ts 的 leverLimit 一樣。 */
export const leverLimit = (s: State) => Math.max(0, LEVER.lose * (liveParts(s).total - s.me!.leverOff - s.me!.levers.reduce((n, x) => n + leverWorth(x, outPrice(s, x.companyId, x)) - x.margin, 0)));
/** 這張槓桿單會被強制平倉的成交價：全部單子合計賠到上限才會平，所以要算進其他單子的賺賠。0 是賠不到。畫面上的股價要再除以 outPrice / 股價。 */
export const stopOf = (s: State, l: Parameters<typeof leverWorth>[0], companyId = 0) => leverStop(l, leverLimit(s) + s.me!.levers.reduce((n, x) => n + (x.companyId === companyId ? 0 : leverWorth(x, outPrice(s, x.companyId, x)) - x.margin), 0));
/** 做空一天約要付多少：借股票的費用，加上公司發的分紅。 */
export const shortDaily = (c: Parameters<typeof dividendOf>[0], price: number, qty: number) => (price * SHORT.daily * (1 - perk('borrow')) + dividendOf(c)) * qty;
/** 我手上人才的專長加起來多少，用在我自己的股票。 */
const perk = (kind: 'divi' | 'borrow') => skillAll(get().me?.studios ?? [], kind);
/** 我持有這檔股票，每天大約領多少分紅；人才專長多領的也算。 */
export const myDividend = (c: Parameters<typeof dividendOf>[0], qty: number) => dividendOf(c) * qty * (1 + perk('divi'));
/** 一股一天大約領多少分紅：照昨天公布的獲利，乘上分給股東的比例。 */
export const dividendOf = (c: Pick<CompanyView, 'report' | 'shares' | 'kind' | 'industry'>) => (c.shares ? (c.report * payoutOf(c)) / c.shares : 0);
/** 每天配多少：照現價買，每天大約領回幾成。 */
export const yieldOf = (c: Parameters<typeof dividendOf>[0], price: number | undefined) => (price ? dividendOf(c) / price : 0);
export const yieldText = (c: Parameters<typeof dividendOf>[0], price: number | undefined) => `${(yieldOf(c, price) * 100).toFixed(1)}%`;
/** 帶正負號的百分比，一位小數。 */
export const signed1 = (x: number) => `${x < 0 ? '−' : '+'}${(Math.abs(x) * 100).toFixed(1)}%`;
export const liveNetworth = (s: State) => Math.round(liveParts(s).total);

/** 權謀頁資料；自己的狀態變了或每 15 秒重抓一次。 */
export function useArena() {
  const [data, setData] = useState<ArenaView | null>(null), me = useStore((s) => s.me);
  useEffect(() => {
    let on = true;
    const pull = () => void load<ArenaView>('arena').then((d) => { if (on) setData(d); }, () => {});
    pull();
    const t = setInterval(pull, 15_000);
    return () => { on = false; clearInterval(t); };
  }, [me]);
  return data;
}
/** 前往某個分頁；公司子頁與其他分頁共用。 */
/** 帶玩家到這位人才上班的公司和部門。 */
export const goSeat = (pro: number, at: number) => { manage(at); set({ card: null, seat: pro }); goTab('company'); };
export const goTab = (tab: Tab) => set({ tab, sheet: null, tall: true });

let sparkAt = 0;
/** 小走勢圖資料；5 分鐘內不重抓。 */
export function useSparks() {
  useEffect(() => {
    if (Date.now() - sparkAt < 300_000) return;
    sparkAt = Date.now();
    void load<Record<number, number[]>>('sparks').then((sparks) => set({ sparks }), () => { sparkAt = 0; });
  }, []);
  return useStore((s) => s.sparks);
}
export function livePending(s: State) {
  const st = s.me?.studio;
  if (!st) return 0;
  return st.pending + (st.rate * Math.max(0, Math.min(s.now, st.fullAt) - st.at)) / HOUR;
}
export const change = (c: CompanyView, price: number | undefined) => (price && c.dayOpen ? price / c.dayOpen - 1 : 0);

// ───────── 數字格式 ─────────

/** 人情只顯示到小數一位，而且無條件捨去，才不會看起來夠用其實不夠。 */
export const favor = (n: number) => (Math.floor(n * 10) / 10).toFixed(1);
/** 薪水這類小數字：整數不顯示小數點。 */
export const wage = (n: number) => (Math.round(n * 10) / 10).toLocaleString('zh-TW');
export const int = (n: number) => Math.floor(n).toLocaleString('zh-TW');
/** 個人現金；負的時候寫負多少。me.cash 是能動用的，最少是 0。 */
export const purse = (me: MeView) => (me.owed > 0 && me.cash <= 0 ? `−${int(Math.ceil(me.owed))}` : int(me.cash));
/** 要從個人現金付這麼多，還差多少；現金是負的要連負的一起補。夠付就是 0。 */
export const lackOf = (me: MeView, cost: number) => (cost > me.cash ? Math.ceil(cost - me.cash + me.owed) : 0);
export const big = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e8) return `${(n / 1e8).toFixed(2)} 億`;
  if (a >= 1e6) return `${(n / 1e4).toFixed(0)} 萬`;
  if (a >= 1e4) return `${(n / 1e4).toFixed(1)} 萬`;
  return int(n);
};
export const pct = (x: number, digits = 2) => {
  const v = Number((x * 100).toFixed(digits)) || 0; // 避免顯示 -0.0%
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}%`;
};
export const tone = (x: number) => (x > 0.00005 ? 'up' : x < -0.00005 ? 'down' : 'flat');
export const arrow = (x: number) => (x > 0.00005 ? '▲' : x < -0.00005 ? '▼' : '–');
export const clock = (t: number) => new Date(t).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
export const ago = (t: number, now: number) => {
  const m = Math.floor((now - t) / 60_000);
  return m < 1 ? '剛剛' : m < 60 ? `${m} 分鐘前` : m < 1440 ? `${Math.floor(m / 60)} 小時前` : `${Math.floor(m / 1440)} 天前`;
};
export const span = (ms: number) => {
  const m = Math.max(0, Math.ceil(ms / 60_000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  return d ? `${d} 天${h ? ` ${h} 小時` : ''}` : h ? `${h} 小時${m % 60 ? ` ${m % 60} 分` : ''}` : `${m} 分鐘`;
};
