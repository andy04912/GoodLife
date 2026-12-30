// 資產頁：總資產＝現金＋股票＋公司，直接說賺還是賠，每一項都能展開看細項。
import { useEffect, useMemo, useState } from 'react';
import type { StudioView, WorthPoint } from '../../shared/api.ts';
import { groupTitle } from '../../shared/arena.ts';
import { CFG, LEVER, OWE, leverAt, shortStop } from '../../shared/economy.ts';
import { Diff, Emblem, Gain, Spark } from './Emblem.tsx';
import { Gains } from './Gains.tsx';
import { LineChart, Ranges } from './LineChart.tsx';
import { LogoMark } from './Logo.tsx';
import { Facts2, Points } from './Table.tsx';
import { askAmount } from './Modal.tsx';
import { openToday } from './Why.tsx';
import { act, change, countOf, dividendOf, goTab, int, livePaper, liveParts, liveStake, load, manage, positions, set, spentOn, tone, useSparks, useStore, span } from './store.ts';
import { Delta, Rolling } from './ui.tsx';

const PARTS = [['cash', '現金', '#3987e5'], ['stocks', '股票', '#d98a1f'], ['company', '公司', '#9a6cf0']] as const;

/** 三段式組成長條；寬度就是比例。 */
export function MixBar({ tall }: { tall?: boolean }) {
  const cash = useStore((s) => Math.round(liveParts(s).cash)), stocks = useStore((s) => Math.round(liveParts(s).stocks)), company = useStore((s) => Math.round(liveParts(s).company));
  const v = { cash, stocks, company }, total = Math.max(1, Math.max(0, cash) + Math.max(0, stocks) + Math.max(0, company)); // 欠債時現金可能是負的，不畫
  return (
    <div className={tall ? 'mix tall' : 'mix'} role="img" aria-label={PARTS.map(([k, l]) => `${l} ${Math.max(0, Math.round((v[k] / total) * 100))}%`).join('、')}>
      {PARTS.map(([k, , c]) => v[k] > 0 && <i key={k} style={{ flexGrow: v[k] / total, background: c }}>{tall && v[k] / total > 0.13 && `${Math.round((v[k] / total) * 100)}%`}</i>)}
    </div>
  );
}

/** 槓桿欠款：欠多少、什麼時候要還、怎麼還。 */
function Owed() {
  const me = useStore((s) => s.me)!, left = useStore((s) => me.oweUntil - Math.floor(s.now / 60_000) * 60_000), max = Math.min(Math.ceil(me.owed), Math.floor(me.cash));
  const pay = async () => { const n = await askAmount({ title: '還多少？', max, yes: '還款', text: <Facts2 rows={[['欠款', int(Math.ceil(me.owed))], ['個人現金', int(me.cash)]]} /> }); if (n) await act('owe/pay', { amount: n }); };
  return (
    <section className="card owed"><header><b>槓桿欠款</b><strong className="minus">{int(Math.ceil(me.owed))}</strong></header>
      <Facts2 rows={[['還款期限', left > 0 ? `剩 ${span(left)}` : '已經過期'], ['每天利息', int(me.owed * OWE.daily)], ['收入自動還款', left > 0 ? `${OWE.share * 100}%` : '全部']]} />
      <Points list={[left > 0 ? '過期沒還清，會用你的現金和股票來還，只留 3 萬現金' : '會用你的現金和股票來還，只留 3 萬現金', '還清以前不能投資，也不能把錢投進公司或付給別人']} />
      <button className="cta big" disabled={max < 1} onClick={() => void pay()}>{max < 1 ? '現在沒有現金' : '還款'}</button></section>
  );
}

export function Assets() {
  const me = useStore((s) => s.me)!, total = useStore((s) => Math.round(liveParts(s).total)), stocks = useStore((s) => liveParts(s).stocks), company = useStore((s) => liveParts(s).company), cash = useStore((s) => liveParts(s).cash);
  const cost = spentOn(me), paper = useStore((s) => Math.round(livePaper(s))), sum = (f: (t: Tally) => number) => me.studios.reduce((n, x) => n + f(x.tally), 0);
  const [open, setOpen] = useState<'cash' | 'stocks' | 'company' | null>('stocks');
  const reserved = me.orders.reduce((n, o) => n + (o.side === 'buy' ? o.qty * o.limit * (1 + CFG.fee) : 0), 0);
  const head = (k: 'cash' | 'stocks' | 'company', name: string, color: string, value: number, note: React.ReactNode) => (
    <button className="parthead" aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)}><i style={{ background: color }} /><span><b>{name}</b><small>{note}</small></span><strong>{int(value)}</strong><em aria-hidden="true">{open === k ? '−' : '+'}</em></button>
  );
  return (
    <div className="stack">
      {me.owed > 0 && <Owed />}
      <section className="hero">
        <small>總資產</small><strong><Rolling value={total} /></strong>
        <div className="pls"><div><small>今日總資產變動<button className="whybtn" onClick={() => void openToday()}>看原因</button></small><Diff v={total - me.dayWorth} base={me.dayWorth} /></div><div><small>本週總資產變動</small><Diff v={total - me.baseline} base={me.baseline} /></div></div>
      </section>
      <History />
      <section className="card">
        <header><b>錢都在哪裡</b><small>點開看細項</small></header>
        <MixBar tall />
        {head('cash', '現金', PARTS[0][2], cash, me.owed > 0 ? '已經扣掉槓桿欠款' : '隨時可以用')}
        {open === 'cash' && <ul className="rows inner"><li><span>可以動用</span><b>{int(me.cash)}</b></li>{me.owed > 0 && <li><span>槓桿欠款</span><b className="minus">−{int(me.owed)}</b></li>}{reserved > 0 && <li><span>掛單凍結中<small>取消掛單就會退回</small></span><b>{int(reserved)}</b></li>}</ul>}
        {head('stocks', '股票', PARTS[1][2], stocks, countOf(me) ? <>未實現 <Diff v={paper} base={cost} /></> : '還沒有持股')}
        {open === 'stocks' && <Holdings />}
        {head('company', '我的公司', PARTS[2][2], company, me.studios.length ? `${me.group ? `${groupTitle(me.group.name)}，` : ''}${me.studios.length} 間` : '還沒開公司')}
        {open === 'company' && <Firms />}
      </section>
      <section className="card sources">
        <header><b>收入來源</b><small>從開始到現在</small></header>
        <h4>股票</h4>
        <dl className="tiles"><div><dt>已實現</dt><dd><Gain v={me.realized} plain /></dd></div><div><dt>未實現</dt><dd><Diff v={paper} /></dd></div><div><dt>領到分紅</dt><dd><Diff v={me.dividends} /></dd></div></dl>
        <h4>公司</h4>
        {me.studios.length ? <><Statement t={{ put: sum((t) => t.put), income: sum((t) => t.income), spent: sum((t) => t.spent), raised: sum((t) => t.raised), mine: sum((t) => t.mine) }} />
          <Facts2 rows={[['投入', '你放進公司的個人現金'], ['收入', '公司做生意賺的錢'], ['支出', '薪水、請人、升級、加蓋'], ['分給你', '收成的三成，照持股分']]} /></> : <p className="hint">還沒有公司。</p>}
      </section>
      <Gains />
    </div>
  );
}

type Tally = StudioView['tally'];
/** 一間公司從接手到現在的錢：放進去多少、賺了多少、花了多少、拿回多少。 */
const Statement = ({ t }: { t: Tally }) => (
  <dl className="tiles two"><div><dt>投入</dt><dd>{int(t.put)}</dd></div><div><dt>收入</dt><dd className="plus">+{int(t.income)}</dd></div><div><dt>支出</dt><dd className="minus">−{int(t.spent)}</dd></div><div><dt>分給你</dt><dd className="plus">+{int(t.mine)}</dd></div>{t.raised >= 1 && <div className="wide"><dt>上市募到</dt><dd>{int(t.raised)}</dd></div>}</dl>
);

function Firms() {
  const me = useStore((s) => s.me)!, worth = useStore((s) => me.studios.map((x) => Math.round(liveStake(s, x))).join());
  if (!me.studios.length) return <p className="hint pad">還沒有公司。<button className="link" onClick={() => goTab('company')}>去開一間</button></p>;
  const list = worth.split(',').map(Number);
  return <ul className="holds">{me.studios.map((x, i) => <li key={x.id}><button onClick={() => { manage(x.id); goTab('company'); }}><LogoMark logo={x.logo} /><span className="who2"><b>{x.name}</b><small>{x.status === 'listed' ? '已上市' : '未上市'}・你持有 {(x.ownership * 100).toFixed(0)}%</small></span><span /><span className="px">{int(list[i]!)}</span><span className="facts"><small>投入 {int(x.tally.put)}</small><small>收入 {int(x.tally.income)}</small><small>支出 {int(x.tally.spent)}</small><small>公司現金 {int(x.treasury)}</small>{x.loan.owed > 0 && <small>欠款 {int(x.loan.owed)}</small>}</span></button></li>)}</ul>;
}

function Holdings() {
  const me = useStore((s) => s.me)!, companies = useStore((s) => s.companies), prices = useStore((s) => s.prices), sparks = useSparks();
  if (!countOf(me)) return <p className="hint pad">還沒買股票。<button className="link" onClick={() => set({ tab: 'market', sheet: null })}>去股市看看</button></p>;
  const rows = positions(me, prices).map((h) => ({ ...h, c: companies.find((x) => x.id === h.companyId) })).filter((h) => h.c);
  return (
    <ul className="holds">
      {rows.map((h) => { const v = h.value, c = h.c!; return (
        <li key={`${h.companyId}${h.tag}`}><button onClick={() => set({ sheet: h.companyId })}>
          <Emblem c={c} />
          <span className="who2"><b>{c.name}{h.tag && <i className={h.lever?.dir === 1 ? 'held longed' : 'held shorted'}>{h.tag}</i>}</b><small>{int(h.qty)} 股・均 <span className="quote">{h.each.toFixed(2)}</span></small></span>
          <Spark data={sparks[h.companyId]} now={h.price} />
          <span className="px">{int(v)}<Diff v={v - h.cost} base={h.cost} /></span>
          <span className="facts"><small>現價 <span className={`quote ${tone(change(c, h.price))}`}>{h.price.toFixed(2)}</span></small><small>今天 <Delta x={change(c, h.price)} /></small>{h.lever ? <><small>押金 {int(h.cost)}</small><small>強制平倉 {leverAt(h.lever, 1 - LEVER.lose).toFixed(2)}</small></> : h.short ? <><small>押金 {int(h.cost)}</small><small>自動回補 {shortStop(h.short).toFixed(2)}</small></> : <><small>成本 {int(h.cost)}</small><small>每天分紅約 {int(dividendOf(c) * h.qty)}</small></>}</span>
        </button></li>); })}
      {me.orders.map((o) => <li key={`o${o.id}`} className="order"><span>{companies.find((c) => c.id === o.companyId)?.name}<small><span className="quote">{o.limit.toFixed(2)}</span> {o.side === 'buy' ? '以下買進' : '以上賣出'} {int(o.qty)} 股，等待中</small></span><button className="link" onClick={() => void act('order/cancel', { id: o.id })}>取消掛單</button></li>)}
    </ul>
  );
}

const RANGES = [['1d', '1 天'], ['1w', '1 週'], ['1m', '1 個月']] as const;
function History() {
  const [range, setRange] = useState<'1d' | '1w' | '1m'>('1d'), [data, setData] = useState<{ range: string; list: WorthPoint[] } | null>(null), total = useStore((s) => Math.round(liveParts(s).total)), capital = useStore((s) => s.me!.capital);
  useEffect(() => {
    let on = true;
    const pull = () => void load<WorthPoint[]>(`worth?range=${range}`).then((list) => { if (on) setData({ range, list }); }, () => {});
    pull();
    const t = setInterval(pull, 120_000);
    return () => { on = false; clearInterval(t); };
  }, [range]);
  const pts = useMemo(() => (data?.list ?? []).map((p, i, a) => ({ t: p.t, v: i === a.length - 1 ? total : p.cash + p.stocks + p.company })), [data, total]);
  return <section className="card"><Ranges list={RANGES} value={range} onPick={setRange} /><LineChart pts={pts} range={range} stale={data?.range !== range} height={170} format={int} label="總資產走勢" mark={{ v: capital, text: `本金 ${int(capital)}` }} /></section>;
}
