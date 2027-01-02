import { Component, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { NewsView } from '../../shared/api.ts';
import { groupTitle } from '../../shared/arena.ts';
import { INDUSTRIES } from '../../shared/economy.ts';
import { CompanyTab, Founding } from './Company.tsx';
import { AwayReport, CardDetail, TalentTab } from './Talent.tsx';
import { calm, fireworks } from './effects.ts';
import { Expand } from './Expand.tsx';
import { Market } from './Market.tsx';
import { Assets, MixBar } from './Assets.tsx';
import { BossFace, Diff } from './Emblem.tsx';
import { Bank } from './Bank.tsx';
import { BetaNews, BetaNote, forgetInvite, invited } from './Beta.tsx';
import { Coach } from './Guide.tsx';
import { Power } from './Power.tsx';
import { Gem, openShop } from './Shop.tsx';
import { Bust, Reveal } from './Offer.tsx';
import { InstallButton } from './Install.tsx';
import { Log, Ranking } from './Records.tsx';
import { Effects, NewsText } from './News.tsx';
import { jumpTrouble, lapsing } from './Decide.tsx';
import { MegaBar, MegaShow } from './Mega.tsx';
import { Modals } from './Modal.tsx';
import { NoteSkin } from './Note.tsx';
import { canNote, setNote } from './skin.ts';
import { Scene } from './Scene.tsx';
import { NpcAdvisor } from './Npc.tsx';
import { FirmStrip, Side, useFit } from './Side.tsx';
import { GearButton } from './Settings.tsx';
import { PayBack } from './Pay.tsx';
import { Quote } from './Quote.tsx';
import { panelGestures } from './gestures.ts';
import { countOf, big, change, get, goTab, inCompany, int, livePaper, liveParts, livePending, manage, newsListeners, set, sign, span, tone, useStore, type Tab } from './store.ts';
import { Delta, HEAT, Icon, Rolling, heatLevel } from './ui.tsx';

const TABS: [Tab, string][] = [['company', '公司'], ['talent', '人才'], ['market', '股市'], ['power', '權謀'], ['assets', '資產'], ['rank', '排行'], ['log', '紀錄']];

function Hud() {
  const me = useStore((s) => s.me)!, total = useStore((s) => Math.round(liveParts(s).total)), paper = useStore((s) => (countOf(s.me!) ? Math.round(livePaper(s)) : null)), now = useStore((s) => Math.floor(s.now / 60_000) * 60_000), online = useStore((s) => s.online), swan = useStore((s) => s.swan), bull = useStore((s) => s.bull), note = useStore((s) => s.note);
  const heat = useStore((s) => (s.me?.studio && s.heat ? s.heat[s.me.studio.industry] : 0));
  const box = useRef<HTMLElement>(null), bar = useStore((s) => Boolean(s.mega ?? s.megaDone ?? s.wave));
  // 手機版的面板與提示要接在資訊列下面，高度會隨警示列改變
  useEffect(() => { const o = new ResizeObserver(() => document.documentElement.style.setProperty('--hud', `${Math.round(box.current!.getBoundingClientRect().bottom)}px`)); o.observe(box.current!); return () => o.disconnect(); }, [bar]); // 跑馬燈出現時整個往下移，高度沒變也要重量
  const room = useFit(box, bar);
  return (
    <header className="hud" ref={box}>
      <div className="who"><BossFace userId={me.id} /><div><h1>{me.studio?.name ?? (note ? '未命名' : '股得人生')}{me.group && <small>{groupTitle(me.group.name)}</small>}</h1><p>{online ? (me.studio ? `${INDUSTRIES[me.studio.industry].name}業・景氣${HEAT[heatLevel(heat)]}` : '先開一間公司吧') : '連線中斷，重新連接中…'}</p></div><button className="gembtn" onClick={openShop} aria-label={`鑽石商店，你有 ${me.gems} 鑽`}><Gem n={me.gems} /></button><GearButton /></div>
      <button className="purse" onClick={() => set({ tab: 'assets', sheet: null, tall: true })} aria-label="看我的資產明細">
        <span className="top"><small>總資產</small><em className="more2">看明細</em></span>
        <strong><Rolling value={total} /></strong>
        {paper !== null && <span className={int(total).length + int(paper).length > 16 ? 'pl long' : 'pl'}><span><small>股票未實現</small><Diff v={paper} /></span></span>}
        <MixBar />
        <span className="legend"><Part k="cash" name="個人現金" color="#3987e5" /><Part k="stocks" name="股票" color="#d98a1f" /><Part k="company" name="公司" color="#9a6cf0" /></span>
        <span className="today"><small>今日變動</small><Diff v={total - me.dayWorth} /><small>本週</small><Diff v={total - me.baseline} /></span>
      </button>
      <FirmStrip />
      <Side room={room} />
      <div className="alarms">
        {swan && <p className="alarm wavy"><span>黑天鵝・{swan}</span></p>}
        {bull && <p className="alarm wavy boom"><span>牛市・{bull}</span></p>}
        {me.owed > 0 && <button className="alarm" onClick={() => goTab('assets')}><span>個人現金 −{int(Math.ceil(me.owed))}</span><em>收入會先補回來</em></button>}
        {me.studios.map((s) => s.trouble && <button key={`t${s.id}`} className="alarm fix" onClick={() => jumpTrouble(s.id)}><span>{me.studios.length > 1 && `${s.name}・`}出狀況：{s.trouble.title}</span><em>剩 {span(s.trouble.until - now)}</em></button>)}
        {me.studios.map((s) => (s.warnUntil > 0 || s.wind) && <button key={`d${s.id}`} className="alarm" onClick={() => { manage(s.id); goTab('company'); }}><span>{me.studios.length > 1 && `${s.name}・`}{s.wind ? '還債，不然倒閉' : '下市警告'}</span><em>剩 {span((s.wind?.until ?? s.warnUntil) - now)}</em></button>)}
        {me.studios.map((s) => (s.debtUntil > 0 || s.loan.callUntil > 0) && <button key={s.id} className="alarm" onClick={() => { manage(s.id); goTab(s.debtUntil > 0 ? 'expand' : 'bank'); }}><span>{me.studios.length > 1 && `${s.name}・`}{s.debtUntil > 0 ? '負債' : '被催收'}</span><em>剩 {span((s.debtUntil || s.loan.callUntil) - now)}</em></button>)}
      </div>
    </header>
  );
}
function Part({ k, name, color }: { k: 'cash' | 'stocks' | 'company'; name: string; color: string }) {
  const v = useStore((s) => Math.round(liveParts(s)[k]));
  return <span><i style={{ background: color }} /><small>{name}</small><b id={k === 'cash' ? 'cash' : undefined}>{big(v)}</b></span>;
}

function Dock() {
  const own = useStore((s) => { const c = s.companies.find((x) => x.id === s.me?.studio?.id); return c?.status === 'listed' ? c : null; }), price = useStore((s) => (own ? s.prices[own.id] ?? 0 : 0));
  const until = useStore((s) => s.me?.studio?.buildUntil ?? 0), floors = useStore((s) => s.me?.studio?.floors ?? 0), now = useStore((s) => s.now), news = useStore((s) => s.news[0]);
  const offer = useStore((s) => s.me?.studio?.offer?.title ?? null);
  return (
    <div className="dock">
      {offer && <button className="glass pick" onClick={() => set({ tab: 'company', sheet: null })}><small>突發抉擇</small><b>{offer}</b></button>}
      {own && <button className="glass" onClick={() => set({ sheet: own.id })}><small>自家股價</small><b><span className={`quote ${tone(change(own, price))}`}>{price.toFixed(2)}</span> <Delta x={change(own, price)} /></b></button>}
      {until > 0 && <button className="glass" onClick={() => set({ tab: 'expand', sheet: null })}><small>{floors + 1} 樓加蓋中</small><b>剩 {span(until - now)}</b></button>}
      {news && <button key={news.id} className="glass news" onClick={() => (news.companyId ? set({ sheet: news.companyId }) : set({ tab: 'log', sheet: null }))}><small>城市快報</small><b><NewsText n={news} /><Effects of={news} /></b></button>}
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

/** 每賺到錢就從大樓冒出數字。 */
function Income() {
  const n = useStore((s) => Math.floor(livePending(s))), last = useRef(n), [pops, setPops] = useState<{ id: number; v: number; x: number }[]>([]);
  useEffect(() => {
    const v = n - last.current;
    last.current = n;
    if (v <= 0 || v > 1e6 || calm()) return;
    const p = { id: performance.now(), v, x: Math.random() * 160 - 80 };
    setPops((a) => [...a.slice(-5), p]);
    const t = setTimeout(() => setPops((a) => a.filter((x) => x !== p)), 2600);
    return () => clearTimeout(t);
  }, [n]);
  return <div className="pops" aria-hidden="true">{pops.map((p) => <span key={p.id} style={{ marginLeft: p.x }}>+{p.v}</span>)}</div>;
}

function Panel() {
  const vote = useStore((s) => Boolean(s.me?.toVote));
  const offer = useStore((s) => Boolean(s.me?.studios.some((x) => x.offer || x.trouble || x.leaving.length))), poached = useStore((s) => Boolean(s.me?.mates.some((p) => p.contest || p.idle || lapsing(p)) || s.me?.bids.some((p) => p.walk))), invited = useStore((s) => Boolean(s.me?.studios.some((x) => x.battle || x.pacts.some((p) => !p.ok && !p.mine))));
  const tab = useStore((s) => s.tab), sheet = useStore((s) => s.sheet), tall = useStore((s) => s.tall), founded = useStore((s) => Boolean(s.me?.studio)), body = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => panelGestures(panel.current!, body.current!, {
    tall: () => get().tall, setTall: (v) => set({ tall: v }),
    swipe: (step) => {
      const s = get();
      if (s.sheet !== null) { if (step === -1) set({ sheet: null }); return true; }
      const to = TABS[TABS.findIndex(([id]) => id === s.tab || (id === 'company' && inCompany(s.tab))) + step]?.[0];
      if (to) set({ tab: to, sheet: null });
      return Boolean(to);
    },
  }), []);
  useEffect(() => { body.current?.scrollTo(0, 0); }, [tab, sheet, founded]); // 新版瀏覽器的 scrollTo 會回傳 Promise，不能直接 return
  return (
    <section ref={panel} className={tall ? 'panel tall' : 'panel'}>
      <button className="grip" aria-label={tall ? '縮小面板' : '展開面板'} onClick={() => set({ tall: !tall })}><i /></button>
      <nav aria-label="主選單" style={{ '--at': TABS.findIndex(([id]) => id === tab || (id === 'company' && inCompany(tab))), '--of': TABS.length } as React.CSSProperties}>
        {TABS.map(([id, label]) => <button key={id} aria-current={tab === id || (id === 'company' && inCompany(tab)) ? 'page' : undefined} onClick={() => set({ tab: id, sheet: null, ...(id === 'company' && { tall: false }) })}><Icon name={id} /><span>{label}</span>{((id === 'company' && offer) || (id === 'talent' && poached) || (id === 'power' && (invited || vote))) && <i className="dot" aria-label="有事情等你決定" />}</button>)}
      </nav>
      <div className="body" ref={body}>
        <Guard key={sheet ?? tab}>{sheet ? <Quote key={sheet} id={sheet} /> : tab === 'market' ? <Market /> : tab === 'power' ? <Power /> : tab === 'assets' ? <Assets /> : tab === 'talent' ? <TalentTab /> : tab === 'rank' ? <Ranking /> : tab === 'log' ? <Log /> : !founded || tab === 'found' ? <Founding /> : tab === 'expand' ? <Expand /> : tab === 'bank' ? <Bank /> : <CompanyTab />}</Guard>
      </div>
    </section>
  );
}

function Auth() {
  const [mode, setMode] = useState<'login' | 'register'>(invited ? 'register' : 'login'), [error, setError] = useState(''), [busy, setBusy] = useState(false), note = useStore((s) => s.note);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    await sign(mode, Object.fromEntries(new FormData(e.currentTarget))).then(forgetInvite).catch((x: Error) => { setError(x.message); setBusy(false); });
  };
  return (
    <form className="panel auth" onSubmit={submit}>
      <div className="brandmark"><img src="/logo.svg" alt="" /><h1>股得人生<small>GOOD LIFE</small></h1></div>
      <p className="intro">股票的人生，就是 Good Life。開公司、請人、蓋樓，再讓別人投資你。</p>
      <BetaNote />
      <label>暱稱<input name="name" autoComplete="username" required minLength={2} maxLength={10} /></label>
      <label>密碼<input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={mode === 'login' ? 1 : 8} /></label>
      {mode === 'register' && <label>邀請碼<input name="invite" required autoComplete="off" defaultValue={invited} /></label>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="cta big" disabled={busy}>{mode === 'login' ? '登入' : '建立帳號'}</button>
      <button type="button" className="link" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}>{mode === 'login' ? '第一次來？用邀請碼建立帳號' : '已經有帳號，直接登入'}</button>
      <InstallButton />
      {canNote() && <button type="button" className="link" onClick={() => setNote(!note)}>{note ? '換回原本的外觀' : '換成記事本外觀'}</button>}
    </form>
  );
}

/** 煙火，以及黑天鵝與牛市的橫幅。 */
function Alerts() {
  const canvas = useRef<HTMLCanvasElement>(null), [wave, setWave] = useState<NewsView | null>(null);
  useEffect(() => {
    const on = (n: NewsView) => {
      if ((n.kind === 'ipo' || n.kind === 'crown') && canvas.current) fireworks(canvas.current);
      if (/^(黑天鵝|牛市)・/.test(n.text)) setWave(n); // 餘震、反彈、牛市結束看快報和跑馬燈就好
    };
    newsListeners.add(on);
    return () => void newsListeners.delete(on);
  }, []);
  useEffect(() => {
    if (!wave) return;
    const t = setTimeout(() => setWave(null), 12_000);
    return () => clearTimeout(t);
  }, [wave]);
  const [title, detail] = wave?.text.split('：') ?? [];
  return (
    <>
      <canvas ref={canvas} className="fx" aria-hidden="true" />
      {wave && (
        <button className={`blackswan megashow ${wave.kind === 'bull' ? 'rise' : 'sink'}${calm() ? ' calm' : ''}`} role="alert" onClick={() => { setWave(null); set({ tab: 'market', sheet: null, tall: true }); }}>
          <small>{wave.kind === 'bull' ? '牛市來了・全部股票一起漲' : '黑天鵝・全部股票一起跌'}</small><strong>{title!.replace(/^.*?・/, '')}</strong><span>{detail}</span>{wave.impact?.map((x) => <span key={x.text}>{x.text}</span>)}<em>看看手上的股票</em>
        </button>
      )}
    </>
  );
}

function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return <div className="toasts" role="status">{toasts.map((t) => (t.go ? <button key={t.id} className="hot" onClick={() => { if (typeof t.go === 'number') set({ sheet: t.go, tall: true }); else if (t.go && 'offer' in t.go) { manage(t.go.offer); set({ tab: 'company', sheet: null }); } else if (t.go) { if ('firm' in t.go && t.go.firm) manage(t.go.firm); set({ sheet: t.go.sheet ?? null, ...(t.go.tab && { tab: t.go.tab as Tab }), tall: true, ...(t.go.pro && { card: { pro: t.go.pro } }) }); } }}>{t.text}<i>去看看</i></button> : <p key={t.id} className={t.bad ? 'bad' : ''}>{t.text}</p>))}</div>;
}

export function App() {
  const phase = useStore((s) => s.phase), swan = useStore((s) => s.swan !== null), note = useStore((s) => s.note), map = useStore((s) => s.map);
  return (
    <div className={`app${swan ? ' crisis' : ''}${map ? ' citymap' : ''}`}>
      {note ? <NoteSkin /> : <><Scene /><div className="shade" /></>}
      {phase === 'loading' && <p className="splash"><img src="/logo.svg" alt="" />連線中…</p>}
      {phase === 'guest' && <Auth />}
      {phase === 'ready' && <><MegaBar /><Income /><Hud /><Dock /><NpcAdvisor /><Panel /><CardDetail /><Reveal /><Bust /><AwayReport /><Coach /><BetaNews /><PayBack /><MegaShow /></>}
      <Alerts />
      <Modals />
      <Toasts />
    </div>
  );
}
