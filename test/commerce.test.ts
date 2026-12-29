import test from 'node:test';
import assert from 'node:assert/strict';
import { active, bundles, memberOffer, splitSpend, term } from '../shared/commerce.ts';
import { stageMac } from '../server/stage-payments.ts';

test('首儲含贈送雙倍，先扣免費鑽', () => {
  assert.deepEqual(bundles.map(p => p.gems * 2),[120,380,660,1380,2880,5200]);
  assert.equal(splitSpend(300,200,160),60);
  assert.equal(splitSpend(300,200,100),0);
  assert.equal(splitSpend(300,200,300),200);
});
test('黃金剩半期，折抵 50 元後立即升級', () => {
  const offer = memberOffer({ tier:'gold', until:term/2 },'platinum',0);
  assert.equal(offer?.price,149);
  assert.deepEqual(offer?.next,{ tier:'platinum', until:term });
  assert.equal(memberOffer({ tier:'gold', until:term+1 },'platinum',0),undefined);
});
test('同級續期，降級銜接，不重複排程', () => {
  const m = { tier:'platinum', until:term } as const;
  assert.equal(memberOffer(m,'platinum',123)?.next.until,2*term);
  const next = memberOffer(m,'gold',123)?.next;
  assert.equal(active(next,term-1)?.tier,'platinum');
  assert.equal(memberOffer(next,'gold',234),undefined);
  assert.equal(active(next,term)?.tier,'gold');
  assert.equal(active(next,2*term),undefined);
});
test('綠界官方付款結果範例', () => {
  const fields = Object.fromEntries(new URLSearchParams('CustomField1=&CustomField2=&CustomField3=&CustomField4=&MerchantID=3002607&MerchantTradeNo=D9RMXNrihUYM&PaymentDate=2024/12/31 12:26:09&PaymentType=Credit_CreditCard&PaymentTypeChargeFee=10&RtnCode=1&RtnMsg=交易成功&SimulatePaid=0&StoreID=&TradeAmt=402&TradeDate=2024/12/31 12:25:43&TradeNo=2412311225437371'));
  assert.equal(stageMac(fields),'85D927637935683EA756CDEF76498FEB9F5D098A7A1AC4F0CB3B3609A9D4116A');
});
