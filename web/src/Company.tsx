// 公司分頁：部門、薪資與收成；還沒開公司時是開業表單。
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { StudioView } from '../../shared/api.ts';
import {
  CFG, DEPTS, DEPT_IDS, INDUSTRIES, INDUSTRY_IDS, WAGES, headcount, hireCost, hrDiscount, marketBoost, offlineCapMs, payroll, power, revenue,
  seats, studioRate, trainCost, type DeptId, type IndustryId, type Wage,
} from '../../shared/economy.ts';
import { coins } from './effects.ts';
import { personInfo, talentById } from '../../shared/talents.ts';
import { Offer } from './Offer.tsx';
import { PersonCard, TalentCard } from './Talent.tsx';
import { act, int, livePending, set, span, toast, useStore } from './store.ts';
import { Confirm, HEAT, HeatBar, Icon, heatLevel } from './ui.tsx';

export function Founding() {
  const heat = useStore((s) => s.heat)!;
  const [industry, setIndustry] = useState<IndustryId>('food'), [name, setName] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { set({ preview: { name: name.trim(), industry } }); return () => set({ preview: null }); }, [name, industry]);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    const motto = new FormData(e.currentTarget).get('motto');
    if (await act('studio/found', { name, industry, motto })) toast(`「${name.trim()}」開張了`);
    setBusy(false);
  };
  return (
    <form className="stack" onSubmit={submit}>
      <h2>開一間公司</h2>
      <p className="hint">一開始只有你和一名員工。開張免費，還有 {int(CFG.startCash)} 起始資金，可以投進公司，也可以先去股市試手氣。</p>
      <label>公司名稱<input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={8} placeholder="2 到 8 個字" /></label>
      <label>標語（可不填）<input name="motto" maxLength={30} /></label>
      <fieldset><legend>選一個產業，開張後不能換</legend>
        <div className="industries">{INDUSTRY_IDS.map((id) => (
          <label key={id}><input type="radio" name="industry" checked={industry === id} onChange={() => setIndustry(id)} /><b>{INDUSTRIES[id].name}</b><small>{INDUSTRIES[id].trait}</small><small className="now"><HeatBar z={heat[id]} />{HEAT[heatLevel(heat[id])]}</small></label>
        ))}</div>
      </fieldset>
      <button className="cta big" disabled={busy}>開張</button>
    </form>
  );
}

export function CompanyTab() {
  const s = useStore((x) => x.me!.studio)!;
  const used = headcount(s), room = seats(s.floors);
  return (
    <div className="stack">
      {s.offer && <Offer key={s.offer.until} o={s.offer} />}
      <dl className="tiles">
        <div className={s.treasury < 0 ? 'debt' : ''}><dt>公司資金</dt><dd id="treasury">{int(s.treasury)}</dd></div>
        <div><dt>每小時獲利</dt><dd>{int(s.rate)}</dd></div>
        <div className={used >= room ? 'full' : ''}><dt>座位</dt><dd>{used}／{room}</dd></div>
      </dl>
      <Tips s={s} full={used >= room} />
      <ul className="depts">{DEPT_IDS.map((d) => <Dept key={d} s={s} d={d} full={used >= room} />)}</ul>
      <Wages s={s} />
      <Harvest s={s} />
    </div>
  );
}

/** 一次只給一個當下最有用的提示。 */
function Tips({ s, full }: { s: StudioView; full: boolean }) {
  const now = useStore((x) => x.now), cash = useStore((x) => x.me!.cash);
  if (s.debtUntil > now) return <p className="tip bad">公司負債 {int(-s.treasury)}，{span(s.debtUntil - now)}內沒補上就會倒閉。收成或<button className="link" onClick={() => set({ tab: 'expand' })}>投進個人現金</button>都可以還。</p>;
  if (s.moraleUntil > now) return <p className="tip bad">剛減薪，士氣低落，產能打八折。還有 {span(s.moraleUntil - now)}。</p>;
  if (full && !s.buildUntil) return <p className="tip">座位滿了。<button className="link" onClick={() => set({ tab: 'expand' })}>去加蓋一層樓</button></p>;
  if (s.treasury < hireCost(s) && cash > 5000) return <p className="tip">公司資金不夠請人。<button className="link" onClick={() => set({ tab: 'expand' })}>把個人現金投進公司</button></p>;
  return null;
}

const effect = (s: StudioView, d: DeptId) => {
  const p = power(s, d);
  switch (d) {
    case 'sales': return `加上老闆，營收每小時 ${int(revenue(s, s.cycle))}`;
    case 'rd': return `營收 +${Math.round(CFG.rdBoost * p * 100)}%`;
    case 'mkt': return `市場評價 +${Math.round(marketBoost(s) * 100)}%`;
    case 'fin': return `離線累積 ${(offlineCapMs(s) / 3_600_000).toFixed(1)} 小時`;
    case 'hr': return `招募與培訓 −${Math.round(hrDiscount(s) * 100)}%`;
  }
};

function Dept({ s, d, full }: { s: StudioView; d: DeptId; full: boolean }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const { n, lv } = s.dept[d], hire = hireCost(s), train = trainCost(s, d), stars = s.team.filter((m) => talentById.get(m.id)!.dept === d);
  const run = async (path: string) => { setBusy(true); const r = await act<{ person?: { id: number } }>(path, { dept: d }); if (r?.result.person) toast(`${personInfo(s.id, r.result.person.id).name}來${DEPTS[d].name}報到了`); setBusy(false); };
  return (
    <li>
      <button className="info" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="badge"><Icon name={d} /></span>
        <span><b>{DEPTS[d].name}</b><em>Lv.{lv}</em><small>{n + stars.length} 人・{effect(s, d)}</small></span>
      </button>
      <button className="cta two" disabled={busy || full || s.treasury < hire} onClick={() => void run('studio/hire')}><small>{full ? '沒座位' : '招募'}</small>{int(hire)}</button>
      <button className="cta two" disabled={busy || n + stars.length < 1 || s.treasury < train} onClick={() => void run('studio/train')}><small>培訓</small>{int(train)}</button>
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
          return wage === s.wage ? <span key={i} aria-current="true">{gain}</span> : <Confirm key={i} className="" sure={wage < s.wage ? '確定減薪？' : '確定加薪？'} onRun={() => void change(wage)}>{gain}</Confirm>;
        })}
      </div>
    </div>
  );
}

function Harvest({ s }: { s: StudioView }) {
  const pending = useStore((x) => Math.floor(livePending(x))), now = useStore((x) => x.now);
  const [busy, setBusy] = useState(false), btn = useRef<HTMLButtonElement>(null);
  const left = s.fullAt - now, fill = Math.min(1, Math.max(0, 1 - left / offlineCapMs(s)));
  const collect = async () => {
    setBusy(true);
    const r = await act<{ profit: number; treasury: number; income: number }>('studio/collect');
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
      <button ref={btn} className="cta big" disabled={busy || pending < 1} onClick={collect}>收成</button>
    </div>
  );
}
