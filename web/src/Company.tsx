// 公司分頁：部門、薪資與收成；還沒開公司時是開業表單。
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { StudioView } from '../../shared/api.ts';
import {
  CFG, DEPTS, DEPT_IDS, INDUSTRIES, INDUSTRY_IDS, WAGES, headcount, hireCost, hrDiscount, marketBoost, offlineCapMs, payroll, power, revenue,
  seats, studioRate, trainCost, type DeptId, type IndustryId, type Wage,
} from '../../shared/economy.ts';
import { coins } from './effects.ts';
import { personInfo, strongest, talentById, type Member } from '../../shared/talents.ts';
import { Offer } from './Offer.tsx';
import { Safety, Switcher, explain, slotText } from './Firms.tsx';
import { HiringNote, PersonCard, TalentCard, hiring } from './Talent.tsx';
import { PersonFace, TalentFace } from './Emblem.tsx';
import { defaultLogo, type Logo } from '../../shared/logos.ts';
import { LogoMark, pickLogo } from './Logo.tsx';
import { act, big, get, int, livePending, manage, set, span, toast, useStore } from './store.ts';
import { Confirm, HEAT, HeatBar, Icon, Rolling, heatLevel } from './ui.tsx';

export function Founding() {
  const heat = useStore((s) => s.heat)!, count = useStore((s) => s.me!.studios.length), fee = useStore((s) => s.me!.slotFee ?? 0), cash = useStore((s) => s.me!.cash);
  const [industry, setIndustry] = useState<IndustryId>('food'), [name, setName] = useState(''), [busy, setBusy] = useState(false), [picked, setPicked] = useState<Logo | null>(null), logo = picked ?? defaultLogo('', industry, 0);
  useEffect(() => { set({ preview: { name: name.trim(), industry, logo } }); return () => set({ preview: null }); }, [name, industry, picked]);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    const motto = new FormData(e.currentTarget).get('motto');
    const r = await act('studio/found', { name, industry, motto, logo });
    if (r) { toast(`「${name.trim()}」開張了`); manage(get().me!.studios.at(-1)!.id); set({ tab: 'company' }); }
    setBusy(false);
  };
  return (
    <form className="stack" onSubmit={submit}>
      {count > 0 && <Switcher />}
      <h2>{count ? `開第 ${count + 1} 間公司` : '開一間公司'}</h2>
      <p className="hint">{count ? `${slotText(count)}你有現金 ${int(cash)}。` : '一開始只有你和一名員工。開張免費，之後放著也會自己賺錢，不用一直投錢，也不會因為沒上線就倒閉。'}</p>
      <button type="button" className="brand" onClick={() => void pickLogo(logo, setPicked)}><LogoMark logo={logo} size={64} /><span><b>公司標誌</b><small>選圖案、顏色和外框，之後隨時可以換</small></span><em>設計</em></button>
      <label>公司名稱<input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={8} placeholder="2 到 8 個字" /></label>
      <label>標語（可不填）<input name="motto" maxLength={30} /></label>
      <fieldset><legend>選一個產業，開張後不能換</legend>
        <div className="industries">{INDUSTRY_IDS.map((id) => (
          <label key={id}><input type="radio" name="industry" checked={industry === id} onChange={() => setIndustry(id)} /><b>{INDUSTRIES[id].name}</b><small>{INDUSTRIES[id].trait}</small><small className="now"><HeatBar z={heat[id]} />{HEAT[heatLevel(heat[id])]}</small></label>
        ))}</div>
      </fieldset>
      <button className="cta big" disabled={busy || cash < fee}>{cash < fee ? `還差 ${int(fee - cash)}` : count ? `投入 ${int(fee)}，開張` : '開張'}</button>
    </form>
  );
}

export function CompanyTab() {
  const s = useStore((x) => x.me!.studio)!;
  const used = headcount(s), room = seats(s.floors);
  return (
    <div className="stack">
      <CompanyNav />
      {s.offer && <Offer key={s.offer.until} o={s.offer} />}
      <Overview s={s} used={used} room={room} />
      <Safety s={s} />
      <Tips s={s} full={used >= room} />
      <ul className="depts">{DEPT_IDS.map((d) => <Dept key={d} s={s} d={d} full={used >= room} />)}</ul>
      <Wages s={s} />
      <Harvest s={s} />
    </div>
  );
}

/** 公司與擴展共用一個分頁，上方切換。 */
export function CompanyNav() {
  const tab = useStore((s) => s.tab), owed = useStore((s) => (s.me?.studio?.loan.callUntil ?? 0) > 0);
  return <><Switcher /><div className="seg"><button aria-pressed={tab === 'company'} onClick={() => set({ tab: 'company' })}>部門與員工</button><button aria-pressed={tab === 'expand'} onClick={() => set({ tab: 'expand' })}>加蓋與募資</button><button aria-pressed={tab === 'bank'} onClick={() => set({ tab: 'bank' })}>銀行{owed && <i className="dot" />}</button></div></>;
}

/** 公司現況：收支拆開來看，一眼知道是賺是賠。 */
function Overview({ s, used, room }: { s: StudioView; used: number; room: number }) {
  const now = useStore((x) => x.now), heat = useStore((x) => x.heat?.[s.industry] ?? 0), morale = s.moraleUntil > now ? CFG.payCutOutput : 1, income = revenue(s, s.cycle) * morale, pay = payroll(s), net = income - pay;
  return (
    <section className="overview">
      <div className="line"><button className="mylogo" aria-label="換公司標誌" onClick={() => void pickLogo(s.logo, (logo) => void act('studio/logo', { logo }).then((r) => { if (r) toast('換上新標誌了'); }))}><LogoMark logo={s.logo} size={50} /></button><span className="who2"><b>{s.name}</b><small>{INDUSTRIES[s.industry].name}業老闆・{s.floors} 層樓・{used}／{room} 人</small></span><span className="px"><small>公司市值</small>{big(s.value)}</span></div>
      <div className="flow" role="img" aria-label={`每小時營收 ${int(income)}，薪水 ${int(pay)}，淨賺 ${int(net)}`}><i className="pay" style={{ flexGrow: Math.min(1, pay / Math.max(1, income)) }} /><i className="net" style={{ flexGrow: Math.max(0, net) / Math.max(1, income) }} /></div>
      <dl className="trio"><div><dt>每小時營收</dt><dd>{int(income)}</dd></div><div><dt><i className="key pay" />薪水</dt><dd>−{int(pay)}</dd></div><div><dt><i className="key net" />{net >= 0 ? '淨賺' : '倒賠'}</dt><dd className={net >= 0 ? 'good' : 'badc'}>{int(Math.abs(net))}</dd></div></dl>
      <button className="factors" onClick={() => explain(s, morale, heat, now)}>{s.factors.length ? s.factors.map((f) => <i key={f.name + (f.until ?? '')} className={f.pct > 0 ? 'up' : 'down'}>{f.name} {f.pct > 0 ? '+' : '−'}{Math.round(Math.abs(f.pct) * 100)}%</i>) : <i>目前沒有加成</i>}<em>營收怎麼來的 ›</em></button>
      <div className={s.treasury < 0 ? 'fund debt' : 'fund'}><span>公司資金<small>每次收成自動存進七成，用來請人、培訓、加蓋</small></span><b id="treasury"><Rolling value={Math.floor(s.treasury)} /></b></div>
    </section>
  );
}

/** 一次只給一個當下最有用的提示。 */
function Tips({ s, full }: { s: StudioView; full: boolean }) {
  const now = useStore((x) => x.now), cash = useStore((x) => x.me!.cash), me = useStore((x) => x.me!), mine = me.talents;
  if (s.moraleUntil > now) return <p className="tip bad">剛減薪，士氣低落，產能打八折。還有 {span(s.moraleUntil - now)}。</p>;
  const idle = Object.entries(mine).filter(([id]) => !me.away.includes(id) && !me.studios.some((x) => x.team.some((m) => m.id === id))).map(([id, star]) => ({ id, star, pay: me.pay[id] }));
  if (idle.length && !full) return <WaitingTalents s={s} joining={strongest(idle, seats(s.floors) - headcount(s))} total={idle.length} now={now} />;
  if (full && !s.buildUntil) return <p className="tip">座位滿了。<button className="link" onClick={() => set({ tab: 'expand' })}>去加蓋一層樓</button></p>;
  if (s.treasury < hireCost(s) && cash > 5000) return <p className="tip">等收成存夠錢就能請人。想快一點，可以<button className="link" onClick={() => set({ tab: 'expand' })}>投一些個人現金</button>。</p>;
  return null;
}

/** 抽到但還沒來上班的人才，一鍵請來。 */
function WaitingTalents({ s, joining, total, now }: { s: StudioView; joining: Member[]; total: number; now: number }) {
  const [busy, setBusy] = useState(false), plan = hiring(s, joining, now);
  const join = async () => { setBusy(true); if (await act('studio/assign-many', { talents: joining.map((m) => m.id) })) toast(`${joining.length} 位人才來上班了`); setBusy(false); };
  return (
    <div className="tip waiting"><div><b>{total} 位人才還沒上班</b><HiringNote pay={plan.pay} gain={plan.gain} /></div><button className="cta" disabled={busy} onClick={() => void join()}>請 {joining.length} 位來上班</button></div>
  );
}

const effect = (s: StudioView, d: DeptId) => {
  const p = power(s, d);
  switch (d) {
    case 'sales': return '加上老闆，一起帶進營收';
    case 'rd': return `營收 +${Math.round(CFG.rdBoost * p * 100)}%`;
    case 'mkt': return `市場評價 +${Math.round(marketBoost(s) * 100)}%`;
    case 'fin': return `離線累積 ${(offlineCapMs(s) / 3_600_000).toFixed(1)} 小時`;
    case 'hr': return `招募與培訓 −${Math.round(hrDiscount(s) * 100)}%`;
  }
};

function Dept({ s, d, full }: { s: StudioView; d: DeptId; full: boolean }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const { n, lv } = s.dept[d], hire = hireCost(s), train = trainCost(s, d), stars = s.team.filter((m) => talentById.get(m.id)!.dept === d);
  // 直接寫出做了之後每小時多賺多少，不用自己猜划不划算
  const more = useMemo(() => { const now = studioRate(s, s.cycle), change = (x: Partial<{ n: number; lv: number }>) => studioRate({ ...s, dept: { ...s.dept, [d]: { ...s.dept[d], ...x } } }, s.cycle) - now; return { hire: change({ n: n + 1 }), train: change({ lv: lv + 1 }) }; }, [s, d, n, lv]);
  const run = async (path: string) => { setBusy(true); const r = await act<{ person?: { id: number } }>(path, { dept: d }); if (r?.result.person) toast(`${personInfo(s.id, r.result.person.id).name}來${DEPTS[d].name}報到了`); setBusy(false); };
  return (
    <li>
      <button className="info" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={`badge ${d}`}><Icon name={d} /></span>
        <span><b>{DEPTS[d].name}</b><em>Lv.{lv}</em><small>{effect(s, d)}</small><span className="crew">{stars.slice(0, 3).map((m) => <TalentFace key={m.id} id={m.id} />)}{s.people.filter((p) => p.d === d).slice(0, Math.max(0, 5 - stars.length)).map((p) => <PersonFace key={p.id} companyId={s.id} id={p.id} />)}<small>{n + stars.length ? `${n + stars.length} 人` : '還沒有人'}</small></span></span>
      </button>
      <button className="cta two" disabled={busy || full || s.treasury < hire} onClick={() => void run('studio/hire')}><small>{full ? '沒座位' : '招募'}</small>{int(hire)}{more.hire >= 1 && <small className="plus">+{int(more.hire)}/時</small>}</button>
      <button className="cta two" disabled={busy || n + stars.length < 1 || s.treasury < train} onClick={() => void run('studio/train')}><small>培訓</small>{int(train)}{more.train >= 1 && <small className="plus">+{int(more.train)}/時</small>}</button>
      {open && (
        <div className="more"><p>{DEPTS[d].about}。{n + stars.length > 0 ? '點員工可以調職。' : ''}</p>
          <div className="deck mini">{stars.map((m) => <TalentCard key={m.id} id={m.id} star={m.star} onClick={() => set({ card: { talent: m.id } })} />)}{s.people.filter((p) => p.d === d).map((p) => <PersonCard key={p.id} companyId={s.id} id={p.id} d={d} onClick={() => set({ card: { person: p.id } })} />)}</div></div>
      )}
    </li>
  );
}

function Wages({ s }: { s: StudioView }) {
  const now = useStore((x) => x.now), morale = s.moraleUntil > now ? CFG.payCutOutput : 1;
  const change = async (wage: Wage) => { if (await act('studio/wage', { wage })) toast(wage > s.wage ? '全公司加薪，士氣大振' : '減薪了，士氣會低落 6 小時'); };
  return (
    <div className="card">
      <header><b>薪資水準</b><small>目前每小時發 {int(payroll(s))} 薪水</small></header>
      <div className="wages">
        {WAGES.map((w, i) => {
          const wage = i as Wage, gain = <><b>{w.name}</b><small>淨賺 {int(studioRate({ ...s, wage }, s.cycle, morale))}／時</small></>;
          return wage === s.wage ? <span key={i} aria-current="true">{gain}</span> : <Confirm key={i} className="" onRun={() => void change(wage)} about={{ title: `薪資改成「${w.name}」？`, yes: wage < s.wage ? '減薪' : '加薪', danger: wage < s.wage, lines: [
            { text: `每小時薪水 ${int(payroll(s))} → ${int(payroll({ ...s, wage }))}`, tone: wage > s.wage ? 'down' : 'up' },
            { text: `每小時淨賺 ${int(studioRate(s, s.cycle, morale))} → ${int(studioRate({ ...s, wage }, s.cycle, 1))}`, tone: studioRate({ ...s, wage }, s.cycle, 1) >= studioRate(s, s.cycle, morale) ? 'up' : 'down' },
            ...(wage < s.wage ? [{ text: '士氣低落 6 小時，產能打八折', tone: 'down' as const }] : []),
          ] }}>{gain}</Confirm>;
        })}
      </div>
    </div>
  );
}

function Harvest({ s }: { s: StudioView }) {
  const pending = useStore((x) => Math.floor(livePending(x))), now = useStore((x) => x.now), many = useStore((x) => x.me!.studios.length > 1), waiting = useStore((x) => x.me!.studios.some((k) => k.pending >= 1));
  const [busy, setBusy] = useState(false), btn = useRef<HTMLButtonElement>(null);
  const left = s.fullAt - now, fill = Math.min(1, Math.max(0, 1 - left / offlineCapMs(s)));
  const collect = async () => {
    setBusy(true);
    const r = await act<{ profit: number; treasury: number; income: number }>(many ? 'studio/collect-all' : 'studio/collect');
    if (r) {
      if (btn.current) { coins(btn.current, document.getElementById('treasury')); coins(btn.current, document.getElementById('cash'), 7); }
      toast(`收成 ${int(r.result.profit)}：公司 ${int(r.result.treasury)}，你分到 ${int(r.result.income)}`);
    }
    setBusy(false);
  };
  return (
    <div className="harvest">
      <div><small>待收成</small><strong>{int(pending)}</strong>
        <div className="meter" role="meter" aria-label="離線累積時間" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fill * 100)}><i style={{ width: `${fill * 100}%` }} /></div>
        <small>{left > 0 ? `${span(left)}後滿` : '滿了，快收成'}</small></div>
      <button ref={btn} className={left > 0 ? 'cta big' : 'cta big call'} disabled={busy || (pending < 1 && !(many && waiting))} onClick={collect}>{many ? '全部收成' : '收成'}</button>
    </div>
  );
}
