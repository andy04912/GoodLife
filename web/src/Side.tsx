// 左側資訊欄：我的公司與我的持股，不用切換分頁就看得到。
import { useLayoutEffect, useState, type RefObject } from 'react';
import { CFG, INDUSTRIES, headcount, payroll, revenue, seats } from '../../shared/economy.ts';
import type { StudioView } from '../../shared/api.ts';
import { History } from './Assets.tsx';
import { Diff, Emblem } from './Emblem.tsx';
import { GearButton } from './Settings.tsx';
import { Gem, openShop } from './Shop.tsx';
import { LogoMark } from './Logo.tsx';
import { big, change, goTab, int, liveParts, liveStake, manage, positions, set, spentOn, useStore } from './store.ts';
import { Delta, Rolling } from './ui.tsx';

/** 每小時的營收、支出與淨賺；停電時全部停工，三項都是 0。 */
export function flowOf(s: StudioView, now: number) {
  if ((s.plot.dark?.until ?? 0) > now) return { income: 0, pay: 0, net: 0 };
  const income = revenue(s, s.cycle) * (s.moraleUntil > now ? CFG.payCutOutput : 1), pay = payroll(s);
  return { income, pay, net: income - pay };
}
const open = (id: number) => { manage(id); goTab('company'); };

function Flow({ income, pay, net }: { income: number; pay: number; net: number }) {
  return <span className="flow3"><span><small>營收／時</small><b>{int(income)}</b></span><span><small>支出／時</small><b className="minus">−{int(pay)}</b></span><span><small>{net >= 0 ? '淨賺' : '倒賠'}／時</small><b>{net >= 0 ? '+' : '−'}{int(Math.abs(net))}</b></span></span>;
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
      {!one && <ul>{list.map((s, i) => <li key={s.id}><button onClick={() => open(s.id)}><LogoMark logo={s.logo} size={28} /><b>{s.name}</b><span><small>現金</small>{big(s.treasury)}</span><span><small>淨賺</small><b>{flows[i]!.net >= 0 ? '+' : '−'}{int(Math.abs(flows[i]!.net))}</b></span></button></li>)}</ul>}
    </section>
  );
}

function Stocks() {
  const me = useStore((s) => s.me)!, companies = useStore((s) => s.companies), prices = useStore((s) => s.prices), total = useStore((s) => Math.round(liveParts(s).stocks)), cost = spentOn(me);
  const rows = positions(me, prices).map((h) => ({ h, c: companies.find((x) => x.id === h.companyId), v: h.value })).filter((x) => x.c);
  return (
    <section className="sidecard stockcard">
      <button className="sidehead" onClick={() => set({ tab: rows.length ? 'assets' : 'market', sheet: null, tall: true })}><span><b>我的持股</b><small>{rows.length ? `${rows.length} 檔` : '還沒有，去股市看看'}</small></span>{rows.length > 0 && <span className="cap"><b>{int(total)}</b><small>未實現 <Diff v={total - cost} /></small></span>}</button>
      {rows.length > 0 && <ul>{rows.map(({ h, c, v }) => <li key={`${h.companyId}${h.tag}`}><button onClick={() => set({ sheet: h.companyId, tall: true })}><Emblem c={c!} size={28} /><b>{c!.name}{h.tag && !h.lever && <i className="held shorted">{h.tag}</i>}<small>{h.lever ? <i className={h.lever.dir > 0 ? 'held longed' : 'held shorted'}>{h.tag}</i> : '今天'} <Delta x={change(c!, prices[h.companyId])} /></small></b><span>{int(v)}<Diff v={v - h.cost} base={h.cost} /></span></button></li>)}</ul>}
    </section>
  );
}

/** 電腦版左欄要一次看得到所有財產數字：放不下就換緊湊一級的排法（樣式在 side.css），只有清單自己捲動。 */
const LEVELS = 5, ROWS = 2.4; // 清單至少露出 2 列多一點，看得出來可以往下捲
const GAP = 10, SPARE = 200; // 剩下 SPARE 以上才放總資產走勢
/** 回傳左欄底下還空多高，用來放總資產走勢；放不下是 0。 */
export function useFit(box: RefObject<HTMLElement | null>, bar: boolean) {
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const el = box.current!, wide = matchMedia('(min-width: 961px)');
    const roomy = () => {
      if (el.scrollHeight > el.clientHeight + 1) return false;
      const list = el.querySelector<HTMLElement>('.stockcard ul'), row = list?.firstElementChild as HTMLElement | null | undefined;
      return !list || !row || list.clientHeight + 1 >= Math.min(list.scrollHeight, row.offsetHeight * ROWS);
    };
    const fit = () => {
      el.classList.remove('full'); // 量的時候先不要撐到底
      if (!wide.matches) { delete el.dataset.fit; setRoom(0); return; }
      const kept = [...el.querySelectorAll('ul, .alarms')].map((x) => [x, x.scrollTop] as const);
      for (let n = 0; n < LEVELS; n++) { el.dataset.fit = String(n); if (roomy()) break; }
      if (document.documentElement.dataset.skin !== 'note') {
        const left = el.querySelector<HTMLElement>('.leftbar')!, chart = left.querySelector<HTMLElement>('.worthcard');
        const spare = Math.floor(el.clientHeight - left.offsetTop - left.offsetHeight + (chart ? chart.offsetHeight : -GAP));
        setRoom(el.dataset.fit !== '0' || spare < SPARE ? 0 : spare);
        el.classList.add('full');
      } else setRoom(0); // 記事本只有文字，不放圖
      for (const [x, top] of kept) x.scrollTop = top; // 量的時候會換排法，捲到哪要記得
    };
    fit();
    // 公司、持股、警示增減，換外觀，改視窗大小，都要重排
    const inside = new MutationObserver(fit), skin = new MutationObserver(fit);
    inside.observe(el, { childList: true, subtree: true });
    skin.observe(document.documentElement, { attributeFilter: ['data-skin'] });
    addEventListener('resize', fit);
    void document.fonts.ready.then(() => { if (el.isConnected) fit(); });
    return () => { inside.disconnect(); skin.disconnect(); removeEventListener('resize', fit); };
  }, [box, bar]);
  return room;
}

const FRAME = 78; // 走勢圖上面的切換鈕與卡片留白
export const Side = ({ room }: { room: number }) => <div className="leftbar"><Firms /><Stocks />{room > 0 && <History title="總資產走勢" className="sidecard worthcard" height={room - FRAME} />}</div>;

/** 手機版：總資產下面一條，隨時看得到公司現金與淨賺；鑽石與設定也放這裡，才好按。 */
export function FirmStrip() {
  const me = useStore((s) => s.me)!, now = useStore((s) => Math.floor(s.now / 60_000) * 60_000), cash = me.studios.reduce((n, s) => n + s.treasury, 0), net = me.studios.reduce((n, s) => n + flowOf(s, now).net, 0);
  return (
    <div className="strip">
      {me.studios.length > 0 ? <button className="flowbtn" onClick={() => goTab('company')}><span><small>{me.studios.length > 1 ? `${me.studios.length} 間現金合計` : '公司現金'}</small><b className={cash < 0 ? 'minus' : ''}>{cash >= 1e6 ? big(cash) : int(cash)}</b></span><span><small>淨賺／時</small><b>{net >= 0 ? '+' : '−'}{Math.abs(net) >= 1e5 ? big(Math.abs(net)) : int(Math.abs(net))}</b></span></button> : <span className="flowbtn"><small>開一間公司，開始賺錢</small></span>}
      <button className="gembtn" onClick={openShop} aria-label={`鑽石商店，你有 ${me.gems} 鑽`}><Gem n={me.gems} /></button>
      <GearButton />
    </div>
  );
}
