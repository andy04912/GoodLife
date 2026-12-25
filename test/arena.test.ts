// 對抗玩法：人才挖角、銀行、買賣公司、經營權、媒體、政府、結盟、鑽石。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ADS, ARENA, BANK, DEAL, GEMS, GOV, GROUP, LISTED, MEDIA, POACH, SHOP, SLOTS, adCost, copiesOf, dogBonus, favorOf, signingFee } from '../shared/arena.ts';
import { CFG, DAY, DEPT_IDS, HOUR, INDUSTRY_IDS, execPrice, headcount, round2, seats } from '../shared/economy.ts';
import { GOALS } from '../shared/goals.ts';
import { TALENTS, basePay, shared } from '../shared/talents.ts';
import { Game, GameError, broken, makeRng, type Company, type User } from '../server/game.ts';
import * as money from '../server/money.ts';
import * as pol from '../server/politics.ts';
import * as career from '../server/career.ts';
import { CAREER, askPay, dealChance, overtime, walkRate } from '../shared/career.ts';
import * as roster from '../server/roster.ts';
import * as shop from '../server/shop.ts';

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
  u.cash = u.purse = cash;
  u.goals = GOALS.map((x) => x.id); // 成就獎勵的履歷不要干擾計算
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

// ───────── 人才 ─────────

test('傳說全城只有一位、史詩每兩人一位、稀有不限量', () => {
  assert.deepEqual([copiesOf('SSR', 50), copiesOf('SR', 1), copiesOf('SR', 10), copiesOf('SR', 11), copiesOf('R', 3)], [1, 1, 5, 6, Infinity]);
  const g = world(5), us = Array.from({ length: 6 }, (_, i) => g.addUser(`玩家${i}`));
  let leads = 0;
  for (const u of us) { u.createdAt -= 30 * DAY; u.resumes = 400; for (let i = 0; i < 40; i++) roster.draw(g, u.id, 10); leads += u.leads.length; g.advance(g.meta.now + DAY); }
  for (const t of TALENTS.filter((x) => shared(x.id))) {
    const n = us.filter((u) => roster.holds(u, t.id)).length;
    assert.ok(n <= copiesOf(t.rarity, 6), `${t.name} ${n}`);
  }
  assert.ok(leads > 0, '會抽到別人的員工');
});

test('挖角：對方沒回應就跳槽，星等留在原主人那裡，挖回來再加一星', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙');
  a.u.talents = { jobs: 3 }; a.u.guard = false; g.assign(a.u.id, 'jobs');
  b.u.leads.push({ talent: 'jobs', from: a.u.id, until: g.meta.now + DAY });
  b.c.treasury = 1e6; g.fund(b.c, 0, '測試');
  throws(() => roster.bid(g, b.u.id, 'jobs', a.u.id, 15), /至少要開到每小時 17.5/);
  const fund = b.c.treasury, r = roster.bid(g, b.u.id, 'jobs', a.u.id, 30);
  assert.equal(r.state, 'waiting');
  assert.ok(b.c.treasury < fund - 30 * POACH.signing, '簽約金先付');
  assert.match(notes(g, a.u), /挖你的假伯斯/);
  throws(() => roster.bid(g, b.u.id, 'jobs', a.u.id, 40), /已經過了/);
  throws(() => roster.release(g, a.u.id, 'jobs'), /正在挖他/);
  g.advance(g.meta.now + POACH.answerMs + 1000);
  assert.ok(!roster.holds(a.u, 'jobs') && roster.holds(b.u, 'jobs'));
  assert.equal(b.u.talents.jobs, 1); assert.equal(a.u.talents.jobs, 3);
  assert.deepEqual(b.c.team, [{ id: 'jobs', star: 1, pay: 30 }], '直接到公司報到');
  assert.equal(a.c.team.length, 0);
  assert.equal(a.u.resumes, 10 + POACH.sorry.SSR);
  throws(() => g.assign(a.u.id, 'jobs'), /不在你手上/);
  // 挖回來
  g.advance(g.meta.now + 2 * DAY);
  b.u.guard = false;
  a.u.leads.push({ talent: 'jobs', from: b.u.id, until: g.meta.now + DAY }); a.c.treasury = 1e6;
  throws(() => roster.bid(g, a.u.id, 'jobs', b.u.id, 50), /還有合約/); b.u.bonds.jobs!.until = 0;
  roster.bid(g, a.u.id, 'jobs', b.u.id, 50);
  roster.answer(g, b.u.id, g.meta.poaches[0]!.id, false);
  assert.equal(a.u.talents.jobs, 4);
  assert.equal(a.c.team.find((m) => m.id === 'jobs')!.star, 4);
});

test('加薪留人：自動或手動，薪水永久變貴、簽約金退回並換回履歷', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙');
  a.u.talents = { million: 1 }; g.assign(a.u.id, 'million');
  const limit = roster.guardLimit(g, a.u, 'million');
  assert.ok(limit > basePay('million') * 2, `貢獻大的人自動留人上限比較高：${limit}`);
  b.c.treasury = 1e6;
  const lead = () => b.u.leads.push({ talent: 'million', from: a.u.id, until: g.meta.now + DAY });
  lead();
  const r1 = roster.bid(g, b.u.id, 'million', a.u.id, 20);
  assert.equal(r1.state, 'kept');
  assert.equal(b.c.treasury, 1e6); assert.equal(b.u.resumes, 10 + POACH.swap.SR);
  assert.equal(a.c.team[0]!.pay, 20); assert.equal(a.u.pay.million, 20);
  lead();
  throws(() => roster.bid(g, b.u.id, 'million', a.u.id, 1000), /挖不到/);
  g.advance(g.meta.now + POACH.settleMs + HOUR); lead(); a.u.bonds.million!.until = 0;
  assert.equal(roster.bid(g, b.u.id, 'million', a.u.id, round2(limit + 500)).state, 'waiting');
  roster.answer(g, a.u.id, g.meta.poaches[0]!.id, true);
  assert.ok(roster.holds(a.u, 'million') && a.c.team[0]!.pay! > limit);
  assert.equal(g.meta.poaches.length, 0);
});

test('保護期、鎖定、剛被挖過的人都挖不到；在家待業的直接跳槽', (t) => {
  withRookie(t);
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), rookie = g.addUser('新手');
  a.u.talents = { jobs: 1, newton: 1 }; rookie.talents = { zhuge: 1 }; b.c.treasury = 1e6;
  const lead = (id: string, from: number) => b.u.leads.push({ talent: id, from, until: g.meta.now + DAY });
  roster.toggleLock(g, a.u.id, 'jobs'); lead('jobs', a.u.id); lead('zhuge', rookie.id); lead('newton', a.u.id);
  throws(() => roster.bid(g, b.u.id, 'jobs', a.u.id, 100), /挖不到/);
  throws(() => roster.bid(g, b.u.id, 'zhuge', rookie.id, 100), /挖不到/);
  assert.equal(roster.bid(g, b.u.id, 'newton', a.u.id, 20).state, 'won');
  assert.ok(b.c.team.some((m) => m.id === 'newton'));
  a.u.talents.einstein = 1; lead('einstein', a.u.id);
  throws(() => roster.bid(g, b.u.id, 'einstein', a.u.id, 20), /挖不到/); // 一天最多被挖走一位
  throws(() => roster.toggleLock(g, a.u.id, 'ontime'), /不需要/);
  const n = b.u.resumes;
  assert.equal(roster.dropLead(g, b.u.id, 'einstein', a.u.id).refund, POACH.swap.SSR);
  assert.equal(b.u.resumes, n + POACH.swap.SSR);
  // 沒處理的機會到期自動換成履歷
  const left = b.u.leads.length; g.advance(g.meta.now + 2 * DAY);
  assert.equal(b.u.leads.filter((l) => l.from).length, 0); assert.ok(left > 0 && b.u.resumes > n + POACH.swap.SSR);
});

test('抽卡平均退回的履歷少於 1 份，不能無限抽', () => {
  const g = world(9), us = Array.from({ length: 8 }, (_, i) => g.addUser(`玩家${i}`));
  for (const u of us) { u.createdAt -= 30 * DAY; u.talents = Object.fromEntries(TALENTS.map((t) => [t.id, 5])); u.away = TALENTS.filter((t) => shared(t.id)).map((t) => t.id); }
  let drawn = 0;
  const u = us[0]!;
  for (let i = 0; i < 400; i++) { u.resumes += 10; const before = u.resumes; roster.draw(g, u.id, 10); for (const l of [...u.leads]) roster.dropLead(g, u.id, l.talent, l.from); drawn += u.resumes - (before - 10); }
  assert.ok(drawn / 4000 < 0.75, `每抽平均退 ${drawn / 4000}`);
});

// ───────── 銀行 ─────────

test('借款不改變總資產；計息、還款、上限', () => {
  const g = world(), { u, c } = boss(g, '甲'), worth = g.networth(u.id), left = money.creditLeft(g, c);
  assert.ok(Math.abs(left - money.collateral(g, c) * BANK.limit.listed) < 2);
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

test('照上限借款後離線兩天，沒人攻擊就不會被催收', () => {
  let called = 0;
  for (let i = 0; i < 8; i++) {
    const g = world(40 + i), { u, c } = boss(g, '甲');
    g.meta.nextSwan = Infinity;
    later(g, DAY);
    money.borrow(g, u.id, money.creditLeft(g, c)); c.works += c.treasury; c.treasury = 0; // 全部花掉
    g.advance(g.meta.now + 2 * DAY);
    if (c.callUntil || c.founderShares / c.shares < 0.79) called++;
  }
  assert.ok(called <= 1, `${called}/8`);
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
  a.u.talents = { jobs: 5, million: 2 }; g.assign(a.u.id, 'jobs'); g.assign(a.u.id, 'million'); b.u.talents = { million: 1 };
  a.c.ema = g.steady(a.c); a.c.lp = a.c.mean = 9; const withTeam = money.salePrice(g, a.c), lp = Math.log(g.fairValue(a.c) / a.c.shares); g.recall(a.u.id, 'jobs'); assert.ok(money.salePrice(g, a.c) < withTeam * 0.95, '先把人才叫回家，估價立刻變低'); a.c.lp = a.c.mean = lp; g.assign(a.u.id, 'jobs');
  throws(() => money.buyCompany(g, b.u.id, a.c.id), /沒有要賣/);
  money.setForSale(g, a.u.id, true);
  assert.ok(money.salePrice(g, a.c) <= a.c.founderShares * g.price(a.c) + 1);
  const poor = g.addUser('人頭'); poor.createdAt -= 30 * DAY; poor.cash = 100_000;
  throws(() => money.buyCompany(g, poor.id, a.c.id), /現金不夠/);
  g.trade(b.u.id, a.c.id, 'buy', 10);
  const cash = a.u.cash, price = money.salePrice(g, a.c);
  money.buyCompany(g, b.u.id, a.c.id);
  assert.equal(a.c.ownerId, b.u.id);
  assert.ok(Math.abs(a.u.cash - cash - price * (1 - DEAL.tax)) < 0.02);
  assert.equal(g.holding(b.u.id, a.c.id).qty, 0, '原本的持股併進老闆股份');
  assert.ok(!roster.holds(a.u, 'jobs') && roster.holds(b.u, 'jobs') && b.u.talents.jobs === 5, '人才跟著公司走，星等不變');
  assert.deepEqual(a.c.team.map((m) => m.id), ['jobs']); assert.equal(b.u.talents.million, 2, '已經有的人才合併成升一星');
  throws(() => g.at(a.c.id, () => money.setForSale(g, b.u.id, true)), /3 天後/);
  assert.equal(money.slotFee(g, a.u), 0, '賣光了可以重新開始');
});

test('開局送的本金不能拿來買新聞或捐獻；賺到的錢可以，賠錢不會倒扣', () => {
  const g = world(), a = boss(g, '甲'), alt = boss(g, '人頭', { cash: 100_000 }), npc = g.active().find((c) => c.kind === 'npc')!;
  alt.u.purse = 0;
  throws(() => pol.buyAd(g, alt.u.id, a.c.id, false, 'whisper'), /出手預算/);
  throws(() => pol.donate(g, alt.u.id, 'chill', 5000), /最多還能捐 0/);
  alt.c.pending = 10_000; const r = g.collect(alt.u.id);
  assert.equal(alt.u.purse, r.income);
  g.trade(alt.u.id, npc.id, 'buy', 20); g.trade(alt.u.id, npc.id, 'sell', 20);
  assert.equal(alt.u.purse, r.income, '賠錢不倒扣');
  pol.donate(g, alt.u.id, 'chill', 1000);
  assert.equal(alt.u.purse, round2(r.income - 1000));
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
  throws(() => g.trade(a.u.id, npc.id, 'buy', 1), /24 小時內不能買賣/);
});
test('聯手更有效，但一天最多跌 35%，打滿後全城聲援、免疫兩天', () => {
  const g = world(), v = boss(g, '苦主'), gang = ['甲', '乙', '丙', '丁'].map((n) => boss(g, n, { cash: 5e6 }));
  const hit = (i: number) => rig(g, [0.5, 0.99], () => pol.buyAd(g, gang[i]!.u.id, v.c.id, false, 'blitz'));
  hit(0); const one = g.meta.ads.at(-1)!.hit;
  hit(1); const two = g.meta.ads.at(-1)!.hit;
  assert.ok(two > one * 1.2, `${one} ${two}`);
  assert.ok(g.meta.ads.reduce((n, a) => n + a.hit, 0) <= MEDIA.down + 1e-9);
  assert.ok(v.c.fansUntil > g.meta.now, '打滿就有人聲援');
  throws(() => hit(2), /全城都在聲援/);
  gang[0]!.u.favor = 10; throws(() => pol.audit(g, gang[0]!.u.id, v.c.id), /聲援/);
  assert.ok(g.factors(v.c).some((f) => f.name === '全城聲援'));
});
test('以小博大：小公司打大公司更有效；好消息一天最多 15%', () => {
  const g = world(), big = boss(g, '大', { cash: 5e6 }), small = boss(g, '小', { cash: 5e6, floors: 4 });
  small.c.shares /= 20; small.c.founderShares /= 20;
  const up = pol.quote(g, small.u, big.c, false).plans.front.hit[0], down = pol.quote(g, big.u, small.c, false).plans.front.hit[0];
  assert.ok(up > ADS.front.hit[0] && down < ADS.front.hit[0], `${up} ${down}`);
  for (let i = 0; i < 3; i++) { try { rig(g, [0.9, 0.99], () => pol.buyAd(g, big.u.id, big.c.id, true, 'blitz')); } catch (e) { assert.ok(e instanceof GameError); } }
  assert.ok(g.meta.ads.filter((a) => a.up).reduce((n, a) => n + a.hit, 0) <= MEDIA.up + 1e-9);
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

test('獻金換人情：拆單沒有好處，每週有上限，身家越大越貴', () => {
  const g = world(), a = boss(g, '甲', { cash: 5e5 }), b = boss(g, '乙', { cash: 5e5 }); g.meta.gov.ruling = 'chill';
  b.u.cash = a.u.cash;
  const one = pol.donate(g, a.u.id, 'chill', 20_000).gain;
  let many = 0; for (let i = 0; i < 20; i++) many += pol.donate(g, b.u.id, 'chill', 1000).gain;
  assert.ok(Math.abs(one - many) < 0.15, `${one} ${many}`);
  throws(() => pol.donate(g, a.u.id, 'chill', 1e6), /最多還能捐/);
  assert.ok(favorOf(9000, 1e5) > favorOf(9000, 2e7) * 3);
  assert.equal(pol.donate(g, a.u.id, 'grind', 5000).gain, 0, '在野黨要選贏才有');
});
test('選舉：週日晚上八點，押中在野黨人情加倍，舊人情打對折', () => {
  const g = world(), a = boss(g, '甲', { cash: 5e5 }); g.meta.gov.ruling = 'chill';
  assert.equal(new Date(g.meta.gov.term + 8 * HOUR).toISOString().slice(11, 16), '20:00');
  assert.equal(new Date(g.meta.gov.term + 8 * HOUR).getUTCDay(), 0);
  a.u.favor = 4; pol.donate(g, a.u.id, 'grind', 9000);
  const g2 = g.meta.gov.gifts[a.u.id]!; assert.equal(g2.early.grind, 9000);
  const old = g.rng.uniform; g.advance(g.meta.gov.term - 1000); g.rng.uniform = () => 0; g.advance(g.meta.now + 2000); g.rng.uniform = old;
  assert.equal(g.meta.gov.ruling, 'grind');
  assert.ok(Math.abs(a.u.favor - 2 - favorOf(9000, g.networth(a.u.id)) * GOV.underdogWin) < 0.3, `${a.u.favor}`);
  assert.ok(g.factors(a.c).some((f) => f.name === '衝衝衝黨執政'));
  assert.ok(g.meta.gov.term > g.meta.now + 6 * DAY);
});
test('查稅：罰款最多扣到零，沒借錢的公司被圍毆也不會倒閉', () => {
  const g = world(3), v = boss(g, '苦主'), gang = Array.from({ length: 6 }, (_, i) => boss(g, `打手${i}`, { cash: 5e6 })); g.meta.nextSwan = Infinity;
  v.c.treasury = 0;
  for (let d = 0; d < 10; d++) {
    for (const x of gang) { x.u.favor = 20; try { pol.audit(g, x.u.id, v.c.id); } catch (e) { assert.ok(e instanceof GameError); } try { pol.buyAd(g, x.u.id, v.c.id, false, 'blitz'); } catch (e) { assert.ok(e instanceof GameError); } }
    assert.ok(v.c.treasury >= 0 && v.c.pending >= 0);
    g.advance(g.meta.now + DAY);
  }
  assert.equal(v.c.status, 'listed'); assert.equal(v.u.busts, 0);
});
test('靠山擋一次查稅並抓到是誰；同一人三天內不能連查；標案與紓困', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'); a.u.favor = b.u.favor = 20;
  pol.shield(g, b.u.id);
  assert.equal(pol.audit(g, a.u.id, b.c.id).result, 'blocked'); assert.match(notes(g, b.u), /甲檢舉/);
  throws(() => pol.audit(g, a.u.id, b.c.id), /三天內只能/);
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
  throws(() => pol.buyAd(g, a.u.id, b.c.id, false, 'whisper'), /盟友/);
  a.u.favor = 9; throws(() => pol.audit(g, a.u.id, b.c.id), /盟友/);
  pol.betray(g, a.u.id, b.c.id);
  assert.equal(pol.pactBonus(g, b.c), 0); assert.ok(a.c.buffs.some((x) => x.pct < 0)); assert.equal(b.c.buffs.length, 0);
  assert.match(notes(g, b.u), /背刺/);
});

// ───────── 黑馬、加成 ─────────

test('黑馬加成連續遞減，每天固定；所有加成相加且有上限', () => {
  assert.deepEqual([dogBonus(0, 100), dogBonus(50, 100), dogBonus(100, 100), dogBonus(300, 100)], [0.5, 0.25, 0, 0]);
  const g = world(), a = boss(g, '甲', { cash: 9e6 }), b = boss(g, '乙', { cash: 9e6 }), s = g.addUser('小'), c = g.found(s.id, '小小公司', 'food');
  g.advance(Date.UTC(2026, 11, 24, 10));
  for (const u of [a.u, b.u, s]) g.touch(u.id);
  g.advance(Date.UTC(2026, 11, 24, 16) + 1000);
  assert.ok(s.dog > 0.4 && a.u.dog === 0, `${s.dog}`);
  for (let i = 0; i < 6; i++) g.addBuff(c, `加成${i}`, 0.3, 5);
  assert.ok(g.boost(c) <= 2.0001 && g.boost(c) > 1.7);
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
  const r = u.resumes; shop.buyResumes(g, u.id); assert.equal(u.resumes, r + SHOP.resumes); throws(() => shop.buyResumes(g, u.id), /每天最多/);
  shop.insure(g, u.id); throws(() => shop.insure(g, u.id), /已經有/);
  const npc = g.active().find((x) => x.kind === 'npc')!, cash = u.cash;
  rig(g, [0.5, 0.99], () => pol.buyAd(g, u.id, npc.id, true, 'whisper', true)); assert.equal(u.cash, cash, '用鑽石就不花現金');
  throws(() => pol.buyAd(g, u.id, npc.id, true, 'whisper', true), /每天最多 1 次/);
  assert.equal(pol.donate(g, u.id, 'chill', 0, true).gain, GOV.gemFavor);
  assert.equal(g.dirty.gems.reduce((n, x) => n + x.amount, 0), u.gems);
  // 月卡的分紅加成由系統付
  c.pending = 1000; const fund = c.treasury, res = g.collect(u.id); assert.equal(res.profit, 1000); assert.equal(c.treasury, round2(fund + 700));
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
  const qty = Math.floor(c.shares * 0.05), one = execPrice(100, 'buy', qty, c.shares);
  let paid = 0, prior = 0; for (let i = 0; i < 100; i++) { const q = qty / 100; paid += execPrice(100, 'buy', q, c.shares, prior) * q; prior += q; }
  assert.ok(Math.abs(paid / qty / one - 1) < 0.002);
  g.trade(u.id, c.id, 'buy', 100); assert.equal(g.prior(u.id, c.id, 'buy'), 100);
  g.advance(g.meta.now + CFG.slipMs + 1000); assert.equal(g.prior(u.id, c.id, 'buy'), 0);
});

test('大亂鬥 25 天：亂數操作所有玩法，數字不壞、現金不為負、狀態一致', () => {
  const g = world(77), us = Array.from({ length: 8 }, (_, i) => boss(g, `玩家${i}`, { cash: 1e6, pct: 0.35, industry: INDUSTRY_IDS[i % 8] }).u), rng = makeRng(9), any = <T>(a: T[]) => a[Math.floor(rng.uniform() * a.length)]!;
  const attempt = (fn: () => unknown) => { try { fn(); } catch (e) { if (!(e instanceof GameError)) throw e; } };
  for (const u of us) g.addGems(u, 3000, '測試');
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
      if (c?.offer) on(() => g.decide(u.id, any([0, 1, null])));
      attempt(() => roster.draw(g, u.id, u.resumes >= 10 ? 10 : 1));
      for (const id2 of Object.keys(u.talents).slice(0, 4)) on(() => g.assign(u.id, id2));
      for (const l of [...u.leads].slice(0, 2)) on(() => (rng.uniform() < 0.7 ? l.from ? any([() => roster.bid(g, u.id, l.talent, l.from, round2(roster.leadView(g, u, l).min * (1 + rng.uniform()))), () => career.buyout(g, u.id, l.talent), () => career.stir(g, u.id, l.talent)])() : career.sign(g, u.id, l.talent, round2(roster.askOf(g, u, l) * (0.7 + 0.4 * rng.uniform()))) : roster.dropLead(g, u.id, l.talent, l.from)));
      for (const p of g.meta.poaches.filter((x) => x.from === u.id)) if (rng.uniform() < 0.4) attempt(() => roster.answer(g, u.id, p.id, rng.uniform() < 0.5));
      on(() => career.setHours(g, u.id, any([0, 1, 2, 3]))); if (rng.uniform() < 0.1) on(() => career.imageAd(g, u.id)); if (c) on(() => career.signMany(g, u.id, career.worthSigning(g, u, c).map((m) => m.id))); for (const q of [...u.quits]) attempt(() => career.answerQuit(g, u.id, q.talent, rng.uniform() < 0.5)); for (const m of c?.team.slice(0, 1) ?? []) { on(() => career.raise(g, u.id, m.id, round2(roster.payOf(u, m.id) * 1.2))); on(() => career.renew(g, u.id, m.id)); }
      attempt(() => roster.toggleLock(g, u.id, any(TALENTS).id)); attempt(() => roster.setGuard(g, u.id, rng.uniform() < 0.6));
      on(() => money.borrow(g, u.id, n())); if (rng.uniform() < 0.05) on(() => money.cashOut(g, u.id, 0.1)); if (rng.uniform() < 0.3) on(() => money.repay(g, u.id, n()));
      attempt(() => money.setGroup(g, u.id, `集團${u.id}`, { i: 'cat', c: 0, s: 0 })); if (rng.uniform() < 0.1) on(() => money.setForSale(g, u.id, true)); if (rng.uniform() < 0.02) on(() => money.sellToFund(g, u.id));
      attempt(() => money.buyCompany(g, u.id, t.id)); attempt(() => g.trade(u.id, t.id, any(['buy', 'sell']), n() % 400 + 1)); attempt(() => g.placeOrder(u.id, t.id, any(['buy', 'sell']), 5, g.price(t) || 1));
      attempt(() => money.launch(g, u.id, t.id)); for (const b of g.meta.battles) { attempt(() => money.vote(g, u.id, b.id, any(['atk', 'def']))); attempt(() => money.campaign(g, u.id, b.id, any(['atk', 'def']), n() % 5000 + 1)); }
      for (const k of [...g.meta.claims]) attempt(() => money.claimShares(g, u.id, k.companyId));
      if (rng.uniform() < 0.2) attempt(() => pol.buyAd(g, u.id, t.id, rng.uniform() < 0.4, any(['whisper', 'front', 'blitz']), rng.uniform() < 0.3));
      attempt(() => pol.donate(g, u.id, any(['chill', 'grind']), n() % 8000 + 1000, rng.uniform() < 0.1)); if (rng.uniform() < 0.2) attempt(() => pol.audit(g, u.id, t.id)); on(() => any([pol.shield, pol.contract, pol.bailout, pol.investigate])(g, u.id));
      const vc = g.studioOf(v.id); if (vc) { on(() => pol.propose(g, u.id, vc.id)); if (rng.uniform() < 0.05) on(() => pol.betray(g, u.id, vc.id)); } for (const p of g.meta.pacts.filter((x) => !x.ok)) attempt(() => pol.replyPact(g, u.id, p.by, rng.uniform() < 0.8));
      if (rng.uniform() < 0.1) on(() => any([shop.sprint, shop.finish, shop.buyResumes, shop.insure, shop.buyPass])(g, u.id));
    }
    assert.equal(broken(g), null, `第 ${h} 小時`);
    for (const u of us) {
      assert.ok(u.cash >= -0.01, `${u.name} 現金 ${u.cash}`); assert.ok(u.gems >= 0 && u.favor >= 0 && u.resumes >= 0);
      const list = g.studiosOf(u.id), team = list.flatMap((c) => c.team.map((m) => m.id));
      assert.equal(new Set(team).size, team.length, '同一位人才不會同時在兩間公司');
      for (const id of team) assert.ok(roster.holds(u, id), `${id} 不在 ${u.name} 手上`);
      assert.ok(list.length <= SLOTS.length);
      for (const c of list) { assert.ok(headcount(c) <= seats(c.floors)); assert.ok(c.loan >= 0); if (c.status === 'listed') { assert.ok(c.founderShares >= 0 && c.founderShares <= c.shares); assert.ok(g.heldTotal(c.id) <= g.float(c), `${c.name} 持股超過流通股`); } }
    }
    for (const t of TALENTS.filter((x) => x.rarity === 'SSR')) assert.ok(us.filter((u) => roster.holds(u, t.id)).length <= 1, `${t.name} 出現兩位`);
    assert.ok(g.active().filter((c) => c.kind === 'npc' && c.status === 'listed').length >= CFG.minNpc - 1);
  }
  const s = us.map((u) => u.stats), sum = (k: keyof (typeof s)[number]) => s.reduce((a, x) => a + x[k], 0);
  for (const k of ['borrow', 'sign', 'poach', 'won', 'ad', 'donate', 'favor', 'pact', 'deal', 'fight'] as const) assert.ok(sum(k) > 0, `沒有測到 ${k}`);
});

test('老闆套現：照市價扣 5% 稅拿到個人現金，持股變少；不能掏到低於 15%，3 天一次', () => {
  const g = world(), { u, c } = boss(g, '甲', { pct: 0.4 }), worth = g.networth(u.id), cash = u.cash, purse = u.purse, own = c.founderShares;
  throws(() => money.cashOut(g, u.id, 0.3), /5% 到 20%/);
  const r = money.cashOut(g, u.id, 0.2);
  assert.ok(Math.abs(u.cash - cash - r.got) < 0.02 && Math.abs(u.purse - purse - r.got) < 0.02);
  assert.ok(Math.abs((own - c.founderShares) / c.shares - 0.2) < 0.001 && c.founderShares / c.shares < 0.5);
  assert.ok(money.contestable(c));
  assert.ok(g.networth(u.id) < worth && g.networth(u.id) > worth - r.got * 0.1, '只少了稅');
  throws(() => money.cashOut(g, u.id, 0.1), /3 天內/);
  c.cashAt = 0; money.cashOut(g, u.id, 0.2); c.cashAt = 0;
  throws(() => money.cashOut(g, u.id, 0.2), /低於 15%/);
});
test('同名的加成重新計時，不會疊加；負債時不能借錢；保底選項不會標成會負債', () => {
  const g = world(), { u, c } = boss(g, '甲');
  g.addBuff(c, '搶到對手的客人', 0.1, 12); g.addBuff(c, '搶到對手的客人', 0.1, 12);
  assert.equal(c.buffs.length, 1);
  c.treasury = -100; c.debtUntil = g.meta.now + DAY;
  assert.equal(money.creditLeft(g, c), 0);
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

test('談薪水：照開價一定成，殺價看機率，三次談不攏就走人', () => {
  const g = world(), a = boss(g, '甲'); a.c.team = [];
  const lead = () => { a.u.leads = [{ talent: 'jobs', from: 0, until: g.meta.now + DAY, mood: 1, left: 3 }]; return roster.askOf(g, a.u, a.u.leads[0]!); };
  const ask = lead();
  throws(() => career.sign(g, a.u.id, 'jobs', ask * 0.4), /至少要開到/); throws(() => career.sign(g, a.u.id, 'jobs', NaN), /請輸入薪水/); throws(() => career.sign(g, a.u.id, 'newton', 9), /已經過期/);
  const r = [rig(g, [0.99], () => career.sign(g, a.u.id, 'jobs', ask * 0.8)), rig(g, [0.99], () => career.sign(g, a.u.id, 'jobs', ask * 0.8)), rig(g, [0.99], () => career.sign(g, a.u.id, 'jobs', ask * 0.8))];
  assert.deepEqual(r.map((x) => x.state), ['refused', 'refused', 'gone']); assert.equal(a.u.leads.length, 0); assert.ok(!roster.holds(a.u, 'jobs'));
  // 殺價成功：薪水便宜，但一開始就比較沒有忠誠度
  const ask2 = lead(); rig(g, [0], () => career.sign(g, a.u.id, 'jobs', ask2 * 0.7)); const cheap = roster.bondOf(a.u, 'jobs').loy; assert.ok(roster.holds(a.u, 'jobs') && a.c.team.some((m) => m.id === 'jobs'));
  roster.lose(g, a.u, 'jobs'); const ask3 = lead(); career.sign(g, a.u.id, 'jobs', ask3); assert.ok(roster.bondOf(a.u, 'jobs').loy > cheap); assert.ok(roster.bondOf(a.u, 'jobs').until > g.meta.now);
  // 形象好，開價比較低
  const low = askPay(20, 1, 90, false), high = askPay(20, 1, 20, false); assert.ok(low < 20 && high > 20); assert.ok(dealChance(16, 20, 90) > dealChance(16, 20, 20));
});

test('履歷上的人被別家先簽走：變成要用挖的，而且更貴；離開之後又能直接談', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙');
  for (const u of [a.u, b.u]) u.leads = [{ talent: 'jobs', from: 0, until: g.meta.now + 2 * DAY, mood: 1, left: 3 }];
  const before = roster.askOf(g, a.u, a.u.leads[0]!);
  career.sign(g, b.u.id, 'jobs', roster.askOf(g, b.u, b.u.leads[0]!));
  throws(() => career.sign(g, a.u.id, 'jobs', 1e4), /被別家公司簽走/);
  g.advance(g.meta.now + 60_000);
  const v = roster.leadView(g, a.u, a.u.leads[0]!); assert.equal(v.from, b.u.id); assert.ok(v.bound); assert.ok(v.min >= before * 1.2, `${v.min} vs ${before}`); assert.match(notes(g, a.u), /先簽走了/);
  roster.release(g, b.u.id, 'jobs'); g.advance(g.meta.now + 60_000); assert.equal(a.u.leads[0]!.from, 0);
});

test('強制收買：很貴、對方不能留人、忠誠度低、公司形象變差', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙');
  a.u.talents = { jobs: 2 }; g.assign(a.u.id, 'jobs'); a.u.bonds.jobs = { loy: 80, until: g.meta.now + 5 * DAY };
  b.u.leads = [{ talent: 'jobs', from: a.u.id, until: g.meta.now + DAY }]; b.c.treasury = 10;
  throws(() => roster.bid(g, b.u.id, 'jobs', a.u.id, 500), /還有合約/); throws(() => career.buyout(g, b.u.id, 'jobs'), /不夠付違約金/);
  b.c.treasury = 1e6; const cost = roster.leadView(g, b.u, b.u.leads[0]!).buyout, brand = b.c.brand, normal = signingFee([b.c], 'jobs', 1, roster.leadView(g, b.u, b.u.leads[0]!).min);
  assert.ok(cost > normal * 1.8, `${cost} vs ${normal}`);
  const r = career.buyout(g, b.u.id, 'jobs');
  assert.equal(b.c.treasury, 1e6 - cost); assert.ok(roster.holds(b.u, 'jobs') && !roster.holds(a.u, 'jobs')); assert.ok(r.loy <= 50); assert.equal(roster.bondOf(b.u, 'jobs').loy, r.loy); assert.ok(b.c.brand < brand); assert.equal(g.meta.poaches.length, 0);
  assert.match(notes(g, a.u), /跳槽/);
});

test('挑撥：忠誠度掉到夠低，合約就綁不住；一天最多兩次；要用出手預算', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙');
  a.u.talents = { jobs: 1 }; a.u.guard = false; g.assign(a.u.id, 'jobs'); a.u.bonds.jobs = { loy: 60, until: g.meta.now + 5 * DAY };
  b.u.leads = [{ talent: 'jobs', from: a.u.id, until: g.meta.now + DAY }]; b.c.treasury = 1e6;
  const purse = b.u.purse, r = rig(g, [0.9, 0.99], () => career.stir(g, b.u.id, 'jobs')); assert.ok(!r.caught && r.hit > 14 && !r.open === (r.loy >= 40)); assert.ok(b.u.purse < purse); assert.match(notes(g, a.u), /有人在跟你的假伯斯說閒話/);
  const brand = b.c.brand, r2 = rig(g, [0.9, 0], () => career.stir(g, b.u.id, 'jobs')); assert.ok(r2.caught && r2.open); assert.ok(b.c.brand < brand); assert.match(notes(g, a.u), /乙在挑撥/);
  throws(() => career.stir(g, b.u.id, 'jobs'), /明天再來/);
  assert.equal(roster.bid(g, b.u.id, 'jobs', a.u.id, 200).state, 'waiting', '合約綁不住，可以直接挖');
  b.u.purse = 0; a.u.stirs = []; b.u.leads = [{ talent: 'jobs', from: a.u.id, until: g.meta.now + DAY }]; g.meta.poaches = []; throws(() => career.stir(g, b.u.id, 'jobs'), /出手預算/);
});

test('薪水太低或操勞過度會提離職；慰留要加薪，沒回應就走人', () => {
  const g = world(), a = boss(g, '甲'); a.u.talents = { jobs: 1 }; a.u.guard = false; g.assign(a.u.id, 'jobs'); a.u.pay.jobs = a.c.team[0]!.pay = 0.5; a.u.bonds.jobs = { loy: 60, until: 0 };
  career.setHours(g, a.u.id, 3);
  for (let i = 0; i < 96 && !a.u.quits.length; i++) g.advance(g.meta.now + HOUR);
  assert.equal(a.u.quits.length, 1, `忠誠度 ${roster.bondOf(a.u, 'jobs').loy}`); assert.ok(a.c.tired > 70 && a.c.brand < 50); assert.match(notes(g, a.u), /想離職/);
  const ask = a.u.quits[0]!.ask; career.answerQuit(g, a.u.id, 'jobs', true); assert.equal(a.c.team[0]!.pay, ask); assert.ok(roster.bondOf(a.u, 'jobs').loy >= 55 && !a.u.quits.length);
  a.u.pay.jobs = a.c.team[0]!.pay = 0.5; a.u.bonds.jobs = { loy: 5, until: 0 };
  for (let i = 0; i < 160 && roster.holds(a.u, 'jobs'); i++) { g.advance(g.meta.now + HOUR); }
  assert.ok(!roster.holds(a.u, 'jobs')); assert.equal(a.u.talents.jobs, 1, '星等還在'); assert.equal(a.c.team.length, 0);
});

test('只掛機的人不會少人：自動加薪留人，薪水不超過他幫公司多賺的六成', () => {
  const g = world(), a = boss(g, '甲', { floors: 8 }); a.u.talents = { jobs: 1, million: 1, retired: 1 }; for (const id of Object.keys(a.u.talents)) g.assign(a.u.id, id);
  g.advance(g.meta.now + 20 * DAY, 30 * 60_000);
  assert.equal(a.c.team.length, 3); assert.equal(a.u.quits.length, 0); for (const m of a.c.team) assert.ok(m.pay! <= Math.max(basePay(m.id) * 2, roster.guardLimit(g, a.u, m.id)) * 1.01);
});

test('公司形象：好公司比較多人主動應徵，形象廣告一天一次，壞消息會扣形象', () => {
  assert.ok(walkRate(85) > walkRate(50) * 2 && walkRate(50) > walkRate(20) * 2);
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'); a.c.treasury = 1e6; const before = a.c.brand;
  career.imageAd(g, a.u.id); assert.ok(a.c.brand > before); throws(() => career.imageAd(g, a.u.id), /一天只能/);
  const x = a.c.brand; rig(g, [0.5, 0.99], () => pol.buyAd(g, b.u.id, a.c.id, false, 'whisper')); assert.ok(a.c.brand < x);
  let walks = 0; for (let i = 0; i < 30 * 24; i++) { a.c.brand = 95; g.advance(g.meta.now + HOUR); walks = Math.max(walks, a.u.leads.filter((l) => l.walk).length); assert.ok(a.u.leads.filter((l) => l.walk).length <= CAREER.walkins); }
  assert.ok(walks > 0); assert.match(notes(g, a.u), /主動來應徵/);
});

test('工時：爆肝剛開始賺很多，累了就沒效果；準時下班會恢復', () => {
  const g = world(), a = boss(g, '甲'), base = g.rate(a.c);
  career.setHours(g, a.u.id, 3); assert.ok(g.rate(a.c) > base * 1.15); for (const bad of [4, -1, 1.5, '1', null]) throws(() => career.setHours(g, a.u.id, bad), /沒有這種工時/);
  g.advance(g.meta.now + 4 * DAY); assert.ok(a.c.tired > 95); assert.equal(overtime(3, 100), 0);
  career.setHours(g, a.u.id, 0); g.advance(g.meta.now + 2 * DAY); assert.ok(a.c.tired < 15);
});

test('第一次抽履歷一定有划算的人可以簽，照推薦簽下來公司會賺更多', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const g = world(seed), u = g.addUser('新手'), c = g.found(u.id, '小店', INDUSTRY_IDS[seed % 8]!); g.hire(u.id, 'sales', true); roster.draw(g, u.id, 10);
    const ids = career.worthSigning(g, u, c).map((m) => m.id), before = g.rate(c); assert.ok(ids.length > 0, `種子 ${seed}`);
    career.signMany(g, u.id, ids); assert.ok(g.rate(c) > before);
  }
});
