// 人才分頁：抽卡、員工名冊、收藏、每日任務與成就。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AwayView, DrawnCard, LeadView, MeView, StudioView } from '../../shared/api.ts';
import { POACH, copiesOf, signingFee } from '../../shared/arena.ts';
import { CFG, DEPTS, DEPT_IDS, headcount, moveCost, payroll, personPay, revenue, seats, talentPay, worthHiring, type DeptId } from '../../shared/economy.ts';
import { GOALS, TASK_BONUS, TASK_REWARD } from '../../shared/goals.ts';
import { GACHA, RARITY, TALENTS, personInfo, shared, skillText, talentById, talentPower, type Member, type Rarity } from '../../shared/talents.ts';
import { calm, fireworks } from './effects.ts';
import { ask, askAmount, tell } from './Modal.tsx';
import { usePersonFace, useTalentFace } from './portrait.ts';
import { act, get, int, load, set, span, toast, useStore, wage } from './store.ts';
import { openHire } from './Hire.tsx';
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
const mineNow = (me: MeView, id: string) => id in me.talents && !me.away.includes(id);
const workplace = (me: MeView, id: string) => me.studios.find((s) => s.team.some((m) => m.id === id)) ?? null;
const memberOf = (me: MeView, id: string): Member => ({ id, star: Math.max(1, me.talents[id] ?? 1), pay: me.pay[id] });

/** 出價挖角。 */
async function offer(l: LeadView, s: StudioView | null, star: number) {
  const firms = get().me!.studios, t = talentById.get(l.talent)!;
  if (!s) return void toast('先開一間公司，才能挖角', true);
  const next = Math.min(GACHA.maxStar, star + 1), most = Math.max(l.min, Math.floor(s.treasury / POACH.signing));
  const pay = await askAmount({
    title: `挖角${t.name}`, min: l.min, max: most, start: l.min, decimal: true, yes: '出價', quick: [['最低', l.min], ['兩倍', Math.ceil(l.pay * 2)], ['五倍', Math.ceil(l.pay * 5)]],
    text: <>他在{l.company ? `「${l.company}」` : '家待業'}{l.company && '上班'}，老闆是{l.boss}，薪水每小時 {wage(l.pay)}。{l.company ? '你要開更高的薪水，對方一天內可以加薪留人。' : '沒有人留他，出價就會來。'}</>,
    preview: (n) => n >= l.min && <>簽約金 <b>{int(signingFee(firms, l.talent, next, n))}</b>，公司現金有 {int(s.treasury)}。沒挖到會全額退還，再送你 {POACH.swap[t.rarity as 'SR' | 'SSR']} 份履歷。</>,
  });
  if (pay === null) return;
  const r = await act<{ state: 'won' | 'kept' | 'waiting'; pay: number }>('talent/bid', { at: s.id, talent: l.talent, from: l.from, pay });
  if (!r) return;
  if (r.result.state === 'won') await tell(`${t.name}是你的了！`, [{ text: `薪水每小時 ${wage(pay)}`, tone: 'up' }], { tone: 'gold' });
  else if (r.result.state === 'kept') await tell('對方立刻加薪留人', [{ text: `${l.boss}要多付薪水，每小時 ${wage(pay)}`, tone: 'up' }, { text: '簽約金退回，另外換成履歷', tone: 'up' }]);
  else await tell('出價送出了', [{ text: `${l.boss}有一天可以決定要不要加薪到 ${wage(pay)}`, tone: 'up' }], { text: '時間到沒回應，他就會來你的公司上班。' });
}
const drop = async (l: LeadView) => { const r = await act<{ refund: number }>('talent/drop', { talent: l.talent, from: l.from }); if (r) toast(`換成 ${r.result.refund} 份履歷`); };

/** 正在發生的挖角：別人挖你、你挖別人、還沒決定要不要挖的。 */
function Poaching() {
  const me = useStore((s) => s.me)!, now = useStore((s) => s.now), incoming = me.poaches.filter((p) => p.incoming), mine = me.poaches.filter((p) => !p.incoming);
  if (!me.poaches.length && !me.leads.length) return null;
  const answer = async (id: number, stay: boolean, name: string, pay: number, other: string) => { if (!stay && !await ask({ title: `讓${name}走？`, yes: '放手', danger: true, lines: [{ text: `${name}會跳槽到${other}那邊`, tone: 'down' }, { text: '你的星等會保留，另外補償你履歷', tone: 'up' }] })) return; if (await act('talent/answer', { id, stay })) toast(stay ? `${name}留下來了，薪水每小時 ${wage(pay)}` : `${name}跳槽了`); };
  return (
    <section className="card poaching"><header><b>挖角進行中</b></header>
      {incoming.map((p) => { const t = talentById.get(p.talent)!; return <div key={p.id} className="lead hot"><TalentCard id={p.talent} star={me.talents[p.talent] ?? 1} /><div><b>{p.other}要挖你的{t.name}</b><p>開每小時 <strong>{wage(p.pay)}</strong>，現在是 {wage(me.pay[p.talent] ?? RARITY[t.rarity].pay)}。剩 {span(p.until - now)}</p><div className="pair even"><button className="cta" onClick={() => void answer(p.id, true, t.name, p.pay, p.other)}>加薪留人</button><button className="cta ghost" onClick={() => void answer(p.id, false, t.name, p.pay, p.other)}>讓他走</button></div></div></div>; })}
      {me.leads.map((l) => { const t = talentById.get(l.talent)!; return <div key={`${l.talent}${l.from}`} className="lead"><TalentCard id={l.talent} star={me.talents[l.talent] ?? 1} /><div><b>可以挖角{t.name}</b><p>{l.boss}的人，薪水每小時 {wage(l.pay)}。剩 {span(l.until - now)}</p><div className="pair even"><button className="cta" onClick={() => void offer(l, me.studio, me.talents[l.talent] ?? 0)}>出價挖角</button><button className="cta ghost" onClick={() => void drop(l)}>換 {POACH.swap[t.rarity as 'SR' | 'SSR']} 份履歷</button></div></div></div>; })}
      {mine.map((p) => <p key={p.id} className="hint">你出價每小時 {wage(p.pay)} 挖{p.other}的{talentById.get(p.talent)!.name}，等對方回應，剩 {span(p.until - now)}</p>)}
    </section>
  );
}

export function TalentTab() {
  const [view, setView] = useState<'staff' | 'album' | 'goals'>('staff');
  return (
    <div className="stack">
      <Poaching />
      <Recruit />
      <Tasks />
      <div className="seg">{([['staff', '員工'], ['album', '收藏'], ['goals', '成就']] as const).map(([k, l]) => <button key={k} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</div>
      {view === 'staff' ? <Staff /> : view === 'album' ? <Album /> : <Goals />}
    </div>
  );
}

function Recruit() {
  const n = useStore((s) => s.me!.resumes), pity = useStore((s) => s.me!.pity), price = useStore((s) => s.me!.studio?.resumePrice ?? null), funds = useStore((s) => s.me!.studio?.treasury ?? 0), hasStudio = useStore((s) => Boolean(s.me!.studio)), players = useStore((s) => s.me!.players);
  const [busy, setBusy] = useState(false), [odds, setOdds] = useState(false);
  const draw = async (times: number) => {
    setBusy(true);
    const r = await act<DrawnCard[]>('talent/draw', { times });
    if (r) set({ drawn: r.result });
    setBusy(false);
  };
  return (
    <section className="recruit">
      <header><h2>抽人才</h2><span className="resume">履歷 <b>{n}</b></span></header>
      <div className="draws"><button className="cta" disabled={busy || n < 1} onClick={() => void draw(1)}>抽一次<small>1 份履歷</small></button><button className="cta big" disabled={busy || n < 10} onClick={() => void draw(10)}>十連抽<small>10 份履歷</small></button></div>
      <p className="hint">再 {GACHA.srPity - pity.sr} 抽必得史詩以上，再 {GACHA.ssrPity - pity.ssr} 抽必得傳說。<button className="link" aria-expanded={odds} onClick={() => setOdds(!odds)}>機率</button></p>
      <p className="hint">人才有特殊能力，一位抵好幾個員工，用履歷抽。{hasStudio && <>一般員工直接付錢就請得到：<button className="link" onClick={() => openHire()}>招募員工</button></>}</p>
      {odds && <p className="hint">{(['SSR', 'SR', 'R'] as const).map((r) => `${RARITY[r].name} ${Math.round(RARITY[r].rate * 100)}%`).join('、')}。史詩和傳說全城共用：傳說只有一位，史詩現在各 {copiesOf('SR', players)} 位。抽到史詩或傳說時，{POACH.busy * 100}% 的機率是別人的員工，可以出價挖角或換回履歷；其他時候直接加入。重複抽到會升星；滿星後，傳說退 {RARITY.SSR.refund} 份履歷、史詩退 {RARITY.SR.refund} 份，稀有改發獎金給公司。</p>}
      {hasStudio && <div className="line"><small>{price === null ? '今天的履歷買完了，明天再來。' : `用公司現金買一份（每天 ${GACHA.buyPerDay} 份，越買越貴）`}</small>{price !== null && <button className="chip" disabled={busy || funds < price} onClick={() => void act('talent/buy')}>{int(price)}</button>}</div>}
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
  const s = useStore((x) => x.me!.studio), guard = useStore((x) => x.me!.guard);
  if (!s) return <p className="hint">先開一間公司，才有員工。</p>;
  const order = [...s.people].sort((a, b) => DEPT_IDS.indexOf(a.d) - DEPT_IDS.indexOf(b.d) || a.id - b.id);
  return (
    <><p className="hint">「{s.name}」座位 {headcount(s)}／{seats(s.floors)}。人才會占一個座位，能力比一般員工強。</p>
      <label className="toggle"><input type="checkbox" checked={guard} onChange={(e) => void act('talent/guard', { on: e.target.checked })} />有人來挖角時自動加薪留人<small>最多加到他每小時幫你多賺的六成，超過就通知你決定</small></label>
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
  const me = useStore((x) => x.me)!, t = talentById.get(id)!, m = memberOf(me, id), here = mineNow(me, id), at = workplace(me, id), working = at !== null, locked = me.locks.includes(id), full = s ? headcount(s) >= seats(s.floors) : true, now = useStore((x) => x.now), plan = s && !working ? hiring(s, [m], now) : null, [busy, setBusy] = useState(false);
  const run = async (path: string, done: string, body = {}) => { setBusy(true); if (await act(path, { talent: id, ...body })) { toast(done); close(); } setBusy(false); };
  const letGo = async () => { if (await ask({ title: `讓${t.name}離開？`, danger: true, yes: '讓他走', lines: [{ text: '他會回到全城市場，別人可以抽到他', tone: 'down' }, { text: '你的星等會保留', tone: 'up' }] })) await run('talent/release', `${t.name}回到市場了`); };
  return (
    <div className="inner">
      <TalentCard id={id} star={star} dim={!star} big />
      <div className="about">
        <h2>{star ? t.name : '還沒挖到的人才'}</h2><p className="hint">{RARITY[t.rarity].name}・{DEPTS[t.dept].name}{star ? `・${t.title}` : ''}</p>
        {star > 0 && <p className="quote">「{t.quote}」</p>}
        <dl className="tiles two"><div><dt>薪水</dt><dd>每小時 {wage(talentPay(m))}</dd></div><div><dt>戰力</dt><dd>抵 {talentPower(m).toFixed(1)} 人</dd></div><div className="wide"><dt>專屬技能</dt><dd>{skillText(m)}</dd></div></dl>
        {star > 0 && here && plan && <HiringNote pay={plan.pay} gain={plan.gain} />}
        {star > 0 && star < GACHA.maxStar && <p className="hint">再抽到一次會升到 {star + 1} 星。</p>}
        {star > 0 && !here && <p className="tip">他現在不在你這裡，可能在別人的公司或市場上。再抽到或挖回來就能接著升星。</p>}
        {star > 0 && here && !s && <><p className="hint">要先有公司，他才能來上班。開公司免費。</p><button className="cta big" onClick={() => { close(); set({ tab: 'company', sheet: null, tall: true }); }}>去開公司</button></>}
        {star > 0 && here && s && (working ? <button className="cta" disabled={busy} onClick={() => void run('studio/recall', `${t.name}先回家等通知`, { at: at!.id })}>請他先回家{at !== s && `（在「${at!.name}」）`}</button> : <><button className="cta big" disabled={busy || full} onClick={() => void run('studio/assign', `${t.name}來上班了`)}>請來上班</button>{full && <p className="hint">座位滿了。先加蓋樓層，或請一名員工離職。</p>}</>)}
        {here && star > 0 && shared(id) && <div className="chips"><button className="chip" disabled={busy || (!locked && me.locks.length >= POACH.locks)} onClick={() => void act('talent/lock', { talent: id }).then((r) => r && toast(locked ? '解除鎖定' : `${t.name}鎖定了，沒人能挖`))}>{locked ? '解除鎖定' : `鎖定，不給挖（${me.locks.length}／${POACH.locks}）`}</button><button className="chip danger" disabled={busy} onClick={() => void letGo()}>讓他離開</button></div>}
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
  const all = open >= n, free = studio ? seats(studio.floors) - headcount(studio) : 0;
  // 這次抽到、而且還沒在公司上班的人
  const idle = me ? [...new Set(cards.filter((c) => !c.busy).map((c) => c.id))].filter((id) => mineNow(me, id) && !workplace(me, id)) : [], leads = me?.leads.filter((l) => cards.some((c) => typeof c.busy === 'object' && c.busy.talent === l.talent && c.busy.from === l.from)) ?? [];
  const joining = studio && me ? worthHiring(studio, idle.map((id) => memberOf(me, id)), free, studio.cycle) : [], plan = studio && joining.length ? hiring(studio, joining, now) : null;
  const join = async () => {
    setBusy(true);
    const r = await act<{ joined: string[] }>('studio/assign-many', { talents: joining.map((m) => m.id) });
    setBusy(false);
    if (!r) return;
    set({ drawn: null });
    toast(`${r.result.joined.length} 位人才來上班了`);
  };
  return (
    <div className="reveal drawn" role="dialog" aria-label="抽卡結果">
      <canvas ref={canvas} aria-hidden="true" />
      <div className="box">
        <div className={n === 1 ? 'fan one' : 'fan'}>{cards.map((c, i) => {
          const r = talentById.get(c.id)!.rarity;
          return <div key={i} className="slot"><div className={`flip ${i < open ? 'open' : ''} ${r}`}><div className="back"><Icon name="talent" /></div><div className="front">{i < open && <TalentCard id={c.id} star={c.star} badge={typeof c.busy === 'object' ? '別人的' : c.busy ? `換 ${c.refund} 履歷` : c.fresh ? '新' : c.refund ? `退 ${c.refund} 履歷` : c.bonus ? `獎金 ${int(c.bonus)}` : '升星'} />}</div></div><p className={i < open ? 'salary' : 'salary wait'}>薪水 <b>{wage(typeof c.busy === 'object' ? c.busy.pay : me ? talentPay(memberOf(me, c.id)) : 0)}</b>/時</p></div>;
        })}</div>
        {!all ? <button className="cta big" onClick={() => setOpen(n)}>全部翻開</button> : !studio ? (
          <><p>開一間公司，他們就能來上班。開公司免費，薪水會自動從營收扣。</p><div className="pair"><button className="cta big" onClick={() => set({ drawn: null, tab: 'company', sheet: null, tall: true })}>去開公司</button><button className="cta big ghost" onClick={() => set({ drawn: null })}>先收下</button></div></>
        ) : idle.length === 0 || free < 1 || !joining.length ? (
          <><p>{idle.length === 0 ? (leads.length ? '挖角機會保留一天，之後會自動換成履歷。' : '沒有新的人要上班。') : free < 1 ? '公司座位滿了，先收進人才庫。加蓋樓層就有新座位。' : '他們現在的薪水比幫你多賺的還高，先收下，等公司大一點再請。'}</p><button className="cta big" onClick={() => set({ drawn: null })}>收下</button></>
        ) : (
          <><p>{joining.length === idle.length ? `公司還有 ${free} 個座位。` : `先請最划算的 ${joining.length} 位，其他 ${idle.length - joining.length} 位收進人才庫，${free > joining.length ? '等公司大一點再請' : '有座位再請'}。`}</p>{plan && <HiringNote pay={plan.pay} gain={plan.gain} />}<div className="pair"><button className="cta big" disabled={busy} onClick={() => void join()}>請 {joining.length} 位來上班</button><button className="cta big ghost" onClick={() => set({ drawn: null })}>先收下</button></div></>
        )}
        {all && leads.length > 0 && <div className="leads">{leads.map((l) => <div key={`${l.talent}${l.from}`}><span><b>{talentById.get(l.talent)!.name}</b><small>{l.boss}的員工，薪水每小時 {wage(l.pay)}</small></span><button className="cta" onClick={() => void offer(l, studio, me!.talents[l.talent] ?? 0)}>挖角</button><button className="chip" onClick={() => void drop(l)}>換履歷</button></div>)}</div>}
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
