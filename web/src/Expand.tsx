// 擴展分頁：加蓋、注資、上市募資、賣公司與集團。
import { useState, type FormEvent } from 'react';
import { CFG, floorCost, floorTimeMs, underwriteFee } from '../../shared/economy.ts';
import type { StudioView } from '../../shared/api.ts';
import { BUYBACK, CASHOUT, LISTED } from '../../shared/arena.ts';
import { act, int, span, useStore } from './store.ts';
import { CompanyNav } from './Company.tsx';
import { fund } from './Hire.tsx';
import { GroupCard, SellCard } from './Firms.tsx';
import { ask, report } from './Modal.tsx';
import { Facts2, Points } from './Table.tsx';
import { Confirm, Quick } from './ui.tsx';

const control = (own: number) => (own < 0.5 ? '低於一半，別人可以搶' : '一半以上，沒人能搶');
/** 釋出股份之後的結果；經營權看持股有沒有一半。 */
const after = (get: string, money: number, left: number): [string, string][] => [[get, int(money)], ['持股剩', `${(left * 100).toFixed(1)}%`], ['經營權', control(left)]];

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
    void run(async () => { if (!await ask({ title: `把 ${int(n)} 投進公司？`, yes: '投進去', lines: [{ text: `個人現金 −${int(n)}`, tone: 'down' }, { text: `公司現金 +${int(n)}`, tone: 'up' }], text: '投進去就不能直接拿回來。' })) return; if (await act('studio/inject', { amount: Number(amount) })) { report(`投進公司 ${int(Number(amount))}`); setAmount(''); } });
  };
  return (
    <div className="stack">
      <CompanyNav />
      <section className="card">
        <header><b>加蓋樓層</b><small>現在 {s.floors} 層</small></header>
        {s.buildUntil > now ? (
          <><Facts2 rows={[['施工中', `${s.floors + 1} 樓`], ['還要', span(s.buildUntil - now)]]} /><div className="meter"><i style={{ width: `${Math.min(100, 100 - ((s.buildUntil - now) / floorTimeMs(s)) * 100)}%` }} /></div></>
        ) : (
          <><Facts2 two rows={[['座位', `+${CFG.seatsPerFloor}`], ['工期', span(floorTimeMs(s))], ['公司現金', int(s.treasury)]]} /><button className="cta" data-guide="build" disabled={busy || s.treasury + cash < cost} onClick={() => void run(async () => { const pay = await fund(s, cost, `加蓋 ${s.floors + 1} 樓`); if (pay && await act('studio/build', pay)) report('開工了'); })}>加蓋 {int(cost)}</button></>
        )}
      </section>
      <form className="card" onSubmit={inject}>
        <header><b>把個人現金投進公司</b><small>現金 {int(cash)}</small></header>
        <div className="combo"><input aria-label="投入金額" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} placeholder="金額" required /><Quick onPick={(r) => setAmount(String(Math.floor(cash * r)))} /></div>
        <div className="line"><Points list={['不投也沒關係', '投進去不能拿回來', listed && '持股比例不變']} /><button className="cta" disabled={busy || !Number(amount) || Number(amount) > cash}>投入</button></div>
      </form>
      <section className="card">
        <header><b>{listed ? '增資' : '上市'}</b><small>{listed ? `你持股 ${(s.ownership * 100).toFixed(1)}%` : `估值 ${int(s.value)}`}</small></header>
        {!listed && s.floors < CFG.ipoFloors ? <Facts2 rows={[['上市條件', `大樓 ${CFG.ipoFloors} 層`], ['還差', `${CFG.ipoFloors - s.floors} 層`], ['上市後營收', `+${LISTED.sign * 100}%`]]} />
          : s.wind ? <p>先還清股東的錢，才能重新上市。</p> : !listed && s.relistAt > now ? <p>{span(s.relistAt - now)}後才能重新上市。</p>
          : listed && wait > 0 ? <p>{span(wait)}後才能再次增資。</p> : (
            <>
              <label>釋出 {pct}% 股份<input type="range" min={(listed ? CFG.raiseMinPct : CFG.ipoMinPct) * 100} max={(listed ? CFG.raiseMaxPct : CFG.ipoMaxPct) * 100} value={pct} onChange={(e) => setPct(Number(e.target.value))} /></label>
              <Facts2 rows={[...after('公司現金約拿到', money, s.ownership * (1 - p)), ['經營權開放的加成', low && `營收 +${LISTED.open * 100}%`]]} />
              <Confirm disabled={busy} about={{ title: listed ? `增資 ${pct}%？` : `讓「${s.name}」上市？`, yes: listed ? '發行新股' : '敲鐘', lines: [{ text: `公司現金約 +${int(money)}`, tone: 'up' }, ...(listed ? [] : [{ text: `上市招牌：營收 +${LISTED.sign * 100}%`, tone: 'up' as const }]), ...(low ? [{ text: `開放經營權：營收再 +${LISTED.open * 100}%`, tone: 'up' as const }] : []), { text: `你的持股 ${(s.ownership * 100).toFixed(1)}% → ${(s.ownership * (1 - p) * 100).toFixed(1)}%`, tone: 'down' }, ...(low ? [{ text: '別人可以來搶經營權', tone: 'down' as const }] : []), ...(listed ? [] : [{ text: '別人可以攻擊你，打到你下市', tone: 'down' as const }]), { text: '之後的分紅照持股比例分給股東', tone: 'down' }] }} onRun={() => void run(async () => { if (await act(listed ? 'studio/raise' : 'studio/ipo', { pct: p })) report(listed ? '增資完成' : '敲鐘上市！'); })}>{listed ? '增資發行' : '敲鐘上市'}</Confirm>
            </>
          )}
      </section>
      {listed && <BuyBack s={s} />}
      {listed && <CashOut s={s} />}
      <SellCard s={s} />
      <GroupCard />
    </div>
  );
}

/** 老闆買回：用個人現金買散戶手上的股票，總股數不變，持股比例升得比投錢進公司快。 */
function BuyBack({ s }: { s: StudioView }) {
  const now = useStore((x) => x.now), cash = useStore((x) => x.me!.cash), [want, setPct] = useState(5), [busy, setBusy] = useState(false), { back } = s;
  const each = (s.value / Math.max(0.01, s.price)) * back.price * 0.01, room = Math.floor(back.most * 100 + 0.02), most = Math.max(1, Math.min(room, Math.floor(cash / each))), pct = Math.min(want, most), cost = each * pct, own = s.ownership + pct / 100, shut = s.ownership < 0.5 && own >= 0.5;
  const buy = async () => {
    if (!await ask({ title: `買回 ${pct}% 股份？`, yes: '買回', lines: [{ text: `你的持股 ${(s.ownership * 100).toFixed(1)}% → ${(own * 100).toFixed(1)}%`, tone: 'up' }, { text: '之後的分紅會變多', tone: 'up' }, ...(shut ? [{ text: '別人不能再來搶經營權', tone: 'up' as const }] : []), { text: `個人現金約 −${int(cost)}`, tone: 'down' }, { text: '錢付給散戶，不會進公司', tone: 'down' }, ...(s.debtUntil > now ? [{ text: `公司現金是負的，${span(s.debtUntil - now)}內沒補上就會倒閉，股票歸零`, tone: 'down' as const }] : []), ...(shut ? [{ text: `少了開放經營權的加成：營收 −${LISTED.open * 100}%`, tone: 'down' as const }] : [])] })) return;
    setBusy(true);
    const r = await act<{ cost: number }>('studio/buyback', { pct: pct / 100 });
    if (r) report(`買回 ${pct}% 股份，花了 ${int(r.result.cost)}`);
    setBusy(false);
  };
  return (
    <section className="card buyback"><header><b>買回散戶的股票</b><small>你持股 {(s.ownership * 100).toFixed(1)}%</small></header>
      {back.stop ? <p className="hint">{back.stop}。</p> : (
        <>
          <p className="hint">照股價、7 天內最高均價、公司價值取最高，再加 {BUYBACK.premium * 100}%。</p>
          <label>買回 {pct}% 股份<input type="range" min={BUYBACK.min * 100} max={most} value={pct} onChange={(e) => setPct(Number(e.target.value))} /></label>
          <Facts2 rows={[['現在股價', s.price.toFixed(2)], ['買回一股', back.price.toFixed(2)], ['個人現金約付', int(cost)], ['持股變成', `${(own * 100).toFixed(1)}%`], ['經營權', control(own)], ['外面至少留', pct === room && own > 0.98 - BUYBACK.float && `${BUYBACK.float * 100}%`]]} />
          <button className="cta" disabled={busy || cash < cost} onClick={() => void buy()}>{cash < cost ? '個人現金不夠' : '買回'}</button>
        </>
      )}
    </section>
  );
}

/** 老闆套現：賣自己的股份換個人現金，才有本錢買別人的公司。 */
function CashOut({ s }: { s: StudioView }) {
  const now = useStore((x) => x.now), [want, setPct] = useState(10), wait = s.cashAt - now, most = Math.min(CASHOUT.max * 100, Math.floor((s.ownership - CFG.founderFloor) * 100 + 1e-6)), pct = Math.min(want, most), got = s.cashValue * (pct / 100) * (1 - CASHOUT.tax), left = s.ownership - pct / 100, low = left < 0.5;
  const sell = async () => {
    if (!await ask({ title: `賣掉 ${pct}% 股份套現？`, danger: low, yes: '套現', lines: [{ text: `個人現金約 +${int(got)}（已扣 5% 稅）`, tone: 'up' }, { text: `你的持股 ${(s.ownership * 100).toFixed(1)}% → ${(left * 100).toFixed(1)}%`, tone: 'down' }, ...(low ? [{ text: '別人可以來搶經營權', tone: 'down' as const }] : []), { text: '之後的分紅會變少', tone: 'down' }, { text: '全城都會知道', tone: 'down' }] })) return;
    const r = await act<{ got: number }>('studio/cashout', { pct: pct / 100 });
    if (r) report(`套現 ${int(r.result.got)}`);
  };
  return (
    <section className="card"><header><b>老闆套現</b><small>你持股 {(s.ownership * 100).toFixed(1)}%</small></header>
      {wait > 0 ? <Facts2 rows={[['剛接手的公司', '3 天後才能套現'], ['還要', span(wait)]]} /> : most < CASHOUT.min * 100 ? <p className="hint">老闆至少要留 {CFG.founderFloor * 100}% 股份，不能再賣了。</p> : <><p className="hint">賣一點自己的股份，換成個人現金。</p>
        <label>賣出 {pct}% 股份<input type="range" min={CASHOUT.min * 100} max={most} value={pct} onChange={(e) => setPct(Number(e.target.value))} /></label>
        <Facts2 rows={after('個人現金約拿到', got, left)} /><button className="cta" onClick={() => void sell()}>套現</button></>}
    </section>
  );
}
