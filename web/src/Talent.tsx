// 人才分頁：抽卡、員工名冊、收藏、每日任務與成就。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AwayView, MeView, StudioView } from '../../shared/api.ts';
import { POACH } from '../../shared/arena.ts';
import { CFG, DEPTS, DEPT_IDS, headcount, moveCost, payroll, personPay, revenue, seats, talentPay, type DeptId } from '../../shared/economy.ts';
import { GOALS, TASK_BONUS, TASK_REWARD } from '../../shared/goals.ts';
import { GACHA, RARITY, TALENTS, personInfo, shared, skillText, talentById, talentPower, type Member, type Rarity } from '../../shared/talents.ts';
import { calm, fireworks } from './effects.ts';
import { ask, askAmount } from './Modal.tsx';
import { usePersonFace, useTalentFace } from './portrait.ts';
import { act, int, load, set, span, toast, useStore, wage } from './store.ts';
import { openHire } from './Hire.tsx';
import { Bar, MyTalents, TalentNet, goodLeads, signGood } from './Net.tsx';
import { CAREER, fairPay, loyaltyGoal, loyaltyWord } from '../../shared/career.ts';
import { Effects, NewsText } from './News.tsx';
import { Confirm, Icon } from './ui.tsx';

const Stars = ({ n }: { n: number }) => <span className="stars" aria-label={`${n} 星`}>{'★'.repeat(n)}<i>{'★'.repeat(GACHA.maxStar - n)}</i></span>;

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

/** 人才現在在不在自己手上、在哪間公司上班。 */
export const mineNow = (me: MeView, id: string) => id in me.talents && !me.away.includes(id);
export const workplace = (me: MeView, id: string) => me.studios.find((s) => s.team.some((m) => m.id === id)) ?? null;
export const memberOf = (me: MeView, id: string): Member => ({ id, star: Math.max(1, me.talents[id] ?? 1), pay: me.pay[id] });

export function TalentTab() {
  const [view, setView] = useState<'mine' | 'staff' | 'album' | 'goals'>('mine');
  return (
    <div className="stack">
      <TalentNet />
      <div className="seg">{([['mine', '我的人才'], ['staff', '員工'], ['album', '收藏'], ['goals', '任務成就']] as const).map(([k, l]) => <button key={k} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</div>
      {view === 'mine' ? <MyTalents /> : view === 'staff' ? <Staff /> : view === 'album' ? <Album /> : <><Tasks /><Goals /></>}
    </div>
  );
}

function Tasks() {
  const t = useStore((s) => s.me!.tasks);
  return (
    <section className="card"><header><b>每日任務</b><small>{t.bonus ? '今天全部完成' : `每項 ${TASK_REWARD} 張徵才券，全部完成再加 ${TASK_BONUS} 份`}</small></header>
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
      <div className="deck">{s.team.map((m) => <TalentCard key={m.id} id={m.id} star={m.star} onClick={() => set({ card: { talent: m.id } })} />)}{order.map((p) => <PersonCard key={p.id} companyId={s.id} id={p.id} d={p.d} onClick={() => set({ card: { person: p.id } })} />)}</div></>
  );
}

function Album() {
  const me = useStore((s) => s.me!), mine = me.talents, n = Object.keys(mine).length;
  return (
    <><p className="hint">收集到 {n}／{TALENTS.length} 位。星等永遠記在你這裡；史詩和傳說會被挖走，公司倒閉時也會回到市場。</p>
      <div className="deck">{TALENTS.map((t) => <TalentCard key={t.id} id={t.id} star={mine[t.id] ?? 0} dim={!mine[t.id]} away={Boolean(mine[t.id]) && !mineNow(me, t.id)} badge={!mine[t.id] ? undefined : !mineNow(me, t.id) ? '不在' : me.locks.includes(t.id) ? '鎖定' : workplace(me, t.id) ? '上班中' : undefined} onClick={() => set({ card: { talent: t.id } })} />)}</div></>
  );
}

function Goals() {
  const done = useStore((s) => s.me!.goals);
  return <><p className="hint">完成 {done.length}／{GOALS.length}，獎勵會自動發給你。</p><ul className="goals">{[...GOALS].sort((a, b) => Number(done.includes(b.id)) - Number(done.includes(a.id))).map((g) => <li key={g.id} className={done.includes(g.id) ? 'done' : ''}><span><b>{g.name}</b><small>{g.text}</small></span><em>{done.includes(g.id) ? '已領取' : `徵才券 ×${g.reward}`}</em></li>)}</ul></>;
}

// ───────── 卡片詳情 ─────────

export function CardDetail() {
  const card = useStore((s) => s.card), s = useStore((x) => x.me?.studio ?? null), mine = useStore((x) => x.me?.talents), ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (card && !d.open) { d.showModal(); d.scrollTop = 0; } if (!card && d.open) d.close(); }, [card]);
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
  const me = useStore((x) => x.me)!, t = talentById.get(id)!, m = memberOf(me, id), here = mineNow(me, id), bond = here ? me.bonds[id] ?? { loy: 60, until: 0 } : null, at = workplace(me, id), working = at !== null, locked = me.locks.includes(id), full = s ? headcount(s) >= seats(s.floors) : true, now = useStore((x) => x.now), plan = s && !working ? hiring(s, [m], now) : null, [busy, setBusy] = useState(false);
  const run = async (path: string, done: string, body = {}) => { setBusy(true); if (await act(path, { talent: id, ...body })) { toast(done); close(); } setBusy(false); };
  const letGo = async () => { if (await ask({ title: `讓${t.name}離開？`, danger: true, yes: '讓他走', lines: [{ text: '他會回到全城市場，別人可以抽到他', tone: 'down' }, { text: '你的星等會保留', tone: 'up' }] })) await run('talent/release', `${t.name}回到市場了`); };
  return (
    <div className="inner">
      <TalentCard id={id} star={star} dim={!star} big />
      <div className="about">
        <h2>{star ? t.name : '還沒合作過的人才'}</h2><p className="hint">{RARITY[t.rarity].name}・{DEPTS[t.dept].name}{star ? `・${t.title}` : ''}</p>
        {star > 0 && <p className="quote">「{t.quote}」</p>}
        <dl className="tiles two"><div><dt>薪水</dt><dd>每小時 {wage(talentPay(m))}</dd></div><div><dt>戰力</dt><dd>抵 {talentPower(m).toFixed(1)} 人</dd></div><div className="wide"><dt>專屬技能</dt><dd>{skillText(m)}</dd></div></dl>
        {bond && working && <Mood id={id} bond={bond} pay={talentPay(m)} at={at!} />}
        {star > 0 && here && plan && <HiringNote pay={plan.pay} gain={plan.gain} />}
        {star > 0 && star < GACHA.maxStar && <p className="hint">再抽到一次會升到 {star + 1} 星。</p>}
        {star > 0 && !here && <p className="tip">他現在不在你這裡，可能在別人的公司或市場上。再抽到他的履歷，或挖回來，就能接著升星。</p>}
        {star > 0 && here && !s && <><p className="hint">要先有公司，他才能來上班。開公司免費。</p><button className="cta big" onClick={() => { close(); set({ tab: 'company', sheet: null, tall: true }); }}>去開公司</button></>}
        {star > 0 && here && s && (working ? <button className="cta" disabled={busy} onClick={() => void run('studio/recall', `${t.name}先回家等通知`, { at: at!.id })}>請他先回家{at !== s && `（在「${at!.name}」）`}</button> : <><button className="cta big" disabled={busy || full} onClick={() => void run('studio/assign', `${t.name}來上班了`)}>請來上班</button>{full && <p className="hint">座位滿了。先加蓋樓層，或請一名員工離職。</p>}</>)}
        {here && star > 0 && shared(id) && <div className="chips"><button className="chip" disabled={busy || (!locked && me.locks.length >= POACH.locks)} onClick={() => void act('talent/lock', { talent: id }).then((r) => r && toast(locked ? '解除鎖定' : `${t.name}鎖定了，沒人能挖`))}>{locked ? '解除鎖定' : `鎖定，不給挖（${me.locks.length}／${POACH.locks}）`}</button><button className="chip danger" disabled={busy} onClick={() => void letGo()}>讓他離開</button></div>}
        <button className="link" onClick={close}>關閉</button>
      </div>
    </div>
  );
}

/** 他的心情：忠誠度、合約，以及能做什麼。 */
function Mood({ id, bond, pay, at }: { id: string; bond: { loy: number; until: number }; pay: number; at: StudioView }) {
  const now = useStore((x) => x.now), me = useStore((x) => x.me)!, fair = fairPay(at, id, me.talents[id] ?? 1), goal = loyaltyGoal(pay, fair, at.brand, at.tired), long = Math.round(pay * CAREER.longFee), name = talentById.get(id)!.name;
  const raise = async () => {
    const n = await askAmount({ title: `幫${name}加薪`, min: Math.ceil(pay * 10 + 1) / 10, max: Math.max(20, Math.round(pay * 5)), start: Math.max(Math.ceil(pay * 11) / 10, fair), decimal: true, yes: '加薪', quick: [['行情', fair], ['+20%', Math.ceil(pay * 12) / 10], ['兩倍', Math.ceil(pay * 2)]], text: <>現在每小時 {wage(pay)}，行情大約 {wage(fair)}。</>, preview: (x) => x > pay && <>忠誠度馬上 +{Math.round(Math.min(25, 50 * (x / pay - 1)))}，之後會慢慢到 {loyaltyGoal(x, fair, at.brand, at.tired)}</> });
    if (n && await act('talent/raise', { talent: id, pay: n })) toast(`${name}加薪到每小時 ${wage(n)}`);
  };
  return (
    <div className="mood"><p><b>忠誠 {Math.round(bond.loy)}</b>（{loyaltyWord(bond.loy)}）<small>照現在的待遇會慢慢變成 {goal}。{pay < fair * 0.8 ? '薪水比行情低。' : ''}{at.tired > 45 ? '他覺得很累。' : ''}</small></p>
      <Bar v={bond.loy} tone={bond.loy >= 55 ? 'good' : bond.loy >= CAREER.openAt ? 'mid' : 'bad'} mark={goal} />
      <p><small>{bond.until > now ? `合約剩 ${span(bond.until - now)}，別人只能強制收買` : '沒有合約，別人可以直接來挖'}</small></p>
      <div className="chips"><button className="chip" onClick={() => void raise()}>加薪</button><Confirm className="chip" disabled={bond.until - now > CAREER.longMs - 86_400_000 || bond.loy < CAREER.quitAt || at.treasury < long} about={{ title: `跟${name}簽長約？`, yes: '簽兩週', lines: [{ text: `公司現金 −${int(long)}（簽約獎金）`, tone: 'down' }, { text: '兩週內別人不能直接挖，忠誠度 +6', tone: 'up' }] }} onRun={() => void act('talent/renew', { talent: id, at: at.id }).then((r) => r && toast('簽好長約了'))}>簽長約 {int(long)}</Confirm></div></div>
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
  const me = useStore((s) => s.me), studio = me?.studio ?? null, now = useStore((s) => s.now), [busy, setBusy] = useState(false);
  const cards = useStore((s) => s.drawn), [open, setOpen] = useState(0), canvas = useRef<HTMLCanvasElement>(null), n = cards?.length ?? 0;
  useEffect(() => setOpen(calm() ? n : 0), [cards]);
  useEffect(() => {
    if (!cards || open >= n) return;
    const next = talentById.get(cards[open]!.id)!.rarity, wait = open === 0 ? 700 : next === 'SSR' ? 1100 : next === 'SR' ? 520 : 260;
    const t = setTimeout(() => { setOpen(open + 1); if (next === 'SSR' && canvas.current) fireworks(canvas.current, 3); }, wait);
    return () => clearTimeout(t);
  }, [cards, open]);
  if (!cards) return null;
  const all = open >= n, got = cards.filter((c) => c.kind === 'lead').length, good = me ? goodLeads(me, studio).filter((id) => cards.some((c) => c.id === id)) : [], plan = studio && me && good.length ? hiring(studio, me.leads.filter((l) => good.includes(l.talent)).map((l) => ({ id: l.talent, star: (me.talents[l.talent] ?? 0) + 1, pay: l.ask })), now) : null;
  const join = async () => { setBusy(true); if (await signGood(good)) set({ drawn: null }); setBusy(false); };
  const talk = () => set({ drawn: null, tab: 'talent', sheet: null, tall: true });
  return (
    <div className="reveal drawn" role="dialog" aria-label="抽卡結果">
      <canvas ref={canvas} aria-hidden="true" />
      <div className="box">
        <div className={n === 1 ? 'fan one' : 'fan'}>{cards.map((c, i) => {
          const r = talentById.get(c.id)!.rarity;
          return <div key={i} className="slot"><div className={`flip ${i < open ? 'open' : ''} ${r}`}><div className="back"><Icon name="talent" /></div><div className="front">{i < open && <TalentCard id={c.id} star={c.star} badge={c.kind === 'lead' ? (c.lead!.from ? '別人的' : '可以談') : c.refund ? `退 ${c.refund} 張券` : c.bonus ? `獎金 ${int(c.bonus)}` : '升星'} />}</div></div><p className={i < open ? 'salary' : 'salary wait'}>{c.kind === 'lead' ? <>{c.lead!.from ? '現在領' : '他要'} <b>{wage(c.lead!.from ? c.lead!.pay : c.lead!.ask)}</b>/時</> : c.kind === 'star' ? <b>升到 {c.star} 星</b> : '　'}</p></div>;
        })}</div>
        {!all ? <button className="cta big" onClick={() => setOpen(n)}>全部翻開</button> : !studio ? (
          <><p>先開一間公司，才能請他們來上班。開公司免費。</p><div className="pair"><button className="cta big" onClick={() => set({ drawn: null, tab: 'company', sheet: null, tall: true })}>去開公司</button><button className="cta big ghost" onClick={() => set({ drawn: null })}>先收下</button></div></>
        ) : good.length ? (
          <><p>照他們開的薪水，簽下最划算的 {good.length} 位。想殺價或挖角，可以自己談。</p>{plan && <HiringNote pay={plan.pay} gain={plan.gain} />}<div className="pair"><button className="cta big" disabled={busy} onClick={() => void join()}>請 {good.length} 位來上班</button><button className="cta big ghost" onClick={talk}>自己談</button></div></>
        ) : (
          <><p>{got ? (headcount(studio) >= seats(studio.floors) ? '公司座位滿了。履歷保留兩天，加蓋後再談。' : '拿到履歷了，去跟他們談條件。履歷保留兩天。') : '這次都是老面孔。'}</p><div className="pair"><button className="cta big" onClick={got ? talk : () => set({ drawn: null })}>{got ? '去談條件' : '收下'}</button></div></>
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
        {r.mine.length > 0 && <ul className="mine">{r.mine.slice(0, 3).map((l, i) => <li key={i} className={l.tone ?? ''}>{l.text}</li>)}</ul>}
        <ul className="rows">
          {r.pending > 0 && <li><span>公司待收成{r.full && <small>已經滿了，停止累積</small>}</span><b>{int(r.pending)}</b></li>}
          {r.collected > 0 && <li><span>自動收成，你分到</span><b>{int(r.collected)}</b></li>}
          {r.dividend > 0 && <li><span>股票分紅</span><b>{int(r.dividend)}</b></li>}
          {r.lost.map((x) => <li key={x}><span>{x}倒閉，持股歸零</span></li>)}
        </ul>
        {r.news.length > 0 && <ul className="feed">{r.news.map((n) => <li key={n.id}><div><span><NewsText n={n} /> <Effects of={n} /></span></div></li>)}</ul>}
        <button className="cta big" onClick={() => setR(null)}>開工</button>
      </div>
    </div>
  );
}
