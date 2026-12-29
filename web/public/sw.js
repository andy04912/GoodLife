// 讓遊戲可以安裝到主畫面。遊戲本身一定要連線，所以只快取不會變的檔案；資料與即時推播完全不經過這裡。
const CACHE = 'good-life-__BUILD__', SHELL = ['/offline.html', '/offline.js', '/logo.svg', '/skin.js', '/note.svg'];
addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => skipWaiting())));
addEventListener('activate', (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => clients.claim())));
addEventListener('fetch', (e) => {
  const { request } = e, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // 頁面永遠先問伺服器，更新才會馬上生效；連不上才顯示離線頁
  if (request.mode === 'navigate') return void e.respondWith(fetch(request).catch(() => caches.match('/offline.html')));
  if (SHELL.includes(url.pathname)) return void e.respondWith(fetch(request).catch(() => caches.match(url.pathname)));
  // 檔名帶指紋的程式與字型不會變，抓過一次就留著
  if (url.pathname.startsWith('/assets/')) e.respondWith(caches.match(request).then((hit) => hit ?? fetch(request).then((r) => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(request, copy))); } return r; })));
});

// 推播通知。遊戲開在眼前時，跑馬燈已經看得到，就不再跳；Safari 規定收到就一定要顯示，不然會收回權限。
const quietOk = /Chrome|Firefox/.test(navigator.userAgent), tabs = () => clients.matchAll({ type: 'window', includeUncontrolled: true });
addEventListener('push', (e) => e.waitUntil((async () => {
  const n = e.data.json();
  if (quietOk && (await tabs()).some((c) => c.visibilityState === 'visible')) return;
  await registration.showNotification(n.title, { body: n.body, tag: n.tag ?? 'mega', renotify: true, icon: n.note ? '/icons/note-192.png' : '/icons/icon-192.png', data: { id: n.id } });
})()));
addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { id } = e.notification.data;
  e.waitUntil((async () => {
    const tab = (await tabs())[0];
    if (!tab) return clients.openWindow(`/#stock=${id}`);
    tab.postMessage({ stock: id });
    return tab.focus().catch(() => {});
  })());
});
