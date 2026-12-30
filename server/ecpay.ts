// 綠界全方位金流：檢查碼、付款表單、查詢訂單。規格：https://developers.ecpay.com.tw/2862/ 、/2878/、/2890/、/2902/
import { createHash, timingSafeEqual } from 'node:crypto';
import { HOUR } from '../shared/economy.ts';

export interface PayConfig { id: string; key: string; iv: string; stage: boolean; contact: string }
export type Fields = Record<string, string>;

/** 綠界公開給所有人測試用的商店，不是秘密：https://developers.ecpay.com.tw/2856/ */
const STAGE = { id: '3002607', key: 'pwFHCqoQZGmho4w6', iv: 'EkRm7iFT261dpevs' };

/** 讀環境變數。沒設定或設定不完整就不賣；why 說明原因，不會寫出密鑰。 */
export function payConfig(env: Record<string, string | undefined>, production: boolean): { pay: PayConfig | null; why: string } {
  const at = (k: string) => (env[k] ?? '').trim();
  if (at('ECPAY_STAGE') === 'true') return production ? { pay: null, why: '正式環境不能用測試商店' } : { pay: { ...STAGE, stage: true, contact: at('ECPAY_CONTACT') || 'test@example.com' }, why: '' };
  const pay = { id: at('ECPAY_MERCHANT_ID'), key: at('ECPAY_HASH_KEY'), iv: at('ECPAY_HASH_IV'), contact: at('ECPAY_CONTACT'), stage: false };
  if (!pay.id && !pay.key && !pay.iv) return { pay: null, why: '沒有設定' };
  if (!/^\d{5,10}$/.test(pay.id) || !/^[A-Za-z0-9]{8,64}$/.test(pay.key) || !/^[A-Za-z0-9]{8,64}$/.test(pay.iv)) return { pay: null, why: '特店編號、HashKey 或 HashIV 的格式不對' };
  if (pay.id === STAGE.id) return { pay: null, why: '這是測試商店的特店編號' };
  return pay.contact ? { pay, why: '' } : { pay: null, why: '沒有設定客服聯絡方式 ECPAY_CONTACT' };
}

/** 跟 .NET 的 URLEncode 一樣：空白是 +，~ 和 ' 要編碼，- _ . ! * ( ) 不編碼；最後整串轉小寫。 */
const encode = (s: string) => encodeURIComponent(s).replaceAll('%20', '+').replaceAll('~', '%7e').replaceAll("'", '%27').toLowerCase();
export function checkMac(f: Fields, { key, iv }: Pick<PayConfig, 'key' | 'iv'>) {
  const low = (k: string) => k.toLowerCase(), list = Object.keys(f).filter((k) => k !== 'CheckMacValue').sort((a, b) => (low(a) < low(b) ? -1 : low(a) > low(b) ? 1 : 0));
  return createHash('sha256').update(encode(`HashKey=${key}&${list.map((k) => `${k}=${f[k]}`).join('&')}&HashIV=${iv}`)).digest('hex').toUpperCase();
}
export function verified(f: Fields, cfg: PayConfig) {
  const a = Buffer.from(checkMac(f, cfg)), b = Buffer.from(f.CheckMacValue ?? '');
  return a.length === b.length && timingSafeEqual(a, b);
}

const host = (cfg: PayConfig) => `https://payment${cfg.stage ? '-stage' : ''}.ecpay.com.tw`;
/** 綠界要台北時間 yyyy/MM/dd HH:mm:ss。 */
const stamp = (t: number) => new Date(t + 8 * HOUR).toISOString().slice(0, 19).replaceAll('-', '/').replace('T', ' ');

/** 付款表單：由玩家的瀏覽器送到綠界。 */
export function checkout(cfg: PayConfig, o: { no: string; twd: number; gems: number; t: number; origin: string }): { url: string; fields: Fields } {
  const f: Fields = {
    MerchantID: cfg.id, MerchantTradeNo: o.no, MerchantTradeDate: stamp(o.t), PaymentType: 'aio', TotalAmount: String(o.twd),
    TradeDesc: '股得人生鑽石', ItemName: `鑽石${o.gems}顆`, ChoosePayment: 'ALL', IgnorePayment: 'BNPL', EncryptType: '1',
    ReturnURL: `${o.origin}/api/pay/notify`, ClientBackURL: `${o.origin}/?pay=${o.no}`,
  };
  return { url: `${host(cfg)}/Cashier/AioCheckOut/V5`, fields: { ...f, CheckMacValue: checkMac(f, cfg) } };
}

/** 直接問綠界這張訂單付了沒。回答的檢查碼不對就當作問不到。 */
export async function queryTrade(cfg: PayConfig, no: string, ask: typeof fetch = fetch): Promise<Fields> {
  const f: Fields = { MerchantID: cfg.id, MerchantTradeNo: no, TimeStamp: String(Math.floor(Date.now() / 1000)) };
  const r = await ask(`${host(cfg)}/Cashier/QueryTradeInfo/V5`, { method: 'POST', body: new URLSearchParams({ ...f, CheckMacValue: checkMac(f, cfg) }), signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`綠界回應 ${r.status}`);
  const text = await r.text(), plain: Fields = Object.fromEntries(text.split('&').map((x) => { const i = x.indexOf('='); return i < 0 ? [x, ''] : [x.slice(0, i), x.slice(i + 1)]; }));
  // 文件沒寫回應的內容有沒有編碼，兩種都試，檢查碼對了才算數
  const good = [plain, Object.fromEntries(new URLSearchParams(text))].find((x) => verified(x, cfg));
  if (!good || good.MerchantID !== cfg.id || good.MerchantTradeNo !== no) throw new Error('綠界的回應檢查碼不對');
  return good;
}
