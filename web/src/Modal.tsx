// 彈出視窗：確認與表單共用。可以疊加，最後開的在最上面；Esc 或點背景等於取消。
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import type { Effect } from '../../shared/api.ts';

interface Entry { id: number; title: string; body: (close: (ok: boolean) => void) => ReactNode; done: (ok: boolean) => void; tone?: 'danger' | 'gold'; wide?: boolean }
let stack: Entry[] = [], nextId = 0;
const listeners = new Set<() => void>();
const update = (s: Entry[]) => { stack = s; for (const l of listeners) l(); };

/** 打開一個視窗；關閉時回傳是不是按了確定。 */
export function openModal(m: Omit<Entry, 'id' | 'done'>): Promise<boolean> {
  return new Promise((done) => update([...stack, { ...m, id: ++nextId, done }]));
}
const finish = (m: Entry, ok: boolean) => { if (!stack.includes(m)) return; update(stack.filter((x) => x !== m)); m.done(ok); };

export interface Ask { title: string; text?: ReactNode; lines?: Pick<Effect, 'text' | 'tone'>[]; yes: string; no?: string; danger?: boolean }
/** 不能反悔的動作都先問過這裡：寫清楚會發生什麼事。 */
export const ask = (a: Ask) => openModal({
  title: a.title, tone: a.danger ? 'danger' : undefined,
  body: (close) => (
    <>
      {a.text && <div className="says">{a.text}</div>}
      {a.lines && a.lines.length > 0 && <Effects list={a.lines} />}
      <div className="acts"><button className="cta big ghost" onClick={() => close(false)}>{a.no ?? '再想想'}</button><button autoFocus className={a.danger ? 'cta big risk' : 'cta big'} onClick={() => close(true)}>{a.yes}</button></div>
    </>
  ),
});

/** 一條一條列出會發生或已經發生的事。 */
export const Effects = ({ list, onPick }: { list: Effect[]; onPick?: (id: number) => void }) => (
  <ul className="effects">{list.map((e, i) => <li key={i} className={e.tone} style={{ animationDelay: `${120 + i * 90}ms` }}><i aria-hidden="true">{e.tone === 'up' ? '▲' : '▼'}</i>{e.companyId && onPick ? <button className="link" onClick={() => onPick(e.companyId!)}>{e.text}</button> : <span>{e.text}</span>}</li>)}</ul>
);

function Box({ m }: { m: Entry }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current!.showModal(); }, []);
  return (
    <dialog ref={ref} className={`modal ${m.tone ?? ''}${m.wide ? ' wide' : ''}`} aria-label={m.title} onCancel={(e) => { e.preventDefault(); finish(m, false); }} onClick={(e) => { if (e.target === ref.current) finish(m, false); }}>
      <div className="inside"><h2>{m.title}</h2>{m.body((ok) => finish(m, ok))}</div>
    </dialog>
  );
}
export function Modals() {
  const list = useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => stack);
  return <>{list.map((m) => <Box key={m.id} m={m} />)}</>;
}
