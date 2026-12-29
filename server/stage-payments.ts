// Public ECPay sandbox only. Never use with live accounts or data.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Store } from './store.ts';
import { GameError } from './game.ts';

import { active, bundles, memberOffer, tiers, type Offer, type Overview } from '../shared/commerce.ts';
import { dayIndex } from '../shared/economy.ts';
import { need, type Game } from './game.ts';
import type { Statement } from './db.ts';
const ttl = 15 * 60_000;
const merchant = '3002607';
type Fields = Record<string, string>;

export function stageMac(fields: Fields) {
  const pairs = Object.keys(fields).filter(k => k !== 'CheckMacValue')
    .sort((a,b) => a.toLowerCase().localeCompare(b.toLowerCase(), 'en'))
    .map(k => k + '=' + fields[k]).join('&');
  const raw = 'HashKey=pwFHCqoQZGmho4w6&' + pairs + '&HashIV=EkRm7iFT261dpevs';
  const encoded = encodeURIComponent(raw).replace(/%20/g, '+').replace(/'/g, '%27').replace(/~/g, '%7e');
  return createHash('sha256').update(encoded.toLowerCase()).digest('hex').toUpperCase();
}

function rejectPayment(): never { throw new GameError('測試付款資料不符', 400); }

export function stagePayments(store: Store, production: boolean, game: Game,
  act: (uid: number, fn: () => unknown, extra?: Statement[]) => Promise<unknown>) {
  const origin = process.env.ECPAY_STAGE_ORIGIN ?? '';
  const enabled = !production && process.env.NODE_ENV !== 'production' &&
    process.env.ECPAY_STAGE === '1' && /^https:\/\/[a-z0-9.-]+$/.test(origin);
  async function check() {
    if (!enabled || (await store.db.query('SELECT current_database() AS db'))[0]?.db !== 'goodlife_ecpay_test')
      throw new GameError('僅限獨立測試資料庫', 403);
  }

  let tail = Promise.resolve();
  function serial<T>(work: () => Promise<T>) {
    const task = tail.then(work);
    tail = task.then(() => {}, () => {});
    return task;
  }
  async function overview(uid: number): Promise<Overview | null> {
    if (!enabled) return null;
    await check();
    const rows = await store.db.query('SELECT id, name, price, gems, created, trade FROM sandbox_orders WHERE user_id=$1 ORDER BY created DESC LIMIT 10',[uid]);
    const bought = new Set((await store.db.query('SELECT DISTINCT sku FROM sandbox_orders WHERE user_id=$1 AND trade IS NOT NULL',[uid])).map(r => r.sku));
    const offers: Offer[] = bundles.map(p => {
      const sku = 'g' + p.price, first = !bought.has(sku);
      return { sku, first, price:p.price, name:p.price * 2 + ' 鑽儲值包', gems:p.gems * (first ? 2 : 1), action:first ? '首儲雙倍' : '一般儲值' };
    });
    const u = game.user(uid), now = game.meta.now;
    if (u.passUntil <= now) for (const tier of ['gold','platinum'] as const) {
      const o = memberOffer(u.member, tier, now);
      if (o) offers.push({ sku:tier, first:false, name:tiers[tier].name, gems:0, action:o.action, price:o.price });
    }
    return { offers, founder:!!u.founder, paid:u.paidGems ?? 0, member:active(u.member,now),
      claimed:u.memberClaim === dayIndex(now),
      orders:rows.map(r => ({ id:r.id, name:r.name, price:r.price, gems:r.gems,
        state:r.trade ? 'paid' : Date.now()-r.created >= ttl ? 'expired' : 'pending' })) };
  }
  async function claim(uid: number) {
    await check();
    return act(uid, () => {
      const u = game.user(uid), now = game.meta.now, member = active(u.member,now);
      need(member && u.memberClaim !== dayIndex(now), '目前無可領取的會員獎勵');
      u.memberClaim = dayIndex(now);
      game.addGems(u,tiers[member.tier].daily,'董事每日領取');
      game.onUserChange(uid);
    });
  }
  async function checkout(uid: number, input: Partial<Offer>) {
    return serial(async () => {
      const info = await overview(uid);
      need(info, '測試商店未開放');
      const pack = info.offers.find(p => p.sku === input.sku);
      need(pack && input.price === pack.price && input.gems === pack.gems && input.action === pack.action, '方案已變更，請重新整理');
      need(!info.orders.some(o => o.state === 'pending'), '尚有測試訂單，請完成付款或等 15 分鐘後重試');
      const id = 'GL' + randomBytes(9).toString('hex');
      await store.db.query('INSERT INTO sandbox_orders (id,user_id,sku,name,price,gems,created) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [id,uid,pack.sku,pack.name,pack.price,pack.gems,Date.now()]);
      const fields: Fields = {
        MerchantID: merchant, MerchantTradeNo: id, PaymentType: 'aio', ChoosePayment: 'Credit',
        MerchantTradeDate: new Date(Date.now()+28800000).toISOString().slice(0,19).replace(/-/g,'/').replace('T',' '),
        TotalAmount: String(pack.price), TradeDesc: 'GoodLifeStage', ItemName: 'GoodLife Test ' + pack.sku,
        ReturnURL: origin + '/api/ecpay/notify', ClientBackURL: origin + '/', EncryptType: '1'
      };
      return { fields: { ...fields, CheckMacValue: stageMac(fields) } };
    });
  }

  async function notify(req: IncomingMessage) {
    await check();
    if (req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') rejectPayment();
    let body = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 16384) rejectPayment();
    }
    const f: Fields = Object.create(null);
    for (const [key,value] of new URLSearchParams(body)) {
      if (!/^[a-zA-Z0-9_]+$/.test(key) || Object.hasOwn(f,key)) rejectPayment();
      f[key] = value;
    }
    const mac = f.CheckMacValue ?? '', id = f.MerchantTradeNo ?? '', trade = f.TradeNo ?? '';
    if (!/^[A-F0-9]{64}$/.test(mac) || !timingSafeEqual(Buffer.from(mac), Buffer.from(stageMac(f))) ||
      f.MerchantID !== merchant || !/^GL[a-f0-9]{18}$/.test(id)) rejectPayment();
    if (f.SimulatePaid === '1' || f.RtnCode !== '1') return;
    if (f.SimulatePaid !== '0' || !/^\d{1,20}$/.test(trade) || !f.PaymentType?.startsWith('Credit')) rejectPayment();
    await serial(async () => {
      const row = (await store.db.query('SELECT * FROM sandbox_orders WHERE id=$1',[id]))[0];
      if (!row || String(row.price) !== f.TradeAmt) return rejectPayment();
      if (row.trade === trade) return;
      if (row.trade || Date.now()-row.created >= ttl ||
        (await store.db.query('SELECT id FROM sandbox_orders WHERE trade=$1',[trade])).length) rejectPayment();
      const uid = Number(row.user_id);
      await act(uid, () => {
        const u = game.user(uid), now = game.meta.now;
        if (row.sku === 'gold' || row.sku === 'platinum') {
          const offer = memberOffer(u.member,row.sku,now);
          need(offer && u.passUntil <= now, '會員狀態已變更');
          u.member = offer.next;
          game.dirty.users.add(uid);
        } else {
          game.addGems(u,row.gems,'測試儲值 ' + id,row.price * 2);
          u.founder = true;
        }
        game.onUserChange(uid);
      }, [{ sql:'UPDATE sandbox_orders SET trade=$1, paid_at=$2 WHERE id=$3 AND trade IS NULL', params:[trade,Date.now(),id] }]);
    });
  }
  return { enabled, checkout, notify, overview, claim };
}
