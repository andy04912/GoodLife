// 內線情報：買了一定準、只有買的人知道是哪一檔；槓桿照平常的規則，不另外擋。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CFG, DAY, HOUR } from '../shared/economy.ts';
import { openEmbedded } from '../server/db.ts';
import { GAMBLES } from '../server/gambles.ts';
import { Game, GameError, broken, makeRng, type Company } from '../server/game.ts';
import { INSIDER, isTipped, pickTip, tipPrice } from '../server/insider.ts';
import { leverView } from '../server/lever.ts';
import { announce } from '../server/mega.ts';
import { openShort, shortView } from '../server/short.ts';
import { Store } from '../server/store.ts';
import { spawnSwan } from '../server/waves.ts';

const TIP = GAMBLES.findIndex((x) => x.tip), MINUTE = 60_000, throws = (fn: () => unknown, msg: RegExp) => assert.throws(fn, (e) => e instanceof GameError && msg.test(e.message));
function world(seed = 1) { const g = new Game(makeRng(seed)); g.seed(Date.UTC(2026, 11, 28, 4), 2 * HOUR); return g; }
function boss(g: Game, name = '甲') { const u = g.addUser(name), c = g.found(u.id, `${name}公司`, 'food'); c.treasury = 50_000; c.offer = { gamble: TIP, until: g.meta.now + HOUR, base: 2000 }; return { u, c }; }
const npcs = (g: Game) => g.active().filter((c) => c.kind === 'npc' && c.status === 'listed');
const buy = (g: Game, id: number) => { const r = g.decide(id, 0)!; return { r, tip: g.meta.insider.at(-1)!, x: g.company(g.meta.insider.at(-1)!.id) }; };

test('買情報：扣公司現金、當場知道是哪一檔和方向；跳過不用錢', () => {
  const g = world(), { u, c } = boss(g), from = c.nextOffer, { r, tip, x } = buy(g, u.id);
  assert.equal(c.treasury, 48_000); assert.equal(r.tier, 'buy'); assert.equal(r.delta, -2000); assert.equal(r.effects[0]!.companyId, x.id); assert.match(r.effects[0]!.text, tip.move > 0 ? /至少漲 (6|7|8|9|10)%/ : /至少跌 (6|7|8|9|10)%/); assert.equal(c.offer, null); assert.ok(c.nextOffer > from); assert.equal(x.kind, 'npc'); assert.equal(broken(g), null);
  const h = world(), b = boss(h); h.decide(b.u.id, null); assert.equal(b.c.treasury, 50_000); assert.equal(h.meta.insider.length, 0);
});
test('公司現金不夠：要說好才從個人現金補；都不夠就買不成，什麼都沒變', () => {
  const g = world(), { u, c } = boss(g); c.treasury = 500; throws(() => g.decide(u.id, 0), /公司現金不夠/); assert.ok(c.offer && !g.meta.insider.length);
  const cash = u.cash; g.decide(u.id, 0, true); assert.equal(c.treasury, 0); assert.equal(u.cash, cash - 1500);
  const h = world(), b = boss(h); b.c.treasury = 0; b.u.cash = 100; throws(() => h.decide(b.u.id, 0, true), /還是不夠/); assert.ok(b.c.offer && !h.meta.insider.length);
});
test('百分之百準：不管大盤、快報、買新聞怎麼推，時間到一定到；漲跌都有', () => {
  let ups = 0, n = 0;
  for (let s = 1; s <= 25; s++) { const g = world(s), u = g.addUser('甲'); for (let k = 0; k < 8; k++) {
    g.advance(g.meta.now + 3 * HOUR * g.rng.uniform()); while (g.meta.drifts.some((d) => d.target === 'tide' && d.perMs < 0 && d.from! < g.meta.now)) g.advance(g.meta.now + MINUTE); /* 黑天鵝正在跌的那幾分鐘，借不到股票，買不了 */ const { c, ...tip } = pickTip(g, u.id), from = g.price(c), dir = Math.sign(tip.move); g.meta.insider.push(tip); n++; ups += Number(dir > 0);
    if (k % 2) g.meta.drifts.push({ target: 'price', id: c.id, perMs: (-dir * 0.12) / (20 * MINUTE), until: g.meta.now + 20 * MINUTE }); // 有人在這時候買反方向的新聞
    if (k === 3) g.meta.nextSwan = g.meta.nextBull = g.meta.nextCrisis = g.meta.now; if (k === 5) g.spawnSurge();
    g.advance(tip.until, 7000); assert.ok(dir * Math.log(g.price(c) / from) >= Math.abs(tip.move) - 1e-3, `${s}-${k}`); assert.equal(c.status, 'listed');
  } }
  assert.ok(ups > n * 0.35 && ups < n * 0.65, `${ups}/${n}`);
});
test('已經排好的黑天鵝會撞上：情報說的一定是跌；還沒排的延到十分鐘之後', () => {
  const g = world(), { u } = boss(g); g.meta.drifts = []; while (!g.meta.drifts.some((d) => d.target === 'tide' && d.from! > g.meta.now + 5 * MINUTE)) { g.meta.drifts = []; spawnSwan(g); }
  g.meta.now = Math.min(...g.meta.drifts.map((d) => d.from!)) - 2 * MINUTE; assert.ok(buy(g, u.id).tip.move < 0);
  const h = world(), b = boss(h); h.meta.drifts = []; h.meta.bull = h.meta.shock = null; const { tip } = buy(h, b.u.id); h.meta.nextSwan = h.meta.now; h.advance(tip.until - 1000, 1000); assert.ok(!h.meta.drifts.some((d) => d.target === 'tide')); h.advance(tip.until + HOUR); assert.ok(h.meta.shock || h.meta.nextSwan > h.meta.now);
});
test('買的人一定用得上：會跌的手上有或借得到；大事件、危機、自己買過新聞的不挑', () => {
  for (let s = 1; s <= 12; s++) { const g = world(s), u = g.addUser('甲'), u2 = u.id; const mega = announce(g, g.meta.now + HOUR)!; for (let i = 0; i < 20; i++) { const { c, move } = pickTip(g, u2); assert.notEqual(c.id, mega.companyId); assert.equal(c.kind, 'npc'); if (move < 0) { assert.ok(shortView(g, u, c).room > 0); openShort(g, u2, c.id, 1); delete u.shorts[c.id]; } else g.trade(u2, c.id, 'buy', 1), g.setHolding(u2, c.id, 0, 0); } }
});
test('公告只說誰買到，不說哪一檔；槓桿不另外擋，也不會因此看出是哪一檔', () => {
  const g = world(), { u } = boss(g), other = g.addUser('乙'); other.aid = 0; other.cash = 1e6; g.dirty.events = []; u.aid = 0; u.cash = 1e6; Object.assign(g.meta, { omenAt: 0, tips: [], pulse: {}, drifts: [] }); const can = (who: typeof u) => npcs(g).map((c) => leverView(g, who, c).ok), before = [can(u), can(other)], { tip, x } = buy(g, u.id), e = g.dirty.events.find((k) => k.kind === 'insider')!;
  assert.match(e.text, /^甲得到內線情報/); assert.equal(e.companyId, null); assert.equal(e.industry, null); assert.ok(!JSON.stringify(g.dirty.events).includes(x.name)); assert.ok(!e.tone);
  assert.ok(g.dirty.logs.filter((l) => l.companyId === x.id || l.text.includes(x.name)).every((l) => l.userId === u.id));
  assert.deepEqual([can(u), can(other)], before); assert.ok(before[0]!.some(Boolean) && before[1]!.some(Boolean)); assert.equal(e.impact, undefined);
  g.meta.now = tip.until; assert.ok(!isTipped(g, x.id));
});
test('盡量不挑已經有人開槓桿的；兩個人同時買，拿到的是不同檔', () => {
  const g = world(), { u } = boss(g), b = boss(g, '乙'), list = npcs(g), free = list.slice(0, 6); for (const c of list) if (!free.includes(c)) b.u.levers[c.id] = { dir: 1, times: 2, qty: 1, margin: 1, entry: 1, paid: 0, at: 0, fed: 0, warned: true };
  let hit = 0; for (let i = 0; i < 40; i++) { const { c } = pickTip(g, u.id); hit += Number(free.includes(c)); } assert.equal(hit, 40); b.u.levers = {};
  assert.notEqual(buy(g, u.id).x.id, buy(g, b.u.id).x.id);
});
test('價格：小公司 900 起，跟著公司變大，但有上限；上班中約一成的大機會是它，小事不會出現', () => {
  const g = world(), { u, c } = boss(g); assert.equal(tipPrice(g, 3000), 900); assert.equal(tipPrice(g, 1e12), tipPrice(g, 1e9)); assert.ok(tipPrice(g, 1e12) > 2000 && tipPrice(g, 1e12) < 20_000);
  let tips = 0, big = 0; c.trouble = null; c.nextTrouble = Infinity;
  for (let i = 0; i < 1500; i++) { c.offer = null; i % 2 ? g.touch(u.id) : (u.seen.t = g.meta.now - CFG.offerAwayMs); c.nextOffer = g.meta.now; g.advance(g.meta.now + 1000); const v = g.offerView(c)!; if (!v.small) big++; if (v.choices[0]!.tier === 'buy') { tips++; assert.ok(!v.small); assert.equal(v.choices[0]!.loss, tipPrice(g, 3000)); assert.equal(v.choices[0]!.chance, 1); } }
  assert.ok(tips / big > 0.06 && tips / big < 0.14, `${tips}/${big}`);
});
test('存檔讀回來，情報照樣準；舊存檔沒有這個欄位也讀得到', async () => {
  const db = await openEmbedded(), s = new Store(db), g = await s.load(Date.now() - DAY, makeRng(3)), { u } = boss(g);
  await s.commit(g, [{ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, 'a', 'a', 'a', JSON.stringify(u)] }]);
  const from = (c: Company) => g.price(c), { tip, x } = buy(g, u.id), p = from(x); await s.commit(g, [], true);
  const g2 = await new Store(db).load(g.meta.now, makeRng(9)); assert.deepEqual(g2.meta.insider, g.meta.insider); g2.advance(tip.until); assert.ok(Math.sign(tip.move) * Math.log(g2.price(g2.company(x.id)) / p) >= Math.abs(tip.move) - 1e-3); assert.equal(INSIDER.ms, 10 * MINUTE);
  await db.query(`UPDATE meta SET value = value #- '{state,insider}' WHERE key = 'game'`); assert.deepEqual((await new Store(db).load(g.meta.now, makeRng(5))).meta.insider, []);
});
