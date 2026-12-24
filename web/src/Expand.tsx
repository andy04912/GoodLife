// 擴展分頁：加蓋、注資、上市募資、第二間公司預告。
import { useState, type FormEvent } from 'react';
import { CFG, INDUSTRIES, SYNERGY, floorCost, floorTimeMs, underwriteFee } from '../../shared/economy.ts';
import { act, int, span, toast, useStore } from './store.ts';
import { CompanyNav } from './Company.tsx';
import { ask } from './Modal.tsx';
import { Confirm, Quick } from './ui.tsx';

export function Expand() {
  const s = useStore((x) => x.me!.studio)!, cash = useStore((x) => x.me!.cash), now = useStore((x) => x.now);
  const [amount, setAmount] = useState(''), [pct, setPct] = useState(15), [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); await fn(); setBusy(false); };
  const cost = floorCost(s.floors), listed = s.status === 'listed', p = pct / 100, wait = s.raiseAt - now;
  const money = ((s.value * p) / (1 - p)) * (1 - underwriteFee(s));
  const inject = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(amount);
    void run(async () => { if (!await ask({ title: `把 ${int(n)} 投進公司？`, yes: '投進去', lines: [{ text: `個人現金 −${int(n)}`, tone: 'down' }, { text: `公司資金 +${int(n)}`, tone: 'up' }], text: '投進去就不能直接拿回來，會變成公司價值。' })) return; if (await act('studio/inject', { amount: Number(amount) })) { toast(`投進公司 ${int(Number(amount))}`); setAmount(''); } });
  };
  return (
    <div className="stack">
      <CompanyNav />
      <section className="card">
        <header><b>加蓋樓層</b><small>現在 {s.floors} 層</small></header>
        {s.buildUntil > now ? (
          <><p>{s.floors + 1} 樓施工中，剩 {span(s.buildUntil - now)}。</p><div className="meter"><i style={{ width: `${Math.min(100, 100 - ((s.buildUntil - now) / floorTimeMs(s)) * 100)}%` }} /></div></>
        ) : (
          <div className="line"><p>多 {CFG.seatsPerFloor} 個座位，工期 {span(floorTimeMs(s))}</p><button className="cta" disabled={busy || s.treasury < cost} onClick={() => void run(async () => { if (await act('studio/build')) toast('開工了'); })}>{int(cost)}</button></div>
        )}
        <small className="hint">用公司資金支付，公司現有 {int(s.treasury)}。</small>
      </section>
      <form className="card" onSubmit={inject}>
        <header><b>把個人現金投進公司</b><small>現金 {int(cash)}</small></header>
        <div className="combo"><input aria-label="投入金額" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} placeholder="金額" required /><Quick onPick={(r) => setAmount(String(Math.floor(cash * r)))} /></div>
        <div className="line"><p className="hint">這是加速用的，不投也沒關係。投進去就不能拿回來{listed && '，會依市價換成你的新股'}。</p><button className="cta" disabled={busy || !Number(amount) || Number(amount) > cash}>投入</button></div>
      </form>
      <section className="card">
        <header><b>{listed ? '增資' : '上市'}</b><small>{listed ? `你持股 ${(s.ownership * 100).toFixed(1)}%` : `估值 ${int(s.value)}`}</small></header>
        {!listed && s.floors < CFG.ipoFloors ? <p>大樓蓋到 {CFG.ipoFloors} 層就能上市，讓同事投資你。還差 {CFG.ipoFloors - s.floors} 層。</p>
          : listed && wait > 0 ? <p>{span(wait)}後才能再次增資。</p> : (
            <>
              <p className="hint">發行新股換資金，錢只進公司。你的持股和之後的分紅都會變少。</p>
              <label>釋出 {pct}% 股份<input type="range" min={(listed ? CFG.raiseMinPct : CFG.ipoMinPct) * 100} max={(listed ? CFG.raiseMaxPct : CFG.ipoMaxPct) * 100} value={pct} onChange={(e) => setPct(Number(e.target.value))} /></label>
              <div className="line"><p>約募得 <b>{int(money)}</b><br />持股剩 <b>{(s.ownership * (1 - p) * 100).toFixed(1)}%</b></p>
                <Confirm disabled={busy} about={{ title: listed ? `增資 ${pct}%？` : `讓「${s.name}」上市？`, text: listed ? undefined : '上市後就不能再變回私人公司。', yes: listed ? '發行新股' : '敲鐘', lines: [{ text: `公司資金約 +${int(money)}`, tone: 'up' }, { text: `你的持股 ${(s.ownership * 100).toFixed(1)}% → ${(s.ownership * (1 - p) * 100).toFixed(1)}%`, tone: 'down' }, { text: '之後的分紅照持股比例分給股東', tone: 'down' }] }} onRun={() => void run(async () => { if (await act(listed ? 'studio/raise' : 'studio/ipo', { pct: p })) toast(listed ? '增資完成' : '敲鐘上市！'); })}>{listed ? '增資發行' : '敲鐘上市'}</Confirm></div>
            </>
          )}
      </section>
      <section className="card soon">
        <header><b>第二間公司</b><small>尚未開放</small></header>
        <p className="hint">選到相關產業，兩間公司的獲利都會增加。跟{INDUSTRIES[s.industry].name}業有關的是：</p>
        <ul className="synergy">{SYNERGY.filter((x) => x.pair.includes(s.industry)).map((x) => <li key={x.pair.join()}><b>{INDUSTRIES[x.pair[0] === s.industry ? x.pair[1] : x.pair[0]].name}</b><span>{x.why}</span><em>+{x.bonus * 100}%</em></li>)}</ul>
      </section>
    </div>
  );
}
