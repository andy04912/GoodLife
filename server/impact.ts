// 消息當下造成的影響：發布時就寫成句子存進消息裡，之後不會跟著股價變。
// 只寫已經公開的事：傳聞不寫（寫了等於說出真假），財務危機只寫固定的範圍，買來的新聞不寫營收（寫了會看出是買的）。
import type { Impact } from '../shared/api.ts';
import { signedPct } from '../shared/economy.ts';
import type { Company } from './game.ts';

const pct = (x: number) => signedPct(Math.abs(x) < 0.01 ? x : Math.round(x * 100) / 100);
interface More { of?: Company; hours?: number; about?: boolean } // of：寫出是哪一家；about：還沒發生完，寫「約」
const line = (what: string, x: number, { of, hours, about }: More): Impact => ({ text: `${of ? `「${of.name}」` : ''}${what}${about ? '約' : ''} ${pct(x)}${hours ? `，${hours} 小時` : ''}`, tone: x > 0 ? 'up' : 'down', ...(of && { companyId: of.id }) });

/** 股價；x 是比例，程式裡用對數記的先經過 grow。 */
export const onPrice = (x: number, more: More = {}) => line('股價', x, more);
export const onSales = (x: number, more: More = {}) => line('營收', x, more);
export const onProfit = (x: number) => line('獲利', x, { about: true });
export const onMarket = (x: number) => line('大盤', x, { about: true });
export const onIndustry = (name: string, x: number) => line(`${name}業營收`, x, { about: true });
/** 對數變動換成比例。 */
export const grow = (log: number) => Math.expm1(log);
/** 結果還不能說時，寫這類事件固定的範圍。a、b 是對數。 */
export const priceBetween = (a: number, b: number): Impact => ({ text: `股價約 ${pct(grow(a)).slice(0, -1)}～${pct(grow(b)).slice(1)}`, tone: a > 0 ? 'up' : 'down' });
