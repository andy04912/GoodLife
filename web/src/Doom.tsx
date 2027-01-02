// 市場信心、下市警告與下市後還債：自己的公司直接按按鈕自救，別人的公司看得到還差多少。
import type { CompanyDetail, StudioView } from '../../shared/api.ts';
import { DOOM, MEDIA, WAYS, comboPower, type Way } from '../../shared/arena.ts';
import { DAY, HOUR } from '../../shared/economy.ts';
import { fund, gapOf } from './Hire.tsx';
import { ask, report } from './Modal.tsx';
import { Bar, Raid, usePool } from './Pool.tsx';
import { Facts2, Points } from './Table.tsx';
import { tint } from './jsx/paint.ts';
import { act, clock, int, span, useStore } from './store.ts';

/** 剩幾點信心；自己的公司越低越糟，對手的越低越好。mark：這時候要看的那條線。 */
const Trust = ({ v, warned, foe }: { v: number; warned: boolean; foe?: boolean }) => {
  const low = v < DOOM.safe;
  return <Bar v={v} tone={low === Boolean(foe) ? 'good' : v < DOOM.warn || foe ? 'bad' : 'mid'} mark={warned ? DOOM.safe : DOOM.warn} />;
};

/** 自己的公司：信心沒滿、收到警告或正在還債時才出現。 */
export function Rescue({ s }: { s: StudioView }) {
  const now = useStore((x) => x.now), cash = useStore((x) => x.me!.cash);
  if (s.wind) {
    const { owe, until } = s.wind, gap = gapOf(s, owe), own = Math.min(gap, Math.floor(cash)), pay = Math.min(owe, Math.floor(s.treasury) + own);
    const settle = async () => {
      if (own > 0 && !await ask({ title: `還股東 ${int(pay)}？`, yes: '還錢', lines: [{ text: `公司現金 −${int(pay - own)}`, tone: 'down' }, { text: `個人現金 −${int(own)}`, tone: 'down' }, ...(pay < owe ? [{ text: `還差 ${int(owe - pay)}`, tone: 'down' as const }, { text: `${span(until - now)}內要還清`, tone: 'down' as const }] : [{ text: '公司不會倒閉', tone: 'up' as const }, { text: '之後可以重新上市', tone: 'up' as const }])] })) return;
      const r = await act<{ paid: number; left: number }>('studio/settle', { own: own > 0 });
      if (r) report(r.result.left > 0 ? `還了 ${int(r.result.paid)}，還差 ${int(r.result.left)}` : '還清了，公司活下來了！');
    };
    return (
      <section className="card rescue danger"><header><b>已經下市，要還股東的錢</b><small>剩 {span(until - now)}</small></header>
        <Facts2 rows={[['還差', int(owe)], ['時間到沒還清', '公司倒閉'], ['收成', '會先拿來還']]} />
        <button className="cta" disabled={pay < 1} onClick={() => void settle()}>{pay < 1 ? '沒錢可還' : `還 ${int(pay)}`}</button>
      </section>
    );
  }
  if (s.status !== 'listed' || (s.trust >= DOOM.full - 0.5 && !s.warnUntil)) return null;
  const wait = s.rally.at - now, warned = s.warnUntil > 0;
  const rally = async () => { const pay = await fund(s, s.rally.cost, '開記者會'); if (!pay) return; const r = await act<{ trust: number }>('studio/rally', pay); if (r) report(`市場信心回到 ${Math.round(r.result.trust)}`); };
  return (
    <section className={`card rescue${warned ? ' danger' : ''}`}><header><b>{warned ? '下市警告' : '市場信心'}　{Math.round(s.trust)}</b><small>{warned ? `剩 ${span(s.warnUntil - now)}` : `每天自己回升 ${DOOM.heal}`}</small></header>
      <Trust v={s.trust} warned={warned} />
      <div className="line"><Points list={[warned ? `時間到沒回到 ${DOOM.safe} 就下市` : `低於 ${DOOM.warn} 會收到下市警告`, '買自己的好消息也能救']} />
        <button className="cta two" disabled={wait > 0} onClick={() => void rally()}><small>開記者會</small>{wait > 0 ? `${span(wait)}後` : int(s.rally.cost)}{wait <= 0 && <small className="plus">信心 +{DOOM.rally}</small>}</button></div>
    </section>
  );
}

/** 別人的公司：離下市或倒閉還有多遠。 */
export function Doomed({ c }: { c: CompanyDetail }) {
  const now = useStore((x) => x.now);
  if (c.wind) return <div className="tip bad"><b>已經下市，要還股東的錢</b><Facts2 rows={[['還差', int(c.wind.owe)], ['剩', span(c.wind.until - now)], ['沒還清', '公司倒閉']]} /></div>;
  return <div className="doomed"><small>市場信心 {Math.round(c.trust)}</small><Trust v={c.trust} warned={c.warnUntil > 0} foe />{c.warnUntil ? <><b>下市警告中</b><Facts2 rows={[['剩', span(c.warnUntil - now)], [`沒回到 ${DOOM.safe}`, '就會下市']]} /></> : <small>低於 {DOOM.warn} 會收到下市警告</small>}</div>;
}

/** 幾點可以再打；不是今天就寫明天。 */
export const onClock = (t: number, now: number) => `${new Date(t).toDateString() === new Date(now).toDateString() ? '今天' : '明天'} ${clock(t)}`;
/** 壞消息還能打跌多少、離全城聲援多近。 */
export function Cheer({ c }: { c: CompanyDetail }) {
  const now = useStore((x) => x.now), f = c.cheer;
  if (!f) return null;
  const cap = Math.round(MEDIA.down * 100), left = Math.round(f.room * 100), free = f.until <= now;
  return (
    <div className="cheer"><small>{free ? '全城聲援' : '全城聲援中，現在不能打'}</small>
      <Facts2 rows={free ? [
        ['今天還能打跌', `${left}%（已用 ${cap - left}%／${cap}%）`],
        ['壞消息可以再買', f.again > now && onClock(f.again, now)],
        ['壞消息、查稅打中', !c.warnUntil && `${f.hits}／${MEDIA.fansHits} 次`],
        ['出手的人', !c.warnUntil && `${f.people}／${MEDIA.fansPeople} 人`],
      ] : [['剩', span(f.until - now)], ['壞消息可以再買', f.again > now && onClock(f.again, now)]]} />
      {free && <Points list={c.warnUntil ? ['已經收到下市警告，不會再有聲援'] : [`跌滿 ${cap}%，或打中 ${MEDIA.fansHits} 次而且至少 ${MEDIA.fansPeople} 人，就會觸發`, tint(`觸發後 ${MEDIA.fansMs / HOUR} 小時不能打，它的營收 +${MEDIA.fans * 100}%`, { foe: true })]} />}
    </div>
  );
}

/** 你最近用過哪些手法：只是紀錄，不能按，所以不做成按鈕的樣子。一招一直打也行，搭配越多種打得越快。 */
export function Combos({ c }: { c: CompanyDetail }) {
  const { used } = c.combo, all = Object.keys(WAYS) as Way[], up = (x: number) => (c.wind ? `要還的錢多 ${Math.round(x * 100)}%` : `市場信心多掉 ${Math.round(x * 100)}%`), more = comboPower(used.length) - 1;
  return (
    <div className="combos"><small>你 {DOOM.comboMs / DAY} 天內用過的手法</small>
      <ul>{all.map((w) => <li key={w} className={used.includes(w) ? 'on' : ''}>{used.includes(w) && '✓ '}{WAYS[w]}</li>)}</ul>
      <Facts2 rows={[['每多用一種', used.length < all.length && up(DOOM.combo)], ['現在', more > 0 && <b className="plus">{up(more)}</b>]]} />
    </div>
  );
}
/** 它的人才，放在出手的按鈕下面。 */
export function Rivals({ c }: { c: CompanyDetail }) {
  const crew = usePool().filter((p) => p.companyId === c.id && p.boss);
  return crew.length > 0 && <Raid crew={crew} />;
}
