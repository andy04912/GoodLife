// 人才池：每一位人才現在在哪裡、什麼狀態，以及談薪水、公開搶人、挖角、強制收買、挑撥。
import { tint } from './Tint.tsx';
import { useEffect, useMemo, useState } from 'react';
import type { ProView, StudioView } from '../../shared/api.ts';
import { CAREER, DOG_SCORE, brandGoal, brandParts, brandWord, dealChance, loyaltyWord, offerParts, payToBeat, signingOf, walkRate, wantsMet, wantsOf, type Care, type Want } from '../../shared/career.ts';
import { DEPTS, DEPT_IDS, floorTimeMs, headcount, hireCost, marketBoost, offlineCapMs, seats, trainCost, type DeptId, type Staffing } from '../../shared/economy.ts';
import { RARITY, skillText, talentById, type Member } from '../../shared/talents.ts';
import { openHire } from './Hire.tsx';
import { ask, openModal, tell, report } from './Modal.tsx';
import { TalentFace } from './Emblem.tsx';
import { Level } from './Leaving.tsx';
import { TalentCard, hiring } from './Talent.tsx';
import { act, get, goTab, int, load, set, span, useStore, wage } from './store.ts';
import { Confirm } from './ui.tsx';

const nameOf = (p: ProView) => talentById.get(p.talent)!.name;
/** 他來我公司之後的樣子。 */
export const asMember = (p: ProView, pay = p.ask): Member => ({ id: p.talent, star: p.star, pay });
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

export const STATUS: Record<ProView['status'], { name: string; about: string }> = {
  hunt: { name: '找工作中', about: '沒有公司，可以找他' }, open: { name: '想跳槽', about: '沒有合約或對老闆不滿，可以高薪挖角' }, quit: { name: '提離職中', about: '快離職了，先預約就優先' }, bid: { name: '搶人中', about: '有人在出價，可以加入' }, bound: { name: '穩定在職', about: '有合約，只能強制收買或先挑撥' }, rest: { name: '休息中', about: '剛離職，休息完才找工作' },
};
const ORDER: ProView['status'][] = ['hunt', 'bid', 'quit', 'open', 'bound', 'rest'];
export const Status = ({ p }: { p: ProView }) => <i className={`status ${p.status}`}>{p.idle ? '在家待命' : STATUS[p.status].name}</i>;
/** 一句話說明他現在的狀況。 */
function Where({ p, now }: { p: ProView; now: number }) {
  const place = p.company ? `「${p.company}」` : p.boss ? `${p.boss}那邊，還沒上班` : '';
  if (p.status === 'rest') return <>剛離職，再休息 {span(p.rest - now)}就會開始找工作。</>;
  if (p.status === 'hunt') return <>{p.walk ? <b className="good">他主動來應徵你，等你 {span(p.walk - now)}。</b> : p.direct ? '可以直接談薪水。' : `很搶手，要公開搶人。有人開價後，倒數 ${span(CAREER.huntMs)}決定。`}</>;
  if (p.contest && p.status === 'bid' && p.contest.why === 'hunt') return <>{p.contest.offers.length} 家在搶，剩 {span(p.contest.until - now)}。</>;
  return <>在{place}{p.boss && p.company ? `（老闆 ${p.boss}）` : ''}，薪水 {wage(p.pay)}／時，{p.happy ? '看起來很穩定' : '對公司不太滿意'}{p.term > now ? `，合約剩 ${span(p.term - now)}` : '，沒有合約'}。{p.contest && `${p.contest.offers.length ? `${p.contest.offers.length} 家在搶，` : ''}剩 ${span(p.contest.until - now)}決定。`}</>;
}
/** 他來了之後，除了營收以外還幫到什麼。 */
function perks(s: StudioView, m: Member) {
  const to = { ...s, team: [...s.team, m] }, out: string[] = [], pct = (x: number) => `${Math.max(1, Math.round(x * 100))}%`, { skill } = talentById.get(m.id)!, cheap = (f: (c: Staffing) => number) => 1 - f(to) / Math.max(1e-9, f(s));
  const hours = (offlineCapMs(to) - offlineCapMs(s)) / 3_600_000, fame = marketBoost(to) - marketBoost(s), hire = cheap(hireCost), train = cheap((c) => trainCost(c, 'sales')), build = cheap(floorTimeMs);
  if (hours > 0.05) out.push(`離線多累積 ${hours.toFixed(1)} 小時`);
  if (fame > 0.004) out.push(`公司評價多 ${pct(fame)}`);
  if (hire > 0.004) out.push(`請人便宜 ${pct(hire)}`);
  if (train > 0.004) out.push(`部門升級便宜 ${pct(train)}`);
  if (build > 0.004) out.push(`加蓋快 ${pct(build)}`);
  if (skill.kind === 'luck' || skill.kind === 'auto') out.push(skillText(m));
  return out;
}

/** 他來了之後對公司的好處。 */
function Worth({ p, s, now }: { p: ProView; s: StudioView; now: number }) {
  const pay = p.direct ? p.ask : Math.max(p.fair, p.min), m = asMember(p, pay), plan = hiring(s, [m], now), net = plan.gain - plan.pay, extra = net < 0 ? perks(s, m) : [];
  return <>{p.direct ? '他要' : '行情'} <b className="want">{wage(pay)}</b>／時，{net >= 0 ? <>來了每小時<b className="plus">多賺 {int(net)}</b></> : extra.length ? <>他不直接帶進營收，<b>{tint(extra.join('、'))}</b></> : <>公司還小，他多賺的錢<b>不夠付他的薪水</b></>}。</>;
}

// ───────── 動作 ─────────

const welcome = (p: ProView, pay: number) => report(`${nameOf(p)}簽約了！`, false, { face: <TalentCard id={p.talent} star={p.star} />, text: `「${talentById.get(p.talent)!.quote}」`, list: [{ text: `薪水每小時 ${wage(pay)}`, tone: 'up' }, get().me!.mates.find((x) => x.id === p.id)?.company ? { text: '已經到公司報到', tone: 'up' } : { text: '公司座位滿了，他只在家等你一天', tone: 'down' }] });
const signAt = async (p: ProView) => { const r = await act('talent/sign', { id: p.id, pay: p.ask }); if (r) await welcome(p, p.ask); };

function Haggle({ p, s, close }: { p: ProView; s: StudioView; close: (ok: boolean) => void }) {
  const [rate, setRate] = useState(85), [busy, setBusy] = useState(false), [left, setLeft] = useState(p.left), [said, setSaid] = useState(''), pay = Math.round(p.ask * rate) / 100, chance = dealChance(pay, p.ask, s.brand);
  const go = async () => {
    setBusy(true);
    const r = await act<{ state: 'signed' | 'refused' | 'gone'; left: number }>('talent/sign', { id: p.id, pay });
    setBusy(false);
    if (!r) return close(false);
    if (r.result.state === 'signed') { close(true); void welcome(p, pay); } else if (r.result.state === 'gone') { close(false); void tell('談判破局', [{ text: `${nameOf(p)}不想再跟你談了`, tone: 'down' }], { text: '殺價三次都沒成。等他換過工作，才會再考慮你。' }); } else { setLeft(r.result.left); setSaid(['「這個數字，我很難跟家裡交代。」', '「隔壁公司開得比較高喔。」', '「再加一點，我明天就來上班。」'][r.result.left % 3]!); }
  };
  return (
    <div className="haggle">
      <TalentCard id={p.talent} star={p.star} />
      <div><p className="quote">{said || `「我的行情是每小時 ${wage(p.ask)}。」`}</p>
        <p>開價 <b className="offerpay">{wage(pay)}</b>／時（他要的 {rate}%）</p><input type="range" aria-label="開價" min={CAREER.haggle * 100} max={100} value={rate} onChange={(e) => setRate(Number(e.target.value))} />
        <p className="odds">成功率 <b>{Math.round(chance * 100)}%</b><small>還能談 {left} 次，全部失敗他就不理你了。殺越低，來了之後越不忠心。</small></p></div>
      <div className="acts"><button className="cta big ghost" onClick={() => close(false)}>先不談</button><button className="cta big" disabled={busy} onClick={() => void go()}>就這個價</button></div>
    </div>
  );
}

/** 視窗最上面先介紹他是誰：臉、稀有度、部門、專長，來了對你有什麼好處。 */
function Who({ p }: { p: ProView }) {
  const s = useStore((x) => x.me?.studio ?? null), now = useStore((x) => x.now), t = talentById.get(p.talent)!, plan = s ? hiring(s, [asMember(p, Math.max(p.fair, p.min))], now) : null, net = plan ? plan.gain - plan.pay : 0;
  return (
    <div className={`whois ${t.rarity}`}><TalentFace id={p.talent} /><div><p><b>{t.name}</b><i className={`rar ${t.rarity}`}>{RARITY[t.rarity].name}</i></p><small>{DEPTS[t.dept].name}的人才，{t.title}</small><small>專長　{tint(skillText({ id: p.talent, star: p.star }))}</small>{net >= 1 && <small>扣掉薪水，每小時{tint(`多賺 ${int(net)}`)}</small>}</div></div>
  );
}
const listing = (s: StudioView) => ({ floors: s.floors, brand: s.brand, tired: s.tired, listed: s.status === 'listed' });
/** 他挑公司的條件：一條一條打勾，沒達到的寫出差在哪、怎麼補。 */
const Wants = ({ list }: { list: Want[] }) => (
  <ul className="wants">{list.map((w) => <li key={w.key} className={w.ok ? 'ok' : 'no'}><i aria-label={w.ok ? '達到' : '沒達到'}>{w.ok ? '✓' : '✗'}</i><span><b>{w.text}</b>{!w.ok && <small>{w.how}</small>}</span><em>{w.ok ? '' : '現在 '}{w.now}</em></li>)}</ul>
);
const PARTS: [Care, string][] = [['pay', '薪水'], ['brand', '公司形象'], ['rest', '員工不累']];

/** 公開搶人：先看有沒有達到他的條件，再看幾分、怎麼變高。 */
function Bidding({ id, close }: { id: number; close: () => void }) {
  const me = useStore((s) => s.me)!, now = useStore((s) => s.now), pool = usePool(), p = pool.find((x) => x.id === id) ?? me.bids.find((x) => x.id === id), s = me.studio!, mine = p?.contest?.offers.find((o) => o.mine) ?? null;
  const low = p ? Math.ceil(Math.max(p.min, mine?.pay ? mine.pay + 0.1 : 0) * 10 - 1e-6) / 10 : 0, top = p ? Math.max(low * 1.5, p.fair * 1.8) : 1, [raw, setRaw] = useState<number | null>(null), [busy, setBusy] = useState(false), pay = Math.round(Math.max(low, raw ?? Math.max(low, p?.fair ?? 0)) * 10) / 10;
  if (!p) return <><p className="says">他已經做出決定了。</p><div className="acts one"><button className="cta big" onClick={close}>知道了</button></div></>;
  const name = nameOf(p), wants = wantsOf(p.talent, listing(s)), miss = mine ? [] : wants.filter((w) => !w.ok), extra = Math.round(me.dog * DOG_SCORE), fair = Math.max(0.1, p.fair), parts = offerParts(p.talent, pay / fair, s.brand, s.tired), score = parts.pay.got + parts.brand.got + parts.rest.got + extra;
  const hired = p.status !== 'hunt' && p.contest?.why !== 'hunt', fee = signingOf(p.talent, pay, hired ? p.worth : 0), others = (p.contest?.offers ?? []).filter((o) => !o.mine), stay = p.contest?.why === 'quit' || !hired ? null : p.stay, funds = s.treasury + (mine?.pay ? signingOf(p.talent, mine.pay, hired ? p.worth : 0) : 0);
  const rivals = [...others.map((o) => ({ name: `「${o.name}」`, score: o.score })), ...(stay !== null ? [{ name: p.company ? `他現在的公司「${p.company}」` : '他現在的公司', score: stay }] : [])].sort((x, y) => y.score - x.score), best = rivals[0], win = !best || score > best.score, beat = best && !win ? payToBeat(p.talent, fair, s.brand, s.tired, extra, best.score) : null;
  const go = async () => { setBusy(true); const r = await act<{ lead: boolean; score: number }>('talent/offer', { id: p.id, pay }); setBusy(false); if (r) { setRaw(null); report(r.result.lead ? `條件送出，你目前最高分（${r.result.score} 分）` : `條件送出，${r.result.score} 分，還不是最高`); close(); } };
  if (miss.length) return (
    <div className="bidding">
      <Who p={p} />
      <p className="says">{name}會挑公司。下面的條件<b>全部打勾</b>，才能對他開價。</p>
      <Wants list={wants} />
      <p className="hint">到時候大約要每小時 {wage(Math.max(low, p.fair))}，再先付簽約金 {int(signingOf(p.talent, Math.max(low, p.fair), hired ? p.worth : 0))}。公司越大，他要得越多。</p>
      <div className="acts one"><button className="cta big" onClick={close}>還差 {miss.length} 項，先去準備</button></div>
    </div>
  );
  return (
    <div className="bidding">
      <Who p={p} />
      <p className="says">{p.contest ? `還有 ${span(p.contest.until - now)}決定。` : hired ? `開價之後，對方有 ${span(CAREER.poachMs)}可以加薪留人。` : `你開價之後，倒數 ${span(CAREER.huntMs)}，別家公司也會來搶。`}時間到，他去<b>總分最高</b>的那一家。</p>
      {wants.length > 0 && <p className="passed">✓ 他要求的 {wants.length} 項條件，你都達到了</p>}
      <section className="myscore"><header><span>你的總分</span><strong>{score}<small>／100 分</small></strong></header>
        {PARTS.map(([k, label]) => <div key={k}><span>{label}{p.care === k && <em>他最在意</em>}</span><i><b style={{ width: `${(parts[k].got / parts[k].max) * 100}%` }} /></i><small>{parts[k].got}／{parts[k].max}</small></div>)}
        {extra > 0 && <p>{tint(`小公司加分 +${extra}`)}</p>}
      </section>
      {best ? <p className={win ? 'outlook good' : 'outlook'}>{win ? <>目前你最高。第二名：{best.name}，{best.score} 分。</> : <>最高的是{best.name}，<b>{best.score} 分</b>。你還差 {best.score - score + 1} 分。{beat === null ? '光加薪不夠，要先提高公司形象或讓員工休息。' : ''}</>}{beat !== null && <button className="chip" onClick={() => setRaw(Math.max(low, beat))}>加到 {wage(Math.max(low, beat))} 就贏</button>}</p> : <p className="outlook good">現在沒有人跟你搶。有人超過你會通知你。</p>}
      <p>開價 <b className="offerpay">{wage(pay)}</b>／時<small className="fairpay">行情 {wage(p.fair)}，最低 {wage(low)}</small></p>
      <input type="range" aria-label="開價" min={low} max={top} step={0.1} value={pay} onChange={(e) => setRaw(Number(e.target.value))} />
      <dl className="payup"><div><dt>先付簽約金<small>沒選上全額退還</small></dt><dd>{int(fee)}</dd></div><div className={fee > funds ? 'short' : ''}><dt>公司現金</dt><dd>{int(s.treasury)}</dd></div></dl>
      <div className="acts"><button className="cta big ghost" onClick={close}>先不要</button><button className="cta big" disabled={busy || fee > funds} onClick={() => void go()}>{fee > funds ? `還差 ${int(fee - funds)}` : mine ? '提高條件' : '開出條件'}</button></div>
    </div>
  );
}
const bidFor = (p: ProView) => openModal({ title: p.contest?.why === 'quit' ? '先預約，等他離職' : p.status === 'hunt' || p.contest?.why === 'hunt' ? '開條件搶人' : '高薪挖角', body: (close) => <Bidding id={p.id} close={() => close(true)} /> });

async function buyOut(p: ProView) {
  if (!await ask({ title: '強制收買他？', face: <Who p={p} />, danger: true, yes: `付 ${int(p.buyout)}`, text: '替他付清違約金，馬上過來，對方不能留人。', lines: [{ text: `公司現金 −${int(p.buyout)}`, tone: 'down' }, { text: `薪水每小時 ${wage(Math.ceil(p.pay * 15) / 10)}`, tone: 'down' }, { text: '他不是自願來的，忠誠度可能很低，容易再跑掉', tone: 'down' }, { text: '公司形象 −5', tone: 'down' }] })) return;
  const r = await act<{ loy: number; pay: number }>('talent/buyout', { id: p.id });
  if (r) await tell(`${nameOf(p)}被你買過來了`, [{ text: `薪水每小時 ${wage(r.result.pay)}`, tone: 'up' }, { text: `忠誠度 ${r.result.loy}（${loyaltyWord(r.result.loy)}）${r.result.loy < CAREER.openAt ? '，最好快點加薪安撫' : ''}`, tone: r.result.loy < CAREER.openAt ? 'down' : 'up' }]);
}
async function stirUp(p: ProView) {
  const me = get().me!;
  if (!await ask({ title: '挑撥他和老闆？', face: <Who p={p} />, yes: `花 ${int(p.stir)}`, text: `放話讓他對現在的公司失望。忠誠度低於 ${CAREER.openAt}，合約就綁不住他，可以直接高薪挖角。`, lines: [{ text: `出手預算 −${int(p.stir)}（你有 ${int(me.purse)}）`, tone: 'down' }, { text: `忠誠度 −${CAREER.stir.hit[0]}～${CAREER.stir.hit[1]}`, tone: 'up' }, { text: `${CAREER.stir.caught * 100}% 機率被抓到，公司形象 −6，全城都會知道`, tone: 'down' }] })) return;
  const r = await act<{ hit: number; caught: boolean; loy: number; open: boolean }>('talent/stir', { id: p.id });
  if (r) await tell(r.result.caught ? '被抓到了！' : '話傳出去了', [{ text: `${nameOf(p)}的忠誠度掉到 ${r.result.loy}`, tone: 'up' }, ...(r.result.open ? [{ text: '合約綁不住他了，可以直接挖', tone: 'up' as const }] : []), ...(r.result.caught ? [{ text: '公司形象 −6，對方也知道是你', tone: 'down' as const }] : [])], { tone: r.result.caught ? 'danger' : undefined });
}

/** 依照狀態，現在能對他做的事。 */
export function Moves({ p }: { p: ProView }) {
  const s = useStore((x) => x.me!.studio), hired = p.company !== null || p.boss !== null, mine = p.contest?.offers.find((o) => o.mine), miss = s && !mine ? wantsOf(p.talent, listing(s)).filter((w) => !w.ok).length : 0, full = s ? headcount(s) >= seats(s.floors) : false;
  if (!s) return <button className="cta" onClick={() => goTab('company')}>先開公司</button>;
  if (p.status === 'rest') return null;
  if (p.why) return <span className="nope">{p.why}</span>;
  if (p.direct) return <><button className="cta" data-guide="sign" onClick={() => void signAt(p)}>簽約 {wage(p.ask)}{full && '（先在家等）'}</button><button className="chip" onClick={() => void openModal({ title: `跟${nameOf(p)}談薪水`, body: (close) => <Haggle p={p} s={s} close={close} /> })}>殺價</button></>;
  return (
    <>
      {miss > 0 ? <button className="cta ghost" onClick={() => void bidFor(p)}>看他的條件（還差 {miss} 項）</button> : p.status !== 'bound' && <button className="cta" onClick={() => void bidFor(p)}>{mine ? `你 ${mine.score} 分，提高條件` : p.status === 'quit' ? '先預約' : hired && p.contest?.why !== 'hunt' ? `高薪挖角 ${wage(p.min)} 起` : p.contest ? '加入搶人' : '開條件搶人'}</button>}
      {hired && !miss && <button className="chip" disabled={s.treasury < p.buyout} onClick={() => void buyOut(p)}>強制收買 {int(p.buyout)}</button>}
      {p.company && p.status === 'bound' && <button className="chip" onClick={() => void stirUp(p)}>挑撥 {int(p.stir)}</button>}
    </>
  );
}

// ───────── 清單 ─────────

function Row({ p }: { p: ProView }) {
  const now = useStore((s) => s.now), s = useStore((x) => x.me!.studio), t = talentById.get(p.talent)!;
  return (
    <li>
      <button className="pic" aria-label={`看${t.name}的資料`} onClick={() => set({ card: { pro: p.id } })}><TalentCard id={p.talent} star={p.star} /></button>
      <div className="who3">
        <p className="nm"><b>{t.name}</b><i className={`rar ${t.rarity}`}>{RARITY[t.rarity].name}</i><Status p={p} />{p.walk > 0 && <i className="tag">主動應徵</i>}{p.lock && <i className="tag dim">鎖定</i>}</p>
        <p className="sub">{DEPTS[t.dept].name}・{tint(skillText({ id: p.talent, star: p.star }))}</p>
        <p className="sub"><Where p={p} now={now} /></p>
        {s && p.status !== 'rest' && !p.mine && <p className="sub"><Worth p={p} s={s} now={now} /></p>}
        <div className="does">{p.mine ? <button className="chip" onClick={() => set({ card: { pro: p.id } })}>這是你的人</button> : <Moves p={p} />}</div>
      </div>
    </li>
  );
}
export function Pool() {
  const pool = usePool(), s = useStore((x) => x.me!.studio), now = useStore((x) => Math.floor(x.now / 60_000) * 60_000), [status, setStatus] = useState<ProView['status'] | 'all'>('all'), [dept, setDept] = useState<DeptId | null>(null), [n, setN] = useState(8);
  const net = useMemo(() => new Map(pool.map((p) => { if (!s) return [p.id, 0]; const plan = hiring(s, [asMember(p, p.direct ? p.ask : Math.max(p.fair, p.min))], now); return [p.id, plan.gain - plan.pay]; })), [pool, s, now]);
  const ready = (p: ProView) => p.direct || (s !== null && wantsMet(p.talent, listing(s))); // 請得到的排前面
  const others = pool.filter((p) => !p.mine), list = others.filter((p) => (status === 'all' || p.status === status) && (!dept || talentById.get(p.talent)!.dept === dept)).sort((a, b) => Number(b.walk > 0) - Number(a.walk > 0) || ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || Number(ready(b)) - Number(ready(a)) || net.get(b.id)! - net.get(a.id)!);
  return (
    <section className="card poolcard"><header><b>人才池</b><small>全城 {others.length} 位</small></header>
      <div className="filters">
        <label><span>狀態</span><select value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setN(8); }}>{(['all', ...ORDER] as const).map((k) => <option key={k} value={k}>{k === 'all' ? '全部' : STATUS[k].name}（{k === 'all' ? others.length : others.filter((p) => p.status === k).length}）</option>)}</select></label>
        <label><span>部門</span><select value={dept ?? ''} onChange={(e) => { setDept((e.target.value || null) as DeptId | null); setN(8); }}><option value="">全部</option>{DEPT_IDS.map((d) => <option key={d} value={d}>{DEPTS[d].name}</option>)}</select></label>
      </div>
      {status !== 'all' && <p className="hint">{STATUS[status].about}。</p>}
      {!pool.length ? <p className="hint">載入中…</p> : !list.length ? <p className="hint">現在沒有這種狀態的人。</p> : <ul className="cands">{list.slice(0, n).map((p) => <Row key={p.id} p={p} />)}</ul>}
      {list.length > n && <button className="link" onClick={() => setN(n + 12)}>再看 {Math.min(12, list.length - n)} 位</button>}
      <p className="hint">只想快點補人？<button className="link" onClick={() => openHire()}>招募一般員工</button>，付錢馬上報到。</p>
    </section>
  );
}

// ───────── 要你處理的事 ─────────

export const letGo = async (p: ProView, name = nameOf(p)) => { const has = (p.contest?.offers.length ?? 0) > 0; if (await ask({ title: `讓${name}離開？`, yes: '讓他走', danger: true, lines: [{ text: has ? '他會馬上去條件最好的那一家' : '他會回到人才池找工作，別人可以請他', tone: 'down' }, { text: '他的星等會跟著他走', tone: 'down' }] }) && await act('talent/let-go', { id: p.id })) { report(`${name}離開了`); return true; } return false; };
export function Urgent() {
  const me = useStore((s) => s.me)!, now = useStore((s) => s.now), hot = me.mates.filter((p) => p.contest), waiting = me.mates.filter((p) => p.idle), walk = me.bids.filter((p) => p.walk), bids = me.bids.filter((p) => !p.walk);
  if (!hot.length && !waiting.length && !walk.length && !bids.length) return null;
  const stay = async (p: ProView, pay: number) => { if (await act(p.own!.quit ? 'talent/stay' : 'talent/raise', { id: p.id, pay })) report(`${nameOf(p)}加薪到每小時 ${wage(pay)}`); };
  return (
    <section className="card poaching"><header><b>要你決定</b></header>
      {hot.map((p) => { const own = p.own!, top = p.contest!.offers[0], pay = own.quit || own.keep; return <div key={p.id} className="lead hot"><TalentCard id={p.talent} star={p.star} /><div><b>{own.quit ? `${nameOf(p)}想離職` : `有人在挖你的${nameOf(p)}`}{own.quit > 0 && <Level v={own.level} />}</b><p>{own.quit ? <>{own.why && `${own.why}。`}{own.level === 2 ? '加多少薪水都留不住了。' : <>加到每小時 <strong>{wage(own.quit)}</strong> 才肯留。</>}</> : <>最高的條件 {top?.score} 分，他對你 {p.stay} 分。{own.keep && own.keep > p.pay ? <>加到每小時 <strong>{wage(own.keep)}</strong> 就留得住。</> : own.keep ? '目前他比較想留下來。' : '加薪也留不住了。'}</>}現在是 {wage(p.pay)}，剩 {span(p.contest!.until - now)}</p><div className="pair even">{own.quit > 0 && own.level === 2 ? null : pay && pay > p.pay ? <button className="cta" onClick={() => void stay(p, pay)}>加薪留人</button> : <button className="cta" disabled>不用加薪</button>}<button className="cta ghost" onClick={() => void letGo(p)}>讓他走</button></div></div></div>; })}
      {waiting.map((p) => <div key={p.id} className="lead"><TalentCard id={p.talent} star={p.star} /><div><b>{nameOf(p)}在家等座位</b><p>再 {span(p.idle - now)}沒班可上，他就會去找別的工作。</p><div className="pair even"><button className="cta" onClick={() => void act('studio/assign', { id: p.id }).then((r) => r && report(`${nameOf(p)}來上班了`))}>請來上班</button><button className="cta ghost" onClick={() => goTab('expand')}>去加蓋</button></div></div></div>)}
      {walk.map((p) => <div key={p.id} className="lead"><TalentCard id={p.talent} star={p.star} /><div><b>{nameOf(p)}主動來應徵</b><p>他要每小時 <strong>{wage(p.ask)}</strong>，比行情便宜，只等你 {span(p.walk - now)}。</p><div className="does"><Moves p={p} /></div></div></div>)}
      {bids.map((p) => { const k = p.contest!, mine = k.offers.find((o) => o.mine)!, lead = k.offers[0]!.mine; return <div key={p.id} className="line bidline"><button className="pic" aria-label={`看${nameOf(p)}的資料`} onClick={() => set({ card: { pro: p.id } })}><TalentFace id={p.talent} /></button><span><b>正在搶「{nameOf(p)}」</b><small>你 {mine.score} 分，{lead ? '目前最高' : `「${k.offers[0]!.name}」${k.offers[0]!.score} 分領先`}・剩 {span(k.until - now)}</small></span><button className={lead ? 'chip' : 'cta'} onClick={() => void bidFor(p)}>{lead ? '看戰況' : '提高條件'}</button></div>; })}
    </section>
  );
}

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
        <p className="hint">現在是 {Math.round(s.brand)}，會慢慢靠近平常的水準。被買壞消息、查稅、強制收買、背刺或挑撥被抓，都會馬上扣形象；好消息和形象廣告會加分。</p>
        <p className="hint">形象越好，搶人越有利，開價越低，人才越忠心，也越多人主動應徵。現在平均一天 {walkRate(s.brand).toFixed(1)} 人。</p>
        <div className="acts one"><button className="cta big" onClick={() => close(true)}>知道了</button></div>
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
      <div className="line"><small>{tint(`形象廣告：形象 +${CAREER.adGain}，一天一次`)}</small><Confirm className="chip" disabled={wait > 0 || s.treasury < s.adCost} about={{ title: '打形象廣告？', yes: '刊登', lines: [{ text: `公司現金 −${int(s.adCost)}`, tone: 'down' }, { text: `公司形象 +${CAREER.adGain}，人才比較想來、更多人主動應徵`, tone: 'up' }] }} onRun={() => void act('studio/image').then((r) => r && report('廣告登出去了，形象變好了'))}>{wait > 0 ? `${span(wait)}後` : int(s.adCost)}</Confirm></div>
    </section>
  );
}

