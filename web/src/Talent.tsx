// 人才分頁：抽卡、員工名冊、收藏、每日任務與成就。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AwayView, DrawnCard, StudioView } from '../../shared/api.ts';
import { CFG, DEPTS, DEPT_IDS, headcount, moveCost, newStaffing, payroll, personPay, revenue, seats, talentPay, type DeptId } from '../../shared/economy.ts';
import { GOALS, TASK_BONUS, TASK_REWARD } from '../../shared/goals.ts';
import { GACHA, RARITY, TALENTS, personInfo, skillText, strongest, talentById, talentPower, type Member, type Rarity } from '../../shared/talents.ts';
import { calm, fireworks } from './effects.ts';
import { usePersonFace, useTalentFace } from './portrait.ts';
import { act, int, load, set, span, toast, useStore, wage } from './store.ts';
import { Confirm, Icon } from './ui.tsx';

const Stars = ({ n }: { n: number }) => <span className="stars" aria-label={`${n} 星`}>{'★'.repeat(n)}<i>{'★'.repeat(GACHA.maxStar - n)}</i></span>;

/** 卡片外框；一般員工是 N，人才依稀有度變色。 */
function Card({ rarity, face, name, sub, star, dim, badge, onClick, big }: { rarity: Rarity | 'N'; face: string | null; name: string; sub: string; star?: number; dim?: boolean; badge?: ReactNode; onClick?: () => void; big?: boolean }) {
  const inner = (
    <><span className="face">{face ? <img src={face} alt="" draggable={false} /> : <i>{name[0]}</i>}</span>
      <span className="rank">{rarity}</span>{badge && <span className="mark">{badge}</span>}
      <span className="plate"><b>{name}</b><small>{sub}</small>{star ? <Stars n={star} /> : null}</span></>
  );
  const cls = `card3 ${rarity}${dim ? ' dim' : ''}${big ? ' big' : ''}`;
  return onClick ? <button className={cls} onClick={onClick}>{inner}</button> : <div className={cls}>{inner}</div>;
}
export function TalentCard({ id, star, dim, badge, onClick, big }: { id: string; star: number; dim?: boolean; badge?: ReactNode; onClick?: () => void; big?: boolean }) {
  const t = talentById.get(id)!, face = useTalentFace(id);
  return <Card rarity={t.rarity} face={face} name={dim ? '？？？' : t.name} sub={DEPTS[t.dept].name} star={dim ? 0 : star} dim={dim} badge={badge} onClick={onClick} big={big} />;
}
export function PersonCard({ companyId, id, d, onClick, big }: { companyId: number; id: number; d: DeptId; onClick?: () => void; big?: boolean }) {
  return <Card rarity="N" face={usePersonFace(companyId, id)} name={personInfo(companyId, id).name} sub={DEPTS[d].name} onClick={onClick} big={big} />;
}

export function TalentTab() {
  const [view, setView] = useState<'staff' | 'album' | 'goals'>('staff');
  return (
    <div className="stack">
      <Recruit />
      <Tasks />
      <div className="seg">{([['staff', '員工'], ['album', '收藏'], ['goals', '成就']] as const).map(([k, l]) => <button key={k} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</div>
      {view === 'staff' ? <Staff /> : view === 'album' ? <Album /> : <Goals />}
    </div>
  );
}

function Recruit() {
  const n = useStore((s) => s.me!.resumes), pity = useStore((s) => s.me!.pity), price = useStore((s) => s.me!.studio?.resumePrice ?? null), funds = useStore((s) => s.me!.studio?.treasury ?? 0), hasStudio = useStore((s) => Boolean(s.me!.studio));
  const [busy, setBusy] = useState(false), [odds, setOdds] = useState(false);
  const draw = async (times: number) => {
    setBusy(true);
    const r = await act<DrawnCard[]>('talent/draw', { times });
    if (r) set({ drawn: r.result });
    setBusy(false);
  };
  return (
    <section className="recruit">
      <header><h2>挖角人才</h2><span className="resume">履歷 <b>{n}</b></span></header>
      <div className="draws"><button className="cta" disabled={busy || n < 1} onClick={() => void draw(1)}>抽一次<small>1 份履歷</small></button><button className="cta big" disabled={busy || n < 10} onClick={() => void draw(10)}>十連抽<small>10 份履歷</small></button></div>
      <p className="hint">再 {GACHA.srPity - pity.sr} 抽必得史詩以上，再 {GACHA.ssrPity - pity.ssr} 抽必得傳說。<button className="link" aria-expanded={odds} onClick={() => setOdds(!odds)}>機率</button></p>
      {odds && <p className="hint">{(['SSR', 'SR', 'R'] as const).map((r) => `${RARITY[r].name} ${Math.round(RARITY[r].rate * 100)}%`).join('、')}，同稀有度機會均等。重複抽到會升星；滿星後，傳說退 {RARITY.SSR.refund} 份履歷、史詩退 {RARITY.SR.refund} 份，稀有改發獎金給公司。</p>}
      {hasStudio && <div className="line"><small>{price === null ? '今天的履歷買完了，明天再來。' : `用公司資金買一份（每天 ${GACHA.buyPerDay} 份，越買越貴）`}</small>{price !== null && <button className="chip" disabled={busy || funds < price} onClick={() => void act('talent/buy')}>{int(price)}</button>}</div>}
    </section>
  );
}

function Tasks() {
  const t = useStore((s) => s.me!.tasks);
  return (
    <section className="card"><header><b>每日任務</b><small>{t.bonus ? '今天全部完成' : `每項 ${TASK_REWARD} 份履歷，全部完成再加 ${TASK_BONUS} 份`}</small></header>
      <ul className="tasks">{t.list.map((x) => <li key={x.text} className={x.now >= x.goal ? 'done' : ''}><span>{x.text}</span><span className="meter"><i style={{ width: `${(x.now / x.goal) * 100}%` }} /></span><b>{x.now >= x.goal ? '完成' : `${x.now}／${x.goal}`}</b></li>)}</ul>
    </section>
  );
}

function Staff() {
  const s = useStore((x) => x.me!.studio);
  if (!s) return <p className="hint">先開一間公司，才有員工。</p>;
  const order = [...s.people].sort((a, b) => DEPT_IDS.indexOf(a.d) - DEPT_IDS.indexOf(b.d) || a.id - b.id);
  return (
    <><p className="hint">座位 {headcount(s)}／{seats(s.floors)}。人才會占一個座位，能力比一般員工強。</p>
      <div className="deck">{s.team.map((m) => <TalentCard key={m.id} id={m.id} star={m.star} onClick={() => set({ card: { talent: m.id } })} />)}{order.map((p) => <PersonCard key={p.id} companyId={s.id} id={p.id} d={p.d} onClick={() => set({ card: { person: p.id } })} />)}</div></>
  );
}

function Album() {
  const mine = useStore((s) => s.me!.talents), team = useStore((s) => s.me!.studio?.team);
  const n = Object.keys(mine).length;
  return (
    <><p className="hint">收集到 {n}／{TALENTS.length} 位。人才跟著你走，公司倒閉也不會消失。</p>
      <div className="deck">{TALENTS.map((t) => <TalentCard key={t.id} id={t.id} star={mine[t.id] ?? 0} dim={!mine[t.id]} badge={team?.some((m) => m.id === t.id) ? '上班中' : undefined} onClick={() => set({ card: { talent: t.id } })} />)}</div></>
  );
}

function Goals() {
  const done = useStore((s) => s.me!.goals);
  return <><p className="hint">完成 {done.length}／{GOALS.length}，獎勵會自動發給你。</p><ul className="goals">{[...GOALS].sort((a, b) => Number(done.includes(b.id)) - Number(done.includes(a.id))).map((g) => <li key={g.id} className={done.includes(g.id) ? 'done' : ''}><span><b>{g.name}</b><small>{g.text}</small></span><em>{done.includes(g.id) ? '已領取' : `履歷 ×${g.reward}`}</em></li>)}</ul></>;
}

// ───────── 卡片詳情 ─────────

export function CardDetail() {
  const card = useStore((s) => s.card), s = useStore((x) => x.me?.studio ?? null), mine = useStore((x) => x.me?.talents), ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (card && !d.open) d.showModal(); if (!card && d.open) d.close(); }, [card]);
  const close = () => set({ card: null });
  return (
    <dialog ref={ref} className="detail" onClose={close} onClick={(e) => { if (e.target === ref.current) close(); }}>
      {card && 'talent' in card && mine && <TalentDetail id={card.talent} star={mine[card.talent] ?? 0} s={s} close={close} />}
      {card && 'person' in card && s && <PersonDetail id={card.person} s={s} close={close} />}
    </dialog>
  );
}

/** 這些人來上班之後，公司每小時的薪水和營收會差多少。 */
export function hiring(s: StudioView, joining: Member[], now: number) {
  const after = { ...s, team: [...s.team, ...joining] }, morale = s.moraleUntil > now ? CFG.payCutOutput : 1;
  return { after, pay: payroll(after) - payroll(s), gain: (revenue(after, s.cycle) - revenue(s, s.cycle)) * morale };
}
export const HiringNote = ({ pay, gain }: { pay: number; gain: number }) => <p className="deal">每小時薪水<b>{pay < 0 ? `少付 ${wage(-pay)}` : `多付 ${wage(pay)}`}</b>{gain >= 0.05 && <>，營收<b>多賺 {wage(gain)}</b></>}</p>;

function TalentDetail({ id, star, s, close }: { id: string; star: number; s: StudioView | null; close: () => void }) {
  const t = talentById.get(id)!, m = { id, star: Math.max(1, star) }, working = s?.team.some((x) => x.id === id), full = s ? headcount(s) >= seats(s.floors) : true, now = useStore((x) => x.now), plan = s && !working ? hiring(s, [m], now) : null, [busy, setBusy] = useState(false);
  const run = async (path: string, done: string) => { setBusy(true); if (await act(path, { talent: id })) { toast(done); close(); } setBusy(false); };
  return (
    <div className="inner">
      <TalentCard id={id} star={star} dim={!star} big />
      <div className="about">
        <h2>{star ? t.name : '還沒挖到的人才'}</h2><p className="hint">{RARITY[t.rarity].name}・{DEPTS[t.dept].name}{star ? `・${t.title}` : ''}</p>
        {star > 0 && <p className="quote">「{t.quote}」</p>}
        <dl className="tiles two"><div><dt>薪水</dt><dd>每小時 {wage(talentPay(plan?.after ?? s ?? newStaffing(), id))}</dd></div><div><dt>戰力</dt><dd>抵 {talentPower(m).toFixed(1)} 人</dd></div><div className="wide"><dt>專屬技能</dt><dd>{skillText(m)}</dd></div></dl>
        {star > 0 && plan && <HiringNote pay={plan.pay} gain={plan.gain} />}
        {star > 0 && star < GACHA.maxStar && <p className="hint">再抽到一次會升到 {star + 1} 星。</p>}
        {star > 0 && !s && <><p className="hint">要先有公司，他才能來上班。開公司免費。</p><button className="cta big" onClick={() => { close(); set({ tab: 'company', sheet: null, tall: true }); }}>去開公司</button></>}
        {star > 0 && s && (working ? <button className="cta" disabled={busy} onClick={() => void run('studio/recall', `${t.name}先回家等通知`)}>請他先回家</button> : <><button className="cta big" disabled={busy || full} onClick={() => void run('studio/assign', `${t.name}來上班了`)}>請來上班</button>{full && <p className="hint">座位滿了。先加蓋樓層，或請一名員工離職。</p>}</>)}
        <button className="link" onClick={close}>關閉</button>
      </div>
    </div>
  );
}

function PersonDetail({ id, s, close }: { id: number; s: StudioView; close: () => void }) {
  const p = s.people.find((x) => x.id === id), [busy, setBusy] = useState(false), cost = moveCost(s), poor = s.treasury < cost;
  if (!p) return <div className="inner"><p>他已經離職了。</p><button className="link" onClick={close}>關閉</button></div>;
  const { name, quirk } = personInfo(s.id, id);
  const run = async (path: string, body: object, done: string) => { setBusy(true); if (await act(path, { person: id, ...body })) toast(done); setBusy(false); };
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

// ───────── 翻牌 ─────────

export function DrawResult() {
  const studio = useStore((s) => s.me?.studio ?? null), mine = useStore((s) => s.me?.talents), now = useStore((s) => s.now), [busy, setBusy] = useState(false);
  const cards = useStore((s) => s.drawn), [open, setOpen] = useState(0), canvas = useRef<HTMLCanvasElement>(null), n = cards?.length ?? 0;
  useEffect(() => setOpen(calm() ? n : 0), [cards]);
  useEffect(() => {
    if (!cards || open >= n) return;
    const next = talentById.get(cards[open]!.id)!.rarity, wait = open === 0 ? 700 : next === 'SSR' ? 1100 : next === 'SR' ? 520 : 260;
    const t = setTimeout(() => { setOpen(open + 1); if (next === 'SSR' && canvas.current) fireworks(canvas.current, 3); }, wait);
    return () => clearTimeout(t);
  }, [cards, open]);
  if (!cards) return null;
  const all = open >= n, free = studio ? seats(studio.floors) - headcount(studio) : 0;
  // 這次抽到、而且還沒在公司上班的人
  const idle = [...new Set(cards.map((c) => c.id))].filter((id) => !studio?.team.some((m) => m.id === id));
  const joining = strongest(idle.map((id) => ({ id, star: mine?.[id] ?? 1 })), free), plan = studio ? hiring(studio, joining, now) : null, staffing = plan?.after ?? newStaffing();
  const join = async () => {
    setBusy(true);
    const r = await act<{ joined: string[]; waiting: number }>('studio/assign-many', { talents: idle });
    setBusy(false);
    if (!r) return;
    set({ drawn: null });
    toast(`${r.result.joined.length} 位人才來上班了${r.result.waiting ? `，還有 ${r.result.waiting} 位在等座位` : ''}`);
  };
  return (
    <div className="reveal drawn" role="dialog" aria-label="抽卡結果">
      <canvas ref={canvas} aria-hidden="true" />
      <div className="box">
        <div className={n === 1 ? 'fan one' : 'fan'}>{cards.map((c, i) => {
          const r = talentById.get(c.id)!.rarity;
          return <div key={i} className="slot"><div className={`flip ${i < open ? 'open' : ''} ${r}`}><div className="back"><Icon name="talent" /></div><div className="front">{i < open && <TalentCard id={c.id} star={c.star} badge={c.fresh ? '新' : c.refund ? `退 ${c.refund} 履歷` : c.bonus ? `獎金 ${int(c.bonus)}` : '升星'} />}</div></div><p className={i < open ? 'salary' : 'salary wait'}>薪水 <b>{wage(talentPay(staffing, c.id))}</b>/時</p></div>;
        })}</div>
        {!all ? <button className="cta big" onClick={() => setOpen(n)}>全部翻開</button> : !studio ? (
          <><p>開一間公司，他們就能來上班。開公司免費，薪水會自動從營收扣。</p><div className="pair"><button className="cta big" onClick={() => set({ drawn: null, tab: 'company', sheet: null, tall: true })}>去開公司</button><button className="cta big ghost" onClick={() => set({ drawn: null })}>先收下</button></div></>
        ) : idle.length === 0 || free < 1 ? (
          <><p>{idle.length === 0 ? '他們都已經在公司上班了。' : '公司座位滿了，先收進人才庫。加蓋樓層就有新座位。'}</p><button className="cta big" onClick={() => set({ drawn: null })}>收下</button></>
        ) : (
          <><p>{idle.length > free ? `公司剩 ${free} 個座位，會讓最強的 ${free} 位先上班。` : `公司還有 ${free} 個座位。`}</p>{plan && <HiringNote pay={plan.pay} gain={plan.gain} />}<div className="pair"><button className="cta big" disabled={busy} onClick={() => void join()}>請他們來上班</button><button className="cta big ghost" onClick={() => set({ drawn: null })}>先收下</button></div></>
        )}
      </div>
    </div>
  );
}

// ───────── 離線報告 ─────────

export function AwayReport() {
  const id = useStore((s) => s.me?.id ?? 0), [r, setR] = useState<AwayView | null>(null);
  useEffect(() => { if (id) void load<AwayView | null>('away').then(setR, () => {}); }, [id]);
  if (!r) return null;
  const diff = r.worthTo - r.worthFrom;
  return (
    <div className="reveal away" role="dialog" aria-label="離線報告">
      <div className="box">
        <small>你離開了 {span(r.ms)}</small>
        <strong className={diff >= 0 ? 'up' : 'down'}>{diff >= 0 ? '+' : '−'}{int(Math.abs(diff))}</strong>
        <p>淨資產從 {int(r.worthFrom)} 變成 {int(r.worthTo)}</p>
        <ul className="rows">
          {r.pending > 0 && <li><span>公司待收成{r.full && <small>已經滿了，停止累積</small>}</span><b>{int(r.pending)}</b></li>}
          {r.collected > 0 && <li><span>貓主任自動收成，你分到</span><b>{int(r.collected)}</b></li>}
          {r.dividend > 0 && <li><span>股票分紅</span><b>{int(r.dividend)}</b></li>}
          {r.lost.map((x) => <li key={x}><span>{x}倒閉，持股歸零</span></li>)}
        </ul>
        {r.news.length > 0 && <ul className="feed">{r.news.map((n) => <li key={n.id}><div><span>{n.text}</span></div></li>)}</ul>}
        <button className="cta big" onClick={() => setR(null)}>開工</button>
      </div>
    </div>
  );
}
