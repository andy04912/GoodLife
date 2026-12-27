// 人才分頁：人才池、我的人才、員工名冊、任務與成就。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AwayView, StudioView } from '../../shared/api.ts';
import { CAREER, loyaltyWord } from '../../shared/career.ts';
import { CFG, DEPTS, DEPT_IDS, headcount, moveCost, payroll, personPay, revenue, seats, type DeptId } from '../../shared/economy.ts';
import { GOALS, TASK_BONUS, TASK_REWARD } from '../../shared/goals.ts';
import { STAR, personInfo, talentById, type Member, type Rarity } from '../../shared/talents.ts';
import { TalentFace } from './Emblem.tsx';
import { pullToClose } from './gestures.ts';
import { openHire } from './Hire.tsx';
import { report } from './Modal.tsx';
import { Effects, NewsText } from './News.tsx';
import { Todos } from './Decide.tsx';
import { Why, signed } from './Why.tsx';
import { Bar, Brand, Pool } from './Pool.tsx';
import { usePersonFace, useTalentFace } from './portrait.ts';
import { ProDetail } from './Pro.tsx';
import { act, get, int, load, set, span, useStore, wage } from './store.ts';
import { Confirm } from './ui.tsx';

const Stars = ({ n }: { n: number }) => <span className="stars" aria-label={`${n} 星`}>{'★'.repeat(n)}<i>{'★'.repeat(STAR.max - n)}</i></span>;

/** 卡片外框；一般員工是 N，人才依稀有度變色。 */
function Card({ rarity, face, name, sub, star, dim, away, badge, onClick, big }: { rarity: Rarity | 'N'; face: string | null; name: string; sub: string; star?: number; dim?: boolean; away?: boolean; badge?: ReactNode; onClick?: () => void; big?: boolean }) {
  const inner = (
    <><span className="face">{face ? <img src={face} alt="" draggable={false} /> : <i>{name[0]}</i>}</span>
      <span className="rank">{rarity}</span>{badge && <span className="mark">{badge}</span>}
      <span className="plate"><b>{name}</b><small>{sub}</small>{star ? <Stars n={star} /> : null}</span></>
  );
  const cls = `card3 ${rarity}${dim ? ' dim' : ''}${away ? ' gone' : ''}${big ? ' big' : ''}`;
  return onClick ? <button className={cls} onClick={onClick}>{inner}</button> : <div className={cls}>{inner}</div>;
}
export function TalentCard({ id, star, dim, away, badge, onClick, big }: { id: string; star: number; dim?: boolean; away?: boolean; badge?: ReactNode; onClick?: () => void; big?: boolean }) {
  const t = talentById.get(id)!, face = useTalentFace(id);
  return <Card rarity={t.rarity} face={face} name={dim ? '？？？' : t.name} sub={DEPTS[t.dept].name} star={dim ? 0 : star} dim={dim} away={away} badge={badge} onClick={onClick} big={big} />;
}
export function PersonCard({ companyId, id, d, onClick, big }: { companyId: number; id: number; d: DeptId; onClick?: () => void; big?: boolean }) {
  return <Card rarity="N" face={usePersonFace(companyId, id)} name={personInfo(companyId, id).name} sub={DEPTS[d].name} onClick={onClick} big={big} />;
}

export function TalentTab() {
  const [view, setView] = useState<'pool' | 'mine' | 'staff' | 'goals'>('pool'), n = useStore((s) => s.me!.mates.length), s = useStore((x) => x.me!.studio);
  return (
    <div className="stack">
      <Todos />
      <div className="seg">{([['pool', '人才池'], ['mine', `我的人才 ${n || ''}`], ['staff', '員工'], ['goals', '任務成就']] as const).map(([k, l]) => <button key={k} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</div>
      {view === 'pool' ? <Pool /> : view === 'mine' ? <>{s && <Brand s={s} />}<Mates /></> : view === 'staff' ? <Staff /> : <><Tasks /><Goals /></>}
    </div>
  );
}

function Tasks() {
  const t = useStore((s) => s.me!.tasks);
  return (
    <section className="card"><header><b>每日任務</b><small>{t.bonus ? '今天全部完成' : `每項 ${TASK_REWARD} 鑽，全部完成再加 ${TASK_BONUS} 鑽`}</small></header>
      <ul className="tasks">{t.list.map((x) => <li key={x.text} className={x.now >= x.goal ? 'done' : ''}><span>{x.text}</span><span className="meter"><i style={{ width: `${(x.now / x.goal) * 100}%` }} /></span><b>{x.now >= x.goal ? '完成' : `${x.now}／${x.goal}`}</b></li>)}</ul>
    </section>
  );
}

function Staff() {
  const s = useStore((x) => x.me!.studio);
  if (!s) return <p className="hint">先開一間公司，才有員工。</p>;
  const order = [...s.people].sort((a, b) => DEPT_IDS.indexOf(a.d) - DEPT_IDS.indexOf(b.d) || a.id - b.id);
  return (
    <><p className="hint">「{s.name}」座位 {headcount(s)}／{seats(s.floors)}。<button className="link" onClick={() => openHire()}>招募一般員工</button></p>
      <div className="deck">{s.team.map((m) => <TalentCard key={m.id} id={m.id} star={m.star} onClick={() => { const p = get().me!.mates.find((x) => x.talent === m.id); if (p) set({ card: { pro: p.id } }); }} />)}{order.map((p) => <PersonCard key={p.id} companyId={s.id} id={p.id} d={p.d} onClick={() => set({ card: { person: p.id } })} />)}</div></>
  );
}

/** 我的人才：忠誠度、合約、升星進度。 */
function Mates() {
  const me = useStore((s) => s.me)!, now = useStore((s) => s.now), low = me.mates.filter((p) => p.company && p.fair > p.pay), more = low.reduce((n, p) => n + p.fair - p.pay, 0), rows = [...me.mates].sort((a, b) => Number(!a.company) - Number(!b.company) || a.own!.loy - b.own!.loy);
  if (!rows.length) return <p className="hint">還沒有人才。去人才池看看誰在找工作。</p>;
  return (
    <>
      <label className="toggle"><input type="checkbox" checked={me.guard} onChange={(e) => void act('talent/guard', { on: e.target.checked })} />有人來挖角或想離職時，自動加薪留人<small>最多加到他每小時幫你多賺的六成，超過就通知你決定</small></label>
      {low.length > 0 && <div className="line under"><small>{low.length} 位的薪水低於行情，會越來越想走</small><Confirm className="chip" about={{ title: '全部加到行情？', yes: '加薪', lines: [{ text: `${low.length} 位加薪，每小時多付 ${wage(more)}`, tone: 'down' }, { text: '忠誠度馬上提高，也比較不會離職', tone: 'up' }] }} onRun={() => void act<{ n: number }>('talent/raise-all').then((r) => r && report(`${r.result.n} 位加薪了`))}>全部加到行情</Confirm></div>}
      <ul className="mates">{rows.map((p) => { const own = p.own!; return <li key={p.id}><button onClick={() => set({ card: { pro: p.id } })}><TalentFace id={p.talent} /><span className="who2"><b>{talentById.get(p.talent)!.name}<i className="st">{'★'.repeat(p.star)}</i></b><small>{p.company ? `${wage(p.pay)}／時・${p.term > now ? `合約 ${Math.ceil((p.term - now) / 86_400_000)} 天` : '沒有合約'}` : `在家待命，再 ${span(p.idle - now)}會離開`}</small></span>{p.company && <span className="loy"><small>忠誠 {own.loy}・{loyaltyWord(own.loy)}</small><Bar v={own.loy} tone={own.loy >= 55 ? 'good' : own.loy >= CAREER.openAt ? 'mid' : 'bad'} /></span>}</button></li>; })}</ul>
    </>
  );
}

function Goals() {
  const done = useStore((s) => s.me!.goals);
  return <><p className="hint">完成 {done.length}／{GOALS.length}，獎勵會自動發給你。</p><ul className="goals">{[...GOALS].sort((a, b) => Number(done.includes(b.id)) - Number(done.includes(a.id))).map((g) => <li key={g.id} className={done.includes(g.id) ? 'done' : ''}><span><b>{g.name}</b><small>{g.text}</small></span><em>{done.includes(g.id) ? '已領取' : `${g.reward} 鑽`}</em></li>)}</ul></>;
}

// ───────── 卡片詳情 ─────────

export function CardDetail() {
  const card = useStore((s) => s.card), s = useStore((x) => x.me?.studio ?? null), ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (card && !d.open) { d.showModal(); d.scrollTop = 0; } if (!card && d.open) d.close(); }, [card]);
  const close = () => set({ card: null });
  useEffect(() => pullToClose(ref.current!, close), []);
  return (
    <dialog ref={ref} className="detail" onClose={close} onClick={(e) => { if (e.target === ref.current) close(); }}>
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

function PersonDetail({ id, s, close }: { id: number; s: StudioView; close: () => void }) {
  const p = s.people.find((x) => x.id === id), [busy, setBusy] = useState(false), cost = moveCost(s), poor = s.treasury < cost;
  if (!p) return <div className="inner"><p>他已經離職了。</p><button className="link" onClick={close}>關閉</button></div>;
  const { name, quirk } = personInfo(s.id, id);
  const run = async (path: string, body: object, done: string) => { setBusy(true); if (await act(path, { person: id, ...body })) report(done); setBusy(false); };
  return (
    <div className="inner">
      <PersonCard companyId={s.id} id={id} d={p.d} big />
      <div className="about">
        <h2>{name}</h2><p className="hint">{DEPTS[p.d].name}・一般員工</p><p className="quote">{quirk}。</p>
        <p>薪水每小時 <b>{wage(personPay(s, p.d))}</b></p>
        <p>調去別的部門（{int(cost)}）</p>
        <div className="chips">{DEPT_IDS.filter((d) => d !== p.d).map((d) => <button key={d} className="chip" disabled={busy || poor} onClick={() => void run('studio/move', { to: d }, `${name}調到${DEPTS[d].name}`)}>{DEPTS[d].name}</button>)}</div>
        <Confirm className="chip danger" about={{ title: `請${name}離職？`, text: '離職後就找不回來了。', yes: '請他離職', danger: true, lines: [{ text: `公司付資遣費 ${int(cost)}`, tone: 'down' }, { text: '空出一個座位', tone: 'up' }] }} disabled={busy || poor} onRun={() => void run('studio/fire', {}, `${name}離職了`).then(close)}>請他離職，空出座位（{int(cost)}）</Confirm>
        <button className="link" onClick={close}>關閉</button>
      </div>
    </div>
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
      <div className="box">
        <small>你離開了 {span(r.ms)}</small>
        <strong>{signed(diff)}</strong>
        <p>總資產從 {int(r.worthFrom)} 變成 {int(r.worthTo)}</p>
        {r.why.length > 0 && <><h3>{diff >= 0 ? '為什麼變多' : '為什麼變少'}</h3><Why list={r.why} onStock={() => setR(null)} /></>}
        {r.pending > 0 && <p className="unpaid"><span>還沒入帳：公司待收成{r.full && '（已經滿了，停止累積）'}</span><b>{int(r.pending)}</b></p>}
        {r.lost.length > 0 && <ul className="mine">{r.lost.map((x) => <li key={x}>{x}倒閉，持股歸零</li>)}</ul>}
        {r.mine.length > 0 && <><h3>你不在的時候</h3><ul className="mine">{r.mine.slice(0, 4).map((l, i) => <li key={i}>{l.text}</li>)}</ul></>}
        {r.news.length > 0 && <><h3>城市大事</h3><ul className="feed">{r.news.map((n) => <li key={n.id}><div><span><NewsText n={n} /> <Effects of={n} /></span></div></li>)}</ul></>}
        <div className="endbar"><button className="cta big" onClick={() => setR(null)}>開工</button></div>
      </div>
    </div>
  );
}
