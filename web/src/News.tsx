// 新聞文字：提到公司或產業時，用顏色標出是利多還是利空，並附上今天的漲跌。
import type { CompanyView, NewsView } from '../../shared/api.ts';
import { INDUSTRIES, type IndustryId } from '../../shared/economy.ts';
import { change, tone, useStore } from './store.ts';
import { Delta } from './ui.tsx';

type Tone = 'up' | 'down' | 'flat';
let list: CompanyView[] | null = null, byName = new Map<string, number>(), names: RegExp | null = null;
const safe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const find = (names: string[]) => (names.length ? new RegExp(`(${[...names].sort((a, b) => b.length - a.length).map(safe).join('|')})`) : null); // 名字長的優先比對
/** 公司名單沒變就不用重做比對規則。 */
function known(companies: CompanyView[]) {
  if (companies !== list) { list = companies; byName = new Map(companies.map((c) => [c.name, c.id])); names = find([...byName.keys()]); }
  return names;
}

/** 新聞主角用這則新聞的利多或利空上色；順帶提到的公司用今天的漲跌上色。 */
function Name({ id, text, fixed }: { id: number | undefined; text: string; fixed: Tone | null }) {
  const today = useStore((s) => { const c = s.companies.find((x) => x.id === id); return c?.status === 'listed' ? tone(change(c, s.prices[id!])) : 'flat'; }), t = fixed ?? today;
  return <span className={`co ${t}`}>{t !== 'flat' && <i aria-label={t === 'up' ? '漲' : '跌'}>{t === 'up' ? '▲' : '▼'}</i>}{text}</span>;
}
export function NewsText({ n }: { n: NewsView }) {
  const companies = useStore((s) => s.companies), rule = known(companies), gone = n.name && !byName.has(n.name) ? n.name : null; // 已經倒閉或下市的公司不在名單上
  const parts = gone ? n.text.split(gone).flatMap((x, i) => (i ? [gone, x] : [x])) : rule ? n.text.split(rule) : [n.text];
  return <>{parts.map((x, i) => (x === gone || byName.has(x) ? <Name key={i} id={byName.get(x)} text={x} fixed={x === n.name || byName.get(x) === n.companyId ? n.tone : null} /> : x))}</>;
}

/** 這則新聞影響哪些產業。 */
export const Effects = ({ of }: { of: NewsView }) => <>{Object.entries(of.effects ?? {}).map(([i, t]) => <span key={i} className={`fxtag ${t}`}>{INDUSTRIES[i as IndustryId].name}{t === 'up' ? '▲' : '▼'}</span>)}</>;

/** 新聞主角今天的漲跌幅。 */
export function Today({ of }: { of: NewsView }) {
  const x = useStore((s) => { const c = s.companies.find((k) => k.id === of.companyId); return c?.status === 'listed' ? change(c, s.prices[c.id]) : null; });
  return x === null ? null : <span className="todaypx">今天股價 <Delta x={x} /></span>;
}
