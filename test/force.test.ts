// 多空力道：做多推高、做空壓低、互相抵銷、慢慢散掉；公司價值不變，也不能從系統印出錢。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, FORCE, HOUR, LEVER, SHORT, execPrice, pathPrice, pushMean, pushOf } from '../shared/economy.ts';
import { GOALS } from '../shared/goals.ts';
import { openEmbedded } from '../server/db.ts';
import { forceOf, outPrice } from '../server/force.ts';
import { Game, broken, makeRng, type Company } from '../server/game.ts';
import { pickTip } from '../server/insider.ts';
import { closeLever, leverStep, openLever } from '../server/lever.ts';
import { coverShort, openShort } from '../server/short.ts';
import { Store } from '../server/store.ts';

const near = (a: number, b: number, d = 0.05) => assert.ok(Math.abs(a - b) <= d, `${a} 應該是 ${b}`), MINUTE = 60_000;
function calm(g: Game) { Object.assign(g.meta, { drifts: [], hot: [], crises: [], mega: null, pulse: {}, tips: [], nextSwan: Infinity, nextCrisis: Infinity, nextMega: Infinity, nextBull: Infinity }); for (const c of g.companies.values()) c.lendAt = 0; return g; }
function world(seed = 1) { const g = new Game(makeRng(seed)); g.seed(Date.UTC(2026, 11, 23, 4), 2 * HOUR); return calm(g); }
function player(g: Game, name: string, cash = 1e9) { const u = g.addUser(name); u.cash = cash; u.aid = 0; u.goals = GOALS.map((x) => x.id); return u; }
const npc = (g: Game, i = 0) => g.active().filter((c) => c.kind === 'npc')[i]!, part = (g: Game, c: Company, x: number) => Math.floor(g.float(c) * x);
const lever = (g: Game, id: number, c: Company, dir: 1 | -1, x: number, times = 10) => openLever(g, id, c.id, { dir, times, margin: Math.floor((part(g, c, x) * g.price(c)) / times), seen: undefined });

test('做多推高、做空壓低，一樣多就抵銷；平倉後力道跟著消失', () => {
  const g = world(), c = npc(g), p = g.price(c), a = player(g, '甲'), b = player(g, '乙'), d = player(g, '丙');
  lever(g, a.id, c, 1, 0.1); near(g.price(c) / p, 1 + 0.0248, 0.001); lever(g, b.id, c, -1, 0.1); near(g.price(c) / p, 1, 0.001);
  openShort(g, d.id, c.id, part(g, c, 0.09)); assert.ok(g.price(c) < p * 0.98); coverShort(g, d.id, c.id, part(g, c, 0.09)); near(g.price(c) / p, 1, 0.001); near(c.bears, 0.1, 0.002);
  closeLever(g, a.id, c.id); closeLever(g, b.id, c.id); near(g.price(c), p, 0.02); near(c.bulls + c.bears, 0, 0.003);
  g.trade(a.id, c.id, 'buy', part(g, c, 0.1)); near(g.price(c) / p, 1.0248, 0.001); g.trade(a.id, c.id, 'sell', part(g, c, 0.1)); near(g.price(c), p, 0.02);
});
test('看金額不看人數：同樣的錢拆成十個帳號，推動的一樣多', () => {
  const one = world(), many = world(), c = npc(one), k = npc(many); openShort(one, player(one, '甲').id, c.id, part(one, c, 0.1));
  for (let i = 0; i < 10; i++) openShort(many, player(many, `人${i}`).id, k.id, part(many, k, 0.01)); near(one.price(c), many.price(k), one.price(c) * 1e-3);
});
test('有上限、會散掉；公司價值、均價、大盤完全不受影響，玩家公司沒有力道', () => {
  const g = world(), h = world(), c = npc(g), k = npc(h); c.bulls = 50; assert.ok(g.price(c) <= g.plainPrice(c) * Math.exp(FORCE.max) + 0.01); c.bulls = 0.4;
  g.advance(g.meta.now + 3 * HOUR); h.advance(h.meta.now + 3 * HOUR); near(c.bulls, 0.2, 1e-3); assert.equal(c.lp, k.lp); assert.equal(c.mean, k.mean); assert.equal(g.meta.index.v, h.meta.index.v); assert.ok(g.price(c) > h.price(k));
  g.advance(g.meta.now + 3 * DAY); assert.ok(forceOf(c) < 1e-6 && c.bears === 0); assert.equal(broken(g), null);
  const u = player(g, '乙'), f = g.found(u.id, '乙公司', 'food'); f.status = 'listed'; f.shares = 1000; f.founderShares = 500; f.lp = f.mean = Math.log(100); g.trade(player(g, '丙').id, f.id, 'buy', 100); assert.equal(g.price(f), 100); assert.equal(f.bulls, 0);
});
test('成交價一定不會比自己推動後的平均價好；小筆照原本的大量交易費', () => {
  assert.equal(execPrice(100, 'buy', 1000, 1e5, 0, 0), execPrice(100, 'buy', 1000, 1e5)); assert.equal(execPrice(100, 'sell', 2e4, 1e5, 0, 0.3), execPrice(100, 'sell', 2e4, 1e5));
  for (const x of [-0.6, -0.1, 0, 0.2, 0.7]) for (const q of [0.01, 0.1, 0.27, 0.4]) { assert.ok(execPrice(1000, 'buy', q * 1e6, 1e6, 0, x) >= pathPrice(1000, x, q) - 0.01); assert.ok(execPrice(1000, 'sell', q * 1e6, 1e6, 0, x) <= pathPrice(1000, x, -q) + 0.01); }
  near(pushMean(0.1, 0.3), Array.from({ length: 1000 }, (_, i) => pushOf(0.1 + (0.2 * (i + 0.5)) / 1000)).reduce((a, b) => a + b, 0) / 1000, 1e-6);
});
test('一群人輪流推高再出場，公司價值沒變時一定賺不到', () => {
  for (let s = 1; s <= 60; s++) {
    const g = world(1), c = npc(g), r = makeRng(s), team = Array.from({ length: 5 }, (_, i) => player(g, `人${i}`, 10 ** (4 + 3 * r.uniform()))), start = team.reduce((n, u) => n + u.cash, 0);
    const flat = (u: (typeof team)[number]) => { if (u.levers[c.id]) closeLever(g, u.id, c.id); const x = u.shorts[c.id]; if (x) coverShort(g, u.id, c.id, x.qty); const q = g.holding(u.id, c.id).qty; if (q) g.trade(u.id, c.id, 'sell', q); };
    for (let i = 0; i < 14; i++) { const u = team[Math.floor(r.uniform() * 5)]!, x = 0.2 * r.uniform(), k = Math.floor(r.uniform() * 5); try { if (k < 2) lever(g, u.id, c, k ? 1 : -1, x, 100); else if (k === 2) g.trade(u.id, c.id, 'buy', part(g, c, x)); else if (k === 3) openShort(g, u.id, c.id, part(g, c, x / 2)); else flat(u); } catch { /* 錢不夠、超過上限 */ } if (r.uniform() < 0.3) { c.bulls *= 0.7; c.bears *= 0.7; leverStep(g); } }
    team.forEach(flat); assert.ok(team.reduce((n, u) => n + u.cash, 0) <= start + 0.5, `第 ${s} 種`); // 欠款不扣，丟掉帳號也賺不到
  }
});
test('被別人推到強制平倉：不會賠超過付得起的；強制平倉也會推動股價，力道跟著消失', () => {
  const g = world(), c = npc(g), own = (part(g, c, 0.05) * g.price(c)) / 18, list = [0, 1].map((i) => player(g, `小${i}`, own)); for (const u of list) lever(g, u.id, c, 1, 0.05, 100);
  assert.ok(c.bulls > 0.099); lever(g, player(g, '大一').id, c, -1, 0.2); lever(g, player(g, '大二').id, c, -1, 0.19); openShort(g, player(g, '大三').id, c.id, part(g, c, 0.1));
  for (const u of list) { assert.deepEqual(u.levers, {}); assert.equal(u.owed, 0); assert.ok(u.cash >= 0 && u.cash < own * 0.101, `${u.cash}`); } near(c.bulls, 0, 1e-9);
});
test('大戶推高、小號在最高點開滿、大戶先走：小號半路倒下，差額不會由系統付', () => {
  for (const big of [0.4, 0.79, 1]) for (const small of [0.1, 0.11, 0.12, 0.125]) {
    const g = world(), c = npc(g), size = g.float(c) * g.price(c), a = player(g, '大戶', size * 0.25), b = player(g, '小號', size * 0.0085); lever(g, a.id, c, 1, big, 50);
    try { lever(g, b.id, c, 1, small, 50); } catch { continue; } closeLever(g, a.id, c.id); if (b.levers[c.id]) closeLever(g, b.id, c.id); assert.ok(a.cash + b.cash <= size * 0.2585, `${big} ${small} ${a.cash + b.cash - size * 0.2585}`);
  }
});
test('槓桿單的現值已經算進自己平倉會推動多少：剛開好不會假賺', () => {
  const g = world(), c = npc(g), u = player(g, '甲', 1e7), from = g.networth(u.id); lever(g, u.id, c, 1, 0.2, 100); const l = u.levers[c.id]!; near(outPrice(g, c, l), l.entry, 0.02); assert.ok(g.price(c) > l.entry * 1.01); assert.ok(g.networth(u.id) < from);
});
test('內線情報：沒有人對做照樣準；很多人做空就漲不上去', () => {
  for (let s = 1; s < 40; s++) {
    const g = world(s), a = player(g, '甲'), { c, ...tip } = pickTip(g, a.id); if (tip.move < 0) continue; g.meta.insider.push(tip); const from = g.price(c);
    for (const n of ['乙', '丙']) lever(g, player(g, n).id, c, -1, 0.199); for (const n of ['丁', '戊']) openShort(g, player(g, n).id, c.id, part(g, c, SHORT.cap) - 1);
    g.advance(tip.until, 5000); assert.ok(Math.log(g.plainPrice(c) / from) >= tip.move - 1e-3, '沒有力道的股價照樣到'); assert.ok(g.price(c) < g.plainPrice(c) * 0.93); return;
  }
  assert.fail('沒有遇到會漲的情報');
});
test('每週比成長不算力道；存檔讀回來力道還在，舊存檔從 0 開始', async () => {
  const db = await openEmbedded(), g = calm(await new Store(db).load(Date.now(), makeRng(3))), s = new Store(db), c = npc(g), u = player(g, '甲', 1e7);
  await s.commit(g, [{ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, 'a', 'a', 'a', JSON.stringify(u)] }]);
  g.trade(u.id, c.id, 'buy', part(g, c, 0.2)); assert.ok(g.networth(u.id) > g.networth(u.id, true)); assert.equal(LEVER.book, 20); await s.commit(g, [], true);
  near((await new Store(db).load(g.meta.now, makeRng(4))).company(c.id).bulls, c.bulls, 1e-9);
  await db.query(`UPDATE companies SET data = data - 'bulls' - 'bears'`); const old = await new Store(db).load(g.meta.now, makeRng(5)); assert.equal(old.company(c.id).bulls, 0); old.advance(old.meta.now + 5 * MINUTE); assert.equal(broken(old), null);
});
test('單子大到流通股的幾百倍，成交價還是正常的數字', () => {
  for (const move of [300, 5000, -300]) { const p = pathPrice(100, 0, move); assert.ok(Number.isFinite(p) && Math.abs(Math.log(p / 100)) <= 0.1 + 1e-9 && (p - 100) * move > 0, `${move} ${p}`); }
  const k = FORCE.slope / FORCE.max; assert.ok(Math.abs(pathPrice(100, 0.1, 0.2) - 100 * Math.exp((FORCE.max / k) * Math.log(Math.cosh(k * 0.3) / Math.cosh(k * 0.1)) / 0.2 - pushOf(0.1))) < 1e-9);
});
