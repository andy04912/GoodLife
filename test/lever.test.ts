// 槓桿：賺賠放大，最多賠押金的 3 倍，可以賠到欠債；看得出漲跌的時候不能開，大事件揭曉前高倍數先結束。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, HOUR, LEVER, OWE, leverAt, leverWorth } from '../shared/economy.ts';
import { GOALS } from '../shared/goals.ts';
import { openEmbedded } from '../server/db.ts';
import { gainsOf } from '../server/gains.ts';
import { Game, GameError, broken, makeRng, type Company, type GameEvent } from '../server/game.ts';
import { oweHour, repayOwed } from '../server/owe.ts';
import { openShort } from '../server/short.ts';
import { closeLever, leverFees, leverMost, leverRoom, leverView, leverStep, needLever, openLever } from '../server/lever.ts';
import { settleMega } from '../server/mega.ts';
import { buyAd } from '../server/politics.ts';
import { Store } from '../server/store.ts';
import { snap, whyChanged } from '../server/why.ts';
import { spawnSwan } from '../server/waves.ts';

const throws = (fn: () => unknown, msg: RegExp) => assert.throws(fn, (e) => e instanceof GameError && msg.test(e.message)), near = (a: number, b: number, d = 0.05) => assert.ok(Math.abs(a - b) <= d, `${a} 應該是 ${b}`);
/** 停在一個看得到、沒有任何事在發生的時刻。 */
function calm(g: Game) { g.meta.drifts = []; g.meta.hot = []; g.meta.crises = []; g.meta.mega = null; g.meta.nextSwan = g.meta.nextCrisis = g.meta.nextMega = g.meta.nextBull = Infinity; for (const c of g.companies.values()) c.lendAt = 0; g.meta.pulse = {}; g.meta.tips = []; return g; }
function world(seed = 1) { const g = new Game(makeRng(seed)); g.seed(Date.UTC(2026, 11, 23, 4), 2 * HOUR); return calm(g); }
function player(g: Game, name = '甲', cash = 1e6) { const u = g.addUser(name); u.cash = cash; u.aid = 0; u.goals = GOALS.map((x) => x.id); return u; }
const npc = (g: Game, i = 0) => g.active().filter((c) => c.kind === 'npc')[i]!;
const move = (c: Company, k: number) => { c.lp += Math.log(k); c.mean = c.lp; };
const open = (g: Game, id: number, c: Company, dir: 1 | -1, times: number, margin = 1000, seen?: number) => openLever(g, id, c.id, { dir, times, margin, seen });

test('做多漲了賺、做空跌了賺；賺賠是股價變動乘上倍數，錢加得起來', () => {
  for (const dir of [1, -1] as const) for (const k of [0.98, 1.02]) {
    const g = world(), u = player(g), c = npc(g), p = g.price(c); open(g, u.id, c, dir, 20, 10_000);
    const l = { ...u.levers[c.id]! }; near(u.cash, 990_000); near(g.networth(u.id), 990_000 + leverWorth(l, p)); assert.ok(Math.abs(l.qty * p - 200_000) <= p);
    move(c, k); const q = g.price(c), { sale } = closeLever(g, u.id, c.id);
    near(sale.gain!, dir * l.qty * (q - p) - l.qty * (p + q) * LEVER.fee, 0.1); assert.equal(sale.gain! > 0, dir > 0 === k > 1); near(u.cash, 1e6 + sale.gain!); near(u.realized, sale.gain!); near(g.networth(u.id), u.cash); assert.deepEqual(u.levers, {});
    assert.equal(sale.kind, 'unlever'); assert.equal(sale.lever!.end, 'self'); assert.equal(sale.cost, 10_000);
  }
});
test('強制平倉價算得準：到價才平，賠押金的 3 倍；賺錢沒有上限，離線一樣', () => {
  for (const dir of [1, -1] as const) for (const times of LEVER.times) {
    const run = (k: number, slack: number) => { const g = world(), u = player(g), c = npc(g); open(g, u.id, c, dir, times); const p = leverAt(u.levers[c.id]!, k); if (p <= 0) return null; c.lp = Math.log(p * (1 + slack)); leverStep(g); return { g, u, c }; }, end = 1 - LEVER.lose;
    const ok = run(end, dir * 1e-3), a = run(end, -dir * 1e-3), top = run(9, dir * 1e-3);
    if (ok) assert.ok(ok.u.levers[ok.c.id], '還沒到');
    if (a) { assert.deepEqual(a.u.levers, {}); const r = a.g.dirty.ledger.at(-1)!; assert.equal(r.lever!.end, 'auto'); near(r.amount, -2000, 1); near(a.u.cash, 1e6 - 3000, 1); assert.equal(a.u.owed, 0); }
    if (top) assert.ok(top.u.levers[top.c.id], '賺再多也不會自動平倉');
  }
});
test('股價一口氣跳再多，最多賠押金的 3 倍；先扣現金，不夠的變成欠款，總資產少掉的一樣多', () => {
  for (const [dir, k] of [[1, 0.1], [-1, 9]] as const) {
    const g = world(), u = player(g, '甲', 1000), c = npc(g), f = g.found(u.id, '甲公司', 'food'); f.treasury += 50_000; u.cash = 1500; const from = g.networth(u.id);
    open(g, u.id, c, dir, 100); move(c, k); leverStep(g); assert.equal(u.cash, 0); assert.equal(u.owed, 1500); near(g.networth(u.id), from - 3000, 1); assert.equal(g.dirty.ledger.at(-1)!.lever!.owed, 1500); assert.equal(broken(g), null);
  }
});
test('欠款：收入先還一半，過期全部還；還清以前不能再投資；還清就恢復', () => {
  const g = world(), u = player(g, '甲', 0), v = player(g, '乙', 1e6), c = npc(g), f = g.found(u.id, '甲公司', 'food'); u.owed = 1000; u.oweUntil = g.meta.now + OWE.graceMs; const worth = g.networth(u.id);
  g.credit(u.id, 400, 'collect', f); assert.deepEqual([u.cash, u.owed], [200, 800]); near(g.networth(u.id), worth + 400);
  for (const fn of [() => open(g, u.id, c, 1, 2, 10), () => g.trade(u.id, c.id, 'buy', 1), () => g.placeOrder(u.id, c.id, 'buy', 1, 1), () => openShort(g, u.id, c.id, 1), () => g.inject(u.id, 1), () => g.pay(u, 1, 'ad', null), () => g.needOwn(u, 1)]) throws(fn, /槓桿欠款/);
  { const t = f.treasury; f.treasury = -1; f.debtUntil = g.meta.now + HOUR; throws(() => g.inject(u.id, 50), /最多只能投 1 進公司/); g.inject(u.id, 1); assert.equal(f.debtUntil, 0); f.treasury = t; } // 救快倒的公司可以，但只能補到剛好
  throws(() => g.lack(u.id, f.treasury + 5), /槓桿欠款/);
  throws(() => repayOwed(g, u.id, 500), /現金不夠/); throws(() => repayOwed(g, u.id, -1), /金額/); repayOwed(g, u.id, 100); assert.deepEqual([u.cash, u.owed], [99, 700]);
  g.meta.now = u.oweUntil; g.credit(u.id, 300, 'dividend', c); assert.deepEqual([u.cash, u.owed], [99, 400]); g.credit(u.id, 1000, 'sell', c); assert.deepEqual([u.cash, u.owed, u.oweUntil], [699, 0, 0]); g.trade(u.id, c.id, 'buy', 1); throws(() => repayOwed(g, v.id, 1), /沒有/);
});
test('欠款過期：賣掉股票、結束空單和掛單來還，現金留 3 萬；利息每小時算', () => {
  const g = world(), u = player(g, '甲', 2e6), [c, d] = [npc(g), npc(g, 1)]; g.trade(u.id, c.id, 'buy', 100); d.mean = d.lp; openShort(g, u.id, d.id, 10); g.placeOrder(u.id, npc(g, 2).id, 'buy', 5, 1); u.cash = 40_000; u.owed = 1e7; u.oweUntil = g.meta.now + HOUR;
  oweHour(g); near(u.owed, 1e7 * (1 + OWE.daily / 24), 1); assert.equal(g.holding(u.id, c.id).qty, 100);
  g.meta.now += HOUR; const worth = g.networth(u.id); oweHour(g); assert.equal(g.holding(u.id, c.id).qty, 0); assert.deepEqual(u.shorts, {}); assert.equal(g.userOrders(u.id).length, 0); assert.ok(u.cash <= 40_000 && u.cash >= 30_000 - 1); assert.ok(u.owed < 1e7); assert.ok(g.networth(u.id) < worth && g.networth(u.id) > worth - 1e7 * 0.002); assert.equal(broken(g), null);
});
test('欠款過期：現金夠就只用現金，不賣股票；不夠就賣到夠還為止', () => {
  const g = world(), u = player(g, '甲', 2e6), c = npc(g); g.trade(u.id, c.id, 'buy', 500); const p = g.price(c); u.owed = 1000; u.oweUntil = g.meta.now; oweHour(g); assert.equal(u.owed, 0); assert.equal(g.holding(u.id, c.id).qty, 500);
  u.cash = 30_000; u.owed = p * 100; u.oweUntil = g.meta.now; oweHour(g); assert.equal(u.owed, 0); const left = g.holding(u.id, c.id).qty; assert.ok(left > 380 && left < 400, `${left}`);
});
test('公司倒閉、東山再起金都洗不掉欠款；補助金不會因為欠債多給', () => {
  const g = world(), u = player(g, '甲', 0), f = g.found(u.id, '甲公司', 'food'); u.owed = 50_000; u.oweUntil = g.meta.now + HOUR; g.goBust(f, '{c}倒了'); assert.equal(u.owed, 50_000); near(u.cash, 30_000); assert.equal(u.aid, 0);
  g.found(u.id, '甲二公司', 'food'); g.inject(u.id, 20_000); u.cash = 50_000; throws(() => g.inject(u.id, 10_001), /最多只能投/); g.inject(u.id, 1); u.cash = 30_000; // 東山再起金可以拿去重開，再多就不行
  g.meta.now += 2 * HOUR; oweHour(g); near(u.cash, 30_000); assert.ok(u.owed > 50_000);
});
test('一多一空：兩個小號加起來賺不到；開不起賠不起的單，錢搬走就馬上強制平倉', () => {
  const g = world(), a = player(g, '甲', 9000), b = player(g, '乙', 9000), c = npc(g); throws(() => open(g, a.id, c, 1, 100, 3001), /押金最多 3,000/); open(g, a.id, c, 1, 100, 3000); open(g, b.id, c, -1, 100, 3000); throws(() => open(g, a.id, npc(g, 1), 1, 100, 100), /賠不起/);
  c.lp += 0.029; c.mean = c.lp; leverStep(g); const before = g.networth(a.id) + g.networth(b.id); assert.ok(before < 18_000); c.lp += 0.002; leverStep(g); assert.equal(b.owed, 0); assert.ok(b.cash < 200);
  const h = world(), x = player(h, '丙', 9000), k = npc(h); open(h, x.id, k, 1, 100, 3000); x.cash = 0; move(k, 0.993); leverStep(h); assert.ok(x.levers[k.id], '還有押金'); x.cash = 0; move(k, 0.985); leverStep(h); assert.deepEqual(x.levers, {}); assert.equal(h.dirty.ledger.at(-1)!.lever!.end, 'broke');
});
test('押金賠光只通知一次；借錢的費用照持有時間收，從押金扣，不動現金', () => {
  const g = world(), u = player(g), c = npc(g); open(g, u.id, c, 1, 5); const l = u.levers[c.id]!, paid = l.paid, cash = u.cash;
  g.meta.now += DAY; for (let i = 0; i < 3; i++) leverFees(g); near(l.paid - paid, l.qty * g.price(c) * LEVER.daily, 0.2); assert.equal(u.cash, cash);
  l.paid = paid; move(c, 0.79); leverStep(g); leverStep(g); assert.equal(g.dirty.logs.filter((x) => /押金賠光了/.test(x.text)).length, 1);
});
test('看得出接下來會往哪邊走的時候不能開；還沒公開的不能透露', () => {
  const g = world(), u = player(g), c = npc(g), { meta } = g, now = meta.now, ok = () => needLever(g, u, c), no = (m: RegExp) => throws(ok, m); ok();
  meta.hot = [{ id: c.id, from: now + HOUR, until: now + 2 * HOUR }]; ok(); meta.hot[0]!.from = now; no(/正在飆漲/); meta.hot = [];
  c.lendAt = now + HOUR; no(/大漲過/); c.lendAt = 0; meta.crises = [{ id: c.id, until: now + DAY, dies: false }]; no(/財務危機/); meta.crises = [];
  meta.drifts = [{ target: 'tide', id: c.id, perMs: -1e-9, from: now, until: now + HOUR }]; ok(); meta.drifts = [];
  meta.omenAt = now; no(/傳聞/); meta.omenAt = 0; c.dealAt = now; no(/換老闆/); c.dealAt = 0;
  g.advance(now + 12 * 60_000, 60_000); calm(g); g.advance(meta.now + 60_000); assert.ok(g.swing(c.id, 10) < 0.1);
  meta.pulse = { [c.id]: [[meta.now, Math.exp(c.lp)]], 0: [[meta.now, meta.index.v]] }; ok(); c.lp += LEVER.fast[0]![1] * 1.05; no(/股價剛剛動得太快/); g.meta.now += 3 * 60_000; ok(); g.meta.now -= 3 * 60_000; c.lp -= LEVER.fast[0]![1] * 1.05; meta.index.v *= 1.0095; no(/整個股市/);
});
test('真的有凶兆的黑天鵝，和虛驚一場一樣先不能開', () => {
  for (let s = 1; s < 9; s++) { const g = world(s), u = player(g), before = g.dirty.events.length; spawnSwan(g); const omen = g.dirty.events.slice(before).some((e) => e.kind === 'rumor'); if (omen) throws(() => needLever(g, u, npc(g)), /傳聞/); else needLever(g, u, npc(g)); }
});
test('只有電腦公司能開；買過新聞、已經有單、倍數和押金亂填、股價變了都擋下來', () => {
  const g = world(), u = player(g), c = npc(g), f = g.found(player(g, '乙', 5e6).id, '乙公司', 'food'), p = g.price(c);
  throws(() => open(g, u.id, f, 1, 2), /電腦公司/); throws(() => openLever(g, u.id, c.id, { dir: 2, times: 5, margin: 100 }), /做多或做空/);
  for (const times of [1, 3, 101, 1000, '100', NaN, undefined]) throws(() => openLever(g, u.id, c.id, { dir: 1, times, margin: 1000 }), /倍數/);
  for (const margin of [0, -5, 1.5, NaN, Infinity, '1000', undefined]) throws(() => openLever(g, u.id, c.id, { dir: 1, times: 5, margin }), /押金/);
  throws(() => open(g, u.id, c, 1, 2, 1), /押金太少/); throws(() => open(g, u.id, c, 1, 100, 1000, p * 0.998), /剛剛變成/); throws(() => open(g, u.id, c, -1, 100, 1000, p * 1.002), /剛剛變成/); open(g, u.id, c, 1, 100, 1000, p * 1.002);
  throws(() => open(g, u.id, c, -1, 5), /已經有槓桿單/); throws(() => closeLever(g, u.id, npc(g, 1).id), /沒有槓桿單/); u.cash = 10; throws(() => open(g, u.id, npc(g, 1), 1, 5), /現金不夠/);
});
test('抱不滿一小時也要付利息；整點前後開倉付的一樣多', () => {
  const pay = (skip: number) => { const g = world(), u = player(g), c = npc(g); g.meta.now += skip; open(g, u.id, c, 1, 5, 1e5); const l = u.levers[c.id]!, paid = l.paid; g.meta.now += 30 * 60_000; const { sale } = closeLever(g, u.id, c.id); return sale.lever!.paid - paid - l.qty * g.price(c) * LEVER.fee; };
  near(pay(0), pay(59 * 60_000), 0.1); near(pay(0), (5e5 * LEVER.daily) / 48, 10);
});
test('全部股票一起動時，股價一動就不能開；還沒動的時候不透露', () => {
  const g = world(), u = player(g), c = npc(g), { meta } = g, now = meta.now;
  meta.drifts = [{ target: 'tide', id: c.id, perMs: -1e-6, from: now + 1000, until: now + 181_000 }]; needLever(g, u, c); meta.now += 1000; needLever(g, u, c); meta.now += 1; throws(() => needLever(g, u, c), /整個股市/); meta.now += 180_000; needLever(g, u, c);
});
test('大的好消息後八小時不能做多、可以做空；整個產業都算；小消息不擋', () => {
  const g = world(), u = player(g), c = npc(g), other = g.active().find((x) => x.kind === 'npc' && x.industry !== c.industry)!, now = g.meta.now;
  g.meta.tips = [{ industry: c.industry, dir: 1, from: now, until: now + LEVER.loudMs }]; throws(() => open(g, u.id, c, 1, 5), /現在只能做空/); open(g, u.id, c, -1, 5); open(g, u.id, other, 1, 5); closeLever(g, u.id, c.id);
  g.meta.tips.push({ id: c.id, dir: -1, from: now, until: now + HOUR }); throws(() => open(g, u.id, c, -1, 5), /晚點/); g.meta.now += LEVER.loudMs; open(g, u.id, c, 1, 5);
  let loud = 0; for (let s = 1; s < 4; s++) { const w = world(s), seen: GameEvent[] = []; w.onEvent = (e) => void seen.push(e); w.advance(w.meta.now + 5 * HOUR); const big = seen.flatMap((e) => (e.kind === 'industry' || e.kind === 'company' || e.kind === 'meme' ? (e.impact ?? []).filter((i, _, all) => all.every((x) => !x.text.includes('股價')) && Number(/([\d.]+)%/.exec(i.text)?.[1]) > LEVER.loud * 100 + 0.5) : [])).length; const tips = w.meta.tips.filter((x) => x.dir).length; assert.ok(tips >= big, `${tips} ${big}`); loud += big; } assert.ok(loud > 0);
});
test('突發抉擇挑中的股票：贏的人漲完前不能開；公開前別人看不出來，公開後都不能開', () => {
  const g = world(), u = player(g), v = player(g, '乙'), f = g.found(u.id, '甲公司', 'food'), [x] = (g as unknown as { risers(c: Company, n: number): { c: Company }[] }).risers(f, 40).map((p) => p.c).filter((c) => c.kind === 'npc'), t = g.meta.now;
  throws(() => needLever(g, u, x!), /先知道/); needLever(g, v, x!); g.meta.now = t + 5 * 60_000; throws(() => needLever(g, v, x!), /還在漲/); g.meta.now = t + 16 * 60_000; needLever(g, u, x!); needLever(g, v, x!);
});
test('補助金不能拿來開；自己賺到的部分可以；開公司的估值不算', () => {
  { const g = world(), u = player(g, '新人', 1e5); u.aid = 1e5; g.found(u.id, '新人公司', 'food'); assert.ok(g.ownWorth(u) > 2000); throws(() => open(g, u.id, npc(g), 1, 100, 1000), /補助金/); }
  const g = world(), u = player(g); u.aid = 1e6; assert.equal(leverView(g, u, npc(g)).ok, false); throws(() => open(g, u.id, npc(g), 1, 5), /補助金/); u.cash += LEVER.founding + 3 * 1500; assert.equal(leverView(g, u, npc(g)).own, 1500); open(g, u.id, npc(g), 1, 5); throws(() => open(g, u.id, npc(g, 1), 1, 5), /賠得起/);
});
test('每人和全部人合計都有上限；不影響股價，也不占市場上的股數', () => {
  const g = world(), c = npc(g), lp = c.lp, max = leverRoom(g, c), p = g.price(c), full = Math.floor((max * p) / 10), n = Math.round(LEVER.total / LEVER.cap);
  throws(() => open(g, player(g, '多', 1e9).id, c, 1, 10, Math.ceil((max * p) / 10) + Math.ceil(p)), /押金最多/);
  for (let i = 0; i < n; i++) open(g, player(g, `人${i}`, 1e9).id, c, i % 2 ? 1 : -1, 10, full);
  throws(() => open(g, player(g, '尾', 1e9).id, c, 1, 2, 1e5), /押金最多|用完/); assert.equal(c.lp, lp); assert.equal(g.heldTotal(c.id), 0);
});
test('大事件倒數中最高 20 倍；揭曉前超過的先平倉，留下的照結果算', () => {
  const g = world(), c = npc(g), a = player(g, '甲'), b = player(g, '乙'), d = player(g, '丙'); open(g, a.id, c, 1, 100); open(g, b.id, c, 1, 20);
  g.meta.mega = { id: 1, companyId: c.id, name: c.name, up: true, size: 0.1, at: g.meta.now, text: 'x' }; assert.equal(leverMost(g, c), LEVER.mega); assert.equal(leverMost(g, npc(g, 1)), 100); throws(() => open(g, d.id, c, 1, 50), /最高 20 倍/); open(g, d.id, c, -1, 20);
  settleMega(g); assert.deepEqual(a.levers, {}); assert.equal(g.dirty.ledger.findLast((r) => r.userId === a.id)!.lever!.end, 'mega'); assert.ok(b.levers[c.id] && d.levers[c.id]); assert.ok(g.networth(b.id) > 1e6 !== g.networth(d.id) > 1e6); assert.ok(g.dirty.logs.some((x) => x.userId === b.id && /槓桿單/.test(x.text)));
  // 最高倍數碰上最大的反向，剛好賠到上限，才不會賠的有底、賺的沒底
  assert.ok(LEVER.mega * 0.15 <= LEVER.lose);
});
test('有人買新聞：股價動之前全部平倉，買家和小號都賺不到；之後半小時不能開', () => {
  const g = world(), c = npc(g), rich = player(g, '老闆', 5e7), alt = player(g, '小號'), f = g.found(rich.id, '老闆公司', 'food'); f.status = 'listed'; f.shares = 1000; f.founderShares = 700; f.lp = f.mean = Math.log(1000); f.listedAt = 0;
  open(g, alt.id, c, 1, 50); const p = g.price(c); buyAd(g, rich.id, c.id, true, 'front'); const r = g.dirty.ledger.findLast((x) => x.userId === alt.id)!;
  assert.deepEqual(alt.levers, {}); assert.equal(r.lever!.end, 'ad'); assert.equal(r.price, p); assert.ok(alt.cash < 1e6); throws(() => open(g, alt.id, c, 1, 50), /動得太快/); g.meta.ads[0]!.t -= LEVER.adMs; needLever(g, alt, c);
});
test('公司倒閉：做多賠股票金額，做空全賺；不會留下孤兒單', () => {
  const g = world(), c = npc(g), a = player(g, '甲'), b = player(g, '乙'); open(g, a.id, c, 1, 2); open(g, b.id, c, -1, 50); g.goBust(c, '{c}倒了');
  near(a.cash, 1e6 - 2002, 300); assert.ok(b.cash > 1e6 + 49 * 1000); assert.deepEqual([a.levers, b.levers], [{}, {}]); g.advance(g.meta.now + HOUR); assert.equal(broken(g), null);
});
test('存檔讀回來一樣；舊存檔沒有槓桿單、空單照舊；資產變動加得起來', async () => {
  const db = await openEmbedded(), s = new Store(db), g = calm(await s.load(Date.now(), makeRng(3))), u = player(g), c = npc(g, 2);
  await s.commit(g, [{ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, 'a', 'a', 'a', JSON.stringify(u)] }]);
  const from = snap(g, u.id); open(g, u.id, c, 1, 2); g.advance(g.meta.now + 5 * 60_000); assert.ok(u.levers[c.id]); await s.commit(g, [], true);
  const g2 = await new Store(db).load(g.meta.now, makeRng(4)); assert.deepEqual(g2.user(u.id).levers, u.levers); assert.ok(Object.keys(g2.meta.pulse).length > 5); assert.deepEqual(g2.meta.pulse, g.meta.pulse); near(g2.networth(u.id), g.networth(u.id));
  const rows = (await db.query('SELECT data FROM ledger WHERE user_id = $1', [u.id])).map((r) => r.data), list = whyChanged(g, u, from, new Map(), rows, []); assert.ok(Math.abs(list.reduce((n, x) => n + x.amount, 0) - (g.networth(u.id) - from.worth)) <= 2); assert.ok(list[1]!.lines.some((x) => /槓桿/.test(x.text)));
  closeLever(g, u.id, c.id); await s.commit(g, [], true); const got = await gainsOf(db, g, u.id); assert.equal(got[0]!.lever!.times, 2);
  await db.query(`UPDATE users SET data = data - 'levers'`); await db.query(`UPDATE meta SET value = value #- '{state,omenAt}' #- '{state,tips}' #- '{state,pulse}' WHERE key = 'game'`);
  const g3 = await new Store(db).load(g.meta.now, makeRng(5)); assert.deepEqual(g3.user(u.id).levers, {}); assert.equal(g3.meta.omenAt, 0); assert.deepEqual(g3.meta.tips, []); assert.equal(broken(g3), null); calm(g3); open(g3, u.id, npc(g3), -1, 100);
});
