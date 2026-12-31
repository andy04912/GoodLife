// 發員工獎金：輸入要發多少錢，最多 BONUS.hours 小時的薪水；馬上寫出加多少。全公司發和單獨發共用同一個視窗。
import { useState, type ReactNode } from 'react';
import type { ProView, StudioView } from '../../shared/api.ts';
import { BONUS, bonusCost, bonusGain, calmNow, fairPay, loyaltyGoal, type Leaning } from '../../shared/career.ts';
import { payroll, personPay } from '../../shared/economy.ts';
import { skillSum, talentById, type Bonus, type Person } from '../../shared/talents.ts';
import { gapOf } from './Hire.tsx';
import { openModal, report } from './Modal.tsx';
import { NumField } from './NumField.tsx';
import { Foot } from './Sheet.tsx';
import { asMember } from './Pool.tsx';
import { Facts2, Points } from './Table.tsx';
import { act, get, int, useStore, lackOf } from './store.ts';
import { Line } from './ui.tsx';

type Rows = [string, ReactNode][];
interface Give { title: string; firm: number; perHour: number; path: string; body?: object; rows: (pct: number) => Rows; done: string; leaving?: boolean; floor?: number } // floor：至少要發幾成才有用
const less = (x: number) => `−${Math.round(x * 1000) / 10}%`;

function GiveBox({ g, close }: { g: Give; close: (ok: boolean) => void }) {
  const floor = g.leaving ? 100 : g.floor ?? 1, day = g.perHour * BONUS.hours, full = bonusCost(g.perHour, 100), least = Math.min(full, Math.ceil((day * floor) / 100 - 1e-6)), [raw, setRaw] = useState(String(Math.max(least, bonusCost(g.perHour, 50)))), [busy, setBusy] = useState(false), me = useStore((x) => x.me!), s = useStore((x) => x.me!.studios.find((k) => k.id === g.firm));
  if (!s) return null;
  const typed = Number(raw), fits = typed >= least && typed <= full, pct = typed >= full ? 100 : Math.max(floor, Math.min(100, (typed / day) * 100)); // 伺服器收的是上限的百分之幾
  const cost = bonusCost(g.perHour, pct), gap = gapOf(s, cost), short = lackOf(me, gap), rows = g.rows(pct);
  const give = async () => {
    setBusy(true);
    const r = await act(g.path, { ...g.body, pct, own: gap > 0, at: g.firm });
    setBusy(false);
    if (r) { close(true); void report(g.done, false, { text: <Facts2 rows={[['獎金', int(cost)], ...rows]} /> }); }
  };
  return (
    <div className="givebox">
      <NumField label="獎金" note={`最多 ${BONUS.hours} 小時薪水`} min={least} max={full} value={raw} onChange={setRaw} quick={[25, 50, 100].map((x) => [`${x}%`, bonusCost(g.perHour, x)] as const)} />
      {fits ? <Facts2 rows={[...(cost > gap ? [['公司現金', `−${int(cost - gap)}`]] as Rows : []), ...(gap ? [['個人現金補', `−${int(gap)}`]] as Rows : []), ...rows]} />
        : typed < least && floor > 1 && <Facts2 rows={[g.leaving ? ['他的決定', '還是想走，要發滿 100%'] : ['上次的獎金還有效', `要發 ${int(least)} 以上`]]} />}
      <Foot><button className="cta big ghost" onClick={() => close(false)}>取消</button><button data-go className="cta big" disabled={busy || !fits || short > 0} onClick={() => void give()}>{!fits ? '發獎金' : short > 0 ? `還差 ${int(short)}` : `發 ${int(cost)}`}</button></Foot>
    </div>
  );
}
const LAST = BONUS.lastMs / 86_400_000;
/** 員工想離職的機率；上次發得比較多就維持上次的。 */
const calmGive = (label: string, b: Bonus | undefined, calm: number, now: number): Rows => { const old = calmNow(b, now); return old > calm ? [[label, `維持 ${less(old)}`]] : [[`${LAST} 天內${label}`, less(calm)]]; };
const openGive = (g: Give) => void openModal({ title: g.title, body: (close) => <GiveBox g={g} close={close} /> });

/** 公司頁：全公司一起發。 */
export function BonusCard({ s }: { s: StudioView }) {
  const now = useStore((x) => x.now), stars = s.team.length > 0, day = bonusCost(payroll(s), 100), none = !s.people.length && !stars;
  const run = () => openGive({
    title: '全公司發獎金', firm: s.id, perHour: payroll(s), path: 'studio/bonus', done: '獎金發下去了，大家都很開心',
    rows: (pct) => { const all = get().me!.mates.filter((p) => p.companyId === s.id).map((p) => bonusGain(BONUS.all.loy, pct, p.own!.loy)); return [['公司形象', `+${bonusGain(BONUS.all.brand, pct, s.brand)}`], ...(all.length ? [['每位人才的忠誠', `+${Math.max(...all)}`]] as Rows : []), ...(s.people.length ? calmGive('員工想離職的機率', s.bonus, (BONUS.all.calm * pct) / 100, now) : [])]; },
  });
  return (
    <section className="card bonuscard"><header><b>員工獎金</b><small>發滿 {int(day)}</small></header>
      <div className="line"><Points list={[`公司形象最多 +${BONUS.all.brand}`, `人才忠誠最多 +${BONUS.all.loy}`, '沒有次數限制']} /><button className="chip" disabled={none} onClick={run}>全公司發</button></div>
    </section>
  );
}

/** 已經想離職的人，獎金留不留得住。 */
const stayNote = (level: Leaning) => (level === 2 ? '心意已決，獎金留不住' : level === 1 ? '很想走，要加薪才留得住' : '發 100% 他就留下來');

/** 人才資料：單獨發給他。 */
export function ProBonus({ p, at }: { p: ProView; at: StudioView }) {
  const own = p.own!, { name } = talentById.get(p.talent)!, quit = own.quit > 0;
  const run = () => openGive({
    title: `發獎金給${name}`, firm: at.id, perHour: p.pay, path: 'talent/bonus', body: { id: p.id }, leaving: quit, done: quit ? `${name}決定留下來` : `${name}收到獎金了`,
    rows: (pct) => { const gain = bonusGain(BONUS.one.loy, pct, own.loy), k = p.contest, step = (x: number) => Math.round((x - 50) * 0.4); return [
      ...(quit ? [['他的決定', '留下來']] as Rows : []), ['忠誠', `+${gain}`], ['發完後的忠誠', `${Math.round(own.loy + gain)}`], ['之後慢慢回到', `${loyaltyGoal(p.pay, fairPay(at, asMember(p)), at.brand, at.tired, skillSum(at.team, 'loyal'))}`],
      ...(k?.why === 'poach' && p.stay !== null ? [['他給你的分數', `約 ${p.stay + step(own.loy + gain) - step(own.loy)} 分`], ['別家最高', `${k.offers[0]?.score ?? 0} 分`]] as Rows : []),
    ]; },
  });
  return <Line icon="fin" name="獎金" note={quit ? stayNote(own.level) : `忠誠最多 +${BONUS.one.loy}`}><button className="chip" disabled={quit ? own.level > 0 : own.loy >= 100} onClick={run}>{!quit && own.loy >= 100 ? '忠誠已滿' : '發獎金'}</button></Line>;
}

/** 一般員工資料：單獨發給他。 */
export function PersonBonus({ s, p, name }: { s: StudioView; p: Person; name: string }) {
  const now = useStore((x) => x.now), floor = Math.max(1, (calmNow(p.bonus, now) / BONUS.one.calm) * 100), x = s.leaving.find((k) => k.id === p.id);
  const run = () => openGive({
    title: `發獎金給${name}`, firm: s.id, perHour: personPay(s, p.d) + (p.up ?? 0), path: 'studio/bonus-one', body: { person: p.id }, leaving: Boolean(x), floor, done: x ? `${name}決定留下來` : `${name}收到獎金了`,
    rows: (pct) => [...(x ? [['他的決定', '留下來']] as Rows : []), [`${LAST} 天內想離職的機率`, less((BONUS.one.calm * pct) / 100)]],
  });
  return <ul className="prolines"><Line icon="fin" name="獎金" note={x ? stayNote(x.level) : '較不會想離職'}><button className="chip" disabled={x ? x.level > 0 : false} onClick={run}>發獎金</button></Line></ul>;
}
/** 獎金還有效的時候，資料表多一行。 */
export const calmRow = (b: Bonus | undefined, now: number): Rows => (calmNow(b, now) > 0 ? [['獎金：想離職的機率', less(calmNow(b, now))]] : []);
