// 個股頁：走勢圖、買賣、股東。
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { Candle2, CompanyDetail } from '../../shared/api.ts';
import { CFG, INDUSTRIES, execPrice, round2 } from '../../shared/economy.ts';
import { act, big, change, clock, int, load, set, toast, useStore } from './store.ts';
import { Delta, HEAT, Quick, heatLevel } from './ui.tsx';

export function Quote({ id }: { id: number }) {
  const c = useStore((s) => s.companies.find((x) => x.id === id)), price = useStore((s) => s.prices[id] ?? 0), hot = useStore((s) => s.hot.includes(id)), crisis = useStore((s) => s.crises.includes(id));
  const heat = useStore((s) => (c && s.heat ? s.heat[c.industry] : 0)), me = useStore((s) => s.me)!;
  const [detail, setDetail] = useState<CompanyDetail | null>(null);
  const refresh = () => void load<CompanyDetail>(`company?id=${id}`).then(setDetail, () => {});
  useEffect(refresh, [id]);
  const back = <button className="link back" onClick={() => set({ sheet: null })}>‹ 返回</button>;
  if (!c) return <div className="stack">{back}<p>這家公司已經下市了。</p></div>;
  const mine = me.holdings.find((h) => h.companyId === id);
  return (
    <div className="stack">
      {back}
      <div><h2>{c.name}{hot && <i className="flag">飆漲中</i>}{crisis && <i className="flag dark">財務危機</i>}</h2>
        <p className="hint">{INDUSTRIES[c.industry].name}業・景氣{HEAT[heatLevel(heat)]}{c.owner && `・老闆 ${c.owner}`}</p>{c.motto && <p className="motto">{c.motto}</p>}</div>
      {crisis && <p className="tip bad">這家公司可能倒閉，股票會直接歸零；撐過去就會大反彈。幾小時內揭曉。</p>}
      {c.status === 'private' ? <p>還沒上市。大樓 {c.floors} 層，員工 {c.staff} 人。</p> : (
        <>
          <p className="spot"><strong>{price.toFixed(2)}</strong><Delta x={change(c, price)} /></p>
          <Chart id={id} price={price} avg={mine ? mine.cost / mine.qty : null} />
          <dl className="tiles"><div><dt>市值</dt><dd>{big(price * c.shares)}</dd></div><div><dt>昨日公布日獲利</dt><dd>{big(c.report)}</dd></div><div><dt>你持有</dt><dd>{int(mine?.qty ?? 0)} 股</dd></div></dl>
          {me.studio?.id === id ? <p className="hint">這是你的公司，老闆不能買賣自家股票。</p> : detail && <Trade c={detail} price={price} held={mine?.qty ?? 0} locked={mine?.locked ?? 0} done={refresh} />}
          {detail && detail.holders.length > 0 && <><h3>股東</h3><ul className="holders">{detail.holders.map((h, i) => <li key={i}><span>{h.name}{h.owner && '（老闆）'}</span><i style={{ width: `${Math.max(1, h.pct * 100)}%` }} /><b>{(h.pct * 100).toFixed(h.pct < 0.01 ? 2 : 1)}%</b></li>)}</ul></>}
        </>
      )}
    </div>
  );
}

/** 在現金、持股上限與市場剩餘股數內最多能買幾股。 */
function maxBuy(cash: number, price: number, float: number, limit: number) {
  let lo = 0, hi = Math.max(0, limit);
  while (lo < hi) {
    const q = Math.ceil((lo + hi) / 2), gross = round2(execPrice(price, 'buy', q, float) * q);
    if (gross + round2(gross * CFG.fee) <= cash) lo = q;
    else hi = q - 1;
  }
  return lo;
}

function Trade({ c, price, held, locked, done }: { c: CompanyDetail; price: number; held: number; locked: number; done: () => void }) {
  const cash = useStore((s) => s.me!.cash);
  const [side, setSide] = useState<'buy' | 'sell'>('buy'), [byLimit, setByLimit] = useState(false);
  const [qty, setQty] = useState(''), [limit, setLimit] = useState(''), [busy, setBusy] = useState(false);
  const q = Number(qty) || 0, buy = side === 'buy', lim = Number(limit) || 0;
  const room = Math.max(0, Math.min(c.available, Math.floor(c.float * CFG.holdCap) - held));
  const max = !buy ? held - locked : byLimit && lim > 0 ? Math.min(room, Math.floor(cash / (lim * (1 + CFG.fee)))) : maxBuy(cash, price, c.float, room);
  const unit = byLimit ? lim : q ? execPrice(price, side, q, c.float) : price, gross = unit * q, fee = gross * CFG.fee;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body = { companyId: c.id, side, qty: q };
    if (byLimit) {
      if (await act('order', { ...body, limit: lim })) toast(`掛單成功：${lim.toFixed(2)} ${buy ? '以下買進' : '以上賣出'}`);
    } else {
      const r = await act<{ price: number }>('trade', body);
      if (r) toast(`${buy ? '買進' : '賣出'} ${int(q)} 股，成交價 ${r.result.price.toFixed(2)}`);
    }
    setQty('');
    setBusy(false);
    done();
  };
  return (
    <form className="card trade" onSubmit={submit}>
      <div className="seg side" role="group" aria-label="買賣方向"><button type="button" className="buy" aria-pressed={buy} onClick={() => setSide('buy')}>買進</button><button type="button" className="sell" aria-pressed={!buy} onClick={() => setSide('sell')}>賣出</button></div>
      <div className="seg" role="group" aria-label="成交方式"><button type="button" aria-pressed={!byLimit} onClick={() => setByLimit(false)}>立即成交</button><button type="button" aria-pressed={byLimit} onClick={() => { setByLimit(true); if (!limit) setLimit(price.toFixed(2)); }}>到價自動成交</button></div>
      {byLimit && <label>{buy ? '低於或等於' : '高於或等於'}<input inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value.replace(/[^\d.]/g, ''))} required /></label>}
      <label>股數（最多 {int(max)}）<span className="combo"><input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} required /><Quick last="最多" onPick={(r) => setQty(String(Math.floor(max * r)))} /></span></label>
      <p className="hint">{q > 0 && unit > 0 ? <>單價約 {unit.toFixed(2)}，手續費 {int(Math.ceil(fee))}，{buy ? '共付' : '實收'} <b>{int(buy ? Math.ceil(gross + fee) : gross - fee)}</b></> : '單筆越大，成交價會越不利。'}</p>
      <button className={`cta big ${side}`} disabled={busy || q < 1 || q > max || (byLimit && lim <= 0)}>{byLimit ? '掛單' : buy ? '買進' : '賣出'}</button>
    </form>
  );
}

// ───────── 走勢圖 ─────────

const RANGES = [['1h', '1 小時'], ['1d', '1 天'], ['1w', '1 週'], ['1m', '1 個月']] as const;
type Range = (typeof RANGES)[number][0];
const stamp = (t: number, r: Range) => (r === '1h' || r === '1d' ? clock(t) : new Date(t).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', ...(r === '1w' ? { hour: '2-digit', hour12: false } : {}) }));

function niceTicks(lo: number, hi: number, n = 4) {
  const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(v);
  return { ticks: out, digits: Math.max(0, Math.min(2, -Math.floor(Math.log10(step) + 1e-9))) };
}

function Chart({ id, price, avg }: { id: number; price: number; avg: number | null }) {
  const [range, setRange] = useState<Range>('1d'), [data, setData] = useState<Candle2[]>([]), [loaded, setLoaded] = useState<Range | null>(null);
  const [table, setTable] = useState(false), [hover, setHover] = useState<number | null>(null), [W, setW] = useState(400);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, e!.contentRect.width)));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    let on = true;
    const pull = () => void load<Candle2[]>(`history?id=${id}&range=${range}`).then((d) => { if (on) { setData(d); setLoaded(range); } }, () => {});
    pull();
    const timer = setInterval(pull, 60_000);
    return () => { on = false; clearInterval(timer); };
  }, [id, range]);

  const H = 196, R = 46, B = 24, T = 10, shown = loaded ?? range;
  const pts = useMemo(() => data.map((k, i) => ({ t: k.t, v: i === data.length - 1 && price ? price : k.c })), [data, price]);
  const geo = useMemo(() => {
    if (pts.length < 2) return null;
    const vs = pts.map((p) => p.v), lo0 = Math.min(...vs), hi0 = Math.max(...vs), pad = Math.max((hi0 - lo0) * 0.12, hi0 * 0.002);
    const lo = lo0 - pad, hi = hi0 + pad, t0 = pts[0]!.t, t1 = pts.at(-1)!.t;
    const x = (t: number) => ((t - t0) / (t1 - t0)) * (W - R - 6), y = (v: number) => T + ((hi - v) / (hi - lo)) * (H - T - B);
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join('');
    return { x, y, lo, hi, line, area: `${line}V${H - B}H0z`, ...niceTicks(lo, hi) };
  }, [pts, W]);

  const at = hover !== null ? pts[hover] : undefined;
  const move = (clientX: number) => {
    if (!geo) return;
    const px = clientX - box.current!.getBoundingClientRect().left;
    let best = 0;
    pts.forEach((p, i) => { if (Math.abs(geo.x(p.t) - px) < Math.abs(geo.x(pts[best]!.t) - px)) best = i; });
    setHover(best);
  };
  return (
    <figure className="chart">
      <div className="ranges">
        {RANGES.map(([r, label]) => <button key={r} aria-pressed={range === r} onClick={() => { setRange(r); setHover(null); }}>{label}</button>)}
        <button className="aslist" aria-pressed={table} onClick={() => setTable(!table)}>數字表</button>
      </div>
      <div ref={box} className={loaded === range ? 'plot' : 'plot stale'}>
        {table ? (
          <div className="table"><table><thead><tr><th>時間</th><th>最低</th><th>最高</th><th>收</th></tr></thead>
            <tbody>{[...data].reverse().map((k) => <tr key={k.t}><td>{stamp(k.t, shown)}</td><td>{k.l.toFixed(2)}</td><td>{k.h.toFixed(2)}</td><td>{k.c.toFixed(2)}</td></tr>)}</tbody></table></div>
        ) : (
          <svg
            width={W} height={H} tabIndex={0} role="img" aria-label={at ? `${stamp(at.t, shown)}，股價 ${at.v.toFixed(2)}` : `股價走勢，目前 ${price.toFixed(2)}，用左右鍵查看各時間點`}
            onPointerMove={(e) => move(e.clientX)} onPointerDown={(e) => move(e.clientX)} onPointerLeave={() => setHover(null)} onBlur={() => setHover(null)}
            onKeyDown={(e) => {
              const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
              if (d) { e.preventDefault(); setHover(Math.min(pts.length - 1, Math.max(0, (hover ?? pts.length - 1) + d))); }
            }}
          >
            {geo && (
              <>
                {geo.ticks.map((v) => <g key={v}><path className="grid" d={`M0 ${geo.y(v)}H${W - R}`} /><text x={W - R + 6} y={geo.y(v) + 4}>{v.toFixed(geo.digits)}</text></g>)}
                {[0, 1, 2, 3].map((i) => { const p = pts[Math.round((i / 3) * (pts.length - 1))]!; return <text key={i} x={geo.x(p.t)} y={H - 6} textAnchor={i === 0 ? 'start' : i === 3 ? 'end' : 'middle'}>{stamp(p.t, shown)}</text>; })}
                <path className="area" d={geo.area} /><path className="line" d={geo.line} />
                {avg && avg > geo.lo && avg < geo.hi && <g className="avg"><path d={`M0 ${geo.y(avg)}H${W - R}`} /><text x="4" y={geo.y(avg) - 5}>你的均價 {avg.toFixed(2)}</text></g>}
                {at ? <><path className="cross" d={`M${geo.x(at.t)} ${T}V${H - B}`} /><circle className="dot" cx={geo.x(at.t)} cy={geo.y(at.v)} r="4.5" /></> : <circle className="dot" cx={geo.x(pts.at(-1)!.t)} cy={geo.y(pts.at(-1)!.v)} r="4.5" />}
              </>
            )}
          </svg>
        )}
        {at && geo && !table && <div className="tipbox" style={{ left: Math.min(W - R - 96, Math.max(0, geo.x(at.t) - 48)) }}><b>{at.v.toFixed(2)}</b><span>{stamp(at.t, shown)}</span></div>}
      </div>
    </figure>
  );
}
