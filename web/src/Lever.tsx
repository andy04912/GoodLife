// 槓桿：放一筆押金，賺賠照好幾倍算，做多做空都可以。規則在 server/lever.ts，數值在 shared/economy.ts 的 LEVER。
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { CompanyDetail, CompanyView, GainView } from '../../shared/api.ts';
import { LEVER, leverAt, leverQty, leverWorth, type Lever } from '../../shared/economy.ts';
import { Diff } from './Emblem.tsx';
import { GainFacts, gainTitle } from './Gains.tsx';
import { report } from './Modal.tsx';
import { NumField, quickOf } from './NumField.tsx';
import { Facts2, Points } from './Table.tsx';
import { act, int, useStore } from './store.ts';

const nameOf = (dir: Lever['dir']) => (dir > 0 ? '做多' : '做空');

/** 我的槓桿單：現在拿得回多少、股價到哪裡會自動平倉，平倉按鈕就在上面。 */
export function Levered({ c, l, price, done }: { c: CompanyView; l: Lever; price: number; done: () => void }) {
  const [busy, setBusy] = useState(false), v = Math.min(leverWorth(l, price), l.margin * (1 + LEVER.top));
  const close = async () => {
    setBusy(true);
    const r = await act<{ sale: GainView }>('lever/close', { companyId: c.id }), sale = r?.result.sale;
    if (sale) report(gainTitle(sale), sale.gain! < 0, { text: <GainFacts x={sale} /> });
    setBusy(false);
    done();
  };
  return (
    <section className="card position levered"><header><b>你的槓桿單</b><small>{nameOf(l.dir)} {l.times} 倍・開倉價 {l.entry.toFixed(2)}</small></header>
      <div className="line"><span><small>押金 {int(l.margin)}</small><b>現在拿回 {int(v)}</b></span><span className="px"><small>未實現</small><Diff v={v - l.margin} base={l.margin} /></span></div>
      <Facts2 two rows={[['賠到這裡自動平倉', leverAt(l, LEVER.keep).toFixed(2)], ['賺到這裡自動平倉', leverAt(l, 1 + LEVER.top) > 0 && leverAt(l, 1 + LEVER.top).toFixed(2)], ['每小時利息', int((l.qty * price * LEVER.daily) / 24)], ['已經付了', int(l.paid)]]} />
      <button type="button" className={`cta big ${l.dir > 0 ? 'sell' : 'buy'}`} disabled={busy} onClick={() => void close()}>平倉</button></section>
  );
}

/** 開槓桿單：方向、倍數、押金，一次看完再按。 */
export function LeverTrade({ c, price, done }: { c: CompanyDetail; price: number; done: () => void }) {
  const cash = useStore((s) => Math.floor(s.me!.cash)), { most, shut } = c.lever;
  const [side, setDir] = useState<Lever['dir']>(1), dir = side === shut ? (-side as Lever['dir']) : side, [want, setWant] = useState(10), [raw, setRaw] = useState(''), [busy, setBusy] = useState(false), go = useRef<HTMLButtonElement>(null);
  const times = Math.min(want, most), margin = Number(raw) || 0, max = Math.max(0, Math.min(cash, c.lever.own ?? cash, Math.floor((c.lever.room * price) / times))), min = Math.ceil(price / times), qty = leverQty(margin, times, price), stock = qty * price, ready = margin >= min && margin <= max && qty > 0;
  useEffect(() => { if (ready) go.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [ready, dir, times]);
  if (!c.lever.ok) return <div className="card trade"><p className="tip">{c.lever.why}</p></div>;
  const l = { dir, qty, margin, entry: price, paid: stock * LEVER.fee }, move = (p: number) => <>{p.toFixed(2)}<small>{p > price ? '漲' : '跌'} {(Math.abs(p / price - 1) * 100).toFixed(1)}%</small></>;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await act<Lever & { stop: number }>('lever/open', { companyId: c.id, dir, times, margin, seen: price });
    if (r) { report(`${nameOf(dir)} ${times} 倍`, false, { text: <Facts2 rows={[['押金', int(margin)], ['股票金額', int(r.result.qty * r.result.entry)], ['自動平倉價', r.result.stop.toFixed(2)]]} /> }); setRaw(''); }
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
      {ready ? <Facts2 two rows={[['股票金額', int(stock)], ['開倉手續費', `−${int(stock * LEVER.fee)}`], ['賠到這裡自動平倉', move(leverAt(l, LEVER.keep))], ['賺到這裡自動平倉', leverAt(l, 1 + LEVER.top) > 0 && move(leverAt(l, 1 + LEVER.top))], ['每漲跌 1%', int(stock * 0.01)], ['每小時利息', int((stock * LEVER.daily) / 24)]]} />
        : <Points list={[dir > 0 ? '股價漲了賺，跌了賠' : '股價跌了賺，漲了賠', '最多賠光押金，不會欠錢', `押金賠到剩 ${LEVER.keep * 100}%，會自動平倉`]} />}
      <button ref={go} className={`cta big ${dir > 0 ? 'buy' : 'sell'}`} disabled={busy || !ready}>{nameOf(dir)} {times} 倍</button>
    </form>
  );
}
