// 銀行：借款、還款、催收與紓困。
import type { StudioView } from '../../shared/api.ts';
import { BANK, GOV } from '../../shared/arena.ts';
import { ask, askAmount, report } from './Modal.tsx';
import { CompanyNav } from './Company.tsx';
import { Facts2, Points } from './Table.tsx';
import { act, favor as favorText, int, span, useStore } from './store.ts';

export function Bank() {
  const s = useStore((x) => x.me!.studio)!, now = useStore((x) => x.now), favor = useStore((x) => x.me!.favor), { loan } = s;
  const borrow = async () => {
    const n = await askAmount({ title: '借多少？', min: BANK.min, max: loan.left, yes: '借', text: <Facts2 rows={[['每天利率', `${(loan.rate * 100).toFixed(1)}%`], ['錢會放進', '公司現金']]} />, preview: (v) => v > 0 && `每天利息約 ${int((loan.owed + v) * loan.rate)}` });
    if (n && await act('bank/borrow', { amount: n })) report(`借到 ${int(n)}`);
  };
  const repay = async () => { const max = Math.min(Math.ceil(loan.owed), Math.floor(s.treasury)); const n = await askAmount({ title: '還多少？', max, yes: '還款', text: `公司現金 ${int(s.treasury)}` }); if (n && await act('bank/repay', { amount: n })) report(`還了 ${int(n)}`); };
  const bail = async () => { if (await ask({ title: '申請政府紓困？', yes: `花 ${GOV.bailout} 點人情`, lines: [{ text: '催收延後兩天', tone: 'up' }, { text: '這段時間不計利息', tone: 'up' }, { text: '欠款不會變少', tone: 'down' }, { text: '14 天只能用一次', tone: 'down' }] }) && await act('gov/bailout')) report('政府出手了，催收延後兩天'); };
  return (
    <div className="stack">
      <CompanyNav />
      <section className={loan.callUntil > now ? 'vault alert' : 'vault'}>
        <small>{loan.owed > 0 ? '欠款（含利息）' : '目前沒有貸款'}</small><strong>{int(Math.ceil(loan.owed))}</strong>
        <Gauge s={s} />
        {loan.callUntil > now ? <div className="tip bad"><b>銀行催收中</b><Facts2 rows={[['剩', span(loan.callUntil - now)], ['要還到', `公司價值的 ${BANK.safeAt * 100}% 以下`], ['沒還', s.status === 'listed' ? '銀行賣掉你的股份' : '公司倒閉']]} /></div>
          : loan.owed > 0 ? <Facts2 rows={[['每天利息約', int(loan.owed * loan.rate)], ['公司價值再跌多少會被催收', `${Math.round(loan.fall * 100)}%`]]} /> : <Facts2 two rows={[['最多能借', int(loan.left)], ['每天利率', `${(loan.rate * 100).toFixed(1)}%`]]} />}
        <div className="pair even"><button className="cta big" disabled={loan.left < BANK.min || loan.callUntil > now} onClick={() => void borrow()}>借錢<small>還能借 {int(loan.left)}</small></button><button className="cta big ghost" disabled={loan.owed <= 0 || s.treasury < 1} onClick={() => void repay()}>還款<small>公司現金 {int(s.treasury)}</small></button></div>
        {loan.owed > 0 && <label className="toggle"><input type="checkbox" checked={loan.autoPay} onChange={(e) => void act('bank/auto', { on: e.target.checked })} />收成時自動還款<small>公司那份的三成拿去還錢</small></label>}
      </section>
      {loan.callUntil > now && <section className="card"><header><b>政府紓困</b><small>人情 {favorText(favor)}</small></header><div className="line"><Points list={['催收延後兩天', '期間不計利息']} /><button className="cta" disabled={favor < 1 || now - loan.bailoutAt < GOV.bailoutRestMs} onClick={() => void bail()}>申請</button></div></section>}
      <section className="card"><header><b>借錢前先看</b></header>
        <Points list={['借的錢只能花在公司', '總資產不會因為借錢變多', '公司價值下跌，可能被催收', s.status === 'listed' && '別人買壞消息，也會讓你的公司價值下跌', s.status === 'listed' ? '還不出來，銀行會賣掉你的股份' : '還不出來，公司直接倒閉']} /></section>
    </div>
  );
}
/** 欠款占公司價值的比例，標出安全線與催收線。 */
function Gauge({ s }: { s: StudioView }) {
  const r = Math.min(1, s.loan.ratio);
  return <div className="gauge" role="meter" aria-label="欠款占公司價值" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(r * 100)}><div><i className={r > BANK.callAt ? 'bad' : r > BANK.safeAt ? 'mid' : ''} style={{ width: `${r * 100}%` }} /><u style={{ left: `${BANK.callAt * 100}%` }} /></div><small>欠款占公司價值 {Math.round(s.loan.ratio * 100)}%</small><small>{BANK.callAt * 100}% 催收</small></div>;
}
