// 從 design/logo 的 SVG 產生各種尺寸的圖示與 iOS 啟動畫面，放進 web/public/icons。改了標誌才要跑。
// 用法：PLAYWRIGHT_FROM=能找到 playwright 的資料夾 node scripts/icons.mjs
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright'), root = new URL('..', import.meta.url).pathname, out = `${root}web/public/icons/`;
mkdirSync(out, { recursive: true });
const uri = (f) => `data:image/svg+xml;base64,${readFileSync(root + f).toString('base64')}`, b = await chromium.launch();
const shot = async (file, w, h, html) => { const p = await b.newPage({ viewport: { width: w, height: h } }); await p.setContent(`<body style="margin:0;background:#0b1428">${html}</body>`); await p.waitForTimeout(80); await p.screenshot({ path: out + file }); await p.close(); };
const full = (f, n) => `<img src="${uri(f)}" style="display:block;width:${n}px;height:${n}px">`;
for (const n of [192, 512]) await shot(`icon-${n}.png`, n, n, full('design/logo/icon.svg', n));
await shot('apple-touch-icon.png', 180, 180, full('design/logo/icon.svg', 180));
await shot('maskable-512.png', 512, 512, full('design/logo/maskable.svg', 512));
for (const [, w, h] of readFileSync(`${root}web/index.html`, 'utf8').matchAll(/splash-(\d+)x(\d+)\.png/g)) await shot(`splash-${w}x${h}.png`, Number(w), Number(h), `<div style="height:100vh;display:grid;place-content:center"><img src="${uri('web/public/logo.svg')}" style="width:${Math.round(w * 0.36)}px"></div>`);
await b.close();
