// 樣式名稱撞名檢查：同一個 class 在一般樣式裡只能有一處定義版面，不同頁面共用名稱會互相弄壞。
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { RELEASES, VERSION } from '../web/src/releases.ts';

test('同一個 class 不會在兩個地方各自定義', () => {
  let css = readFileSync(new URL('../web/src/styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''), out = '', depth = 0, skip = false;
  for (const part of css.split(/(?<=[{}])/)) { // 拿掉 @media 與 @keyframes 裡的內容：那些本來就是覆寫
    if (depth === 0 && /@(media|keyframes)[^{}]*\{$/.test(part)) { skip = true; depth = 1; out += part.replace(/@(media|keyframes)[^{}]*\{$/, ''); continue; }
    if (skip) { depth += part.endsWith('{') ? 1 : part.endsWith('}') ? -1 : 0; if (depth === 0) skip = false; continue; }
    out += part;
  }
  const seen = new Map<string, number>();
  for (const m of out.matchAll(/([^{}]+)\{[^{}]*\}/g)) { const k = /^\.([\w-]+)$/.exec(m[1]!.trim()); if (k) seen.set(k[1]!, (seen.get(k[1]!) ?? 0) + 1); }
  assert.ok(seen.size > 100);
  assert.deepEqual([...seen].filter(([, n]) => n > 1).map(([c]) => c), []);
});

test('更新紀錄：日期新的在上面，每一版都有內容，不寫程式名詞和 PR 編號', () => {
  assert.equal(VERSION, RELEASES.length);
  for (const [i, r] of RELEASES.entries()) {
    assert.match(r.date, /^20\d\d\/\d\d\/\d\d$/);
    assert.ok(i === 0 || r.date <= RELEASES[i - 1]!.date, `第 ${VERSION - i} 版的日期順序不對`);
    assert.ok(r.list.length > 0);
    for (const t of r.list) assert.doesNotMatch(t, /PR|#\d|e2e|CI|CSS|API|。$/);
  }
});

test('下拉選單一律用 Select.tsx，不用瀏覽器原生的', () => {
  const dir = new URL('../web/src/', import.meta.url), bad = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && /<(select|datalist)[\s>]/.test(readFileSync(new URL(f, dir), 'utf8').replace(/\/\/.*$/gm, '')));
  assert.deepEqual(bad, []);
});

test('視窗底部的按鈕一律用 Sheet.tsx 的 Foot，不自己排在內容裡', () => {
  const dir = new URL('../web/src/', import.meta.url), bad = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && f !== 'Sheet.tsx' && /className=[{"'`][^>]*\bacts\b/.test(readFileSync(new URL(f, dir), 'utf8')));
  assert.deepEqual(bad, []);
});
