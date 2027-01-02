// 對抗玩法：人才挖角、銀行、買賣公司、經營權、媒體、政府、結盟、鑽石。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DOOM, ADS, AID, ARENA, BANK, DEAL, GEMS, GOV, GROUP, LISTED, MEDIA, PARTIES, SHOP, SLOTS, adCost, dogBonus, favorOf, groupMax, groupParts, openingCash } from '../shared/arena.ts';
import { CFG, DAY, DEPT_IDS, HOUR, INDUSTRY_IDS, execPrice, headcount, payroll, round2, seats } from '../shared/economy.ts';
import { GOALS } from '../shared/goals.ts';
import { TALENTS } from '../shared/talents.ts';
import { Game, GameError, broken, makeRng, type Company, type User } from '../server/game.ts';
import * as money from '../server/money.ts';
import * as pol from '../server/politics.ts';
import * as career from '../server/career.ts';
import { CAREER, calmNow, mostOf, overtime, walkRate } from '../shared/career.ts';
import { setTower } from '../server/tower.ts';
import * as pros from '../server/pros.ts';
import * as shop from '../server/shop.ts';
import { oweHour } from '../server/owe.ts';
import { handle } from '../server/troubles.ts';
import { stage } from './help.ts';

const T0 = Date.UTC(2026, 11, 23, 4); // 週三中午（台北）
const throws = (fn: () => unknown, msg: RegExp) => assert.throws(fn, (e) => e instanceof GameError && msg.test(e.message));
function world(seed = 1) {
  const g = new Game(makeRng(seed));
  g.seed(T0, 2 * HOUR);
  return g;
}
/** 一位過了保護期、有上市公司、有賺到錢的玩家。 */
function boss(g: Game, name: string, { pct = 0.2, cash = 500_000, industry = 'food', floors = 6 } = {}) {
  const u = g.addUser(name), c = g.found(u.id, `${name}公司`, industry as 'food');
  c.floors = floors;
  for (let i = 0; i < 20; i++) c.people.push({ id: c.nextPerson++, d: i % 3 ? 'sales' : 'rd' });
  g.recount(c);
  c.ema = g.steady(c);
  g.ipo(u.id, pct);
  u.createdAt -= 30 * DAY; c.listedAt -= 30 * DAY; c.lastRaise = 0;
  u.cash = cash;
  u.goals = GOALS.map((x) => x.id); // 成就獎勵不要干擾計算
  return { u, c };
}
const later = (g: Game, ms: number, online: User[] = [...g.users.values()]) => { const end = g.meta.now + ms; while (g.meta.now < end) { g.advance(Math.min(end, g.meta.now + 6 * HOUR)); for (const u of online) g.touch(u.id); } };
/** 測試期間新帳號保護是關的；這裡打開來測，確保之後改回來時仍然有效。 */
function withRookie(t: { after(fn: () => void): void }) { const old = ARENA.rookieMs; ARENA.rookieMs = 3 * DAY; t.after(() => { ARENA.rookieMs = old; }); }
/** 固定接下來的亂數。 */
function rig<T>(g: Game, values: number[], fn: () => T): T {
  const old = g.rng.uniform;
  g.rng.uniform = () => (values.length ? values.shift()! : old());
  try { return fn(); } finally { g.rng.uniform = old; }
}
const notes = (g: Game, u: User) => g.dirty.logs.filter((l) => l.userId === u.id).map((l) => l.text).join('\n');

test('剛上市保護 12 小時：期間不能打人也不會被打，時間到就可以', () => {
  assert.equal(ARENA.listedMs, 12 * HOUR);
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙');
  b.c.listedAt = g.meta.now - 12 * HOUR + 1; throws(() => g.needFight(a.u, b.c), /剛上市，12 小時內不能打/); throws(() => g.needFighter(b.u), /上市滿 12 小時/);
  b.c.listedAt = g.meta.now - 12 * HOUR; g.needFight(a.u, b.c); g.needFighter(b.u);
});

// ───────── 銀行 ─────────

test('借款不改變總資產；計息、還款、上限', () => {
  const g = world(), { u, c } = boss(g, '甲'), worth = g.networth(u.id), left = money.creditLeft(g, c);
  assert.equal(left, Math.floor(c.shares * g.calmAverage(c) * BANK.limit.listed));
  throws(() => money.borrow(g, u.id, left + 10), /最多還能借/);
  money.borrow(g, u.id, left);
  assert.ok(Math.abs(g.fairValue(c) - (g.fairValue({ ...c, loan: 0, treasury: c.treasury - left }))) < 1);
  assert.ok(Math.abs(g.networth(u.id) - worth) < 1);
  const owed = c.loan; c.autoPay = false; g.touch(u.id);
  g.advance(g.meta.now + DAY);
  const rate = c.loan / owed - 1;
  assert.ok(rate > BANK.daily.listed * GOV.loan * 0.98 && rate < BANK.daily.listed * 1.05, `${rate}`);
  money.repay(g, u.id, 1e9 - 1);
  assert.equal(c.loan, 0);
  throws(() => money.repay(g, u.id, 1), /沒有欠款/);
});

test('借款額度只看 24 小時平均市值：獲利暴增、股價還沒跟上時不會放大；催收線照舊', () => {
  const g = world(), { u, c } = boss(g, '甲'); g.meta.nextSwan = Infinity; c.autoPay = false;
  const cap = money.creditCap(g, c), call = money.callLine(g, c);
  c.ema = g.steady(c) / 3; // 公司剛變強：股價反映的獲利還停在三分之一
  assert.equal(money.creditCap(g, c), cap, '獲利不影響額度'); assert.ok(money.callLine(g, c) > call * 1.2, '催收線仍然算進去');
  // 舊版借超過新額度的人：不會被催收、不用馬上還，只是不能再借；還到額度以下又能借
  c.treasury += cap; c.loan = Math.round(cap * 1.5); const owed = c.loan;
  g.advance(g.meta.now + 1000); assert.equal(c.callUntil, 0); assert.ok(c.loan >= owed);
  assert.equal(money.creditLeft(g, c), 0); throws(() => money.borrow(g, u.id, 1000), /欠款超過額度，還到 [\d,]+ 以下/);
  money.repay(g, u.id, Math.ceil(c.loan - cap * 0.8));
  assert.equal(money.creditLeft(g, c), money.creditCap(g, c) - Math.ceil(c.loan)); assert.ok(money.creditLeft(g, c) > 1000); money.borrow(g, u.id, 1000);
});

test('沒上市的公司：額度是估值的兩成，也不加上還沒反映的獲利', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '小公司', 'food');
  c.ema = g.steady(c) / 3;
  assert.equal(money.creditLeft(g, c), Math.floor(g.fairValue(c) * BANK.limit.private));
});

test('照上限借款後離線一天半，沒人攻擊就不會被催收；公司狀況沒處理也一樣', () => {
  let called = 0;
  for (let i = 0; i < 8; i++) {
    const g = world(40 + i), { u, c } = boss(g, '甲');
    g.meta.nextSwan = Infinity;
    later(g, DAY);
    money.borrow(g, u.id, money.creditLeft(g, c)); c.works += c.treasury; c.treasury = 0; // 全部花掉
    g.advance(g.meta.now + 36 * HOUR);
    assert.ok(c.slack > 0, '這段時間有狀況沒處理');
    if (c.callUntil || c.founderShares / c.shares < 0.79) called++;
  }
  assert.equal(called, 0, `${called}/8`);
});

test('公司現金是負的也能借：負到市值 50% 才不行；補到 0 以上解除倒數，沒補滿照原本的時間倒閉', () => {
  const g = world(), { u, c } = boss(g, '甲'), base = money.creditBase(g, c), cap = money.creditCap(g, c), worth = () => g.networth(u.id);
  const debt = (n: number) => { c.treasury = -n; c.pending = 0; c.loan = 0; c.debtUntil = g.meta.now + DAY; };
  debt(base * 0.5); assert.equal(money.creditLeft(g, c), 0); throws(() => money.borrow(g, u.id, 1000), /負到平均市值的 50%/);
  debt(Math.floor(base * 0.5) - 1); assert.equal(money.creditLeft(g, c), cap, '額度不變');
  const until = c.debtUntil, before = worth();
  money.borrow(g, u.id, cap); assert.ok(c.treasury < 0); assert.equal(c.debtUntil, until, '借了沒補滿，不會重新計時'); assert.ok(Math.abs(worth() - before) < 1);
  throws(() => money.borrow(g, u.id, 1000), /最多還能借 0/); throws(() => money.cashOut(g, u.id, 0.05), /負債/);
  debt(10_000); money.borrow(g, u.id, 9999); assert.ok(c.debtUntil > 0); money.borrow(g, u.id, 1000); assert.equal(c.debtUntil, 0); assert.equal(c.treasury, 999);
  // 其他限制照舊
  debt(10_000); c.callUntil = g.meta.now + DAY; throws(() => money.borrow(g, u.id, 1000), /催收/); c.callUntil = 0;
  c.dealAt = g.meta.now; throws(() => money.borrow(g, u.id, 1000), /剛接手/); c.dealAt = 0;
  // 借滿還是不夠：時間到照樣倒閉
  debt(base * 0.49); money.borrow(g, u.id, cap); c.people = []; g.recount(c); g.advance(g.meta.now + DAY + 1000); assert.equal(c.status, 'retired');
});
test('沒上市的公司現金是負的：看估值，負到估值 50% 才不能借', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '小公司', 'food'), whole = g.fairValue(c) - c.treasury;
  c.treasury = -Math.ceil(whole / 3) - 1; throws(() => money.borrow(g, u.id, 1000), /負到公司估值的 50%/); // 估值已經扣掉負的現金：負 1/3 剛好是剩下的一半
  c.treasury = -Math.floor(whole / 3) + 1; assert.equal(money.creditLeft(g, c), Math.floor(g.fairValue(c) * BANK.limit.private));
  c.treasury = -1e9; throws(() => money.borrow(g, u.id, 1000), /銀行不借/);
});
test('借錢把負的現金補滿後，離線一天半不會馬上被催收', () => {
  let called = 0;
  for (let i = 0; i < 8; i++) {
    const g = world(60 + i), { u, c } = boss(g, '甲'); g.meta.nextSwan = Infinity; later(g, DAY);
    c.treasury = -Math.floor(money.creditCap(g, c) * 0.99); c.pending = 0; c.works = 0; c.debtUntil = g.meta.now + DAY;
    money.borrow(g, u.id, Math.ceil(-c.treasury)); assert.equal(c.debtUntil, 0);
    g.advance(g.meta.now + 36 * HOUR);
    if (c.callUntil || c.founderShares / c.shares < 0.79) called++;
  }
  assert.equal(called, 0, `${called}/8`);
});

test('催收：還到六成以下就解除；到期先扣資金，再賣老闆的股份，不會直接沒收', () => {
  const g = world(), { u, c } = boss(g, '甲'); g.meta.nextSwan = Infinity;
  c.loan = money.collateral(g, c) * 0.9; c.treasury = 0;
  g.advance(g.meta.now + 1000);
  assert.ok(c.callUntil > g.meta.now);
  throws(() => money.borrow(g, u.id, 1000), /催收/);
  assert.match(notes(g, u), /銀行催收/);
  const saved = c.callUntil;
  g.fund(c, c.loan, '測試補錢'); money.repay(g, u.id, Math.floor(c.loan * 0.6));
  assert.equal(c.callUntil, 0);
  c.loan = money.collateral(g, c) * 1.1; c.treasury = 0; g.advance(g.meta.now + 1000);
  assert.ok(c.callUntil >= saved);
  const own = c.founderShares, shares = c.shares;
  g.advance(c.callUntil + 1000);
  assert.equal(c.shares, shares);
  if (c.status === 'listed') { assert.ok(c.founderShares < own && c.founderShares >= Math.floor(shares * BANK.seizeKeep)); assert.match(notes(g, u), /銀行賣掉你/); }
  else assert.equal(u.busts, 1);
});

test('沒上市的公司還不出錢會倒閉', () => {
  const g = world(), u = g.addUser('甲'), c = g.found(u.id, '小公司', 'food');
  money.borrow(g, u.id, 4000);
  c.loan = 1e6; g.advance(g.meta.now + 1000);
  assert.ok(c.callUntil);
  g.advance(c.callUntil + 1000);
  assert.equal(c.status, 'retired'); assert.equal(u.busts, 1); assert.ok(g.shielded(u));
});

// ───────── 多間公司、集團 ─────────

test('第二間公司的開辦資金全部進新公司，總資產不變；沒指定公司會被擋', () => {
  const g = world(), { u, c } = boss(g, '甲'), profit = g.networth(u.id) - u.capital;
  const d = g.found(u.id, '第二間', 'farm');
  assert.equal(d.treasury, SLOTS[1]);
  assert.ok(Math.abs(g.networth(u.id) - u.capital - profit) < 1, '開業不會讓損益跳動');
  throws(() => g.hire(u.id, 'sales'), /重新整理/);
  g.at(d.id, () => g.hire(u.id, 'sales'));
  assert.equal(d.people.length, 2);
  throws(() => g.at(999, () => g.hire(u.id, 'sales')), /不是你的/);
  const other = boss(g, '乙');
  throws(() => g.at(other.c.id, () => g.hire(u.id, 'sales')), /不是你的/);
  assert.equal(money.slotFee(g, u), SLOTS[2]);
  assert.equal(g.studiosOf(u.id)[0], c);
});

test('兩間公司都有貓主任，離線兩天各自自動收成，伺服器不會當掉', () => {
  const g = world(), { u, c } = boss(g, '甲'), d = g.found(u.id, '第二間', 'farm');
  for (const x of [c, d]) x.team = [{ id: 'cat', star: 1 }];
  g.advance(g.meta.now + 2 * DAY);
  assert.ok(c.totalProfit > 0 && d.totalProfit > 0);
  assert.equal(g.studiosOf(u.id).filter((x) => x.offer).length <= 1 && !d.offer, true, '只有第一間會遇到突發事件');
});

test('開新公司前看到的加成，跟成立集團後真的拿到的一樣', () => {
  const g = world(), { u, c } = boss(g, '甲');
  assert.equal(c.industry, 'food');
  assert.deepEqual([groupMax('farm', [c]), groupMax('energy', [c]), groupMax('food', [c]), groupMax('bio', [c])], [0.12, 0.08, 0.06, 0.03]);
  assert.deepEqual(groupParts('food', [c, c, c]), [0.06, 0.06, 0], '同產業只算兩間');
  assert.equal(groupMax('tech', [{ industry: 'bio' }, { industry: 'bio' }, { industry: 'bio' }, { industry: 'bio' }]), 0.48, '沒有上限，全部相加');
  const d = g.found(u.id, '第二間', 'energy');
  money.setGroup(g, u.id, '甲集團', c.logo);
  assert.equal(money.groupBonus(g, d), groupMax('energy', [c]));
});

test('集團綜效：要成立集團才有，規模太小的子公司沒有用', () => {
  const g = world(), { u, c } = boss(g, '甲'), d = g.found(u.id, '第二間', 'farm');
  assert.equal(money.groupBonus(g, c), 0);
  money.setGroup(g, u.id, '甲集團', c.logo);
  assert.equal(u.cash, 500_000 - SLOTS[1]! - GROUP.cost);
  const big = money.groupBonus(g, c), small = money.groupBonus(g, d);
  assert.ok(small === 0.12 && big > 0 && big < 0.02, `${small} ${big}`);
  throws(() => money.setGroup(g, u.id, '甲集團', { i: 'nope', c: 0, s: 0 }), /標誌/);
  const b = boss(g, '乙'); throws(() => money.setGroup(g, b.u.id, '乙集團', c.logo), /兩間以上/);
});

// ───────── 買賣公司 ─────────

test('賣公司：要上市滿 7 天，價格由市場決定，雙方總財富只少 5% 稅', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙', { cash: 5e6 });
  a.c.listedAt = g.meta.now - DAY;
  throws(() => money.setForSale(g, a.u.id, true), /7 天/);
  a.c.listedAt = g.meta.now - 8 * DAY;
  const jobs = stage(g, 'jobs', a.c, { star: 5 }), million = stage(g, 'million', a.c, { star: 2 }), other = { ...structuredClone(million), id: ++g.meta.serial, owner: b.u.id, at: b.c.id }; g.meta.pros.push(other); pros.syncAll(g);
  a.c.ema = g.steady(a.c); a.c.lp = a.c.mean = 9; const withTeam = money.salePrice(g, a.c), lp = Math.log(g.fairValue(a.c) / a.c.shares); pros.bench(g, a.u.id, jobs.id); assert.ok(money.salePrice(g, a.c) < withTeam * 0.95, '先把人才叫回家，估價立刻變低'); a.c.lp = a.c.mean = lp; pros.assign(g, a.u.id, jobs.id);
  throws(() => money.buyCompany(g, b.u.id, a.c.id), /沒有要賣/);
  money.setForSale(g, a.u.id, true);
  assert.ok(money.salePrice(g, a.c) <= a.c.founderShares * g.price(a.c) + 1);
  const poor = g.addUser('人頭'); poor.createdAt -= 30 * DAY; poor.cash = 100_000;
  throws(() => money.buyCompany(g, poor.id, a.c.id), /現金不夠/);
  g.trade(b.u.id, a.c.id, 'buy', 10);
  const cash = a.u.cash, price = money.salePrice(g, a.c);
  a.c.cold = 4;
  money.buyCompany(g, b.u.id, a.c.id);
  assert.equal(a.c.ownerId, b.u.id); assert.equal(a.c.cold, 0, '連敗不跟著公司賣給別人');
  assert.ok(Math.abs(a.u.cash - cash - price * (1 - DEAL.tax)) < 0.02);
  assert.equal(g.holding(b.u.id, a.c.id).qty, 0, '原本的持股併進老闆股份');
  assert.ok(jobs.owner === b.u.id && pros.starsOf(jobs) === 5, '人才跟著公司走，星等不變');
  assert.deepEqual(a.c.team.map((m) => m.id).sort(), ['jobs', 'million']); assert.ok(million.owner === b.u.id && other.owner === b.u.id && other.at === b.c.id, '新老闆已經有一位一樣的，也照樣跟著公司走');
  throws(() => g.at(a.c.id, () => money.setForSale(g, b.u.id, true)), /3 天後/);
  assert.equal(money.slotFee(g, a.u), 0, '賣光了可以重新開始');
});

test('出手只看現金夠不夠；小號要先有上市滿 12 小時的公司', () => {
  const g = world(), a = boss(g, '甲', { pct: 0.4 }), b = boss(g, '乙', { cash: 1e7 }), alt = g.addUser('小號');
  a.c.founderShares = Math.floor(a.c.shares * 0.4); g.setHolding(b.u.id, a.c.id, Math.ceil(a.c.shares * 0.16), 0);
  const x = money.launch(g, b.u.id, a.c.id), empty = g.found(alt.id, '空殼', 'food'), hits = [() => pol.buyAd(g, alt.id, a.c.id, false, 'whisper'), () => pol.donate(g, alt.id, 'chill', 5000), () => money.campaign(g, alt.id, x.id, 'atk', 5000)];
  for (const f of hits) throws(f, /上市滿 12 小時/);
  empty.floors = 6; g.ipo(alt.id, 0.2); for (const f of hits) throws(f, /上市滿 12 小時/);
  empty.listedAt -= ARENA.listedMs; const cash = alt.cash; pol.donate(g, alt.id, 'chill', 5000); money.campaign(g, alt.id, x.id, 'atk', 5000); assert.equal(alt.cash, cash - 10_000, '補助金也能用');
  alt.cash = 0; g.meta.gov.gifts = {}; throws(() => money.campaign(g, alt.id, x.id, 'atk', 5000), /個人現金不夠/); throws(() => pol.donate(g, alt.id, 'chill', 1000), /個人現金不夠/);
  a.u.safeUntil = g.meta.now + HOUR; money.campaign(g, a.u.id, x.id, 'def', 5000); // 被挑戰的老闆不受限
});

test('補助金：照活躍玩家的中位數，有下限和上限；人太少就給最少的', () => {
  assert.equal(openingCash([9e6, 9e6]), CFG.startCash); assert.equal(openingCash([1e5, 2e5, 9e6]), CFG.startCash);
  assert.equal(openingCash([1e5, 1e6, 9e6]), 300_000); assert.equal(openingCash([1e5, 1e6, 1.2e6, 9e6]), 330_000); assert.equal(openingCash([9e6, 9e6, 9e6]), AID.max);
  const g = world(), old = ['甲', '乙', '丙'].map((n) => boss(g, n, { cash: 1e6 }).u);
  for (let i = 0; i < 5; i++) g.addUser(`剛註冊${i}`).cash = 0;
  for (let i = 0; i < 5; i++) { const x = g.addUser(`棄坑${i}`); x.cash = 0; x.createdAt -= 30 * DAY; x.seen.t -= 4 * DAY; }
  const u = g.addUser('新人'), start = openingCash(old.map((x) => g.networth(x.id)));
  assert.ok(start > CFG.startCash); assert.equal(u.cash, start); assert.equal(u.aid, start, '開局拿到的整筆都是補助金');
  assert.equal(u.capital, start); assert.equal(g.growth(u.id), 0, '補助不算漲幅'); assert.equal(u.dayWorth, start);
  assert.match(notes(g, u), new RegExp(`拿到補助金 ${start.toLocaleString('zh-TW')}`));
  g.users.delete(old[0]!.id); assert.equal(g.addUser('更晚的人').cash, CFG.startCash, '活躍玩家不到三位');
});
test('補助金不能付給其他玩家，也不能拿來搶經營權；補助賠光就不再限制', () => {
  const g = world(), a = boss(g, '甲', { pct: 0.4 }), alt = g.addUser('人頭');
  g.at(a.c.id, () => money.setForSale(g, a.u.id, true));
  const price = money.salePrice(g, a.c); alt.cash = price + 50_000; alt.aid = price;
  throws(() => money.buyCompany(g, alt.id, a.c.id), /補助金不能付給其他玩家/); assert.equal(a.u.sold, 0);
  const cash = alt.cash; alt.cash = 0; g.setHolding(alt.id, a.c.id, 1000, 0); alt.aid = Math.round(g.networth(alt.id) * 0.6);
  assert.ok(Math.abs(g.ownQty(alt.id, a.c) - 400) <= 1, '只算補助以外的股份');
  alt.aid = g.networth(alt.id); g.at(a.c.id, () => money.setForSale(g, a.u.id, false));
  a.c.founderShares = Math.floor(a.c.shares * 0.4); const b = boss(g, '乙'); g.setHolding(b.u.id, a.c.id, Math.ceil(a.c.shares * 0.16), 0); b.u.cash = 1e7;
  const x = money.launch(g, b.u.id, a.c.id); throws(() => money.vote(g, alt.id, x.id, 'atk'), /補助金買的股份不能投票/);
  const before = money.tally(g, x).atk; b.u.aid = g.networth(b.u.id); assert.ok(money.tally(g, x).atk < before, '計票也不算'); b.u.aid = 0;
  g.setHolding(alt.id, a.c.id, 0, 0); alt.cash = cash; alt.aid = 0; g.meta.battles = []; g.at(a.c.id, () => money.setForSale(g, a.u.id, true)); money.buyCompany(g, alt.id, a.c.id); assert.equal(a.c.ownerId, alt.id, '賺到的錢可以買');
  const d = g.addUser('倒閉的人'), e = g.found(d.id, '快倒了', 'food'); d.cash = 0; d.aid = 400_000; g.goBust(e, '{c}倒了'); assert.equal(d.aid, CFG.comeback);
});

test('賣給創投：立刻拿七五折，公司變電腦經營，股價不會崩', () => {
  const g = world(), a = boss(g, '甲'), inv = g.addUser('股東'); g.meta.nextSwan = g.meta.nextCrisis = Infinity;
  g.trade(inv.id, a.c.id, 'buy', 50);
  const price = g.price(a.c), want = money.salePrice(g, a.c) * DEAL.fund, cash = a.u.cash;
  assert.ok(Math.abs(money.sellToFund(g, a.u.id).got - want) < 1);
  assert.ok(a.u.cash > cash); assert.equal(a.c.kind, 'npc'); assert.equal(g.studiosOf(a.u.id).length, 0);
  assert.equal(broken(g), null);
  g.advance(g.meta.now + DAY);
  assert.ok(g.price(a.c) > price * 0.5, `${price} → ${g.price(a.c)}`);
  assert.equal(money.contestable(a.c), false, '電腦公司不能被搶');
  throws(() => money.launch(g, a.u.id, a.c.id), /其他玩家/);
});

test('賣掉再開：上市滿 7 天才能再賣一次', () => {
  const g = world(), { u } = boss(g, '甲');
  money.sellToFund(g, u.id);
  const next = g.found(u.id, '再一間', 'food');
  next.floors = 5; g.ipo(u.id, 0.1);
  throws(() => money.sellToFund(g, u.id), /7 天/);
});

// ───────── 經營權 ─────────

function arenaFight(seed = 1) {
  const g = world(seed), a = boss(g, '甲', { pct: 0.4, cash: 3e6 }), b = boss(g, '乙', { cash: 5e6 }), ally = boss(g, '丙', { cash: 5e6 });
  a.c.shares = Math.round(a.c.founderShares / 0.4); // 老闆持股 40%
  g.setHolding(b.u.id, a.c.id, Math.round(a.c.shares * 0.2), 1000);
  g.setHolding(ally.u.id, a.c.id, Math.round(a.c.shares * 0.2), 1000);
  return { g, a, b, ally };
}
test('經營權大戰：持股加盟友加宣傳費，贏了換老闆，原老闆的股份還在', () => {
  const { g, a, b, ally } = arenaFight();
  money.launch(g, b.u.id, a.c.id);
  const bt = g.meta.battles[0]!;
  throws(() => money.vote(g, a.u.id, bt.id, 'def'), /自動算進去/);
  money.vote(g, ally.u.id, bt.id, 'atk');
  money.campaign(g, ally.u.id, bt.id, 'atk', 5000);
  throws(() => money.campaign(g, a.u.id, bt.id, 'atk', 5000), /幫對手/);
  throws(() => money.campaign(g, a.u.id, bt.id, 'def', 1e8), /最多再出/);
  throws(() => g.at(a.c.id, () => money.setForSale(g, a.u.id, true)), /還沒結束/);
  const kept = a.c.founderShares, worth = g.networth(a.u.id);
  g.advance(bt.until + 1000);
  assert.equal(a.c.ownerId, b.u.id);
  assert.equal(g.holding(a.u.id, a.c.id).qty, kept);
  assert.ok(g.networth(a.u.id) > worth * 0.85, '沒有被沒收');
  assert.equal(a.c.founderShares, Math.round(a.c.shares * 0.2));
  assert.ok(g.studiosOf(a.u.id).length === 0 && a.u.safeUntil > g.meta.now);
  // 48 小時內加價一成買下原老闆的股份
  const cash = a.u.cash, r = money.claimShares(g, b.u.id, a.c.id);
  assert.equal(r.qty, kept);
  assert.ok(r.cost >= kept * g.price(a.c) * 1.09 && Math.abs(a.u.cash - cash - r.cost) < 0.02);
  throws(() => money.claimShares(g, b.u.id, a.c.id), /過期/);
});
test('唯一的公司被搶走，總資產不到 3 萬就補到 3 萬；股份先算進去，7 天最多一次', () => {
  const lose = (g: Game, a: ReturnType<typeof boss>, b: ReturnType<typeof boss>, cash: number, kept: number) => { // 老闆只剩 kept 這麼多錢的股份
    money.launch(g, b.u.id, a.c.id); const bt = g.meta.battles[0]!;
    g.advance(bt.until - 1000); a.c.founderShares = Math.floor(kept / g.price(a.c)); a.u.cash = cash; a.u.aid = 0; g.advance(bt.until + 1000);
    assert.equal(a.c.ownerId, b.u.id);
  };
  const { g, a, b } = arenaFight(), capital = a.u.capital, growth = () => a.u.capital - capital;
  lose(g, a, b, 1000, 10_000);
  const gift = growth();
  assert.ok(gift > 18_000 && gift < 20_000, `股份也算進總資產，只補差額：${gift}`);
  assert.ok(Math.abs(g.networth(a.u.id) - CFG.comeback) < 1); assert.ok(Math.abs(a.u.cash - 1000 - gift) < 1);
  assert.equal(a.u.rescuedAt, g.meta.now); assert.ok(a.u.safeUntil > g.meta.now); assert.match(notes(g, a.u), /東山再起金。現在可以免費開一間新公司/);
  assert.ok(g.dirty.ledger.some((r) => r.userId === a.u.id && r.kind === 'comeback'));
  assert.ok(Math.abs(a.u.aid - gift) < 1, '算補助金，不能付給其他玩家'); throws(() => g.needOwn(a.u, 25_000), /補助金不能付給其他玩家/);
  assert.equal(g.found(a.u.id, '東山再起', 'tech').ownerId, a.u.id, '開新公司免費'); assert.equal(broken(g), null);

  // 7 天內再被搶走不補，滿 7 天才補
  for (const [ago, paid] of [[DEAL.rescueMs - DAY, false], [DEAL.rescueMs + DAY, true]] as const) {
    const x = arenaFight(); x.a.u.rescuedAt = x.g.meta.now - ago; lose(x.g, x.a, x.b, 1000, 0); assert.equal(x.g.networth(x.a.u.id) > 29_999, paid);
  }
  // 身家夠的、還有其他公司的不補
  const rich = arenaFight(); lose(rich.g, rich.a, rich.b, 40_000, 0); assert.equal(rich.a.u.cash, 40_000); assert.equal(rich.a.u.rescuedAt, 0);
  const two = arenaFight(); two.g.found(two.a.u.id, '第二間', 'food'); lose(two.g, two.a, two.b, 1000, 0); assert.equal(two.a.u.cash, 1000); assert.equal(two.a.u.rescuedAt, 0);
});
test('經營權大戰：守住之後挑戰者 7 天內不能再來；老闆過半就搶不走', () => {
  const { g, a, b, ally } = arenaFight();
  money.launch(g, b.u.id, a.c.id);
  money.vote(g, ally.u.id, g.meta.battles[0]!.id, 'def');
  g.advance(g.meta.now + DEAL.battleMs + 1000);
  assert.equal(a.c.ownerId, a.u.id);
  g.advance(g.meta.now + DEAL.restMs + 1000);
  throws(() => money.launch(g, b.u.id, a.c.id), /7 天後/);
  a.c.founderShares = Math.ceil(a.c.shares * 0.6);
  throws(() => money.launch(g, ally.u.id, a.c.id), /一半以上/);
});
test('經營權大戰 12 小時後開票；改時間前就開打的，照原訂時間開票', () => {
  const { g, a, b } = arenaFight();
  money.launch(g, b.u.id, a.c.id);
  assert.match(notes(g, a.u), /12 小時後開票/);
  const bt = g.meta.battles[0]!, began = g.meta.now;
  assert.equal(bt.until - began, 12 * HOUR);
  bt.until = began + DAY; // 舊存檔裡進行中的大戰
  g.advance(began + 13 * HOUR);
  assert.equal(g.meta.battles.length, 1);
  g.advance(began + DAY + 1000);
  assert.equal(g.meta.battles.length, 0);
});
test('宣傳費花四倍只多一倍效果，多花一元不會贏者全拿', () => {
  const { g, a, b } = arenaFight();
  money.launch(g, b.u.id, a.c.id);
  const bt = g.meta.battles[0]!, t1 = money.tally(g, bt);
  money.campaign(g, a.u.id, bt.id, 'def', t1.spendAtk);
  const t2 = money.tally(g, bt);
  assert.ok(Math.abs(t1.share - 0.5) < 0.01, `${t1.share}`);
  assert.ok(t2.share > 0.38 && t2.share < 0.45, `${t2.share}`);
});

// ───────── 媒體 ─────────

test('買新聞：費用看雙方規模、真的影響股價、被打的人會收到通知', () => {
  const g = world(), a = boss(g, '甲', { cash: 5e6 }), b = boss(g, '乙'); g.meta.nextSwan = Infinity;
  const cost = adCost('front', pol.cap(g, a.c), pol.cap(g, b.c)), cash = a.u.cash, before = g.price(b.c);
  const r = rig(g, [0.5, 0.99], () => pol.buyAd(g, a.u.id, b.c.id, false, 'front'));
  assert.equal(r.caught, false); assert.equal(a.u.cash, round2(cash - cost));
  g.advance(g.meta.now + 30 * 60_000);
  const drop = 1 - g.price(b.c) / before;
  assert.ok(drop > 0.04 && drop < 0.14, `${drop}`);
  g.advance(g.meta.now + 12 * HOUR);
  assert.ok(pol.smear(g, b.c) < -0.06, '一天內不會消退');
  g.advance(g.meta.now + 12 * HOUR);
  assert.equal(pol.smear(g, b.c), 0);
  assert.match(notes(g, b.u), /有人花錢買/); assert.doesNotMatch(notes(g, b.u), /甲/);
  assert.ok(a.c.buffs.every((x) => x.until > g.meta.now));
  throws(() => pol.buyAd(g, a.u.id, a.c.id, false, 'front'), /自己的壞消息/);
});
test('買新聞被抓包：罰款、自家股價跌、名字公開；買過的人一天內不能交易', () => {
  const g = world(), a = boss(g, '甲', { cash: 5e6 }), b = boss(g, '乙'), npc = g.active().find((c) => c.kind === 'npc')!;
  const cash = a.u.cash, cost = adCost('whisper', pol.cap(g, a.c), pol.cap(g, b.c));
  const r = rig(g, [0.5, 0.01], () => pol.buyAd(g, a.u.id, b.c.id, false, 'whisper'));
  assert.ok(r.caught); assert.ok(Math.abs(a.u.cash - (cash - cost * 2)) < 0.02);
  assert.ok(g.dirty.events.some((e) => e.kind === 'expose' && e.text.includes('甲')));
  assert.equal(b.c.fansUntil, 0);
  rig(g, [0.5, 0.99], () => pol.buyAd(g, a.u.id, npc.id, true, 'whisper'));
  throws(() => g.trade(a.u.id, npc.id, 'buy', 1), /半小時內不能買賣/);
});
test('買新聞：現金剛好夠付費用就能買；被抓包照罰，現金變成負的，不賣股票和公司', () => {
  const make = () => { const g = world(), a = boss(g, '甲', { cash: 5e6 }), b = boss(g, '乙'), n = g.active().find((c) => c.kind === 'npc')!; g.trade(a.u.id, n.id, 'buy', 100); return { g, a, b, n, cost: adCost('front', pol.cap(g, a.c), pol.cap(g, b.c)) }; };
  const buy = (x: ReturnType<typeof make>, luck: number, gem = false) => rig(x.g, [0.5, luck], () => pol.buyAd(x.g, x.a.u.id, x.b.c.id, false, 'front', gem));
  { const x = make(); x.a.u.cash = x.cost - 1; throws(() => buy(x, 0.99), /個人現金不夠/); x.a.u.cash = x.cost; assert.equal(buy(x, 0.99).caught, false); assert.equal(x.a.u.cash, 0); }
  {
    const x = make(), { g, a, n } = x, own = a.c.founderShares; a.u.cash = x.cost; const worth = g.networth(a.u.id), r = buy(x, 0.01);
    assert.ok(r.caught); assert.equal(a.u.cash, -x.cost); assert.equal(a.u.owed, 0); assert.match(r.effects[1]!.text, /個人現金變成 −/); assert.ok(Math.abs(g.networth(a.u.id) - (worth - x.cost * 2)) < 1, '罰款全額算進總資產');
    oweHour(g); assert.equal(g.holding(a.u.id, n.id).qty, 100); assert.equal(a.c.founderShares, own); assert.equal(broken(g), null);
    throws(() => buy(x, 0.99), /個人現金不夠/); throws(() => g.trade(a.u.id, n.id, 'buy', 1), /現金不夠/); throws(() => g.inject(a.u.id, 1), /現金不夠/);
    g.credit(a.u.id, x.cost + 10, 'dividend', n); assert.equal(a.u.cash, 10, '收入先補回來');
  }
  { const x = make(); x.g.addGems(x.a.u, 5000, '測試'); x.a.u.cash = 0; assert.ok(buy(x, 0.01, true).caught); assert.equal(x.a.u.cash, -Math.round(x.cost / 2), '用鑽石買，現金花光也躲不掉'); }
});
test('現金是負的：第一間公司照樣能開、東山再起金不會多給；又有槓桿欠款時先還欠款，不會多賣', () => {
  { const g = world(), u = g.addUser('甲'); u.cash = -5000; const c = g.found(u.id, '甲公司', 'food'); assert.equal(c.ownerId, u.id); }
  { const g = world(), { u, c } = boss(g, '甲'); u.cash = -5000; c.ownerId = null; assert.equal(g.comeback(u, c), CFG.comeback); assert.equal(u.cash, CFG.comeback - 5000); }
  { const g = world(), { u, c } = boss(g, '甲', { cash: 5e6 }), n = g.active().find((x) => x.kind === 'npc')!; g.trade(u.id, n.id, 'buy', 1000); const own = c.founderShares; u.cash = -3000; u.owed = g.price(n) * 100; oweHour(g); assert.equal(u.owed, 0); assert.ok(u.cash < 0 && u.cash >= -3000, `${u.cash}`); assert.ok(g.holding(u.id, n.id).qty > 850); assert.equal(c.founderShares, own); }
});
test('聯手更有效，但一天最多跌 50%，打滿後全城聲援、暫時免疫', () => {
  const g = world(), v = boss(g, '苦主'), gang = ['甲', '乙', '丙', '丁'].map((n) => boss(g, n, { cash: 5e6 }));
  const hit = (i: number) => rig(g, [0.5, 0.99], () => pol.buyAd(g, gang[i]!.u.id, v.c.id, false, 'blitz'));
  hit(0); const one = g.meta.ads.at(-1)!.hit;
  hit(1); const two = g.meta.ads.at(-1)!.hit;
  assert.ok(two > one * 1.2, `${one} ${two}`);
  assert.ok(one + two > 0.35); assert.equal(v.c.fansUntil, 0, '跌超過 35%、還沒跌滿，不會有聲援');
  g.advance(g.meta.now + DAY + HOUR); g.meta.ads = []; hit(0); g.meta.ads.at(-1)!.hit = MEDIA.down - 0.1; hit(1); // 兩次就跌滿：還沒被打中三次，也有聲援
  assert.ok(g.meta.ads.reduce((n, a) => n + a.hit, 0) <= MEDIA.down + 1e-9);
  assert.ok(v.c.fansUntil > g.meta.now, '打滿就有人聲援');
  throws(() => hit(2), /全城都在聲援/);
  gang[0]!.u.favor = 10; throws(() => pol.audit(g, gang[0]!.u.id, v.c.id), /聲援/);
  assert.ok(g.factors(v.c).some((f) => f.name === '全城聲援'));
  // 聲援結束就能再打：之前的攻擊不再算進次數，不會被打一下又馬上免疫
  g.advance(v.c.fansUntil + 1000); assert.ok(pol.adRoom(g, v.c, false) < 0.01, '一天的跌幅還是滿的');
  assert.equal(rig(g, [0], () => pol.audit(g, gang[0]!.u.id, v.c.id)).result, 'fined'); assert.ok(v.c.fansUntil < g.meta.now, '查稅一次不會又觸發聲援');
  const f = pol.fansView(g, v.c)!; assert.deepEqual([f.hits, f.people, f.until], [1, 1, 0], '次數從聲援結束後重算，查稅也算');
  assert.ok(f.again > g.meta.now); g.advance(f.again - 1000); throws(() => hit(1), /夠多了/); g.advance(f.again + 1000); hit(1);
});
test('離聲援多近：次數、人數和真的觸發的時候一致，不說是誰打的', () => {
  const g = world(), v = boss(g, '苦主'), gang = ['甲', '乙'].map((n) => boss(g, n, { cash: 5e6 })), look = () => pol.fansView(g, v.c)!, hit = (i: number) => rig(g, [0.5, 0.99], () => pol.buyAd(g, gang[i]!.u.id, v.c.id, false, 'whisper'));
  assert.deepEqual(look(), { room: MEDIA.down, hits: 0, people: 0, until: 0, again: 0 });
  for (let i = 0; i < MEDIA.fansHits; i++) hit(0);
  assert.deepEqual([look().hits, look().people, look().until], [3, 1, 0], '同一個人打三次不算');
  rig(g, [0.5, 0.01], () => pol.buyAd(g, gang[1]!.u.id, v.c.id, false, 'whisper')); assert.equal(look().people, 1, '被抓包的不算打中');
  hit(1); assert.ok(look().until > g.meta.now); assert.ok(Object.values(look()).every((x) => typeof x === 'number'));
});
test('查稅：同一家公司一天最多被查到兩次，隔天可以再查', () => {
  const g = world(), v = boss(g, '苦主'), gang = ['甲', '乙', '丙'].map((n) => boss(g, n)), go = (i: number) => rig(g, [0], () => pol.audit(g, gang[i]!.u.id, v.c.id));
  for (const x of gang) x.u.favor = 20;
  go(0); go(1); throws(() => go(2), /24 小時內已經被查到 2 次/);
  g.advance(g.meta.now + GOV.auditMs + 1000); assert.equal(go(0).result, 'fined');
});
test('經營權大戰：有一成股份就能開戰，少一點就不行', () => {
  const g = world(), v = boss(g, '苦主'), a = boss(g, '甲', { cash: 5e8 }), c = v.c; c.founderShares = Math.floor(c.shares * 0.4);
  g.setHolding(a.u.id, c.id, Math.floor(c.shares * 0.099), 1); throws(() => money.launch(g, a.u.id, c.id), /至少要持有 10% 的股份/);
  g.setHolding(a.u.id, c.id, Math.ceil(c.shares * 0.1), 1); money.launch(g, a.u.id, c.id); assert.equal(g.meta.battles.length, 1);
});
test('以小博大：小公司打大公司更有效；好消息一天最多 15%', () => {
  const g = world(), big = boss(g, '大', { cash: 5e6 }), small = boss(g, '小', { cash: 5e6, floors: 4 });
  small.c.shares /= 20; small.c.founderShares /= 20;
  const up = pol.quote(g, small.u, big.c, false).plans.front.hit[0], down = pol.quote(g, big.u, small.c, false).plans.front.hit[0];
  assert.ok(up > ADS.front.hit[0] && down < ADS.front.hit[0], `${up} ${down}`);
  for (let i = 0; i < 3; i++) { try { rig(g, [0.9, 0.99], () => pol.buyAd(g, big.u.id, big.c.id, true, 'blitz')); } catch (e) { assert.ok(e instanceof GameError); } }
  assert.ok(g.meta.ads.filter((a) => a.up).reduce((n, a) => n + a.hit, 0) <= MEDIA.up + 1e-9);
});
test('電腦公司的新聞沒有上限：越買越貴，好壞各算；壞消息一直買，股價也不會壞掉', () => {
  const g = world(), a = boss(g, '甲', { cash: 1e12 }), b = boss(g, '乙', { cash: 1e12 }), c = g.active().find((x) => x.kind === 'npc' && x.status === 'listed')!, cost = (up: boolean) => pol.quote(g, a.u, c, up).plans.blitz.cost, first = cost(false), good = cost(true); let was = first;
  assert.equal(pol.quote(g, a.u, c, false).room, null);
  for (let i = 0; i < 16; i++) { rig(g, [0.5, 0.99], () => pol.buyAd(g, (i % 2 ? a : b).u.id, c.id, false, 'blitz')); a.c.lp = b.c.lp; const now = cost(false); assert.ok(now > was, `${i}`); was = now; if (i === 0) assert.equal(cost(true), good); }
  assert.ok(was > first * 5); g.advance(g.meta.now + HOUR, 60_000); assert.ok(c.status !== 'listed' || (g.price(c) >= 0.01 && Number.isFinite(c.lp))); assert.equal(broken(g), null);
});
test('徵信社查得出是誰；新手與沒上市的公司不會被打', (t) => {
  withRookie(t);
  const g = world(), a = boss(g, '甲', { cash: 5e6 }), b = boss(g, '乙'), n = g.addUser('新手'), nc = g.found(n.id, '新手公司', 'food');
  throws(() => pol.investigate(g, b.u.id), /沒有查不到/);
  rig(g, [0.5, 0.99], () => pol.buyAd(g, a.u.id, b.c.id, false, 'whisper'));
  assert.equal(rig(g, [0.99], () => pol.investigate(g, b.u.id)).found, null);
  assert.equal(rig(g, [0.1, 0], () => pol.investigate(g, b.u.id)).found, '甲');
  throws(() => pol.buyAd(g, a.u.id, nc.id, false, 'whisper'), /上市的公司/);
  nc.floors = 5; g.ipo(n.id, 0.2);
  throws(() => pol.buyAd(g, a.u.id, nc.id, false, 'whisper'), /保護期/);
  throws(() => pol.buyAd(g, n.id, b.c.id, false, 'whisper'), /保護期還有/);
});

// ───────── 政府 ─────────

test('獻金換人情：拆單沒有好處，沒有上限，身家越大越貴', () => {
  const g = world(), a = boss(g, '甲', { cash: 5e5 }), b = boss(g, '乙', { cash: 5e5 }); g.meta.gov.ruling = 'chill';
  b.u.cash = a.u.cash;
  const one = pol.donate(g, a.u.id, 'chill', 20_000).gain;
  let many = 0; for (let i = 0; i < 20; i++) many += pol.donate(g, b.u.id, 'chill', 1000).gain;
  assert.ok(Math.abs(one - many) < 0.15, `${one} ${many}`);
  { const w = world(), [c, d] = ['丙', '丁'].map((n) => boss(w, n, { cash: 5e6 })) as [ReturnType<typeof boss>, ReturnType<typeof boss>]; d.u.cash = c.u.cash; // 捐掉大半身家也一樣：拆單、先後都不會變便宜
    const big = Math.floor(c.u.cash * 0.9), whole = pol.donate(w, c.u.id, 'chill', big).gain; let parts = 0; for (let i = 0; i < 9; i++) parts += pol.donate(w, d.u.id, 'chill', Math.floor(big / 9)).gain; assert.ok(whole > 20 && Math.abs(whole - parts) < 0.2, `${whole} ${parts}`); }
  throws(() => pol.donate(g, a.u.id, 'chill', 1e6), /個人現金不夠/);
  assert.ok(favorOf(9000, 1e5) > favorOf(9000, 2e7) * 3);
  assert.ok(pol.donate(g, a.u.id, 'grind', 5000).gain > 1, '在野黨也馬上有');
});
test('選舉：三天一次晚上八點，捐在野黨選贏再多拿一份，舊人情剩八成', () => {
  const g = world(), a = boss(g, '甲', { cash: 5e5 }); g.meta.gov.ruling = 'chill';
  assert.equal(new Date(g.meta.gov.term + 8 * HOUR).toISOString().slice(11, 16), '20:00');
  assert.equal(pol.nextElection(Date.UTC(2027, 0, 1)), Date.UTC(2027, 0, 3, 12), '跟舊規則排好的那次接得上');
  assert.equal(pol.nextElection(Date.UTC(2027, 0, 3, 12)), Date.UTC(2027, 0, 6, 12));
  a.u.favor = 4; pol.donate(g, a.u.id, 'grind', 9000);
  const had = a.u.favor, g2 = g.meta.gov.gifts[a.u.id]!; assert.ok(had > 5); assert.equal(g2.early.grind, 9000);
  const old = g.rng.uniform; g.advance(g.meta.gov.term - 1000); g.rng.uniform = () => 0; g.advance(g.meta.now + 2000); g.rng.uniform = old;
  assert.equal(g.meta.gov.ruling, 'grind');
  assert.ok(Math.abs(a.u.favor - had * GOV.keep - favorOf(9000, g.networth(a.u.id)) * GOV.bonus) < 0.3, `${a.u.favor}`);
  assert.ok(g.factors(a.c).some((f) => f.name === '衝衝衝黨執政'));
  assert.ok(g.meta.gov.term > g.meta.now + 2.9 * DAY && g.meta.gov.term <= g.meta.now + 3 * DAY);
});
test('連任包袱：全部的人都捐執政黨，連任三次後也不會穩贏；換黨就歸零', () => {
  const g = world(), { gov } = g.meta; gov.ruling = 'grind'; for (let i = 1; i < 10; i++) gov.gifts[i] = { chill: 0, grind: 1e7, early: { chill: 0, grind: 0 } };
  assert.ok(Math.abs(pol.poll(g) - (1 - GOV.most)) < 1e-9); gov.again = 9;
  assert.ok(Math.abs(1 - pol.poll(g) - (GOV.most - GOV.tiredMax)) < 1e-9);
  gov.gifts = {}; gov.again = 0; const old = g.rng.uniform, vote = (x: number) => { g.advance(gov.term - 1000); g.rng.uniform = () => x; g.advance(g.meta.now + 2000); g.rng.uniform = old; };
  vote(0); assert.equal(gov.ruling, 'grind'); assert.equal(gov.again, 1); vote(0.999); assert.equal(gov.ruling, 'chill'); assert.equal(gov.again, 0);
});
test('民調就是贏的機率：75% 的執政黨四次輸一次，得票率和贏家一致', () => {
  const g = world(), a = boss(g, '甲', { cash: 5e5 }), b = boss(g, '乙'), { gov } = g.meta, old = g.rng.uniform;
  const vote = (x: number) => { gov.ruling = 'chill'; gov.again = 0; gov.gifts = {}; for (const id of [a.u.id, b.u.id]) gov.gifts[id] = { chill: GOV.swayHalf * 5, grind: 0, early: { chill: 0, grind: 0 } }; assert.ok(Math.abs(pol.poll(g) - 0.75) < 1e-9); gov.term = g.meta.now; g.rng.uniform = () => x; pol.politicsStep(g); g.rng.uniform = old; assert.ok(gov.last!.share >= 0.5 && gov.last!.share <= 1); return gov.ruling; };
  assert.equal(vote(0.24), 'grind'); assert.equal(vote(0.26), 'chill');
});
test('每天送人情：一天一次，沒有上市滿 12 小時的公司不送；舊存檔補發在野黨的人情一次', () => {
  const g = world(), a = boss(g, '甲', { cash: 5e5 }), alt = g.addUser('小號'); a.u.favor = 0;
  pol.dailyFavor(g, a.u.id); pol.dailyFavor(g, a.u.id); assert.equal(a.u.favor, GOV.daily); pol.dailyFavor(g, alt.id); assert.equal(alt.favor, 0);
  g.advance(g.meta.now + DAY); pol.dailyFavor(g, a.u.id); assert.equal(a.u.favor, GOV.daily * 2);
  const { gov } = g.meta; gov.ruling = 'chill'; gov.gifts = { [a.u.id]: { chill: 0, grind: 9000, early: { chill: 0, grind: 9000 } } }; delete gov.again;
  pol.politicsStep(g); const got = a.u.favor; assert.ok(got > GOV.daily * 2 + 1); pol.politicsStep(g); assert.equal(a.u.favor, got);
});
test('查稅：罰款最多扣到零，罰款本身不會讓公司倒閉', () => {
  const g = world(3), v = boss(g, '苦主'), gang = Array.from({ length: 6 }, (_, i) => boss(g, `打手${i}`, { cash: 5e6 })); g.meta.nextSwan = Infinity;
  v.c.treasury = 0;
  for (let d = 0; d < 5; d++) {
    v.c.trust = DOOM.full; // 這裡只看罰款，不看市場信心
    for (const x of gang) { x.u.favor = 20; try { pol.audit(g, x.u.id, v.c.id); } catch (e) { assert.ok(e instanceof GameError); } }
    assert.ok(v.c.treasury >= 0 && v.c.pending >= 0);
    g.advance(g.meta.now + DAY);
  }
  assert.equal(v.c.status, 'listed'); assert.equal(v.u.busts, 0); assert.equal(v.c.warnUntil, 0);
});
test('靠山擋一次查稅並抓到是誰；同一人一天內不能連查；標案與紓困', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'); a.u.favor = b.u.favor = 20;
  pol.shield(g, b.u.id);
  assert.equal(pol.audit(g, a.u.id, b.c.id).result, 'blocked'); assert.match(notes(g, b.u), /甲檢舉/);
  throws(() => pol.audit(g, a.u.id, b.c.id), /24 小時內只能/);
  assert.equal(a.u.favor, 20 - GOV.audit);
  pol.contract(g, a.u.id); assert.ok(Math.abs(g.boost(a.c) - 1 - LISTED.sign - GOV.contractPct - (g.meta.gov.ruling === 'grind' ? 0.06 : 0)) < 1e-9);
  throws(() => pol.contract(g, a.u.id), /進行中/);
  throws(() => pol.bailout(g, a.u.id), /催收/);
  a.c.autoPay = false; a.c.loan = money.collateral(g, a.c) * 0.9; g.advance(g.meta.now + 1000);
  const until = a.c.callUntil, owed = a.c.loan; pol.bailout(g, a.u.id);
  assert.equal(a.c.callUntil, until + GOV.bailoutMs); g.advance(g.meta.now + DAY); assert.equal(a.c.loan, owed, '期間不計息，也不減本金');
});

// ───────── 結盟 ─────────

test('結盟：雙方同意、加成看盟友持股、不能互打；背刺有代價', () => {
  const g = world(), a = boss(g, '甲', { cash: 5e6 }), b = boss(g, '乙');
  pol.propose(g, a.u.id, b.c.id);
  assert.equal(pol.pactBonus(g, a.c), 0);
  throws(() => pol.propose(g, b.u.id, a.c.id), /提過了/);
  throws(() => pol.replyPact(g, a.u.id, a.c.id, true), /不在了/);
  pol.replyPact(g, b.u.id, a.c.id, true); g.touch(a.u.id); g.touch(b.u.id);
  assert.equal(pol.pactBonus(g, b.c), 0.02);
  g.setHolding(a.u.id, b.c.id, Math.round(b.c.shares * 0.05), 1);
  assert.ok(Math.abs(pol.pactBonus(g, b.c) - 0.07) < 0.001, '盟友買你的股票，你的營收會增加');
  g.setHolding(a.u.id, b.c.id, Math.round(b.c.shares * 0.3), 1); assert.ok(Math.abs(pol.pactBonus(g, b.c) - 0.3) < 0.001, '最多 30%');
  throws(() => pol.buyAd(g, a.u.id, b.c.id, false, 'whisper'), /盟友/);
  a.u.favor = 9; throws(() => pol.audit(g, a.u.id, b.c.id), /盟友/);
  pol.betray(g, a.u.id, b.c.id);
  assert.equal(pol.pactBonus(g, b.c), 0); assert.ok(a.c.buffs.some((x) => x.pct < 0)); assert.equal(b.c.buffs.length, 0);
  assert.match(notes(g, b.u), /背刺/);
});

// ───────── 黑馬、加成 ─────────

test('黑馬加成連續遞減，每天固定；所有加成相加，加多少都算，限時最多扣 40%', () => {
  assert.deepEqual([dogBonus(0, 100), dogBonus(50, 100), dogBonus(100, 100), dogBonus(300, 100)], [0.5, 0.25, 0, 0]);
  const g = world(), a = boss(g, '甲', { cash: 9e6 }), b = boss(g, '乙', { cash: 9e6 }), s = g.addUser('小'), c = g.found(s.id, '小小公司', 'food');
  g.advance(Date.UTC(2026, 11, 24, 10));
  for (const u of [a.u, b.u, s]) g.touch(u.id);
  g.advance(Date.UTC(2026, 11, 24, 16) + 1000);
  assert.ok(s.dog > 0.4 && a.u.dog === 0, `${s.dog}`);
  for (let i = 0; i < 6; i++) g.addBuff(c, `加成${i}`, 0.3, 5);
  assert.ok(g.boost(c) > 2.8, '六個 30% 全部算');
  for (let i = 0; i < 20; i++) g.addBuff(c, `倒楣${i}`, -0.3, 5);
  assert.ok(g.boost(c) >= 0.6);
});
test('短期加成不會灌進公司估值', () => {
  const g = world(), { c } = boss(g, '甲'), before = g.steady(c);
  g.addBuff(c, '政府標案', 0.2, 12); g.addBuff(c, '衝刺券', 0.3, 12);
  assert.equal(g.steady(c), before); assert.ok(g.rate(c) > before);
});

// ───────── 鑽石 ─────────

test('鑽石：不夠不能買、每日次數有限、進出都有帳本；月卡不影響公司財報', () => {
  const g = world(), { u, c } = boss(g, '甲', { cash: 5e6 });
  throws(() => shop.buyPass(g, u.id), /你只有 0 鑽/);
  g.addGems(u, 5000, '測試');
  shop.buyPass(g, u.id); assert.ok(g.vip(u.id)); assert.equal(u.gems, 5000 - GEMS.pass);
  shop.sprint(g, u.id); throws(() => shop.sprint(g, u.id), /作用中/);
  shop.insure(g, u.id); throws(() => shop.insure(g, u.id), /已經有/);
  const npc = g.active().find((x) => x.kind === 'npc')!, cash = u.cash;
  rig(g, [0.5, 0.99], () => pol.buyAd(g, u.id, npc.id, true, 'whisper', true)); assert.equal(u.cash, cash, '用鑽石就不花現金');
  throws(() => pol.buyAd(g, u.id, npc.id, true, 'whisper', true), /每天最多 1 次/);
  assert.equal(pol.donate(g, u.id, 'chill', 0, true).gain, GOV.gemFavor);
  assert.equal(g.dirty.gems.reduce((n, x) => n + x.amount, 0), u.gems);
  // 月卡的分紅加成由系統付
  c.pending = 1000; const fund = c.treasury, res = g.collect(u.id); assert.equal(res.profit, 1000); assert.equal(c.treasury, round2(fund + 700));
});
test('月卡多給整筆分紅的 20%，跟老闆持股多少無關；由系統付，不動公司現金和其他股東', () => {
  const g = world(), { u, c } = boss(g, '甲'), fan = g.addUser('股東'); assert.equal(c.status, 'listed');
  c.founderShares = Math.round(c.shares * 0.6); g.holdings.set(fan.id, new Map([[c.id, { qty: Math.round(c.shares * 0.1), cost: 1, bought: null }]]));
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1, `${a} 應該約 ${b}`);
  const once = () => { c.pending = 10_000; const mine = u.cash, his = fan.cash, fund = c.treasury; const r = g.collect(u.id); assert.equal(r.income, round2(u.cash - mine)); return { income: r.income, fan: round2(fan.cash - his), fund: round2(c.treasury - fund) }; };
  const free = once(); near(free.income, 1800);
  u.passUntil = g.meta.now + DAY; const paid = once(); near(paid.income, 2400);
  assert.equal(paid.fan, free.fan, '其他股東不變'); assert.equal(paid.fund, free.fund, '公司現金不變');
  assert.equal(g.dirty.ledger.filter((r) => r.kind === 'bonus').at(-1)!.amount, 600);
  c.founderShares = Math.round(c.shares * 0.15); near(once().income, 450 + 600);
});
test('破產保險：倒閉後開新公司，保留一半樓層與員工', () => {
  const g = world(), { u, c } = boss(g, '甲'); u.insured = true;
  g.goBust(c, '{c}倒了'); assert.equal(u.insured, false);
  const d = g.found(u.id, '重新來過', 'food');
  assert.equal(d.floors, 3); assert.ok(headcount(d) >= 10 && headcount(d) <= seats(3)); assert.equal(u.saved, null);
});
test('兌換碼格式：不含容易看錯的字，輸入時大小寫與橫線都可以', () => {
  const c = shop.newCode(); assert.match(c, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  assert.equal(shop.cleanCode(` ${c.toLowerCase()} `), c.replaceAll('-', '')); assert.equal(shop.cleanCode(null), '');
});

// ───────── 整體 ─────────

test('拆成很多小單的滑價跟一次買一樣', () => {
  const g = world(), u = g.addUser('甲'), c = g.active().find((x) => x.kind === 'npc')!; u.cash = 1e9;
  const qty = Math.floor(c.shares * 0.02), one = execPrice(100, 'buy', qty, c.shares);
  let paid = 0, prior = 0; for (let i = 0; i < 100; i++) { const q = qty / 100; paid += execPrice(100, 'buy', q, c.shares, prior) * q; prior += q; }
  assert.ok(Math.abs(paid / qty / one - 1) < 0.002);
  g.trade(u.id, c.id, 'buy', 100); assert.equal(g.prior(u.id, c.id, 'buy'), 100);
  g.advance(g.meta.now + CFG.slipMs + 1000); assert.equal(g.prior(u.id, c.id, 'buy'), 0);
});

test('大亂鬥 25 天：亂數操作所有玩法，數字不壞、現金不為負、狀態一致', () => {
  const g = world(77), us = Array.from({ length: 8 }, (_, i) => boss(g, `玩家${i}`, { cash: 1e6, pct: 0.35, industry: INDUSTRY_IDS[i % 8] }).u), rng = makeRng(9), any = <T>(a: T[]) => a[Math.floor(rng.uniform() * a.length)]!;
  const attempt = (fn: () => unknown) => { try { fn(); } catch (e) { if (!(e instanceof GameError)) throw e; } };
  for (const u of us) g.addGems(u, 3000, '測試');
  const held = new Map<string, { n: number; firms: number }>(); // 上一輪每位玩家有幾位稀有、史詩，開幾間公司
  for (let h = 0; h < 25 * 24; h += 3) {
    g.advance(g.meta.now + 3 * HOUR);
    if (h % 120 === 96) for (const [i, u] of us.entries()) { // 固定安排幾場經營權大戰，不靠運氣
      const c = g.studiosOf(us[(i + 1) % us.length]!.id).find((x) => x.status === 'listed');
      if (!c || g.holding(u.id, c.id).qty) continue;
      c.founderShares = Math.min(c.founderShares, Math.floor(c.shares * 0.44)); g.setHolding(u.id, c.id, Math.floor((g.float(c) - g.heldTotal(c.id)) * 0.5), 1000);
      attempt(() => money.launch(g, u.id, c.id));
    }
    for (const u of us) {
      if (rng.uniform() < 0.4) g.touch(u.id);
      const mine = g.studiosOf(u.id), c: Company | undefined = mine.length ? any(mine) : undefined, t = any(g.active()), v = any(us), id = c?.id;
      const on = (fn: () => unknown) => attempt(() => g.at(id, fn)), n = () => 1 + Math.floor(rng.uniform() * 60_000);
      attempt(() => g.found(u.id, `店${Math.floor(rng.uniform() * 1e6)}`, any(INDUSTRY_IDS)));
      on(() => g.collect(u.id)); on(() => g.hire(u.id, any(['sales', 'rd', 'mkt', 'fin', 'hr']))); on(() => g.train(u.id, any(['sales', 'rd']))); on(() => g.build(u.id)); on(() => g.ipo(u.id, 0.4)); on(() => g.raise(u.id, 0.25));
      if (c?.trouble && rng.uniform() < 0.6) on(() => handle(g, u.id, any([0, 1, 2]), rng.uniform() < 0.5));
      if (c?.offer) on(() => g.decide(u.id, any([0, 1, null])));
      if (c) on(() => pros.signMany(g, u.id, pros.bestPicks(g, u, c).map((p) => p.id)));
      for (let k = 0; k < 3; k++) { const p = any(g.meta.pros); on(any([() => pros.offer(g, u.id, p.id, round2(Math.max(p.pay * 1.2, pros.fairFor(g, u, p)) * (0.8 + rng.uniform()))), () => pros.buyout(g, u.id, p.id), () => pros.stir(g, u.id, p.id), () => { const x = g.meta.pros.find((k) => k.contest?.offers.some((o) => o.user === u.id)); if (x) pros.drop(g, u.id, x.id); }, () => pros.sign(g, u.id, p.id, round2(pros.askFor(g, u, p) * (0.7 + 0.4 * rng.uniform())))])); }
      for (const p of pros.prosOf(g, u.id).slice(0, 4)) on(any([() => pros.raise(g, u.id, p.id, round2(p.pay * 1.2)), () => pros.renew(g, u.id, p.id), () => pros.study(g, u.id, p.id), () => pros.stay(g, u.id, p.id), () => pros.toggleLock(g, u.id, p.id), () => pros.assign(g, u.id, p.id), () => pros.assign(g, u.id, p.id), () => (rng.uniform() < 0.3 ? pros.bench(g, u.id, p.id) : null), () => (rng.uniform() < 0.2 ? pros.letGo(g, u.id, p.id) : null)]));
      on(() => career.setHours(g, u.id, any([0, 1, 2, 3]))); if (rng.uniform() < 0.1) on(() => career.imageAd(g, u.id)); attempt(() => pros.setGuard(g, u.id, rng.uniform() < 0.6));
      on(() => money.borrow(g, u.id, n())); if (rng.uniform() < 0.05) on(() => money.cashOut(g, u.id, 0.1)); if (rng.uniform() < 0.05) on(() => money.buyBack(g, u.id, 0.05)); if (rng.uniform() < 0.3) on(() => money.repay(g, u.id, n()));
      attempt(() => money.setGroup(g, u.id, `集團${u.id}`, { i: 'cat', c: 0, s: 0 })); if (rng.uniform() < 0.1) on(() => money.setForSale(g, u.id, true)); if (rng.uniform() < 0.02) on(() => money.sellToFund(g, u.id));
      attempt(() => money.buyCompany(g, u.id, t.id)); attempt(() => g.trade(u.id, t.id, any(['buy', 'sell']), n() % 400 + 1)); attempt(() => g.placeOrder(u.id, t.id, any(['buy', 'sell']), 5, g.price(t) || 1));
      attempt(() => money.launch(g, u.id, t.id)); for (const b of g.meta.battles) { attempt(() => money.vote(g, u.id, b.id, any(['atk', 'def']))); attempt(() => money.campaign(g, u.id, b.id, any(['atk', 'def']), n() % 5000 + 1)); }
      for (const k of [...g.meta.claims]) attempt(() => money.claimShares(g, u.id, k.companyId));
      if (rng.uniform() < 0.2) attempt(() => pol.buyAd(g, u.id, t.id, rng.uniform() < 0.4, any(['whisper', 'front', 'blitz']), rng.uniform() < 0.3));
      attempt(() => pol.donate(g, u.id, any(['chill', 'grind']), n() % 8000 + 1000, rng.uniform() < 0.1)); if (rng.uniform() < 0.2) attempt(() => pol.audit(g, u.id, t.id)); on(() => any([pol.shield, pol.contract, pol.bailout, pol.investigate])(g, u.id));
      const vc = g.studioOf(v.id); if (vc) { on(() => pol.propose(g, u.id, vc.id)); if (rng.uniform() < 0.05) on(() => pol.betray(g, u.id, vc.id)); } for (const p of g.meta.pacts.filter((x) => !x.ok)) attempt(() => pol.replyPact(g, u.id, p.by, rng.uniform() < 0.8));
      if (rng.uniform() < 0.1) on(() => any([shop.sprint, shop.finish, shop.insure, shop.buyPass])(g, u.id)); on(() => setTower(g, u.id, 'gold'));
    }
    assert.equal(broken(g), null, `第 ${h} 小時`);
    for (const u of us) {
      const fines = g.dirty.ledger.reduce((n, l) => n + (l.kind === 'fine' && l.userId === u.id ? l.amount : 0), 0); assert.ok(u.cash >= fines - 0.01, `${u.name} 現金 ${u.cash}，只有罰款能扣成負的`); assert.ok(u.gems >= 0 && u.favor >= 0);
      const list = g.studiosOf(u.id), team = list.flatMap((c) => c.team.map((m) => m.pro));
      assert.equal(new Set(team).size, team.length, '同一位人才不會同時在兩間公司');
      const own = pros.prosOf(g, u.id); for (const t of TALENTS) assert.ok(own.filter((p) => p.talent === t.id).length <= CAREER.same, `${t.name} 超過上限`);
      for (const k of ['R', 'SR'] as const) { const key = `${u.id}${k}`, was = held.get(key) ?? { n: 0, firms: 0 }, n = pros.countOf(g, u.id, k); assert.ok(n <= Math.max(was.n, mostOf(k, Math.max(was.firms, list.length))), `${u.name} 的 ${k} 有 ${n} 位，超過上限`); held.set(key, { n, firms: list.length }); } // 公司變少時可以超過，但不能再變多
      for (const p of own) assert.ok(p.at === null || list.some((c) => c.id === p.at && c.team.some((m) => m.pro === p.id && m.id === p.talent && m.pay === p.pay && m.star === pros.starsOf(p))), '公司名單跟人才池一致'); assert.equal(own.filter((p) => p.at !== null).length, team.length);
      assert.ok(list.length <= SLOTS.length);
      for (const c of list) { assert.ok(headcount(c) <= seats(c.floors)); assert.ok(c.loan >= 0 && c.due >= 0); if (c.status === 'listed') { assert.ok(c.founderShares >= 0 && c.founderShares <= c.shares); assert.ok(g.heldTotal(c.id) <= g.float(c), `${c.name} 持股超過流通股`); } }
    }
    for (const t of TALENTS.filter((x) => x.rarity !== 'R')) assert.equal(g.meta.pros.filter((p) => p.talent === t.id).length, t.rarity === 'SSR' ? 1 : 2, `${t.name} 的人數不對`);
    // 稀有人才可以一直請，一樣的最多 5 位；城市裡沒有玩家老闆的人（找工作、休息、電腦公司）平常六七十位，有公司倒閉時會多一批，兩天內散掉
    const loose = g.meta.pros.filter((p) => p.owner === null).length; assert.ok(loose < 250, `人才池越來越大 ${loose}`);
    assert.ok(g.active().filter((c) => c.kind === 'npc' && c.status === 'listed').length >= CFG.minNpc - 1);
  }
  const s = us.map((u) => u.stats), sum = (k: keyof (typeof s)[number]) => s.reduce((a, x) => a + x[k], 0);
  for (const k of ['borrow', 'sign', 'poach', 'won', 'ad', 'donate', 'favor', 'pact', 'deal', 'fight'] as const) assert.ok(sum(k) > 0, `沒有測到 ${k}`);
});

test('老闆套現：照市價扣 5% 稅拿到個人現金，持股變少；不能掏到低於 15%，不限次數；剛接手 3 天內不行', () => {
  const g = world(), { u, c } = boss(g, '甲', { pct: 0.4 }), worth = g.networth(u.id), cash = u.cash, own = c.founderShares;
  throws(() => money.cashOut(g, u.id, 0.3), /5% 到 20%/);
  const r = money.cashOut(g, u.id, 0.2);
  assert.ok(Math.abs(u.cash - cash - r.got) < 0.02);
  assert.ok(Math.abs((own - c.founderShares) / c.shares - 0.2) < 0.001 && c.founderShares / c.shares < 0.5);
  assert.ok(money.contestable(c));
  assert.ok(g.networth(u.id) < worth && g.networth(u.id) > worth - r.got * 0.1, '只少了稅');
  money.cashOut(g, u.id, 0.2); // 馬上可以再賣一次
  throws(() => money.cashOut(g, u.id, 0.2), /低於 15%/);
  c.dealAt = g.meta.now - 3 * DAY + 1; throws(() => money.cashOut(g, u.id, 0.05), /剛接手的公司 3 天後/);
  c.dealAt = g.meta.now - 3 * DAY; money.cashOut(g, u.id, 0.05);
});
test('套現的價格跟賣公司一樣：先讓員工離開再套現，拿到的錢會跟著變少', () => {
  const g = world(), { u, c } = boss(g, '甲'), full = money.ownerPrice(g, c);
  c.people = c.people.slice(0, 5); g.recount(c);
  const now = money.ownerPrice(g, c), n = Math.floor(c.shares * 0.1);
  assert.ok(now < full * 0.8 && now < Math.min(g.price(c), g.average(c)), `${full} → ${now}`);
  assert.equal(money.cashOut(g, u.id, 0.1).got, round2(n * now * 0.95));
  c.loan = 1e9; throws(() => money.cashOut(g, u.id, 0.1), /不值錢/);
});
test('老闆買回散戶的股票：總股數不變，錢不進公司；其他玩家的持股動不到，不限次數，外面至少留 10%', () => {
  const g = world(), { u, c } = boss(g, '甲', { pct: 0.4, cash: 1e9 }), v = boss(g, '乙').u, { shares } = c, own = c.founderShares, treasury = c.treasury, price = g.price(c), cash = u.cash;
  g.setHolding(v.id, c.id, Math.floor(shares * 0.15), 1000);
  for (const bad of [0.005, -1, 1.1, NaN, '0.1']) throws(() => money.buyBack(g, u.id, bad), /最少買回 1%/);
  const r = money.buyBack(g, u.id, 0.1);
  assert.equal(c.shares, shares); assert.equal(c.founderShares, own + r.qty); assert.equal(c.treasury, treasury); assert.equal(g.price(c), price);
  assert.ok(Math.abs(cash - u.cash - r.cost) < 0.02 && r.cost >= r.qty * price * 1.0999);
  money.buyBack(g, u.id, 0.1); // 馬上可以再買
  throws(() => money.buyBack(g, u.id, 0.1), /最多只能再買回 5\.0%/); // 剩下的是乙的，買不走
  money.buyBack(g, u.id, 0.05);
  throws(() => money.buyBack(g, u.id, 0.01), /散戶手上沒有股票/);
  assert.equal(g.holding(v.id, c.id).qty, Math.floor(shares * 0.15)); assert.ok(g.heldTotal(c.id) <= g.float(c));
  g.setHolding(v.id, c.id, 0, 0); money.buyBack(g, u.id, 0.05);
  throws(() => money.buyBack(g, u.id, 0.01), /外面至少要留 10%/); assert.ok(g.float(c) / shares >= 0.1);
});
test('公司現金是負的也能買回，不會動到負債和期限；買完倒閉拿不到便宜，別的帳號也收不到錢', () => {
  /** 公司負債時買回 pct（0＝不買），然後放到倒閉；回傳老闆與另一位股東最後的狀況。 */
  const end = (seed: number, cash: number, pct: number, insured: boolean) => {
    const g = world(seed), { u, c } = boss(g, '甲', { pct: 0.4, cash }), v = boss(g, '乙').u;
    g.setHolding(v.id, c.id, Math.floor(c.shares * 0.1), 1000);
    c.treasury = -1e7; c.pending = 0; c.debtUntil = g.meta.now + HOUR; u.insured = insured; u.aid = 50_000;
    const other = [v.cash, g.networth(v.id)], due = c.debtUntil;
    if (pct) { const r = money.buyBack(g, u.id, pct); assert.ok(r.cost > 0); assert.deepEqual([c.treasury, c.debtUntil], [-1e7, due]); }
    assert.deepEqual([v.cash, g.networth(v.id)], other, '錢沒有流到別的帳號');
    g.goBust(c, '{c}倒了');
    return { worth: g.networth(u.id), own: g.ownWorth(u), growth: g.growth(u.id), other: g.networth(v.id), saved: u.saved };
  };
  for (const seed of [1, 2, 3]) for (const cash of [40_000, 150_000, 1e6, 5e6]) for (const insured of [false, true]) for (const pct of [0.01, 0.1, 0.3]) {
    const no = end(seed, cash, 0, insured); let yes; try { yes = end(seed, cash, pct, insured); } catch (e) { if (e instanceof GameError && /現金不夠/.test(e.message)) continue; throw e; }
    assert.ok(yes.worth <= no.worth && yes.own <= no.own && yes.growth <= no.growth + 1e-9, `${cash} ${pct} ${JSON.stringify([no, yes])}`);
    assert.equal(yes.other, no.other); assert.deepEqual(yes.saved, no.saved);
  }
});
test('突襲還是搶得到：買到 15% 馬上開戰，老闆就不能再買回或靠投錢增加持股', () => {
  const g = world(), { u, c } = boss(g, '甲', { pct: 0.4, cash: 1e9 }), a = boss(g, '乙', { cash: 1e9 }).u;
  money.cashOut(g, u.id, 0.2);
  g.trade(a.id, c.id, 'buy', Math.ceil(c.shares * 0.16)); money.launch(g, a.id, c.id);
  const own = c.founderShares, all = c.shares;
  throws(() => money.buyBack(g, u.id, 0.1), /經營權大戰期間/); g.inject(u.id, 1e6);
  assert.equal(c.founderShares, own); assert.equal(c.shares, all);
});
test('投進上市公司再套現拿不回本錢：投多少都虧，股價漲了別的股東也分到', () => {
  const g = world(), { u } = boss(g, '甲', { pct: 0.4, cash: 3e6 }), h = world(), b = boss(h, '甲', { pct: 0.4, cash: 3e6 });
  g.inject(u.id, 2e6); later(g, 3 * DAY); later(h, 3 * DAY);
  const extra = [0.2, 0.2].reduce((n, p) => n + money.cashOut(g, u.id, p).got - money.cashOut(h, b.u.id, p).got, 0);
  assert.ok(extra > 0 && extra < 2e6 * 0.45, `投 200 萬只多拿回 ${extra}`);
});
test('買回不能撿便宜：股價被打低、人才先調走、套現後股價下跌，都照 7 天內最高的價錢算；馬上轉手一定虧', () => {
  const g = world(), { c } = boss(g, '甲', { cash: 1e9 }), full = money.backPrice(g, c);
  c.lp -= 0.5; c.mean -= 0.4; assert.equal(money.backPrice(g, c), full);
  c.people = c.people.slice(0, 5); g.recount(c); c.ema = g.steady(c); assert.ok(money.backPrice(g, c) >= Math.exp(c.peak.v) * 1.0999 && g.price(c) < Math.exp(c.peak.v) * 0.7, '還是照跌之前的均價');
  const g2 = world(), b = boss(g2, '乙', { cash: 1e9 }), before = b.u.cash;
  money.buyBack(g2, b.u.id, 0.1); money.cashOut(g2, b.u.id, 0.1); assert.ok(b.u.cash < before);
  c.peak.t = g.meta.now - 8 * DAY; later(g, HOUR); assert.ok(Math.abs(c.peak.v - (c.mean - c.tideMean)) < 0.05, '超過 7 天就重新算');
});
test('買回的時機：大戰、下市警告、催收、掛牌、剛買過自家新聞時不行；沒上市、現金不夠也不行', () => {
  const g = world(), { u, c } = boss(g, '甲', { pct: 0.4, cash: 1e9 }), no = (msg: RegExp, on: () => void, off: () => void) => { on(); throws(() => money.buyBack(g, u.id, 0.05), msg); off(); };
  no(/下市警告/, () => { c.warnUntil = 1; }, () => { c.warnUntil = 0; });
  no(/銀行催收中/, () => { c.callUntil = c.debtUntil = 1; }, () => { c.callUntil = c.debtUntil = 0; });
  no(/掛牌/, () => { c.forSale = true; }, () => { c.forSale = false; });
  no(/經營權大戰/, () => { g.meta.battles.push({ id: 1, companyId: c.id, attacker: 99, until: Infinity, spend: { atk: {}, def: {} }, votes: {} }); }, () => { g.meta.battles = []; });
  no(/現金不夠/, () => { u.cash = 10; }, () => { u.cash = 1e9; });
  pol.buyAd(g, u.id, c.id, true, 'whisper'); throws(() => money.buyBack(g, u.id, 0.05), /剛買過自家的新聞/); g.meta.ads = [];
  money.buyBack(g, u.id, 0.05);
  const w = g.addUser('新人'); g.found(w.id, '小店', 'food'); throws(() => money.buyBack(g, w.id, 0.05), /上市後/);
});
test('同名的加成重新計時，不會疊加；保底選項不會標成會負債', () => {
  const g = world(), { u, c } = boss(g, '甲');
  g.addBuff(c, '搶到對手的客人', 0.1, 12); g.addBuff(c, '搶到對手的客人', 0.1, 12);
  assert.equal(c.buffs.length, 1);
  c.treasury = -100; c.debtUntil = g.meta.now + DAY;
  c.offer = { gamble: 0, until: g.meta.now + HOUR, base: 1000 };
  const v = g.offerView(c)!; assert.equal(v.choices[0]!.debt, false); assert.equal(v.choices[1]!.debt, true);
  void u;
});

test('每個職位至少兩位傳說；每位人才都有卡面造型，代號與名字不重複', () => {
  for (const d of DEPT_IDS) assert.ok(TALENTS.filter((x) => x.rarity === 'SSR' && x.dept === d).length >= 2, d);
  const looks = readFileSync(new URL('../web/src/portrait.ts', import.meta.url), 'utf8');
  for (const x of TALENTS) assert.match(looks, new RegExp(`^  ${x.id}: \\{`, 'm'), `${x.name} 沒有卡面`);
  assert.equal(new Set(TALENTS.map((x) => x.id)).size, TALENTS.length); assert.equal(new Set(TALENTS.map((x) => x.name)).size, TALENTS.length);
});


// ───────── 人才網 ─────────

test('公司形象：好公司比較多人主動應徵，形象廣告一天一次，壞消息會扣形象', () => {
  assert.ok(walkRate(85) > walkRate(50) * 2 && walkRate(50) > walkRate(20) * 2);
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'); a.c.treasury = 1e6; const before = a.c.brand;
  career.imageAd(g, a.u.id); assert.ok(a.c.brand > before); throws(() => career.imageAd(g, a.u.id), /一天只能/);
  const x = a.c.brand; rig(g, [0.5, 0.99], () => pol.buyAd(g, b.u.id, a.c.id, false, 'whisper')); assert.ok(a.c.brand < x);
  for (let i = 0; i < 30 * 24; i++) { a.c.brand = 95; g.advance(g.meta.now + HOUR); assert.ok(g.meta.pros.filter((p) => p.eye?.user === a.u.id).length <= 1); }
  assert.match(notes(g, a.u), /主動來應徵/);
});

test('工時：爆肝剛開始賺很多，累了就沒效果；準時下班會恢復', () => {
  const g = world(), a = boss(g, '甲'), base = g.rate(a.c);
  career.setHours(g, a.u.id, 3); assert.ok(g.rate(a.c) > base * 1.15); for (const bad of [4, -1, 1.5, '1', null]) throws(() => career.setHours(g, a.u.id, bad), /沒有這種工時/);
  g.advance(g.meta.now + 4 * DAY); assert.ok(a.c.tired > 95); assert.equal(overtime(3, 100), 0);
  career.setHours(g, a.u.id, 0); g.advance(g.meta.now + 2 * DAY); assert.ok(a.c.tired < 15);
});


// ───────── 收成時顯示貸款還了多少 ─────────

/** 收成 1000，不讓時間前進，數字才好對。 */
const reap = (g: Game, u: User, c: Company) => { c.pending = 1000; const fund = c.treasury, cash = u.cash, r = g.collect(u.id); assert.equal(r.treasury, round2(c.treasury - fund), '公司現金是還款後真正多的'); assert.equal(r.income, round2(u.cash - cash), '個人收入是真正入帳的'); return r; };
const small = (g: Game, name: string) => { const u = g.addUser(name), c = g.found(u.id, `${name}小店`, 'food'); return { u, c }; };

test('收成回報自動還款：這次還多少、已經還多少、還欠多少，加起來等於收成的錢', () => {
  const g = world(), { u, c } = small(g, '甲');
  assert.equal(reap(g, u, c).loan, null, '沒有貸款就不寫');
  money.borrow(g, u.id, 2000);
  let r = reap(g, u, c);
  assert.deepEqual(r.loan, { paid: 210, repaid: 210, owed: 1790 }); assert.equal(r.treasury + r.income + r.loan!.paid, 1000);
  money.setAutoPay(g, u.id, false); assert.equal(reap(g, u, c).loan, null, '沒開自動還款就不寫'); money.setAutoPay(g, u.id, true);
  money.repay(g, u.id, 500); assert.equal(c.repaid, 710, '手動還款也算已還');
  money.borrow(g, u.id, 1000); assert.equal(c.repaid, 710, '還沒還清又再借，加進同一筆');
  r = reap(g, u, c); assert.deepEqual(r.loan, { paid: 210, repaid: 920, owed: 2080 }); assert.equal(r.loan!.repaid + r.loan!.owed, 3000);
  g.touch(u.id); g.advance(g.meta.now + HOUR); assert.ok((c.repaid as number) === 920 && c.loan > 2080, '利息加在總額，不會讓已還的變少');
  c.loan = 100; r = reap(g, u, c); assert.deepEqual(r.loan, { paid: 100, repaid: 1020, owed: 0 }, '剛好還清');
  assert.equal(reap(g, u, c).loan, null);
  money.borrow(g, u.id, 1000); assert.equal(c.repaid, 0, '還清後再借，重新算');
});

test('收成先繳罰款、還股東的錢，回報的公司現金也跟著變少；月卡多給的算進個人收入', () => {
  const g = world(), { u, c } = small(g, '甲'); money.borrow(g, u.id, 1000); c.treasury = 0; c.due = 600; u.passUntil = g.meta.now + DAY;
  const r = reap(g, u, c); assert.equal(r.due, 600); assert.equal(r.loan!.paid, 100, '剩多少還多少'); assert.equal(r.treasury, 0); assert.equal(r.income, 300 * (1 + SHOP.passBonus));
});

test('全部收成：每間公司的還款加起來；自動收成也會記進已還', () => {
  const g = world(), { u, c } = boss(g, '甲'), d = g.found(u.id, '第二間', 'farm');
  for (const x of [c, d]) { g.at(x.id, () => money.borrow(g, u.id, 1000)); x.pending = 1000; }
  assert.deepEqual(g.collectAll(u.id).loan, { paid: 420, repaid: 420, owed: 1580 });
  d.pending = 1000; g.at(d.id, () => g.collect(u.id, true)); assert.equal(d.repaid, 420);
});

// ───────── 發員工獎金 ─────────

test('全公司發獎金：付一天薪水的幾成，形象和每位人才的忠誠照比例加，一天一次', () => {
  const g = world(), a = boss(g, '甲'), p = stage(g, 'million', a.c, { loy: 60 }), out = stage(g, 'curie', null); a.c.treasury = 1e6; a.c.brand = 50;
  const cost = Math.round(payroll(a.c) * 24 * 0.5);
  for (const bad of [0, 101, 0.9, -5, '50', null, NaN]) throws(() => career.bonusAll(g, a.u.id, bad), /1～100%/);
  career.bonusAll(g, a.u.id, 50);
  assert.equal(a.c.treasury, 1e6 - cost); assert.equal(a.c.brand, 55); assert.equal(p.loy, 65); assert.equal(out.loy, 60, '不是自己的人不會加');
  career.bonusAll(g, a.u.id, 50); assert.deepEqual([a.c.brand, p.loy], [60, 70]);
  a.c.brand = 97; p.loy = 99; career.bonusAll(g, a.u.id, 100); assert.equal(a.c.brand, 100); assert.equal(p.loy, 100);
  const left = a.c.treasury; throws(() => career.bonusAll(g, a.u.id, 100), /都滿了/); assert.equal(a.c.treasury, left, '沒效果就不扣錢');
});

test('單獨發獎金：只加那個人的忠誠，公司形象和別人不變；換老闆後重新算', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), p = stage(g, 'million', a.c, { loy: 50, pay: 10 }), q = stage(g, 'curie', a.c, { loy: 50 }); a.c.treasury = 1e6; const { brand } = a.c;
  assert.deepEqual(pros.bonusPro(g, a.u.id, p.id, 25), { cost: 60, loy: 5, stay: false });
  assert.equal(p.loy, 55); assert.equal(q.loy, 50); assert.equal(a.c.brand, brand); assert.equal(a.c.treasury, 1e6 - 60);
  for (let i = 0; i < 3; i++) pros.bonusPro(g, a.u.id, p.id, 100); assert.equal(p.loy, 100); throws(() => pros.bonusPro(g, a.u.id, p.id, 100), /已經滿了/); throws(() => pros.bonusPro(g, b.u.id, p.id, 100), /./);
  a.c.treasury = 10; const cash = a.u.cash; throws(() => pros.bonusPro(g, a.u.id, q.id, 100), /公司現金不夠/); assert.equal(q.loy, 50);
  pros.bonusPro(g, a.u.id, q.id, 100, true); assert.equal(q.loy, 70); assert.ok(a.u.cash < cash, '不夠的用個人現金補');
});

test('想離職的機率不疊加：再發比較少不會讓效果變差，也不能用 1% 一直延長', () => {
  const g = world(), a = boss(g, '甲'), p = a.c.people[0]!, start = g.meta.now; a.c.treasury = 1e6;
  career.bonusPerson(g, a.u.id, p.id, 60); throws(() => career.bonusPerson(g, a.u.id, p.id, 1), /上次的獎金還有效/); career.bonusPerson(g, a.u.id, p.id, 100); assert.equal(calmNow(p.bonus, start), 1);
  career.bonusAll(g, a.u.id, 100); for (const d of [1, 2]) { g.meta.now = start + d * DAY; career.bonusAll(g, a.u.id, 1); assert.equal(calmNow(a.c.bonus, g.meta.now), 0.5); }
  g.meta.now = start + 3 * DAY; assert.equal(calmNow(a.c.bonus, g.meta.now), 0); assert.equal(calmNow(p.bonus, g.meta.now), 0); career.bonusPerson(g, a.u.id, p.id, 1); assert.equal(calmNow(p.bonus, g.meta.now), 0.01);
});

test('想離職的人：有點想走發滿 100% 才留得住，很想走和心意已決留不住，留不住不扣錢', () => {
  const g = world(), a = boss(g, '甲'), p = stage(g, 'million', a.c, { loy: 30, pay: 10 }); a.c.treasury = 1e6;
  const quit = (level: 0 | 1 | 2) => Object.assign(p, { quit: 12, level, contest: { why: 'quit', until: g.meta.now + HOUR, offers: [] } });
  for (const [level, re] of [[1, /加薪才留得住/], [2, /心意已決/]] as const) { quit(level); throws(() => pros.bonusPro(g, a.u.id, p.id, 100), re); }
  quit(0); throws(() => pros.bonusPro(g, a.u.id, p.id, 99), /100%/); assert.equal(a.c.treasury, 1e6);
  pros.bonusPro(g, a.u.id, p.id, 100); assert.equal(p.quit, 0); assert.equal(p.contest, null); assert.equal(p.pay, 10, '薪水不變'); assert.equal(p.loy, 50);
  const [x, y] = a.c.people, lean = (id: number, level: 0 | 1 | 2) => ({ id, level, until: g.meta.now + HOUR, why: '', up: 1 }); a.c.leaving = [lean(x!.id, 0), lean(y!.id, 1)]; const { brand } = a.c, fund = a.c.treasury;
  throws(() => career.bonusPerson(g, a.u.id, x!.id, 50), /100%/); throws(() => career.bonusPerson(g, a.u.id, y!.id, 100), /加薪/); throws(() => career.bonusPerson(g, a.u.id, 9999, 100), /找不到/); assert.equal(a.c.treasury, fund);
  assert.equal(career.bonusPerson(g, a.u.id, x!.id, 100).stay, true); assert.deepEqual(a.c.leaving.map((k) => k.id), [y!.id]); assert.equal(a.c.brand, brand);
});

test('一般員工領了 100% 獎金，三天內不會想離職，之後恢復；全公司發滿少一半', () => {
  const run = (set: (c: Company, now: number) => void) => { const g = world(), a = boss(g, '甲'); let n = 0; for (let i = 0; i < 60 * 24; i++) { a.c.tired = 100; a.c.leaving = []; a.c.trouble = null; g.touch(a.u.id); set(a.c, g.meta.now); g.advance(g.meta.now + HOUR); n += a.c.leaving.length; } return n; };
  const usual = run(() => {}), half = run((c, now) => { c.bonus = { at: now, calm: 0.5 }; });
  assert.equal(run((c, now) => { for (const p of c.people) p.bonus = { at: now, calm: 1 }; }), 0);
  assert.ok(run((c, now) => { for (const p of c.people) p.bonus = { at: now - 3 * DAY - HOUR, calm: 1 }; }) > 0, '過期就恢復');
  assert.ok(half > usual * 0.3 && half < usual * 0.72, `${half}／${usual}`);
});

test('選舉說明：好處的文字和實際數字一致', () => {
  assert.deepEqual(PARTIES.chill.perks, [['離線多累積', '4 小時'], ['貸款利率', '打 75 折']]);
  assert.deepEqual(PARTIES.grind.perks, [['全城營收', '+6%'], ['加蓋快', '20%']]);
  const g = world(), a = boss(g, '甲', { cash: 5e5 });
  g.meta.gov.gifts[a.u.id] = { chill: GOV.swayHalf, grind: 0, early: { chill: 0, grind: 0 } };
  assert.ok(Math.abs(pol.poll(g) - 0.5 - GOV.sway / 2) < 1e-9);
});
