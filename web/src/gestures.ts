// 觸控手勢：左右滑換頁、拉面板上緣展開或收起、往下拉關閉視窗。滑鼠操作不受影響。
interface Track {
  /** 手指放下時：這個位置能不能開始手勢。 */
  start(e: TouchEvent): boolean;
  /** 移動超過幾像素後決定方向：true 開始跟著手指，false 放棄（讓瀏覽器照常捲動）。 */
  lock(dx: number, dy: number): boolean;
  move(dx: number, dy: number): void;
  /** 放開：v 是每毫秒幾像素的速度。 */
  end(dx: number, dy: number, vx: number, vy: number): void;
}
function track(el: HTMLElement, t: Track): () => void {
  let x = 0, y = 0, at = 0, state: 'off' | 'wait' | 'on' = 'off', last = { x: 0, y: 0 };
  const down = (e: TouchEvent) => { if (state === 'on') t.end(0, 0, 0, 0); state = 'off'; if (e.touches.length !== 1 || !t.start(e)) return; ({ clientX: x, clientY: y } = e.touches[0]!); last = { x, y }; at = e.timeStamp; state = 'wait'; };
  const move = (e: TouchEvent) => {
    if (state === 'off') return;
    const p = e.touches[0]!, dx = p.clientX - x, dy = p.clientY - y;
    last = { x: p.clientX, y: p.clientY };
    if (state === 'wait') { if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return; if (!t.lock(dx, dy)) { state = 'off'; return; } state = 'on'; }
    if (e.cancelable) e.preventDefault();
    t.move(dx, dy);
  };
  const up = (e: TouchEvent) => { if (state === 'on') { const dx = last.x - x, dy = last.y - y, ms = Math.max(1, e.timeStamp - at); t.end(dx, dy, dx / ms, dy / ms); } state = 'off'; };
  const stop = () => { if (state === 'on') t.end(0, 0, 0, 0); state = 'off'; };
  el.addEventListener('touchstart', down, { passive: true });
  el.addEventListener('touchmove', move, { passive: false });
  el.addEventListener('touchend', up);
  el.addEventListener('touchcancel', stop);
  return () => { el.removeEventListener('touchstart', down); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', up); el.removeEventListener('touchcancel', stop); };
}

/** 這些地方自己要用到左右滑：拉桿、輸入框、走勢圖、下拉選單、可以橫向捲動的清單。 */
function busy(from: EventTarget | null, root: HTMLElement) {
  for (let e = from instanceof Element ? from : null; e && e !== root; e = e.parentElement) if (e.matches('input, textarea, .plot, .picklist') || (e.scrollWidth > e.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(e).overflowX))) return true;
  return false;
}
const narrow = () => innerWidth <= 960;

/** 主面板：內容左右滑換頁；上緣（或捲到頂時的內容）上下拉展開與收起。 */
export function panelGestures(panel: HTMLElement, body: HTMLElement, o: { tall: () => boolean; setTall: (v: boolean) => void; swipe: (step: 1 | -1) => boolean }) {
  let from = 0, low = 0, high = 0, axis: 'x' | 'y' = 'y';
  const size = () => { from = panel.offsetHeight; const hud = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hud')) || 145; high = innerHeight - hud - 8; low = innerHeight * 0.54; };
  const drag = (dy: number) => { panel.style.transition = 'none'; panel.style.height = `${Math.max(low * 0.85, Math.min(high, from - dy))}px`; };
  const drop = (dy: number, vy: number) => { panel.style.transition = ''; panel.style.height = ''; if (Math.abs(vy) > 0.35 || Math.abs(dy) > 70) o.setTall(dy < 0); };
  const slide = (dx: number) => { body.style.transition = 'none'; body.style.transform = `translateX(${dx * 0.35}px)`; body.style.opacity = String(1 - Math.min(0.5, Math.abs(dx) / 500)); };
  const settle = () => { body.style.transition = 'transform .2s, opacity .2s'; body.style.transform = body.style.opacity = ''; setTimeout(() => { body.style.transition = ''; }, 220); };
  const offGrip = track(panel, { start: (e) => narrow() && Boolean((e.target as Element).closest('.grip')), lock: (dx, dy) => { size(); return Math.abs(dy) > Math.abs(dx); }, move: (_, dy) => drag(dy), end: (_, dy, __, vy) => drop(dy, vy) });
  let edge = false;
  const offBody = track(body, {
    start: (e) => { const x = e.touches[0]!.clientX; edge = x < 22 || x > innerWidth - 22; return narrow() && !busy(e.target, body); }, // 螢幕邊緣留給系統的返回手勢
    lock: (dx, dy) => {
      if (Math.abs(dx) > Math.abs(dy) * 1.5) { axis = 'x'; return !edge; }
      axis = 'y';
      if (body.scrollTop > 0 || (dy > 0) !== o.tall()) return false; // 收起時往上拉＝展開；展開時在頂端往下拉＝收起
      size();
      return true;
    },
    move: (dx, dy) => (axis === 'x' ? slide(dx) : drag(dy)),
    end: (dx, dy, vx, vy) => { if (axis === 'y') return drop(dy, vy); settle(); if (Math.abs(dx) > 70 || (Math.abs(vx) > 0.4 && Math.abs(dx) > 30)) o.swipe(dx < 0 ? 1 : -1); },
  });
  return () => { offGrip(); offBody(); };
}

/** 視窗：捲到頂時往下拉就關閉，等於按取消。 */
export function pullToClose(d: HTMLElement, close: () => void) {
  let body: Element | null = null; // 手指放在會捲動的內容上才要看捲到哪；放在標題列或底部按鈕上隨時可以拉
  return track(d, {
    start: (e) => { body = (e.target as Element).closest('.inside'); return narrow() && !busy(e.target, d); },
    lock: (dx, dy) => dy > 0 && dy > Math.abs(dx) * 1.2 && (body?.scrollTop ?? 0) <= 0,
    move: (_, dy) => { d.style.transition = 'none'; d.style.transform = `translateY(${Math.max(0, dy)}px)`; },
    end: (_, dy, __, vy) => { d.style.transition = 'transform .2s'; d.style.transform = ''; if (dy > 110 || (vy > 0.5 && dy > 30)) close(); },
  });
}
