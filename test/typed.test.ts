// 自己輸入數量：畫面怎麼整理數字，伺服器怎麼擋不合理的數字，以及送出時價格已經變了。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BONUS, bonusCost, bonusGain, calmNow } from '../shared/career.ts';
import { CFG, DAY, HOUR, maxBuy, personPay } from '../shared/economy.ts';
import { GOALS } from '../shared/goals.ts';
import { bonusAll, bonusPerson } from '../server/career.ts';
import { Game, GameError, makeRng, needSeen, type Company } from '../server/game.ts';
import * as money from '../server/money.ts';
import { coverShort, openShort } from '../server/short.ts';
import { cleanNumber, commas } from '../web/src/number.ts';

const throws = (fn: () => unknown, msg: RegExp) => assert.throws(fn, (e) => e instanceof GameError && msg.test(e.message));
const BAD = [0, -5, 1.5, NaN, Infinity, '10', null, 1e13, 2 ** 60];
function world() { const g = new Game(makeRng(1)); g.seed(Date.UTC(2026, 11, 23, 4), 2 * HOUR); g.meta.nextSwan = g.meta.nextCrisis = Infinity; return g; }
function player(g: Game, name = '甲', cash = 1e6) { const u = g.addUser(name); u.cash = cash; u.goals = GOALS.map((x) => x.id); return u; }
const npc = (g: Game) => g.active().find((c) => c.kind === 'npc')!;
const move = (c: Company, k: number) => { c.lp += Math.log(k); c.mean = c.lp; };
function boss(g: Game) {
  const u = player(g, '老闆', 5e6), c = g.found(u.id, '老闆公司', 'food');
  c.floors = 6; for (let i = 0; i < 20; i++) c.people.push({ id: c.nextPerson++, d: i % 3 ? 'sales' : 'rd' });
  g.recount(c); c.ema = g.steady(c); g.ipo(u.id, 0.4); c.listedAt -= 30 * DAY; c.dealAt = 0; c.nextTrouble = c.nextOffer = Infinity; u.cash = 1e9;
  return { u, c };
}

test('輸入框：千分位、全形、負號、小數、貼上的文字都整理成數字', () => {
  for (const [text, want] of [['1,234', '1234'], ['１２３４', '1234'], ['-50', '50'], ['1.5', '1'], ['12.', '12'], ['007', '7'], ['0', '0'], ['abc', ''], ['', ''], ['約 3,000 股', '3000'], ['12345678901234567', '1234567890123']] as const) assert.equal(cleanNumber(text), want, text);
  for (const [text, want] of [['12.345', '12.34'], ['１２．５', '12.5'], ['.5', '0.5'], ['1.2.3', '1.23'], ['3.', '3.']] as const) assert.equal(cleanNumber(text, 2), want, text);
  assert.deepEqual(['', '12', '1234', '1234567.891', '1000.'].map(commas), ['', '12', '1,234', '1,234,567.891', '1,000.']);
});
test('股數與金額：負數、小數、文字、太大的數字都不成交，錢和股票都不動', () => {
  const g = world(), u = player(g), c = npc(g), { u: b, c: mine } = boss(g), before = JSON.stringify([u.cash, u.shorts, b.cash, mine.founderShares, mine.treasury]);
  for (const bad of BAD) {
    for (const f of [() => g.trade(u.id, c.id, 'buy', bad), () => g.trade(u.id, c.id, 'sell', bad), () => openShort(g, u.id, c.id, bad), () => g.placeOrder(u.id, c.id, 'buy', bad, 10)]) throws(f, /股數要是 1 以上的整數/);
    throws(() => g.inject(b.id, bad), /金額要是 1 以上的整數/);
    for (const f of [() => money.buyBack(g, b.id, undefined, bad), () => money.cashOut(g, b.id, undefined, bad)]) throws(f, /股數要是 1 以上的整數|股份/);
  }
  assert.equal(JSON.stringify([u.cash, u.shorts, b.cash, mine.founderShares, mine.treasury]), before);
  g.trade(u.id, c.id, 'buy', 10); throws(() => g.trade(u.id, c.id, 'sell', 11), /可賣的只有 10 股/);
});
test('最多能買幾股：剛好買得起，多一股就不行，並且寫出現在最多幾股', () => {
  const g = world(), u = player(g, '乙', 5000), c = npc(g), max = maxBuy(u.cash, g.price(c), g.float(c), Math.floor(g.float(c) * CFG.holdCap), 0);
  assert.ok(max > 0); throws(() => g.trade(u.id, c.id, 'buy', max + 1), new RegExp(`現金不夠，照現在的股價最多買 ${max.toLocaleString('zh-TW')} 股`));
  g.trade(u.id, c.id, 'buy', max); assert.ok(u.cash >= 0);
});
test('送出時價格往不利的方向變了超過 2% 就先不成交；變好或沒帶價格照常', () => {
  needSeen(102, 100, 'up'); needSeen(50, 100, 'up'); needSeen(98, 100, 'down'); needSeen(200, 100, 'down'); needSeen(999, undefined, 'up');
  throws(() => needSeen(102.1, 100, 'up'), /價格剛剛變成 102\.10/); throws(() => needSeen(97.9, 100, 'down'), /價格剛剛變成/); throws(() => needSeen(100.3, 100, 'up', 0.002), /價格剛剛變成/);
  for (const bad of [0, -1, NaN, '100', null]) throws(() => needSeen(100, bad, 'up'), /價格不對/);
  const g = world(), u = player(g), c = npc(g), p = g.price(c); move(c, 1.05);
  throws(() => g.trade(u.id, c.id, 'buy', 10, p), /價格剛剛變成/); g.trade(u.id, c.id, 'buy', 10, g.price(c));
  g.trade(u.id, c.id, 'sell', 10, p); // 漲了再賣是好事
  const q = g.price(c); move(c, 0.95); throws(() => openShort(g, u.id, c.id, 10, q), /價格剛剛變成/); openShort(g, u.id, c.id, 10, g.price(c));
  const r = g.price(c); move(c, 1.05); throws(() => coverShort(g, u.id, c.id, 10, r), /價格剛剛變成/); coverShort(g, u.id, c.id, 10, g.price(c));
});
test('買回與套現用股數：剛好是輸入的股數；超過、太少、價格變了都不行', () => {
  const g = world(), { u, c } = boss(g), { least, most, price } = money.backRoom(g, c), own = c.founderShares;
  throws(() => money.buyBack(g, u.id, undefined, least - 1), /一次最少買回/); throws(() => money.buyBack(g, u.id, undefined, most + 1), /現在最多只能再買回/);
  throws(() => money.buyBack(g, u.id, undefined, least, price * 0.9), /價格剛剛變成/);
  const r = money.buyBack(g, u.id, undefined, least + 7, price); assert.equal(r.qty, least + 7); assert.equal(c.founderShares, own + least + 7);
  const room = money.cashRoom(c), at = money.ownerPrice(g, c);
  throws(() => money.cashOut(g, u.id, undefined, room.least - 1), /一次可以賣/); throws(() => money.cashOut(g, u.id, undefined, Math.floor(c.shares * 0.2) + 1), /一次可以賣/);
  throws(() => money.cashOut(g, u.id, undefined, room.least, at * 1.1), /價格剛剛變成/);
  const had = c.founderShares; money.cashOut(g, u.id, undefined, room.least + 3, at); assert.equal(had - c.founderShares, room.least + 3);
  for (let i = 0; i < 20 && money.cashRoom(c).most >= money.cashRoom(c).least; i++) money.cashOut(g, u.id, undefined, money.cashRoom(c).most);
  assert.ok(c.founderShares / c.shares >= CFG.founderFloor);
});
test('獎金用金額：付的就是輸入的錢；挑奇怪的小金額一直發，不會比整數百分比划算', () => {
  const g = world(), { u, c } = boss(g), hour = 123.4, day = hour * BONUS.hours;
  for (const want of [30, 777, 1234, 2961]) assert.equal(bonusCost(hour, (want / day) * 100), want);
  for (const full of [10, 20]) for (let p = 1; p < 100; p += 0.037) assert.ok(bonusGain(full, p, 0) <= Math.max(bonusGain(full, Math.floor(p), 0), (full * p) / 100 + 1e-6));
  c.treasury = 1e6; const had = c.treasury, r = bonusAll(g, u.id, 33.3); assert.ok(r.cost > 0 && c.treasury === had - r.cost); throws(() => bonusAll(g, u.id, 100.01), /1～100%/);
});
test('再發一次獎金：畫面算的最少金額，伺服器一定收；少一塊就不收', () => {
  const g = world(), { u, c } = boss(g), p = c.people[0]!, hour = personPay(c, p.d) + (p.up ?? 0), day = hour * BONUS.hours;
  c.treasury = 1e7; bonusPerson(g, u.id, p.id, (Math.ceil(day * 0.604) / day) * 100);
  const floor = (calmNow(p.bonus, g.meta.now) / BONUS.one.calm) * 100, least = Math.ceil((day * floor) / 100 - 1e-6);
  throws(() => bonusPerson(g, u.id, p.id, ((least - 1) / day) * 100), /上次的獎金還有效/); bonusPerson(g, u.id, p.id, Math.max(floor, (least / day) * 100));
});
test('外面剩的股票剛好在界線上：不能買就寫原因，能買就一定買得到最少股數', () => {
  const g = world(), { u, c } = boss(g);
  for (let float = 90; float < 140; float++) { c.shares = 1001; c.founderShares = 1001 - float; const r = money.backRoom(g, c); assert.ok(r.stop || r.most >= r.least, `${float}`); }
  c.founderShares = 1001 - 200; assert.equal(money.buyBack(g, u.id, 0.05).qty, 50, '舊畫面送百分比照樣可以');
});
