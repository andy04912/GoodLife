// 擴展分頁：加蓋、注資、上市募資、賣公司與集團。
import { useState, type FormEvent } from 'react';
import { CFG, floorCost, floorTimeMs, underwriteFee } from '../../shared/economy.ts';
import type { StudioView } from '../../shared/api.ts';
import { CASHOUT, LISTED } from '../../shared/arena.ts';
import { act, int, span, useStore } from './store.ts';
import { CompanyNav } from './Company.tsx';
import { fund } from './Hire.tsx';
import { GroupCard, SellCard } from './Firms.tsx';
import { ask, report } from './Modal.tsx';
import { Confirm, Quick } from './ui.tsx';

export function Expand() {
  const s = useStore((x) => x.me!.studio)!, cash = useStore((x) => x.me!.cash), now = useStore((x) => x.now);
  const [amount, setAmount] = useState(''), [pct, setPct] = useState(15), [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); await fn(); setBusy(false); };
  const cost = floorCost(s.floors), listed = s.status === 'listed', p = pct / 100, wait = s.raiseAt - now;
  const money = ((s.issue * p) / (1 - p)) * (1 - underwriteFee(s)); // 增資照現價與 24 小時均價較低的那個
  const low = s.ownership * (1 - p) < 0.5;
  const inject = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(amount);
    void run(async () => { if (!await ask({ title: `把 ${int(n)} 投進公司？`, yes: '投進去', lines: [{ text: `個人現金 −${int(n)}`, tone: 'down' }, { text: `公司現金 +${int(n)}`, tone: 'up' }], text: '投進去就不能直接拿回來，會變成公司價值。' })) return; if (await act('studio/inject', { amount: Number(amount) })) { report(`投進公司 ${int(Number(amount))}`); setAmount(''); } });
  };
  return (
    <div className="stack">
      <CompanyNav />
      <section className="card">
        <header><b>加蓋樓層</b><small>現在 {s.floors} 層</small></header>
        {s.buildUntil > now ? (
          <><p>{s.floors + 1} 樓施工中，剩 {span(s.buildUntil - now)}。</p><div className="meter"><i style={{ width: `${Math.min(100, 100 - ((s.buildUntil - now) / floorTimeMs(s)) * 100)}%` }} /></div></>
        ) : (
          <div className="line"><p>多 {CFG.seatsPerFloor} 個座位，工期 {span(floorTimeMs(s))}</p><button className="cta" data-guide="build" disabled={busy || s.treasury + cash < cost} onClick={() => void run(async () => { const pay = await fund(s, cost, `加蓋 ${s.floors + 1} 樓`); if (pay && await act('studio/build', pay)) report('開工了'); })}>加蓋 {int(cost)}</button></div>
        )}
        <small className="hint">先用公司現金付（現有 {int(s.treasury)}），不夠的可以用個人現金補。</small>
      </section>
      <form className="card" onSubmit={inject}>
        <header><b>把個人現金投進公司</b><small>現金 {int(cash)}</small></header>
        <div className="combo"><input aria-label="投入金額" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} placeholder="金額" required /><Quick onPick={(r) => setAmount(String(Math.floor(cash * r)))} /></div>
        <div className="line"><p className="hint">這是加速用的，不投也沒關係。投進去就不能拿回來{listed && '，會依市價換成你的新股'}。</p><button className="cta" disabled={busy || !Number(amount) || Number(amount) > cash}>投入</button></div>
      </form>
      <section className="card">
        <header><b>{listed ? '增資' : '上市'}</b><small>{listed ? `你持股 ${(s.ownership * 100).toFixed(1)}%` : `估值 ${int(s.value)}`}</small></header>
        {!listed && s.floors < CFG.ipoFloors ? <p>大樓蓋到 {CFG.ipoFloors} 層就能上市，讓大家投資你，營收還會多 {LISTED.sign * 100}%。還差 {CFG.ipoFloors - s.floors} 層。</p>
          : s.wind ? <p>先還清股東的錢，才能重新上市。</p> : !listed && s.relistAt > now ? <p>{span(s.relistAt - now)}後才能重新上市。</p>
          : listed && wait > 0 ? <p>{span(wait)}後才能再次增資。</p> : (
            <>
              <p className="hint">發行新股換資金，錢只進公司。持股還有一半以上，沒人能搶你的經營權；低於一半，營收多 {LISTED.open * 100}%，但別人可以來搶。</p>
              <label>釋出 {pct}% 股份<input type="range" min={(listed ? CFG.raiseMinPct : CFG.ipoMinPct) * 100} max={(listed ? CFG.raiseMaxPct : CFG.ipoMaxPct) * 100} value={pct} onChange={(e) => setPct(Number(e.target.value))} /></label>
              <div className="line"><p>約募得 <b>{int(money)}</b><br />持股剩 <b className={low ? 'up' : ''}>{(s.ownership * (1 - p) * 100).toFixed(1)}%</b></p>
                <Confirm disabled={busy} about={{ title: listed ? `增資 ${pct}%？` : `讓「${s.name}」上市？`, yes: listed ? '發行新股' : '敲鐘', lines: [{ text: `公司現金約 +${int(money)}`, tone: 'up' }, ...(listed ? [] : [{ text: `上市招牌：營收 +${LISTED.sign * 100}%`, tone: 'up' as const }]), ...(low ? [{ text: `開放經營權：營收再 +${LISTED.open * 100}%`, tone: 'up' as const }] : []), { text: `你的持股 ${(s.ownership * 100).toFixed(1)}% → ${(s.ownership * (1 - p) * 100).toFixed(1)}%${low ? '，別人可以來搶經營權' : ''}`, tone: 'down' }, ...(listed ? [] : [{ text: '進入商戰：別人可以買你的壞消息、查你的稅，打到你下市', tone: 'down' as const }]), { text: '之後的分紅照持股比例分給股東', tone: 'down' }] }} onRun={() => void run(async () => { if (await act(listed ? 'studio/raise' : 'studio/ipo', { pct: p })) report(listed ? '增資完成' : '敲鐘上市！'); })}>{listed ? '增資發行' : '敲鐘上市'}</Confirm></div>
            </>
          )}
      </section>
      {listed && <CashOut s={s} />}
      <SellCard s={s} />
      <GroupCard />
    </div>
  );
}

/** 老闆套現：賣自己的股份換個人現金，才有本錢買別人的公司。 */
function CashOut({ s }: { s: StudioView }) {
  const now = useStore((x) => x.now), [want, setPct] = useState(10), wait = s.cashAt - now, most = Math.min(CASHOUT.max * 100, Math.floor((s.ownership - CFG.founderFloor) * 100 + 1e-6)), pct = Math.min(want, most), got = s.cashValue * (pct / 100) * (1 - CASHOUT.tax), left = s.ownership - pct / 100, low = left < 0.5;
  const sell = async () => {
    if (!await ask({ title: `賣掉 ${pct}% 股份套現？`, danger: low, yes: '套現', lines: [{ text: `個人現金約 +${int(got)}（已扣 5% 稅）`, tone: 'up' }, { text: `你的持股 ${(s.ownership * 100).toFixed(1)}% → ${(left * 100).toFixed(1)}%${low ? '，別人可以來搶經營權' : ''}`, tone: 'down' }, { text: '之後的分紅會變少，全城都會知道', tone: 'down' }] })) return;
    const r = await act<{ got: number }>('studio/cashout', { pct: pct / 100 });
    if (r) report(`套現 ${int(r.result.got)}`);
  };
  return (
    <section className="card"><header><b>老闆套現</b><small>你持股 {(s.ownership * 100).toFixed(1)}%</small></header>
      {wait > 0 ? <p className="hint">剛接手的公司 3 天後才能套現，還要 {span(wait)}。</p> : most < CASHOUT.min * 100 ? <p className="hint">老闆至少要留 {CFG.founderFloor * 100}% 股份，不能再賣了。</p> : <><p className="hint">公司現金不能拿出來用。想有個人現金去買股票、買公司，可以賣一點自己的股份。</p>
        <label>賣出 {pct}% 股份<input type="range" min={CASHOUT.min * 100} max={most} value={pct} onChange={(e) => setPct(Number(e.target.value))} /></label>
        <div className="line"><p>約拿到 <b>{int(got)}</b><br />持股剩 <b className={low ? 'up' : ''}>{(left * 100).toFixed(1)}%</b></p><button className="cta" onClick={() => void sell()}>套現</button></div></>}
    </section>
  );
}
