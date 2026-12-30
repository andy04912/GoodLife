// 彈出視窗共用的骨架，分三塊：標題列（標題、關閉）、中間的內容、底部的按鈕。只有內容會捲動。
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const Bottom = createContext<HTMLElement | null>(null);

/** 確認、取消這類決定整個視窗的按鈕都包在這裡，寫在內容的任何地方都會排到視窗底部。
 *  表單的送出按鈕離開了 <form>，要寫 form={表單的 id}。內容裡某一列自己的按鈕不用包。
 *  kind：one 只有一顆、even 一樣寬、three 左邊多一顆小的取消。 */
export function Foot({ kind = '', children }: { kind?: string; children: ReactNode }) {
  const at = useContext(Bottom);
  return at && createPortal(<div className={`acts ${kind}`.trim()}>{children}</div>, at);
}

const FOCUS = 'button:not(:disabled), input:not(:disabled), textarea, a[href], summary';
/** 打開時的焦點：要打字的視窗放在輸入框（已經有建議數字的 NumField 不搶，手機才不會一打開就跳鍵盤）；滑鼠與鍵盤放在主要按鈕，Enter 就能確定；觸控不要框住任何按鈕或拉桿。 */
function settle(d: HTMLElement) {
  const body = d.querySelector<HTMLElement>('.inside')!, first = body.querySelector<HTMLElement>(FOCUS), typing = first instanceof HTMLInputElement && first.dataset.quiet === undefined && !/range|checkbox|radio/.test(first.type);
  (typing ? first : (matchMedia('(hover: hover)').matches && d.querySelector<HTMLElement>('[data-go]')) || d).focus();
  body.scrollTop = 0; // 內容要從頭看
}

export function Sheet({ title, mark, close, children }: { title: string; mark?: ReactNode; close: () => void; children: ReactNode }) {
  const [bottom, setBottom] = useState<HTMLElement | null>(null);
  useEffect(() => { const d = bottom?.closest('dialog'); if (d) settle(d); }, [bottom]); // 按鈕排好之後才找得到主要按鈕
  return (
    <Bottom value={bottom}>
      <header className="sheethead">{mark}<h2>{title}</h2><button type="button" className="shut" aria-label="關閉" onClick={close}>✕</button></header>
      <div className="inside">{children}</div>
      <footer className="sheetfoot" ref={setBottom} />
    </Bottom>
  );
}
