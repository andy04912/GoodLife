// 換人：從座位上的人選誰來換，或從在家等座位的人選要換下誰；每一列直接按就換好。
import { useState } from 'react';
import type { ProView, StudioView } from '../../shared/api.ts';
import { CAREER } from '../../shared/career.ts';
import { talentById } from '../../shared/talents.ts';
import { DEPTS, teamWithout } from '../../shared/economy.ts';
import { TalentFace } from './Emblem.tsx';
import { Effects, openModal, report } from './Modal.tsx';
import { asMember, skillShort, usePool } from './Pool.tsx';
import { Facts2 } from './Table.tsx';
import { TalentCard, hiring, netOf } from './Talent.tsx';
import { act, goTab, set, span, useStore, wage } from './store.ts';
import { signed } from './Why.tsx';

const nameOf = (p: ProView) => talentById.get(p.talent)!.name;
const payOf = (p: ProView) => (p.mine ? p.pay : p.ask);
/** 這間公司把 out 換成 to 之後，每小時總共差多少，已經算進兩個人的薪水。 */
function change(s: StudioView, out: ProView, to: ProView, now: number) {
  const rest = { ...s, team: teamWithout(s.team, out.id) }, net = (p: ProView) => { const x = hiring(rest, [asMember(p, payOf(p))], now); return x.gain - x.pay; };
  return net(to) - net(out);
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
      <div className="acts"><button data-go className="cta big" disabled={busy} onClick={close}>在家等座位</button><button className="cta big risk" disabled={busy} onClick={() => void fire()}>炒魷魚</button></div>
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
/** bring：他自己每小時帶來多少（扣掉薪水），和人才資料頁同一個算法。同部門一起上班會互相影響，兩個人的數字相減不一定等於換完的變化，所以清單不並排寫差額，換好才寫。 */
interface Pick { p: ProView; bring: number; note?: string; label: string; run: () => Promise<boolean> }
/** 一段人才：每人一列，直接按；人多時先列前幾位。 */
function Picks({ title, aside, list, first, close }: { title: string; aside?: string; list: Pick[]; first: number; close: () => void }) {
  const [all, setAll] = useState(false), [busy, setBusy] = useState(false), n = all ? list.length : first;
  const go = async (x: Pick) => { setBusy(true); const ok = await x.run(); setBusy(false); if (ok) close(); };
  return list.length > 0 && (
    <section><h3>{title}{aside && <small>{aside}</small>}</h3>
      <ul className="poollist">{list.slice(0, n).map((x) => { const { p } = x, t = talentById.get(p.talent)!; return (
        <li key={p.id} className={t.rarity}>
          <span className="poolwho"><TalentFace id={p.talent} /><span><b>{t.name}<i className="st">{p.star}★</i></b><span className="poolgood">每小時帶來 <strong>{signed(x.bring)}</strong></span><small>專長：{skillShort({ id: p.talent, star: p.star })}</small>{x.note && <small>{x.note}</small>}{p.full && <i className="poollack">{p.full}</i>}</span></span>
          {!p.full && <span className="pooldo"><button className="cta" disabled={busy} onClick={() => void go(x)}>{x.label}</button></span>}
        </li>
      ); })}</ul>
      {list.length > n && <button className="more3" onClick={() => setAll(true)}>還有 {list.length - n} 位</button>}
    </section>
  );
}
const useMinute = () => useStore((x) => Math.floor(x.now / 60_000) * 60_000);
const deptOf = (p: ProView) => talentById.get(p.talent)!.dept;
const bringOf = (s: StudioView, p: ProView, now: number) => netOf(s, asMember(p, payOf(p)), now);
const full = (a: Pick, b: Pick) => Number(!!a.p.full) - Number(!!b.p.full); // 到上限的排最後，寫出原因
const high = (a: Pick, b: Pick) => full(a, b) || b.bring - a.bring || a.p.id - b.p.id, low = (a: Pick, b: Pick) => a.bring - b.bring || a.p.id - b.p.id;

/** 座位上的這一位要換成誰，只列同部門的：在家等座位的排最前面，再來是自己別間公司的，最後是還沒簽約的。 */
function Swap({ id, close }: { id: number; close: () => void }) {
  const pool = usePool(), me = useStore((x) => x.me)!, now = useMinute(), out = me.mates.find((x) => x.id === id), s = me.studios.find((x) => x.id === out?.companyId); // 他坐在哪間公司就換哪間，不看現在切到哪一間
  if (!s || !out) return <><p className="says">他已經不在這個座位上了。</p><div className="acts one"><button className="cta big" onClick={close}>知道了</button></div></>;
  // 兩間公司互換時，兩邊的變化加起來才是玩家真的多賺的
  const dept = deptOf(out), pick = (p: ProView): Pick => { const f = me.studios.find((x) => x.id === p.companyId && p.mine) ?? null, net = change(s, out, p, now) + (f ? change(f, p, out, now) : 0); return { p, bring: bringOf(s, p, now), note: f ? `和「${f.name}」互換` : p.mine ? undefined : `薪水 ${wage(p.ask)}／時`, label: p.mine ? '換成他' : '簽約換成他', run: () => swap(s, out, p, f, net) }; };
  const from = (list: ProView[]) => list.filter((p) => deptOf(p) === dept).map(pick).sort(high), home = from(me.mates.filter((p) => p.idle)), away = from(me.mates.filter((p) => p.companyId && p.companyId !== s.id)), fresh = from(pool.filter((p) => !p.mine && p.direct && (!p.why || p.full))), some = home.length + away.length + fresh.length > 0;
  return (
    <div className="swap">
      <Facts2 rows={[['他每小時帶來', signed(bringOf(s, out, now))]]} />
      <Picks title="在家等座位" list={home} first={6} close={close} />
      <Picks title="其他公司的人才" list={away} first={4} close={close} />
      <Picks title="還沒簽約" list={fresh} first={4} close={close} />
      {!some && <p className="hint">現在沒有{DEPTS[dept].name}的人才能來換。</p>}
      <div className={some ? 'acts one' : 'acts'}><button className="cta big ghost" onClick={close}>取消</button>{!some && <button className="cta big" onClick={() => { close(); set({ card: null }); goTab('talent'); }}>去人才池</button>}</div>
    </div>
  );
}
export const openSwap = (p: ProView) => openModal({ title: `把${nameOf(p)}換成${DEPTS[deptOf(p)].name}的誰？`, body: (close) => <Swap id={p.id} close={() => close(false)} /> });

/** 反過來：在家等座位的這一位，可以換下同部門的哪一位；帶來最少的排前面。 */
export function Seats({ p, close }: { p: ProView; close: () => void }) {
  const me = useStore((x) => x.me)!, now = useMinute(), here = me.studio?.id, dept = deptOf(p), many = me.studios.length > 1;
  const firms = [...me.studios].sort((a, b) => Number(b.id === here) - Number(a.id === here)).map((s) => ({ s, list: me.mates.filter((x) => x.companyId === s.id && deptOf(x) === dept).map((out): Pick => { const net = change(s, out, p, now); return { p: out, bring: bringOf(s, out, now), label: '換下他', run: () => swap(s, out, p, null, net) }; }).sort(low) })).filter((x) => x.list.length); // 現在這間公司排前面
  return (
    <div className="swap">
      {firms.map(({ s, list }) => <Picks key={s.id} title={many ? `換下「${s.name}」${DEPTS[dept].name}的誰` : `換下${DEPTS[dept].name}的誰`} aside={s.id === here ? undefined : `他來這裡 ${signed(bringOf(s, p, now))}`} list={list} first={4} close={close} />)}
      {!firms.length && <p className="hint">{DEPTS[dept].name}沒有正在上班的人才可以換。</p>}
    </div>
  );
}
