// 換人：從座位上的人選誰來換，或從在家等座位的人選要換下誰；每一列直接按就換好。
import { useState } from 'react';
import type { ProView, StudioView } from '../../shared/api.ts';
import { CAREER, LEAVE } from '../../shared/career.ts';
import { personInfo, talentById, type Person } from '../../shared/talents.ts';
import { DEPTS, moveCost, teamWithout, type DeptId } from '../../shared/economy.ts';
import { PersonFace, TalentFace } from './Emblem.tsx';
import { fund, gapOf } from './Hire.tsx';
import { Effects, openModal, report } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { asMember, skillShort, usePool } from './Pool.tsx';
import { Facts2 } from './Table.tsx';
import { TalentCard, earning, hiring, netOf, netOfPerson, withoutPerson } from './Talent.tsx';
import { act, get, goTab, int, set, span, useStore, wage } from './store.ts';
import { signed } from './Why.tsx';

const nameOf = (p: ProView) => talentById.get(p.talent)!.name;
const payOf = (p: ProView) => (p.mine ? p.pay : p.ask);
/** 這間公司把 out 換成 to 之後，每小時總共差多少，已經算進兩個人的薪水。 */
function change(s: StudioView, out: ProView, to: ProView, now: number) {
  const rest = { ...s, team: teamWithout(s.team, out.id) }, net = (p: ProView) => { const x = hiring(rest, [asMember(p, payOf(p))], now); return x.gain - x.pay; };
  return net(to) - net(out);
}
/** 同上，換下的是一般員工；人才從自己別間公司 f 調來時，那邊少一個人也算進去。 */
function changeStaff(s: StudioView, out: number, to: ProView, f: StudioView | null, now: number) {
  const rest = withoutPerson(s, out), after = { ...rest, team: [...rest.team, asMember(to, payOf(to))] };
  return earning(after, now) - earning(s, now) + (f ? earning({ ...f, team: teamWithout(f.team, to.id) }, now) - earning(f, now) : 0);
}

/** 換好之後，決定被換下來的人：留在家裡等座位，或是炒魷魚。直接關掉視窗等於留在家裡。 */
function After({ out, lines, close }: { out: ProView; lines: { text: string; tone: 'up' | 'down' }[]; close: () => void }) {
  const [busy, setBusy] = useState(false), name = nameOf(out);
  const fire = async () => { setBusy(true); const r = await act('talent/let-go', { id: out.id }); setBusy(false); if (r) { close(); void report(`${name}離開了`); } };
  return (
    <div className="after">
      <Effects list={lines} />
      <div className="afterwho"><TalentFace id={out.talent} /><h3>{name}要怎麼辦？</h3></div>
      <Facts2 rows={[['在家等座位', `最多 ${span(CAREER.idleMs)}，沒班上就離開`], ['炒魷魚', out.contest?.offers.length ? '馬上去出價最高的那家' : '馬上離開，別人可以請他']]} />
      <Foot kind="even"><button data-go className="cta big" disabled={busy} onClick={close}>在家等座位</button><button className="cta big risk" disabled={busy} onClick={() => void fire()}>炒魷魚</button></Foot>
    </div>
  );
}

/** 真的換：換好後關掉所有視窗；換下來的人要是沒有去別間公司，就問他要在家還是炒魷魚。 */
async function swap(s: StudioView, out: ProView, p: ProView, f: StudioView | null, net: number) {
  if (!await act('studio/swap', { at: s.id, id: out.id, to: p.id, ...(!p.mine && { pay: p.ask }) })) return false;
  set({ card: null });
  const lines = [{ text: `每小時賺的錢 ${signed(net)}`, tone: net >= 0 ? 'up' as const : 'down' as const }], title = `${nameOf(p)}來上班了`;
  if (f) void report(title, false, { face: <TalentCard id={p.talent} star={p.star} />, list: [...lines, { text: `${nameOf(out)}到「${f.name}」上班`, tone: 'up' }] });
  else void openModal({ title, body: (done) => <After out={out} lines={lines} close={() => done(false)} /> });
  return true;
}
/** 換下一般員工：付資遣費請他離職，人才坐他的位子。公司現金不夠時，先問要不要用個人現金補。 */
async function swapStaff(s: StudioView, out: Person, p: ProView, now: number) {
  const f = get().me!.studios.find((x) => x.id === p.companyId && p.mine) ?? null, net = changeStaff(s, out.id, p, f, now), cost = moveCost(s), pay = await fund(s, cost, '資遣費');
  if (!pay || !await act('studio/swap-staff', { at: s.id, person: out.id, to: p.id, ...(!p.mine && { pay: p.ask }), ...pay })) return false;
  set({ card: null });
  void report(`${nameOf(p)}來上班了`, false, { face: <TalentCard id={p.talent} star={p.star} />, list: [{ text: `每小時賺的錢 ${signed(net)}`, tone: net >= 0 ? 'up' : 'down' }, { text: `資遣費 −${int(cost)}`, tone: 'down' }, { text: `${personInfo(s.id, out.id).name}離職了`, tone: 'down' }] });
  return true;
}
/** bring：他自己每小時帶來多少（扣掉薪水），和人才資料頁同一個算法。同部門一起上班會互相影響，兩個人的數字相減不一定等於換完的變化，所以清單不並排寫差額，換好才寫。
 *  who：人才，或一般員工（條件一樣的合成一列，n 是人數，按了換掉其中一位）。 */
type Who = { p: ProView } | { s: StudioView; person: Person; n: number };
interface Pick { who: Who; key: number; bring: number; note?: string; no?: string | null; label: string; run: () => Promise<boolean> }
const Row = ({ x, busy, go }: { x: Pick; busy: boolean; go: (x: Pick) => void }) => {
  const { who } = x, t = 'p' in who ? talentById.get(who.p.talent)! : null;
  return (
    <li className={t?.rarity ?? 'N'}>
      <span className="poolwho">{'p' in who ? <TalentFace id={who.p.talent} /> : <PersonFace companyId={who.s.id} id={who.person.id} />}
        <span><b>{'p' in who ? <>{t!.name}<i className="st">{who.p.star}★</i></> : <>{who.n > 1 ? '一般員工' : personInfo(who.s.id, who.person.id).name}{who.n > 1 && <i className="st">{who.n} 位</i>}</>}</b>
          <span className="poolgood">{'p' in who || who.n === 1 ? '每小時帶來' : '每位每小時帶來'} <strong>{signed(x.bring)}</strong></span>
          {'p' in who && <small>專長：{skillShort({ id: who.p.talent, star: who.p.star })}</small>}{x.note && <small>{x.note}</small>}{x.no && <i className="poollack">{x.no}</i>}</span></span>
      {!x.no && <span className="pooldo"><button className="cta" disabled={busy} onClick={() => go(x)}>{x.label}</button></span>}
    </li>
  );
};
/** 一段人：每人一列，直接按；first：人多時先列前幾位，沒寫就全部列出。 */
function Picks({ title, aside, list, first = Infinity, close }: { title: string; aside?: string; list: Pick[]; first?: number; close: () => void }) {
  const [all, setAll] = useState(false), [busy, setBusy] = useState(false), n = all ? list.length : first;
  const go = async (x: Pick) => { setBusy(true); const ok = await x.run(); setBusy(false); if (ok) close(); };
  return list.length > 0 && (
    <section><h3>{title}{aside && <small>{aside}</small>}</h3>
      <ul className="poollist">{list.slice(0, n).map((x) => <Row key={x.key} x={x} busy={busy} go={(k) => void go(k)} />)}</ul>
      {list.length > n && <button className="more3" onClick={() => setAll(true)}>還有 {list.length - n} 位</button>}
    </section>
  );
}
const useMinute = () => useStore((x) => Math.floor(x.now / 60_000) * 60_000);
const deptOf = (p: ProView) => talentById.get(p.talent)!.dept;
const bringOf = (s: StudioView, p: ProView, now: number) => netOf(s, asMember(p, payOf(p)), now);
const full = (a: Pick, b: Pick) => Number(!!a.no) - Number(!!b.no); // 到上限的排最後，寫出原因
const high = (a: Pick, b: Pick) => full(a, b) || b.bring - a.bring || a.key - b.key, low = (a: Pick, b: Pick) => a.bring - b.bring || a.key - b.key;
/** 這間公司、這個部門的一般員工：帶來一樣多、狀況也一樣的合成一列；按了請最晚來的那位離職。 */
function staffOf(s: StudioView, dept: DeptId, p: ProView, cash: number, now: number): Pick[] {
  const cost = moveCost(s), short = Math.ceil(gapOf(s, cost) - cash), groups = new Map<string, Person[]>();
  for (const x of s.people) if (x.d === dept) { const key = `${x.up ?? 0}/${s.leaving.find((k) => k.id === x.id)?.level ?? ''}`; groups.set(key, [...(groups.get(key) ?? []), x]); }
  return [...groups.values()].map((list) => { const person = list.at(-1)!, lean = s.leaving.find((k) => k.id === person.id); return { who: { s, person, n: list.length }, key: -person.id, bring: netOfPerson(s, person.id, now), note: `${lean ? `${LEAVE.names[lean.level]}・` : ''}資遣費 ${int(cost)}`, no: short > 0 ? `還差 ${int(short)}` : null, label: list.length > 1 ? '換下一位' : '換下他', run: () => swapStaff(s, person, p, now) }; });
}


/** 可以換上來的同部門人才：在家等座位的排最前面，再來是自己別間公司的，最後是還沒簽約的。 */
function Candidates({ s, dept, now, note, run, no, facts, close }: { s: StudioView; dept: DeptId; now: number; note: (f: StudioView) => string; run: (p: ProView, f: StudioView | null) => Promise<boolean>; no?: string | null; facts: [string, string][]; close: () => void }) {
  const pool = usePool(), me = useStore((x) => x.me)!;
  const pick = (p: ProView): Pick => { const f = me.studios.find((x) => x.id === p.companyId && p.mine) ?? null; return { who: { p }, key: p.id, bring: bringOf(s, p, now), note: f ? note(f) : p.mine ? undefined : `薪水 ${wage(p.ask)}／時`, no: p.full ?? no, label: p.mine ? '換成他' : '簽下他', run: () => run(p, f) }; };
  const from = (list: ProView[]) => list.filter((p) => deptOf(p) === dept).map(pick).sort(high), home = from(me.mates.filter((p) => p.idle)), away = from(me.mates.filter((p) => p.companyId && p.companyId !== s.id)), fresh = from(pool.filter((p) => !p.mine && p.direct && (!p.why || p.full))), some = home.length + away.length + fresh.length > 0;
  return (
    <div className="swap">
      <Facts2 rows={facts} />
      <Picks title="在家等座位" list={home} close={close} />
      <Picks title="其他公司的人才" list={away} close={close} />
      <Picks title="還沒簽約" list={fresh} first={4} close={close} />
      {!some && <p className="hint">現在沒有{DEPTS[dept].name}的人才能來換。</p>}
      <Foot kind={some ? 'one' : ''}><button className="cta big ghost" onClick={close}>取消</button>{!some && <button className="cta big" onClick={() => { close(); set({ card: null }); goTab('talent'); }}>去人才池</button>}</Foot>
    </div>
  );
}
const Left = ({ close }: { close: () => void }) => <><p className="says">他已經不在這個座位上了。</p><Foot kind="one"><button className="cta big" onClick={close}>知道了</button></Foot></>;
/** 座位上的這位人才要換成誰。 */
function Swap({ id, close }: { id: number; close: () => void }) {
  const me = useStore((x) => x.me)!, now = useMinute(), out = me.mates.find((x) => x.id === id), s = me.studios.find((x) => x.id === out?.companyId); // 他坐在哪間公司就換哪間，不看現在切到哪一間
  if (!s || !out) return <Left close={close} />;
  // 兩間公司互換時，兩邊的變化加起來才是玩家真的多賺的
  return <Candidates s={s} dept={deptOf(out)} now={now} facts={[['他每小時帶來', signed(bringOf(s, out, now))]]} note={(f) => `和「${f.name}」互換`} run={(p, f) => swap(s, out, p, f, change(s, out, p, now) + (f ? change(f, p, out, now) : 0))} close={close} />;
}
/** 座位上的這位一般員工要換成哪位人才；換下就離職，要付資遣費。 */
function SwapStaff({ at, id, close }: { at: number; id: number; close: () => void }) {
  const me = useStore((x) => x.me)!, now = useMinute(), s = me.studios.find((x) => x.id === at), out = s?.people.find((x) => x.id === id);
  if (!s || !out) return <Left close={close} />;
  const cost = moveCost(s), short = Math.ceil(gapOf(s, cost) - me.cash);
  return <Candidates s={s} dept={out.d} now={now} facts={[['他每小時帶來', signed(netOfPerson(s, id, now))], ['換下就離職，資遣費', int(cost)]]} note={(f) => `從「${f.name}」調來`} run={(p) => swapStaff(s, out, p, now)} no={short > 0 ? `資遣費還差 ${int(short)}` : null} close={close} />;
}
export const openSwapStaff = (s: StudioView, p: Person) => openModal({ title: `把${personInfo(s.id, p.id).name}換成${DEPTS[p.d].name}的誰？`, body: (close) => <SwapStaff at={s.id} id={p.id} close={() => close(false)} /> });
export const openSwap = (p: ProView) => openModal({ title: `把${nameOf(p)}換成${DEPTS[deptOf(p)].name}的誰？`, body: (close) => <Swap id={p.id} close={() => close(false)} /> });

/** 反過來：在家等座位的這一位，可以換下同部門的哪一位，人才和一般員工都列；帶來最少的排前面。 */
export function Seats({ p, close }: { p: ProView; close: () => void }) {
  const me = useStore((x) => x.me)!, now = useMinute(), here = me.studio?.id, dept = deptOf(p), many = me.studios.length > 1;
  const firms = [...me.studios].sort((a, b) => Number(b.id === here) - Number(a.id === here)).map((s) => ({ s, list: me.mates.filter((x) => x.companyId === s.id && deptOf(x) === dept).map((out): Pick => { const net = change(s, out, p, now); return { who: { p: out }, key: out.id, bring: bringOf(s, out, now), label: '換下他', run: () => swap(s, out, p, null, net) }; }).concat(staffOf(s, dept, p, me.cash, now)).sort(low) })).filter((x) => x.list.length); // 現在這間公司排前面
  return (
    <div className="swap">
      {firms.map(({ s, list }) => <Picks key={s.id} title={many ? `換下「${s.name}」${DEPTS[dept].name}的誰` : `換下${DEPTS[dept].name}的誰`} aside={s.id === here ? undefined : `他來這裡 ${signed(bringOf(s, p, now))}`} list={list} close={close} />)}
      {!firms.length && <p className="hint">{DEPTS[dept].name}沒有正在上班的人可以換。</p>}
    </div>
  );
}
