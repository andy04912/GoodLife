import { Component, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { NewsView } from '../../shared/api.ts';
import { INDUSTRIES } from '../../shared/economy.ts';
import { CompanyTab, Founding } from './Company.tsx';
import { AwayReport, CardDetail, DrawResult, TalentTab } from './Talent.tsx';
import { calm, fireworks } from './effects.ts';
import { Expand } from './Expand.tsx';
import { Market } from './Market.tsx';
import { Bust, Reveal } from './Offer.tsx';
import { Log, Ranking } from './Records.tsx';
import { Scene } from './Scene.tsx';
import { Quote } from './Quote.tsx';
import { change, liveNetworth, newsListeners, pct, set, sign, span, arrow, tone, useStore, type Tab } from './store.ts';
import { Delta, HEAT, Icon, Rolling, heatLevel } from './ui.tsx';

const TABS: [Tab, string][] = [['company', '公司'], ['talent', '人才'], ['expand', '擴展'], ['market', '股市'], ['rank', '排行'], ['log', '紀錄']];

function Hud() {
  const worth = useStore(liveNetworth), me = useStore((s) => s.me)!, now = useStore((s) => Math.floor(s.now / 60_000) * 60_000);
  const online = useStore((s) => s.online), swan = useStore((s) => s.swan), heat = useStore((s) => (s.me?.studio && s.heat ? s.heat[s.me.studio.industry] : 0));
  const growth = worth / (me.networth / (1 + me.growth)) - 1;
  return (
    <header className="hud">
      <div className="who">
        <h1>{me.studio?.name ?? '股得人生'}</h1>
        <p>{me.studio ? `${INDUSTRIES[me.studio.industry].name}業・景氣${HEAT[heatLevel(heat)]}` : '先開一間公司吧'}</p>
      </div>
      <div className="worth">
        <small>淨資產</small><strong><Rolling value={worth} /></strong>
        <span className={tone(growth)}>{arrow(growth)} 本週 {pct(growth, 1)}</span>
      </div>
      <p className="when">{online ? <>現金 <b id="cash"><Rolling value={me.cash} /></b><i>{span(me.weekEnds - now)}後結算</i></> : '連線中斷，重新連接中…'}</p>
      {swan && <p className="alarm">黑天鵝・{swan}</p>}
      {me.studio && me.studio.debtUntil > 0 && <p className="alarm">公司負債，剩 {span(me.studio.debtUntil - now)}</p>}
    </header>
  );
}

function Dock() {
  const own = useStore((s) => { const c = s.companies.find((x) => x.id === s.me?.studio?.id); return c?.status === 'listed' ? c : null; }), price = useStore((s) => (own ? s.prices[own.id] ?? 0 : 0));
  const until = useStore((s) => s.me?.studio?.buildUntil ?? 0), floors = useStore((s) => s.me?.studio?.floors ?? 0), now = useStore((s) => s.now), news = useStore((s) => s.news[0]);
  const offer = useStore((s) => s.me?.studio?.offer?.title ?? null);
  return (
    <div className="dock">
      {offer && <button className="glass pick" onClick={() => set({ tab: 'company', sheet: null })}><small>突發抉擇</small><b>{offer}</b></button>}
      {own && <button className="glass" onClick={() => set({ sheet: own.id })}><small>自家股價</small><b>{price.toFixed(2)} <Delta x={change(own, price)} /></b></button>}
      {until > 0 && <button className="glass" onClick={() => set({ tab: 'expand', sheet: null })}><small>{floors + 1} 樓加蓋中</small><b>剩 {span(until - now)}</b></button>}
      {news && <button className="glass news" onClick={() => (news.companyId ? set({ sheet: news.companyId }) : set({ tab: 'log', sheet: null }))}><small>城市快報</small><b>{news.text}</b></button>}
    </div>
  );
}

/** 單一分頁出錯時只影響自己，切換分頁就會重試。 */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  override render() {
    return this.state.failed ? <p className="hint">這一頁出了點問題，請切換分頁再試一次。</p> : this.props.children;
  }
}

function Panel() {
  const offer = useStore((s) => Boolean(s.me?.studio?.offer));
  const tab = useStore((s) => s.tab), sheet = useStore((s) => s.sheet), tall = useStore((s) => s.tall), founded = useStore((s) => Boolean(s.me?.studio)), body = useRef<HTMLDivElement>(null);
  useEffect(() => { body.current?.scrollTo(0, 0); }, [tab, sheet]); // 新版瀏覽器的 scrollTo 會回傳 Promise，不能直接 return
  return (
    <section className={tall ? 'panel tall' : 'panel'}>
      <button className="grip" aria-label={tall ? '縮小面板' : '展開面板'} onClick={() => set({ tall: !tall })}><i /></button>
      <nav aria-label="主選單">
        {TABS.map(([id, label]) => <button key={id} aria-current={tab === id && !sheet ? 'page' : undefined} onClick={() => set({ tab: id, sheet: null, tall: id !== 'company' })}><Icon name={id} /><span>{label}{id === 'company' && offer && <i className="dot" aria-label="有突發抉擇" />}</span></button>)}
      </nav>
      <div className="body" ref={body}>
        <Guard key={sheet ?? tab}>{sheet ? <Quote key={sheet} id={sheet} /> : tab === 'market' ? <Market /> : tab === 'talent' ? <TalentTab /> : tab === 'rank' ? <Ranking /> : tab === 'log' ? <Log /> : !founded ? <Founding /> : tab === 'expand' ? <Expand /> : <CompanyTab />}</Guard>
      </div>
    </section>
  );
}

function Auth() {
  const [mode, setMode] = useState<'login' | 'register'>('login'), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    await sign(mode, Object.fromEntries(new FormData(e.currentTarget))).catch((x: Error) => { setError(x.message); setBusy(false); });
  };
  return (
    <form className="panel auth" onSubmit={submit}>
      <h1>股得人生<small>GOOD LIFE</small></h1>
      <p className="lead">股票的人生，就是 Good Life。開公司、請人、蓋樓，再讓同事投資你。</p>
      <label>暱稱<input name="name" autoComplete="username" required minLength={2} maxLength={10} /></label>
      <label>密碼<input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={mode === 'login' ? 1 : 8} /></label>
      {mode === 'register' && <label>邀請碼<input name="invite" required autoComplete="off" /></label>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="cta big" disabled={busy}>{mode === 'login' ? '登入' : '建立帳號'}</button>
      <button type="button" className="link" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}>{mode === 'login' ? '第一次來？用邀請碼建立帳號' : '已經有帳號，直接登入'}</button>
    </form>
  );
}

/** 煙火與黑天鵝警報。 */
function Alerts() {
  const canvas = useRef<HTMLCanvasElement>(null), [swan, setSwan] = useState<NewsView | null>(null);
  useEffect(() => {
    const on = (n: NewsView) => {
      if ((n.kind === 'ipo' || n.kind === 'crown') && canvas.current) fireworks(canvas.current);
      if (n.kind === 'swan' && n.tone === 'down') setSwan(n);
    };
    newsListeners.add(on);
    return () => void newsListeners.delete(on);
  }, []);
  useEffect(() => {
    if (!swan) return;
    const t = setTimeout(() => setSwan(null), 12_000);
    return () => clearTimeout(t);
  }, [swan]);
  const [title, detail] = swan?.text.split('：') ?? [];
  return (
    <>
      <canvas ref={canvas} className="fx" aria-hidden="true" />
      {swan && <button className={calm() ? 'blackswan calm' : 'blackswan'} role="alert" onClick={() => { setSwan(null); set({ tab: 'market', sheet: null, tall: true }); }}><small>緊急快報</small><strong>{title!.replace('黑天鵝・', '')}</strong><span>{detail}</span><em>看看手上的股票</em></button>}
    </>
  );
}

function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return <div className="toasts" role="status">{toasts.map((t) => (t.go ? <button key={t.id} className="hot" onClick={() => set(t.go === 'offer' ? { tab: 'company', sheet: null } : { sheet: t.go as number, tall: true })}>{t.text}<i>去看看</i></button> : <p key={t.id} className={t.bad ? 'bad' : ''}>{t.text}</p>))}</div>;
}

export function App() {
  const phase = useStore((s) => s.phase), swan = useStore((s) => s.swan !== null);
  return (
    <div className={swan ? 'app crisis' : 'app'}>
      <Scene />
      <div className="shade" />
      {phase === 'loading' && <p className="splash">連線中…</p>}
      {phase === 'guest' && <Auth />}
      {phase === 'ready' && <><Hud /><Dock /><Panel /><CardDetail /><DrawResult /><Reveal /><Bust /><AwayReport /></>}
      <Alerts />
      <Toasts />
    </div>
  );
}
