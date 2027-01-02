// NPC collision check: 4 resolutions, checks overlap with dock/panel/citybtn/info bar
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright');
const port = process.argv[2] ?? '8500';
const D = 'data/shots/npc';
mkdirSync(D, { recursive: true });

const CASES = [
  { name: 'd-1440x900', w: 1440, h: 900, mobile: false },
  { name: 'd-1280x720', w: 1280, h: 720, mobile: false },
  { name: 'm-390x844', w: 390, h: 844, mobile: true },
  { name: 'm-390x667', w: 390, h: 667, mobile: true },
];

let totalBad = 0;

for (const tc of CASES) {
  let bad = 0;
  const fail = (t) => { bad++; console.log(`  ✖ ${t}`); };
  console.log(`\n── ${tc.name} ──`);

  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const c = await b.newContext({
    viewport: { width: tc.w, height: tc.h },
    isMobile: tc.mobile, hasTouch: tc.mobile, deviceScaleFactor: 2,
    locale: 'zh-TW', timezoneId: 'Asia/Taipei',
  });
  const p = await c.newPage();
  await c.addInitScript(() => localStorage.setItem('low', '1'));
  p.setDefaultTimeout(15000);

  try {
    await p.goto(`http://127.0.0.1:${port}/`);
    await p.fill('[name=name]', '阿德');
    await p.fill('[name=password]', 'password-1');
    await p.click('.auth .cta');
    await p.waitForSelector('.panel nav');
    await p.waitForTimeout(2000);
    if (await p.locator('dialog.modal[open]').count())
      await p.click('dialog.modal[open] .acts .cta >> nth=-1');
    if (await p.locator('.away').count()) await p.click('.away .acts .cta');
    await p.waitForTimeout(2000);

    const npc = p.locator('.npc-advisor');
    if (await npc.count() === 0) { fail('NPC 沒出現'); await b.close(); totalBad += bad; continue; }

    // On mobile, bubble is hidden by default - take screenshot of portrait only first
    await p.screenshot({ path: `${D}/${tc.name}.png` });

    // Get NPC portrait bounding box
    const portraitBox = await p.locator('.npc-portrait').boundingBox();
    if (!portraitBox) { fail('NPC portrait 沒有 boundingBox'); await b.close(); totalBad += bad; continue; }
    console.log(`  portrait: left=${portraitBox.x.toFixed(0)} top=${portraitBox.y.toFixed(0)} right=${(portraitBox.x+portraitBox.width).toFixed(0)} bottom=${(portraitBox.y+portraitBox.height).toFixed(0)}`);

    // Check bubble (desktop always visible, mobile only after tap)
    let bubbleBox = null;
    if (!tc.mobile) {
      bubbleBox = await p.locator('.npc-bubble').boundingBox();
      if (bubbleBox) console.log(`  bubble: left=${bubbleBox.x.toFixed(0)} top=${bubbleBox.y.toFixed(0)} right=${(bubbleBox.x+bubbleBox.width).toFixed(0)} bottom=${(bubbleBox.y+bubbleBox.height).toFixed(0)}`);
    }

    // Collision targets
    const overlaps = (a, b) => a && b && !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);

    if (!tc.mobile) {
      // Desktop checks: panel, dock buttons, info bar elements
      const panel = await p.locator('.panel').first().boundingBox();
      if (panel) {
        if (overlaps(portraitBox, panel)) fail(`portrait 和 panel 重疊`);
        if (overlaps(bubbleBox, panel)) fail(`bubble 和 panel 重疊`);
        console.log(`  panel: left=${panel.x.toFixed(0)}`);
      }

      // Dock buttons
      const dockBtns = p.locator('.dock button');
      const btnCount = await dockBtns.count();
      for (let i = 0; i < btnCount; i++) {
        const btnBox = await dockBtns.nth(i).boundingBox();
        if (btnBox) {
          if (overlaps(portraitBox, btnBox)) fail(`portrait 和 dock 按鈕 ${i} 重疊`);
          if (overlaps(bubbleBox, btnBox)) fail(`bubble 和 dock 按鈕 ${i} 重疊`);
        }
      }

      // 自家股價 alignment check
      const glass = await p.locator('.dock .glass:not(.pick):not(.news)').first().boundingBox();
      if (glass) {
        const portraitBottom = portraitBox.y + portraitBox.height;
        const glassBottom = glass.y + glass.height;
        const diff = Math.abs(portraitBottom - glassBottom);
        console.log(`  自家股價 bottom=${glassBottom.toFixed(0)}, portrait bottom=${portraitBottom.toFixed(0)}, diff=${diff.toFixed(1)}`);
        if (diff > 5) fail(`portrait 底部沒有對齊自家股價（差 ${diff.toFixed(0)}px）`);
      }
    } else {
      // Mobile checks: 看全城 button, info bar
      const cityBtn = await p.locator('.citybtn').boundingBox();
      if (cityBtn) {
        if (overlaps(portraitBox, cityBtn)) fail(`portrait 和「看全城」重疊`);
        console.log(`  看全城: left=${cityBtn.x.toFixed(0)} right=${(cityBtn.x+cityBtn.width).toFixed(0)} bottom=${(cityBtn.y+cityBtn.height).toFixed(0)}`);
      }

      // Info bar elements (top of screen): 總資產, 公司現金, etc.
      const infoEls = ['.hud', '.hud .glass'];
      for (const sel of infoEls) {
        const els = p.locator(sel);
        const count = await els.count();
        for (let i = 0; i < count; i++) {
          const elBox = await els.nth(i).boundingBox();
          if (elBox && overlaps(portraitBox, elBox)) fail(`portrait 和 ${sel}[${i}] 重疊 (top=${elBox.y.toFixed(0)} bottom=${(elBox.y+elBox.height).toFixed(0)})`);
        }
      }

      // Check portrait doesn't go above scene area or overlap with company info
      const statsEls = p.locator('.nums, .firm');
      const statsCount = await statsEls.count();
      for (let i = 0; i < statsCount; i++) {
        const box = await statsEls.nth(i).boundingBox();
        if (box && overlaps(portraitBox, box)) fail(`portrait 和上方資訊列重疊 (bottom=${(box.y+box.height).toFixed(0)})`);
      }

      // Tap portrait to show bubble, then check bubble position
      await p.locator('.npc-portrait').click();
      await p.waitForTimeout(400);
      bubbleBox = await p.locator('.npc-bubble').boundingBox();
      if (bubbleBox) {
        console.log(`  bubble (after tap): left=${bubbleBox.x.toFixed(0)} top=${bubbleBox.y.toFixed(0)} right=${(bubbleBox.x+bubbleBox.width).toFixed(0)} bottom=${(bubbleBox.y+bubbleBox.height).toFixed(0)}`);
        if (cityBtn && overlaps(bubbleBox, cityBtn)) fail(`bubble 和「看全城」重疊`);
        // Check bubble doesn't overlap with info elements
        for (let i = 0; i < statsCount; i++) {
          const box = await statsEls.nth(i).boundingBox();
          if (box && overlaps(bubbleBox, box)) fail(`bubble 和上方資訊列重疊`);
        }
        await p.screenshot({ path: `${D}/${tc.name}-open.png` });
      } else {
        fail('手機版點擊後 bubble 沒有出現');
      }
    }

    console.log(bad ? `  ${bad} 個問題` : `  ✓ OK`);
  } catch (e) {
    fail(String(e).split('\n').slice(0, 3).join(' '));
    await p.screenshot({ path: `${D}/${tc.name}-err.png` }).catch(() => {});
  }
  totalBad += bad;
  await b.close();
}

console.log(`\n${totalBad ? `共 ${totalBad} 個問題` : '全部通過'}`);
process.exit(totalBad ? 1 : 0);
