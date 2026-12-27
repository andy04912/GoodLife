// 全遊戲的數字顏色只有一條規則：大於 0 紅色，小於 0 綠色，0 不上色。
// 例外：股價與指數照看盤的習慣，看今天漲跌（class 用 quote 加上 up／down／flat），不看數字本身的正負。
// 這裡接在 React 產生元素的地方，所有頁面的文字都會經過，新頁面不用另外處理。
import { Fragment, jsx } from 'react/jsx-runtime';

export interface Piece { text: string; tone: 'plus' | 'minus' | null }
const TOKEN = /(\d{1,2}:\d{2}(?::\d{2})?|\d{1,4}\/\d{1,2}(?:\/\d{1,2})?)|([−+＋±-]?)(\d[\d,]*(?:\.\d+)?)([～~]\d[\d,]*(?:\.\d+)?)?(%| ?[萬億])?/g;
/** 把文字切成一段一段，標出每個數字是正還是負。時鐘（14:05）與日期（12/27）不算數字。 */
export function split(text: string): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  const plain = (to: number) => { if (to > at) out.push({ text: text.slice(at, to), tone: null }); };
  for (const m of text.matchAll(TOKEN)) {
    const [all, clock, sign, num] = m, before = text.slice(0, m.index);
    if (clock || /[A-Za-z_.]$/.test(before)) continue; // 英文字後面的數字是名字的一部分
    if (Number(num!.replaceAll(',', '')) === 0 || sign === '±') continue;
    if (!sign && /(股價|成交價|均價|現價|單價|市價|指數)[ 約]*(?:[\d,.]+ → )?$/.test(before)) continue; // 價格本身沒有正負
    const dash = sign === '-' && /[\d\w）)]$/.test(before), start = dash ? m.index + 1 : m.index; // 兩個數字中間的 - 是連字號
    plain(start);
    out.push({ text: dash ? all.slice(1) : all, tone: sign === '−' || (sign === '-' && !dash) || /(少賺|倒賠|賠|虧) ?$/.test(before) ? 'minus' : 'plus' });
    at = m.index + all.length;
  }
  plain(text.length);
  return out;
}
/** 文字裡第一個數字是正還是負；沒有就回傳 null。 */
export const signOf = (text: string) => split(text).find((x) => x.tone)?.tone ?? null;

const SKIP = new Set(['text', 'tspan', 'title', 'desc', 'option', 'textarea', 'style', 'script', 'n-t', 'n-p', 'n-m']);
const isText = (x: unknown): x is string | number => typeof x === 'string' || typeof x === 'number', gone = (x: unknown) => x === null || x === undefined || typeof x === 'boolean';
function colored(text: string) {
  const list = split(text);
  if (!list.some((x) => x.tone)) return null;
  // 用自訂標籤，才不會被既有的 span、b 樣式影響；整段包成一個，彈性排版時仍是同一格
  return jsx('n-t' as 'span', { children: list.map((x, i) => (x.tone ? jsx((x.tone === 'plus' ? 'n-p' : 'n-m') as 'span', { children: x.text }, i) : x.text)) });
}
/** 換掉子節點裡的數字；沒有需要換的就回傳 undefined。陣列長度與位置不變，React 才不會把旁邊的元素重做。 */
export function paint(type: unknown, props: { children?: unknown }): { children: unknown } | undefined {
  if ((typeof type !== 'string' && type !== Fragment) || SKIP.has(type as string)) return;
  const c = props.children;
  if (isText(c)) { const x = /\d/.test(String(c)) ? colored(String(c)) : null; return x ? { children: x } : undefined; }
  if (!Array.isArray(c) || !c.some((x) => isText(x) && /\d/.test(String(x)))) return;
  const out: unknown[] = [...c];
  let changed = false;
  for (let i = 0; i < c.length;) {
    if (!isText(c[i])) { i++; continue; }
    let j = i, text = ''; // 「−」和後面的數字常常是兩段，要接起來看
    while (j < c.length && (isText(c[j]) || gone(c[j]))) { if (isText(c[j])) text += c[j]; j++; }
    const x = /\d/.test(text) ? colored(text) : null;
    if (x) { out[i] = x; for (let k = i + 1; k < j; k++) out[k] = null; changed = true; }
    i = j;
  }
  return changed ? { children: out } : undefined;
}
