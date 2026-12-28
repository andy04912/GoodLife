// 數字顏色：只有增減才上色，對玩家有利紅、不利綠；而且所有頁面的文字都會經過。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Fragment, jsx, jsxs } from '../web/src/jsx/jsx-runtime.ts';
import { signOf, split, tint, type Hint } from '../web/src/jsx/paint.ts';

const see = (t: string, hint?: Hint) => split(t, hint).filter((x) => x.tone).map((x) => `${x.tone === 'plus' ? '紅' : '綠'}${x.text}`);
/** 把元素攤平成「文字＋顏色」，看玩家實際會看到什麼。 */
const flat = (x: any): string[] => (x === null || x === undefined || typeof x === 'boolean' ? [] : Array.isArray(x) ? x.flatMap(flat) : typeof x === 'object' ? (x.type === 'n-p' ? [`紅${x.props.children}`] : x.type === 'n-m' ? [`綠${x.props.children}`] : flat(x.props.children)) : [String(x)]);

test('只有增加和減少才上色，其他數字維持原本的顏色', () => {
  assert.deepEqual(see('+13,680'), ['紅+13,680']); assert.deepEqual(see('−5,055'), ['綠−5,055']); assert.deepEqual(see('罰款 −960、公司形象 −6、自家股價 −3%'), ['綠−960', '綠−6', '綠−3%']); assert.deepEqual(see('每小時多賺 355'), ['紅355']); assert.deepEqual(see('這筆賠 29'), ['綠29']); assert.deepEqual(see('忠誠度 −14～24'), ['綠−14～24']); assert.deepEqual(see('-6.1%'), ['綠-6.1%']); assert.deepEqual(see('自家股價 81.34 → 88.05（+8.2%）'), ['紅+8.2%']);
  for (const t of ['46% 成功', '121,244', '1.1 萬', '剩 1 小時 18 分', '18／24 人・4 層樓', '薪水 9 → 14', '買進 20 股，成交價 97.62', '0', '+0', '限時加成最多 ±40%', '今天 14:05，12/27 開盤', '10-20', 'v2 與 SSR3']) assert.deepEqual(see(t), [], t);
  assert.equal(signOf('公司現金 −4,514')?.tone, 'minus'); assert.equal(signOf('剩 8 小時'), null);
});

test('顏色看對玩家有沒有利，不看是增加還是減少', () => {
  for (const [t, want] of [['招募費用 −37%', '紅−37%'], ['部門升級費用 −12%', '紅−12%'], ['升級費 −12%', '紅−12%'], ['加蓋時間 −20%', '紅−20%'], ['加蓋 −20%', '紅−20%'], ['薪水支出 −10%', '紅−10%'], ['薪水 −10%', '紅−10%'], ['員工疲勞 −8', '紅−8']] as const) assert.deepEqual(see(t), [want], '省到');
  for (const [t, want] of [['每小時薪水 −14', '綠−14'], ['罰款 −960', '綠−960'], ['手續費 −20', '綠−20'], ['薪水支出 +10%', '綠+10%'], ['員工疲勞 +12', '綠+12'], ['公司形象 −6', '綠−6'], ['忠誠度 −14～24', '綠−14～24'], ['員工 −1', '綠−1']] as const) assert.deepEqual(see(t), [want], '付出或變差');
  assert.deepEqual(see('薪水每小時 9，忠誠 +4'), ['紅+4'], '只看數字前面緊接的名稱'); assert.deepEqual(see('消費 +6%'), ['紅+6%']);
  assert.deepEqual(see('+3／時', { label: '留人時加的薪水' }), ['綠+3'], '名稱和數字分開放'); assert.deepEqual(flat(tint('−37%', { label: '招募費用' })), ['紅−37%']); assert.equal(tint('沒有數字', { label: '薪水' }), '沒有數字');
  const down = signOf('招募費用 −37%')!; assert.equal(down.tone, 'plus'); assert.equal(down.up, false, '圖示還是減號');
});

test('對手的損失對你有利；股價永遠漲紅跌綠', () => {
  assert.deepEqual(see('它的營收 −10% 12 小時、股價約 −6%', { foe: true }), ['紅−10%', '綠−6%']); assert.deepEqual(see('忠誠度 −14～24', { foe: true }), ['紅−14～24']);
  assert.deepEqual(see('自家股價 −3%'), ['綠−3%']); assert.deepEqual(see('「大寶」股價約 +4.0～6.0%，撐一天，營收 +5% 半天'), ['紅+4.0～6.0%', '紅+5%']);
});

test('接在 React 產生元素的地方：分段的負號、條件式、片段都對；元素位置不變', () => {
  assert.deepEqual(flat(jsxs('dd', { children: ['−', '274'] })), ['綠−274'], '負號和數字是兩段文字'); assert.deepEqual(flat(jsxs('b', { children: ['+', 1234] })), ['紅+1234']); assert.deepEqual(flat(jsx('strong', { children: 5 })), ['5']); assert.deepEqual(flat(jsx(Fragment, { children: '+6,093' })), ['紅+6,093']);
  assert.deepEqual(flat(jsxs('p', { children: ['空座位 +', false, '3', null, ' 個'] })), ['空座位 ', '紅+3', ' 個']);
  const btn = jsx('button', { children: '按' }), row = jsxs('div', { children: ['有 +', '8', ' 個', btn, '共 −', '2'] }) as any; assert.equal(row.props.children.length, 6); assert.equal(row.props.children[3], btn, '旁邊的元素留在原位，不會被重做'); assert.deepEqual(flat(row), ['有 ', '紅+8', ' 個', '按', '共 ', '綠−2']);
  const same = { children: ['沒有數字', btn] }; assert.equal((jsxs('div', same) as any).props, same, '沒有數字就不動'); assert.deepEqual(flat(jsx('option', { children: '全部 +25' })), ['全部 +25'], '下拉選單裡不能放標籤');
  const C = (p: { children: unknown }) => p.children as null; assert.equal((jsx(C, { children: '+5' }) as any).props.children, '+5', '元件的參數不動，等真的畫出來才上色');
});
