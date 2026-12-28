// 在畫面出現之前就決定外觀，記事本外觀才不會先閃出遊戲的標題與底色。之後由 web/src/skin.ts 接手。
(function () {
  var asked = new URLSearchParams(location.hash.slice(1)).get('skin'), saved = null;
  try { if (asked) localStorage.setItem('skin', asked === 'note' ? 'note' : 'game'); saved = localStorage.getItem('skin'); } catch (e) { saved = asked; }
  if (saved !== 'note' || !matchMedia('(min-width: 961px), (hover: hover) and (pointer: fine)').matches) return;
  // 深淺也要先決定，深色才不會先閃一下白的；顏色和 web/src/skin.ts 一樣
  var tone = null, root = document.documentElement;
  try { tone = localStorage.getItem('tone'); } catch (e) { /* 讀不到就跟著電腦 */ }
  if (tone !== 'light' && tone !== 'dark') tone = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  root.dataset.skin = 'note'; root.dataset.tone = tone; root.style.colorScheme = tone;
  document.querySelector('meta[name="theme-color"]').content = tone === 'dark' ? '#1c1c1c' : '#e9eef6';
  try { if (sessionStorage.getItem('memo-open') === '1') root.classList.add('memo'); } catch (e) { /* 讀不到就當作沒開 */ }
  document.title = '工作紀錄.txt';
  var icon = document.createElement('link');
  icon.rel = 'icon'; icon.type = 'image/svg+xml'; icon.href = '/note.svg';
  document.head.append(icon);
})();
