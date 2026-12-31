// 人才池：每一位人才現在在哪裡、什麼狀態，以及談薪水、公開搶人、挖角、強制收買、挑撥。
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Effect, ProView, StudioView } from '../../shared/api.ts';
import { CAREER, CARES, DOG_SCORE, brandGoal, brandParts, brandWord, dealChance, loyaltyWord, mostOf, offerParts, payToBeat, signingOf, walkRate, wantsMet, wantsOf, type Want } from '../../shared/career.ts';
import { DEPTS, DEPT_IDS, headcount, seats, type DeptId } from '../../shared/economy.ts';
import { RARITY, SKILL_CAP, skillNum, skillRaw, skillValue, talentById, type Member, type SkillKind } from '../../shared/talents.ts';
import { ask, openModal, tell, report } from './Modal.tsx';
import { NumField } from './NumField.tsx';
import { Foot } from './Sheet.tsx';
import { Stars, TalentFace } from './Emblem.tsx';
import { Facts2, Points } from './Table.tsx';
import { TalentCard, netOf } from './Talent.tsx';
import { signed } from './Why.tsx';
import { act, get, goTab, int, load, set, span, useStore, wage } from './store.ts';
import { Confirm } from './ui.tsx';

const nameOf = (p: ProView) => talentById.get(p.talent)!.name;
/** 他來我公司之後的樣子。 */
export const asMember = (p: ProView, pay = p.ask): Member => ({ id: p.talent, star: p.star, pay, pro: p.id });
/** 我現在有幾位一樣的人才，所有公司和在家等的都算。 */
export const useHave = (talent: string) => useStore((x) => x.me?.mates.filter((k) => k.talent === talent).length ?? 0);
const Have = ({ p }: { p: ProView }) => { const n = useHave(p.talent); return n > 0 && !p.mine ? <i className="have">已有 {n}／{CAREER.same} 位</i> : null; };
/** 人才池資料；自己的狀態變了或每 10 秒重抓一次。 */
export function usePool() {
  const me = useStore((s) => s.me), pool = useStore((s) => s.pool);
  useEffect(() => {
    let on = true;
    const pull = () => void load<ProView[]>('pool').then((x) => { if (on) set({ pool: x }); }, () => {});
    pull();
    const t = setInterval(pull, 10_000);
    return () => { on = false; clearInterval(t); };
  }, [me]);
  return pool;
}

// ───────── 狀態 ─────────

export const STATUS: Record<ProView['status'], { name: string }> = { hunt: { name: '找工作中' }, open: { name: '想跳槽' }, quit: { name: '提離職中' }, bid: { name: '搶人中' }, bound: { name: '穩定在職' }, rest: { name: '休息中' } };
export const Status = ({ p }: { p: ProView }) => <i className={`status ${p.status}`}>{p.idle ? '在家待命' : STATUS[p.status].name}</i>;
/** 他現在的狀況，一行一項；狀態已經寫在名字下面，能做的事看按鈕。 */
export function stateRows(p: ProView, now: number): [string, ReactNode][] {
  const k = p.contest;
  return [
    ['現在的公司', p.company], ['老闆', p.boss], ['現在的薪水', (p.company || p.boss) && !p.mine ? `${wage(p.pay)}／時` : null], ['滿不滿意公司', (p.company || p.boss) && !p.mine ? (p.happy ? '滿意' : '不滿意') : null], ['合約', (p.company || p.boss) && !p.mine ? (p.term > now ? `剩 ${span(p.term - now)}` : '沒有合約') : null],
    ['幾家在搶', k && k.offers.length ? `${k.offers.length} 家` : null], ['決定時間', k ? `剩 ${span(k.until - now)}` : null], ['等你回覆', p.walk ? `剩 ${span(p.walk - now)}` : null], ['休息', p.status === 'rest' ? `剩 ${span(p.rest - now)}` : null],
  ];
}
/** 專長的短寫法，表格放得下。 */
const SHORT: Record<SkillKind, [string, string]> = { revenue: ['全公司營收', '+'], train: ['升級費用', '−'], hire: ['招募費用', '−'], market: ['公司評價', '+'], luck: ['抉擇成功率', '+'], build: ['加蓋時間', '−'], pay: ['全公司薪水', '−'], auto: ['自動收成', ''], tired: ['員工疲勞', '−'], brand: ['公司形象', '+'], loyal: ['人才忠誠', '+'], teach: ['其他人才升星快', ' '], calm: ['被挑撥效果', '−'], trust: ['市場信心受的傷害', '−'], branch: ['分公司營收', '+'], group: ['集團營收', '+'], divi: ['股票分紅', '+'], borrow: ['做空借股費', '−'] };
export const skillShort = (m: Member) => { const { kind } = talentById.get(m.id)!.skill, v = skillValue(m), [name, sign] = SHORT[kind]; return kind === 'auto' ? name : `${name} ${sign.trim()}${skillNum(kind, v)}`; };

/** 這間公司的這項專長已經加到上限了：寫出上限是多少；還沒到就是 null。 */
export const capText = (team: Member[], id: string) => { const { kind } = talentById.get(id)!.skill, max = SKILL_CAP[kind], [name, sign] = SHORT[kind]; return skillRaw(team, kind) < max - 1e-9 ? null : kind === 'auto' ? `每次多收 ${max * 10}%` : `${name} ${sign.trim()}${skillNum(kind, max)}`; };
/** 要先有集團或分公司才有用的專長，現在還沒有的話寫出差什麼。 */
export const skillNeed = (id: string, me: { studios: unknown[]; group: unknown }) => { const { kind } = talentById.get(id)!.skill; return kind === 'group' && !me.group ? '成立集團後才有用' : kind === 'branch' && me.studios.length < 2 ? '開第二間公司後才有用' : null; };

// ───────── 動作 ─────────

const welcome = (p: ProView, pay: number) => report(`${nameOf(p)}簽約了！`, false, { face: <TalentCard id={p.talent} star={p.star} />, text: `「${talentById.get(p.talent)!.quote}」`, list: [{ text: `薪水每小時 ${wage(pay)}`, tone: 'up' }, get().me!.mates.find((x) => x.id === p.id)?.company ? { text: '已經到公司報到', tone: 'up' } : { text: '公司座位滿了，他只在家等你一天', tone: 'down' }] });
/** 照他開的價簽約；成功回傳 true。 */
export const signAt = async (p: ProView) => { const r = await act('talent/sign', { id: p.id, pay: p.ask }); if (r) { set({ card: null }); void welcome(p, p.ask); } return r !== null; };
export const haggle = (p: ProView, s: StudioView) => void openModal({ title: '談薪水', body: (close) => <Haggle p={p} s={s} close={close} /> });
/** 請他來之後，扣掉薪水每小時還多賺多少。 */
export const gainOf = (p: ProView, s: StudioView, now: number, pay: number) => netOf(s, asMember(p, pay), now);

function Haggle({ p, s, close }: { p: ProView; s: StudioView; close: (ok: boolean) => void }) {
  const [raw, setRaw] = useState(String(Math.round(p.ask * 8.5) / 10)), least = Math.ceil(p.ask * CAREER.haggle * 10 - 1e-6) / 10, [busy, setBusy] = useState(false), [left, setLeft] = useState(p.left), [said, setSaid] = useState(''), pay = Number(raw), fits = pay >= least && pay <= p.ask, chance = dealChance(pay, p.ask, s.brand);
  const go = async () => {
    setBusy(true);
    const r = await act<{ state: 'signed' | 'refused' | 'gone'; left: number }>('talent/sign', { id: p.id, pay });
    setBusy(false);
    if (!r) return close(false);
    if (r.result.state === 'signed') { close(true); set({ card: null }); void welcome(p, pay); } else if (r.result.state === 'gone') { close(false); void tell('談判破局', [{ text: `${nameOf(p)}不想再跟你談了`, tone: 'down' }], { text: '等他換過工作，才會再考慮你。' }); } else { setLeft(r.result.left); setSaid(['「這個數字，我很難跟家裡交代。」', '「隔壁公司開得比較高喔。」', '「再加一點，我明天就來上班。」'][r.result.left % 3]!); }
  };
  return (
    <div className="haggle">
      <TalentCard id={p.talent} star={p.star} />
      <div><p className="quote">{said || `「我的行情是每小時 ${wage(p.ask)}。」`}</p>
        <p className="odds">成功率 <b>{fits ? `${Math.round(chance * 100)}%` : '－'}</b></p></div>
      <NumField label="開價" unit="／時" note={`${wage(least)}～${wage(p.ask)}`} min={least} max={p.ask} decimals={1} value={raw} onChange={setRaw} quick={[90, 80, 70].map((x) => [`${x}%`, Math.round((p.ask * x) / 10) / 10] as const)} />
      <Facts2 rows={[['占他要的薪水', fits && `${Math.round((pay / p.ask) * 100)}%`], ['還能談', `${left} 次`], ['全部失敗', '他不再跟你談'], ['殺越低', '來了之後越不忠心']]} />
      <Foot><button className="cta big ghost" onClick={() => close(false)}>先不談</button><button className="cta big" disabled={busy || !fits} onClick={() => void go()}>就這個價</button></Foot>
    </div>
  );
}

/** 視窗最上面先介紹他是誰：臉、稀有度、部門、專長，來了對你有什麼好處。 */
export function Who({ p }: { p: ProView }) {
  const s = useStore((x) => x.me?.studio ?? null), now = useStore((x) => x.now), t = talentById.get(p.talent)!, pay = p.mine ? p.pay : p.direct ? p.ask : Math.max(p.fair, p.min), have = useHave(p.talent), firm = useStore((x) => x.me?.studios.find((k) => k.id === p.companyId) ?? x.me?.studio ?? null); // 自己的人：算他在上班的那間；還沒上班就算現在這間
  return (
    <div className={`whois ${t.rarity}${p.mine ? ' own' : ''}`}><TalentFace id={p.talent} /><div><p><b>{t.name}</b><i className={`rar ${t.rarity}`}>{RARITY[t.rarity].name}</i></p><Stars n={p.star} />
      <Facts2 rows={[['每小時帶來', firm && p.mine ? signed(netOf(firm, asMember(p, p.pay), now)) : null], ['部門', DEPTS[t.dept].name], ['專長', skillShort({ id: p.talent, star: p.star })], [p.mine ? '現在薪水' : p.direct ? '他要' : '行情', `${wage(pay)}／時`], ['每小時多賺', s && !p.mine ? signed(gainOf(p, s, now, pay)) : null], ['你已經有', have > 0 && !p.mine ? `${have}／${CAREER.same} 位` : null]]} /></div></div>
  );
}
const listing = (s: StudioView) => ({ floors: s.floors, brand: s.brand, tired: s.tired, listed: s.status === 'listed' });
/** 他挑公司的條件：一條一條打勾，沒達到的寫出差在哪、怎麼補。 */
const Wants = ({ list }: { list: Want[] }) => (
  <ul className="wants">{list.map((w) => <li key={w.key} className={w.ok ? 'ok' : 'no'}><i aria-label={w.ok ? '達到' : '沒達到'}>{w.ok ? '✓' : '✗'}</i><span><b>{w.text}</b>{!w.ok && <small>{w.how}</small>}</span><em>{w.ok ? '' : '現在 '}{w.now}</em></li>)}</ul>
);

/** 開價搶他的算式：清單和出價視窗共用，才不會兩邊數字不一樣。old：已經付的簽約金，加價時會退回來。 */
function bidOf(p: ProView, s: StudioView, dog: number) {
  const mine = p.contest?.offers.find((o) => o.mine) ?? null, hired = p.status !== 'hunt' && p.contest?.why !== 'hunt', extra = Math.round(dog * DOG_SCORE), fair = Math.max(0.1, p.fair);
  const rivals = [...(p.contest?.offers ?? []).filter((o) => !o.mine).map((o) => ({ name: o.name, score: o.score })), ...(hired && p.contest?.why !== 'quit' && p.stay !== null ? [{ name: `${p.company ?? '他的公司'}（現在的公司）`, score: p.stay }] : [])];
  const low = Math.ceil(Math.max(p.min, mine?.pay ? mine.pay + 0.1 : 0) * 10 - 1e-6) / 10, beat = rivals.length ? payToBeat(p.talent, fair, s.brand, s.tired, extra, Math.max(...rivals.map((x) => x.score))) : 0, start = Math.max(low, mine ? 0 : p.fair, beat ?? 0);
  const fee = (pay: number) => signingOf(p.talent, pay, hired ? p.worth : 0), score = (pay: number) => { const x = offerParts(p.talent, pay / fair, s.brand, s.tired); return x.pay.got + x.brand.got + x.rest.got + extra; };
  return { mine, hired, rivals, low, beat, start, top: Math.ceil(Math.max(low * 1.5, p.fair * 1.8, start) * 10 - 1e-6) / 10, fee, score, funds: s.treasury + (mine?.back ?? 0) };
}
/** 這個分數排第幾；同分算別人在前。 */
const placeOf = (rivals: { score: number }[], score: number) => 1 + rivals.filter((x) => x.score >= score).length;
/** 出價搶人：上面是現在真正的排名（只算已經出的價），下面按加減調整準備出的薪水，寫出價後會排第幾。 */
function Bidding({ id, close }: { id: number; close: () => void }) {
  const me = useStore((s) => s.me)!, now = useStore((s) => s.now), pool = usePool(), p = pool.find((x) => x.id === id) ?? me.bids.find((x) => x.id === id), s = me.studio!, [raw, setRaw] = useState<string | null>(null), [busy, setBusy] = useState(false);
  if (!p) return <><p className="says">他已經做出決定了。</p><Foot kind="one"><button className="cta big" onClick={close}>知道了</button></Foot></>;
  const name = nameOf(p), b = bidOf(p, s, me.dog), miss = b.mine ? [] : wantsOf(p.talent, listing(s)).filter((w) => !w.ok), tenth = (x: number) => Math.round(x * 10) / 10, start = tenth(Math.max(b.low, b.start)), typed = raw ?? String(start), pay = Number(typed), off = pay < b.low || pay > b.top, step = Math.max(0.1, p.fair * 0.05), move = (x: number) => setRaw(String(tenth(Math.min(b.top, Math.max(b.low, x))))), score = b.score(pay), fee = b.fee(pay), short = fee > b.funds;
  const ranks = [...b.rivals.map((x) => ({ ...x, mine: false })), ...(b.mine ? [{ name: s.name, score: b.mine.score, mine: true }] : [])].sort((x, y) => y.score - x.score || Number(x.mine) - Number(y.mine)), place = placeOf(b.rivals, score);
  const go = async () => { setBusy(true); const r = await act<{ lead: boolean; score: number }>('talent/offer', { id: p.id, pay }); setBusy(false); if (r) { set({ card: null }); report(r.result.lead ? `出價了，你目前第一名（${r.result.score} 分）` : `出價了，${r.result.score} 分，還不是第一名`); close(); } };
  if (miss.length) return (
    <div className="bidding">
      <Who p={p} />
      <p className="says">條件<b>全部打勾</b>，才能對他開價。</p>
      <Wants list={wantsOf(p.talent, listing(s))} />
      <Facts2 rows={[['到時候薪水約', `${wage(b.start)}／時`], ['先付簽約金約', int(b.fee(b.start))]]} />
      <Foot kind="one"><button className="cta big" onClick={close}>還差 {miss.length} 項，先去準備</button></Foot>
    </div>
  );
  return (
    <div className="bidding">
      <div className={`bidwho ${talentById.get(p.talent)!.rarity}`}><TalentFace id={p.talent} /><span><b>{name}</b><Stars n={p.star} /><small>{p.contest ? `剩 ${span(p.contest.until - now)}決定` : `出價後 ${span(b.hired ? CAREER.poachMs : CAREER.huntMs)}決定`}</small><small>最在意{CARES[p.care].name}</small></span></div>
      <div className="bidnow"><b>現在的排名</b><ol className="bidrank">{ranks.map((x, i) => <li key={`${x.name}${i}`} className={x.mine ? 'me' : ''}><em>{i + 1}</em><span>{x.name}{x.mine && b.mine!.pay !== null && <small>你已出 {wage(b.mine!.pay)}／時</small>}</span><b>{x.score} 分</b></li>)}{!b.mine && <li className="none"><em>–</em><span>{s.name}</span><b>你還沒出價</b></li>}</ol></div>
      <NumField className="bidpay" label={b.mine ? '準備加到' : '準備出價'} unit="／時" note={`${wage(b.low)}～${wage(b.top)}`} min={b.low} max={b.top} decimals={1} value={typed} onChange={setRaw}
        sides={[<button className="chip" aria-label="薪水降低" disabled={pay <= b.low} onClick={() => move(pay - step)}>−</button>, <button className="chip" aria-label="薪水提高" disabled={pay >= b.top} onClick={() => move(pay + step)}>＋</button>]} />
      {place > 1 && b.beat === null && <p className="hint">光加薪贏不了，要先提高公司形象或讓員工休息。</p>}
      <Facts2 rows={[['出價後排名', !off && `第 ${place}`], ['出價後分數', !off && `${score} 分`], ['先付簽約金', !off && int(fee)], ['沒選上', '全額退還'], ['公司現金', int(s.treasury)]]} />
      <Foot>{b.mine && b.mine.back > 0 ? <button className="cta big ghost" disabled={busy || tooLate(p, now)} onClick={() => void dropBid(p).then((ok) => { if (ok) close(); })}>放棄<small>{tooLate(p, now) ? `最後 ${CAREER.holdMs / 3_600_000} 小時不能放棄` : `拿回 ${int(b.mine.back)}`}</small></button> : <button className="cta big ghost" onClick={close}>取消</button>}<button className="cta big" disabled={busy || off || short} onClick={() => void go()}>{off ? '出價' : short ? `還差 ${int(fee - b.funds)}` : <>{b.mine ? '加到' : '出價'} {wage(pay)}<small>會排第 {place}</small></>}</button></Foot>
    </div>
  );
}
export const bidFor = (p: ProView) => openModal({ title: p.contest?.why === 'quit' ? '先預約，等他離職' : p.status === 'hunt' || p.contest?.why === 'hunt' ? '開條件搶人' : '高薪挖角', body: (close) => <Bidding id={p.id} close={() => close(true)} /> });

/** 我出過的價；放棄可以拿回多少，來不來得及。 */
const mineOf = (p: ProView) => p.contest?.offers.find((o) => o.mine) ?? null;
const tooLate = (p: ProView, now: number) => p.contest!.until - now <= CAREER.holdMs;
/** 放棄搶他，拿回簽約金；真的放棄了回傳 true。 */
async function dropBid(p: ProView) {
  const o = mineOf(p)!, many = get().me!.studios.length > 1;
  if (!await ask({ title: `放棄搶${nameOf(p)}？`, yes: `放棄，拿回 ${int(o.back)}`, no: '繼續搶', lines: [{ text: `${many ? `「${o.name}」` : '公司'}現金 +${int(o.back)}`, tone: 'up' }, { text: `${CAREER.dropMs / 3_600_000} 小時內不能再對他出價`, tone: 'down' }] })) return false;
  const r = await act<{ back: number; company: string }>('talent/drop', { id: p.id });
  if (!r) return false;
  set({ card: null, pool: await load<ProView[]>('pool').catch(() => get().pool) });
  void report(`不搶${nameOf(p)}了`, false, { list: [{ text: `「${r.result.company}」現金 +${int(r.result.back)}`, tone: 'up' }] });
  return true;
}

const times = (x: number) => (Math.round(x * 10) / 10).toLocaleString('zh-TW');
async function buyOut(p: ProView) {
  if (!await ask({ title: '強制收買他？', face: <Who p={p} />, danger: true, yes: `付 ${int(p.buyout)}`, lines: [{ text: '馬上過來', tone: 'up' }, { text: '對方不能留人', tone: 'up' }, { text: `公司現金 −${int(p.buyout)}`, tone: 'down' }, { text: `薪水每小時 ${wage(p.buyoutPay)}`, tone: 'down' }, ...(p.bought ? [{ text: `這間公司 ${CAREER.again.ms / 3_600_000} 小時內被收買走 ${p.bought} 位，所以費用 ${times(CAREER.again.fee ** p.bought)} 倍、薪水 ${times(CAREER.again.pay ** p.bought)} 倍` , tone: 'down' as const }] : []), { text: '忠誠度可能很低，容易再跑掉', tone: 'down' }, { text: '公司形象 −5', tone: 'down' }] })) return;
  const r = await act<{ loy: number; pay: number }>('talent/buyout', { id: p.id, pay: p.buyoutPay });
  if (r) set({ card: null });
  if (r) await tell(`${nameOf(p)}被你買過來了`, [{ text: `薪水每小時 ${wage(r.result.pay)}`, tone: 'up' }, { text: `忠誠度 ${r.result.loy}（${loyaltyWord(r.result.loy)}）`, tone: r.result.loy < CAREER.openAt ? 'down' : 'up' }, ...(r.result.loy < CAREER.openAt ? [{ text: '最好快點加薪安撫', tone: 'down' as const }] : [])]);
}
async function stirUp(p: ProView) {
  const me = get().me!, hit = p.stirHit;
  if (!await ask({ title: '挑撥他和老闆？', face: <Who p={p} />, yes: `花 ${int(p.stir)}`, text: <Facts2 rows={[['個人現金', int(me.cash)], ['忠誠度低於', p.full ? `${CAREER.breakAt} 就可能離職` : `${CAREER.openAt} 就能高薪挖角`]]} />, lines: [{ text: `個人現金 −${int(p.stir)}`, tone: 'down' }, { text: `忠誠度 −${p.stirLoy[0]}～${p.stirLoy[1]}`, tone: 'up', foe: true }, ...(hit ? [{ text: hit.owe ? `${p.company}要還的錢 +${int(hit.owe)}` : hit.trust ? `${p.company}市場信心 −${hit.trust}` : `${p.company}今天已經打到上限`, tone: 'up' as const, foe: true }] : []), { text: `被抓到的機率 ${CAREER.stir.caught * 100}%`, tone: 'down' }, { text: '被抓到：公司形象 −6', tone: 'down' }, { text: '被抓到：全城都會知道', tone: 'down' }] })) return;
  const r = await act<{ hit: number; caught: boolean; loy: number; open: boolean; effects: Effect[] }>('talent/stir', { id: p.id });
  if (r) await tell(r.result.caught ? '被抓到了！' : '話傳出去了', [{ text: `${nameOf(p)}的忠誠度掉到 ${r.result.loy}`, tone: 'up' }, ...r.result.effects, ...(r.result.open && !p.full ? [{ text: '合約綁不住他了，可以直接挖', tone: 'up' as const }] : []), ...(r.result.caught ? [{ text: '公司形象 −6', tone: 'down' as const }, { text: '對方也知道是你', tone: 'down' as const }] : [])], { tone: r.result.caught ? 'danger' : undefined });
}

/** 動作按鈕：上面寫做什麼，下面寫多少錢；錢不夠就寫還差多少。main：主要的那一個。 */
const Deal = ({ name, note, short = 0, off, main, guide, onRun }: { name: string; note?: string; short?: number; off?: boolean; main?: boolean; guide?: string; onRun: () => void }) => <button className={main ? 'cta' : 'cta ghost'} data-guide={guide} disabled={off || short > 0} onClick={onRun}>{name}{(short > 0 || note) && <small>{short > 0 ? `還差 ${int(Math.ceil(short))}` : note}</small>}</button>;
const waiting = (p: ProView, now: number) => `你放棄過他，${span(p.wait - now)}後才能再出價`;
/** 依照狀態，現在能對他做的事；資料頁和對手公司的人才清單共用。 */
export function Moves({ p }: { p: ProView }) {
  const me = useStore((x) => x.me)!, now = useStore((x) => x.now), s = me.studio, hired = p.company !== null || p.boss !== null;
  if (!s) return <button className="cta" onClick={() => goTab('company')}>先開公司</button>;
  if (p.status === 'rest') return null;
  const stir = (main = false) => <Deal name="挑撥" note={int(p.stir)} short={p.stir - me.cash} main={main} onRun={() => void stirUp(p)} />;
  if (p.why) return <><span className="nope">{p.why}</span>{p.canStir && stir()}</>;
  if (p.full) return stir(true);
  if (p.direct) return <><Deal name={headcount(s) >= seats(s.floors) ? '簽約，先在家等' : '簽約'} note={`${wage(p.ask)}／時`} main guide="sign" onRun={() => void signAt(p)} /><Deal name="殺價" onRun={() => haggle(p, s)} /></>;
  const b = bidOf(p, s, me.dog), miss = b.mine ? 0 : wantsOf(p.talent, listing(s)).filter((w) => !w.ok).length, bound = p.status === 'bound';
  return (
    <>
      {miss > 0 ? <Deal name="看條件" note={`還差 ${miss} 項`} onRun={() => void bidFor(p)} /> : p.wait > now ? !bound && <span className="nope">{waiting(p, now)}</span> : p.calm > now ? !bound && <span className="nope">老闆剛被搶走一位，{span(p.calm - now)}後才能挖角</span> : !bound && <Deal name={b.mine ? '加價' : p.status === 'quit' ? '先預約' : hired && p.contest?.why !== 'hunt' ? '高薪挖角' : '出價搶人'} note={b.mine ? `你現在第 ${placeOf(b.rivals, b.mine.score)}` : `${wage(p.min)}／時起`} main onRun={() => void bidFor(p)} />}
      {b.mine && b.mine.back > 0 && <Deal name="放棄" note={tooLate(p, now) ? '來不及了' : `拿回 ${int(b.mine.back)}`} off={tooLate(p, now)} onRun={() => void dropBid(p)} />}
      {hired && !miss && <Deal name="強制收買" note={int(p.buyout)} short={p.buyout - s.treasury} main={bound || p.calm > now} onRun={() => void buyOut(p)} />}
      {p.canStir && stir()}
    </>
  );
}

const RAID_FIRST = 5; // 先顯示幾位
/** 對手公司的人才：每人一列，按鈕直接挖或挑撥；點臉看詳細。先列已經想走的，再列稀有度高的、便宜的。 */
export function Raid({ crew }: { crew: ProView[] }) {
  const s = useStore((x) => x.me!.studio), now = useStore((x) => Math.floor(x.now / 60_000) * 60_000), [n, setN] = useState(RAID_FIRST);
  const rank = (p: ProView) => (p.why ? 2 : p.status === 'bound' ? 1 : 0), power = (p: ProView) => RARITY[talentById.get(p.talent)!.rarity].power, kind = (p: ProView) => `${rank(p)} ${p.talent}`, low = new Map<string, number>();
  for (const p of crew) low.set(kind(p), Math.min(low.get(kind(p)) ?? Infinity, p.buyout)); // 名字一樣的排在一起，用其中最便宜的那位排順序
  const rows = [...crew].sort((a, b) => rank(a) - rank(b) || power(b) - power(a) || low.get(kind(a))! - low.get(kind(b))! || a.talent.localeCompare(b.talent) || a.buyout - b.buyout || a.id - b.id);
  return (
    <section className="card poolcard raid"><header><b>搶它的人才<em>{crew.length} 位</em></b>{s && <small>公司現金 {int(s.treasury)}</small>}</header>
      <ul className="poollist">{rows.slice(0, n).map((p) => { const t = talentById.get(p.talent)!, k = p.contest; return (
        <li key={p.id} className={t.rarity}>
          <button className="open poolwho" onClick={() => set({ card: { pro: p.id } })}><TalentFace id={p.talent} /><span><b>{t.name}<i className="st">{p.star}★</i><Have p={p} /></b>{s && <span className="poolgood">每小時多賺 <strong>{signed(gainOf(p, s, now, Math.max(p.fair, p.min)))}</strong></span>}<small>{skillShort({ id: p.talent, star: p.star })}</small>{p.status !== 'bound' && <Status p={p} />}{k && <small>{k.offers.length > 0 && `${k.offers.length} 家在搶・`}剩 {span(k.until - now)}</small>}</span></button>
          <span className="pooldo"><Moves p={p} /></span>
        </li>
      ); })}</ul>
      {rows.length > n && <button className="more3" onClick={() => setN(rows.length)}>還有 {rows.length - n} 位</button>}
    </section>
  );
}
// ───────── 清單 ─────────

/** 照「按下去會怎樣」分四段。 */
type Way = 'sign' | 'bid' | 'buy' | 'no';
const WAYS: [Way, string, string][] = [['sign', '直接簽約', '馬上來上班'], ['bid', '出價搶人', '時間到，分數最高的得到他'], ['buy', '花錢買過來', '馬上來上班，對方不能留人'], ['no', '還請不到', '先看缺什麼']];
const wayOf = (p: ProView, s: StudioView, now: number): Way => (p.why || p.full || p.status === 'rest' ? 'no' : p.direct ? 'sign' : p.wait > now && p.status !== 'bound' ? 'no' : !p.contest?.offers.some((o) => o.mine) && !wantsMet(p.talent, listing(s)) ? 'no' : p.status === 'bound' || p.calm > now ? 'buy' : 'bid');
interface Row { p: ProView; way: Way; pay: number; fee: number; short: boolean; net: number; place: number }
function rowOf(p: ProView, s: StudioView, dog: number, now: number): Row {
  const way = wayOf(p, s, now), b = bidOf(p, s, dog), mine = b.mine?.score, pay = way === 'sign' ? p.ask : way === 'buy' ? p.buyoutPay : b.mine?.pay ?? b.start, fee = way === 'buy' ? p.buyout : way === 'bid' && !b.mine ? b.fee(pay) : 0;
  return { p, way, pay, fee, short: fee > s.treasury, net: gainOf(p, s, now, pay), place: mine === undefined ? 0 : placeOf(b.rivals, mine) };
}
/** 每一段裡面的順序：主動應徵的、稀有度高的、薪水低的。要改排序只改這裡。 */
const ORDER: ((x: Row) => number)[] = [(x) => (x.p.walk ? 0 : 1), (x) => -RARITY[talentById.get(x.p.talent)!.rarity].power, (x) => x.pay];
const inOrder = (a: Row, b: Row) => { for (const f of ORDER) { const d = f(a) - f(b); if (d) return d; } return a.p.id - b.p.id; };
/** 名字一樣的排在一起，才好比較：應徵的、正在搶的在前，再看誰賺最多。每一組用第一位排順序。 */
function byName(rows: Row[]) {
  const all = new Map<string, Row[]>();
  for (const x of rows) { const same = all.get(x.p.talent); if (same) same.push(x); else all.set(x.p.talent, [x]); }
  for (const same of all.values()) same.sort((a, b) => Number(b.p.walk > 0) - Number(a.p.walk > 0) || Number(b.place > 0) - Number(a.place > 0) || b.net - a.net || a.p.id - b.p.id);
  return [...all.values()].sort((a, b) => inOrder(a[0]!, b[0]!));
}
const doing = ({ p, way, place }: Row) => (way === 'sign' ? '簽約' : way === 'buy' ? '買過來' : place ? '加價' : p.status === 'quit' ? '預約' : p.status !== 'hunt' && p.contest?.why !== 'hunt' ? '挖角' : '搶人');
const lacks = (p: ProView, s: StudioView, now: number) => (p.full ? [p.full] : p.why ? [p.why] : p.status === 'rest' ? [`休息中，剩 ${span(p.rest - now)}`] : p.wait > now && p.status !== 'bound' ? [waiting(p, now)] : wantsOf(p.talent, listing(s)).filter((w) => !w.ok).map((w) => (w.key === 'listed' ? '公司要上市' : `${w.text}（現在 ${w.now}）`)));

function PoolRow({ row, s, now }: { row: Row; s: StudioView; now: number }) {
  const { p, way, pay, fee, short, net, place } = row, t = talentById.get(p.talent)!, k = p.contest;
  const where = p.walk ? `應徵中・剩 ${span(p.walk - now)}` : p.company ? `在${p.company}${way === 'no' ? `・薪水 ${wage(p.pay)}／時` : ''}` : p.boss ? `在${p.boss}那裡等座位` : p.status === 'rest' ? null : '正在找工作', race = way !== 'no' && k ? (k.offers.length ? `${k.offers.length} 家在搶・剩 ${span(k.until - now)}` : `剩 ${span(k.until - now)}決定`) : null;
  return (
    <li className={t.rarity}>
      <button className="open poolwho" onClick={() => set({ card: { pro: p.id } })}><TalentFace id={p.talent} /><span><b>{t.name}<i className="st">{p.star}★</i><Have p={p} /></b><span className="poolgood">每小時多賺 <strong>{signed(net)}</strong></span><small>專長：{skillShort({ id: p.talent, star: p.star })}{capText(s.team, p.talent) && '（已到上限）'}</small>{where && <small>{where}</small>}{race && <small>{race}</small>}{way === 'no' && lacks(p, s, now).map((x) => <i key={x} className="poollack">{x}</i>)}</span></button>
      {way !== 'no' && <span className="pooldo"><button className={way === 'buy' ? 'cta ghost' : 'cta'} data-guide={way === 'sign' ? 'sign' : undefined} disabled={short} onClick={() => void (way === 'sign' ? signAt(p) : way === 'buy' ? buyOut(p) : bidFor(p))}>{doing(row)}{place > 0 ? <small>你現在第 {place}</small> : fee > 0 && <small>先付 {int(fee)}</small>}</button>{place > 0 && mineOf(p)!.back > 0 && <button className="cta ghost" disabled={tooLate(p, now)} onClick={() => void dropBid(p)}>放棄<small>{tooLate(p, now) ? '來不及了' : `拿回 ${int(mineOf(p)!.back)}`}</small></button>}<small>{short ? '公司現金不夠' : `${place > 0 ? '已出' : way === 'bid' ? '要出' : '薪水'} ${wage(pay)}／時`}</small></span>}
    </li>
  );
}

const FIRST = 3; // 每一段先顯示幾種人才
const SAME = 2; // 名字一樣的先顯示幾位
/** 名字一樣的人，每位一列、各有自己的按鈕；人太多時先列最好的幾位，其他的按一下全部打開。 */
function SameName({ rows, s, now }: { rows: Row[]; s: StudioView; now: number }) {
  const [open, setOpen] = useState(false), n = open || rows.length <= SAME + 1 ? rows.length : SAME, rest = rows.slice(n).map((x) => x.pay), lo = wage(Math.min(...rest)), hi = wage(Math.max(...rest));
  return <>{rows.slice(0, n).map((x) => <PoolRow key={x.p.id} row={x} s={s} now={now} />)}{rest.length > 0 && <li className="same"><button className="more3" onClick={() => setOpen(true)}>還有 {rest.length} 位{nameOf(rows[0]!.p)}<small>薪水 {lo === hi ? lo : `${lo}～${hi}`}／時</small></button></li>}</>;
}
export function Pool() {
  const pool = usePool(), me = useStore((x) => x.me)!, s = me.studio, now = useStore((x) => Math.floor(x.now / 60_000) * 60_000), [dept, setDept] = useState<DeptId | null>(null), [more, setMore] = useState<Partial<Record<Way, number>>>({});
  const all = useMemo(() => (s ? pool.filter((p) => !p.mine).map((p) => rowOf(p, s, me.dog, now)) : []), [pool, me, s, now]);
  if (!s) return <section className="card poolcard"><p className="hint">先開一間公司，才能請人。</p><button className="cta" onClick={() => goTab('company')}>先開公司</button></section>;
  if (!pool.length) return <p className="hint">載入中…</p>;
  const list = all.filter((x) => !dept || talentById.get(x.p.talent)!.dept === dept), full = headcount(s) >= seats(s.floors);
  return (
    <>
      <div className="pooldepts" role="group" aria-label="部門">{([null, ...DEPT_IDS] as const).map((k) => <button key={k ?? 'all'} aria-pressed={dept === k} onClick={() => { setDept(k); setMore({}); }}>{k ? DEPTS[k].name.replace('部', '') : '全部'}</button>)}</div>
      <div className="rares">{(['R', 'SR'] as const).map((k) => <p key={k}>你的{RARITY[k].name}人才<b>{me.mates.filter((p) => talentById.get(p.talent)!.rarity === k).length}／{mostOf(k, me.studios.length)} 位</b></p>)}</div>
      {!list.length && <p className="hint">這個部門現在沒有人可以請。</p>}
      {WAYS.map(([way, title, about]) => {
        const rows = list.filter((x) => x.way === way), names = byName(rows), n = more[way] ?? FIRST, left = names.slice(n).reduce((sum, x) => sum + x.length, 0);
        return rows.length > 0 && (
          <section key={way} className={`card poolcard ${way}`}><header><b>{title}<em>{rows.length} 位</em></b><small>{way === 'sign' && full ? '座位滿了，先在家等' : about}</small></header>
            <ul className="poollist">{names.slice(0, n).map((x) => <SameName key={x[0]!.p.talent} rows={x} s={s} now={now} />)}</ul>
            {left > 0 && <button className="more3" onClick={() => setMore({ ...more, [way]: n + 10 })}>還有 {left} 位</button>}
          </section>
        );
      })}
    </>
  );
}

export const letGo = async (p: ProView, name = nameOf(p)) => { const has = (p.contest?.offers.length ?? 0) > 0; if (await ask({ title: `讓${name}離開？`, yes: '讓他走', danger: true, lines: [{ text: has ? '他會馬上去條件最好的那一家' : '他會回到人才池找工作，別人可以請他', tone: 'down' }, { text: '他的星等會跟著他走', tone: 'down' }] }) && await act('talent/let-go', { id: p.id })) { report(`${name}離開了`); return true; } return false; };

// ───────── 公司形象 ─────────

export const Bar = ({ v, tone, mark }: { v: number; tone: 'good' | 'mid' | 'bad'; mark?: number }) => <span className={`bar ${tone}`}><i style={{ width: `${Math.max(2, Math.min(100, v))}%` }} />{mark !== undefined && <em style={{ left: `${Math.min(99, mark)}%` }} />}</span>;
const toneOf = (v: number, lo: number, hi: number) => (v >= hi ? 'good' : v >= lo ? 'mid' : 'bad') as 'good' | 'mid' | 'bad';
const staffing = (s: StudioView) => ({ ...s, listed: s.status === 'listed' });
function explainBrand(s: StudioView) {
  void openModal({
    title: '公司形象怎麼來的',
    body: (close) => (
      <>
        <ul className="bill">{brandParts(staffing(s)).map((x) => <li key={x.name} className={x.v < 0 ? 'down' : 'up'}><span>{x.name}</span><b>{x.v > 0 ? '+' : '−'}{Math.abs(x.v)}</b></li>)}<li className="sum"><span>平常的水準</span><b>{Math.round(brandGoal(staffing(s)))}</b></li></ul>
        <Facts2 rows={[['現在', `${Math.round(s.brand)}`], ['主動應徵', `平均一天 ${walkRate(s.brand).toFixed(1)} 人`], ['會加分', '好消息、形象廣告、全公司發獎金'], ['會扣分', '壞消息、被查稅、強制收買、背刺、挑撥被抓']]} />
        <div><b>形象越好</b><Points list={['搶人越有利', '人才開價越低', '人才越忠心', '越多人主動應徵']} /></div>
        <Foot kind="one"><button className="cta big" onClick={() => close(true)}>知道了</button></Foot>
      </>
    ),
  });
}
export function Brand({ s }: { s: StudioView }) {
  const now = useStore((x) => x.now), wait = s.adAt - now, goal = brandGoal(staffing(s));
  return (
    <section className="card brandcard"><header><b>公司形象</b><button className="link" onClick={() => explainBrand(s)}>怎麼來的</button></header>
      <div className="score"><strong>{Math.round(s.brand)}</strong><span><b>{brandWord(s.brand)}</b><small>{goal > s.brand + 1.5 ? '正在變好' : goal < s.brand - 1.5 ? '正在變差' : '穩定'}・平均一天 {walkRate(s.brand).toFixed(1)} 人主動應徵</small></span></div>
      <Bar v={s.brand} tone={toneOf(s.brand, 40, 62)} mark={goal} />
      <div className="line"><Points list={[`形象廣告 +${CAREER.adGain}`, '一天一次']} /><Confirm className="chip" disabled={wait > 0 || s.treasury < s.adCost} about={{ title: '打形象廣告？', yes: '刊登', lines: [{ text: `公司現金 −${int(s.adCost)}`, tone: 'down' }, { text: `公司形象 +${CAREER.adGain}`, tone: 'up' }, { text: '更多人主動應徵', tone: 'up' }] }} onRun={() => void act('studio/image').then((r) => r && report('廣告登出去了，形象變好了'))}>{wait > 0 ? `${span(wait)}後` : int(s.adCost)}</Confirm></div>
    </section>
  );
}

