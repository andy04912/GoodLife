// 左側資訊欄：我的公司與我的持股，不用切換分頁就看得到。
import { CFG, INDUSTRIES, headcount, payroll, revenue, seats } from '../../shared/economy.ts';
import type { StudioView } from '../../shared/api.ts';
import { Diff, Emblem } from './Emblem.tsx';
import { openHelp } from './Guide.tsx';
import { Gem, openShop } from './Shop.tsx';
import { LogoMark } from './Logo.tsx';
import { big, change, goTab, int, liveParts, liveStake, manage, set, useStore } from './store.ts';
import { Delta, Rolling } from './ui.tsx';

/** 每小時的營收、支出與淨賺。 */
export function flowOf(s: StudioView, now: number) {
  const income = revenue(s, s.cycle) * (s.moraleUntil > now ? CFG.payCutOutput : 1), pay = payroll(s);
  return { income, pay, net: income - pay };
}
const open = (id: number) => { manage(id); goTab('company'); };

function Flow({ income, pay, net }: { income: number; pay: number; net: number }) {
  return <span className="flow3"><span><small>營收／時</small><b className="plus">{int(income)}</b></span><span><small>支出／時</small><b className="minus">−{int(pay)}</b></span><span><small>{net >= 0 ? '淨賺' : '倒賠'}／時</small><b className={net >= 0 ? 'plus' : 'minus'}>{net < 0 && '−'}{int(Math.abs(net))}</b></span></span>;
}

function Firms() {
  const me = useStore((s) => s.me)!, now = useStore((s) => Math.floor(s.now / 60_000) * 60_000), worth = useStore((s) => s.me!.studios.map((x) => Math.round(liveStake(s, x) / Math.max(0.01, x.ownership))).join()), caps = worth.split(',').map(Number), list = me.studios;
  if (!list.length) return null;
  const flows = list.map((s) => flowOf(s, now)), sum = (f: (i: number) => number) => list.reduce((n, _, i) => n + f(i), 0), cash = sum((i) => list[i]!.treasury), owed = sum((i) => list[i]!.loan.owed), one = list.length === 1 ? list[0]! : null;
  return (
    <section className="sidecard firmcard">
      <button className="sidehead" onClick={() => open((one ?? me.studio ?? list[0]!).id)}>{one ? <><LogoMark logo={one.logo} size={38} /><span><b>{one.name}</b><small>{INDUSTRIES[one.industry].name}・{one.floors} 層・{headcount(one)}／{seats(one.floors)} 人</small></span></> : <span><b>我的公司</b><small>{list.length} 間合計</small></span>}<span className="cap"><small>公司市值</small><b>{big(sum((i) => caps[i]!))}</b></span></button>
      <div className={cash < 0 ? 'till debt' : 'till'}><small>公司現金{owed > 0 && <em>欠款 {big(owed)}</em>}</small><strong className="treasury"><Rolling value={Math.floor(cash)} /></strong></div>
      <Flow income={sum((i) => flows[i]!.income)} pay={sum((i) => flows[i]!.pay)} net={sum((i) => flows[i]!.net)} />
      {!one && <ul>{list.map((s, i) => <li key={s.id}><button onClick={() => open(s.id)}><LogoMark logo={s.logo} size={28} /><b>{s.name}</b><span><small>現金</small>{big(s.treasury)}</span><span><small>淨賺</small><b className={flows[i]!.net >= 0 ? 'plus' : 'minus'}>{int(flows[i]!.net)}</b></span></button></li>)}</ul>}
    </section>
  );
}

function Stocks() {
  const me = useStore((s) => s.me)!, companies = useStore((s) => s.companies), prices = useStore((s) => s.prices), total = useStore((s) => Math.round(liveParts(s).stocks)), cost = me.holdings.reduce((n, h) => n + h.cost, 0);
  const rows = me.holdings.map((h) => ({ h, c: companies.find((x) => x.id === h.companyId), v: h.qty * (prices[h.companyId] ?? 0) })).filter((x) => x.c).sort((a, b) => b.v - a.v);
  return (
    <section className="sidecard stockcard">
      <button className="sidehead" onClick={() => set({ tab: rows.length ? 'assets' : 'market', sheet: null, tall: true })}><span><b>我的持股</b><small>{rows.length ? `${rows.length} 檔` : '還沒有，去股市看看'}</small></span>{rows.length > 0 && <span className="cap"><b>{int(total)}</b><small>未實現 <Diff v={total - cost} /></small></span>}</button>
      {rows.length > 0 && <ul>{rows.map(({ h, c, v }) => <li key={h.companyId}><button onClick={() => set({ sheet: h.companyId, tall: true })}><Emblem c={c!} size={28} /><b>{c!.name}<small>今天 <Delta x={change(c!, prices[h.companyId])} /></small></b><span>{int(v)}<Diff v={v - h.cost} base={h.cost} /></span></button></li>)}</ul>}
    </section>
  );
}

export const Side = () => <div className="leftbar"><Firms /><Stocks /></div>;

/** 手機版：總資產下面一條，隨時看得到公司現金與淨賺；鑽石與說明也放這裡，才好按。 */
export function FirmStrip() {
  const me = useStore((s) => s.me)!, now = useStore((s) => Math.floor(s.now / 60_000) * 60_000), cash = me.studios.reduce((n, s) => n + s.treasury, 0), net = me.studios.reduce((n, s) => n + flowOf(s, now).net, 0);
  return (
    <div className="strip">
      {me.studios.length > 0 ? <button className="flowbtn" onClick={() => goTab('company')}><span><small>公司現金</small><b className={cash < 0 ? 'minus' : ''}>{cash >= 1e6 ? big(cash) : int(cash)}</b></span><span><small>淨賺／時</small><b className={net >= 0 ? 'plus' : 'minus'}>{net >= 1e5 ? big(net) : int(net)}</b></span></button> : <span className="flowbtn"><small>開一間公司，開始賺錢</small></span>}
      <button className="gembtn" onClick={openShop} aria-label={`鑽石商店，你有 ${me.gems} 鑽`}><Gem n={me.gems} /></button>
      <button className="helpbtn" onClick={openHelp} aria-label="玩法說明">?</button>
    </div>
  );
}
