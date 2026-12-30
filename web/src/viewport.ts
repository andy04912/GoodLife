// iPhone 從主畫面打開時，iOS 會把畫面高度少算一截（剛好是上方狀態列的高度），底部就空一塊。
// styles.css 讓根元素在主畫面模式用 100vh，iOS 通常一秒內會把畫面撐滿；這裡把真正的高度告訴樣式，
// 撐不滿的 iOS 版本則回報缺口：--gap 讓底部按鈕列不要再多留白，html.short 把那一條塗成同色。
const home = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

export function fitScreen() {
  if (!home || !/iPhone|iPod/.test(navigator.userAgent)) return;
  const root = document.documentElement;
  const measure = () => {
    const missing = innerHeight > innerWidth ? Math.round(screen.height - innerHeight) : 0, gap = missing > 8 && missing < 120 ? missing : 0; // 差太多是鍵盤打開，不是少算
    root.style.setProperty('--full', `${innerHeight}px`);
    root.style.setProperty('--gap', `${gap}px`);
    root.classList.toggle('short', gap > 0);
  };
  measure();
  for (const ms of [300, 700, 1200, 2500, 5000]) setTimeout(measure, ms); // 撐滿需要一點時間，而且不一定會通知
  addEventListener('resize', measure);
  addEventListener('pageshow', measure);
  visualViewport?.addEventListener('resize', measure);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { measure(); setTimeout(measure, 600); } });
}

/**
 * 手機鍵盤打開時，畫面高度不會變，只是下半部被蓋住，按鈕就看不到。
 * 這裡把看得到的範圍告訴樣式（--vt 上緣、--kb 被鍵盤蓋住多高），styles.css 的 html.typing 讓面板和視窗只用那一塊，
 * 再把正在輸入的欄位捲到最上面，下面剛好放得下試算和按鈕。
 */
export function watchKeyboard() {
  const view = visualViewport, root = document.documentElement;
  if (!view) return;
  let open = false;
  const measure = () => {
    const e = document.activeElement, typing = e instanceof HTMLElement && e.matches('input:not([type=radio], [type=range], [type=checkbox]), textarea');
    const hidden = innerHeight - view.height, now = typing && Math.abs(view.scale - 1) < 0.01 && hidden > 120; // 差一點點是網址列，不是鍵盤；放大畫面時不要動
    root.style.setProperty('--vt', `${now ? Math.round(view.offsetTop) : 0}px`);
    root.style.setProperty('--kb', `${now ? Math.max(0, Math.round(hidden - view.offsetTop)) : 0}px`);
    root.classList.toggle('typing', now);
    if (now && !open) requestAnimationFrame(() => { // 只捲動內容那一塊；scrollIntoView 會連外層不能捲的框一起推走
      const box = e.closest('.body, .inside'), at = e.closest('.num') ?? e;
      if (box) box.scrollTop += at.getBoundingClientRect().top - box.getBoundingClientRect().top - 10;
    });
    open = now;
  };
  view.addEventListener('resize', measure);
  view.addEventListener('scroll', measure);
  addEventListener('focusin', measure);
  addEventListener('focusout', () => setTimeout(measure, 50)); // 換到下一個輸入框時，鍵盤不會收起來
}
