// 政府的新招：叫政府打人、部長、法案、爆料，以及被打的時候怎麼躲。
import { useState, type ReactNode } from 'react';
import type { ArenaView, CompanyDetail, Effect, StudioView } from '../../shared/api.ts';
import { DECREE, LAWS, LAW_IDS, PARTIES, STRIKES, STRIKE_IDS, type LawId, type PartyId, type StrikeId } from '../../shared/arena.ts';
import { HOUR } from '../../shared/economy.ts';
import { tint } from './jsx/paint.ts';
import { ask, openModal, report, tell } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { Facts2 } from './Table.tsx';
import { act, favor, get, int, manage, set, span, useStore } from './store.ts';
import { Icon } from './ui.tsx';

const see = (id: number) => set({ sheet: id, tab: 'market', tall: true });

// ───────── 打人 ─────────

async function strike(c: CompanyDetail, k: StrikeId) {
  const s = STRIKES[k], { cost } = c.strikes[k];
  if (!await ask({ title: `對「${c.name}」${s.name}？`, danger: true, yes: `花 ${cost} 點人情`, text: <Facts2 rows={[...s.what.map(([k, v]): [string, ReactNode] => [k, tint(v, { label: k, foe: true })]), ...(k === 'uproot' ? [] : [['有靠山會擋下', '對方知道是你'] as [string, string]]), ['對方怎麼躲', s.save]]} /> })) return;
  const r = await act<{ result: 'done' | 'blocked' | 'none' | 'firm'; effects: Effect[] }>('gov/strike', { companyId: c.id, kind: k });
  if (r) await tell({ done: '政府出動了！', blocked: '踢到鐵板', none: '撲空了', firm: '拔不動' }[r.result.result], r.result.effects, { tone: r.result.result === 'done' ? 'gold' : 'danger', onPick: see });
}
const NOTE: Record<StrikeId, string> = { dig: `營收 −${DECREE.dig * 100}%`, squeeze: `不能借錢、利息 ×${DECREE.squeeze}`, summon: '不能買新聞、檢舉', uproot: '拿掉它的靠山' };
/** 四個動作按鈕；不能做時直接寫原因。 */
export const Strikes = ({ c, run }: { c: CompanyDetail; run: (p: Promise<unknown>) => void }) => STRIKE_IDS.map((k) => {
  const x = c.strikes[k];
  return <button key={k} className="move evil" disabled={!x.ok} onClick={() => run(strike(c, k))}><span className="badge2"><Icon name="gov" /></span><span><b>{STRIKES[k].name}</b>{x.ok ? <><small>{tint(NOTE[k], { foe: true })}</small><small>花 {x.cost} 點人情</small></> : <small>{x.why}</small>}</span></button>;
});

// ───────── 被打 ─────────

export const rushNow = async (s: StudioView) => { manage(s.id); if (s.dig && await ask({ title: '請工程隊快一點？', yes: `付 ${int(s.dig.fee)}`, text: <Facts2 rows={[['現在營收', `−${DECREE.dig * 100}%`], ['不催工還要', span(s.dig.until - get().now)], ['公司現金', int(s.treasury)]]} /> }) && await act('gov/rush', { at: s.id })) report('馬路補好了，明天再挖'); };
export const sickNow = async (cost: number) => { if (await ask({ title: '請病假，不去質詢？', yes: `花 ${cost} 點人情`, lines: [{ text: '馬上可以買新聞、檢舉', tone: 'up' }, { text: `${DECREE.rest.summon / HOUR} 小時內不會再被傳喚`, tone: 'up' }] }) && await act('gov/sick')) report('醫生說你需要多躺躺'); };
/** 權謀頁最上面：現在被政府怎麼了，直接給解決的按鈕。 */
export function Stuck() {
  const me = useStore((s) => s.me)!, now = useStore((s) => s.now), sick = Math.max(1, DECREE.sick - me.cheaper);
  return (
    <>
      {me.summonUntil > now && <section className="card stuck"><header><b>你被傳喚質詢</b><small>剩 {span(me.summonUntil - now)}</small></header><Facts2 rows={[['買新聞', '不行'], ['檢舉別人', '不行']]} /><button className="cta" disabled={me.favor < sick} onClick={() => void sickNow(sick)}>{me.favor < sick ? `人情還差 ${favor(Math.ceil((sick - me.favor) * 10) / 10)} 點` : `請病假（${sick} 點人情）`}</button></section>}
      {me.studios.filter((s) => s.dig && s.dig.until > now).map((s) => <section key={`d${s.id}`} className="card stuck"><header><b>「{s.name}」門口在挖馬路</b><small>剩 {span(s.dig!.until - now)}</small></header><Facts2 rows={[['營收', `−${DECREE.dig * 100}%`]]} /><button className="cta" disabled={s.treasury < s.dig!.fee} onClick={() => void rushNow(s)}>{s.treasury < s.dig!.fee ? `催工，公司現金還差 ${int(s.dig!.fee - s.treasury)}` : `催工（公司付 ${int(s.dig!.fee)}）`}</button></section>)}
      {me.studios.filter((s) => s.squeezeUntil > now).map((s) => <section key={`s${s.id}`} className="card stuck"><header><b>金管會盯上「{s.name}」</b><small>剩 {span(s.squeezeUntil - now)}</small></header><Facts2 rows={[['借錢', '不行'], ['貸款利息', `×${DECREE.squeeze}`]]} />{s.loan.owed > 0 && <button className="cta" onClick={() => { manage(s.id); set({ tab: 'bank' }); }}>去還款</button>}</section>)}
    </>
  );
}

// ───────── 法案 ─────────

type Gov = ArenaView['gov'];
function LawForm({ g, close }: { g: Gov; close: (ok: boolean) => void }) {
  const [kind, setKind] = useState<LawId>(LAW_IDS.find((k) => g.laws[k].ok) ?? 'tax'), [busy, setBusy] = useState(false), can = g.laws[kind];
  const go = async () => { setBusy(true); const ok = await act('gov/propose', { kind }); setBusy(false); if (ok) { close(true); report(`「${LAWS[kind].name}」送進立法院了`); } };
  return (
    <>
      <div className="plans two" role="radiogroup" aria-label="法案">{LAW_IDS.map((k) => <button key={k} role="radio" aria-checked={kind === k} onClick={() => setKind(k)}><b>{LAWS[k].name}</b>{!g.laws[k].ok && <small>{g.laws[k].why}</small>}</button>)}</div>
      <Facts2 rows={[...LAWS[kind].what, ['全城投票', `${DECREE.voteMs / HOUR} 小時`], ['贊成比較多', `實施 ${DECREE.lawMs / HOUR} 小時`], ['你的票', '算贊成'], ['沒過', '人情不退']]} />
      <Foot><button className="cta big ghost" onClick={() => close(false)}>取消</button><button className="cta big" disabled={busy || !can.ok} onClick={() => void go()}>花 {g.lawCost} 點人情</button></Foot>
    </>
  );
}
export function LawCard({ g }: { g: Gov }) {
  const now = useStore((s) => s.now), { vote: v, law } = g, say = (yes: boolean) => void act('gov/vote', { yes }).then((r) => r && report(yes ? '投了贊成票' : '投了反對票'));
  if (v) return (
    <section className="card law"><header><b>投票中：{LAWS[v.kind].name}</b><small>剩 {span(v.until - now)}</small></header>
      <Facts2 rows={[['提案人', v.by], ...LAWS[v.kind].what, ['通過後實施', `${DECREE.lawMs / HOUR} 小時`]]} />
      <div className="tug" role="img" aria-label={`贊成 ${v.yes} 票，反對 ${v.no} 票`}>{v.yes > 0 && <i className="yes" style={{ flexGrow: v.yes }}>贊成 {v.yes}</i>}{v.no > 0 && <i className="no" style={{ flexGrow: v.no }}>反對 {v.no}</i>}</div>
      {v.why ? <p className="hint">{v.why}</p> : <div className="pair even"><button className="cta" aria-pressed={v.mine === true} onClick={() => say(true)}>贊成{v.mine === true && <small>你投的</small>}</button><button className="cta risk" aria-pressed={v.mine === false} onClick={() => say(false)}>反對{v.mine === false && <small>你投的</small>}</button></div>}
    </section>
  );
  if (law) return <section className="card law"><header><b>實施中：{LAWS[law.kind].name}</b><small>剩 {span(law.until - now)}</small></header><Facts2 rows={[...LAWS[law.kind].what, ['被點名的人', law.who.join('、')]]} /></section>;
  const ok = LAW_IDS.some((k) => g.laws[k].ok);
  return <section className="card law"><header><b>推法案</b><small>全城投票決定</small></header><Facts2 rows={LAW_IDS.map((k) => [LAWS[k].name, LAWS[k].what.map((x) => x.join('')).join('、')])} /><button className="cta" disabled={!ok} onClick={() => void openModal({ title: '推哪一個法案？', tone: 'gold', body: (close) => <LawForm g={g} close={close} /> })}>推法案（{g.lawCost} 點人情）{!ok && <small>{g.laws.over.why}</small>}</button></section>;
}

// ───────── 爆料 ─────────

function LeakForm({ g, close }: { g: Gov; close: (ok: boolean) => void }) {
  const [party, setParty] = useState<PartyId>(g.ruling), [busy, setBusy] = useState(false), x = `${DECREE.leak * 100} 個百分點`;
  const go = async () => { setBusy(true); const r = await act<{ hit: boolean }>('gov/leak', { party }); setBusy(false); if (!r) return; close(true); report(r.result.hit ? `${PARTIES[party].name}民調掉了` : '被打臉了，照片裡的人是你', !r.result.hit, { list: [{ text: `${PARTIES[party].name}民調 ${r.result.hit ? '−' : '+'}${DECREE.leak * 100}%`, tone: r.result.hit ? 'up' : 'down' }] }); };
  return (
    <>
      <div className="plans two" role="radiogroup" aria-label="爆哪一黨的料">{(['chill', 'grind'] as const).map((p) => <button key={p} role="radio" aria-checked={party === p} onClick={() => setParty(p)}><b>{PARTIES[p].name}</b><small>{g.ruling === p ? '執政中' : '在野'}</small></button>)}</div>
      <Facts2 rows={[[`${Math.round((1 - DECREE.leakFail) * 100)}% 機率`, `民調少 ${x}`], [`${Math.round(DECREE.leakFail * 100)}% 機率被打臉`, `民調多 ${x}`], ['被打臉時', '全城知道是你'], ['每次選舉', '只能爆一次']]} />
      <Foot><button className="cta big ghost" onClick={() => close(false)}>取消</button><button className="cta big risk" disabled={busy} onClick={() => void go()}>付 {int(g.leak.fee)}<small>用個人現金</small></button></Foot>
    </>
  );
}
export const LeakButton = ({ g }: { g: Gov }) => <button className="cta ghost" disabled={!g.leak.ok} onClick={() => void openModal({ title: '爆哪一黨的料？', tone: 'danger', body: (close) => <LeakForm g={g} close={close} /> })}>選前爆料<small>{g.leak.ok ? `個人現金 ${int(g.leak.fee)}` : g.leak.why}</small></button>;
