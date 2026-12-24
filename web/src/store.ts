// 前端狀態、API 呼叫與每秒推播。
import { useSyncExternalStore } from 'react';
import type { CompanyView, DecideResult, DrawnCard, Heat, MarketView, MeView, NewsView, TickMessage } from '../../shared/api.ts';
import { CFG, HOUR, type IndustryId } from '../../shared/economy.ts';

export type Tab = 'company' | 'talent' | 'expand' | 'market' | 'rank' | 'log';
export interface Toast { id: number; text: string; bad: boolean; go?: number | 'offer' }
interface State {
  phase: 'loading' | 'guest' | 'ready';
  me: MeView | null;
  companies: CompanyView[];
  prices: Record<number, number>;
  heat: Heat | null;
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
  drawn: DrawnCard[] | null; // 剛抽到的卡
  card: { talent: string } | { person: number } | null; // 正在看的員工卡
  reveal: { label: string; result: DecideResult | null } | null;
  swan: string | null;
  preview: { name: string; industry: IndustryId } | null; // 開業前的大樓預覽
  low: boolean; // 省電模式
}

/** 只記在這台裝置的偏好；無痕模式讀不到時當作沒有。 */
export function recall(key: string) { try { return localStorage.getItem(key); } catch { return null; } }
export function remember(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* 記不住就算了 */ } }
export function setLow(low: boolean) {
  remember('low', low ? '1' : '0');
  set({ low });
}

let state: State = {
  phase: 'loading', me: null, companies: [], prices: {}, heat: null, news: [], now: Date.now(), version: 0,
  online: true, tab: 'company', sheet: null, tall: false, toasts: [], hot: [], crises: [], reveal: null, drawn: null, card: null, swan: null, preview: null, low: recall('low') === '1',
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

let toastId = 0;
export function toast(text: string, bad = false, go?: number | 'offer') {
  const t = { id: ++toastId, text, bad, go };
  set({ toasts: [...state.toasts.slice(-2), t] });
  setTimeout(() => set({ toasts: state.toasts.filter((x) => x !== t) }), go ? 9000 : bad ? 5000 : 3500);
}

/** 執行動作；失敗時顯示原因並回傳 null。 */
export async function act<T = unknown>(path: string, body: object = {}): Promise<{ result: T } | null> {
  try {
    const r = await call<{ result: T; me: MeView }>('POST', path, body);
    set({ me: r.me });
    return r;
  } catch (e) {
    toast((e as Error).message, true);
    return null;
  }
}

/** 先向伺服器取得結果，但過 ms 毫秒才更新畫面，免得資產數字提前洩漏輸贏。 */
let holding = false;
const waiting: NewsView[] = [];
export async function suspense<T>(path: string, body: object, ms: number): Promise<T | null> {
  holding = true;
  const [r] = await Promise.all([call<{ result: T; me: MeView }>('POST', path, body).catch((e: Error) => e), new Promise((ok) => setTimeout(ok, ms))]);
  holding = false;
  if (!(r instanceof Error)) set({ me: r.me });
  else toast(r.message, true);
  for (const n of waiting.splice(0)) onNews(n);
  return r instanceof Error ? null : r.result;
}

// ───────── 登入狀態與連線 ─────────

let source: EventSource | null = null;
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
export async function logout() {
  await call('POST', 'logout', {}).catch(() => {});
  leave();
}
function leave() {
  source?.close();
  source = null;
  set({ phase: 'guest', me: null, sheet: null, swan: null, hot: [], crises: [], reveal: null, drawn: null, card: null });
}

async function enter(me: MeView) {
  const [market, news] = await Promise.all([load<MarketView>('market'), load<NewsView[]>('news')]);
  applyMarket(market);
  set({ me, news, phase: 'ready', tab: 'company' });
  connect();
}
function applyMarket(m: MarketView) {
  set({
    companies: m.companies, version: m.v, heat: m.heat, now: m.t, hot: m.hot, crises: m.crises, swan: m.swan,
    prices: Object.fromEntries(m.companies.filter((c) => c.status === 'listed').map((c) => [c.id, c.price])),
  });
}
export async function refreshMe() {
  const me = await load<MeView>('me').catch(() => null);
  if (!me || state.phase !== 'ready' || holding) return;
  const old = state.me?.studio?.offer, fresh = me.studio?.offer;
  set({ me });
  if (fresh && fresh.until !== old?.until) toast(`突發抉擇：${fresh.title}`, false, 'offer');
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
    set({ prices: m.p, heat: m.heat, now: m.t, swan: m.swan, hot: same(state.hot, m.hot), crises: same(state.crises, m.crises) });
    if (m.v !== state.version) void refreshMarket();
  });
  source.addEventListener('goal', (e) => {
    const g = JSON.parse((e as MessageEvent).data) as { name: string; reward: number };
    toast(`成就達成：${g.name}，履歷 +${g.reward}`);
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
    if (n.kind === 'surge' || n.kind === 'crisis') toast(n.text, false, n.companyId ?? undefined);
    // 分頁在背景時，用標題提醒重大消息
    if (document.hidden && (n.kind === 'surge' || n.kind === 'swan')) document.title = `${n.tone === 'up' ? '▲' : '▼'} ${n.text}`;
    for (const l of newsListeners) l(n);
}
setInterval(() => { if (state.phase === 'ready' && !document.hidden) void refreshMe(); }, 30_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) document.title = '股得人生 Good Life'; if (!document.hidden && state.phase === 'ready') void refreshMe(); });

// ───────── 由即時股價推算的數字 ─────────

export function liveNetworth(s: State) {
  const { me, prices, companies } = s;
  if (!me) return 0;
  let n = me.cash;
  for (const o of me.orders) if (o.side === 'buy') n += o.qty * o.limit * (1 + CFG.fee);
  for (const h of me.holdings) n += h.qty * (prices[h.companyId] ?? 0);
  const st = me.studio;
  if (st) {
    const c = st.status === 'listed' ? companies.find((x) => x.id === st.id) : undefined;
    n += c && prices[c.id] ? c.shares * st.ownership * prices[c.id]! : st.value;
  }
  return Math.round(n);
}
export function livePending(s: State) {
  const st = s.me?.studio;
  if (!st) return 0;
  return st.pending + (st.rate * Math.max(0, Math.min(s.now, st.fullAt) - st.at)) / HOUR;
}
export const change = (c: CompanyView, price: number | undefined) => (price && c.dayOpen ? price / c.dayOpen - 1 : 0);

// ───────── 數字格式 ─────────

export const int = (n: number) => Math.floor(n).toLocaleString('zh-TW');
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
