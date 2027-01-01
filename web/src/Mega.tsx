// 全服大事件：最上面的跑馬燈與倒數、揭曉時的橫幅、個股頁的說明。樣式在 mega.css。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { MeView, MegaDone, StudioView, WaveView } from '../../shared/api.ts';
import { MEGA, megaMove, megaPitch, signedPct } from '../../shared/economy.ts';
import { calm } from './effects.ts';
import { PushOffer } from './push.tsx';
import { act, clock, int, set, useStore } from './store.ts';
import { Facts2, Points } from './Table.tsx';

const signed = (n: number) => `${n >= 0 ? '+' : '−'}${int(Math.round(Math.abs(n)))}`;
/** 倒數：1:05:09。 */
function countdown(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000)), two = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
function Left({ at }: { at: number }) {
  const left = useStore((s) => at - s.now);
  return <b className={left <= 60_000 ? 'soon' : ''}>{left > 0 ? countdown(left) : '揭曉中'}</b>;
}

/** 結果跟預告比起來怎樣。 */
const how = (d: MegaDone) => (d.won === undefined ? (d.hit ? '照預告走' : '跟預告相反') : d.won ? '賭加倍贏了' : '賭加倍輸了');
/** 每一頁都看得到的跑馬燈。文字會跑，倒數固定在右邊。 */
export function MegaBar() {
  const mega = useStore((s) => s.mega), done = useStore((s) => s.megaDone), wave = useStore((s) => s.wave), note = useStore((s) => s.note), x = mega ?? done;
  if (wave && !mega && wave.at >= (done?.at ?? 0)) return <WaveBar wave={wave} />;
  if (!x) return null;
  const go = () => set({ sheet: x.companyId, tab: 'market', tall: true }), pitch = megaPitch(x.up, x.size) + (x.bet && mega ? '，老闆賭加倍' : ''), result = done && !mega ? `「${done.name}」股價 ${signedPct(done.move)}，${how(done)}` : '';
  if (note) return <button className="megabar" onClick={go}>{result ? `公告：${result}` : <>公告：「{x.name}」{pitch}，{clock(x.at)} 公布，剩 <Left at={x.at} /></>}</button>;
  const text = result ? `${x.text}！${result}` : `${x.text}！要不要賭一把？${pitch}。${clock(x.at)} 全城一起揭曉`;
  return (
    <button className="megabar" onClick={go} aria-label={`大事件${result ? '揭曉' : '預告'}：${text}`}>
      <b className="megatag">{result ? '揭曉' : '大事件'}</b>
      <span className="megarun"><span style={{ animationDuration: `${text.length * 0.9}s` }}>{[0, 1, 2, 3].map((i) => <i key={i} aria-hidden={i > 0}>{text}</i>)}</span></span>
      <span className="megaleft">{result ? '看這檔股票' : <><small>倒數</small><Left at={x.at} /></>}</span>
    </button>
  );
}

/** 黑天鵝與牛市：全部股票一起動，跑馬燈跟大事件同一個位置；大事件正在倒數時讓給倒數。 */
function WaveBar({ wave }: { wave: WaveView }) {
  const note = useStore((s) => s.note), go = () => set({ sheet: null, tab: 'market', tall: true }), move = `大盤約 ${signedPct(Math.round(wave.move * 100) / 100)}`, text = `${wave.text}！${move}`;
  if (note) return <button className="megabar" onClick={go}>公告：{wave.text.split('：')[0]}，{move}</button>;
  return (
    <button className="megabar" onClick={go} aria-label={text}>
      <b className="megatag">{wave.up ? '全部漲' : '全部跌'}</b>
      <span className="megarun"><span style={{ animationDuration: `${text.length * 0.9}s` }}>{[0, 1, 2, 3].map((i) => <i key={i} aria-hidden={i > 0}>{text}</i>)}</span></span>
      <span className="megaleft">看股市</span>
    </button>
  );
}

/** 自己手上有幾股：持股，老闆算自己的股份，做空寫成負的。 */
const sharesOf = (me: MeView | null, id?: number) => me?.holdings.find((h) => h.companyId === id)?.qty ?? ownShares(me?.studios.find((x) => x.id === id)) ?? -(me?.shorts.find((x) => x.companyId === id)?.qty ?? 0);
const ownShares = (c?: StudioView) => c && Math.round(c.ownership * c.shares);
const nameOf = (me: MeView | null, id: number | undefined, qty: number) => (me?.studios.some((x) => x.id === id) ? '你的股份' : qty > 0 ? '你的持股' : '你的空單');

/** 揭曉的那一刻，全城同時看到的橫幅。 */
export function MegaShow() {
  const done = useStore((s) => s.megaDone), me = useStore((s) => s.me), qty = sharesOf(me, done?.companyId), known = useRef(done?.id ?? 0), [show, setShow] = useState<MegaDone | null>(null);
  useEffect(() => {
    if (!done || done.id === known.current) return; // 剛打開遊戲時，之前的結果看跑馬燈就好
    known.current = done.id;
    setShow(done);
  }, [done]);
  useEffect(() => {
    if (!show) return;
    const t = setTimeout(() => setShow(null), 12_000);
    return () => clearTimeout(t);
  }, [show]);
  if (!show) return null;
  return (
    <button className={`blackswan megashow ${show.move > 0 ? 'rise' : 'sink'}${calm() ? ' calm' : ''}`} role="alert" onClick={() => { setShow(null); set({ sheet: show.companyId, tab: 'market', tall: true }); }}>
      <small>大事件揭曉・{how(show)}</small><strong>{show.name} {signedPct(show.move)}</strong><span>{show.text}</span>
      {qty !== 0 && <span>{nameOf(me, show.companyId, qty)} {signed(qty * (show.to - show.from))}</span>}<em>看這檔股票</em>
    </button>
  );
}

/** 個股頁：這檔股票被點名時，把兩種結果與你的輸贏列清楚。 */
export function MegaCard({ id, price }: { id: number; price: number }) {
  const me = useStore((s) => s.me), qty = sharesOf(me, id), firm = me?.studios.find((x) => x.id === id), own = Boolean(firm), block = firm?.block, [busy, setBusy] = useState(false);
  const mega = useStore((s) => (s.mega?.companyId === id ? s.mega : null)), done = useStore((s) => (s.megaDone?.companyId === id ? s.megaDone : null));
  if (!mega) return done && <section className="card"><header><b>大事件揭曉</b><small>{clock(done.at)}</small></header><Facts2 rows={[['結果', done.text], ['跟預告比', how(done)], ['股價變動', signedPct(done.move)], ['股價', `${done.from.toFixed(2)} → ${done.to.toFixed(2)}`]]} /></section>;
  const go = async (path: string) => { setBusy(true); try { await act(path, { id: mega.id, seen: block?.cost }); } finally { setBusy(false); } };
  const line = (hit: boolean, times = 1) => { const move = megaMove(mega.up, mega.size, hit) * times; return <>股價 {signedPct(move)}{qty !== 0 && <small>{nameOf(me, id, qty)} {signed(qty * price * move)}</small>}</>; };
  return (
    <section className="card"><header><b>大事件倒數</b><small><Left at={mega.at} /></small></header>
      <p className="hint">{mega.text}。<b>要不要賭一把？</b></p>
      <Facts2 rows={[['揭曉時間', clock(mega.at)], ...(mega.bet ? [['賭加倍贏了', line(true, MEGA.win)], ['賭加倍輸了', line(true, MEGA.lose)]] as [string, ReactNode][] : [[mega.up ? '很有機率成功' : '很有機率下跌', line(true)]] as [string, ReactNode][]), [mega.up ? '些微機率失敗' : '些微機率反彈', line(false)]]} />
      <Points list={['時間到才抽結果，股價一次到位', ...(own ? ['公司賺的錢不變', '借款額度不變，不會被銀行催收，也不會下市'] : ['揭曉前隨時可以買賣', '手續費和大量交易費照算'])]} />
      {block && !mega.miss && <><Facts2 rows={[['擋下來的成功率', `${Math.round(block.chance * 100)}%`], ['擋住了', '股價不變，也不會反彈'], ...(block.chance < 1 ? [['沒擋住', '錢不退，照常揭曉'] as [string, string]] : [])]} />
        <button className="cta big" disabled={busy || firm!.treasury < block.cost} onClick={() => void go('mega/block')}>擋下來<small>{firm!.treasury < block.cost ? `公司現金不夠，要 ${int(block.cost)}` : `公司現金 −${int(block.cost)}`}</small></button></>}
      {own && mega.miss && <p className="tip bad">沒有擋住，照常揭曉。</p>}
      {own && mega.up && !mega.bet && <button className="cta big" disabled={busy} onClick={() => void go('mega/double')}>賭加倍<small>成功時漲 {signedPct(mega.size * MEGA.win)} 或 {signedPct(mega.size * MEGA.lose)}</small></button>}
      <PushOffer />
    </section>
  );
}
