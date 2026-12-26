// 想離職的一般員工：不嚴重的可以加薪留人，心意已決的留不住。
import { useState } from 'react';
import type { LeaveView, StudioView } from '../../shared/api.ts';
import { LEAVE } from '../../shared/career.ts';
import { DEPTS, personPay } from '../../shared/economy.ts';
import { personInfo } from '../../shared/talents.ts';
import { PersonFace } from './Emblem.tsx';
import { ask, report } from './Modal.tsx';
import { act, span, useStore, wage } from './store.ts';

export const Level = ({ v }: { v: 0 | 1 | 2 }) => <i className={`lean l${v}`}>{LEAVE.names[v]}</i>;

function Row({ s, x }: { s: StudioView; x: LeaveView }) {
  const now = useStore((k) => k.now), [busy, setBusy] = useState(false), p = s.people.find((k) => k.id === x.id);
  if (!p) return null;
  const { name } = personInfo(s.id, x.id), pay = personPay(s, p.d) + (p.up ?? 0);
  const keep = async () => { setBusy(true); if (await act('studio/keep', { person: x.id, at: s.id })) void report(`${name}決定留下來`, false, { list: [{ text: `薪水 ${wage(pay)} → ${wage(pay + x.up)}／時`, tone: 'down' }] }); setBusy(false); };
  const go = async () => { if (x.level < 2 && !await ask({ title: `讓${name}離開？`, yes: '讓他走', danger: true, lines: [{ text: '少一名員工，空出一個座位', tone: 'down' }, { text: '自己要走的，不用付資遣費', tone: 'up' }] })) return; setBusy(true); if (await act('studio/release', { person: x.id, at: s.id })) void report(`${name}離職了`, false, { text: '你祝福他一路順風。' }); setBusy(false); };
  return (
    <li><PersonFace companyId={s.id} id={x.id} /><div><p><b>{name}</b><Level v={x.level} /></p><small>{DEPTS[p.d].name}・{x.why}</small>
      <div className="pair even">{x.level < 2 ? <><button className="cta" disabled={busy} onClick={() => void keep()}>加薪 {wage(x.up)} 留人</button><button className="cta ghost" disabled={busy} onClick={() => void go()}>讓他走</button></> : <button className="cta ghost" disabled={busy} onClick={() => void go()}>祝福他離開</button>}</div>
      <small>剩 {span(x.until - now)}{x.level < 2 ? '，沒理他就會走' : '，加薪也留不住'}</small></div></li>
  );
}
export function Leaving({ s }: { s: StudioView }) {
  return s.leaving.length > 0 && <section className="card quitting"><header><b>有人想離職</b><small>{s.leaving.length} 位</small></header><ul>{s.leaving.map((x) => <Row key={x.id} s={s} x={x} />)}</ul></section>;
}
