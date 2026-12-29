// 數字顏色：只有「增加或減少」才上色——對玩家有利紅色，不利綠色；股價照台股，漲紅跌綠。
// 數字前面有正負號，或寫著多賺、少賺、賺、賠，才算增減；其他數字（餘額、薪水、人數、時間）維持原本的顏色。
// 平常變多有利、變少不利。費用、薪水、加蓋時間相反：漲了不利，打折（−37%）有利；但「薪水 −14」是付出去的錢，還是不利。疲勞也是變多不利。
// 對手的損失（檢舉、買壞消息、挑撥）對你有利，由那一條標 foe。不及格的分數由各頁加 fail 這個 class，和不利同色。
// 這裡接在 React 產生元素的地方，所有頁面的文字都會經過，新頁面不用另外處理。
import type { ReactNode } from 'react';
import { Fragment, jsx } from 'react/jsx-runtime';

/** tone：plus 有利（紅），minus 不利（綠）；up：數字本身是增加還是減少。 */
export interface Piece { text: string; tone: 'plus' | 'minus' | null; up?: boolean }
/** label：數字和名稱分開放時，名稱寫在這裡；foe：這是對手身上發生的事。 */
export interface Hint { label?: string; foe?: boolean }
const PRICE = /股價[^，、。；（]*$/, COST = /((?<![消免])費用?|薪水|支出|罰款|利息|欠款|要還的錢|加蓋|加蓋時間) ?$/, WEAR = /(疲勞|離職的機率) ?$/;
/** 這個增減對玩家有沒有利。before：數字前面的字。 */
function good(before: string, up: boolean, percent: boolean, foe?: boolean) {
  if (PRICE.test(before)) return up;
  const flip = WEAR.test(before) || (COST.test(before) && (up || percent));
  return (up !== flip) !== Boolean(foe);
}
const TOKEN = /(\d{1,2}:\d{2}(?::\d{2})?|\d{1,4}\/\d{1,2}(?:\/\d{1,2})?)|([−+＋±-]?)(\d[\d,]*(?:\.\d+)?)([～~]\d[\d,]*(?:\.\d+)?)?(%| ?[萬億])?/g;
/** 把文字切成一段一段，標出哪些數字對玩家有利、哪些不利。時鐘（14:05）與日期（12/27）不算數字。 */
export function split(text: string, { label = '', foe }: Hint = {}): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  const plain = (to: number) => { if (to > at) out.push({ text: text.slice(at, to), tone: null }); };
  for (const m of text.matchAll(TOKEN)) {
    const [all, clock, sign, num, , unit] = m, before = text.slice(0, m.index);
    if (clock || /[A-Za-z_.]$/.test(before)) continue; // 英文字後面的數字是名字的一部分
    if (Number(num!.replaceAll(',', '')) === 0 || sign === '±') continue;
    const dash = sign === '-' && /[\d\w）)]$/.test(before), lost = /(少賺|倒賠|賠) ?$/.test(before), won = /(多賺|賺) ?$/.test(before); // 兩個數字中間的 - 是連字號
    if ((!sign || dash) && !lost && !won) continue;
    const start = dash ? m.index + 1 : m.index;
    plain(start);
    const up = !(sign === '−' || (sign === '-' && !dash) || lost);
    out.push({ text: dash ? all.slice(1) : all, tone: good(`${label} ${before}`, up, unit === '%', foe) ? 'plus' : 'minus', up });
    at = m.index + all.length;
  }
  plain(text.length);
  return out;
}
/** 文字裡的第一個增減；沒有就回傳 null。 */
export const signOf = (text: string, hint?: Hint) => split(text, hint).find((x) => x.tone) ?? null;

const SKIP = new Set(['text', 'tspan', 'title', 'desc', 'option', 'textarea', 'style', 'script', 'n-t', 'n-p', 'n-m']);
const isText = (x: unknown): x is string | number => typeof x === 'string' || typeof x === 'number', gone = (x: unknown) => x === null || x === undefined || typeof x === 'boolean';
function colored(text: string, hint?: Hint) {
  const list = split(text, hint);
  if (!list.some((x) => x.tone)) return null;
  // 用自訂標籤，才不會被既有的 span、b 樣式影響；整段包成一個，彈性排版時仍是同一格
  return jsx('n-t' as 'span', { children: list.map((x, i) => (x.tone ? jsx((x.tone === 'plus' ? 'n-p' : 'n-m') as 'span', { children: x.text }, i) : x.text)) });
}
/** 光看文字判斷不出來時，各頁用這個補上名稱或 foe；不是文字就原樣放回去。 */
export const tint = (x: ReactNode, hint: Hint): ReactNode => (typeof x === 'string' ? colored(x, hint) ?? x : x);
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
