// 座位上的人才直接換成另一位：列出能馬上來的人，每一列直接按「換成他」。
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

const FIRST = 6; // 先顯示幾位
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

function Swap({ id, close }: { id: number; close: () => void }) {
  const pool = usePool(), me = useStore((x) => x.me)!, now = useStore((x) => Math.floor(x.now / 60_000) * 60_000), [busy, setBusy] = useState(false), [all, setAll] = useState(false), s = me.studio, out = me.mates.find((x) => x.id === id);
  if (!s || !out || out.companyId !== s.id) return <><p className="says">他已經不在這個座位上了。</p><div className="acts one"><button className="cta big" onClick={close}>知道了</button></div></>;
  // 兩間公司互換時，兩邊的變化加起來才是玩家真的多賺的
  const firm = (p: ProView) => me.studios.find((x) => x.id === p.companyId && p.mine) ?? null, gain = (p: ProView) => { const f = firm(p); return change(s, out, p, now) + (f ? change(f, p, out, now) : 0); };
  const rows = [...me.mates.filter((p) => p.companyId !== s.id), ...pool.filter((p) => !p.mine && p.direct && (!p.why || p.full))].map((p) => ({ p, net: gain(p) })).sort((a, b) => Number(!!a.p.full) - Number(!!b.p.full) || b.net - a.net || a.p.id - b.p.id), n = all ? rows.length : FIRST, some = rows.some((x) => !x.p.full); // 到上限的排最後，寫出原因
  const go = async (p: ProView, net: number) => {
    const f = firm(p);
    setBusy(true);
    const r = await act('studio/swap', { id: out.id, to: p.id, ...(!p.mine && { pay: p.ask }) });
    setBusy(false);
    if (!r) return;
    close(); set({ card: null });
    const lines = [{ text: `每小時賺的錢 ${signed(net)}`, tone: net >= 0 ? 'up' as const : 'down' as const }], face = <TalentCard id={p.talent} star={p.star} />, title = `${nameOf(p)}來上班了`;
    if (f) void report(title, false, { face, list: [...lines, { text: `${nameOf(out)}到「${f.name}」上班`, tone: 'up' }] });
    else void openModal({ title, body: (done) => <After out={out} lines={lines} close={() => done(false)} /> });
  };
  return (
    <div className="swap">
      {rows.length ? <ul className="poollist">{rows.slice(0, n).map(({ p, net }) => { const t = talentById.get(p.talent)!, f = firm(p); return (
        <li key={p.id} className={t.rarity}>
          <span className="poolwho"><TalentFace id={p.talent} /><span><b>{t.name}<i className="st">{p.star}★</i></b><span className="poolgood">每小時多賺 <strong>{signed(net)}</strong></span><small>專長：{skillShort({ id: p.talent, star: p.star })}</small><small>{f ? `在「${f.name}」，兩人互換` : p.mine ? '在家等座位' : '還沒簽約'}</small>{p.full && <i className="poollack">{p.full}</i>}</span></span>
          {!p.full && <span className="pooldo"><button className="cta" disabled={busy} onClick={() => void go(p, net)}>{p.mine ? '換成他' : '簽約換成他'}</button><small>薪水 {wage(payOf(p))}／時</small></span>}
        </li>
      ); })}</ul> : <p className="hint">現在沒有能馬上來的人才。</p>}
      {rows.length > n && <button className="more3" onClick={() => setAll(true)}>還有 {rows.length - n} 位</button>}
      <div className={some ? 'acts one' : 'acts'}><button className="cta big ghost" onClick={close}>取消</button>{!some && <button className="cta big" onClick={() => { close(); set({ card: null }); goTab('talent'); }}>去人才池</button>}</div>
    </div>
  );
}
export const openSwap = (p: ProView) => openModal({ title: `把${nameOf(p)}換成誰？`, body: (close) => <Swap id={p.id} close={() => close(false)} /> });
