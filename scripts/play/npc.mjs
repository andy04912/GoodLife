// NPC 顧問截圖：電腦、手機、記事本深淺色。先開 E2E=1 PASS=1 試玩場。
// E2E=1 PASS=1 node scripts/play/world.ts 8400 阿德,小魚,大寶 新手 1
// node scripts/play/npc.mjs 8400 [d|m|note|dark]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright');
const [port = '8400', mode = 'd'] = process.argv.slice(2);
const mobile = mode === 'm';
const note = mode === 'note' || mode === 'dark';
const D = 'data/shots/npc';
mkdirSync(D, { recursive: true });

let bad = 0;
const fail = (t) => { bad++; console.log('✖', t); };

const b = await chromium.launch({ args: note ? ['--disable-3d-apis'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const c = await b.newContext({
  viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2,
  locale: 'zh-TW', timezoneId: 'Asia/Taipei',
  colorScheme: mode === 'dark' ? 'dark' : 'light',
});
const p = await c.newPage();
await c.addInitScript((n) => {
  localStorage.setItem('low', '1');
  if (n) localStorage.setItem('skin', 'note');
}, note);
p.setDefaultTimeout(12000);
p.on('pageerror', (e) => fail(`程式錯誤 ${e}`));

try {
  await p.goto(`http://127.0.0.1:${port}/`);
  await p.fill('[name=name]', '阿德');
  await p.fill('[name=password]', 'password-1');
  await p.click('.auth .cta');
  await p.waitForSelector('.panel nav');
  await p.waitForTimeout(900);
  if (await p.locator('dialog.modal[open]').count())
    await p.click('dialog.modal[open] .acts .cta >> nth=-1');
  if (await p.locator('.away').count()) await p.click('.away .acts .cta');

  // NPC 在場景區，不需要切到公司頁
  await p.waitForTimeout(500);

  // 確認 NPC 顧問
  const npc = p.locator('.npc-advisor');
  if (await npc.count() === 0) { fail('NPC 顧問沒出現'); throw new Error('stop'); }

  // 記事本外觀：NPC 應該隱藏
  if (note) {
    const vis = await npc.isVisible();
    if (vis) fail('記事本外觀 NPC 應該隱藏');
    else console.log('記事本外觀 NPC 正確隱藏');
    await p.screenshot({ path: `${D}/${mode}-場景.png` });
  } else {
    console.log('NPC 文字：', await npc.locator('.npc-text').innerText());

    // 截整頁（NPC 在場景區）
    await p.waitForTimeout(600);
    await p.screenshot({ path: `${D}/${mode}-場景.png` });

    // 截 NPC 區塊
    await npc.screenshot({ path: `${D}/${mode}-NPC區塊.png` });

    // 點擊觸控反應
    const portrait = p.locator('.npc-portrait');
    await portrait.click();
    await p.waitForTimeout(400);
    await p.screenshot({ path: `${D}/${mode}-反應1.png` });
    console.log('反應1文字：', await npc.locator('.npc-text').innerText());

    await portrait.click();
    await p.waitForTimeout(400);
    await p.screenshot({ path: `${D}/${mode}-反應2.png` });
    console.log('反應2文字：', await npc.locator('.npc-text').innerText());
  }

} catch (e) {
  if (e.message !== 'stop') fail(String(e).split('\n').slice(0, 3).join(' '));
  await p.screenshot({ path: `${D}/${mode}-錯.png` });
}
console.log(bad ? `${bad} 個問題` : `NPC 截圖（${mode}）沒問題`);
await b.close();
process.exit(bad ? 1 : 0);
