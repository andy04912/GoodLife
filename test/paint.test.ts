// 數字顏色只有一條規則：大於 0 紅、小於 0 綠、0 不上色；而且所有頁面的文字都會經過。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Fragment, jsx, jsxs } from '../web/src/jsx/jsx-runtime.ts';
import { signOf, split } from '../web/src/jsx/paint.ts';

const see = (t: string) => split(t).filter((x) => x.tone).map((x) => `${x.tone === 'plus' ? '紅' : '綠'}${x.text}`);
/** 把元素攤平成「文字＋顏色」，看玩家實際會看到什麼。 */
const flat = (x: any): string[] => (x === null || x === undefined || typeof x === 'boolean' ? [] : Array.isArray(x) ? x.flatMap(flat) : typeof x === 'object' ? (x.type === 'n-p' ? [`紅${x.props.children}`] : x.type === 'n-m' ? [`綠${x.props.children}`] : flat(x.props.children)) : [String(x)]);

test('正數紅、負數綠、零不上色；使用者截圖裡的每個數字都對', () => {
  assert.deepEqual(see('46% 成功'), ['紅46%']); assert.deepEqual(see('賭一把・成功率 71%'), ['紅71%']); assert.deepEqual(see('121,244'), ['紅121,244']); assert.deepEqual(see('1.1 萬'), ['紅1.1 萬']); assert.deepEqual(see('−5,055'), ['綠−5,055']); assert.deepEqual(see('剩 1 小時 18 分'), ['紅1', '紅18']);
  assert.deepEqual(see('罰款 −960、公司形象 −6、自家股價 −3%'), ['綠−960', '綠−6', '綠−3%']); assert.deepEqual(see('+13,680'), ['紅+13,680']); assert.deepEqual(see('0'), []); assert.deepEqual(see('0.00%'), []); assert.deepEqual(see('忠誠度 −14～24'), ['綠−14～24']); assert.deepEqual(see('-6.1%'), ['綠-6.1%']);
  assert.deepEqual(see('薪水 9 → 14，每小時少賺 29'), ['紅9', '紅14', '綠29']); assert.deepEqual(see('18／24 人・4 層樓'), ['紅18', '紅24', '紅4']); assert.deepEqual(see('限時加成最多 ±40%'), []);
  assert.deepEqual(see('今天 14:05，12/27 開盤'), [], '時鐘和日期不是數量'); assert.deepEqual(see('v2 與 SSR3'), [], '英文名字裡的數字不算'); assert.deepEqual(see('買進 20 股，成交價 97.62'), ['紅20'], '股價本身沒有正負'); assert.deepEqual(see('自家股價 −3%'), ['綠−3%']); assert.deepEqual(see('自家股價 81.34 → 88.05（+8.2%）'), ['紅+8.2%']); assert.equal(signOf('公司現金 −4,514'), 'minus'); assert.equal(signOf('沒有數字'), null);
});

test('接在 React 產生元素的地方：分段的負號、條件式、片段都對；元素位置不變', () => {
  assert.deepEqual(flat(jsxs('dd', { children: ['−', '274'] })), ['綠−274'], '負號和數字是兩段文字'); assert.deepEqual(flat(jsxs('b', { children: ['+', 1234] })), ['紅+1234']); assert.deepEqual(flat(jsx('strong', { children: 5 })), ['紅5']); assert.deepEqual(flat(jsx(Fragment, { children: '6,093' })), ['紅6,093']);
  assert.deepEqual(flat(jsxs('p', { children: ['剩 ', false, '3', null, ' 個座位'] })), ['剩 ', '紅3', ' 個座位']);
  const btn = jsx('button', { children: '按' }), row = jsxs('div', { children: ['有 ', '8', ' 個', btn, '共 ', '2'] }) as any; assert.equal(row.props.children.length, 6); assert.equal(row.props.children[3], btn, '旁邊的元素留在原位，不會被重做'); assert.deepEqual(flat(row), ['有 ', '紅8', ' 個', '按', '共 ', '紅2']);
  const same = { children: ['沒有數字', btn] }; assert.equal((jsxs('div', same) as any).props, same, '沒有數字就不動'); assert.deepEqual(flat(jsx('option', { children: '全部（25）' })), ['全部（25）'], '下拉選單裡不能放標籤');
  const C = (p: { children: unknown }) => p.children as null; assert.equal((jsx(C, { children: '5 樓' }) as any).props.children, '5 樓', '元件的參數不動，等真的畫出來才上色');
});
