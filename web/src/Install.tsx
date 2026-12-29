// 安裝到主畫面：Android 與電腦版 Chrome 可以直接跳出安裝視窗；iPhone 只能教使用者自己加。
import { useSyncExternalStore } from 'react';
import { openModal, report } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { Points } from './Table.tsx';


interface InstallEvent extends Event { prompt(): Promise<unknown>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
let ready: InstallEvent | null = null;
const listeners = new Set<() => void>(), update = (e: InstallEvent | null) => { ready = e; for (const l of listeners) l(); };
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); update(e as InstallEvent); });
addEventListener('appinstalled', () => { update(null); report('安裝好了，之後從主畫面打開就行'); });

/** 已經是從主畫面打開的。 */
export const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
/** iPadOS 的 Safari 會自稱是 Mac，用觸控點數分辨。 */
export const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);

export const teach = () => openModal({
  title: '安裝到主畫面',
  body: (close) => (
    <>
      <img className="applogo" src="/icons/icon-192.png" alt="" />
      <ol className="howto"><li>按 Safari 的<b>分享</b>（方框加向上箭頭）。看不到的話，先打開網址旁邊的選單。</li><li>往下找<b>加入主畫面</b>。</li><li>按右上角的<b>加入</b>。</li></ol>
      <Points list={['從主畫面打開就是全螢幕', '第一次要再登入一次', '進度都在']} />
      <Foot kind="one"><button className="cta big" onClick={() => close(true)}>知道了</button></Foot>
    </>
  ),
});

export function InstallButton({ arrow }: { arrow?: boolean }) {
  const event = useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => ready);
  if (installed || (!event && !apple)) return null;
  return <button type="button" className={arrow ? undefined : 'link'} onClick={() => void (event ? event.prompt().then(() => update(null)) : teach())}>安裝到主畫面{arrow && <em>›</em>}</button>;
}

/** 註冊背景服務：可以安裝、連不上時有說明頁。開發時不用，免得看到舊畫面。 */
export function registerWorker() {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
