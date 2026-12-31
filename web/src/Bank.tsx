// 銀行：借款、還款、催收與紓困。
import type { StudioView } from '../../shared/api.ts';
import { BANK, GOV } from '../../shared/arena.ts';
import { ask, askAmount, report } from './Modal.tsx';
import { CompanyNav } from './Company.tsx';
import { Facts2, Points } from './Table.tsx';
import { act, favor as favorText, int, span, useStore } from './store.ts';

export function Bank() {
  const s = useStore((x) => x.me!.studio)!, now = useStore((x) => x.now), favor = useStore((x) => x.me!.favor), { loan } = s, owed = Math.ceil(loan.owed), over = owed - loan.cap, gap = Math.ceil(-s.treasury);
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
        {loan.owed > 0 && <Gauge s={s} />}
        <div className="pair even"><button className="cta big" disabled={loan.left < BANK.min || loan.callUntil > now} onClick={() => void borrow()}>借錢<small>還能借 {int(loan.left)}</small></button><button className="cta big ghost" disabled={loan.owed <= 0 || s.treasury < 1} onClick={() => void repay()}>還款<small>公司現金 {int(s.treasury)}</small></button></div>
        {s.debtUntil > now && <div className="tip bad"><b>公司現金是負的</b><Facts2 rows={[['還差', int(gap)], loan.left >= BANK.min && gap > loan.left ? ['借滿後還差', int(gap - loan.left)] : ['', null], ['剩', span(s.debtUntil - now)], ['沒補上', '公司倒閉']]} />{loan.stop && loan.callUntil <= now && <small>{loan.stop}</small>}</div>}
        {loan.callUntil > now ? <div className="tip bad"><b>銀行催收中</b><Facts2 rows={[['剩', span(loan.callUntil - now)], ['要還到', `${int(loan.safe)} 以下`], ['沒還', s.status === 'listed' ? '銀行賣掉你的股份' : '公司倒閉']]} /></div>
          : <Facts2 rows={[[s.status === 'listed' ? '平均市值（24 小時）' : '公司估值', int(loan.base)], [`最多借 ${BANK.limit[s.status === 'listed' ? 'listed' : 'private'] * 100}%`, int(loan.cap)], ['已經欠', int(owed)], over > 0 ? ['超過額度', int(over)] : ['還能借', int(loan.left)], loan.owed > 0 ? ['每天利息約', int(loan.owed * loan.rate)] : ['每天利率', `${(loan.rate * 100).toFixed(1)}%`]]} />}
        {loan.callUntil <= now && !(loan.stop && s.debtUntil > now) && (loan.stop ? <div className="tip">{loan.stop}</div> : over > 0 && <div className="tip"><Points list={['超過的不用馬上還', `還到 ${int(loan.cap)} 以下，才能再借`]} /></div>)}
        {loan.owed > 0 && <label className="toggle"><input type="checkbox" checked={loan.autoPay} onChange={(e) => void act('bank/auto', { on: e.target.checked })} />收成時自動還款<small>公司那份的三成拿去還錢</small></label>}
      </section>
      {loan.callUntil > now && <section className="card"><header><b>政府紓困</b><small>人情 {favorText(favor)}</small></header><div className="line"><Points list={['催收延後兩天', '期間不計利息']} /><button className="cta" disabled={favor < 1 || now - loan.bailoutAt < GOV.bailoutRestMs} onClick={() => void bail()}>申請{now - loan.bailoutAt < GOV.bailoutRestMs ? <small>14 天只能用一次</small> : favor < 1 && <small>人情不夠</small>}</button></div></section>}
      <section className="card"><header><b>借錢前先看</b></header>
        <Points list={['借的錢只能花在公司', '總資產不會因為借錢變多', '公司賺得變少，催收線會往下降', s.status === 'listed' && '股價下跌，能借的和催收線都會變少', s.status === 'listed' && '別人買壞消息，也會讓你的股價下跌', s.status === 'listed' ? '還不出來，銀行會賣掉你的股份' : '還不出來，公司直接倒閉']} /></section>
    </div>
  );
}
/** 欠款離催收線還有多遠。只寫金額，不寫占公司價值幾成：催收看的公司價值和上面的平均市值不同，寫出來會搞混。 */
function Gauge({ s }: { s: StudioView }) {
  const { owed, call, safe } = s.loan, r = Math.min(1, (owed / Math.max(1, call)) * BANK.callAt);
  return <div className="gauge" role="meter" aria-label="欠款離催收線多遠" aria-valuemin={0} aria-valuemax={call} aria-valuenow={Math.min(call, Math.ceil(owed))}><div><i className={owed > call ? 'bad' : owed > safe ? 'mid' : ''} style={{ width: `${r * 100}%` }} /><u style={{ left: `${BANK.callAt * 100}%` }} /></div><small>欠到多少會被催收</small><small>{int(call)}</small></div>;
}
