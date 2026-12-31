// 槓桿：放一筆押金，賺賠照好幾倍算，做多做空都可以。規則在 server/lever.ts，數值在 shared/economy.ts 的 LEVER。
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { CompanyDetail, CompanyView, GainView } from '../../shared/api.ts';
import { CFG, LEVER, leverAt, leverQty, leverWorth, pathPrice, pushOf, shortWorth, type Lever } from '../../shared/economy.ts';
import { Diff } from './Emblem.tsx';
import { GainFacts, gainTitle } from './Gains.tsx';
import { ask, report } from './Modal.tsx';
import { NumField, quickOf } from './NumField.tsx';
import { Facts2, Points } from './Table.tsx';
import { act, forceAt, int, leverLimit, outPrice, signed1, stopOf, useStore } from './store.ts';

const nameOf = (dir: Lever['dir']) => (dir > 0 ? '做多' : '做空');

/** 我的槓桿單：現在拿得回多少、股價到哪裡會自動平倉，平倉按鈕就在上面。 */
export function Levered({ c, l, price, done }: { c: CompanyView; l: Lever; price: number; done: () => void }) {
  const [busy, setBusy] = useState(false), out = useStore((s) => outPrice(s, c.id, l)), k = out / price || 1, v = leverWorth(l, out), stop = useStore((s) => stopOf(s, l, c.id)) / k, zero = leverAt(l, 0) / k, limit = useStore((s) => Math.round(leverLimit(s)));
  const lack = useStore((s) => { const free = s.me!.cash + s.me!.orders.reduce((n, o) => n + (o.side === 'buy' ? o.qty * o.limit * (1 + CFG.fee) : 0), 0), stocks = s.me!.holdings.reduce((n, h) => n + h.qty * (s.prices[h.companyId] ?? 0), 0) + s.me!.shorts.reduce((n, x) => n + shortWorth(x, s.prices[x.companyId] ?? 0), 0); return s.me!.studios.length > 0 && -v > free + stocks * 0.96; }); // 現金和股票付不出來，要賣公司
  const close = async () => {
    if (lack && !await ask({ title: '平倉會賣到你的公司', text: <Points list={['現金和股票不夠付', '上市的公司會賣掉你的股份', '沒上市的公司先拿公司現金，不夠就整間賣掉']} />, yes: `平倉，再付 ${int(-v)}` })) return;
    setBusy(true);
    const r = await act<{ sale: GainView }>('lever/close', { companyId: c.id }), sale = r?.result.sale;
    if (sale) report(gainTitle(sale), sale.gain! < 0, { text: <GainFacts x={sale} /> });
    setBusy(false);
    done();
  };
  return (
    <section className="card position levered"><header><b>你的槓桿單</b><small>{nameOf(l.dir)} {l.times} 倍・開倉價 {l.entry.toFixed(2)}</small></header>
      <div className="line"><span><small>押金 {int(l.margin)}</small><b>{v < 0 ? `平倉要再付 ${int(-v)}` : `現在拿回 ${int(v)}`}</b></span><span className="px"><small>未實現</small><Diff v={v - l.margin} base={l.margin} /></span></div>
      <Facts2 two rows={[['押金賠光', zero > 0 && zero.toFixed(2)], ['強制平倉', stop > 0 && stop.toFixed(2)], ['最多會賠', int(Math.min(limit, l.dir > 0 ? l.qty * l.entry : Infinity))], ['每小時利息', int((l.qty * price * LEVER.daily) / 24)], ['已經付了', int(l.paid)]]} />
      <button type="button" className={`cta big ${l.dir > 0 ? 'sell' : 'buy'}`} disabled={busy} onClick={() => void close()}>平倉</button></section>
  );
}

/** 開槓桿單：方向、倍數、押金，一次看完再按。 */
export function LeverTrade({ c, price, done }: { c: CompanyDetail; price: number; done: () => void }) {
  const cash = useStore((s) => Math.floor(s.me!.cash)), { most, shut } = c.lever;
  const [side, setDir] = useState<Lever['dir']>(1), dir = side === shut ? (-side as Lever['dir']) : side, [want, setWant] = useState(10), [raw, setRaw] = useState(''), [busy, setBusy] = useState(false), go = useRef<HTMLButtonElement>(null);
  const times = Math.min(want, most), margin = Number(raw) || 0, max = Math.max(0, Math.min(cash, c.lever.own, Math.floor((c.lever.room[dir > 0 ? 0 : 1] * price) / times), Math.floor(c.lever.book / times))), min = Math.ceil(price / times), qty = leverQty(margin, times, price), x = useStore((s) => forceAt(s, c.id) ?? 0), part = (dir * qty) / c.float, entry = pathPrice(price, x, part), after = price * Math.exp(pushOf(x + part) - pushOf(x)), stock = qty * entry, ready = margin >= min && margin <= max && qty > 0;
  const l = { dir, qty, margin, entry, paid: stock * LEVER.fee }, k = entry / after, stop = useStore((s) => (ready ? stopOf(s, l) : 0)) / k, zero = leverAt(l, 0) / k, // 開倉後股價到了 after，平倉會照 entry 成交
     limit = useStore((s) => Math.round(leverLimit(s))), worst = Math.min(limit, dir > 0 ? stock : Infinity);
  useEffect(() => { if (ready) go.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [ready, dir, times]);
  if (!c.lever.ok) return <div className="card trade"><p className="tip">{c.lever.why}</p></div>;
  const move = (p: number) => <>{p.toFixed(2)}<small>{p > after ? '漲' : '跌'} {(Math.abs(p / after - 1) * 100).toFixed(1)}%</small></>;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await act<Lever & { stop: number }>('lever/open', { companyId: c.id, dir, times, margin, seen: price });
    if (r) { report(`${nameOf(dir)} ${times} 倍`, false, { text: <Facts2 rows={[['押金', int(margin)], ['股票金額', int(r.result.qty * r.result.entry)], ['最多會賠', int(worst)], ['強制平倉價', r.result.stop > 0 && r.result.stop.toFixed(2)]]} /> }); setRaw(''); }
    setBusy(false);
    done();
  };
  return (
    <form className="card trade levertrade" onSubmit={submit}>
      <div className="seg side" role="group" aria-label="看漲還是看跌">{([1, -1] as const).map((d) => <button key={d} type="button" className={d > 0 ? 'buy' : 'sell'} disabled={d === shut} aria-pressed={dir === d} onClick={() => setDir(d)}>{nameOf(d)}</button>)}</div>
      {shut !== 0 && <p className="hint">剛有{shut > 0 ? '好' : '壞'}消息，現在只能{nameOf(-shut as Lever['dir'])}。</p>}
      <div className="times" role="group" aria-label="倍數">{LEVER.times.map((n) => <button key={n} type="button" className="chip" disabled={n > most} aria-pressed={times === n} onClick={() => setWant(n)}>{n} 倍</button>)}</div>
      {most < 100 && <p className="hint">大事件倒數中，這檔最高 {most} 倍。</p>}
      <NumField className="margin" label="押金" min={min} max={max} value={raw} onChange={setRaw} quick={quickOf(max)} />
      {ready ? <Facts2 two rows={[['成交價', entry.toFixed(2)], ['推動股價', signed1(after / price - 1)], ['股票金額', int(stock)], ['開倉手續費', `−${int(stock * LEVER.fee)}`], ['押金賠光', zero > 0 && move(zero)], ['強制平倉', stop > 0 && move(stop)], ['最多會賠', int(worst)], ['每漲跌 1%', int(stock * 0.01)], ['每小時利息', int((stock * LEVER.daily) / 24)]]} />
        : <Points list={[dir > 0 ? '股價漲了賺，跌了賠' : '股價跌了賺，漲了賠', `開得越多，自己把股價${dir > 0 ? '推得越高，成交價越貴' : '壓得越低，成交價越差'}`, '押金賠光就扣現金，不夠就賣你的股票，再不夠就賣你公司的股份', `最多賠到總資產的 ${LEVER.lose * 100}%，就強制平倉（補助金不算）`]} />}
      <button ref={go} className={`cta big ${dir > 0 ? 'buy' : 'sell'}`} disabled={busy || !ready}>{nameOf(dir)} {times} 倍</button>
    </form>
  );
}
