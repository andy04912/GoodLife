// 人才網：抽履歷、談薪水、挖角、強制收買、挑撥，以及公司形象與留人。
import { useState } from 'react';
import type { LeadView, StudioView } from '../../shared/api.ts';
import { POACH, copiesOf, signingFee } from '../../shared/arena.ts';
import { CAREER, brandGoal, brandParts, brandWord, dealChance, fairPay, loyaltyWord, walkRate } from '../../shared/career.ts';
import { DEPTS, floorTimeMs, headcount, hireCost, marketBoost, offlineCapMs, seats, talentPay, trainCost, worthHiring, type Staffing } from '../../shared/economy.ts';
import { GACHA, RARITY, skillText, talentById, type Member } from '../../shared/talents.ts';
import type { DrawnCard } from '../../shared/api.ts';
import { TalentFace } from './Emblem.tsx';
import { gapOf, openHire } from './Hire.tsx';
import { ask, askAmount, openModal, tell } from './Modal.tsx';
import { TalentCard, hiring, memberOf, mineNow, workplace } from './Talent.tsx';
import { act, get, goTab, int, set, span, toast, useStore, wage, type Me } from './store.ts';
import { Confirm } from './ui.tsx';

const nameOf = (id: string) => talentById.get(id)!.name;
/** 簽下這份履歷之後，他在公司裡的樣子。 */
const asMember = (me: Me, l: LeadView): Member => ({ id: l.talent, star: Math.min(GACHA.maxStar, (me.talents[l.talent] ?? 0) + 1), pay: l.ask });
/** 照開價簽下來會讓公司多賺的人。 */
export const goodLeads = (me: Me, s: StudioView | null) => (s ? worthHiring(s, me.leads.filter((l) => !l.from && !mineNow(me, l.talent)).map((l) => asMember(me, l)), seats(s.floors) - headcount(s), s.cycle).map((m) => m.id) : []);
export async function signGood(ids: string[]) {
  const r = await act<{ joined: string[] }>('talent/sign-many', { talents: ids });
  if (r) toast(`${r.result.joined.map(nameOf).slice(0, 3).join('、')}${r.result.joined.length > 3 ? `等 ${r.result.joined.length} 位` : ''}來上班了`);
  return r;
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

// ───────── 公司形象 ─────────

export const Bar = ({ v, tone, mark }: { v: number; tone: 'good' | 'mid' | 'bad'; mark?: number }) => <span className={`bar ${tone}`}><i style={{ width: `${Math.max(2, Math.min(100, v))}%` }} />{mark !== undefined && <em style={{ left: `${Math.min(99, mark)}%` }} />}</span>;
const toneOf = (v: number, lo: number, hi: number) => (v >= hi ? 'good' : v >= lo ? 'mid' : 'bad') as 'good' | 'mid' | 'bad';
const staffing = (s: StudioView) => ({ ...s, listed: s.status === 'listed' });
function explainBrand(s: StudioView) {
  void openModal({
    title: '公司形象怎麼來的',
    body: (close) => (
      <>
        <ul className="bill">{brandParts(staffing(s)).map((x) => <li key={x.name} className={x.v < 0 ? 'down' : ''}><span>{x.name}</span><b>{x.v > 0 ? '+' : '−'}{Math.abs(x.v)}</b></li>)}<li className="sum"><span>平常的水準</span><b>{Math.round(brandGoal(staffing(s)))}</b></li></ul>
        <p className="hint">現在是 {Math.round(s.brand)}，會慢慢靠近平常的水準。被買壞消息、查稅、強制收買、背刺或挑撥被抓，都會馬上扣形象；好消息和形象廣告會加分。</p>
        <p className="hint">形象越好，人才開價越低、越忠心，也越多人主動應徵。現在平均一天 {walkRate(s.brand).toFixed(1)} 人。</p>
        <div className="acts one"><button className="cta big" onClick={() => close(true)}>知道了</button></div>
      </>
    ),
  });
}
function Brand({ s }: { s: StudioView }) {
  const now = useStore((x) => x.now), wait = s.adAt - now, goal = brandGoal(staffing(s));
  return (
    <section className="card brandcard"><header><b>公司形象</b><button className="link" onClick={() => explainBrand(s)}>怎麼來的</button></header>
      <div className="score"><strong>{Math.round(s.brand)}</strong><span><b>{brandWord(s.brand)}</b><small>{goal > s.brand + 1.5 ? '正在變好' : goal < s.brand - 1.5 ? '正在變差' : '穩定'}・平均一天 {walkRate(s.brand).toFixed(1)} 人主動應徵</small></span></div>
      <Bar v={s.brand} tone={toneOf(s.brand, 40, 62)} mark={goal} />
      <div className="line"><small>形象廣告：形象 +{CAREER.adGain}，一天一次</small><Confirm className="chip" disabled={wait > 0 || s.treasury < s.adCost} about={{ title: '打形象廣告？', yes: '刊登', lines: [{ text: `公司現金 −${int(s.adCost)}`, tone: 'down' }, { text: `公司形象 +${CAREER.adGain}，人才開價變低、更多人來應徵`, tone: 'up' }] }} onRun={() => void act('studio/image').then((r) => r && toast('廣告登出去了，形象變好了'))}>{wait > 0 ? `${span(wait)}後` : int(s.adCost)}</Confirm></div>
    </section>
  );
}

// ───────── 抽履歷 ─────────

function Recruit() {
  const me = useStore((s) => s.me)!, s = me.studio, n = me.resumes, price = s?.resumePrice ?? null, [busy, setBusy] = useState(false), [odds, setOdds] = useState(false), pay = n < 1, gap = s && price !== null ? gapOf(s, price) : 0;
  const draw = async (times: number) => {
    if (pay && s && price !== null && gap && !await ask({ title: `用個人現金補 ${int(gap)}？`, text: `登徵才廣告要 ${int(price)}，公司現金只有 ${int(s.treasury)}。`, yes: '補上', lines: [{ text: `個人現金 −${int(gap)}`, tone: 'down' }, { text: '拿到一份履歷', tone: 'up' }] })) return;
    setBusy(true);
    const r = await act<DrawnCard[]>('talent/draw', { times, own: gap > 0 });
    if (r) set({ drawn: r.result });
    setBusy(false);
  };
  return (
    <section className="recruit">
      <header><h2>抽履歷</h2><span className="resume">徵才券 <b>{n}</b></span></header>
      <div className="draws"><button className="cta" disabled={busy || (pay && (!s || price === null || gap > me.cash))} onClick={() => void draw(1)}>抽一份<small>{pay ? (price === null ? '今天抽完了' : `花 ${int(price)}`) : '1 張徵才券'}</small></button><button className="cta big" disabled={busy || n < 10} onClick={() => void draw(10)}>抽十份<small>10 張徵才券</small></button></div>
      <p className="hint">抽到履歷，才有機會跟他談。照他開的薪水一定成，也可以殺價。還沒有工作的直接談；在別人公司的要用挖的，比較貴。</p>
      <p className="hint">再 {GACHA.srPity - me.pity.sr} 份必有史詩以上，再 {GACHA.ssrPity - me.pity.ssr} 份必有傳說。<button className="link" aria-expanded={odds} onClick={() => setOdds(!odds)}>機率</button></p>
      {odds && <p className="hint">{(['SSR', 'SR', 'R'] as const).map((r) => `${RARITY[r].name} ${Math.round(RARITY[r].rate * 100)}%`).join('、')}。傳說全城只有一位，史詩現在各 {copiesOf('SR', me.players)} 位，稀有不限量。史詩和傳說有 {POACH.busy * 100}% 的機率是別人的員工。抽到自己的人會直接升星；滿星後，傳說退 {RARITY.SSR.refund} 張徵才券、史詩退 {RARITY.SR.refund} 張，稀有改發獎金給公司。第一次抽到的稀有人才保證是業務。</p>}
      {s && <p className="hint">只想快點補人？<button className="link" onClick={() => openHire()}>招募一般員工</button>，付錢馬上報到。</p>}
    </section>
  );
}

// ───────── 談判桌 ─────────

function Haggle({ l, s, close }: { l: LeadView; s: StudioView; close: (ok: boolean) => void }) {
  const [rate, setRate] = useState(85), [busy, setBusy] = useState(false), [left, setLeft] = useState(l.left), [said, setSaid] = useState(''), pay = Math.round(l.ask * rate) / 100, chance = dealChance(pay, l.ask, s.brand);
  const go = async () => {
    setBusy(true);
    const r = await act<{ state: 'signed' | 'refused' | 'gone'; left: number }>('talent/sign', { talent: l.talent, pay });
    setBusy(false);
    if (!r) return close(false);
    if (r.result.state === 'signed') { close(true); void welcome(l.talent, pay); } else if (r.result.state === 'gone') { close(false); void tell('談判破局', [{ text: `${nameOf(l.talent)}拿起履歷走了`, tone: 'down' }], { text: '殺價三次都沒成，他不想再談了。之後還有機會再抽到他。' }); } else { setLeft(r.result.left); setSaid(['「這個數字，我很難跟家裡交代。」', '「隔壁公司開得比較高喔。」', '「再加一點，我明天就來上班。」'][r.result.left % 3]!); }
  };
  return (
    <div className="haggle">
      <TalentCard id={l.talent} star={0} />
      <div><p className="quote">{said || `「我的行情是每小時 ${wage(l.ask)}。」`}</p>
        <p>開價 <b className="offerpay">{wage(pay)}</b>／時（他要的 {rate}%）</p><input type="range" aria-label="開價" min={CAREER.low * 100} max={100} value={rate} onChange={(e) => setRate(Number(e.target.value))} />
        <p className="odds">成功率 <b className={chance > 0.6 ? 'good' : chance < 0.35 ? 'badc' : ''}>{Math.round(chance * 100)}%</b><small>還能談 {left} 次，全部失敗他就走了。殺越低，來了之後越不忠心。</small></p></div>
      <div className="acts"><button className="cta big ghost" onClick={() => close(false)}>先不談</button><button className="cta big" disabled={busy} onClick={() => void go()}>就這個價</button></div>
    </div>
  );
}
const welcome = (id: string, pay: number) => tell(`${nameOf(id)}簽約了！`, [{ text: `薪水每小時 ${wage(pay)}`, tone: 'up' }, workplace(get().me!, id) ? { text: '已經到公司報到', tone: 'up' } : { text: '公司座位滿了，他先在家等', tone: 'down' }], { tone: 'gold', text: `「${talentById.get(id)!.quote}」` });

async function bidFor(l: LeadView, s: StudioView, star: number) {
  const firms = get().me!.studios, t = talentById.get(l.talent)!, next = Math.min(GACHA.maxStar, star + 1), most = Math.max(l.min, Math.floor(s.treasury / POACH.signing));
  const pay = await askAmount({
    title: `高薪挖角${t.name}`, min: l.min, max: most, start: l.min, decimal: true, yes: '出價', quick: [['最低', l.min], ['兩倍', Math.ceil(l.pay * 2)], ['五倍', Math.ceil(l.pay * 5)]],
    text: <>他在{l.company ? `「${l.company}」上班` : '家待業'}，老闆是{l.boss}，薪水每小時 {wage(l.pay)}。{l.company ? '對方一天內可以加薪留人，沒加他就過來。' : '沒有人留他，出價就會來。'}</>,
    preview: (n) => n >= l.min && <>簽約金 <b>{int(signingFee(firms, l.talent, next, n))}</b>，公司現金有 {int(s.treasury)}。沒挖到會全額退還，再送你 {POACH.swap[t.rarity as 'SR' | 'SSR']} 張徵才券。</>,
  });
  if (pay === null) return;
  const r = await act<{ state: 'won' | 'kept' | 'waiting'; pay: number }>('talent/bid', { at: s.id, talent: l.talent, from: l.from, pay });
  if (!r) return;
  if (r.result.state === 'won') await welcome(l.talent, pay);
  else if (r.result.state === 'kept') await tell('對方立刻加薪留人', [{ text: `${l.boss}要多付薪水，每小時 ${wage(pay)}`, tone: 'up' }, { text: '簽約金退回，另外換成徵才券', tone: 'up' }]);
  else await tell('出價送出了', [{ text: `${l.boss}有一天可以決定要不要加薪到 ${wage(pay)}`, tone: 'up' }], { text: '時間到沒回應，他就會來你的公司上班。' });
}
async function buyOut(l: LeadView, s: StudioView) {
  if (!await ask({ title: `強制收買${nameOf(l.talent)}？`, danger: true, yes: `付 ${int(l.buyout)}`, text: '替他付清違約金，馬上過來，對方不能留人。', lines: [{ text: `公司現金 −${int(l.buyout)}`, tone: 'down' }, { text: `薪水每小時 ${wage(Math.ceil(l.pay * 15) / 10)}`, tone: 'down' }, { text: '他不是自願來的，忠誠度可能很低，容易再跑掉', tone: 'down' }, { text: '公司形象 −5', tone: 'down' }] })) return;
  const r = await act<{ loy: number; pay: number }>('talent/buyout', { at: s.id, talent: l.talent });
  if (r) await tell(`${nameOf(l.talent)}被你買過來了`, [{ text: `薪水每小時 ${wage(r.result.pay)}`, tone: 'up' }, { text: `忠誠度 ${r.result.loy}（${loyaltyWord(r.result.loy)}）${r.result.loy < CAREER.openAt ? '，最好快點加薪安撫' : ''}`, tone: r.result.loy < CAREER.openAt ? 'down' : 'up' }]);
}
async function stirUp(l: LeadView) {
  const me = get().me!;
  if (!await ask({ title: `挑撥${nameOf(l.talent)}和老闆？`, yes: `花 ${int(l.stir)}`, text: '放話讓他對現在的老闆失望。忠誠度低於 40，合約就綁不住他，可以直接高薪挖角。', lines: [{ text: `出手預算 −${int(l.stir)}（你有 ${int(me.purse)}）`, tone: 'down' }, { text: `忠誠度 −${CAREER.stir.hit[0]}～${CAREER.stir.hit[1]}，現在是 ${l.loy}`, tone: 'up' }, { text: `${CAREER.stir.caught * 100}% 機率被抓到，公司形象 −6，全城都會知道`, tone: 'down' }] })) return;
  const r = await act<{ hit: number; caught: boolean; loy: number; open: boolean }>('talent/stir', { talent: l.talent });
  if (r) await tell(r.result.caught ? '被抓到了！' : '話傳出去了', [{ text: `${nameOf(l.talent)}的忠誠度掉到 ${r.result.loy}`, tone: 'up' }, ...(r.result.open ? [{ text: '合約綁不住他了，可以直接挖', tone: 'up' as const }] : []), ...(r.result.caught ? [{ text: '公司形象 −6，對方也知道是你', tone: 'down' as const }] : [])], { tone: r.result.caught ? 'danger' : undefined });
}
const drop = async (l: LeadView) => { const r = await act<{ refund: number }>('talent/drop', { talent: l.talent, from: l.from }); if (r) toast(r.result.refund ? `換成 ${r.result.refund} 張徵才券` : '這份履歷先放掉了'); };

function Candidate({ l }: { l: LeadView }) {
  const me = useStore((s) => s.me)!, now = useStore((s) => s.now), s = me.studio, t = talentById.get(l.talent)!, m = asMember(me, l), plan = s ? hiring(s, [m], now) : null, net = plan ? plan.gain - plan.pay : 0, extra = s && net < 0 ? perks(s, m) : [], full = s ? headcount(s) >= seats(s.floors) : true;
  return (
    <li className={l.from ? 'taken' : ''}>
      <button className="pic" aria-label={`看${t.name}的資料`} onClick={() => set({ card: { talent: l.talent } })}><TalentCard id={l.talent} star={me.talents[l.talent] ?? 0} /></button>
      <div className="who3">
        <p className="nm"><b>{t.name}</b><i className={`rar ${t.rarity}`}>{RARITY[t.rarity].name}</i>{l.walk && <i className="tag">主動應徵</i>}</p>
        <p className="sub">{DEPTS[t.dept].name}・{skillText(m)}</p>
        {l.from ? <p className="sub">在{l.company ? `「${l.company}」` : '家待業'}，老闆 {l.boss}，薪水 {wage(l.pay)}／時。{l.company && <>忠誠度 <b>{l.loy}</b>（{loyaltyWord(l.loy)}），{l.term > now ? `合約剩 ${span(l.term - now)}` : '沒有合約'}。</>}</p>
          : <p className="sub">要 <b className="want">{wage(l.ask)}</b>／時{plan && (net >= 0 ? <>，來了每小時<b className="good">多賺 {int(net)}</b></> : extra.length ? <>。他不直接帶進營收，<b className="good">{extra.join('、')}</b></> : <>。公司還小，他多賺的錢<b className="badc">不夠付他的薪水</b></>)}。{l.left < CAREER.tries && `還能談 ${l.left} 次。`}</p>}
        <div className="does">
          {!s ? <button className="cta" onClick={() => goTab('company')}>先開公司</button> : l.from ? (
            <>
              <button className="cta" disabled={l.bound} onClick={() => void bidFor(l, s, me.talents[l.talent] ?? 0)}>{l.bound ? '合約綁住了' : `高薪挖角 ${wage(l.min)} 起`}</button>
              <button className="chip" disabled={s.treasury < l.buyout} onClick={() => void buyOut(l, s)}>強制收買 {int(l.buyout)}</button>
              {l.company && <button className="chip" onClick={() => void stirUp(l)}>挑撥 {int(l.stir)}</button>}
              <button className="link" onClick={() => void drop(l)}>換 {POACH.swap[t.rarity as 'SR' | 'SSR']} 張徵才券</button>
            </>
          ) : (
            <>
              <button className={net >= 0 || !plan ? 'cta' : 'cta ghost'} onClick={() => void act('talent/sign', { talent: l.talent, pay: l.ask }).then((r) => r && void welcome(l.talent, l.ask))}>簽約 {wage(l.ask)}{full && '（先在家等）'}</button>
              <button className="chip" onClick={() => void openModal({ title: `跟${t.name}談薪水`, body: (close) => <Haggle l={l} s={s} close={close} /> })}>殺價</button>
              <button className="link" onClick={() => void drop(l)}>不要了</button>
            </>
          )}
          <small className="til">剩 {span(l.until - now)}</small>
        </div>
      </div>
    </li>
  );
}
function Candidates() {
  const me = useStore((s) => s.me)!, s = me.studio, good = goodLeads(me, s), [busy, setBusy] = useState(false), net = new Map(me.leads.map((l) => { const p = s ? hiring(s, [asMember(me, l)], 0) : null; return [l, p ? p.gain - p.pay : 0]; })), list = [...me.leads].sort((a, b) => Number(good.includes(b.talent)) - Number(good.includes(a.talent)) || net.get(b)! - net.get(a)!), [all, setAll] = useState(false);
  return (
    <section className="card"><header><b>手上的履歷</b><small>{list.length ? `${list.length} 份` : ''}</small></header>
      {good.length > 0 && <button className="cta big" data-guide="sign" disabled={busy} onClick={() => { setBusy(true); void signGood(good).then(() => setBusy(false)); }}>一次簽下最划算的 {good.length} 位</button>}
      {!list.length ? <p className="hint">還沒有履歷。抽履歷，或提高公司形象等人自己上門。</p> : <ul className="cands">{(all ? list : list.slice(0, 5)).map((l) => <Candidate key={`${l.talent}${l.from}`} l={l} />)}</ul>}
      {list.length > 5 && <button className="link" onClick={() => setAll(!all)}>{all ? '收起來' : `看全部 ${list.length} 份`}</button>}
    </section>
  );
}

// ───────── 要你處理的事 ─────────

function Urgent() {
  const me = useStore((s) => s.me)!, now = useStore((s) => s.now), incoming = me.poaches.filter((p) => p.incoming), mine = me.poaches.filter((p) => !p.incoming);
  if (!me.poaches.length && !me.quits.length) return null;
  const answer = async (id: number, stay: boolean, name: string, pay: number, other: string) => { if (!stay && !await ask({ title: `讓${name}走？`, yes: '放手', danger: true, lines: [{ text: `${name}會跳槽到${other}那邊`, tone: 'down' }, { text: '你的星等會保留，另外補償你徵才券', tone: 'up' }] })) return; if (await act('talent/answer', { id, stay })) toast(stay ? `${name}留下來了，薪水每小時 ${wage(pay)}` : `${name}跳槽了`); };
  const quit = async (id: string, stay: boolean, pay: number) => { if (!stay && !await ask({ title: `讓${nameOf(id)}離職？`, yes: '讓他走', danger: true, lines: [{ text: '他會回到市場，別人可以請他', tone: 'down' }, { text: '你的星等會保留', tone: 'up' }] })) return; if (await act('talent/quit', { talent: id, stay })) toast(stay ? `${nameOf(id)}留下來了，薪水每小時 ${wage(pay)}` : `${nameOf(id)}離職了`); };
  return (
    <section className="card poaching"><header><b>要你決定</b></header>
      {me.quits.map((q) => <div key={q.talent} className="lead hot"><TalentCard id={q.talent} star={me.talents[q.talent] ?? 1} /><div><b>{nameOf(q.talent)}想離職</b><p>要加到每小時 <strong>{wage(q.ask)}</strong> 才肯留，現在是 {wage(memberOf(me, q.talent).pay ?? 0)}。剩 {span(q.until - now)}</p><div className="pair even"><button className="cta" onClick={() => void quit(q.talent, true, q.ask)}>加薪慰留</button><button className="cta ghost" onClick={() => void quit(q.talent, false, q.ask)}>讓他走</button></div></div></div>)}
      {incoming.map((p) => { const t = talentById.get(p.talent)!; return <div key={p.id} className="lead hot"><TalentCard id={p.talent} star={me.talents[p.talent] ?? 1} /><div><b>{p.other}要挖你的{t.name}</b><p>開每小時 <strong>{wage(p.pay)}</strong>，現在是 {wage(me.pay[p.talent] ?? RARITY[t.rarity].pay)}。剩 {span(p.until - now)}</p><div className="pair even"><button className="cta" onClick={() => void answer(p.id, true, t.name, p.pay, p.other)}>加薪留人</button><button className="cta ghost" onClick={() => void answer(p.id, false, t.name, p.pay, p.other)}>讓他走</button></div></div></div>; })}
      {mine.map((p) => <p key={p.id} className="hint">你出價每小時 {wage(p.pay)} 挖{p.other}的{nameOf(p.talent)}，等對方回應，剩 {span(p.until - now)}</p>)}
    </section>
  );
}

// ───────── 我的人才 ─────────

export function MyTalents() {
  const me = useStore((s) => s.me)!, now = useStore((s) => s.now), ids = Object.keys(me.talents).filter((id) => mineNow(me, id)), rows = ids.map((id) => ({ id, at: workplace(me, id), b: me.bonds[id] ?? { loy: 60, until: 0 } })).sort((a, b) => Number(!a.at) - Number(!b.at) || a.b.loy - b.b.loy);
  const low = me.studios.flatMap((c) => c.team.map((m) => ({ now: talentPay(m), fair: fairPay(c, m.id, m.star) }))).filter((x) => x.fair > x.now), more = low.reduce((n, x) => n + x.fair - x.now, 0);
  if (!rows.length) return <p className="hint">還沒有人才。抽履歷，談成了就會出現在這裡。</p>;
  return (
    <>
      <label className="toggle"><input type="checkbox" checked={me.guard} onChange={(e) => void act('talent/guard', { on: e.target.checked })} />有人來挖角或想離職時，自動加薪留人<small>最多加到他每小時幫你多賺的六成，超過就通知你決定</small></label>
      {low.length > 0 && <div className="line under"><small>{low.length} 位的薪水低於行情，會越來越想走</small><Confirm className="chip" about={{ title: '全部加到行情？', yes: '加薪', lines: [{ text: `${low.length} 位加薪，每小時多付 ${wage(more)}`, tone: 'down' }, { text: '忠誠度馬上提高，也比較不會離職', tone: 'up' }] }} onRun={() => void act<{ n: number }>('talent/raise-all').then((r) => r && toast(`${r.result.n} 位加薪了`))}>全部加到行情</Confirm></div>}
      <ul className="mates">{rows.map(({ id, at, b }) => <li key={id}><button onClick={() => set({ card: { talent: id } })}><TalentFace id={id} /><span className="who2"><b>{nameOf(id)}<i className="st">{'★'.repeat(me.talents[id]!)}</i></b><small>{at ? `${at.name}・${wage(memberOf(me, id).pay ?? RARITY[talentById.get(id)!.rarity].pay)}／時` : '在家待命'}{at && (b.until > now ? `・合約剩 ${span(b.until - now)}` : '・沒有合約')}</small></span>{at ? <span className="loy"><small>忠誠 {Math.round(b.loy)}・{loyaltyWord(b.loy)}</small><Bar v={b.loy} tone={toneOf(b.loy, CAREER.openAt, 55)} /></span> : <em>›</em>}</button></li>)}</ul>
    </>
  );
}

export const TalentNet = () => { const s = useStore((x) => x.me!.studio); return <><Urgent /><Recruit /><Candidates />{s && <Brand s={s} />}</>; };
