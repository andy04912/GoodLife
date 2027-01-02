// 人才分頁：人才池、我的人才、員工名冊、任務與成就。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AwayView, StudioView } from '../../shared/api.ts';
import { LEAVE } from '../../shared/career.ts';
import { CFG, DEPTS, DEPT_IDS, moveCost, payroll, personPay, revenue, teamWithout, type DeptId } from '../../shared/economy.ts';
import { GOALS, TASK_BONUS, TASK_REWARD } from '../../shared/goals.ts';
import { personInfo, talentById, type Member, type Rarity } from '../../shared/talents.ts';
import { pullToClose } from './gestures.ts';
import { report } from './Modal.tsx';
import { Effects, NewsText } from './News.tsx';
import { Todos } from './Decide.tsx';
import { Why, signed } from './Why.tsx';
import { Crew } from './Crew.tsx';
import { Stars } from './Emblem.tsx';
import { fund, gapOf } from './Hire.tsx';
import { PersonBonus, calmRow } from './Bonus.tsx';
import { Pool } from './Pool.tsx';
import { Foot, Sheet } from './Sheet.tsx';
import { Facts2 } from './Table.tsx';
import { usePersonFace, useTalentFace } from './portrait.ts';
import { ProDetail } from './Pro.tsx';
import { openSwapStaff } from './Swap.tsx';
import { act, int, load, set, span, useStore, wage, purse, lackOf } from './store.ts';
import { Confirm } from './ui.tsx';

/** 卡片外框；一般員工是 N，人才依稀有度變色。 */
function Card({ rarity, face, name, sub, star, dim, away, here, badge, onClick, big }: { rarity: Rarity | 'N'; face: string | null; name: string; sub: string; star?: number; dim?: boolean; away?: boolean; here?: boolean; badge?: ReactNode; onClick?: () => void; big?: boolean }) {
  const inner = (
    <><span className="face">{face ? <img src={face} alt="" draggable={false} /> : <i>{name[0]}</i>}</span>
      <span className="rank">{rarity}</span>{badge && <span className="mark">{badge}</span>}
      <span className="plate"><b>{name}</b><small>{sub}</small>{star ? <Stars n={star} /> : null}</span></>
  );
  const cls = `card3 ${rarity}${dim ? ' dim' : ''}${away ? ' gone' : ''}${here ? ' here' : ''}${big ? ' big' : ''}`;
  return onClick ? <button className={cls} onClick={onClick}>{inner}</button> : <div className={cls}>{inner}</div>;
}
export function TalentCard({ id, star, dim, away, here, badge, onClick, big }: { id: string; star: number; dim?: boolean; away?: boolean; here?: boolean; badge?: ReactNode; onClick?: () => void; big?: boolean }) {
  const t = talentById.get(id)!, face = useTalentFace(id);
  return <Card rarity={t.rarity} face={face} name={dim ? '？？？' : t.name} sub={DEPTS[t.dept].name} star={dim ? 0 : star} dim={dim} away={away} here={here} badge={badge} onClick={onClick} big={big} />;
}
export function PersonCard({ companyId, id, d, onClick, big }: { companyId: number; id: number; d: DeptId; onClick?: () => void; big?: boolean }) {
  return <Card rarity="N" face={usePersonFace(companyId, id)} name={personInfo(companyId, id).name} sub={DEPTS[d].name} onClick={onClick} big={big} />;
}

export function TalentTab() {
  const [view, setView] = useState<'pool' | 'mine' | 'goals'>('pool'), n = useStore((s) => s.me!.mates.length + (s.me!.studio?.people.length ?? 0));
  return (
    <div className="stack">
      <div className="seg">{([['pool', '人才池'], ['mine', `我的員工 ${n || ''}`], ['goals', '任務成就']] as const).map(([k, l]) => <button key={k} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</div>
      {view !== 'goals' && <Todos />}
      {view === 'pool' ? <Pool /> : view === 'mine' ? <Crew /> : <><Tasks /><Goals /></>}
    </div>
  );
}

function Tasks() {
  const t = useStore((s) => s.me!.tasks);
  return (
    <section className="card"><header><b>每日任務</b><small>{t.bonus && '今天全部完成'}</small></header>
      {!t.bonus && <Facts2 rows={[['完成一項', `${TASK_REWARD} 鑽`], ['全部完成再加', `${TASK_BONUS} 鑽`]]} />}
      <ul className="tasks">{t.list.map((x) => <li key={x.text} className={x.now >= x.goal ? 'done' : ''}><span>{x.text}</span><span className="meter"><i style={{ width: `${(x.now / x.goal) * 100}%` }} /></span><b>{x.now >= x.goal ? '完成' : `${x.now}／${x.goal}`}</b></li>)}</ul>
    </section>
  );
}

function Goals() {
  const done = useStore((s) => s.me!.goals);
  return <><p className="hint">完成 {done.length}／{GOALS.length}</p><ul className="goals">{[...GOALS].sort((a, b) => Number(done.includes(b.id)) - Number(done.includes(a.id))).map((g) => <li key={g.id} className={done.includes(g.id) ? 'done' : ''}><span><b>{g.name}</b><small>{g.text}</small></span><em>{done.includes(g.id) ? '已領取' : `${g.reward} 鑽`}</em></li>)}</ul></>;
}

// ───────── 卡片詳情 ─────────

export function CardDetail() {
  const card = useStore((s) => s.card), s = useStore((x) => x.me?.studio ?? null), ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (card && !d.open) d.showModal(); if (!card && d.open) d.close(); }, [card]);
  const close = () => set({ card: null });
  useEffect(() => pullToClose(ref.current!, close), []);
  return (
    <dialog ref={ref} tabIndex={-1} className="detail" onClose={close} onClick={(e) => { if (e.target === ref.current) close(); }}>
      {card && 'pro' in card && <ProDetail id={card.pro} close={close} />}
      {card && 'person' in card && s && <PersonDetail id={card.person} s={s} close={close} />}
    </dialog>
  );
}

/** 這些人來上班之後，公司每小時的薪水和營收會差多少。 */
export function hiring(s: StudioView, joining: Member[], now: number) {
  const after = { ...s, team: [...s.team, ...joining] }, morale = s.moraleUntil > now ? CFG.payCutOutput : 1;
  return { after, pay: payroll(after) - payroll(s), gain: (revenue(after, s.cycle) - revenue(s, s.cycle)) * morale };
}

/** 有這位人才在，公司每小時多賺多少，已經扣掉他的薪水。 */
export const netOf = (s: StudioView, m: Member, now: number) => { const x = hiring({ ...s, team: teamWithout(s.team, m.pro) }, [m], now); return x.gain - x.pay; };

/** 公司少了這位一般員工之後的樣子。 */
export const withoutPerson = (s: StudioView, id: number): StudioView => { const p = s.people.find((x) => x.id === id); return p ? { ...s, people: s.people.filter((x) => x !== p), dept: { ...s.dept, [p.d]: { ...s.dept[p.d], n: s.dept[p.d].n - 1 } } } : s; };
/** 公司每小時賺的錢，已經扣掉薪水；只用來比較換人前後。 */
export const earning = (s: StudioView, now: number) => revenue(s, s.cycle) * (s.moraleUntil > now ? CFG.payCutOutput : 1) - payroll(s);
/** 薪水比帶來的錢還高的人才。一位一位挑賠最多的，每請走一位就重新算，因為專長會互相影響。 */
export function losers(s: StudioView, now: number) {
  const out: Member[] = [];
  for (let left = s; ;) {
    const worst = left.team.map((m) => ({ m, v: netOf(left, m, now) })).reduce<{ m: Member; v: number } | null>((a, x) => (!a || x.v < a.v ? x : a), null);
    if (!worst || worst.v >= 0) return { out, net: earning(left, now) };
    out.push(worst.m);
    left = { ...left, team: teamWithout(left.team, worst.m.pro) };
  }
}
/** 一般員工每小時帶來多少，和人才的 netOf 同一個算法：有他和沒有他差多少，已經扣掉薪水。 */
export const netOfPerson = (s: StudioView, id: number, now: number) => earning(s, now) - earning(withoutPerson(s, id), now);

function PersonDetail({ id, s, close }: { id: number; s: StudioView; close: () => void }) {
  const p = s.people.find((x) => x.id === id), [busy, setBusy] = useState(false), me = useStore((k) => k.me!), cost = moveCost(s), gap = gapOf(s, cost), short = lackOf(me, gap), poor = short > 0, face = usePersonFace(s.id, id), now = useStore((k) => k.now); // gap：公司現金不夠的部分，用個人現金補；short：補了還是不夠
  if (!p) return <Sheet title="員工資料" close={close}><p className="says">他已經離職了。</p><Foot kind="one"><button className="cta big" onClick={close}>知道了</button></Foot></Sheet>;
  const { name, quirk } = personInfo(s.id, id), x = s.leaving.find((k) => k.id === id);
  const run = async (path: string, body: object, done: string) => { setBusy(true); const r = await act(path, { person: id, ...body }); setBusy(false); if (r) { close(); void report(done); } };
  const move = async (d: DeptId) => { const pay = await fund(s, cost, '調職費'); if (pay) void run('studio/move', { to: d, ...pay }, `${name}調到${DEPTS[d].name}`); };
  const bill = [...(cost > gap ? [{ text: `公司現金 −${int(cost - gap)}（資遣費）`, tone: 'down' as const }] : []), ...(gap ? [{ text: `個人現金 −${int(gap)}（${cost > gap ? '補差額' : '資遣費'}）`, tone: 'down' as const }] : [])];
  return (
    <Sheet title={name} close={close}><div className="prox">
      <header className="prohead"><span className="proface">{face ? <img src={face} alt="" /> : <i>{name[0]}</i>}</span><div><p className="protags"><i>一般員工</i><i>{DEPTS[p.d].name}</i></p><p className="proquote">{quirk}</p></div></header>
      <Facts2 rows={[['每小時帶來', signed(netOfPerson(s, id, now))], ['部門', DEPTS[p.d].name], ['薪水', `${wage(personPay(s, p.d) + (p.up ?? 0))}／時`], ['留人時加的薪水', p.up ? `+${wage(p.up)}／時` : null], ['戰力', '100'], ['狀態', x ? <i className={`lean l${x.level}`}>{LEAVE.names[x.level]}</i> : '正常'], ...calmRow(p.bonus, now)]} />
      <PersonBonus s={s} p={p} name={name} />
      {gap > 0 && <Facts2 rows={[['調職費、資遣費', int(cost)], ['公司現金', int(s.treasury)], ['個人現金', purse(me)], poor ? ['還差', <b className="fail">{int(short)}</b>] : ['用個人現金補', int(gap)]]} />}
      <section className="moveto"><h3>調到別的部門<small>調職費 {int(cost)}</small></h3><div>{DEPT_IDS.filter((d) => d !== p.d).map((d) => <button key={d} className="chip" disabled={busy || poor} onClick={() => void move(d)}>{DEPTS[d].name}</button>)}</div></section>
    </div>
      <Foot kind="proexit"><Confirm className="chip danger" about={{ title: `請${name}離職？`, text: '離職後就找不回來了。', yes: '請他離職', danger: true, lines: [...bill, { text: '空座位 +1', tone: 'up' }] }} disabled={busy || poor} onRun={() => void run('studio/fire', { own: gap > 0 }, `${name}離職了`)}>請他離職<small>{poor ? `還差 ${int(short)}` : `資遣費 ${int(cost)}`}</small></Confirm><button className="cta swapbtn" disabled={busy} onClick={() => void openSwapStaff(s, p)}>換人</button></Foot>
    </Sheet>
  );
}

// ───────── 離線報告 ─────────

export function AwayReport() {
  const id = useStore((s) => s.me?.id ?? 0), [r, setR] = useState<AwayView | null>(null);
  useEffect(() => { if (id) void load<AwayView | null>('away').then(setR, () => {}); }, [id]);
  useEffect(() => { if (!r) return; const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setR(null); }; addEventListener('keydown', key); return () => removeEventListener('keydown', key); }, [r]);
  if (!r) return null;
  const diff = r.worthTo - r.worthFrom;
  return (
    <div className="reveal away" role="dialog" aria-label="離線報告" onClick={(e) => { if (e.target === e.currentTarget) setR(null); }}>
      <div className="box"><Sheet title={`你離開了 ${span(r.ms)}`} close={() => setR(null)}>
        <strong>{signed(diff)}</strong>
        <Facts2 rows={[['離開前總資產', int(r.worthFrom)], ['現在總資產', int(r.worthTo)]]} />
        {r.why.length > 0 && <><h3>{diff >= 0 ? '增加明細' : '減少明細'}</h3><Why list={r.why} onStock={() => setR(null)} /></>}
        {r.pending > 0 && <p className="unpaid"><span>還沒入帳：公司待收成{r.full && '（已經滿了，停止累積）'}</span><b>{int(r.pending)}</b></p>}
        {r.lost.length > 0 && <ul className="mine">{r.lost.map((x) => <li key={x}>{x}倒閉，持股歸零</li>)}</ul>}
        {r.mine.length > 0 && <><h3>你不在的時候</h3><ul className="mine">{r.mine.slice(0, 4).map((l, i) => <li key={i}>{l.text}</li>)}</ul></>}
        {r.news.length > 0 && <><h3>城市大事</h3><ul className="feed">{r.news.map((n) => <li key={n.id}><div><span><NewsText n={n} /> <Effects of={n} /></span></div></li>)}</ul></>}
        <Foot kind="one"><button className="cta big" onClick={() => setR(null)}>開工</button></Foot>
      </Sheet></div>
    </div>
  );
}
