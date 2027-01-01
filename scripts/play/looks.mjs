// 拍月卡外觀：node scripts/play/looks.mjs [輸出資料夾]
// 大樓縮圖寫進 web/src/towers/（改了 scene/skins.ts 之後要重拍），另外把秘書和街景存到輸出資料夾給人看。要先開 npx vite。
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright'), D = process.argv[2] ?? 'data/shots/looks';
for (const d of [D, 'web/src/towers']) mkdirSync(d, { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage({ viewport: { width: 400, height: 300 } });
p.on('pageerror', (e) => console.log('錯誤', e.message));
await p.goto('http://127.0.0.1:5173/offline.html');
const save = (f, url) => writeFileSync(f, Buffer.from(url.split(',')[1], 'base64'));
for (const [id, url] of Object.entries(await p.evaluate(async () => { const m = await import('/src/portrait.ts'); return Object.fromEntries(Object.entries(m.AIDE_LOOKS).map(([id, look]) => [id, m.render(id, look)])); }))) save(`${D}/aide-${id}.webp`, url);
const shoot = (o) => p.evaluate(async (o) => {
  const { Stage } = await import('/src/scene/stage.ts'), host = document.createElement('div');
  host.style.cssText = `position:fixed;inset:0;width:${o.w}px;height:${o.h}px`; document.body.replaceChildren(host);
  const s = new Stage(host); s.setLow(true);
  s.setOffice({ id: 7, name: '股得人生', logo: { i: 'crown', c: 1, s: 0 }, industry: 'food', building: false, crown: false, staff: { sales: 9, rd: 4, mkt: 3, fin: 0, hr: 0 }, team: [], ...o.office });
  if (o.near) s.setNeighbors(o.near);
  s.zoom = o.zoom ?? 1; s.lift = o.lift ?? 0; s.turn = o.turn ?? 0;
  await new Promise((r) => setTimeout(r, 2500));
  s.dirty = true; s.last = 0; s.loop(performance.now() + 1e4); // 畫完馬上讀，不然畫布會被清掉
  const c = s.renderer.domElement, out = document.createElement('canvas'); out.width = o.w; out.height = o.h; out.getContext('2d').drawImage(c, 0, 0, o.w, o.h);
  const url = out.toDataURL('image/webp', 0.86); s.dispose(); return url;
}, o);
const only = process.argv[3];
if (!only || only === 'towers') for (const tower of ['', 'gold', 'neon', 'garden', 'palace']) save(`web/src/towers/${tower || 'plain'}.webp`, await shoot({ w: 480, h: 360, zoom: 0.98, lift: 1.2, office: { floors: 2, tower } }));
if (!only || only === 'street') {
  const T = ['gold', 'neon', 'garden', 'palace'], near = Array.from({ length: 10 }, (_, i) => ({ id: i + 20, name: `鄰居${i + 1}`, logo: { i: 'cat', c: i % 5, s: 0 }, size: 0.5, tower: i < 4 ? T[i] : '' }));
  save(`${D}/street.webp`, await shoot({ w: 1200, h: 800, zoom: 0.62, near, office: { floors: 3, tower: '', aide: 'lin' } }));
  for (const aide of ['zhou', 'mimi', 'zero']) save(`${D}/room-${aide}.webp`, await shoot({ w: 700, h: 500, zoom: 2.4, lift: 1, office: { floors: 3, tower: 'gold', aide } }));
}
await b.close();
