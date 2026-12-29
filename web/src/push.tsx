// 大事件通知的開關。玩家自己點了才會要求權限；iPhone 要先加到主畫面才收得到，這是 iOS 的規定。
import { useSyncExternalStore } from 'react';
import { apple, installed, teach } from './Install.tsx';
import { report } from './Modal.tsx';
import { get, load, post, recall, remember, session, set, useStore } from './store.ts';

/** none＝這個瀏覽器不支援；install＝iPhone 還沒加到主畫面；denied＝被瀏覽器擋住。 */
type Mode = 'none' | 'install' | 'denied' | 'off' | 'on';
const works = import.meta.env.PROD && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; // 開發時沒有背景服務
let wanted = recall('push') === '1', busy = false;
const read = (): Mode => (!works ? (apple && !installed ? 'install' : 'none') : Notification.permission === 'denied' ? 'denied' : wanted && Notification.permission === 'granted' ? 'on' : 'off');
let mode = read();
const listeners = new Set<() => void>(), update = () => { mode = read(); for (const l of listeners) l(); };
const useMode = () => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => mode);
const want = (on: boolean) => { wanted = on; remember('push', on ? '1' : '0'); };

const current = async () => (await navigator.serviceWorker.ready).pushManager.getSubscription();
const text = (b: ArrayBuffer | null) => (b ? btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '') : '');

/** 確認這台裝置有訂閱，並告訴伺服器。伺服器換過金鑰（例如換季）時，舊的訂閱收不到，要重新訂閱。 */
async function sync() {
  const { key } = await load<{ key: string }>('push');
  let sub = await current();
  if (sub && text(sub.options.applicationServerKey) !== key) { await sub.unsubscribe(); sub = null; }
  sub ??= await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await post('push/on', { endpoint: sub.endpoint, p256dh: text(sub.getKey('p256dh')), auth: text(sub.getKey('auth')), note: get().note });
}
async function turnOn() {
  if (busy) return;
  busy = true;
  try {
    if ((await Notification.requestPermission()) === 'granted') { await sync(); want(true); }
  } catch (e) {
    console.warn(e);
    void report('通知打不開，請換個瀏覽器，或稍後再試', true);
  }
  busy = false;
  update();
}
async function turnOff() {
  want(false);
  update();
  const sub = await current().catch(() => null);
  if (!sub) return;
  await post('push/off', { endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

/** id 是哪一檔股票；0 是全部股票一起漲跌，打開股市頁。 */
const open = (id: number) => { if (id === 0) set({ sheet: null, tab: 'market', tall: true }); else if (get().companies.some((c) => c.id === id)) set({ sheet: id, tab: 'market', tall: true }); };
/** 從通知打開遊戲時，網址會帶著是哪一檔股票；看完就拿掉。 */
function openLinked() {
  const hash = new URLSearchParams(location.hash.slice(1)), id = Number(hash.get('stock'));
  if (!hash.has('stock')) return;
  hash.delete('stock');
  history.replaceState(null, '', location.pathname + location.search + (hash.size ? `#${hash}` : ''));
  open(id);
}
export function startPush() {
  const refresh = () => { if (mode === 'on') void sync().catch((e) => console.warn(e)); };
  session.ready = () => { update(); refresh(); openLinked(); };
  session.leaving = async () => (mode === 'on' ? { endpoint: (await current().catch(() => null))?.endpoint } : {});
  if (!works) return;
  navigator.serviceWorker.addEventListener('message', (e) => { if (typeof e.data?.stock === 'number' && get().phase === 'ready') open(e.data.stock); });
  document.addEventListener('visibilitychange', update); // 玩家可能剛去瀏覽器設定改了權限
}
/** 換外觀時要告訴伺服器：記事本外觀的通知不能提到遊戲。 */
export const reskinPush = () => { if (mode === 'on' && get().phase === 'ready') void sync().catch(() => {}); };

/** 設定裡的開關。 */
export function PushToggle() {
  const m = useMode(), note = useStore((s) => s.note), name = note ? '公告通知' : '大事件通知';
  if (m === 'none') return null;
  if (m === 'install') return <p className="toggle">{name}<small>iPhone 要先把遊戲加到主畫面，再從主畫面打開，才能開通知 <button type="button" className="link" onClick={() => void teach()}>教我怎麼加</button></small></p>;
  if (m === 'denied') return <p className="toggle">{name}<small>瀏覽器擋住了通知，請到瀏覽器的網站設定，把通知改成允許</small></p>;
  return <label className="toggle"><input type="checkbox" checked={m === 'on'} onChange={(e) => void (e.target.checked ? turnOn() : turnOff())} />{name}{(note ? ['有新公告時通知這台裝置'] : ['有預告就通知，沒開遊戲也收得到', '你有持股時，結果也會通知', '黑天鵝和牛市也會通知']).map((t) => <small key={t}>{t}</small>)}<small>晚上 11 點到早上 8 點不吵你</small></label>;
}
/** 個股頁的邀請：還沒開通知的人才看得到。 */
export function PushOffer() {
  const m = useMode();
  if (m !== 'off' && m !== 'install') return null;
  return <button type="button" className="link" onClick={() => void (m === 'off' ? turnOn() : teach())}>下次預告時通知我</button>;
}
