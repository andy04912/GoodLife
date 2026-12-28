// 外觀：原本的遊戲畫面，或只有電腦能用的記事本。看有沒有滑鼠，不能只看寬度：電腦的視窗縮小時也不可以跳回遊戲畫面。
import { reskinPush } from './push.tsx';
import { pageTitle, recall, remember, set } from './store.ts';

const wide = matchMedia('(min-width: 961px), (hover: hover) and (pointer: fine)'), root = document.documentElement;
/** 這台裝置能不能用記事本外觀。 */
export const canNote = () => wide.matches;
let want = recall('skin') === 'note' || root.dataset.skin === 'note';

/** 記事本的深淺：沒選過就跟著電腦的設定。 */
export type Tone = 'light' | 'dark' | 'auto';
const night = matchMedia('(prefers-color-scheme: dark)'), HEAD = { light: '#e9eef6', dark: '#1c1c1c' }; // 視窗上緣，和 note.css 的 --head 一樣
const saved = recall('tone');
let tone: Tone = saved === 'light' || saved === 'dark' ? saved : 'auto';

const point = (rel: string, href: string) => { const all = [...document.querySelectorAll<HTMLLinkElement>(`link[rel="${rel}"]`)]; all.slice(1).forEach((e) => e.remove()); if (all[0]) all[0].href = href; };
function apply() {
  const note = want && wide.matches, shade = tone === 'auto' ? (night.matches ? 'dark' : 'light') : tone;
  if (note) { root.dataset.skin = 'note'; root.dataset.tone = shade; } else { delete root.dataset.skin; delete root.dataset.tone; }
  root.style.colorScheme = ''; // skin.js 在樣式載入前先墊的，這時已經用不到
  point('icon', note ? '/note.svg' : '/icon.svg');
  point('manifest', note ? '/note.webmanifest' : '/manifest.webmanifest');
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = note ? HEAD[shade] : '#0b1428';
  set({ note, tone });
  document.title = pageTitle();
}
/** 網址上的 skin 用過就拿掉；其他設定（邀請碼）留著。 */
function dropSkin() {
  const hash = new URLSearchParams(location.hash.slice(1));
  if (!hash.has('skin')) return;
  hash.delete('skin');
  const rest = hash.toString();
  history.replaceState(null, '', location.pathname + location.search + (rest && `#${rest}`));
}
export function setNote(on: boolean) { want = on; dropSkin(); remember('skin', on ? 'note' : 'game'); apply(); reskinPush(); }
export function setTone(to: Tone) { tone = to; remember('tone', to); apply(); }
export function startSkin() {
  if (recall('skin')) dropSkin(); // 記不住的瀏覽器要靠網址，不能拿掉
  addEventListener('hashchange', () => { if (/[#&](skin|invite)=/.test(location.hash)) location.reload(); }); // 遊戲已經開著時又點了連結
  wide.addEventListener('change', apply);
  night.addEventListener('change', apply);
  apply();
}
