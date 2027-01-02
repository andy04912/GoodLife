// 公司分頁：部門、薪資與收成；還沒開公司時是開業表單。
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { Factor, Harvest, StudioView } from '../../shared/api.ts';
import {
  CFG, DEPTS, DEPT_IDS, HOUR, INDUSTRIES, INDUSTRY_IDS, WAGES, earnings, finDiscount, headcount, hrDiscount, marketBoost, payroll, personPay,
  seats, studioRate, trainCost, type DeptId, type IndustryId, type Wage,
} from '../../shared/economy.ts';
import { DOOM, GROUP, groupMax, groupParts, synergyOf } from '../../shared/arena.ts';
import { isFull, limits, skillLimits, type Limit } from '../../shared/parts.ts';
import { calm, coins } from './effects.ts';
import { talentById } from '../../shared/talents.ts';
import { TowerCard } from './Tower.tsx';
import { Todos } from './Decide.tsx';
import { flowOf } from './Side.tsx';
import { Rescue } from './Doom.tsx';
import { Safety, Switcher } from './Firms.tsx';
import { DeptParts, Meter, Num, Pools, Skills, openBrand, openIncome, openPay, openTired, openTrust, openWorth } from './Parts.tsx';
import { HireButton, compare, gapOf, openHire } from './Hire.tsx';
import { BonusCard } from './Bonus.tsx';
import { Effects, ask, report } from './Modal.tsx';
import { Bar, Brand } from './Pool.tsx';
import { HOURS, brandWord, mostOf, overtime, tiredGoal, type Hours } from '../../shared/career.ts';
import { PersonCard, TalentCard } from './Talent.tsx';
import { PersonFace, TalentFace } from './Emblem.tsx';
import { defaultLogo, type Logo } from '../../shared/logos.ts';
import { LogoMark, pickLogo } from './Logo.tsx';
import { renameCompany } from './Rename.tsx';
import { Facts2, Points } from './Table.tsx';
import { act, big, get, int, livePending, manage, set, span, useStore, wage, purse, lackOf } from './store.ts';
import { Confirm, Drawer, Fold, HEAT, HeatBar, Icon, Rolling, heatLevel } from './ui.tsx';
import { NpcAdvisor } from './Npc.tsx';

const plus = (x: number) => `+${Math.round(x * 1000) / 10}%`;
/** 選好產業後，逐間列出新公司會拿到多少加成。 */
function Synergy({ industry }: { industry: IndustryId }) {
  const firms = useStore((s) => s.me!.studios), group = useStore((s) => s.me!.group), parts = groupParts(industry, firms);
  return (
    <div className="says">開{INDUSTRIES[industry].name}，新公司的營收加成
      <Facts2 rows={[
        ...firms.map((c, i): [string, string] => [`跟「${c.name}」`, parts[i] ? plus(parts[i]) : `同產業只算 ${GROUP.sameMax} 間`]),
        ['合計最多', firms.length > 1 && plus(groupMax(industry, firms))],
        ['什麼時候有', group ? '開張就有' : `成立集團後（${int(GROUP.cost)}）`],
        ['原本的公司', '新公司變大，才會跟著加'],
      ]} />
    </div>
  );
}

export function Founding() {
  const heat = useStore((s) => s.heat)!, count = useStore((s) => s.me!.studios.length), fee = useStore((s) => s.me!.slotFee ?? 0), me = useStore((s) => s.me!), { cash } = me, firms = useStore((s) => s.me!.studios), group = useStore((s) => s.me!.group);
  const gain = (id: IndustryId) => groupMax(id, firms), order = firms.length ? [...INDUSTRY_IDS].sort((a, b) => gain(b) - gain(a)) : INDUSTRY_IDS, best = gain(order[0]!); // 加成高的排前面
  const [industry, setIndustry] = useState<IndustryId>(firms.length ? order[0]! : 'food'), [name, setName] = useState(''), [busy, setBusy] = useState(false), [picked, setPicked] = useState<Logo | null>(null), logo = picked ?? defaultLogo('', industry, 0);
  useEffect(() => { set({ preview: { name: name.trim(), industry, logo } }); return () => set({ preview: null }); }, [name, industry, picked]);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    const motto = new FormData(e.currentTarget).get('motto');
    const r = await act('studio/found', { name, industry, motto, logo });
    if (r) { report(`「${name.trim()}」開張了`); manage(get().me!.studios.at(-1)!.id); set({ tab: 'company' }); }
    setBusy(false);
  };
  return (
    <form className="stack founding" onSubmit={submit}>
      {count > 0 && <Switcher />}
      <h2>{count ? `開第 ${count + 1} 間公司` : '開一間公司'}</h2>
      {count ? <Facts2 rows={[['開辦資金', int(fee)], ['開辦資金會放進', '新公司的公司現金'], ['你的個人現金', purse(me)], ['稀有人才上限', `${mostOf('R', count)} → ${mostOf('R', count + 1)} 位`], ['史詩人才上限', `${mostOf('SR', count)} → ${mostOf('SR', count + 1)} 位`]]} /> : <Points list={['開張免費', '放著也會自己賺錢', '沒上線不會倒閉', '公司出狀況沒處理，會被罰錢']} />}
      <button type="button" className="brand" onClick={() => void pickLogo(logo, setPicked)}><LogoMark logo={logo} size={64} /><span><b>公司標誌</b><small>選圖案、顏色和外框，之後隨時可以換</small></span><em>設計</em></button>
      <label>公司名稱<input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={8} placeholder="2 到 8 個字" /></label>
      <label>標語（可不填）<input name="motto" maxLength={30} /></label>
      <fieldset><legend>選一個產業，開張後不能換</legend>
        {count > 0 && <p className="hint">{group ? '＋% 是新公司最多能拿到的營收加成' : '＋% 是成立集團後，新公司最多能拿到的營收加成'}</p>}
        <div className="industries">{order.map((id) => (
          <label key={id}><input type="radio" name="industry" checked={industry === id} onChange={() => setIndustry(id)} /><b>{INDUSTRIES[id].name}</b>{count > 0 && <span className="addon"><em>{plus(gain(id))}</em>{gain(id) === best && <i>推薦</i>}</span>}{firms.filter((c) => c.industry !== id && synergyOf(id, c.industry) > GROUP.other).map((c) => <small key={c.id} className="pal">搭「{c.name}」</small>)}<small>{INDUSTRIES[id].trait}</small><small className="now"><HeatBar z={heat[id]} />{HEAT[heatLevel(heat[id])]}</small></label>
        ))}</div>
      </fieldset>
      {count > 0 && <Synergy industry={industry} />}
      <button className="cta big" disabled={busy || cash < fee}>{cash < fee ? `還差 ${int(lackOf(me, fee))}` : count ? `投入 ${int(fee)}，開張` : '開張'}</button>
    </form>
  );
}

export function CompanyTab() {
  const s = useStore((x) => x.me!.studio)!;
  const used = headcount(s), room = seats(s.floors), calmDown = !s.debtUntil && !s.loan.owed && !s.battle && !s.warnUntil && !s.wind; // 沒事的時候，安全提示放下面
  const me = useStore((x) => x.me!), skills = skillLimits(s, me.studios, Boolean(me.group));
  const danger = Boolean(s.wind) || s.warnUntil > 0; // 快下市或快倒閉時，自救的按鈕放最上面
  const [open, setOpen] = useState<string | null>(null), fold = (id: string) => ({ open: open === id, flip: () => setOpen(open === id ? null : id) }); // 手機一次只展開一張
  return (
    <div className="stack">
      <CompanyNav />
      {danger && <Rescue s={s} />}
      <Todos firm />
      <Overview s={s} used={used} room={room} />
      <NpcAdvisor s={s} />
      {!danger && s.status === 'listed' && <Fold name="市場信心" now={`${Math.round(s.trust)}`} {...fold('trust')}><Rescue s={s} /></Fold>}
      {!calmDown && <Safety s={s} />}
      {skills.length > 0 && <Drawer id="skills" name="人才專長" now={<SkillSum list={skills} />}><Skills s={s} /></Drawer>}
      <HireButton />
      <Tips s={s} full={used >= room} />
      <h3 className="part">部門<small>點部門看員工；升級讓整個部門更強</small></h3>
      <ul className="depts">{DEPT_IDS.map((d) => <Dept key={d} s={s} d={d} />)}</ul>
      <Fold name="公司形象" now={`${Math.round(s.brand)}・${brandWord(s.brand)}`} {...fold('brandcard')}><Brand s={s} /></Fold>
      <Fold name="工時" now={HOURS[s.hours]!.name} {...fold('hourscard')}><WorkHours s={s} /></Fold>
      <Fold name="薪資水準" now={WAGES[s.wage]!.name} {...fold('wages')}><Wages s={s} /></Fold>
      <BonusCard s={s} />
      <TowerCard />
      {calmDown && <Safety s={s} />}
      <HarvestBar s={s} />
    </div>
  );
}

/** 公司與擴展共用一個分頁，上方切換。 */
export function CompanyNav() {
  const tab = useStore((s) => s.tab), owed = useStore((s) => (s.me?.studio?.loan.callUntil ?? 0) > 0);
  return <><Switcher /><div className="seg"><button aria-pressed={tab === 'company'} onClick={() => set({ tab: 'company' })}>部門與員工</button><button aria-pressed={tab === 'expand'} onClick={() => set({ tab: 'expand' })}>加蓋與募資</button><button aria-pressed={tab === 'bank'} onClick={() => set({ tab: 'bank' })}>銀行{owed && <i className="dot" />}</button></div></>;
}

/** 營收加成的其中一邊：左邊加分、右邊扣分，影響大的排前面。 */
const Boosts = ({ name, list }: { name: string; list: Factor[] }) => <section><h4>{name}</h4>{list.length ? <ul>{[...list].sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct)).map((f, i) => <li key={i}><span>{f.name}{f.until && <small>剩 {span(f.until - get().now)}</small>}</span><b>{f.pct > 0 ? '+' : '−'}{Math.round(Math.abs(f.pct) * 100)}%</b></li>)}</ul> : <p>目前沒有</p>}</section>;
/** 收起來時寫的總數，到頂是金色。 */
const Total = ({ name, x }: { name: string; x: Limit }) => <small>{name}<Meter x={x} short /></small>;
function BoostSum({ s }: { s: StudioView }) { const { long, brief } = limits(s.factors); return <><Total name="長期" x={long} /><Total name="限時" x={brief} /></>; }
function SkillSum({ list }: { list: (Limit & { kind: string })[] }) { const top = list.find((x) => x.kind === 'revenue'), full = list.filter(isFull).length; return <>{top && <Total name="營收" x={top} />}<small>{list.length} 項{full > 0 && `・${full} 項到頂`}</small></>; }
/** 公司現況：收支拆開來看，一眼知道是賺是賠。 */
function Overview({ s, used, room }: { s: StudioView; used: number; room: number }) {
  const { income, pay, net } = flowOf(s, useStore((x) => x.now));
  return (
    <section className="overview">
      <div className="line"><button className="mylogo" aria-label="換公司標誌" onClick={() => void pickLogo(s.logo, (logo) => void act('studio/logo', { logo }).then((r) => { if (r) report('換上新標誌了'); }))}><LogoMark logo={s.logo} size={50} /></button><span className="who2"><button className="link myname" aria-label="改公司名稱" onClick={() => renameCompany(s)}>{s.name}<i aria-hidden="true">✎</i></button><small>{INDUSTRIES[s.industry].name}・{s.floors} 層樓・{used}／{room} 人</small></span><span className="px"><small>{s.status === 'listed' ? '公司市值' : '公司估值'}</small><Num label="市值明細" onClick={() => openWorth(s)}>{big(s.value)}</Num></span></div>
      <div className="flow" role="img" aria-label={`每小時營收 ${int(income)}，薪水 ${int(pay)}，淨賺 ${int(net)}`}><i className="pay" style={{ flexGrow: Math.min(1, pay / Math.max(1, income)) }} /><i className="net" style={{ flexGrow: Math.max(0, net) / Math.max(1, income) }} /></div>
      <dl className="trio"><div><dt>每小時營收</dt><dd><Num label="營收明細" onClick={() => openIncome(s)}>{int(income)}</Num></dd></div><div><dt><i className="key pay" />薪水</dt><dd className="minus"><Num label="薪水明細" onClick={() => openPay(s)}>−{int(pay)}</Num></dd></div><div><dt><i className="key net" />{net >= 0 ? '淨賺' : '倒賠'}</dt><dd><Num label="淨賺明細" onClick={() => openIncome(s)}>{net >= 0 ? '+' : '−'}{int(Math.abs(net))}</Num></dd></div></dl>
      <div className="vitals"><button onClick={() => openBrand(s)}><small>公司形象</small><b><span className={s.brand < 40 ? 'fail' : ''}>{Math.round(s.brand)}</span><em>{brandWord(s.brand)}</em></b><Bar v={s.brand} tone={s.brand >= 62 ? 'good' : s.brand >= 40 ? 'mid' : 'bad'} /></button><button onClick={() => openTired(s)}><small>員工疲勞</small><b><span className={s.tired > 65 ? 'fail' : ''}>{Math.round(s.tired)}</span><em>{s.tired > 70 ? '快撐不住' : s.tired > 45 ? '有點累' : '還不錯'}</em></b><Bar v={s.tired} tone={s.tired > 65 ? 'bad' : s.tired > 40 ? 'mid' : 'good'} /></button>{s.status === 'listed' && <button onClick={() => openTrust(s)}><small>市場信心</small><b><span className={s.trust < DOOM.safe ? 'fail' : ''}>{Math.round(s.trust)}</span><em>{s.warnUntil ? '下市警告' : s.trust < DOOM.warn ? '危險' : s.trust < DOOM.safe ? '偏低' : '穩定'}</em></b><Bar v={s.trust} tone={s.trust < DOOM.warn ? 'bad' : s.trust < DOOM.safe ? 'mid' : 'good'} /></button>}</div>
      <Drawer id="boosts" name="營收加成" now={<BoostSum s={s} />}><div className="factors"><Boosts name="加分" list={s.factors.filter((f) => f.pct > 0)} /><Boosts name="扣分" list={s.factors.filter((f) => f.pct < 0)} /><Pools s={s} /></div></Drawer>
      <div className={s.treasury < 0 ? 'fund debt' : 'fund'}><span>公司現金<small>每次收成存進七成，用來請人、升級、加蓋</small></span><b className="treasury"><Rolling value={Math.floor(s.treasury)} /></b></div>
      {s.due >= 1 && <p className="tip bad">欠繳罰款 {int(s.due)}。公司一有現金就會先扣掉。</p>}
    </section>
  );
}

/** 一次只給一個當下最有用的提示。 */
function Tips({ s, full }: { s: StudioView; full: boolean }) {
  const now = useStore((x) => x.now);
  if (s.moraleUntil > now) return <div className="tip bad"><b>剛減薪，士氣低落</b><Facts2 rows={[['營收', `−${Math.round((1 - CFG.payCutOutput) * 100)}%`], ['還有', span(s.moraleUntil - now)]]} /></div>;
  if (full && !s.buildUntil) return null;
  const next = s.status === 'listed' || s.wind || s.relistAt > now ? null : s.floors < CFG.ipoFloors ? `再蓋 ${CFG.ipoFloors - s.floors} 層樓就能上市` : '可以上市了！';
  return next && <p className="tip goal"><b>下一個目標</b>{next}<button className="link" onClick={() => set({ tab: 'expand' })}>{s.floors < CFG.ipoFloors ? '去加蓋' : '去上市'}</button></p>;
}

const BRIEF: Record<DeptId, string> = { sales: '帶進營收', rd: '放大營收', mkt: '提高公司評價', fin: '每小時少付薪水', hr: '請人升級更便宜' };
/** 這個部門現在幫了什麼忙。五個部門帶進的錢加起來，剛好是上面的每小時營收。 */
const effect = (s: StudioView, d: DeptId, morale: number) => {
  const money = earnings(s, s.cycle)[d] * morale, pc = (x: number) => `${Math.round(x * 100)}%`;
  const more = d === 'mkt' ? `公司評價 +${pc(marketBoost(s))}` : d === 'fin' ? `全公司薪水便宜 ${pc(finDiscount(s))}` : d === 'hr' ? `請人升級便宜 ${pc(hrDiscount(s))}` : '';
  return [money >= 1 || !more ? `每小時帶進 ${int(money)}` : '', more].filter(Boolean);
};

function Dept({ s, d }: { s: StudioView; d: DeptId }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), me = useStore((x) => x.me!), { cash } = me, morale = useStore((x) => (s.moraleUntil > x.now ? CFG.payCutOutput : 1));
  const box = useRef<HTMLLIElement>(null), seat = useStore((x) => x.seat), [here, setHere] = useState<number | null>(null);
  useEffect(() => { // 從人才資料跳過來：展開他的部門，捲到他那裡，框起來幾秒；大螢幕整個畫面會放大，捲多少要換算回來
    if (seat === null || !s.team.some((m) => m.pro === seat && talentById.get(m.id)!.dept === d)) return;
    setOpen(true); setHere(seat); set({ seat: null });
  }, [seat, s, d]);
  useEffect(() => {
    if (here === null) return;
    const go = setTimeout(() => { const el = box.current?.querySelector('.here'), page = el?.closest<HTMLElement>('.body'); if (!el || !page) return; const a = el.getBoundingClientRect(), b = page.getBoundingClientRect(); page.scrollBy({ top: ((a.top - b.top - (b.height - a.height) / 2.5) * page.offsetHeight) / b.height, behavior: calm() ? 'auto' : 'smooth' }); }, 340), off = setTimeout(() => setHere(null), 4000);
    return () => { clearTimeout(go); clearTimeout(off); };
  }, [here]);
  const { n, lv } = s.dept[d], cost = trainCost(s, d, s.size), stars = s.team.filter((m) => talentById.get(m.id)!.dept === d), size = n + stars.length;
  const next = useMemo(() => ({ ...s, dept: { ...s.dept, [d]: { ...s.dept[d], lv: lv + 1 } } }), [s, d, lv]), more = useMemo(() => studioRate(next, s.cycle) - studioRate(s, s.cycle), [next, s]);
  const upgrade = async () => {
    const gap = gapOf(s, cost);
    if (!await ask({ title: `${DEPTS[d].name}升到 ${lv + 1} 級？`, yes: `升級（${int(cost)}）`, lines: [
      { text: compare(s, next, d), tone: 'up' },
      ...(n ? [{ text: `一般員工薪水 ${wage(personPay(s, d))} → ${wage(personPay(next, d))}／時`, tone: 'down' as const }] : []),
      ...(cost > gap ? [{ text: `公司現金 −${int(cost - gap)}`, tone: 'down' as const }] : []),
      ...(gap ? [{ text: `個人現金 −${int(gap)}`, tone: 'down' as const }] : []),
    ] })) return;
    setBusy(true);
    if (await act('studio/train', { dept: d, own: gap > 0 })) report(`${DEPTS[d].name}升到 ${lv + 1} 級`, false, { list: [{ text: compare(s, get().me!.studio!, d), tone: 'up' }] });
    setBusy(false);
  };
  return (
    <li ref={box}>
      <button className="info" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={`badge ${d}`}><Icon name={d} /></span>
        <span><b>{DEPTS[d].name}</b><em>{lv} 級・{size ? `${size} 人` : '還沒有人'}</em>{(size || d === 'sales' ? effect(s, d, morale) : [BRIEF[d]]).map((x) => <small key={x}>{x}</small>)}</span>
        <span className="crew">{stars.slice(0, 3).map((m) => <TalentFace key={m.id} id={m.id} />)}{s.people.filter((p) => p.d === d).slice(0, Math.max(0, 3 - stars.length)).map((p) => <PersonFace key={p.id} companyId={s.id} id={p.id} />)}</span>
      </button>
      {size ? <button className="cta two" disabled={busy || s.treasury + cash < cost} onClick={() => void upgrade()}><small>升級</small>{int(cost)}{s.treasury + cash < cost ? <small>還差 {int(lackOf(me, cost - s.treasury))}</small> : more >= 1 && <small className="plus">+{int(more)}/時</small>}</button> : <button className="chip" onClick={() => openHire(d)}>請人</button>}
      {open && (
        <div className="more"><p>{DEPTS[d].about}。{size > 0 ? '點員工可以調職或請他離職。' : ''}</p>
          <DeptParts s={s} d={d} />
          <div className="deck mini">{stars.map((m) => <TalentCard key={m.pro} here={m.pro === here} id={m.id} star={m.star} onClick={() => { const p = get().me!.mates.find((x) => x.id === m.pro); if (p) set({ card: { pro: p.id } }); }} />)}{s.people.filter((p) => p.d === d).map((p) => <PersonCard key={p.id} companyId={s.id} id={p.id} d={d} onClick={() => set({ card: { person: p.id } })} />)}</div></div>
      )}
    </li>
  );
}

/** 工時：短期衝刺和長期養人之間的取捨。 */
function WorkHours({ s }: { s: StudioView }) {
  const set2 = async (h: Hours) => { if (await act('studio/hours', { hours: h })) report(`工時改成「${HOURS[h]!.name}」`); };
  return (
    <div className="card hourscard">
      <header><b>工時</b><small>疲勞 {Math.round(s.tired)}／100{s.tired > 70 ? '，大家快撐不住了' : s.tired > 45 ? '，有點累' : ''}</small></header>
      <div className="wages four">{HOURS.map((h, i) => { const k = i as Hours, e = overtime(k, s.tired), inner = <><b>{h.name}</b><small>{e ? `營收 ${e > 0 ? '+' : '−'}${Math.round(Math.abs(e) * 100)}%` : h.boost > 0 ? '太累，沒效果' : '沒有加減'}</small></>; return k === s.hours ? <span key={i} aria-current="true">{inner}</span> : <button key={i} onClick={() => void set2(k)}>{inner}</button>; })}</div>
      <Bar v={s.tired} tone={s.tired > 65 ? 'bad' : s.tired > 40 ? 'mid' : 'good'} mark={tiredGoal(s)} />
      <Points list={HOURS[s.hours]!.about.split('，')} />
      <div><b>疲勞超過 50</b><Points list={['加班越來越沒效果', '人才會想離職', '公司形象變差']} /></div>
    </div>
  );
}

function Wages({ s }: { s: StudioView }) {
  const now = useStore((x) => x.now), morale = s.moraleUntil > now ? CFG.payCutOutput : 1;
  const change = async (wage: Wage) => { if (await act('studio/wage', { wage })) report(wage > s.wage ? '全公司加薪，士氣大振' : '減薪了，士氣會低落 6 小時'); };
  return (
    <div className="card">
      <header><b>薪資水準</b><small>一般員工的薪水；越好，公司形象越好</small></header>
      <div className="wages">
        {WAGES.map((w, i) => {
          const pick = i as Wage, gain = <><b>{w.name}</b><small>{`淨賺 ${int(studioRate({ ...s, wage: pick }, s.cycle, morale))}／時`}</small></>;
          return pick === s.wage ? <span key={i} aria-current="true">{gain}</span> : <Confirm key={i} className="" onRun={() => void change(pick)} about={{ title: `薪資改成「${w.name}」？`, yes: pick < s.wage ? '減薪' : '加薪', danger: pick < s.wage, lines: [
            { text: `每小時薪水 ${int(payroll(s))} → ${int(payroll({ ...s, wage: pick }))}`, tone: pick > s.wage ? 'down' : 'up' },
            { text: `每小時淨賺 ${int(studioRate(s, s.cycle, morale))} → ${int(studioRate({ ...s, wage: pick }, s.cycle, 1))}`, tone: studioRate({ ...s, wage: pick }, s.cycle, 1) >= studioRate(s, s.cycle, morale) ? 'up' : 'down' },
            ...(pick < s.wage ? [{ text: `營收 −${Math.round((1 - CFG.payCutOutput) * 100)}%（士氣低落，6 小時）`, tone: 'down' as const }] : []),
          ] }}>{gain}</Confirm>;
        })}
      </div>
    </div>
  );
}

/** 公司和個人各拿到一半零頭時，零頭只算一次，加起來才會等於收成的總數。 */
const signed = (n: number) => `${n < 0 ? '−' : '+'}${int(Math.abs(n))}`;
/** 收成結果：錢最後去了哪裡，一行一項。貸款的分母＝已經還的＋還欠的（含利息），還清時兩邊剛好相等。 */
function harvestLines({ treasury, income, due, wind, loan }: Harvest) {
  const repaid = Math.floor(loan?.repaid ?? 0);
  return [
    { text: `公司現金 ${signed(Math.ceil(treasury - 0.5))}`, tone: treasury < 0 ? 'down' as const : 'up' as const },
    { text: `個人收入 ${signed(Math.round(income))}`, tone: 'up' as const },
    ...(loan ? [{ text: `貸款自動還款 ${int(repaid)}/${int(repaid + Math.ceil(loan.owed))} (+${int(loan.paid)})`, tone: 'up' as const }] : []),
    ...(due > 0 ? [{ text: `補繳罰款 −${int(due)}`, tone: 'down' as const }] : []),
    ...(wind > 0 ? [{ text: `還股東的錢 −${int(wind)}`, tone: 'down' as const }] : []),
  ];
}
function HarvestBar({ s }: { s: StudioView }) {
  const pending = useStore((x) => Math.floor(livePending(x))), now = useStore((x) => x.now), many = useStore((x) => x.me!.studios.length > 1), waiting = useStore((x) => x.me!.studios.some((k) => k.pending >= 1));
  const [busy, setBusy] = useState(false), [got, setGot] = useState<Harvest | null>(null), btn = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (!got) return; const t = setTimeout(() => setGot(null), 6000); return () => clearTimeout(t); }, [got]);
  const left = s.fullAt - now, fill = Math.min(1, Math.max(0, 1 - left / (CFG.offlineH * HOUR)));
  const collect = async () => {
    setBusy(true);
    const r = await act<Harvest>(many ? 'studio/collect-all' : 'studio/collect');
    if (r) {
      if (btn.current) { coins(btn.current, [...document.querySelectorAll<HTMLElement>('.treasury')].find((e) => e.getClientRects().length > 0) ?? null); coins(btn.current, document.getElementById('cash'), 7); }
      setGot(r.result);
    }
    setBusy(false);
  };
  return (
    <div className="harvest">
      <div><small>待收成</small><strong>{int(pending)}</strong>
        <div className="meter" role="meter" aria-label="離線累積時間" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fill * 100)}><i style={{ width: `${fill * 100}%` }} /></div>
        <small>{left > 0 ? `${span(left)}後滿` : '滿了，快收成'}</small></div>
      <button ref={btn} className={left > 0 ? 'cta big' : 'cta big call'} disabled={busy || (pending < 1 && !(many && waiting))} onClick={collect}>{many ? '全部收成' : '收成'}</button>
      <div role="status">{got && <button key={got.profit} className="got" aria-label="關閉收成結果" onClick={() => setGot(null)}><b>收成 {int(got.profit)}</b><Effects list={harvestLines(got)} /></button>}</div>
    </div>
  );
}
