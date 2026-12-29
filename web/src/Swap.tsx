// 換人：從座位上的人選誰來換，或從在家等座位的人選要換下誰；每一列直接按就換好。
import { useState } from 'react';
import type { ProView, StudioView } from '../../shared/api.ts';
import { CAREER } from '../../shared/career.ts';
import { talentById } from '../../shared/talents.ts';
import { teamWithout } from '../../shared/economy.ts';
import { TalentFace } from './Emblem.tsx';
import { Effects, openModal, report } from './Modal.tsx';
import { asMember, skillShort, usePool } from './Pool.tsx';
import { Facts2 } from './Table.tsx';
import { TalentCard, hiring } from './Talent.tsx';
import { act, goTab, set, span, useStore, wage } from './store.ts';
import { signed } from './Why.tsx';

const nameOf = (p: ProView) => talentById.get(p.talent)!.name;
const payOf = (p: ProView) => (p.mine ? p.pay : p.ask);
/** 這間公司把 out 換成 to 之後，每小時多賺多少，已經算進兩個人的薪水。 */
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
interface Pick { p: ProView; net: number; note?: string; label: string; run: () => Promise<boolean> }
/** 一段人才：每人一列，直接按；人多時先列前幾位。 */
function Picks({ title, list, first, close }: { title: string; list: Pick[]; first: number; close: () => void }) {
  const [all, setAll] = useState(false), [busy, setBusy] = useState(false), n = all ? list.length : first;
  const go = async (x: Pick) => { setBusy(true); const ok = await x.run(); setBusy(false); if (ok) close(); };
  return list.length > 0 && (
    <section><h3>{title}<small>{list.length} 位</small></h3>
      <ul className="poollist">{list.slice(0, n).map((x) => { const { p } = x, t = talentById.get(p.talent)!; return (
        <li key={p.id} className={t.rarity}>
          <span className="poolwho"><TalentFace id={p.talent} /><span><b>{t.name}<i className="st">{p.star}★</i></b><span className="poolgood">每小時多賺 <strong>{signed(x.net)}</strong></span><small>專長：{skillShort({ id: p.talent, star: p.star })}</small>{x.note && <small>{x.note}</small>}{p.full && <i className="poollack">{p.full}</i>}</span></span>
          {!p.full && <span className="pooldo"><button className="cta" disabled={busy} onClick={() => void go(x)}>{x.label}</button><small>薪水 {wage(payOf(p))}／時</small></span>}
        </li>
      ); })}</ul>
      {list.length > n && <button className="more3" onClick={() => setAll(true)}>還有 {list.length - n} 位</button>}
    </section>
  );
}
const useMinute = () => useStore((x) => Math.floor(x.now / 60_000) * 60_000);
const best = (a: Pick, b: Pick) => Number(!!a.p.full) - Number(!!b.p.full) || b.net - a.net || a.p.id - b.p.id; // 到上限的排最後，寫出原因

/** 座位上的這一位要換成誰：在家等座位的排最前面，再來是自己別間公司的，最後是還沒簽約的。 */
function Swap({ id, close }: { id: number; close: () => void }) {
  const pool = usePool(), me = useStore((x) => x.me)!, now = useMinute(), out = me.mates.find((x) => x.id === id), s = me.studios.find((x) => x.id === out?.companyId); // 他坐在哪間公司就換哪間，不看現在切到哪一間
  if (!s || !out) return <><p className="says">他已經不在這個座位上了。</p><div className="acts one"><button className="cta big" onClick={close}>知道了</button></div></>;
  // 兩間公司互換時，兩邊的變化加起來才是玩家真的多賺的
  const pick = (p: ProView): Pick => { const f = me.studios.find((x) => x.id === p.companyId && p.mine) ?? null, net = change(s, out, p, now) + (f ? change(f, p, out, now) : 0); return { p, net, note: f ? `和「${f.name}」互換` : undefined, label: p.mine ? '換成他' : '簽約換成他', run: () => swap(s, out, p, f, net) }; };
  const home = me.mates.filter((p) => p.idle).map(pick).sort(best), away = me.mates.filter((p) => p.companyId && p.companyId !== s.id).map(pick).sort(best), fresh = pool.filter((p) => !p.mine && p.direct && (!p.why || p.full)).map(pick).sort(best), some = [...home, ...away, ...fresh].some((x) => !x.p.full);
  return (
    <div className="swap">
      <Picks title="在家等座位" list={home} first={6} close={close} />
      <Picks title="其他公司的人才" list={away} first={4} close={close} />
      <Picks title="還沒簽約" list={fresh} first={4} close={close} />
      {!some && !fresh.length && <p className="hint">現在沒有能馬上來的人才。</p>}
      <div className={some ? 'acts one' : 'acts'}><button className="cta big ghost" onClick={close}>取消</button>{!some && <button className="cta big" onClick={() => { close(); set({ card: null }); goTab('talent'); }}>去人才池</button>}</div>
    </div>
  );
}
export const openSwap = (p: ProView) => openModal({ title: `把${nameOf(p)}換成誰？`, body: (close) => <Swap id={p.id} close={() => close(false)} /> });

/** 反過來：在家等座位的這一位，可以換下哪一位正在上班的人才。 */
export function Seats({ p, close }: { p: ProView; close: () => void }) {
  const me = useStore((x) => x.me)!, now = useMinute(), here = me.studio?.id, firms = [...me.studios].sort((a, b) => Number(b.id === here) - Number(a.id === here)); // 現在這間公司排前面
  const list = (s: StudioView) => me.mates.filter((x) => x.companyId === s.id).map((out): Pick => { const net = change(s, out, p, now); return { p: out, net, label: '換下他', run: () => swap(s, out, p, null, net) }; }).sort(best);
  return <div className="swap">{firms.map((s) => <Picks key={s.id} title={firms.length > 1 ? `換下「${s.name}」的誰` : '換下誰'} list={list(s)} first={4} close={close} />)}</div>;
}
