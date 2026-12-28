// 在畫面出現之前就決定外觀，記事本外觀才不會先閃出遊戲的標題與底色。之後由 web/src/skin.ts 接手。
(function () {
  var asked = new URLSearchParams(location.hash.slice(1)).get('skin'), saved = null;
  try { if (asked) localStorage.setItem('skin', asked === 'note' ? 'note' : 'game'); saved = localStorage.getItem('skin'); } catch (e) { saved = asked; }
  if (saved !== 'note' || !matchMedia('(min-width: 961px), (hover: hover) and (pointer: fine)').matches) return;
  document.documentElement.dataset.skin = 'note';
  try { if (sessionStorage.getItem('memo-open') === '1') document.documentElement.classList.add('memo'); } catch (e) { /* 讀不到就當作沒開 */ }
  document.title = '工作紀錄.txt';
  var icon = document.createElement('link');
  icon.rel = 'icon'; icon.type = 'image/svg+xml'; icon.href = '/note.svg';
  document.head.append(icon);
})();
