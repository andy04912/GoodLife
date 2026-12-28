// 新聞文字：提到公司或產業時，用顏色標出是利多還是利空，並附上這則消息當下造成的影響。
import type { CompanyView, NewsView } from '../../shared/api.ts';
import { INDUSTRIES, type IndustryId } from '../../shared/economy.ts';
import { useStore } from './store.ts';

type Tone = 'up' | 'down' | 'flat';
let list: CompanyView[] | null = null, byName = new Map<string, number>(), names: RegExp | null = null;
const safe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const find = (names: string[]) => (names.length ? new RegExp(`(${[...names].sort((a, b) => b.length - a.length).map(safe).join('|')})`) : null); // 名字長的優先比對
/** 公司名單沒變就不用重做比對規則。 */
function known(companies: CompanyView[]) {
  if (companies !== list) { list = companies; byName = new Map(companies.map((c) => [c.name, c.id])); names = find([...byName.keys()]); }
  return names;
}

/** 只標這則消息影響到的公司，順帶提到的不標；顏色照消息當時的利多利空，不跟著今天的股價變。 */
const Name = ({ text, tone: t }: { text: string; tone: Tone }) => <span className={`co ${t}`}>{t !== 'flat' && <i aria-label={t === 'up' ? '漲' : '跌'}>{t === 'up' ? '▲' : '▼'}</i>}{text}</span>;
export function NewsText({ n }: { n: NewsView }) {
  const companies = useStore((s) => s.companies), rule = known(companies), gone = n.name && !byName.has(n.name) ? n.name : null; // 已經倒閉或下市的公司不在名單上
  const parts = gone ? n.text.split(gone).flatMap((x, i) => (i ? [gone, x] : [x])) : rule ? n.text.split(rule) : [n.text];
  const toneOf = (x: string): Tone => { const id = byName.get(x); return n.impact?.find((k) => k.companyId !== undefined && k.companyId === id)?.tone ?? ((x === n.name || id === n.companyId ? n.tone : null) ?? 'flat'); };
  return <>{parts.map((x, i) => (x === gone || byName.has(x) ? <Name key={i} text={x} tone={toneOf(x)} /> : x))}</>;
}

/** 這則消息當下造成的影響。舊消息沒有記錄，只標得出影響哪些產業。 */
export const Effects = ({ of }: { of: NewsView }) => <>{of.impact ? of.impact.map((x) => <span key={x.text} className={`fxtag ${x.tone}`}>{x.text}</span>) : Object.entries(of.effects ?? {}).map(([i, t]) => <span key={i} className={`fxtag ${t}`}>{INDUSTRIES[i as IndustryId].name}{t === 'up' ? '▲' : '▼'}</span>)}</>;
