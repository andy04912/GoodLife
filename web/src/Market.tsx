import { useEffect, useMemo, useState } from 'react';
import type { Candle2, CompanyView } from '../../shared/api.ts';
import { INDUSTRIES, INDUSTRY_IDS, type IndustryId } from '../../shared/economy.ts';
import { Emblem, Diff, Spark } from './Emblem.tsx';
import { LineChart, Ranges } from './LineChart.tsx';
import { Flags } from './Power.tsx';
import { Facts2 } from './Table.tsx';
import { change, int, liveParts, load, set, spentOn, tone, useSparks, useStore, yieldOf, yieldText } from './store.ts';
import { Delta, HEAT, HeatBar, Tick, heatLevel } from './ui.tsx';

export function Market() {
  const [filter, setFilter] = useState<IndustryId | null>(null), [mode, setMode] = useState<'all' | 'gain' | 'loss' | 'pay'>('all');
  const heat = useStore((s) => s.heat)!, companies = useStore((s) => s.companies);
  // 排序只在切換時或每 10 秒更新，清單才不會一直跳動
  const order = useStore((s) => (mode === 'all' ? '' : s.companies.filter((c) => c.status === 'listed').map((c) => [c.id, mode === 'pay' ? yieldOf(c, s.prices[c.id]) : change(c, s.prices[c.id])] as const).sort((a, b) => (mode === 'loss' ? a[1] - b[1] : b[1] - a[1])).map((x) => x[0]).join()));
  const [held, setHeld] = useState({ order, at: 0, mode });
  if (held.mode !== mode || Date.now() - held.at > 10_000) if (held.order !== order || held.mode !== mode) setHeld({ order, at: Date.now(), mode });
  const rank = held.order.split(',').map(Number);
  const rows = companies.filter((c) => c.status === 'listed' && (!filter || c.industry === filter)).sort((a, b) => (mode === 'all' ? 0 : rank.indexOf(a.id) - rank.indexOf(b.id)));
  const waiting = companies.filter((c) => c.status === 'private' && (!filter || c.industry === filter));
  return (
    <div className="stack">
      <Index />
      <Mine />
      <Sales />
      <div className="sectors" role="group" aria-label="依產業篩選">
        {INDUSTRY_IDS.map((id) => <button key={id} aria-pressed={filter === id} onClick={() => setFilter(filter === id ? null : id)}><b>{INDUSTRIES[id].name}</b><HeatBar z={heat[id]} /><small>{HEAT[heatLevel(heat[id])]}</small></button>)}
      </div>
      <div className="seg">{([['all', '全部'], ['gain', '漲最多'], ['loss', '跌最多'], ['pay', '分紅多']] as const).map(([k, l]) => <button key={k} aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>)}</div>
      {mode === 'pay' && <Facts2 rows={[['股價變動小', '配得多'], ['股價變動大', '配得少']]} />}
      <ul className="stocks">{rows.map((c) => <Row key={c.id} c={c} />)}</ul>
      {waiting.length > 0 && <><h3>還沒上市</h3><ul className="chips">{waiting.map((c) => <li key={c.id}><button onClick={() => set({ sheet: c.id })}><Emblem c={c} size={34} /><span>{c.name}<small>{c.owner}・{c.wind ? '下市還債中' : `${c.floors} 層樓`}</small></span></button></li>)}</ul></>}
    </div>
  );
}

function Row({ c }: { c: CompanyView }) {
  const price = useStore((s) => s.prices[c.id] ?? c.price), hot = useStore((s) => s.hot.includes(c.id)), crisis = useStore((s) => s.crises.includes(c.id)), mega = useStore((s) => s.mega?.companyId === c.id), held = useStore((s) => s.me!.holdings.some((h) => h.companyId === c.id)), shorted = useStore((s) => s.me!.shorts.some((x) => x.companyId === c.id)), sparks = useSparks();
  return (
    <li><button className={hot ? 'hot' : crisis ? 'crisis-row' : ''} onClick={() => set({ sheet: c.id })}>
      <Emblem c={c} />
      <span className="who2"><b>{c.name}</b><small>{INDUSTRIES[c.industry].name}{c.owner && `・${c.owner}`}{held && <i className="held">持有</i>}{shorted && <i className="held shorted">做空</i>}</small><small>每天配 {yieldText(c, price)}</small>{mega && <i className="flag">大事件</i>}{hot && <i className="flag">飆漲中</i>}{crisis && <i className="flag dark">財務危機</i>}<Flags c={c} /></span>
      <Spark data={sparks[c.id]} now={price} />
      <span className="px"><span className={`quote ${tone(change(c, price))}`}><Tick v={price} /></span><Delta x={change(c, price)} /></span>
    </button></li>
  );
}

const RANGES = [['1h', '1 小時'], ['1d', '1 天'], ['1w', '1 週']] as const;
/** 大盤指數與今天漲跌家數。 */
function Index() {
  const v = useStore((s) => s.index), open = useStore((s) => s.indexOpen), up = useStore((s) => s.companies.filter((c) => c.status === 'listed' && change(c, s.prices[c.id]) > 0.0005).length), down = useStore((s) => s.companies.filter((c) => c.status === 'listed' && change(c, s.prices[c.id]) < -0.0005).length);
  const [range, setRange] = useState<'1h' | '1d' | '1w'>('1d'), [data, setData] = useState<{ range: string; list: Candle2[] } | null>(null);
  useEffect(() => { let on = true; void load<Candle2[]>(`history?id=0&range=${range}`).then((list) => { if (on) setData({ range, list }); }, () => {}); return () => { on = false; }; }, [range]);
  const pts = useMemo(() => (data?.list ?? []).map((k, i, a) => ({ t: k.t, v: i === a.length - 1 ? v : k.c })), [data, v]), x = open ? v / open - 1 : 0;
  return (
    <section className="card index"><div className="line"><div><small>人生加權指數</small><strong className={`quote ${tone(x)}`}>{v.toLocaleString('zh-TW', { maximumFractionDigits: 0 })}</strong> <Delta x={x} /></div><p className="breadth"><span className="up">{up} 家漲</span><span className="down">{down} 家跌</span></p></div>
      <Ranges list={RANGES} value={range} onPick={setRange} /><LineChart pts={pts} range={range} stale={data?.range !== range} height={130} format={(n) => n.toFixed(0)} label="大盤指數" /></section>
  );
}

/** 正在出售的公司。 */
function Sales() {
  const list = useStore((s) => s.companies.filter((c) => c.forSale).map((c) => c.id).join()), companies = useStore((s) => s.companies);
  if (!list) return null;
  return <section className="card"><header><b>公司出售中</b><small>買下就能當老闆</small></header><ul className="chips">{companies.filter((c) => c.forSale).map((c) => <li key={c.id}><button onClick={() => set({ sheet: c.id })}><Emblem c={c} size={34} /><span>{c.name}<small>{c.owner}</small></span></button></li>)}</ul></section>;
}

/** 持股摘要，細節在資產頁。 */
function Mine() {
  const me = useStore((s) => s.me)!, stocks = useStore((s) => Math.round(liveParts(s).stocks)), cost = spentOn(me);
  return <button className="card mine" onClick={() => set({ tab: 'assets', sheet: null, tall: true })}><span><small>我的持股 {me.holdings.length + me.shorts.length} 檔</small><b>{int(stocks)}</b></span>{cost > 0 && <span className="todaypx">未實現 <Diff v={stocks - cost} base={cost} /></span>}<em>看明細 ›</em></button>;
}
