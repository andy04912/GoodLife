// 數字顏色：大於 0 紅、小於 0 綠，連續判斷不會互相影響。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('有正負的數字才上色，而且不會記住上一次的位置', async () => {
  const src = readFileSync(new URL('../web/src/Tint.tsx', import.meta.url), 'utf8'), num = /const NUM = String\.raw`([^`]*)`/.exec(src)![1]!, body = /SIGNED = new RegExp\(`([^`]*)`/.exec(src)![1]!.replaceAll('${NUM}', num).replaceAll('\\\\', '\\'), re = new RegExp(body, 'g');
  assert.ok(!/SIGNED\.(exec|test|lastIndex)/.test(src), '全域比對不能用 exec 或 test');
  const signs = (t: string) => [...t.matchAll(re)].map((m) => `${m[1] ? '紅' : '綠'}${m[0]}`);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(signs('公司現金 −4,514'), ['綠−4,514']); assert.deepEqual(signs('每小時多賺 355'), ['紅多賺 355']); assert.deepEqual(signs('忠誠度 −14～24'), ['綠−14～24']);
    assert.deepEqual(signs('罰款 −6,621、公司形象 −6、營收 +10%，8 小時'), ['綠−6,621', '綠−6', '紅+10%']); assert.deepEqual(signs('營收 3,021／時'), ['紅營收 3,021']); assert.deepEqual(signs('薪水 7 → 7.6／時，12 小時內'), []);
  }
});
