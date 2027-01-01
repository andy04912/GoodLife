// 要玩家決定的事：頁面上只列清單，點開才看詳細。每個選項的結果都一條一條列出來，看完再選。
import { useState, type ReactNode } from 'react';
import type { DecideResult, HandleResult, LeaveView, MegaView, OfferView, ProView, StudioView, TroubleView } from '../../shared/api.ts';
import { BONUS, LEAVE, bonusCost, bonusGain } from '../../shared/career.ts';
import { DEPTS, headcount, personPay, seats } from '../../shared/economy.ts';
import { personInfo, talentById } from '../../shared/talents.ts';
import { calm } from './effects.ts';
import { PersonFace, TalentFace } from './Emblem.tsx';
import { fund, gapOf } from './Hire.tsx';
import { tint } from './jsx/paint.ts';
import { openModal, report } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { guardTodos } from './Gang.tsx';
import { plotTodos } from './Tricks.tsx';
import { Facts2, Points } from './Table.tsx';
import { Who, bidFor, gainOf, haggle, letGo, signAt } from './Pool.tsx';
import { Seats } from './Swap.tsx';
import { act, get, goTab, int, manage, set, span, suspense, useStore, wage, lackOf } from './store.ts';

// ───────── 詳細視窗 ─────────

type Line = { text: string };
export interface Choice {
  label: string;
  yes: string; // 選了之後，下面按鈕寫什麼
  off?: string; // 不能選的原因
  chance?: number; // 看機率的才有
  pity?: number; // 成功率裡有多少是連敗加的
  sure?: Line[]; // 一定會發生
  win?: Line[];
  lose?: Line[];
  danger?: boolean;
  run: () => void | Promise<void>;
}
/** 「公司形象 −6」拆成名稱與數字，對齊排好；後面的補充（例如 8 小時）放在旁邊。 */
export function parts(text: string): [string, string, string] {
  const m = /^(.*?) ?([−+＋]\d[\d,.]*(?:[～~][\d,.]+)?(?:%| ?[萬億])?|[\d,.]+ → [\d,.]+)(.*)$/.exec(text);
  return m && m[1] ? [m[1], m[2]!, m[3]!.replace(/^[，、。 ]+/, '')] : [text, '', ''];
}
const Fate = ({ kind, title, list }: { kind: 'sure' | 'win' | 'lose' | 'miss'; title: ReactNode; list: Line[] }) => (
  <section className={`fate ${kind}`}><h4>{title}</h4><ul>{list.map((x, i) => { const [name, value, note] = parts(x.text); return <li key={i}><span>{name}</span>{value && <b>{tint(value, { label: name })}</b>}{note && <small>{note}</small>}</li>; })}</ul></section>
);
export function Decision({ text, face, choices, miss, tip, until, close }: { until: number; text?: ReactNode; face?: ReactNode; choices: Choice[]; miss?: { title: string; list: Line[] }; tip?: string; close: () => void }) {
  const [pick, setPick] = useState<number | null>(null), [busy, setBusy] = useState(false), now = useStore((x) => x.now), c = pick === null ? null : choices[pick]!;
  return (
    <div className="decide">
      {face}{text && <div className="says">{text}</div>}
      <div className="options" role="radiogroup" aria-label="怎麼做">{choices.map((x, i) => (
        <button key={i} type="button" role="radio" aria-checked={pick === i} disabled={busy || Boolean(x.off)} onClick={() => setPick(i)}>
          <span className="opt"><i aria-hidden="true" /><b>{x.label}</b>{x.off ? <em>{x.off}</em> : x.chance !== undefined && <em>成功率 {Math.round(x.chance * 100)}%{x.pity ? <small>連敗 {tint(`+${Math.round(x.pity * 100)}%`, { label: '成功率' })}</small> : null}</em>}</span>
          {x.sure && x.sure.length > 0 && <Fate kind="sure" title="結果" list={x.sure} />}
          {x.win && <Fate kind="win" title="✓ 成功" list={x.win} />}
          {x.lose && <Fate kind="lose" title="✗ 失敗" list={x.lose} />}
        </button>
      ))}</div>
      <p className="timeleft">還有 {span(until - now)}可以決定</p>
      {miss && <Fate kind="miss" title={miss.title} list={miss.list} />}
      {tip && <Points list={tip.split(/[。；]/)} />}
      <Foot><button className="cta big ghost" onClick={close}>先不決定</button><button className={c?.danger ? 'cta big risk' : 'cta big'} disabled={!c || busy} onClick={() => { setBusy(true); void Promise.resolve(c!.run()).finally(() => setBusy(false)); }}>{c ? c.yes : '先選一個'}</button></Foot>
    </div>
  );
}
const Gone = ({ close }: { close: () => void }) => <><p className="says">這件事已經過去了。</p><Foot kind="one"><button className="cta big" onClick={close}>知道了</button></Foot></>;
const NOTHING: Line[] = [{ text: '沒事，不用花錢' }];

// ───────── 公司出狀況 ─────────

function TroubleBox({ firm, close }: { firm: number; close: () => void }) {
  const s = useStore((x) => x.me?.studios.find((k) => k.id === firm) ?? null), me = useStore((x) => x.me!), t = s?.trouble;
  if (!s || !t) return <Gone close={close} />;
  const run = async (i: number, w: TroubleView['ways'][number]) => {
    const r = await act<HandleResult>('studio/handle', { choice: i, own: w.cost > s.treasury, at: s.id });
    if (r) { close(); void report(r.result.win ? '處理好了' : '搞砸了', !r.result.win, { text: `${s.name}${r.result.text}。`, list: r.result.effects }); }
  };
  return <Decision close={close} until={t.until} text={t.text} tip={t.tip} miss={{ title: t.slack > 0 ? `時間到沒處理（連續第 ${t.slack + 1} 次，罰更重）` : '時間到沒處理', list: t.late }} choices={t.ways.map((w, i): Choice => ({
    label: w.label, run: () => run(i, w), off: lackOf(me, gapOf(s, w.cost)) ? `還差 ${int(lackOf(me, gapOf(s, w.cost)))}` : undefined,
    ...(w.chance < 1 ? { yes: '賭了', danger: true, chance: w.chance, win: w.good.length ? w.good : NOTHING, lose: w.bad } : { yes: w.cost ? '付錢處理' : '就這麼辦', sure: [...(w.cost ? [{ text: `公司現金 −${int(w.cost)}` }] : []), ...(w.cost > s.treasury ? [{ text: `不夠的從個人現金補 −${int(Math.ceil(w.cost - s.treasury))}` }] : []), ...w.good] }),
  }))} />;
}
export const openTrouble = (s: StudioView) => void openModal({ title: s.trouble!.title, body: (close) => <TroubleBox firm={s.id} close={() => close(false)} /> });

// ───────── 突發抉擇 ─────────

const TIER = { safe: '穩穩來', risky: '賭一把', insane: '全押' } as const;
function OfferBox({ firm, close }: { firm: number; close: () => void }) {
  const s = useStore((x) => x.me?.studios.find((k) => k.id === firm) ?? null), me = useStore((x) => x.me!), o = s?.offer;
  if (!s || !o) return <Gone close={close} />;
  const run = async (i: number, c: OfferView['choices'][number]) => {
    close();
    set({ reveal: { label: c.label, result: null } });
    const r = await suspense<DecideResult>('studio/decide', { choice: i, at: s.id, ...(c.tier === 'buy' && { own: c.loss > s.treasury }) }, c.tier === 'safe' || c.tier === 'buy' || calm() ? 300 : 2300);
    set({ reveal: r && { label: c.label, result: r } });
  };
  return <Decision close={close} until={o.until} text={o.text} miss={{ title: '時間到沒選', list: [{ text: '沒有損失，也沒有好處' }] }} choices={[
    ...o.choices.map((c, i): Choice => (c.tier === 'buy' ? {
      label: c.label, yes: '付錢買', run: () => run(i, c), off: lackOf(me, gapOf(s, c.loss)) ? `還差 ${int(lackOf(me, gapOf(s, c.loss)))}` : undefined,
      sure: [{ text: `公司現金 −${int(c.loss)}` }, ...(c.loss > s.treasury ? [{ text: `不夠的從個人現金補 −${int(Math.ceil(c.loss - s.treasury))}` }] : []), ...c.win],
    } : {
      label: `${c.label}（${TIER[c.tier]}）`, run: () => run(i, c), yes: c.tier === 'safe' ? '就這麼辦' : TIER[c.tier] === '全押' ? '全押' : '賭了', danger: c.tier !== 'safe',
      ...(c.tier === 'safe' ? { sure: [{ text: `公司現金 +${int(c.gain)}` }, ...c.win] } : { chance: c.chance, pity: c.pity, win: [{ text: `公司現金 +${int(c.gain)}` }, ...c.win], lose: [{ text: `公司現金 −${int(c.loss)}` }, ...c.lose, ...(c.quit ? [{ text: `員工 −${c.quit}` }] : []), ...(c.debt ? [{ text: '公司會負債，24 小時內沒補上就倒閉' }] : [])] }),
    })),
    { label: o.choices.some((c) => c.tier === 'buy') ? '不買' : '當作沒看到', yes: '跳過', sure: [{ text: '沒有損失，也沒有好處' }], run: async () => { if (await act('studio/decide', { choice: null, at: s.id })) close(); } },
  ]} />;
}
export const openOffer = (s: StudioView) => void openModal({ title: s.offer!.title, body: (close) => <OfferBox firm={s.id} close={() => close(false)} /> });

// ───────── 一般員工想離職 ─────────

/** 「有點想走」的人，發一天薪水的獎金就會留下來。 */
const stayBonus = (s: StudioView, pay: number, name: string, o: { path: string; body: object; loy?: number; close: () => void }) => {
  const cost = bonusCost(pay, 100);
  return { label: '發獎金留人', yes: '發獎金', sure: [{ text: `公司現金 −${int(cost)}，一天的薪水` }, ...(o.loy ? [{ text: `忠誠 +${o.loy}` }] : []), { text: '他會留下來' }], run: async () => { const own = await fund(s, cost, '獎金'); if (own && await act(o.path, { ...o.body, ...own, at: s.id, pct: 100 })) { o.close(); void report(`${name}決定留下來`, false, { list: [{ text: `獎金 ${int(cost)}`, tone: 'up' }] }); } } };
};
export const Level = ({ v }: { v: 0 | 1 | 2 }) => <i className={`lean l${v}`}>{LEAVE.names[v]}</i>;
function LeaveBox({ firm, id, close }: { firm: number; id: number; close: () => void }) {
  const s = useStore((x) => x.me?.studios.find((k) => k.id === firm) ?? null), x = s?.leaving.find((k) => k.id === id), p = s?.people.find((k) => k.id === id);
  if (!s || !x || !p) return <Gone close={close} />;
  const { name } = personInfo(s.id, id), pay = personPay(s, p.d) + (p.up ?? 0);
  return <Decision close={close} until={x.until} face={<div className="whois"><PersonFace companyId={s.id} id={id} /><div><p><b>{name}</b><Level v={x.level} /></p><small>{DEPTS[p.d].name}・一般員工</small><small>{x.why}</small></div></div>} miss={{ title: '時間到沒處理', list: [{ text: '員工 −1' }, ...(x.level < 2 ? [{ text: '公司形象 −1' }] : [])] }} choices={[
    { label: '加薪留人', yes: '加薪留人', off: x.level === 2 ? '他心意已決' : undefined, sure: x.level === 2 ? [{ text: '加多少都留不住' }] : [{ text: `薪水 ${wage(pay)} → ${wage(pay + x.up)}，每小時` }, { text: '他會留下來' }], run: async () => { if (await act('studio/keep', { person: id, at: s.id })) { close(); void report(`${name}決定留下來`, false, { list: [{ text: `薪水 ${wage(pay)} → ${wage(pay + x.up)}，每小時`, tone: 'up' }] }); } } },
    ...(x.level === 0 ? [stayBonus(s, pay, name, { path: 'studio/bonus-one', body: { person: id }, close })] : []),
    { label: x.level === 2 ? '祝福他離開' : '讓他走', yes: '讓他走', danger: x.level < 2, sure: [{ text: '員工 −1' }, { text: '空座位 +1' }, { text: '自己要走的，不用付資遣費' }], run: async () => { if (await act('studio/release', { person: id, at: s.id })) { close(); void report(`${name}離職了`, false, { text: '你祝福他一路順風。' }); } } },
  ]} />;
}
const openLeave = (s: StudioView, x: LeaveView) => void openModal({ title: `${personInfo(s.id, x.id).name}想離職`, body: (close) => <LeaveBox firm={s.id} id={x.id} close={() => close(false)} /> });

// ───────── 人才 ─────────

const nameOf = (p: ProView) => talentById.get(p.talent)!.name;
/** 自己的人才想離職，或別家在挖他。 */
function MateBox({ id, close }: { id: number; close: () => void }) {
  const me = useStore((x) => x.me)!, p = me.mates.find((k) => k.id === id), k = p?.contest;
  if (!p || !k) return <Gone close={close} />;
  const own = p.own!, name = nameOf(p), quit = own.quit > 0, firm = quit && own.level === 2, pay = quit ? own.quit : own.keep && own.keep > p.pay ? own.keep : 0, top = k.offers[0], safe = !quit && own.keep !== null && !pay, home = me.studios.find((x) => x.id === p.companyId), auto = me.guard && !firm && pay > 0;
  return <Decision close={close} until={k.until} face={<Who p={p} />} text={quit ? own.why && `${own.why}。` : <Facts2 rows={[['別家最高', `${top?.score ?? 0} 分`], ['他給你', `${p.stay ?? 0} 分`], ['結果', '分數高的得到他']]} />} miss={{ title: '時間到沒處理', list: auto ? [{ text: '自動留人會試著幫你加薪' }] : safe ? [{ text: '他會留下來' }] : [{ text: '人才 −1' }] }} choices={[
    { label: '加薪留人', yes: '加薪留人', off: firm ? '他心意已決' : safe ? '不用加薪' : !pay ? '加薪也留不住' : undefined, sure: pay && !firm ? [{ text: `薪水 ${wage(p.pay)} → ${wage(pay)}，每小時` }, { text: '他會留下來' }] : [{ text: safe ? '他目前比較想留下來' : '加多少都留不住' }], run: async () => { if (await act(quit ? 'talent/stay' : 'talent/raise', { id: p.id, pay })) { close(); void report(`人才「${name}」決定留下來`, false, { list: [{ text: `薪水 ${wage(p.pay)} → ${wage(pay)}，每小時`, tone: 'up' }] }); } } },
    ...(quit && own.level === 0 && home ? [stayBonus(home, p.pay, name, { path: 'talent/bonus', body: { id: p.id }, loy: bonusGain(BONUS.one.loy, 100, own.loy), close })] : []),
    { label: '讓他走', yes: '讓他走', danger: true, sure: [{ text: '人才 −1' }, { text: k.offers.length ? '他馬上去分數最高的那一家' : '他回到人才池，別人可以請他' }], run: async () => { if (await letGo(p)) close(); } },
  ]} />;
}
/** 有人主動來應徵。 */
function WalkBox({ id, close }: { id: number; close: () => void }) {
  const p = useStore((x) => x.me!.bids.find((k) => k.id === id && k.walk)), s = useStore((x) => x.me!.studio), now = useStore((x) => x.now);
  if (!p || !s) return <Gone close={close} />;
  const net = gainOf(p, s, now, p.ask), full = headcount(s) >= seats(s.floors);
  return <Decision close={close} until={p.walk} face={<Who p={p} />} text="他聽說你的公司不錯，自己找上門，開價比行情便宜。" miss={{ title: '時間到沒處理', list: [{ text: '他會去找別家公司' }] }} choices={[
    { label: '照他開的價簽約', yes: '簽約', sure: [{ text: `每小時薪水 −${wage(p.ask)}` }, ...(net >= 1 ? [{ text: `扣掉薪水，每小時多賺 +${int(net)}` }] : []), ...(full ? [{ text: '座位滿了，他先在家等一天' }] : [])], run: async () => { if (await signAt(p)) close(); } },
    { label: '跟他殺價', yes: '去殺價', sure: [{ text: '可能更便宜，也可能談不成' }, { text: `可以談的次數 +${p.left}` }], run: () => { close(); haggle(p, s); } },
  ]} />;
}
/** 簽了約但沒有座位，在家等。有空位直接來上班；也可以直接換下正在上班的人，座位滿了一樣能換。 */
function WaitBox({ id, close }: { id: number; close: () => void }) {
  const p = useStore((x) => x.me!.mates.find((k) => k.id === id && k.idle)), s = useStore((x) => x.me!.studio), now = useStore((x) => x.now), [busy, setBusy] = useState(false);
  if (!p || !s) return <Gone close={close} />;
  const full = headcount(s) >= seats(s.floors);
  const start = async () => { setBusy(true); try { if (await act('studio/assign', { id: p.id })) { close(); void report(`人才「${nameOf(p)}」來上班了`); } } finally { setBusy(false); } };
  return (
    <div className="decide">
      <Who p={p} />
      <p className="timeleft">還有 {span(p.idle - now)}可以決定</p>
      <Seats p={p} close={close} />
      <Foot><button className="cta big ghost" onClick={close}>先不決定</button>{full ? <button className="cta big" onClick={() => { close(); set({ card: null }); goTab('expand'); }}>去加蓋</button> : <button className="cta big" disabled={busy} onClick={() => void start()}>請他來上班</button>}</Foot>
    </div>
  );
}
export const openWait = (id: number) => void openModal({ title: '他在家等座位', body: (close) => <WaitBox id={id} close={() => close(false)} /> });

// ───────── 清單 ─────────

/** 清單上只寫大概剩多久，名字才放得下；點開有完整的。 */
const short = (ms: number) => (ms >= 3 * 3_600_000 ? `${Math.round(ms / 3_600_000)} 小時` : ms >= 3_600_000 ? `${(Math.floor(ms / 360_000) / 10).toFixed(1).replace('.0', '')} 小時` : `${Math.max(1, Math.ceil(ms / 60_000))} 分鐘`);
interface Todo { key: string; mark: ReactNode; title: string; kind: string; left: number; hot?: boolean; open: () => void }
const firmTodos = (s: StudioView, many: boolean, mega: MegaView | null): Todo[] => [
  ...(mega?.companyId === s.id && !mega.bet && !mega.miss ? [{ key: `g${mega.id}`, mark: <i className={mega.up ? 'mark2 bet2' : 'mark2 bad'}>{mega.up ? '?' : '!'}</i>, title: mega.up ? '大事件：要不要賭加倍' : '大事件：要不要擋下來', kind: `${s.name}・${mega.up ? '好消息' : '壞消息'}`, left: mega.at, hot: true, open: () => set({ sheet: s.id, tab: 'market', tall: true }) }] : []),
  ...(s.trouble ? [{ key: `t${s.id}`, mark: <i className="mark2 bad">!</i>, title: s.trouble.title, kind: `${many ? `${s.name}・` : ''}公司出狀況`, left: s.trouble.until, hot: true, open: () => openTrouble(s) }] : []),
  ...(s.offer ? [{ key: `o${s.id}`, mark: <i className="mark2 bet2">?</i>, title: s.offer.title, kind: `${many ? `${s.name}・` : ''}突發抉擇・${s.offer.small ? '小事' : '大機會'}`, left: s.offer.until, open: () => openOffer(s) }] : []),
  ...[...guardTodos(s), ...plotTodos(s)].map((x) => ({ ...x, mark: <i className="mark2 bad">!</i>, kind: `${many ? `${s.name}・` : ''}${x.kind}`, hot: true })),
  ...s.leaving.map((x) => ({ key: `l${s.id}-${x.id}`, mark: <PersonFace companyId={s.id} id={x.id} />, title: `${personInfo(s.id, x.id).name}想離職`, kind: `一般員工・${LEAVE.names[x.level]}`, left: x.until, open: () => openLeave(s, x) })),
];
/** 合約一天內到期，自動留人也不會處理，要老闆自己決定。 */
export const lapsing = (p: ProView) => p.own?.end?.pay === null;
const proTodos = (mates: ProView[], bids: ProView[]): Todo[] => {
  const face = (p: ProView) => <TalentFace id={p.talent} />, show = (title: string, body: (close: () => void) => ReactNode) => void openModal({ title, body: (close) => body(() => close(false)) });
  return [
    ...mates.filter((p) => p.contest).map((p) => ({ key: `m${p.id}`, mark: face(p), title: p.own!.quit ? `${nameOf(p)}想離職` : `有人在挖${nameOf(p)}`, kind: p.own!.quit ? `你的人才・${LEAVE.names[p.own!.level]}` : '你的人才', left: p.contest!.until, hot: true, open: () => show(p.own!.quit ? '他想離職' : '有人在挖他', (c) => <MateBox id={p.id} close={c} />) })),
    ...mates.filter(lapsing).map((p) => ({ key: `e${p.id}`, mark: face(p), title: `${nameOf(p)}合約快到期`, kind: '你的人才・可能不續約', left: p.term, open: () => set({ card: { pro: p.id } }) })),
    ...mates.filter((p) => p.idle).map((p) => ({ key: `w${p.id}`, mark: face(p), title: nameOf(p), kind: '在等座位・還沒上班', left: p.idle, open: () => openWait(p.id) })),
    ...bids.filter((p) => p.walk).map((p) => ({ key: `a${p.id}`, mark: face(p), title: `${nameOf(p)}來應徵`, kind: '主動應徵・比行情便宜', left: p.walk, open: () => show('有人主動來應徵', (c) => <WalkBox id={p.id} close={c} />) })),
    ...bids.filter((p) => !p.walk && p.contest).map((p) => { const k = p.contest!, mine = k.offers.find((o) => o.mine), lead = k.offers[0]?.mine; return { key: `b${p.id}`, mark: face(p), title: `正在搶${nameOf(p)}`, kind: lead ? `你 ${mine?.score ?? 0} 分，目前最高` : `你 ${mine?.score ?? 0} 分，最高 ${k.offers[0]?.score ?? 0} 分`, left: k.until, hot: !lead, open: () => bidFor(p) }; }),
  ];
};
/** 先列最急的三件，其他按一下才展開。數字跟 styles.css 的 .few 要一樣。 */
const FEW = 3;
/** 要你決定的事。firm：公司頁，全部都列；人才頁只列人才的。 */
export function Todos({ firm }: { firm?: boolean }) {
  const me = useStore((s) => s.me)!, now = useStore((s) => s.now), mega = useStore((s) => s.mega), list = [...(firm ? me.studios.flatMap((s) => firmTodos(s, me.studios.length > 1, mega)) : []), ...proTodos(me.mates, me.bids)].sort((a, b) => Number(b.hot ?? false) - Number(a.hot ?? false) || a.left - b.left);
  const [all, setAll] = useState(false);
  return list.length > 0 && (
    <section className={firm ? 'card todos whole' : 'card todos'}><header><b>要你決定</b><small>{list.length} 件</small></header>
      <ul className={all ? undefined : 'few'}>{list.map((x) => <li key={x.key}><button onClick={x.open}>{x.mark}<span><b>{x.title}</b><small>{x.kind}</small></span><em>剩 {short(x.left - now)}</em></button></li>)}</ul>
      {list.length > FEW && <button className="rest" aria-expanded={all} onClick={() => setAll(!all)}>{all ? '收起' : `還有 ${list.length - FEW} 件`}</button>}</section>
  );
}
/** 從上方的警示列點進來：切到那間公司，直接打開。 */
export function jumpTrouble(id: number) { manage(id); goTab('company'); const s = get().me?.studios.find((x) => x.id === id); if (s?.trouble) openTrouble(s); }
