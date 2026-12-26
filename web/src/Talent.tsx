// 人才分頁：人才池、我的人才、員工名冊、任務與成就。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AwayView, ProView, StudioView } from '../../shared/api.ts';
import { CAREER, CARES, fairPay, loyaltyGoal, loyaltyWord } from '../../shared/career.ts';
import { CFG, DEPTS, DEPT_IDS, headcount, moveCost, payroll, personPay, revenue, seats, type DeptId } from '../../shared/economy.ts';
import { GOALS, TASK_BONUS, TASK_REWARD } from '../../shared/goals.ts';
import { RARITY, STAR, personInfo, might, skillText, talentById, type Member, type Rarity } from '../../shared/talents.ts';
import { TalentFace } from './Emblem.tsx';
import { pullToClose } from './gestures.ts';
import { openHire } from './Hire.tsx';
import { ask, askAmount, report } from './Modal.tsx';
import { Effects, NewsText } from './News.tsx';
import { Bar, Brand, Moves, Pool, Status, Urgent, letGo } from './Pool.tsx';
import { usePersonFace, useTalentFace } from './portrait.ts';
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
      <Urgent />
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

/** 保護：別的公司動不了他；名額有限，要選最重要的人。 */
async function protect(p: ProView, name: string, used: number) {
  if (!p.lock && !await ask({ title: `保護${name}？`, yes: '保護他', text: `最多保護 ${CAREER.locks} 位，你已經用了 ${used} 位。隨時可以取消。`, lines: [{ text: '別的公司不能高薪挖角、強制收買或挑撥他', tone: 'up' }, { text: '他自己想離職時，保護沒有用', tone: 'down' }] })) return;
  if (await act('talent/lock', { id: p.id })) void report(p.lock ? `不再保護${name}了` : `${name}受到保護了`);
}
function ProDetail({ id, close }: { id: number; close: () => void }) {
  const me = useStore((x) => x.me)!, pool = useStore((x) => x.pool), s = me.studio, now = useStore((x) => x.now), p = me.mates.find((x) => x.id === id) ?? pool.find((x) => x.id === id), [busy, setBusy] = useState(false);
  if (!p) return <div className="inner"><p>他已經離開這座城市了。</p><button className="link" onClick={close}>關閉</button></div>;
  const t = talentById.get(p.talent)!, m: Member = { id: p.talent, star: p.star, pay: p.mine ? p.pay : Math.max(p.fair, p.min) }, at = me.studios.find((x) => x.id === p.companyId) ?? null, full = s ? headcount(s) >= seats(s.floors) : true;
  const run = async (path: string, done: string, body = {}) => { setBusy(true); if (await act(path, { id: p.id, ...body })) { report(done); close(); } setBusy(false); };
  return (
    <div className="inner">
      <TalentCard id={p.talent} star={p.star} big />
      <div className="about">
        <h2>{t.name}</h2><p className="hint">{RARITY[t.rarity].name}・{DEPTS[t.dept].name}・{t.title}</p><p className="nm"><Status p={p} /><small>最在意{CARES[p.care].name}</small></p>
        <p className="quote">「{t.quote}」</p>
        <dl className="tiles two"><div><dt>{p.mine ? '薪水' : '行情'}</dt><dd>每小時 {wage(p.mine ? p.pay : p.fair)}</dd></div><div><dt>戰力</dt><dd>{might(m)}<small>一般員工 100</small></dd></div><div className="wide"><dt>專屬技能</dt><dd>{skillText(m)}</dd></div></dl>
        {p.mine && at && <Mood p={p} at={at} />}
        {p.mine && !at && <p className="tip">在家待命，再 {span(p.idle - now)}沒班可上就會離開。</p>}
        {p.mine && s ? <div className="chips">{at !== s && <button className="chip" disabled={busy || full} onClick={() => void run('studio/assign', `${t.name}到「${s.name}」上班了`)}>{at ? `調到「${s.name}」` : '請來上班'}</button>}{at && <button className="chip" disabled={busy} onClick={() => void run('studio/bench', `${t.name}先回家待命`)}>請他先回家</button>}<button className="chip" disabled={busy || (!p.lock && me.mates.filter((x) => x.lock).length >= CAREER.locks)} onClick={() => void protect(p, t.name, me.mates.filter((x) => x.lock).length)}>{p.lock ? '取消保護' : '保護他'}</button><button className="chip danger" disabled={busy} onClick={() => void letGo(p).then((ok) => { if (ok) close(); })}>讓他離開</button></div> : <div className="does"><Moves p={p} /></div>}
        <button className="link" onClick={close}>關閉</button>
      </div>
    </div>
  );
}

/** 他的心情、合約與升星進度，以及能做什麼。 */
function Mood({ p, at }: { p: ProView; at: StudioView }) {
  const now = useStore((x) => x.now), own = p.own!, fair = fairPay(at, p.talent, p.star), goal = loyaltyGoal(p.pay, fair, at.brand, at.tired), long = Math.round(p.pay * CAREER.longFee), name = talentById.get(p.talent)!.name, next = CAREER.xp[p.star], from = CAREER.xp[p.star - 1] ?? 0;
  const raise = async () => {
    const pay = p.pay, n = await askAmount({ title: `幫${name}加薪`, min: Math.ceil(pay * 10 + 1) / 10, max: Math.max(20, Math.round(pay * 5)), start: Math.max(Math.ceil(pay * 11) / 10, fair), decimal: true, yes: '加薪', quick: [['行情', fair], ['+20%', Math.ceil(pay * 12) / 10], ['兩倍', Math.ceil(pay * 2)]], text: <>現在每小時 {wage(pay)}，行情大約 {wage(fair)}。</>, preview: (x) => x > pay && <>忠誠度馬上 +{Math.round(Math.min(25, 50 * (x / pay - 1)))}，之後會慢慢到 {loyaltyGoal(x, fair, at.brand, at.tired)}</> });
    if (n && await act('talent/raise', { id: p.id, pay: n })) report(`${name}加薪到每小時 ${wage(n)}`);
  };
  return (
    <div className="mood"><p><b>忠誠 {own.loy}</b>（{loyaltyWord(own.loy)}）<small>照現在的待遇會慢慢變成 {goal}。{p.pay < fair * 0.8 ? '薪水比行情低。' : ''}{at.tired > 45 ? '他覺得很累。' : ''}</small></p>
      <Bar v={own.loy} tone={own.loy >= 55 ? 'good' : own.loy >= CAREER.openAt ? 'mid' : 'bad'} mark={goal} />
      <p><small>{p.term > now ? `合約剩 ${span(p.term - now)}，別人只能強制收買` : '沒有合約，別人可以直接來挖'}</small></p>
      {next ? <><p><b>升到 {p.star + 1} 星</b><small>再上班 {span((next - own.xp) * 3_600_000)}。星等跟著他走，換公司也不會不見。</small></p><Bar v={((own.xp - from) / (next - from)) * 100} tone="good" /></> : <p><b>已經滿星了</b></p>}
      <div className="chips"><button className="chip" onClick={() => void raise()}>加薪</button>{next && <Confirm className="chip" disabled={own.studyAt > now || at.treasury < own.study} about={{ title: `送${name}去進修？`, yes: `付 ${int(own.study)}`, text: '一天一次。', lines: [{ text: `公司現金 −${int(own.study)}`, tone: 'down' }, { text: `經驗 +${CAREER.study.hours} 小時，忠誠度 +4`, tone: 'up' }] }} onRun={() => void act<{ up: boolean; star: number }>('talent/study', { id: p.id, at: at.id }).then((r) => r && report(r.result.up ? `${name}升到 ${r.result.star} 星了！` : '進修完成，離下一顆星更近了'))}>{own.studyAt > now ? `${span(own.studyAt - now)}後可進修` : `進修 ${int(own.study)}`}</Confirm>}
        <Confirm className="chip" disabled={p.term - now > CAREER.longMs - 86_400_000 || own.loy < CAREER.quitAt || at.treasury < long || Boolean(p.contest)} about={{ title: `跟${name}簽長約？`, yes: '簽兩週', lines: [{ text: `公司現金 −${int(long)}（簽約獎金）`, tone: 'down' }, { text: '兩週內別人不能直接挖，忠誠度 +6', tone: 'up' }] }} onRun={() => void act('talent/renew', { id: p.id, at: at.id }).then((r) => r && report('簽好長約了'))}>簽長約 {int(long)}</Confirm></div></div>
  );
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
