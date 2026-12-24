import { useState } from 'react';
import type { CompanyView } from '../../shared/api.ts';
import { INDUSTRIES, INDUSTRY_IDS, type IndustryId } from '../../shared/economy.ts';
import { act, big, change, int, set, useStore } from './store.ts';
import { Delta, HEAT, HeatBar, heatLevel } from './ui.tsx';

export function Market() {
  const [filter, setFilter] = useState<IndustryId | null>(null), [mode, setMode] = useState<'all' | 'gain' | 'loss'>('all');
  const heat = useStore((s) => s.heat)!, companies = useStore((s) => s.companies);
  // 排序只在切換時或每 10 秒更新，清單才不會一直跳動
  const order = useStore((s) => (mode === 'all' ? '' : s.companies.filter((c) => c.status === 'listed').map((c) => [c.id, change(c, s.prices[c.id])] as const).sort((a, b) => (mode === 'gain' ? b[1] - a[1] : a[1] - b[1])).map((x) => x[0]).join()));
  const [held, setHeld] = useState({ order, at: 0, mode });
  if (held.mode !== mode || Date.now() - held.at > 10_000) if (held.order !== order || held.mode !== mode) setHeld({ order, at: Date.now(), mode });
  const rank = held.order.split(',').map(Number);
  const rows = companies.filter((c) => c.status === 'listed' && (!filter || c.industry === filter)).sort((a, b) => (mode === 'all' ? 0 : rank.indexOf(a.id) - rank.indexOf(b.id)));
  const waiting = companies.filter((c) => c.status === 'private' && (!filter || c.industry === filter));
  return (
    <div className="stack">
      <Portfolio />
      <div className="sectors" role="group" aria-label="依產業篩選">
        {INDUSTRY_IDS.map((id) => <button key={id} aria-pressed={filter === id} onClick={() => setFilter(filter === id ? null : id)}><b>{INDUSTRIES[id].name}</b><HeatBar z={heat[id]} /><small>{HEAT[heatLevel(heat[id])]}</small></button>)}
      </div>
      <div className="seg">{([['all', '全部'], ['gain', '漲最多'], ['loss', '跌最多']] as const).map(([k, l]) => <button key={k} aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>)}</div>
      <ul className="stocks">{rows.map((c) => <Row key={c.id} c={c} />)}</ul>
      {waiting.length > 0 && <><h3>還沒上市</h3><ul className="chips">{waiting.map((c) => <li key={c.id}><button onClick={() => set({ sheet: c.id })}>{c.name}<small>{c.owner}・{c.floors} 層樓</small></button></li>)}</ul></>}
    </div>
  );
}

function Row({ c }: { c: CompanyView }) {
  const price = useStore((s) => s.prices[c.id] ?? c.price), hot = useStore((s) => s.hot.includes(c.id)), crisis = useStore((s) => s.crises.includes(c.id));
  return (
    <li><button className={hot ? 'hot' : crisis ? 'crisis-row' : ''} onClick={() => set({ sheet: c.id })}>
      <span><b>{c.name}</b>{hot && <i className="flag">飆漲中</i>}{crisis && <i className="flag dark">財務危機</i>}<small>{INDUSTRIES[c.industry].name}{c.owner && `・${c.owner}`}・市值 {big(price * c.shares)}</small></span>
      <span className="px">{price.toFixed(2)}<Delta x={change(c, price)} /></span>
    </button></li>
  );
}

function Portfolio() {
  const [all, setAll] = useState(false);
  const me = useStore((s) => s.me)!, companies = useStore((s) => s.companies), prices = useStore((s) => s.prices);
  const name = (id: number) => companies.find((c) => c.id === id)?.name ?? '';
  const total = me.holdings.reduce((n, h) => n + h.qty * (prices[h.companyId] ?? 0), 0), cost = me.holdings.reduce((n, h) => n + h.cost, 0);
  return (
    <section className="card">
      <header><b>我的持股</b>{cost > 0 ? <small>{int(total)} <Delta x={total / cost - 1} /></small> : <small>現金 {int(me.cash)}</small>}</header>
      {me.holdings.length === 0 && <p className="hint">還沒有持股。點下面任何一家公司就能買。</p>}
      <ul className="rows">
        {(all ? me.holdings : me.holdings.slice(0, 4)).map((h) => { const v = h.qty * (prices[h.companyId] ?? 0); return <li key={h.companyId}><button onClick={() => set({ sheet: h.companyId })}><span>{name(h.companyId)}<small>{int(h.qty)} 股</small></span><span className="px">{int(v)}<Delta x={v / h.cost - 1} /></span></button></li>; })}
        {me.orders.map((o) => <li key={`o${o.id}`} className="order"><span>{name(o.companyId)}<small>{o.limit.toFixed(2)} {o.side === 'buy' ? '以下買進' : '以上賣出'} {int(o.qty)} 股</small></span><button className="link" onClick={() => void act('order/cancel', { id: o.id })}>取消掛單</button></li>)}
      </ul>
      {me.holdings.length > 4 && <button className="link" onClick={() => setAll(!all)}>{all ? '收合' : `看全部 ${me.holdings.length} 檔`}</button>}
    </section>
  );
}
