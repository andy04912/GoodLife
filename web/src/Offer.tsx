// 突發抉擇、揭曉畫面與倒閉畫面。
import { tint } from './Tint.tsx';
import { useEffect, useRef, useState } from 'react';
import type { DecideResult, OfferView } from '../../shared/api.ts';
import { CFG } from '../../shared/economy.ts';
import { calm, fireworks } from './effects.ts';
import { Effects, ask } from './Modal.tsx';
import { act, int, recall, remember, set, span, suspense, useStore } from './store.ts';

const TIER = { safe: '穩穩來', risky: '賭一把', insane: '全押' } as const;

export function Offer({ o }: { o: OfferView }) {
  const now = useStore((s) => s.now), [busy, setBusy] = useState(false);
  const choose = async (i: number) => {
    const c = o.choices[i]!, p = Math.round(c.chance * 100);
    if (c.loss > 0 && !await ask({
      title: `${c.label}`, danger: true, yes: c.tier === 'insane' ? '全押' : '賭了', no: '先不要',
      text: <div className="bet"><div className="up"><b>{p}% 成功</b><Effects list={[{ text: `公司現金 +${int(c.gain)}`, tone: 'up' }, ...c.win]} /></div><div className="down"><b>{100 - p}% 失敗</b><Effects list={[{ text: `公司現金 −${int(c.loss)}`, tone: 'down' }, ...c.lose, ...(c.quit ? [{ text: `走掉 ${c.quit} 名員工`, tone: 'down' as const }] : []), ...(c.debt ? [{ text: '公司會負債，24 小時內沒補上就倒閉', tone: 'down' as const }] : [])]} /></div></div>,
    })) return;
    setBusy(true);
    set({ reveal: { label: o.choices[i]!.label, result: null } });
    const r = await suspense<DecideResult>('studio/decide', { choice: i }, o.choices[i]!.tier === 'safe' || calm() ? 300 : 2300);
    set({ reveal: r && { label: o.choices[i]!.label, result: r } });
    setBusy(false);
  };
  return (
    <section className="offer">
      <header><small>突發抉擇</small><small>剩 {span(o.until - now)}</small></header>
      <h2>{o.title}</h2><p>{o.text}</p>
      <ul>{o.choices.map((c, i) => (
        <li key={i}><button className={c.tier} disabled={busy} onClick={() => void choose(i)}>
          <span><b>{c.label}</b><em>{TIER[c.tier]}・成功率 {Math.round(c.chance * 100)}%</em></span>
          <span className="odds"><i className="plus">+{int(c.gain)}</i>{c.loss > 0 && <i className="minus">−{int(c.loss)}</i>}</span>
          {c.win.length > 0 && <small className="extra">{tint(c.win.map((e) => e.text).join('、'))}</small>}
          {(c.debt || c.quit > 0) && <small>輸了會{[c.debt && '負債', c.quit > 0 && `走掉 ${c.quit} 名員工`].filter(Boolean).join('、')}</small>}
        </button></li>
      ))}</ul>
      <button className="link" disabled={busy} onClick={() => void act('studio/decide', { choice: null })}>當作沒看到</button>
    </section>
  );
}

/** 揭曉輸贏。 */
export function Reveal() {
  const r = useStore((s) => s.reveal), name = useStore((s) => s.me?.studio?.name ?? ''), canvas = useRef<HTMLCanvasElement>(null), ok = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!r?.result) return;
    ok.current?.focus();
    if (r.result.win && r.result.tier !== 'safe' && canvas.current) fireworks(canvas.current, r.result.tier === 'insane' ? 5 : 2);
  }, [r]);
  if (!r) return null;
  const x = r.result;
  return (
    <div className={`reveal ${!x ? 'rolling' : x.win ? 'won' : 'lost'}`} role="alertdialog" aria-label={x ? (x.win ? '成功' : '失敗') : '揭曉中'}>
      <canvas ref={canvas} aria-hidden="true" />
      <div className="box">
        {!x ? <><small>你選了</small><strong>{r.label}</strong><p className="drum"><i /><i /><i /></p></> : (
          <><small>{r.label}</small><strong>{x.win ? '成功！' : '失敗…'}</strong>
            <p>{name}{x.text}。</p><Effects list={x.effects} onPick={(id) => set({ reveal: null, sheet: id, tab: 'market', tall: true })} />{x.debt && <p className="debt">公司負債了，24 小時內沒補上就會倒閉。</p>}
            <button ref={ok} className="cta big" onClick={() => set({ reveal: null })}>{x.win ? '太爽了' : '再給我一次機會'}</button></>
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
      <div className="box"><small>公司倒閉</small><strong>賠到脫褲</strong><p>大樓、員工和股票都沒了，史詩和傳說人才也回到市場。這是你第 {busts} 次。</p><p>{left > 0 ? `還好你還有 ${left} 間公司，繼續拚。` : `身家不到 ${int(CFG.comeback)} 的話會幫你補滿，三天內沒人能攻擊你，換一間公司重新來過。`}</p>
        <button className="cta big" onClick={() => { remember(`busts-${id}`, String(busts)); setShow(false); set({ tab: 'company', sheet: null, tall: true }); }}>{left > 0 ? '穿上褲子，繼續' : '穿上褲子，重新開始'}</button></div>
    </div>
  );
}
