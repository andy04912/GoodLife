// 公司出狀況：限時處理的麻煩事。每個選項都先寫清楚要花多少、會怎樣。
import { tint } from './Tint.tsx';
import { useState } from 'react';
import type { HandleResult, StudioView, TroubleView } from '../../shared/api.ts';
import { TROUBLE } from '../../shared/trouble.ts';
import { ask, tell } from './Modal.tsx';
import { act, int, span, useStore } from './store.ts';

const join = (list: { text: string }[]) => list.map((e) => e.text).join('、');

export function Trouble({ s, t }: { s: StudioView; t: TroubleView }) {
  const now = useStore((x) => x.now), cash = useStore((x) => x.me!.cash), [busy, setBusy] = useState(false);
  const run = async (i: number) => {
    const w = t.ways[i]!, gap = Math.max(0, Math.ceil(w.cost - s.treasury)), p = Math.round(w.chance * 100);
    const lines = [...(w.cost ? [{ text: gap ? `公司現金不夠，從個人現金補 ${int(gap)}` : `公司現金 −${int(w.cost)}`, tone: 'down' as const }] : []), ...w.good];
    if (!await ask(w.chance < 1
      ? { title: `${w.label}？`, danger: true, yes: '賭了', no: '再想想', text: <div className="bet"><div className="up"><b>{p}% 成功</b><p>不用花錢，沒事</p></div><div className="down"><b>{100 - p}% 失敗</b><p>{tint(join(w.bad))}</p></div></div> }
      : { title: `${w.label}？`, yes: w.cost ? `付 ${int(w.cost)}` : '就這麼辦', lines })) return;
    setBusy(true);
    const r = await act<HandleResult>('studio/handle', { choice: i, own: gap > 0 });
    setBusy(false);
    if (r) await tell(r.result.win ? '處理好了' : '搞砸了…', r.result.effects, { text: `${s.name}${r.result.text}。`, tone: r.result.win ? undefined : 'danger' });
  };
  return (
    <section className="mess">
      <header><b>公司出狀況了</b><small>剩 {span(t.until - now)}</small></header>
      <h2>{t.title}</h2><p>{t.text}</p>
      <ul>{t.ways.map((w, i) => { const poor = w.cost > s.treasury + cash; return (
        <li key={i}><button disabled={busy || poor} onClick={() => void run(i)}>
          <b>{w.label}</b><strong className={w.chance < 1 ? 'risk' : ''}>{poor ? '錢不夠' : w.cost ? tint(`−${int(w.cost)}`) : w.chance < 1 ? `${Math.round(w.chance * 100)}% 成功` : '不用錢'}</strong>
          {w.chance < 1 ? <small>{tint(`成功就沒事；失敗：${join(w.bad)}。成功率：${w.why}`)}</small> : w.good.length > 0 && <small>{tint(join(w.good))}</small>}
        </button></li>
      ); })}</ul>
      <p className="orelse"><b>沒處理的話</b>{tint(join(t.late))}{t.slack > 0 && <em>你已經連續 {t.slack} 次沒處理，罰得更重</em>}</p>
      <small className="hint">{t.tip}</small>
    </section>
  );
}

/** 說明頁用的一句話。 */
export const TROUBLE_NOTE = `公司平均一天會出兩次狀況，要在 ${TROUBLE.waitMs / 3_600_000} 小時內處理。放著不管會被罰錢，連續不管越罰越重。`;
