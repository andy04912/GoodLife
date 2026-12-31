// 突發抉擇的揭曉畫面，以及倒閉畫面。選項在 Decide.tsx。
import { useEffect, useRef, useState } from 'react';
import { CFG } from '../../shared/economy.ts';
import { fireworks } from './effects.ts';
import { Effects } from './Modal.tsx';
import { Facts2 } from './Table.tsx';
import { int, recall, remember, set, useStore } from './store.ts';

/** 揭曉輸贏。 */
export function Reveal() {
  const r = useStore((s) => s.reveal), name = useStore((s) => s.me?.studio?.name ?? ''), canvas = useRef<HTMLCanvasElement>(null), ok = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!r?.result) return;
    ok.current?.focus();
    if (r.result.win && r.result.tier !== 'safe' && r.result.tier !== 'buy' && canvas.current) fireworks(canvas.current, r.result.tier === 'insane' ? 5 : 2);
  }, [r]);
  if (!r) return null;
  const x = r.result, tip = x?.tier === 'buy' ? x.effects.find((e) => e.companyId)?.companyId : undefined, open = (id: number) => set({ reveal: null, sheet: id, tab: 'market', tall: true });
  return (
    <div className={`reveal ${!x ? 'rolling' : x.win ? 'won' : 'lost'}`} role="alertdialog" aria-label={x ? (x.win ? '成功' : '失敗') : '揭曉中'}>
      <canvas ref={canvas} aria-hidden="true" />
      <div className="box">
        {!x ? <><small>你選了</small><strong>{r.label}</strong><p className="drum"><i /><i /><i /></p></> : (
          <><small>{r.label}</small><strong>{tip ? '情報到手' : x.win ? '成功！' : '失敗…'}</strong>
            <p>{name}{x.text}。</p><Effects list={x.effects} onPick={open} />{x.debt && <p className="debt">公司負債了，24 小時內沒補上就會倒閉。</p>}
            <div className="two">{tip && <button className="cta big ghost" onClick={() => set({ reveal: null })}>知道了</button>}
              <button ref={ok} className="cta big" onClick={() => (tip ? open(tip) : set({ reveal: null }))}>{tip ? '去看這檔股票' : x.win ? '太爽了' : '再給我一次機會'}</button></div></>
        )}
      </div>
    </div>
  );
}

/** 倒閉畫面；離線時倒閉，下次登入也會看到。 */
export function Bust() {
  const id = useStore((s) => s.me?.id ?? 0), left = useStore((s) => s.me?.studios.length ?? 0), busts = useStore((s) => s.me?.busts ?? 0), [show, setShow] = useState(false);
  useEffect(() => {
    if (id && busts > Number(recall(`busts-${id}`) ?? 0)) setShow(true);
  }, [id, busts]);
  if (!show || !id) return null;
  return (
    <div className="reveal lost" role="alertdialog" aria-label="公司倒閉">
      <svg className="pants" viewBox="0 0 120 140" aria-hidden="true"><path d="M18 8h84l12 122H76L61 52h-2L44 130H6z" fill="#3c5a8f" stroke="#a9c8ff" strokeWidth="3" strokeLinejoin="round" /><path d="M17 20h86M60 20v26M24 34q10 8 18-14M96 34q-10 8-18-14" fill="none" stroke="#a9c8ff" strokeWidth="3" /><circle cx="60" cy="14" r="3.500" fill="#ffc990" /></svg>
      <div className="box"><small>公司倒閉</small><strong>賠到脫褲</strong><Facts2 rows={[['沒了', '大樓、員工、股票'], ['史詩和傳說人才', '回到市場'], ['倒閉次數', `${busts} 次`], ['你還有', left > 0 && `${left} 間公司`], ['身家補到', left === 0 && int(CFG.comeback)], ['三天內', left === 0 && '沒人能攻擊你']]} />
        <button className="cta big" onClick={() => { remember(`busts-${id}`, String(busts)); setShow(false); set({ tab: 'company', sheet: null, tall: true }); }}>{left > 0 ? '穿上褲子，繼續' : '穿上褲子，重新開始'}</button></div>
    </div>
  );
}
