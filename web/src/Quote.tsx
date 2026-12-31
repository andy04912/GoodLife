// 個股頁：走勢圖、買賣、股東。
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Candle2, CompanyDetail, CompanyView, GainView } from '../../shared/api.ts';
import { CFG, INDUSTRIES, SHORT, execPrice, maxBuy, payoutOf, pushOf, round2, shortStop, shortWorth, slipFor, tradeBill, type Lever, type Short } from '../../shared/economy.ts';
import { Diff, Emblem, Gain } from './Emblem.tsx';
import { LineChart, Ranges, stamp, type Range } from './LineChart.tsx';
import { Force } from './Force.tsx';
import { SiegeCards } from './Gang.tsx';
import { GANG, groupTitle } from '../../shared/arena.ts';
import { Doomed } from './Doom.tsx';
import { LeverTrade, Levered } from './Lever.tsx';
import { Flags } from './Power.tsx';
import { GainFacts, gainTitle } from './Gains.tsx';
import { MegaCard } from './Mega.tsx';
import { Strike } from './Strike.tsx';
import { report } from './Modal.tsx';
import { Facts2, Points } from './Table.tsx';
import { act, big, change, dividendOf, forceAt, get, int, load, myDividend, set, shortDaily, signed1, tone, useStore, yieldText } from './store.ts';
import { NumField, quickOf } from './NumField.tsx';
import { Delta, HEAT, Tick, heatLevel } from './ui.tsx';

export function Quote({ id }: { id: number }) {
  const c = useStore((s) => s.companies.find((x) => x.id === id)), price = useStore((s) => s.prices[id] ?? 0), hot = useStore((s) => s.hot.includes(id)), crisis = useStore((s) => s.crises.includes(id));
  const heat = useStore((s) => (c && s.heat ? s.heat[c.industry] : 0)), me = useStore((s) => s.me)!;
  const [detail, setDetail] = useState<CompanyDetail | null>(null);
  const refresh = () => void load<CompanyDetail>(`company?id=${id}`).then(setDetail, () => {});
  useEffect(refresh, [id, me]);
  const back = <button className="link back" onClick={() => set({ sheet: null })}>‹ 返回</button>;
  if (!c) return <div className="stack">{back}<p>這家公司已經下市了。</p></div>;
  const mine = me.holdings.find((h) => h.companyId === id), short = me.shorts.find((x) => x.companyId === id), lever = me.levers.find((x) => x.companyId === id);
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
          {detail && <SiegeCards c={detail} own={c.ownerId === me.id} done={refresh} />}
          <Chart id={id} price={price} avg={mine ? mine.cost / mine.qty : short ? short.open / short.qty : null} />
          {c.kind === 'npc' && <Force c={c} price={price} />}
          {mine && <section className="card position"><header><b>你的持股</b><small>{int(mine.qty)} 股・均價 {(mine.cost / mine.qty).toFixed(2)}</small></header><div className="line"><span><small>成本 {int(mine.cost)}</small><b>現在值 {int(mine.qty * price)}</b></span><span className="px"><small>未實現</small><Diff v={mine.qty * price - mine.cost} base={mine.cost} /></span></div></section>}
          {short && <Shorted c={c} s={short} price={price} />}
          {lever && <Levered c={c} l={lever} price={price} done={refresh} />}
          {me.studios.some((s) => s.id === id) ? <p className="hint">這是你的公司，老闆不能買賣自家股票。</p> : detail?.banned ? <p className="tip">你剛買過它的新聞，半小時內不能買賣這檔股票。</p> : detail && <Deal key={String(Boolean(short))} short={Boolean(short)} held={Boolean(mine?.qty)} c={detail} price={price} done={refresh} lever={lever}>{(side) => side === 'buy' && detail.gang?.noBuy ? <p className="tip">你剛號召大家看衰它，{GANG.noBuyMs / 3_600_000} 小時內不能買它的股票。</p> : side === 'cover' && detail.gang?.report?.mine && detail.gang.report.result === null ? <p className="tip">你的放空報告還沒揭曉，揭曉後才能回補。</p> : <Trade c={detail} price={price} side={side} held={mine?.qty ?? 0} cost={mine ? mine.cost / mine.qty : 0} locked={mine?.locked ?? 0} short={short} done={refresh} />}</Deal>}
          <dl className="tiles"><div><dt>市值</dt><dd>{big(price * c.shares)}</dd></div><div><dt>昨日獲利</dt><dd>{big(c.report)}</dd></div><div><dt>股東人數</dt><dd>{detail?.holders.length ?? 0}</dd></div></dl>
          <section className="card pays"><header><b>分紅</b><small>{c.kind === 'npc' ? '每小時整點發一次' : '老闆收成時發放'}</small></header>
            <dl className="tiles"><div><dt>每股每天約</dt><dd>{dividendOf(c).toFixed(2)}</dd></div><div><dt>每天配</dt><dd>{yieldText(c, price)}</dd></div><div><dt>你每天約領</dt><dd>{int(myDividend(c, mine?.qty ?? 0))}</dd></div></dl>
            <small className="hint">照昨天公布的獲利估算，公司把獲利的 {Math.round(payoutOf(c) * 100)}% 分給股東。</small></section>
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

type Side = 'buy' | 'sell' | 'short' | 'cover';
const SIDES: Record<Side, { name: string; look: 'buy' | 'sell' }> = { buy: { name: '買進', look: 'buy' }, sell: { name: '賣出', look: 'sell' }, short: { name: '做空', look: 'sell' }, cover: { name: '回補', look: 'buy' } };
/** 買賣方向的按鈕固定在畫面底部，一打開個股就按得到；捲到下單的地方時，剛好停在表單上面。已經有槓桿單時，平倉在上面那張卡片，這裡可以加碼。 */
function Deal({ c, price, done, lever, held, short, children }: { c: CompanyDetail; price: number; done: () => void; lever?: Lever; held: boolean; short: boolean; children: (side: Side) => ReactNode }) {
  const sides: Side[] = short ? ['cover', 'short'] : held ? ['buy', 'sell'] : ['buy', 'short']; // 同一檔不能又持有又做空，所以永遠只有兩顆
  const [pick, setPick] = useState<Side | 'lever'>(sides[0]!), box = useRef<HTMLDivElement>(null), side = pick === 'lever' || sides.includes(pick) ? pick : sides[0]!;
  const go = (x: Side | 'lever') => { const wait = get().tall ? 0 : 320; setPick(x); set({ tall: true }); setTimeout(() => box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), wait); }; // 手機面板要先拉高，捲動才會停對位置
  return (
    <>
      <div className="seg side buybar" role="group" aria-label="買賣方式">{sides.map((x) => <button key={x} type="button" className={SIDES[x].look} aria-pressed={side === x} onClick={() => go(x)}>{x === 'short' && short ? '再做空' : SIDES[x].name}</button>)}<button type="button" aria-pressed={side === 'lever'} onClick={() => go('lever')}>{lever ? '加碼' : '槓桿'}</button></div>
      <div className="dealbox" ref={box}>{side === 'lever' ? <LeverTrade key={lever ? 'add' : 'new'} c={c} price={price} done={done} old={lever} /> : children(side)}</div>
    </>
  );
}

function Trade({ c, price, side, held, cost, locked, short, done }: { c: CompanyDetail; price: number; side: Side; held: number; cost: number; locked: number; short: Short | undefined; done: () => void }) {
  const cash = useStore((s) => s.me!.cash), x = useStore((s) => forceAt(s, c.id));
  const [limited, setLimited] = useState(false);
  const [qty, setQty] = useState(''), [limit, setLimit] = useState(''), [busy, setBusy] = useState(false);
  const { look } = SIDES[side], q = Number(qty) || 0, buy = look === 'buy', lim = Number(limit) || 0, bare = side === 'short' || side === 'cover', byLimit = limited && !bare; // 做空與回補只有立即成交
  const room = Math.max(0, Math.min(c.available, Math.floor(c.float * CFG.holdCap) - held));
  const max = side === 'cover' ? short!.qty : side === 'short' ? Math.min(c.short.room, Math.floor(cash / price)) : !buy ? held - locked : byLimit && lim > 0 ? Math.min(room, Math.floor(cash / (lim * (1 + CFG.fee)))) : maxBuy(cash, price, c.float, room, c.prior.buy, x);
  const slip = slipFor(q + 2 * c.prior[look], c.float), unit = byLimit ? round2(lim / (buy ? 1 + slip : 1 - slip)) : price; // 掛單要等股價好到付得起大量交易費才會成交
  const deal = byLimit ? lim : execPrice(price, look, q, c.float, c.prior[look], x), bill = tradeBill(unit, deal, look, q), sign = buy ? '+' : '−', ready = q > 0 && q <= max && unit > 0, go = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (ready) go.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [ready, side, byLimit]); // 輸入股數後，試算和按鈕自動捲進畫面
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body = { companyId: c.id, side, qty: q };
    let sent = false;
    if (byLimit) {
      if (await act('order', { ...body, limit: lim })) { sent = true; report(`掛單成功：${lim.toFixed(2)} ${buy ? '以下買進' : '以上賣出'}`); }
    } else {
      const r = await act<{ total: number; sale?: GainView; stop?: number }>('trade', { ...body, seen: price }), sale = r?.result.sale;
      sent = r !== null;
      if (sale) report(gainTitle(sale), sale.gain! < 0, { text: <GainFacts x={sale} /> });
      else if (r) report(side === 'short' ? `做空 ${int(q)} 股` : `買進 ${int(q)} 股，共付 ${int(r.result.total)}`, false, side === 'short' ? { text: <Facts2 rows={[['押金', int(r.result.total)], ['自動回補價', r.result.stop!.toFixed(2)]]} /> } : {});
    }
    if (sent) setQty(''); // 沒成交就留著剛才輸入的數字，改一下就能再按
    setBusy(false);
    done();
  };
  const part = short && { qty: q, margin: (short.margin * q) / short.qty, open: (short.open * q) / short.qty, paid: (short.paid * q) / short.qty }, back = part && Math.max(0, shortWorth(part, deal) - deal * q * CFG.fee);
  const moved = x === undefined || byLimit ? 0 : Math.expm1(pushOf(x + (buy ? q : -q) / c.float) - pushOf(x));
  const fees: [string, React.ReactNode][] = [['推動股價', Math.abs(moved) >= 0.0005 && signed1(moved)], ['手續費', bill.fee > 0 && `${bare ? '−' : sign}${int(bill.fee)}`], ['大量交易費', bill.big > 0 && `${bare ? '−' : sign}${int(bill.big)}`]];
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
    ['每天分紅約', buy && c.report > 0 && int(myDividend(c, q))],
  ];
  if (side === 'short' && !c.short.ok) return <div className="card trade"><p className="tip">{c.short.why}</p></div>;
  return (
    <form className="card trade" onSubmit={submit}>
      {!bare && <div className="seg" role="group" aria-label="成交方式"><button type="button" aria-pressed={!byLimit} onClick={() => setLimited(false)}>立即成交</button><button type="button" aria-pressed={byLimit} onClick={() => { setLimited(true); if (!limit) setLimit(price.toFixed(2)); }}>到價自動成交</button></div>}
      {byLimit && <NumField className="limit" label={buy ? '低於或等於' : '高於或等於'} note={`現在 ${price.toFixed(2)}`} min={0.01} decimals={2} value={limit} onChange={setLimit} />}
      <NumField className="qty" label={`${SIDES[side].name}股數`} unit="股" max={max} value={qty} onChange={setQty} quick={quickOf(max)} />
      {ready ? <Facts2 two rows={rows} /> : side === 'short' ? <Points list={['股價跌了賺，漲了賠', `押金賠到剩 ${SHORT.keep * 100}%，會自動回補`]} /> : <p className="hint">一小時內{buy ? '買' : '賣'}越多，大量交易費越高，最多 {CFG.maxSlip * 100}%。</p>}
      <button ref={go} className={`cta big ${look}`} disabled={busy || q < 1 || q > max || (byLimit && lim <= 0)}>{byLimit ? '掛單' : SIDES[side].name}</button>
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
