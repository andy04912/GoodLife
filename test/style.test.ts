// 樣式名稱撞名檢查：同一個 class 在一般樣式裡只能有一處定義版面，不同頁面共用名稱會互相弄壞。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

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
