// 政府的新招：挖馬路、金管會關切、傳喚、拔樁、部長、法案、爆料。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BANK, DECREE, GOV, LAWS, PARTIES, STRIKES, STRIKE_IDS } from '../shared/arena.ts';
import { DAY, HOUR } from '../shared/economy.ts';
import { GOALS } from '../shared/goals.ts';
import * as gov from '../server/decrees.ts';
import { Game, GameError, companyDefaults, makeRng, userDefaults, type User } from '../server/game.ts';
import * as money from '../server/money.ts';
import * as pol from '../server/politics.ts';

const T0 = Date.UTC(2026, 11, 23, 4);
const throws = (fn: () => unknown, msg: RegExp) => assert.throws(fn, (e) => e instanceof GameError && msg.test(e.message));
function world(seed = 1) { const g = new Game(makeRng(seed)); g.seed(T0, 2 * HOUR); g.meta.nextSwan = Infinity; return g; }
function boss(g: Game, name: string, cash = 500_000) {
  const u = g.addUser(name), c = g.found(u.id, `${name}公司`, 'food');
  c.floors = 6;
  for (let i = 0; i < 20; i++) c.people.push({ id: c.nextPerson++, d: i % 3 ? 'sales' : 'rd' });
  g.recount(c); c.ema = g.steady(c); g.ipo(u.id, 0.2);
  u.createdAt -= 30 * DAY; c.listedAt -= 30 * DAY; u.cash = cash; u.favor = 20; u.goals = GOALS.map((x) => x.id);
  return { u, c };
}
function rig<T>(g: Game, v: number, fn: () => T): T { const old = g.rng.uniform; g.rng.uniform = () => v; try { return fn(); } finally { g.rng.uniform = old; } }
const notes = (g: Game, u: User) => g.dirty.logs.filter((l) => l.userId === u.id).map((l) => l.text).join('\n');
const news = (g: Game) => g.dirty.events.filter((e) => e.kind === 'gov').map((e) => e.text).join('\n');
const pct = (g: Game, c: Parameters<Game['factors']>[0], name: string) => g.factors(c).find((f) => f.name === name)?.pct ?? 0;

test('挖馬路：營收少 15%、一天只能一次，花公司現金催工就結束', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), before = g.rate(b.c);
  assert.equal(gov.strike(g, a.u.id, b.c.id, 'dig').result, 'done');
  assert.equal(a.u.favor, 17); assert.equal(pct(g, b.c, DECREE.digName), -0.15); assert.ok(g.rate(b.c) < before);
  assert.ok(!notes(g, b.u).includes('甲') && !news(g).includes('甲'), '不說是誰做的');
  throws(() => gov.strike(g, a.u.id, b.c.id, 'dig'), /已經有人用過/);
  const fee = gov.rushFee(g, b.c); assert.ok(fee >= DECREE.rushMin);
  b.c.treasury = fee - 1; throws(() => gov.rush(g, b.u.id), /公司現金不夠/);
  b.c.treasury = fee; gov.rush(g, b.u.id); assert.equal(b.c.treasury, 0); assert.equal(pct(g, b.c, DECREE.digName), 0);
  throws(() => gov.rush(g, b.u.id), /沒有在挖/);
  g.advance(g.meta.now + DAY); g.touch(a.u.id); assert.equal(gov.strike(g, a.u.id, b.c.id, 'dig').result, 'done');
  g.advance(g.meta.now + DECREE.digMs); assert.equal(pct(g, b.c, DECREE.digName), 0);
});

test('金管會關切：不能借新的、利息加倍，時間到恢復', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), rate = money.loanRate(g, b.c);
  gov.strike(g, a.u.id, b.c.id, 'squeeze');
  assert.equal(money.loanRate(g, b.c), rate * 2); throws(() => money.borrow(g, b.u.id, BANK.min), /金管會/); assert.equal(money.creditLeft(g, b.c), 0);
  assert.equal(money.creditStop(g, a.c), null);
  g.advance(g.meta.now + DECREE.squeezeMs + 1000); assert.equal(money.loanRate(g, b.c), rate); assert.ok(money.creditLeft(g, b.c) > 0);
  throws(() => gov.strike(g, a.u.id, b.c.id, 'squeeze'), /48 小時內/);
});

test('傳喚：6 小時不能買新聞、檢舉、叫政府打人；請病假就好，但一天內不會再被傳喚', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙');
  gov.strike(g, a.u.id, b.c.id, 'summon');
  throws(() => pol.buyAd(g, b.u.id, a.c.id, false, 'whisper'), /質詢，還有 6 小時/); throws(() => pol.audit(g, b.u.id, a.c.id), /質詢/); throws(() => gov.strike(g, b.u.id, a.c.id, 'dig'), /質詢/);
  pol.shield(g, b.u.id); // 找靠山、自救不受影響
  gov.sickLeave(g, b.u.id); assert.equal(b.u.favor, 20 - GOV.shield - DECREE.sick); pol.checkAudit(g, b.u, a.c);
  throws(() => gov.sickLeave(g, b.u.id), /沒有被傳喚/); throws(() => gov.strike(g, a.u.id, b.c.id, 'summon'), /24 小時內/);
});

test('靠山：擋下一次並說出是誰，之後就沒了；不算出手成功，馬上能再來', () => {
  for (const kind of ['dig', 'squeeze', 'summon'] as const) {
    const g = world(), a = boss(g, '甲'), b = boss(g, '乙');
    pol.shield(g, b.u.id);
    assert.equal(gov.strike(g, a.u.id, b.c.id, kind).result, 'blocked'); assert.equal(b.c.shieldUntil, 0); assert.match(notes(g, b.u), /甲想對/);
    assert.equal(b.c.squeezeUntil + b.u.summonUntil + pct(g, b.c, DECREE.digName), 0);
    assert.equal(gov.strike(g, a.u.id, b.c.id, kind).result, 'done');
  }
});

test('拔樁：沒靠山就撲空，剛找的拔不掉，人情都照花', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), go = () => gov.strike(g, a.u.id, b.c.id, 'uproot').result;
  assert.equal(go(), 'none'); pol.shield(g, b.u.id); assert.equal(go(), 'firm'); assert.ok(b.c.shieldUntil > 0); assert.equal(a.u.favor, 16);
  g.advance(g.meta.now + DECREE.rootMs); assert.equal(go(), 'done'); assert.equal(b.c.shieldUntil, 0); assert.match(notes(g, b.u), /靠山被人拔掉/);
});

test('不能打自己、盟友、保護期、被聲援的公司；人情不夠也不行', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙');
  for (const k of STRIKE_IDS) throws(() => gov.strike(g, a.u.id, a.c.id, k), /其他玩家/);
  throws(() => gov.strike(g, a.u.id, b.c.id, 'toString'), /沒有這一招/);
  b.c.fansUntil = g.meta.now + HOUR; throws(() => gov.strike(g, a.u.id, b.c.id, 'dig'), /聲援/); b.c.fansUntil = 0;
  b.u.safeUntil = g.meta.now + HOUR; throws(() => gov.strike(g, a.u.id, b.c.id, 'dig'), /保護期/); b.u.safeUntil = 0;
  a.u.favor = 2; throws(() => gov.strike(g, a.u.id, b.c.id, 'dig'), /人情不夠/); a.u.favor = 20;
  pol.propose(g, a.u.id, b.c.id); pol.replyPact(g, b.u.id, a.c.id, true); throws(() => gov.strike(g, a.u.id, b.c.id, 'dig'), /盟友/);
});

test('部長：選贏的黨裡捐最大比例的人當，用人情少 1 點，下次選舉換人', () => {
  const g = world(), a = boss(g, '甲', 5_000_000), b = boss(g, '乙', 100_000), c = boss(g, '丙');
  g.meta.gov.again = 0;
  pol.donate(g, a.u.id, 'chill', 50_000); pol.donate(g, b.u.id, 'chill', 40_000); pol.donate(g, c.u.id, 'grind', 400_000);
  g.advance(g.meta.gov.term - 1000);
  rig(g, 0.999, () => pol.politicsStep(Object.assign(g, { meta: Object.assign(g.meta, { now: g.meta.gov.term }) })));
  assert.equal(g.meta.gov.ruling, 'chill'); assert.deepEqual(g.meta.decrees.minister, { id: b.u.id, party: 'chill' }); assert.match(news(g), new RegExp(PARTIES.chill.post));
  for (const x of [a, b, c]) x.u.dog = 0;
  assert.equal(pol.favorCost(g, b.u, 3), 2); assert.equal(pol.favorCost(g, b.u, 1), 1); assert.equal(pol.favorCost(g, a.u, 3), 3); b.u.dog = 0.5; assert.equal(pol.favorCost(g, b.u, 4), 2);
  g.meta.now = g.meta.gov.term; rig(g, 0.5, () => pol.politicsStep(g)); assert.equal(g.meta.decrees.minister, null, '沒有人捐就沒有部長');
});

test('富人稅：贊成比較多才過，只扣通過時的前三名，24 小時後結束', () => {
  const g = world(), list = [9e6, 8e6, 7e6, 1e5, 1e5].map((cash, i) => boss(g, `玩${i}`, cash)), [a, , , d, e] = list as [typeof list[0], typeof list[0], typeof list[0], typeof list[0], typeof list[0]];
  gov.propose(g, e.u.id, 'tax'); assert.equal(e.u.favor, 18); throws(() => gov.propose(g, d.u.id, 'over'), /還在投票/);
  assert.ok(gov.toVote(g, a.u) && !gov.toVote(g, e.u));
  gov.castVote(g, a.u.id, false); gov.castVote(g, d.u.id, false); gov.castVote(g, d.u.id, true); // 可以改票
  throws(() => gov.castVote(g, d.u.id, 'x'), /贊成或反對/);
  g.advance(g.meta.now + DECREE.voteMs + 1000);
  assert.deepEqual(g.meta.decrees.law?.who.toSorted(), list.slice(0, 3).map((x) => x.u.id).toSorted());
  assert.equal(pct(g, a.c, LAWS.tax.name), -0.1); assert.equal(pct(g, d.c, LAWS.tax.name), 0); assert.equal(g.meta.decrees.vote, null);
  g.advance(g.meta.now + DECREE.lawMs + 1000); assert.equal(pct(g, a.c, LAWS.tax.name), 0); assert.equal(g.meta.decrees.law, null);
  throws(() => gov.propose(g, e.u.id, 'tax'), /3 天內推過/); gov.propose(g, e.u.id, 'over');
});

test('平手不過；全民加班通過後全城都有；人太少不能推富人稅；沒上市不能投', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), x = g.addUser('丙'); x.createdAt -= 30 * DAY;
  throws(() => gov.propose(g, a.u.id, 'tax'), /超過 3 位/);
  gov.propose(g, a.u.id, 'over'); throws(() => gov.castVote(g, x.id, true), /上市/); gov.castVote(g, b.u.id, false);
  g.advance(g.meta.now + DECREE.voteMs + 1000); assert.equal(g.meta.decrees.law, null); throws(() => gov.castVote(g, b.u.id, true), /結束/);
  g.advance(g.meta.now + DECREE.lawRestMs); g.touch(a.u.id); gov.propose(g, a.u.id, 'over'); g.advance(g.meta.now + DECREE.voteMs + 1000);
  assert.equal(pct(g, a.c, LAWS.over.name), 0.1); assert.equal(pct(g, b.c, LAWS.over.name), 0.1);
});

test('爆料：成功 −5%，失敗 +5% 並且點名；一屆一次、一黨合計最多 15%，選完歸零', () => {
  const g = world(), list = Array.from({ length: 5 }, (_, i) => boss(g, `玩${i}`)), [a, b] = [list[0]!, list[1]!], base = pol.poll(g), near = (x: number) => assert.ok(Math.abs(pol.poll(g) - x) < 1e-9, `${pol.poll(g)}`);
  const cash = a.u.cash, fee = gov.leakFee(g, a.u);
  assert.equal(rig(g, 0.9, () => gov.leak(g, a.u.id, 'chill')).hit, true); near(base - 0.05); assert.equal(a.u.cash, cash - fee); assert.ok(!news(g).includes('玩0'));
  throws(() => gov.leak(g, a.u.id, 'grind'), /已經爆過/);
  assert.equal(rig(g, 0.1, () => gov.leak(g, b.u.id, 'chill')).hit, false); near(base); assert.match(news(g), /玩1爆/);
  g.meta.decrees.leaks = Array.from({ length: 9 }, () => ({ by: 0, party: 'grind' as const, hit: true })); near(base + DECREE.leakCap);
  g.meta.now = g.meta.gov.term; pol.politicsStep(g); assert.equal(g.meta.decrees.leaks.length, 0);
  b.u.cash = 10; throws(() => gov.leak(g, b.u.id, 'chill'), /現金還差/);
});

test('舊存檔補得到新欄位；四招都花得到人情', () => {
  assert.equal(userDefaults().summonUntil + userDefaults().summonAt, 0); assert.equal(companyDefaults({ id: 1, name: '甲', industry: 'food' }).squeezeUntil, 0);
  assert.deepEqual(new Game(makeRng(1)).meta.decrees, gov.newDecrees()); for (const k of STRIKE_IDS) assert.ok(STRIKES[k].cost >= 2);
});
