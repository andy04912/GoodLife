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
