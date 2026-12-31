// 大家一起壓低一家公司的股價：揪團抵制、放空報告。個股頁的狀態卡、出手的按鈕，以及自己被打時怎麼擋。
import type { CompanyDetail, Effect, GangView, SiegeView, StudioView } from '../../shared/api.ts';
import { GANG } from '../../shared/arena.ts';
import { HOUR } from '../../shared/economy.ts';
import { fund } from './Hire.tsx';
import { ask, openModal, report, tell } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { Facts2, Points } from './Table.tsx';
import { act, int, lackOf, span, useStore } from './store.ts';
import { tint } from './jsx/paint.ts';
import { Move } from './ui.tsx';

const pct = (x: number) => `${Math.round(x * 100)}%`, hours = (ms: number) => `${ms / HOUR} 小時`;
const bad = (text: string): Effect => ({ text, tone: 'up', foe: true }), cost = (text: string): Effect => ({ text, tone: 'down' });
const left = (until: number, now: number) => (until > now ? `剩 ${span(until - now)}` : '快揭曉了');

const joinIn = async (c: CompanyDetail, k: GangView, done: () => void) => {
  const n = (k.boycott?.who.length ?? 0) + 1, price = k.join.cost;
  if (!await ask({ title: k.boycott ? `加入抵制「${c.name}」？` : `號召抵制「${c.name}」？`, danger: true, yes: `花 ${int(price)}`, text: <Facts2 rows={[['一起抵制的人', `${n}／${GANG.most}`], ['時間', k.boycott ? '跟著這次抵制結束' : hours(GANG.ms)], ['對方怎麼擋', '發折扣券']]} />, lines: [bad(`它的營收 −${pct(GANG.each * n)}，股價跟著跌`), cost(`「${k.join.home}」營收 −${pct(GANG.own)}`), cost('全城都知道是你'), cost(`${hours(GANG.noBuyMs)}內不能買它的股票`)] })) return;
  const r = await act<{ effects: Effect[] }>('gang/join', { companyId: c.id, seen: price });
  if (r) await tell(k.boycott ? '你加入抵制了' : '抵制開始了', r.result.effects, { tone: 'gold', text: k.boycott ? undefined : `再找 ${GANG.most - 1} 個人加入，效果更大。` });
  done();
};
const write = async (c: CompanyDetail, k: GangView, done: () => void) => {
  const price = k.write.cost;
  if (!await ask({ title: `發「${c.name}」的放空報告？`, danger: true, yes: `花 ${int(price)}`, text: <Facts2 rows={[['你做空了', `${int(k.write.short)} 股`], ['揭曉', `${hours(GANG.waitMs)}後`], ['對方怎麼擋', '公開帳本，一半機會拆穿']]} />, lines: [bad(`它的股價馬上跌約 ${pct(GANG.first)}`), bad(`它沒回應：再跌約 ${pct(GANG.next)}`), cost('被拆穿：股價漲回去'), cost(`被拆穿：你的公司形象 −${GANG.shame}`), cost('揭曉前不能回補'), cost(`${hours(GANG.noBuyMs)}內不能買它的股票`)] })) return;
  const r = await act<{ effects: Effect[] }>('gang/report', { companyId: c.id, seen: price });
  if (r) await tell('報告登出來了', r.result.effects, { tone: 'gold', text: '全城都知道是你寫的。' });
  done();
};

/** 出手的兩顆按鈕。 */
export function GangMoves({ c, done }: { c: CompanyDetail; done: () => void }) {
  const me = useStore((s) => s.me)!, k = c.gang;
  if (!k) return null;
  const why = (x: { ok: boolean; why?: string; cost: number }) => (!x.ok ? x.why : lackOf(me, x.cost) ? `個人現金還差 ${int(lackOf(me, x.cost))}` : undefined);
  return (
    <div className="tricks"><small>大家一起打股價（花個人現金）</small>
      <div className="moves">
        <Move icon="talk" name={k.boycott ? '加入抵制' : '揪團抵制'} note={[`每人讓它營收 −${pct(GANG.each)}`, `花 ${int(k.join.cost)}`]} why={why(k.join)} tone="evil" onRun={() => void joinIn(c, k, done)} />
        <Move icon="press" name="放空報告" note={[`股價先 −${pct(GANG.first)}`, `花 ${int(k.write.cost)}`]} why={why(k.write)} tone="evil" onRun={() => void write(c, k, done)} />
      </div>
    </div>
  );
}

const Crowd = ({ b }: { b: NonNullable<SiegeView['boycott']> }) => <ul className="crowd">{b.who.map((n, i) => <li key={i} className="on">{n}</li>)}{b.who.length < GANG.most && <li>還缺 {GANG.most - b.who.length} 人</li>}</ul>;
/** 個股頁上面的狀態卡，每個人都看得到。 */
export function SiegeCards({ c, own, done }: { c: CompanyDetail; own: boolean; done: () => void }) {
  const now = useStore((s) => s.now), k = c.gang, b = k?.boycott, r = k?.report;
  if (!k) return null;
  return (
    <>
      {b && b.until > now && <section className="card siege"><header><b>全城抵制中</b><small>{left(b.until, now)}</small></header>
        <Crowd b={b} />
        <div className="line"><b>{own ? <>你的營收 <span className="minus">−{pct(b.cut)}</span></> : tint(`它的營收 −${pct(b.cut)}`, { foe: true })}</b>{!own && (b.mine ? <span className="hint">你在抵制它</span> : <button className="cta" disabled={!k.join.ok} onClick={() => void joinIn(c, k, done)}>{k.join.ok ? '加入抵制' : '不能加入'}</button>)}</div>
        {!own && !b.mine && !k.join.ok && <p className="hint">{k.join.why}</p>}
      </section>}
      {r && <section className="card siege"><header><b>{r.result === null ? '放空報告' : r.result === 'won' ? '放空報告被拆穿' : '放空報告應驗了'}</b><small>{r.result === null ? left(r.due, now) : '已經揭曉'}</small></header>
        <Facts2 rows={r.result === null ? [['誰寫的', r.mine ? '你' : r.by], ['老闆', r.open ? '公開帳本了' : '還沒回應'], ...(r.open ? [['拆穿', '股價漲回去'], ['沒拆穿', `股價再跌約 ${pct(GANG.next)}`]] : [['一直沒回應', `股價再跌約 ${pct(GANG.next)}`]]) as [string, string][]] : [['誰寫的', r.mine ? '你' : r.by], ['股價', r.result === 'won' ? '漲回去了' : `再跌約 ${pct(GANG.next)}`]]} />
      </section>}
    </>
  );
}

// ───────── 自己被打的時候 ─────────

type Kind = 'boycott' | 'report';
const NAMES: Record<Kind, [title: string, kind: string]> = { boycott: ['有人揪團抵制', '可以發折扣券'], report: ['有人發了放空報告', '可以公開帳本'] };
function GuardBox({ firm, kind, close }: { firm: number; kind: Kind; close: () => void }) {
  const s = useStore((x) => x.me?.studios.find((k) => k.id === firm)), now = useStore((x) => x.now), k = s?.guard, later = <button className="cta big ghost" onClick={close}>先不要</button>;
  if (s && k && kind === 'boycott' && k.boycott) {
    const b = k.boycott, pay = async () => { const p = await fund(s, k.coupon, '發折扣券'); if (p && await act('gang/coupon', { ...p, at: s.id })) { report('客人都回來了'); close(); } };
    return <><Crowd b={b} /><Facts2 rows={[['現在', <span className="minus">你的營收 −{pct(b.cut)}</span>], ['股價', '跟著慢慢跌'], ['自己結束', `${span(b.until - now)}後`], ['發折扣券', '馬上結束']]} />
      <Foot>{later}<button className="cta big" onClick={() => void pay()}>發折扣券<small>{int(k.coupon)}</small></button></Foot></>;
  }
  if (s && k && kind === 'report' && k.report && !k.report.open && k.report.result === null) {
    const r = k.report, pay = async () => { const p = await fund(s, k.books, '公開帳本'); if (p && await act('gang/books', { ...p, at: s.id })) { report('帳本公開了，等揭曉'); close(); } };
    return <><Facts2 rows={[['誰寫的', r.by], ['揭曉', `${span(r.due - now)}後`], ['沒回應', <span className="minus">股價再跌約 {pct(GANG.next)}</span>]]} /><b>公開帳本</b><Points list={['一半機會拆穿，股價漲回去', `沒拆穿，股價一樣再跌約 ${pct(GANG.next)}`, '結果等到揭曉才知道']} />
      <Foot>{later}<button className="cta big" onClick={() => void pay()}>公開帳本<small>{int(k.books)}</small></button></Foot></>;
  }
  return <><p className="hint">這件事已經過去了。</p><Foot><button className="cta big" onClick={close}>知道了</button></Foot></>;
}
/** 放進「要你決定」的清單。 */
export const guardTodos = (s: StudioView) => ([s.guard.report && !s.guard.report.open && s.guard.report.result === null && ['report', s.guard.report.due], s.guard.boycott && ['boycott', s.guard.boycott.until]] as ([Kind, number] | null | false)[]).filter((x) => x !== null && x !== false).map(([k, until]) => ({
  key: `${k}${s.id}`, title: NAMES[k][0], kind: NAMES[k][1], left: until, open: () => void openModal({ title: NAMES[k][0], tone: 'danger', body: (close) => <GuardBox firm={s.id} kind={k} close={() => close(false)} /> }),
}));
