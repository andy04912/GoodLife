// 招募員工：選部門、看清楚多賺多少，公司現金不夠就用個人現金補。
import { useMemo, useState } from 'react';
import type { StudioView } from '../../shared/api.ts';
import { CFG, DEPTS, DEPT_IDS, headcount, hireCost, finDiscount, hrDiscount, marketBoost, personPay, seats, studioRate, type DeptId } from '../../shared/economy.ts';
import { personInfo, talentById } from '../../shared/talents.ts';
import { PersonFace } from './Emblem.tsx';
import { ask, openModal, report } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { Facts2 } from './Table.tsx';
import { act, get, goTab, int, span, useStore, wage } from './store.ts';
import { Icon } from './ui.tsx';

/** 還差多少要從個人現金補。 */
export const gapOf = (s: StudioView, cost: number) => Math.max(0, Math.ceil(cost - s.treasury));
/** 公司現金不夠時，先問要不要用個人現金補；取消時回傳 null。 */
export async function fund(s: StudioView, cost: number, what: string): Promise<{ own?: true } | null> {
  const gap = gapOf(s, cost);
  if (!gap) return {};
  const ok = await ask({ title: `用個人現金補 ${int(gap)}？`, text: <Facts2 rows={[[what, int(cost)], ['公司現金', int(s.treasury)]]} />, yes: '補上', lines: [{ text: `個人現金 −${int(gap)}`, tone: 'down' }, ...(s.status === 'listed' ? [{ text: '補的錢依市價換成你的新股', tone: 'up' as const }] : [])] });
  return ok ? { own: true } : null;
}

/** 多請一個人之後的公司。 */
const plus = (s: StudioView, d: DeptId) => ({ ...s, dept: { ...s.dept, [d]: { ...s.dept[d], n: s.dept[d].n + 1 } } });
export const hireGain = (s: StudioView, d: DeptId) => studioRate(plus(s, d), s.cycle) - studioRate(s, s.cycle);
const pc = (x: number) => `${Math.round(x * 100)}%`;
/** 部門前後差在哪裡，直接寫數字。 */
export function compare(s: StudioView, to: StudioView, d: DeptId) {
  if (d === 'mkt') return `公司評價加成 ${pc(marketBoost(s))} → ${pc(marketBoost(to))}`;
  if (d === 'fin') return `全公司薪水便宜 ${pc(finDiscount(s))} → ${pc(finDiscount(to))}`;
  if (d === 'hr') return `請人升級便宜 ${pc(hrDiscount(s))} → ${pc(hrDiscount(to))}`;
  const gain = studioRate(to, s.cycle) - studioRate(s, s.cycle);
  return gain >= 0 ? `每小時多賺 ${int(gain)}` : `每小時少賺 ${int(-gain)}`;
}
/** 現在請哪個部門的人最能賺錢。 */
export const bestDept = (s: StudioView): DeptId => (hireGain(s, 'rd') > hireGain(s, 'sales') ? 'rd' : 'sales');

function Hire({ first, close }: { first?: DeptId; close: () => void }) {
  const s = useStore((x) => x.me!.studio)!, cash = useStore((x) => x.me!.cash), now = useStore((x) => x.now);
  const best = useMemo(() => bestDept(s), [s]), [picked, setPicked] = useState<DeptId | null>(first ?? null), [busy, setBusy] = useState(false), [came, setCame] = useState(0);
  const d = picked ?? best, cost = hireCost(s), gap = gapOf(s, cost), used = headcount(s), room = seats(s.floors), full = used >= room;
  const hire = async () => {
    const lesson = get().me!.guide?.includes('hire') === false; // 教學中只請一位就繼續下一步
    setBusy(true);
    for (;;) {
      const now = get().me!.studio!, price = hireCost(now), before = now, r = await act<{ person: { id: number } }>('studio/hire', { dept: d, own: gapOf(now, price) > 0 });
      if (!r) break;
      setCame((n) => n + 1);
      const s2 = get().me!.studio!, id = r.result.person.id, room2 = headcount(s2) < seats(s2.floors) && gapOf(s2, hireCost(s2)) <= get().me!.cash;
      const again = await report(`${personInfo(s2.id, id).name}來上班了`, false, { face: <span className="hello"><PersonFace companyId={s2.id} id={id} /></span>, text: `${DEPTS[d].name}・${personInfo(s2.id, id).quirk}`, list: [{ text: compare(before, s2, d), tone: 'up' }], ...(!lesson && room2 && { more: <span className="twice">再請一位<small>{int(hireCost(s2))}</small></span> }) });
      if (lesson) { close(); break; }
      if (!again) break;
    }
    setBusy(false);
  };
  return (
    <div className="hire">
      <p className="says">員工到不同部門，幫的忙不一樣。</p>
      <div className="posts" role="radiogroup" aria-label="部門">{DEPT_IDS.map((k) => (
        <button key={k} role="radio" aria-checked={k === d} onClick={() => setPicked(k)}>
          <span className={`badge ${k}`}><Icon name={k} /></span>
          <span><b>{DEPTS[k].name}{k === best && <i>最賺</i>}</b><small>{DEPTS[k].about}</small></span>
          <em>{compare(s, plus(s, k), k)}<small>現在 {s.dept[k].n + s.team.filter((m) => talentById.get(m.id)!.dept === k).length} 人・薪水 {wage(personPay(s, k))}/時</small></em>
        </button>
      ))}</div>
      {full ? (
        <><Facts2 rows={[['座位', `${used}／${room}，滿了`], s.buildUntil > now ? [`${s.floors + 1} 樓蓋好還要`, span(s.buildUntil - now)] : ['加蓋一層樓', `座位 +${CFG.seatsPerFloor}`]]} />
          <Foot><button className="cta big ghost" onClick={close}>關閉</button><button className="cta big" onClick={() => { close(); goTab('expand'); }}>{s.buildUntil > now ? '看施工進度' : '去加蓋'}</button></Foot></>
      ) : (
        <><Facts2 rows={[['座位', `${used}／${room}`], ['公司現金付', cost > gap && int(cost - gap)], ['個人現金付', gap > 0 && gap <= cash && int(gap)], ['付完公司現金剩', gap === 0 && int(s.treasury - cost)], ['還差', gap > cash && int(gap - cash)]]} />
          <Foot><button className="cta big ghost" onClick={close}>{came ? '完成' : '取消'}</button><button className="cta big" disabled={busy || gap > cash} onClick={() => void hire()}>請一位（{int(cost)}）</button></Foot></>
      )}
    </div>
  );
}

export const openHire = (first?: DeptId) => { if (get().me?.studio) void openModal({ title: '招募員工', body: (close) => <Hire first={first} close={() => close(true)} /> }); };

/** 公司頁最顯眼的按鈕：不管錢夠不夠都能點，點開再說明怎麼付。 */
export function HireButton() {
  const s = useStore((x) => x.me!.studio)!, now = useStore((x) => x.now), free = seats(s.floors) - headcount(s), d = useMemo(() => bestDept(s), [s]);
  return free > 0 ? (
    <button className="hirebig" data-guide="hire" onClick={() => openHire()}><i aria-hidden="true">+</i><span><b>招募員工</b><small>{int(hireCost(s))}／位・剩 {free} 座位</small></span><em>多賺 {int(hireGain(s, d))}／時</em></button>
  ) : (
    <button className="hirebig full" data-guide="hire" onClick={() => goTab('expand')}><i aria-hidden="true">↑</i><span><b>{s.buildUntil > now ? '座位滿了，加蓋中' : '座位滿了，去加蓋'}</b><small>{s.buildUntil > now ? `再 ${span(s.buildUntil - now)}就有新座位` : '多一層樓就多 6 個座位'}</small></span><em>›</em></button>
  );
}
