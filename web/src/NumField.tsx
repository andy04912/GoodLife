// 自己輸入數量或金額，全站共用：買賣股數、投入金額、獎金、薪水都用這個。
// 打字時自動加千分位，全形數字也能用；下面的 25%、50%、最多只是快速填入。
import { useId, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { cleanNumber, commas } from './number.ts';

const show = (n: number) => n.toLocaleString('zh-TW');

export type QuickPick = readonly [label: string, value: number];
/** 25%、50%、最多：照上限算好的快速填入。 */
export const quickOf = (max: number, last = '最多'): QuickPick[] => [['25%', Math.floor(max * 0.25)], ['50%', Math.floor(max * 0.5)], [last, Math.floor(max)]];

export interface NumFieldProps {
  label: string;
  value: string; // 沒有千分位的數字，例如 '1234'；還沒輸入是 ''
  onChange: (value: string) => void;
  min?: number;
  max?: number; // 沒寫就沒有上限
  unit?: string; // 寫在數字後面，例如「股」；金額可以不寫
  note?: ReactNode; // 名稱右邊的說明；沒寫就寫範圍
  decimals?: number;
  quick?: readonly QuickPick[];
  sides?: readonly [ReactNode, ReactNode]; // 輸入框左右兩邊的按鈕，例如 − 和 ＋
  autoFocus?: boolean;
  className?: string;
}
export function NumField({ label, value, onChange, min = 1, max = Infinity, unit = '', note, decimals = 0, quick, sides, autoFocus, className = '' }: NumFieldProps) {
  const id = useId(), box = useRef<HTMLInputElement>(null), caret = useRef<number | null>(null), [draft, setDraft] = useState<string | null>(null); // draft：注音、拼音還在選字，先不要改他打的字
  const n = Number(value), wrong = value === '' ? null : n > max ? (max < min ? null : `超過了，最多 ${show(max)}${unit && ` ${unit}`}`) : n < min ? `不夠，最少 ${show(min)}${unit && ` ${unit}`}` : null;
  const [, redraw] = useReducer((x: number) => x + 1, 0);
  const take = (e: HTMLInputElement, how = '') => {
    let at = cleanNumber(e.value.slice(0, e.selectionStart ?? e.value.length), decimals).length, next = cleanNumber(e.value, decimals);
    // 刪到的是千分位的逗號：改成刪它旁邊的數字
    if (next === value && e.value.length < commas(value).length) {
      if (how === 'deleteContentBackward' && at > 0) { next = next.slice(0, at - 1) + next.slice(at); at--; } else if (how === 'deleteContentForward') next = next.slice(0, at) + next.slice(at + 1);
      next = cleanNumber(next, decimals);
    }
    caret.current = at;
    setDraft(null);
    redraw(); // 打了不能用的字時數字不會變，也要重畫一次，游標才會留在原位
    onChange(next);
  };
  // 加上千分位後，游標要留在同一個數字後面
  useLayoutEffect(() => {
    const e = box.current, want = caret.current;
    caret.current = null;
    if (!e || want === null || document.activeElement !== e) return;
    let at = 0;
    for (let seen = 0; at < e.value.length && seen < want; at++) if (e.value[at] !== ',') seen++;
    e.setSelectionRange(at, at);
  });
  const field = (
    <div className="numbox">
      <input ref={box} id={id} autoFocus={autoFocus} data-quiet={autoFocus ? undefined : ''} inputMode={decimals ? 'decimal' : 'numeric'} autoComplete="off" placeholder="輸入數字" value={draft ?? commas(value)} aria-invalid={wrong !== null} aria-describedby={wrong ? `${id}-w` : undefined}
        onFocus={(e) => e.target.select()} onChange={(e) => { if ((e.nativeEvent as InputEvent).isComposing) setDraft(e.target.value); else take(e.target, (e.nativeEvent as InputEvent).inputType); }} onCompositionEnd={(e) => take(e.currentTarget)} />
      {unit && <span>{unit}</span>}
    </div>
  );
  return (
    <div className={`num ${className}`.trim()}>
      <label htmlFor={id}><b>{label}</b><small>{note ?? (Number.isFinite(max) && `${min > 1 && max >= min ? `${show(min)}～` : '最多 '}${show(Math.max(0, max))}${unit && ` ${unit}`}`)}</small></label>
      {sides ? <div className="numrow">{sides[0]}{field}{sides[1]}</div> : field}
      {quick && <div className="quick">{quick.map(([name, v]) => <button type="button" key={name} className="chip" disabled={v < min || v > max} aria-pressed={value !== '' && n === v} onClick={() => onChange(String(v))}>{name}</button>)}</div>}
      {wrong && <p id={`${id}-w`} className="numwrong" role="alert">{wrong}</p>}
    </div>
  );
}
