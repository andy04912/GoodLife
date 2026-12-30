// 個股頁：走勢圖、買賣、股東。
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { Candle2, CompanyDetail, CompanyView, GainView } from '../../shared/api.ts';
import { CFG, INDUSTRIES, SHORT, execPrice, payoutOf, round2, shortStop, shortWorth, slipFor, tradeBill, type Short } from '../../shared/economy.ts';
import { Diff, Emblem, Gain } from './Emblem.tsx';
import { LineChart, Ranges, stamp, type Range } from './LineChart.tsx';
import { groupTitle } from '../../shared/arena.ts';
import { Doomed } from './Doom.tsx';
import { Flags } from './Power.tsx';
import { GainFacts, gainTitle } from './Gains.tsx';
import { MegaCard } from './Mega.tsx';
import { Strike } from './Strike.tsx';
import { report } from './Modal.tsx';
import { Facts2, Points } from './Table.tsx';
import { act, big, change, dividendOf, int, load, set, shortDaily, tone, useStore, yieldText } from './store.ts';
import { Delta, HEAT, Quick, Tick, heatLevel } from './ui.tsx';

export function Quote({ id }: { id: number }) {
  const c = useStore((s) => s.companies.find((x) => x.id === id)), price = useStore((s) => s.prices[id] ?? 0), hot = useStore((s) => s.hot.includes(id)), crisis = useStore((s) => s.crises.includes(id));
  const heat = useStore((s) => (c && s.heat ? s.heat[c.industry] : 0)), me = useStore((s) => s.me)!;
  const [detail, setDetail] = useState<CompanyDetail | null>(null);
  const refresh = () => void load<CompanyDetail>(`company?id=${id}`).then(setDetail, () => {});
  useEffect(refresh, [id, me]);
  const back = <button className="link back" onClick={() => set({ sheet: null })}>‹ 返回</button>;
  if (!c) return <div className="stack">{back}<p>這家公司已經下市了。</p></div>;
  const mine = me.holdings.find((h) => h.companyId === id), short = me.shorts.find((x) => x.companyId === id);
  return (
    <div className="stack">
      {back}
      <div className="title"><Emblem c={c} size={62} /><div><h2>{c.name}{hot && <i className="flag">飆漲中</i>}{crisis && <i className="flag dark">財務危機</i>}<Flags c={c} /></h2>
        <p className="hint">{INDUSTRIES[c.industry].name}業・景氣{HEAT[heatLevel(heat)]}{c.owner && `・老闆 ${c.owner}`}{c.group && `・${groupTitle(c.group)}`}</p>{c.motto && <p className="motto">{c.motto}</p>}</div></div>
      {crisis && <div className="tip bad"><b>這家公司可能倒閉</b><Facts2 rows={[['揭曉', '幾小時內'], ['倒閉', '股票歸零'], ['撐過去', '股價大反彈']]} /></div>}
      {c.status === 'private' ? (detail && c.wind ? <><Doomed c={{ ...detail, wind: c.wind }} /><Strike c={detail} done={refresh} /></> : <Facts2 rows={[['狀態', '還沒上市'], ['大樓', `${c.floors} 層`], ['員工', `${c.staff} 人`]]} />) : (
        <>
          <p className="spot"><strong className={`quote ${tone(change(c, price))}`}><Tick v={price} /></strong><Delta x={change(c, price)} /></p>
          <MegaCard id={id} price={price} qty={mine?.qty ?? -(short?.qty ?? 0)} />
          <Chart id={id} price={price} avg={mine ? mine.cost / mine.qty : short ? short.open / short.qty : null} />
          <dl className="tiles"><div><dt>市值</dt><dd>{big(price * c.shares)}</dd></div><div><dt>昨日獲利</dt><dd>{big(c.report)}</dd></div><div><dt>股東人數</dt><dd>{detail?.holders.length ?? 0}</dd></div></dl>
          <section className="card pays"><header><b>分紅</b><small>{c.kind === 'npc' ? '每小時整點發一次' : '老闆收成時發放'}</small></header>
            <dl className="tiles"><div><dt>每股每天約</dt><dd>{dividendOf(c).toFixed(2)}</dd></div><div><dt>每天配</dt><dd>{yieldText(c, price)}</dd></div><div><dt>你每天約領</dt><dd>{int(dividendOf(c) * (mine?.qty ?? 0))}</dd></div></dl>
            <small className="hint">照昨天公布的獲利估算，公司把獲利的 {Math.round(payoutOf(c) * 100)}% 分給股東。</small></section>
          {mine && <section className="card position"><header><b>你的持股</b><small>{int(mine.qty)} 股・均價 {(mine.cost / mine.qty).toFixed(2)}</small></header><div className="line"><span><small>成本 {int(mine.cost)}</small><b>現在值 {int(mine.qty * price)}</b></span><span className="px"><small>未實現</small><Diff v={mine.qty * price - mine.cost} base={mine.cost} /></span></div></section>}
          {short && <Shorted c={c} s={short} price={price} />}
          {me.studios.some((s) => s.id === id) ? <p className="hint">這是你的公司，老闆不能買賣自家股票。</p> : detail?.banned ? <p className="tip">你剛買過它的新聞，24 小時內不能買賣這檔股票。</p> : detail && <Trade key={id} c={detail} price={price} held={mine?.qty ?? 0} cost={mine ? mine.cost / mine.qty : 0} locked={mine?.locked ?? 0} short={short} done={refresh} />}
          {detail && <Strike c={detail} done={refresh} />}
          {detail && detail.holders.length > 0 && <><h3>股東</h3><ul className="holders">{detail.holders.map((h, i) => <li key={i}><span>{h.name}{h.owner && '（老闆）'}</span><i style={{ width: `${Math.max(1, h.pct * 100)}%` }} /><b>{(h.pct * 100).toFixed(h.pct < 0.01 ? 2 : 1)}%</b></li>)}</ul></>}
        </>
      )}
    </div>
  );
}

/** 我的空單：現在拿得回多少，漲到哪裡會自動結束。 */
function Shorted({ c, s, price }: { c: CompanyView; s: Short; price: number }) {
  const v = shortWorth(s, price);
  return (
    <section className="card position"><header><b>你的空單</b><small>{int(s.qty)} 股・賣出均價 {(s.open / s.qty).toFixed(2)}</small></header>
      <div className="line"><span><small>押金 {int(s.margin)}</small><b>現在拿回 {int(v)}</b></span><span className="px"><small>未實現</small><Diff v={v - s.margin} base={s.margin} /></span></div>
      <Facts2 rows={[['自動回補價', shortStop(s).toFixed(2)], ['每天要付約', int(shortDaily(c, price, s.qty))], ['已經付了', s.paid >= 1 && int(s.paid)]]} /></section>
  );
}

/** 在現金、持股上限與市場剩餘股數內最多能買幾股。 */
function maxBuy(cash: number, price: number, float: number, limit: number, prior: number) {
  let lo = 0, hi = Math.max(0, limit);
  while (lo < hi) {
    const q = Math.ceil((lo + hi) / 2), gross = round2(execPrice(price, 'buy', q, float, prior) * q);
    if (gross + round2(gross * CFG.fee) <= cash) lo = q;
    else hi = q - 1;
  }
  return lo;
}

type Side = 'buy' | 'sell' | 'short' | 'cover';
const SIDES: Record<Side, { name: string; look: 'buy' | 'sell' }> = { buy: { name: '買進', look: 'buy' }, sell: { name: '賣出', look: 'sell' }, short: { name: '做空', look: 'sell' }, cover: { name: '回補', look: 'buy' } };
function validPrice(value: string) {
  return /^\d+(?:\.\d{1,2})?$/.test(value) && Number(value) > 0 && Number.isSafeInteger(Math.round(Number(value) * 100));
}

function Trade({ c, price, held, cost, locked, short, done }: { c: CompanyDetail; price: number; held: number; cost: number; locked: number; short: Short | undefined; done: () => void }) {
  const cash = useStore((s) => s.me!.cash);
  const [pick, setPick] = useState<Side>(short ? 'cover' : 'buy'), [limited, setLimited] = useState(false);
  const [qty, setQty] = useState(''), [limit, setLimit] = useState(''), [busy, setBusy] = useState(false);
  const sides: Side[] = short ? ['cover', 'short'] : held > 0 ? ['buy', 'sell'] : ['buy', 'short'], side = sides.includes(pick) ? pick : sides[0]!; // 同一檔不能又持有又做空，所以永遠只有兩顆
  const { look } = SIDES[side], q = Number(qty) || 0, buy = look === 'buy', lim = Number(limit) || 0, bare = side === 'short' || side === 'cover', byLimit = limited && !bare; // 做空與回補只有立即成交
  const room = Math.max(0, Math.min(c.available, Math.floor(c.float * CFG.holdCap) - held));
  const max = side === 'cover' ? short!.qty : side === 'short' ? Math.min(c.short.room, Math.floor(cash / price)) : !buy ? held - locked : byLimit && lim > 0 ? Math.min(room, Math.floor(cash / (lim * (1 + CFG.fee)))) : maxBuy(cash, price, c.float, room, c.prior.buy);
  const slip = slipFor(q + 2 * c.prior[look], c.float), unit = byLimit ? round2(lim / (buy ? 1 + slip : 1 - slip)) : price; // 掛單要等股價好到付得起大量交易費才會成交
  const deal = byLimit ? lim : execPrice(price, look, q, c.float, c.prior[look]), bill = tradeBill(unit, deal, look, q), sign = buy ? '+' : '−', ready = Number.isSafeInteger(q) && q > 0 && q <= max && Number.isFinite(unit) && unit > 0 && (!byLimit || validPrice(limit)), go = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (ready) go.current?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }); }, [ready, side, byLimit]); // 輸入股數後，試算和按鈕自動捲進畫面
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    const body = { companyId: c.id, side, qty: q };
    if (byLimit) {
      if (await act('order', { ...body, limit: lim })) report(`掛單成功：${lim.toFixed(2)} ${buy ? '以下買進' : '以上賣出'}`);
    } else {
      const r = await act<{ total: number; sale?: GainView; stop?: number }>('trade', body), sale = r?.result.sale;
      if (r && side === 'short') setPick('cover'); // 做空後，下一步多半是回補
      if (sale) report(gainTitle(sale), sale.gain! < 0, { text: <GainFacts x={sale} /> });
      else if (r) report(side === 'short' ? `做空 ${int(q)} 股` : `買進 ${int(q)} 股，共付 ${int(r.result.total)}`, false, side === 'short' ? { text: <Facts2 rows={[['押金', int(r.result.total)], ['自動回補價', r.result.stop!.toFixed(2)]]} /> } : {});
    }
    setQty('');
    setBusy(false);
    done();
  };
  const part = short && { qty: q, margin: (short.margin * q) / short.qty, open: (short.open * q) / short.qty, paid: (short.paid * q) / short.qty }, back = part && Math.max(0, shortWorth(part, deal) - deal * q * CFG.fee);
  const fees: [string, React.ReactNode][] = [['手續費', bill.fee > 0 && `${bare ? '−' : sign}${int(bill.fee)}`], ['大量交易費', bill.big > 0 && `${bare ? '−' : sign}${int(bill.big)}`]];
  const rows: [string, React.ReactNode][] = side === 'short' ? [
    ['單價', unit.toFixed(2)], ['押金', int(price * q)], ...fees,
    ['每天要付約', int(shortDaily(c, price, q))],
    ['自動回補價', shortStop({ qty: q + (short?.qty ?? 0), margin: price * q + (short?.margin ?? 0), open: deal * q * (1 - CFG.fee) + (short?.open ?? 0), paid: short?.paid ?? 0 }).toFixed(2)],
  ] : side === 'cover' ? [
    ['單價', unit.toFixed(2)], ['押金', int(part!.margin)], ...fees, ['拿回', int(back!)], ['這筆', <Gain v={back! - part!.margin} plain />],
  ] : [
    [byLimit && bill.big > 0 ? '股價到這裡才成交' : '單價', unit.toFixed(2)],
    ['股票金額', int(bill.stock)], ...fees,
    [buy ? '共付' : '實收', int(bill.total)],
    ['這筆', !buy && cost > 0 && <Gain v={bill.paid - cost * q} plain />],
    ['每天分紅約', buy && c.report > 0 && int(dividendOf(c) * q)],
  ];
  const seg = <div className="seg side" role="group" aria-label="買賣方向">{sides.map((x) => <button key={x} type="button" className={SIDES[x].look} aria-pressed={side === x} disabled={busy} onClick={() => {
    if (side === x) return;
    setPick(x);
    setQty('');
    setLimit('');
    setLimited(false);
  }}>{x === 'short' && short ? '再做空' : SIDES[x].name}</button>)}</div>;
  if (side === 'short' && !c.short.ok) return <div className="card trade">{seg}<p className="tip">{c.short.why}</p></div>;
  return (
    <form className="card trade" onSubmit={submit}>
      {seg}
      <div className="c-ticket__context">
        <span>{side === 'sell' ? '可賣股數' : side === 'cover' ? '待回補股數' : '可用現金'}</span>
        <strong>{int(side === 'sell' || side === 'cover' ? max : cash)}</strong>
      </div>
      {!bare && <div className="seg" role="group" aria-label="成交方式"><button type="button" aria-pressed={!byLimit} onClick={() => setLimited(false)}>立即成交</button><button type="button" aria-pressed={byLimit} onClick={() => { setLimited(true); if (!limit) setLimit(price.toFixed(2)); }}>到價自動成交</button></div>}
      {byLimit && <label>{buy ? '低於或等於' : '高於或等於'}<input inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value.replace(/[^\d.]/g, ''))} required /></label>}
      <label>股數（最多 {int(max)}）<span className="combo"><input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} required /><Quick last="最多" onPick={(r) => setQty(String(Math.floor(max * r)))} /></span></label>
      {byLimit && limit && !validPrice(limit) ? <p className="c-ticket__notice" role="status">請輸入大於 0 的價格，最多兩位小數。</p>
        : max < 1 && (!byLimit || validPrice(limit)) ? <p className="c-ticket__notice">{side === 'sell' && locked ? '股票已掛單，可到資產頁取消掛單。' : side === 'short' ? '可借股數或押金不足。' : '目前可交易股數為 0，請確認可用現金與股數。'}</p>
        : q > max ? <p className="c-ticket__notice" role="status">超過上限，最多 {int(max)} 股。</p>
        : ready ? <Facts2 two rows={rows} /> : side === 'short' ? <Points list={['股價跌了賺，漲了賠', `押金賠到剩 ${SHORT.keep * 100}%，會自動回補`]} /> : <p className="hint">一小時內{buy ? '買' : '賣'}越多，大量交易費越高，最多 {CFG.maxSlip * 100}%。</p>}
      <button ref={go} className={`cta big ${look}`} disabled={busy || !ready}>{busy ? '送出中…' : (byLimit ? '掛單' : '') + SIDES[side].name + (ready ? ' ' + int(q) + ' 股' : '')}</button>
    </form>
  );
}

// ───────── 走勢圖 ─────────

const RANGES = [['1h', '1 小時'], ['1d', '1 天'], ['1w', '1 週'], ['1m', '1 個月']] as const;
function Chart({ id, price, avg }: { id: number; price: number; avg: number | null }) {
  const [range, setRange] = useState<Range>('1d'), [data, setData] = useState<Candle2[]>([]), [loaded, setLoaded] = useState<Range | null>(null), [table, setTable] = useState(false), shown = loaded ?? range;
  useEffect(() => {
    let on = true;
    const pull = () => void load<Candle2[]>(`history?id=${id}&range=${range}`).then((d) => { if (on) { setData(d); setLoaded(range); } }, () => {});
    pull();
    const timer = setInterval(pull, 60_000);
    return () => { on = false; clearInterval(timer); };
  }, [id, range]);
  const pts = useMemo(() => data.map((k, i) => ({ t: k.t, v: i === data.length - 1 && price ? price : k.c })), [data, price]);
  return (
    <figure className="chart">
      <Ranges list={RANGES} value={range} onPick={setRange}><button className="aslist" aria-pressed={table} onClick={() => setTable(!table)}>數字表</button></Ranges>
      {table ? <div className="table quote"><table><thead><tr><th>時間</th><th>最低</th><th>最高</th><th>收</th></tr></thead><tbody>{data.map((k, i) => <tr key={k.t}><td>{stamp(k.t, shown)}</td><td>{k.l.toFixed(2)}</td><td>{k.h.toFixed(2)}</td><td className={tone(k.c / (data[i - 1]?.c ?? k.o) - 1)}>{k.c.toFixed(2)}</td></tr>).reverse()}</tbody></table></div>
        : <LineChart pts={pts} range={shown} stale={loaded !== range} format={(v) => v.toFixed(2)} label="股價走勢" mark={avg ? { v: avg, text: `你的均價 ${avg.toFixed(2)}` } : null} />}
    </figure>
  );
}
