// 我的員工：人才和一般員工放在一起，都是已經在你公司的人。
import type { ReactNode } from 'react';
import type { ProView, StudioView } from '../../shared/api.ts';
import { CAREER, LEAVE, fairPay, loyaltyGoal } from '../../shared/career.ts';
import { DEPTS, DEPT_IDS, headcount, payroll, personPay, seats } from '../../shared/economy.ts';
import { RARITY, personInfo, skillSum, talentById, type Person } from '../../shared/talents.ts';
import { PersonFace, TalentFace } from './Emblem.tsx';
import { openHire } from './Hire.tsx';
import { report } from './Modal.tsx';
import { asMember } from './Pool.tsx';
import { RaiseAll } from './Raise.tsx';
import { netOf } from './Talent.tsx';
import { Table } from './Table.tsx';
import { act, int, set, useStore, wage } from './store.ts';
import { Confirm } from './ui.tsx';
import { signed } from './Why.tsx';

export function Crew() {
  const me = useStore((s) => s.me)!, s = me.studio;
  if (!s) return <p className="hint">先開一間公司，才有員工。</p>;
  const low = me.mates.filter((p) => p.company && p.fair > p.pay), more = low.reduce((n, p) => n + p.fair - p.pay, 0), free = seats(s.floors) - headcount(s);
  return (
    <>
      <section className="card"><header><b>我的員工</b><small>{s.name}</small></header>
        <dl className="tiles crewsum"><div><dt>座位</dt><dd>{headcount(s)}／{seats(s.floors)}</dd></div><div><dt>人才</dt><dd>{me.mates.length} 位</dd></div><div><dt>一般員工</dt><dd>{s.people.length} 位</dd></div><div><dt>每小時薪水</dt><dd>−{int(payroll(s))}</dd></div></dl>
        <div className="pair even"><button className="cta" disabled={free <= 0} onClick={() => openHire()}>{free > 0 ? '招募一般員工' : '座位滿了，先加蓋'}</button><RaiseAll /></div>
      </section>
      <Pros mates={me.mates} studios={me.studios} />
      {me.mates.length > 0 && <section className="card">
        <label className="toggle"><input type="checkbox" checked={me.guard} onChange={(e) => void act('talent/guard', { on: e.target.checked })} />自動加薪留人<small>有人挖角或想離職，你沒空處理時才加</small></label>
        {low.length > 0 && <Confirm className="cta ghost" about={{ title: '全部加到行情？', yes: '加薪', lines: [{ text: `每小時薪水 −${wage(more)}`, tone: 'down' }, { text: '忠誠馬上提高，比較不會離職', tone: 'up' }] }} onRun={() => void act<{ n: number }>('talent/raise-all').then((r) => r && report(`${r.result.n} 位加薪了`))}>{low.length} 位低於行情，加到行情</Confirm>}
      </section>}
      <Staff s={s} />
    </>
  );
}

function Pros({ mates, studios }: { mates: ProView[]; studios: StudioView[] }) {
  const now = useStore((x) => Math.floor(x.now / 60_000) * 60_000), firm = (p: ProView) => studios.find((x) => x.id === p.companyId) ?? null, worth = (p: ProView) => { const c = firm(p); return c ? netOf(c, asMember(p, p.pay), now) : 0; };
  const goal = (p: ProView) => { const c = firm(p); return c ? loyaltyGoal(p.pay, fairPay(c, asMember(p)), c.brand, c.tired, skillSum(c.team, 'loyal')) : p.own!.loy; }, rows = [...mates].sort((a, b) => a.own!.loy - b.own!.loy);
  return (
    <section className="card tablecard"><header><b>人才</b><small>{mates.length} 位</small></header>
      {!rows.length ? <p className="hint">還沒有人才，去人才池找。</p> : <Table rows={rows} id={(p) => p.id} label={(p) => `看${talentById.get(p.talent)!.name}的資料`} onRow={(p) => set({ card: { pro: p.id } })} cols={[
        { key: 'name', name: '人才', wide: true, by: (p) => p.star, cell: (p) => <ProName p={p} state={<span className="cellstate">薪水 {wage(p.pay)}</span>} /> },
        { key: 'loy', name: '忠誠', by: (p) => p.own!.loy, cell: (p) => { const g = goal(p), d = g - p.own!.loy; return p.idle ? <span className="cellsub">待命</span> : <><b className={p.own!.loy < CAREER.openAt ? 'fail' : ''}>{p.own!.loy}</b>{Math.abs(d) > 2 && <small className={d < 0 ? 'minus' : 'plus'}>{d < 0 ? '↘' : '↗'} {g}</small>}</>; } },
        { key: 'net', name: '帶來', by: worth, cell: (p) => <b>{signed(worth(p))}</b> },
      ]} />}
    </section>
  );
}
/** 表格第一欄：臉、名字、星等、稀有度與部門。 */
export function ProName({ p, sub, state }: { p: ProView; sub?: string; state?: ReactNode }) {
  const t = talentById.get(p.talent)!;
  return <span className={`pname ${t.rarity}`}><TalentFace id={p.talent} /><span><b>{t.name}</b>{state}<small><i className="st">{p.star}★</i>{sub ?? `${RARITY[t.rarity].name}・${DEPTS[t.dept].name.replace('部', '')}`}</small></span></span>;
}

function Staff({ s }: { s: StudioView }) {
  const rows = [...s.people].sort((a, b) => DEPT_IDS.indexOf(a.d) - DEPT_IDS.indexOf(b.d) || a.id - b.id), quit = (p: Person) => s.leaving.find((x) => x.id === p.id), pay = (p: Person) => personPay(s, p.d) + (p.up ?? 0);
  return (
    <section className="card tablecard"><header><b>一般員工</b><small>{rows.length} 位</small></header>
      {!rows.length ? <p className="hint">還沒有一般員工。</p> : <Table rows={rows} id={(p) => p.id} label={(p) => `看${personInfo(s.id, p.id).name}的資料`} onRow={(p) => set({ card: { person: p.id } })} cols={[
        { key: 'name', name: '員工', wide: true, cell: (p) => <span className="pname"><PersonFace companyId={s.id} id={p.id} /><span><b>{personInfo(s.id, p.id).name}</b></span></span> },
        { key: 'dept', name: '部門', by: (p) => -DEPT_IDS.indexOf(p.d), cell: (p) => <span className="cellsub">{DEPTS[p.d].name.replace('部', '')}</span> },
        { key: 'pay', name: '薪水', by: pay, cell: (p) => <b>{wage(pay(p))}</b> },
        { key: 'state', name: '狀態', cell: (p) => { const x = quit(p); return x ? <i className={`lean l${x.level}`}>{LEAVE.names[x.level]}</i> : <span className="cellsub">正常</span>; } },
      ]} />}
    </section>
  );
}
