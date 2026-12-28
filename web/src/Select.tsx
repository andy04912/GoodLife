// 自製下拉選單：全遊戲都用這個，不用瀏覽器原生的 <select>（test/style.test.ts 會檢查）。
// 清單用 popover 開在最上層，不會被視窗或可以捲動的區塊切掉；焦點一直留在按鈕上，用 aria-activedescendant 告訴螢幕閱讀器現在停在哪一項。
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

export interface Option<T extends string> { value: T; name: string; count?: number }
const GAP = 6, EDGE = 8, PAGE = 6, LOW = 150, TYPE_MS = 700;

export function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly Option<T>[]; onChange: (value: T) => void }) {
  const id = useId(), btn = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null), typed = useRef({ text: '', at: 0 }), [open, setOpen] = useState(false), [active, setActive] = useState(0);
  const now = Math.max(0, options.findIndex((o) => o.value === value)), picked = options[now];

  /** 貼著按鈕擺：下面放不下就往上開，兩邊都不夠就在清單裡捲動；手機橫放時上下都不到三項高，就直接蓋在按鈕上。介面會放大（zoom），量到的畫面像素要換算回來。 */
  const place = () => {
    const b = btn.current!.getBoundingClientRect(), box = list.current!, zoom = box.currentCSSZoom ?? 1, css = getComputedStyle(box), view = visualViewport;
    // 瀏海與底部橫條的高度借放在 scroll-margin，才讀得到換算好的像素；visualViewport 會扣掉手機鍵盤
    const top = (view?.offsetTop ?? 0) + EDGE + parseFloat(css.scrollMarginTop), bottom = (view ? view.offsetTop + view.height : innerHeight) - EDGE - parseFloat(css.scrollMarginBottom);
    box.style.maxHeight = ''; box.style.minWidth = `${b.width / zoom}px`;
    const { width, height } = box.getBoundingClientRect(), below = bottom - b.bottom - GAP, above = b.top - GAP - top, up = height > below && above > below, room = Math.max(above, below), cover = room < Math.min(height, LOW * zoom), tall = Math.min(height, cover ? bottom - top : up ? above : below);
    box.style.maxHeight = `${tall / zoom}px`;
    box.style.left = `${Math.max(EDGE, Math.min(b.left, innerWidth - EDGE - width)) / zoom}px`;
    box.style.top = `${(cover ? Math.max(top, Math.min(b.top, bottom - tall)) : up ? b.top - GAP - tall : b.bottom + GAP) / zoom}px`;
  };
  const reveal = (i: number) => { const box = list.current!, o = box.children[i] as HTMLElement | undefined; if (!o) return; if (o.offsetTop < box.scrollTop) box.scrollTop = o.offsetTop - 6; else if (o.offsetTop + o.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = o.offsetTop + o.offsetHeight - box.clientHeight + 6; };
  const go = (i: number) => { const n = Math.max(0, Math.min(options.length - 1, i)); setActive(n); reveal(n); };
  const show = (i = now) => { if (!open) { list.current!.showPopover(); btn.current!.focus({ preventScroll: true }); place(); setOpen(true); } go(i); };
  const hide = () => list.current!.hidePopover(); // 不管怎麼關的，都由 onBeforeToggle 更新狀態
  const choose = (i: number) => { hide(); btn.current!.focus({ preventScroll: true }); const o = options[i]; if (o && o.value !== value) onChange(o.value); };

  useEffect(() => {
    if (!open) return;
    const move = (e: Event) => { if (e.target !== list.current) place(); };
    const gone = new IntersectionObserver(([e]) => { if (!e!.isIntersecting) hide(); }); // 按鈕被捲走了，清單也收起來
    gone.observe(btn.current!);
    addEventListener('scroll', move, true); addEventListener('resize', move); visualViewport?.addEventListener('resize', move); visualViewport?.addEventListener('scroll', move);
    return () => { gone.disconnect(); removeEventListener('scroll', move, true); removeEventListener('resize', move); visualViewport?.removeEventListener('resize', move); visualViewport?.removeEventListener('scroll', move); };
  }, [open]);

  /** 輸入字首跳到那一項；一直按同一個字就輪流往下找。 */
  const type = (key: string, at: number) => {
    const t = typed.current; t.text = at - t.at > TYPE_MS ? key : t.text + key; t.at = at;
    const same = [...t.text].every((c) => c === key), text = (same ? key : t.text).toLowerCase(), from = open ? active : now;
    for (let k = same ? 1 : 0; k <= options.length; k++) { const i = (from + k) % options.length; if (options[i]!.name.toLowerCase().startsWith(text)) return show(i); }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey) return;
    const last = options.length - 1, k = e.key;
    if (k === 'Tab') { if (open) choose(active); return; } // 選好並照常移到下一個欄位
    if (k === 'Escape') { if (!open) return; hide(); } // 只關清單，外面的視窗留著
    else if (k === 'Enter' || k === ' ') { if (open) choose(active); else show(); }
    else if (k === 'ArrowDown') { if (open) go(active + 1); else show(); }
    else if (k === 'ArrowUp') { if (!open) show(); else if (e.altKey) choose(active); else go(active - 1); }
    else if (k === 'Home') show(0);
    else if (k === 'End') show(last);
    else if (open && k === 'PageDown') go(active + PAGE);
    else if (open && k === 'PageUp') go(active - PAGE);
    else if (k.length === 1 && !e.altKey) type(k, e.timeStamp);
    else return;
    e.preventDefault(); e.stopPropagation();
  };

  return (
    <div className="pick">
      {/* popoverTarget 讓瀏覽器知道這顆按鈕和清單是一組，開著時再按一次才會是關掉；真正的開關由 onClick 處理 */}
      <button ref={btn} type="button" className="pickbtn" role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={id} aria-activedescendant={open ? `${id}-${active}` : undefined}
        popoverTarget={id} onClick={(e) => { e.preventDefault(); if (open) hide(); else show(); }} onKeyDown={onKeyDown} onKeyUp={(e) => { if (e.key === ' ') e.preventDefault(); }}>
        <span aria-hidden="true">{label}</span><b>{picked?.name}</b>{picked?.count !== undefined && <small>{picked.count}</small>}
      </button>
      <div ref={list} id={id} popover="auto" role="listbox" aria-label={label} className="picklist" onBeforeToggle={(e) => { if (e.newState === 'closed') setOpen(false); }}>
        {options.map((o, i) => (
          <div key={o.value} id={`${id}-${i}`} role="option" aria-selected={i === now} className={open && i === active ? 'on' : undefined} onPointerMove={(e) => { if (e.pointerType === 'mouse' && i !== active) setActive(i); }} onClick={() => choose(i)}>
            <span>{o.name}</span>{o.count !== undefined && <small>{o.count}</small>}
          </div>
        ))}
      </div>
    </div>
  );
}
