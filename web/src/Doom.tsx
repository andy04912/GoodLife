// 市場信心、下市警告與下市後還債：自己的公司直接按按鈕自救，別人的公司看得到還差多少。
import type { CompanyDetail, StudioView } from '../../shared/api.ts';
import { DOOM } from '../../shared/arena.ts';
import { fund, gapOf } from './Hire.tsx';
import { ask, report } from './Modal.tsx';
import { Bar } from './Pool.tsx';
import { act, int, span, useStore } from './store.ts';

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
      if (own > 0 && !await ask({ title: `還股東 ${int(pay)}？`, yes: '還錢', lines: [{ text: `公司現金 −${int(pay - own)}`, tone: 'down' }, { text: `個人現金 −${int(own)}`, tone: 'down' }, pay < owe ? { text: `還差 ${int(owe - pay)}，${span(until - now)}內要還清`, tone: 'down' } : { text: '公司不會倒閉，之後可以重新上市', tone: 'up' }] })) return;
      const r = await act<{ paid: number; left: number }>('studio/settle', { own: own > 0 });
      if (r) report(r.result.left > 0 ? `還了 ${int(r.result.paid)}，還差 ${int(r.result.left)}` : '還清了，公司活下來了！');
    };
    return (
      <section className="card rescue danger"><header><b>已經下市，要還股東的錢</b><small>剩 {span(until - now)}</small></header>
        <div className="line"><p>還差 <b>{int(owe)}</b><br /><small className="hint">時間到沒還清就倒閉。收成會先拿來還。</small></p><button className="cta" disabled={pay < 1} onClick={() => void settle()}>{pay < 1 ? '沒錢可還' : `還 ${int(pay)}`}</button></div>
      </section>
    );
  }
  if (s.status !== 'listed' || (s.trust >= DOOM.full - 0.5 && !s.warnUntil)) return null;
  const wait = s.rally.at - now, warned = s.warnUntil > 0;
  const rally = async () => { const pay = await fund(s, s.rally.cost, '開記者會'); if (!pay) return; const r = await act<{ trust: number }>('studio/rally', pay); if (r) report(`市場信心回到 ${Math.round(r.result.trust)}`); };
  return (
    <section className={`card rescue${warned ? ' danger' : ''}`}><header><b>{warned ? '下市警告' : '市場信心'}　{Math.round(s.trust)}</b><small>{warned ? `剩 ${span(s.warnUntil - now)}` : `每天自己回升 ${DOOM.heal}`}</small></header>
      <Trust v={s.trust} warned={warned} />
      <div className="line"><p className="hint">{warned ? `時間到沒回到 ${DOOM.safe} 就會下市。` : `有人在打你，低於 ${DOOM.warn} 會收到下市警告。`}買自己的好消息也能救。</p>
        <button className="cta two" disabled={wait > 0} onClick={() => void rally()}><small>開記者會</small>{wait > 0 ? `${span(wait)}後` : int(s.rally.cost)}{wait <= 0 && <small className="plus">信心 +{DOOM.rally}</small>}</button></div>
    </section>
  );
}

/** 別人的公司：離下市或倒閉還有多遠。 */
export function Doomed({ c }: { c: CompanyDetail }) {
  const now = useStore((x) => x.now);
  if (c.wind) return <p className="tip bad">已經下市。還差 {int(c.wind.owe)} 沒還股東，{span(c.wind.until - now)}內沒還清就倒閉。</p>;
  return <div className="doomed"><small>市場信心 {Math.round(c.trust)}</small><Trust v={c.trust} warned={c.warnUntil > 0} foe /><small>{c.warnUntil ? `下市警告中，剩 ${span(c.warnUntil - now)}。沒回到 ${DOOM.safe} 就下市` : `低於 ${DOOM.warn} 會收到下市警告；一個人一天最多打掉 ${DOOM.perDay}`}</small></div>;
}
