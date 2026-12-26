// 彈出視窗：確認與表單共用。可以疊加，最後開的在最上面；Esc 或點背景等於取消。
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Effect } from '../../shared/api.ts';
import { pullToClose } from './gestures.ts';
import { Tint, signOf, tint } from './Tint.tsx';

interface Entry { id: number; title: string; body: (close: (ok: boolean) => void) => ReactNode; done: (ok: boolean) => void; tone?: 'danger' | 'gold'; wide?: boolean; alert?: 'ok' | 'bad'; face?: ReactNode }
let stack: Entry[] = [], nextId = 0;
const listeners = new Set<() => void>();
const update = (s: Entry[]) => { stack = s; for (const l of listeners) l(); };

/** 打開一個視窗；關閉時回傳是不是按了確定。 */
export function openModal(m: Omit<Entry, 'id' | 'done'>): Promise<boolean> {
  return new Promise((done) => update([...stack, { ...m, id: ++nextId, done }]));
}
const finish = (m: Entry, ok: boolean) => { if (!stack.includes(m)) return; update(stack.filter((x) => x !== m)); m.done(ok); };

export interface Ask { title: string; text?: ReactNode; lines?: Pick<Effect, 'text' | 'tone'>[]; yes: string; no?: string; danger?: boolean; face?: ReactNode }
/** 不能反悔的動作都先問過這裡：寫清楚會發生什麼事。 */
export const ask = (a: Ask) => openModal({
  title: a.title, tone: a.danger ? 'danger' : undefined,
  body: (close) => (
    <>
      {a.face}
      {a.text && <div className="says"><Tint>{a.text}</Tint></div>}
      {a.lines && a.lines.length > 0 && <Effects list={a.lines} />}
      <div className="acts"><button className="cta big ghost" onClick={() => close(false)}>{a.no ?? '再想想'}</button><button data-go className={a.danger ? 'cta big risk' : 'cta big'} onClick={() => close(true)}>{a.yes}</button></div>
    </>
  ),
});

/** 告訴玩家剛剛發生了什麼事。 */
export const tell = (title: string, list: Effect[], o: { text?: ReactNode; tone?: 'danger' | 'gold'; onPick?: (id: number) => void } = {}) => openModal({
  title, tone: o.tone,
  body: (close) => <>{o.text && <div className="says"><Tint>{o.text}</Tint></div>}{list.length > 0 && <Effects list={list} onPick={o.onPick && ((id) => { close(true); o.onPick!(id); })} />}<div className="acts one"><button data-go className="cta big" onClick={() => close(true)}>知道了</button></div></>,
});

/** 按下按鈕之後的結果：跳出小視窗告訴玩家成功或失敗。more：再做一次的按鈕，按了回傳 true。 */
export const report = (title: string, bad = false, o: { text?: ReactNode; list?: Pick<Effect, 'text' | 'tone'>[]; face?: ReactNode; more?: ReactNode } = {}) => openModal({
  title, alert: bad ? 'bad' : 'ok',
  body: (close) => <>{o.text && <div className="says"><Tint>{o.text}</Tint></div>}{o.list && o.list.length > 0 && <Effects list={o.list} />}<div className={o.more ? 'acts' : 'acts one'}>{o.more && <button className="cta big ghost" onClick={() => close(true)}>{o.more}</button>}<button data-go className="cta big" onClick={() => close(false)}>好</button></div></>,
  ...(o.face && { face: o.face }),
});

export interface AskAmount { title: string; text?: ReactNode; max: number; min?: number; yes: string; danger?: boolean; quick?: [string, number][]; preview?: (n: number) => ReactNode; decimal?: boolean; start?: number }
function Amount({ a, done }: { a: AskAmount; done: (n: number | null) => void }) {
  const [raw, setRaw] = useState(a.start === undefined ? '' : String(a.start)), n = Number(raw) || 0, min = a.min ?? 1, ok = n >= min && n <= a.max;
  return (
    <form className="amount" onSubmit={(e) => { e.preventDefault(); if (ok) done(n); }}>
      {a.text && <div className="says">{a.text}</div>}
      <input autoFocus aria-label="金額" inputMode={a.decimal ? 'decimal' : 'numeric'} value={raw} onChange={(e) => setRaw(e.target.value.replace(a.decimal ? /[^\d.]/g : /\D/g, ''))} placeholder={`${min.toLocaleString('zh-TW')}～${Math.floor(a.max).toLocaleString('zh-TW')}`} />
      <div className="quick">{(a.quick ?? [['25%', 0.25], ['50%', 0.5], ['全部', 1]].map(([l, r]) => [l, Math.floor(a.max * (r as number))] as [string, number])).map(([l, v]) => <button type="button" key={l} className="chip" disabled={v < min || v > a.max} onClick={() => setRaw(String(v))}>{l}</button>)}</div>
      <div className="hint">{n > a.max ? `最多 ${Math.floor(a.max).toLocaleString('zh-TW')}` : n > 0 && n < min ? `至少 ${min.toLocaleString('zh-TW')}` : a.preview?.(n)}</div>
      <div className="acts"><button type="button" className="cta big ghost" onClick={() => done(null)}>取消</button><button className={a.danger ? 'cta big risk' : 'cta big'} disabled={!ok}>{a.yes}</button></div>
    </form>
  );
}
/** 請玩家輸入金額；取消時回傳 null。 */
export function askAmount(a: AskAmount): Promise<number | null> {
  let out: number | null = null;
  return openModal({ title: a.title, tone: a.danger ? 'danger' : undefined, body: (close) => <Amount a={a} done={(n) => { out = n; close(n !== null); }} /> }).then((ok) => (ok ? out : null));
}

/** 一條一條列出會發生或已經發生的事。 */
export const Effects = ({ list, onPick }: { list: Pick<Effect, 'text' | 'tone' | 'companyId'>[]; onPick?: (id: number) => void }) => (
  <ul className="effects">{list.map((e, i) => { const sign = signOf(e.text); return <li key={i} className={sign} style={{ animationDelay: `${120 + i * 90}ms` }}><i aria-hidden="true">{sign === 'plus' ? '＋' : sign === 'minus' ? '－' : e.tone === 'up' ? '✓' : '!'}</i>{e.companyId && onPick ? <button className="link" onClick={() => onPick(e.companyId!)}>{tint(e.text)}</button> : <span>{tint(e.text)}</span>}</li>; })}</ul>
);

function Box({ m }: { m: Entry }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    // 滑鼠與鍵盤：焦點放在主要按鈕，Enter 就能確定；觸控：不要框住任何按鈕或拉桿
    if (!(document.activeElement instanceof HTMLInputElement && document.activeElement.type !== 'range')) (matchMedia('(hover: hover)').matches ? d.querySelector<HTMLElement>('[data-go]') ?? d : d).focus();
    d.scrollTop = 0; // 內容要從頭看
    return pullToClose(d, () => finish(m, false));
  }, []);
  return (
    <dialog ref={ref} tabIndex={-1} className={`modal ${m.tone ?? ''}${m.wide ? ' wide' : ''}${m.alert ? ` alert ${m.alert}` : ''}`} aria-label={m.title} onCancel={(e) => { e.preventDefault(); finish(m, false); }} onClick={(e) => { if (e.target === ref.current) finish(m, false); }}>
      <div className="inside">{m.face ?? (m.alert && <i className="seal" aria-hidden="true">{m.alert === 'ok' ? '✓' : '!'}</i>)}<h2>{tint(m.title)}</h2>{m.body((ok) => finish(m, ok))}</div>
    </dialog>
  );
}
export function Modals() {
  const list = useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => stack);
  return <>{list.map((m) => <Box key={m.id} m={m} />)}</>;
}
