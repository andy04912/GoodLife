// 全部加薪：選要加幾成，所有公司正在上班的人才一起加，一般員工升一級薪資水準；先看每小時多付多少、還賺不賺錢。
import { useState, type ReactNode } from 'react';
import type { ProView, StudioView } from '../../shared/api.ts';
import { RAISE, raiseLoyalty, raisedPay } from '../../shared/career.ts';
import { CFG, WAGES, payroll, studioRate, type Wage } from '../../shared/economy.ts';
import { openModal, report } from './Modal.tsx';
import { NumField } from './NumField.tsx';
import { Foot } from './Sheet.tsx';
import { Facts2, Points } from './Table.tsx';
import { act, int, useStore, wage } from './store.ts';

type Rows = [string, ReactNode][];
/** 加得到的人：在家待命的不算；心意已決的留不住，不浪費錢。 */
const canRaise = (p: ProView) => p.companyId !== null && p.idle === 0 && !(p.own!.quit && p.own!.level === 2) && p.pay < RAISE.pay;
const canLift = (s: StudioView) => s.people.length > 0 && s.wage < WAGES.length - 1;
const sum = <T,>(list: T[], of: (x: T) => number) => list.reduce((n, x) => n + of(x), 0);

function RaiseBox({ close }: { close: (ok: boolean) => void }) {
  const me = useStore((x) => x.me)!, now = useStore((x) => x.now), [raw, setRaw] = useState('10'), [staff, setStaff] = useState(true), [busy, setBusy] = useState(false);
  const pct = Number(raw), fits = pct >= RAISE.min && pct <= RAISE.max, pros = me.mates.filter(canRaise), lifts = me.studios.filter(canLift), up = new Set(staff ? lifts.map((s) => s.id) : []);
  const pays = new Map(pros.map((p) => [p.id, raisedPay(p.pay, fits ? pct : 0)])), quit = pros.filter((p) => p.own!.quit), stay = quit.filter((p) => pays.get(p.id)! >= p.own!.quit).length, stuck = me.mates.filter((p) => p.own!.quit && p.own!.level === 2).length;
  const firms = me.studios.map((s) => {
    const next: StudioView = { ...s, wage: (up.has(s.id) ? s.wage + 1 : s.wage) as Wage, team: s.team.map((m) => ({ ...m, pay: pays.get(m.pro!) ?? m.pay })) }, morale = s.moraleUntil > now ? CFG.payCutOutput : 1;
    return { name: s.name, pay: payroll(s), payNext: payroll(next), net: studioRate(s, s.cycle, morale), netNext: studioRate(next, s.cycle, morale) };
  });
  const more = sum(firms, (f) => f.payNext - f.pay), broke = firms.filter((f) => f.payNext > f.pay && f.netNext <= 0), gains = pros.map((p) => Math.round(Math.min(100 - p.own!.loy, raiseLoyalty(p.pay, pays.get(p.id)!)))), n = (up.size ? sum(lifts, (s) => s.people.length) : 0) + pros.length;
  const levels = new Set(lifts.map((s) => s.wage)), step = levels.size === 1 ? `${WAGES[lifts[0]!.wage]!.name} → ${WAGES[lifts[0]!.wage + 1]!.name}` : '各升一級';
  const rows: Rows = [
    ...(me.studios.length > 1 ? [['範圍', `全部 ${me.studios.length} 間公司`]] as Rows : []),
    ...(pros.length ? [['人才', `${pros.length} 位`], ['人才忠誠馬上', `+${Math.max(...gains)}`]] as Rows : []),
    ...(quit.length ? [['想離職的會留下', `${stay}／${quit.length} 位`]] as Rows : []),
    ...(stuck ? [['心意已決，不加薪', `${stuck} 位`]] as Rows : []),
    ['每小時多付薪水', `−${wage(more)}`],
    ['每小時總薪水', `${int(sum(firms, (f) => f.pay))} → ${int(sum(firms, (f) => f.payNext))}`],
    ['每小時淨賺', `${int(sum(firms, (f) => f.net))} → ${int(sum(firms, (f) => f.netNext))}`],
  ];
  const give = async () => {
    setBusy(true);
    const r = await act<{ pros: number; staff: number; kept: number }>('talent/raise-everyone', { pct: pros.length ? pct : RAISE.min, staff: up.size > 0 });
    setBusy(false);
    if (r) { close(true); void report('大家都加薪了', false, { text: <Facts2 rows={[['人才', r.result.pros ? `${r.result.pros} 位` : null], ['一般員工', r.result.staff ? `${r.result.staff} 位` : null], ['決定留下來', r.result.kept ? `${r.result.kept} 位` : null], ['每小時多付薪水', `−${wage(more)}`]]} /> }); }
  };
  return (
    <div className="givebox">
      {pros.length > 0 && <NumField label="人才加幾 %" min={RAISE.min} max={RAISE.max} unit="%" value={raw} onChange={setRaw} quick={[10, 20, 50].map((x) => [`${x}%`, x] as const)} />}
      {lifts.length > 0 && <label className="toggle"><input type="checkbox" checked={staff} onChange={(e) => setStaff(e.target.checked)} />一般員工也加薪<small>{sum(lifts, (s) => s.people.length)} 位，薪資水準{step}</small></label>}
      {fits && n > 0 && <Facts2 rows={rows} />}
      {fits && broke.length > 0 && <Points list={broke.map((f) => `「${f.name}」賺的錢會不夠付薪水，沒有淨賺`)} />}
      <Foot><button className="cta big ghost" onClick={() => close(false)}>取消</button><button data-go className={broke.length ? 'cta big risk' : 'cta big'} disabled={busy || !fits || !n} onClick={() => void give()}>{n ? `幫 ${n} 位加薪` : '加薪'}</button></Foot>
    </div>
  );
}

/** 「我的員工」最上面的按鈕。 */
export function RaiseAll() {
  const none = useStore((x) => !x.me!.mates.some(canRaise) && !x.me!.studios.some(canLift));
  return <button className="cta ghost" disabled={none} onClick={() => void openModal({ title: '全部加薪', body: (close) => <RaiseBox close={close} /> })}>全部加薪</button>;
}
