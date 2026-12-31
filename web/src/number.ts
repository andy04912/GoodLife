// 輸入框裡的數字：整理玩家打的字、加千分位。畫面在 NumField.tsx。
const DIGITS = 13; // 再長就超過數字能精準表示的範圍
/** 只留數字；decimals 是小數最多幾位，0 就只要整數部分（貼上 1.5 會變成 1，不會變成 15）。 */
export function cleanNumber(text: string, decimals = 0) {
  const [head = '', ...rest] = text.normalize('NFKC').replace(/[^\d.]/g, '').split('.'), whole = head.replace(/^0+(?=\d)/, '').slice(0, DIGITS);
  return decimals && rest.length ? `${whole || '0'}.${rest.join('').slice(0, decimals)}` : whole;
}
/** 整數部分加千分位；小數不動。 */
export const commas = (raw: string) => raw.replace(/^\d+/, (x) => x.replace(/\B(?=(\d{3})+$)/g, ','));
