// 外觀：原本的遊戲畫面，或只有電腦能用的記事本。
import { recall, remember, set } from './store.ts';

const wide = matchMedia('(min-width: 961px)'), root = document.documentElement;
/** 這台裝置能不能用記事本外觀。 */
export const canNote = () => wide.matches;
let want = recall('skin') === 'note' || root.dataset.skin === 'note';

const point = (rel: string, href: string) => { const all = [...document.querySelectorAll<HTMLLinkElement>(`link[rel="${rel}"]`)]; all.slice(1).forEach((e) => e.remove()); if (all[0]) all[0].href = href; };
function apply() {
  const note = want && wide.matches;
  if (note) root.dataset.skin = 'note'; else delete root.dataset.skin;
  document.title = note ? '工作紀錄.txt' : '股得人生 Good Life';
  point('icon', note ? '/note.svg' : '/icon.svg');
  point('manifest', note ? '/note.webmanifest' : '/manifest.webmanifest');
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = note ? '#e9eef6' : '#0b1428';
  set({ note });
}
export function setNote(on: boolean) { want = on; remember('skin', on ? 'note' : 'game'); apply(); }
export function startSkin() {
  // 連結帶來的 #skin= 用過就拿掉；邀請碼留給登入頁
  const hash = new URLSearchParams(location.hash.slice(1));
  if (hash.has('skin')) { hash.delete('skin'); const rest = hash.toString(); history.replaceState(null, '', location.pathname + location.search + (rest && `#${rest}`)); }
  wide.addEventListener('change', apply);
  apply();
}
