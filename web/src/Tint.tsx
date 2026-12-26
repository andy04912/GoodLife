// 全遊戲的數字顏色只有一條規則：大於 0（增加、賺到）紅色，小於 0（減少、付出）綠色。
import type { ReactNode } from 'react';

const NUM = String.raw`\d[\d,.]*(?:[～~]\d[\d,.]*)?(?:%| ?萬| ?億)?`, SIGNED = new RegExp(`((?:[+＋]|多賺 ?|淨賺 ?|這筆賺 ?|營收 (?=\\d))${NUM})|((?:−|少賺 ?|倒賠 ?|這筆賠 ?)${NUM})`, 'g');
/** 文字裡第一個有正負的數字是正還是負；沒有就回傳空字串。 */
export function signOf(text: string): 'plus' | 'minus' | '' {
  const m = [...text.matchAll(SIGNED)][0]; // 不能用 exec：它會記住位置，下一次比對就從中間開始
  return !m ? '' : m[1] ? 'plus' : 'minus';
}
/** 把文字裡有正負的數字上色；其他字不變。 */
export function tint(text: string): ReactNode {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(SIGNED)) { if (m.index > at) out.push(text.slice(at, m.index)); out.push(<b key={m.index} className={m[1] ? 'plus' : 'minus'}>{m[0]}</b>); at = m.index + m[0].length; }
  return out.length ? <>{out}{text.slice(at)}</> : text;
}
export const Tint = ({ children }: { children: ReactNode }) => <>{typeof children === 'string' ? tint(children) : children}</>;
