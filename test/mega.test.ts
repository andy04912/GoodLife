// 全服大事件：公平性、保密、排程、存檔與撞期。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, HOUR, MEGA, megaMove, megaPitch } from '../shared/economy.ts';
import { openEmbedded } from '../server/db.ts';
import { Game, makeRng } from '../server/game.ts';
import { ODDS, announce, blockMega, blockOf, doubleMega, settleMega, skipMissed } from '../server/mega.ts';
import { backPrice, creditBase, creditCap, ownerPrice } from '../server/money.ts';
import { cap } from '../server/politics.ts';
import { clearStart } from '../server/waves.ts';
import { Store } from '../server/store.ts';
import { snap, whyChanged } from '../server/why.ts';

const MINUTE = 60_000, NOON = Date.UTC(2026, 11, 28, 2); // 台北 10:00
function world(seed: number) {
  const g = new Game(makeRng(seed)); g.seed(NOON, 2 * HOUR);
  g.meta.nextSwan = g.meta.nextCrisis = Infinity; g.meta.nextMega = NOON + 30 * MINUTE; // 第一次固定在一小時後揭曉，方便對時間
  return { g, u: g.addUser('甲') };
}
const said = (g: Game, re: RegExp) => g.dirty.events.filter((e) => e.kind === 'mega' && re.test(e.text));

test('長期不賺不賠：六成照預告、四成反向 1.5 倍，平均是 0；抽出來的比例與幅度也對', () => {
  for (const up of [true, false]) for (const size of ODDS.sizes) {
    assert.ok(Math.abs(ODDS.hit * megaMove(up, size, true) + (1 - ODDS.hit) * megaMove(up, size, false)) < 1e-12);
    assert.ok(Math.abs(megaMove(up, size, false) + megaMove(up, size, true) * 1.5) < 1e-12);
  }
  const { g } = world(1); let hits = 0, sum = 0, ups = 0; const N = 6000;
  for (let i = 0; i < N; i++) {
    g.meta.mega = null;
    const m = announce(g, g.meta.now)!, c = g.company(m.companyId), lp = c.lp, fund = c.fund;
    ups += Number(m.up);
    settleMega(g);
    const d = g.meta.megaDone!, real = Math.exp(c.lp - lp) - 1;
    assert.ok(Math.abs(real - megaMove(m.up, m.size, d.hit)) < 1e-9); assert.ok(Math.abs(c.fund / fund - 1 - real) < 1e-9, '獲利同步調整，事後不會自己漲跌回去');
    hits += Number(d.hit); sum += real; c.lp = lp; c.fund = fund;
  }
  assert.ok(Math.abs(hits / N - 0.6) < 0.025, `照預告 ${hits / N}`); assert.ok(Math.abs(sum / N) < 0.012, `平均 ${sum / N}`);
  assert.ok(Math.abs(ups / N - 0.5) < 0.02, `預告漲跌各半：${ups / N}`);
});

test('預告、倒數、揭曉：間隔隨機 2～3 小時，全天都有；沒有玩家公司上市時只挑電腦公司，不會連續點名同一檔', () => {
  const { g } = world(2), at: number[] = [], who: number[] = [];
  g.onEvent = (e) => { if (e.kind === 'mega' && e.move !== undefined) { at.push(g.meta.megaDone!.at); who.push(e.companyId!); assert.equal(g.company(e.companyId!).kind, 'npc'); } };
  g.advance(NOON + 29 * MINUTE); assert.equal(g.meta.mega, null);
  g.advance(NOON + 31 * MINUTE); const m = g.meta.mega!; assert.equal(m.at, NOON + HOUR);
  g.advance(m.at - 1000); assert.equal(g.meta.mega, m); assert.equal(at.length, 0);
  g.advance(m.at, 1000); assert.equal(g.meta.mega, null); assert.equal(g.meta.megaDone!.id, m.id); assert.ok(g.urgent);
  g.advance(NOON + 14 * DAY);
  const gaps = at.slice(1).map((t, i) => (t - at[i]!) / HOUR); assert.ok(gaps.every((x) => x >= 2 && x <= 3), `${Math.min(...gaps)}～${Math.max(...gaps)}`);
  assert.ok(Math.min(...gaps) < 2.15 && Math.max(...gaps) > 2.85 && at.length > 120, '真的有在變'); assert.equal(new Set(at.map((t) => new Date(t).getUTCHours())).size, 24, '每個鐘點都遇得到');
  who.forEach((id, i) => assert.ok(!who.slice(Math.max(0, i - ODDS.rest), i).includes(id), '最近點名過的不再點'));
});

test('玩家看到的文字不寫機率', () => {
  const { g } = world(12); g.advance(NOON + 3 * DAY); const all = said(g, /./).map((e) => e.text); assert.ok(all.length > 40);
  for (const t of [...all, megaPitch(true, 0.1), megaPitch(false, 0.1)]) assert.ok(!/[46]0 ?%|六成|四成|機率 ?\d|\d% ?(的)?機/.test(t), t);
  assert.match(megaPitch(true, 0.1), /很有機率成功 \+10%，些微機率失敗 −15%/); assert.match(megaPitch(false, 0.08), /很有機率下跌 −8%，些微機率反彈 \+12%/);
});

test('揭曉前任何地方都沒有答案：同一個存檔可以走向兩種結果', () => {
  const { g } = world(3); g.advance(NOON + 45 * MINUTE);
  assert.deepEqual(Object.keys(g.meta.mega!).sort(), ['at', 'companyId', 'id', 'name', 'size', 'text', 'up']); assert.ok(!g.meta.drifts.some((d) => d.target === 'price' && d.id === g.meta.mega!.companyId));
  const seen = new Set<boolean>(), saved = structuredClone(g.meta);
  for (let i = 0; i < 20; i++) { g.meta = structuredClone(saved); g.meta.now = saved.mega!.at; g.rng = makeRng(i); settleMega(g); seen.add(g.meta.megaDone!.hit); }
  assert.equal(seen.size, 2);
});

test('揭曉的漲跌一次到位，之後不會繼續漲或跌回來', () => {
  let drift = 0; const N = 60;
  for (let i = 0; i < N; i++) { const { g } = world(500 + i); g.advance(NOON + HOUR); const d = g.meta.megaDone!, c = g.company(d.companyId); assert.ok(c.status === 'listed'); g.meta.drifts = []; g.meta.nextMega = Infinity; const p = g.price(c); g.advance(g.meta.now + 6 * HOUR); drift += (Math.log(g.price(c) / p) * Math.sign(d.move)) / N; }
  assert.ok(Math.abs(drift) < 0.03, `事後順勢 ${drift}`);
});

test('黑天鵝的崩跌會避開倒數，但不會因此變少；倒數中的股票不會同時飆漲、爆危機', () => {
  const { g } = world(4); g.advance(NOON + 45 * MINUTE); const m = g.meta.mega!;
  assert.ok(clearStart(g, g.meta.now, 10 * MINUTE) > m.at); assert.ok(clearStart(g, g.meta.nextMega - 5 * MINUTE, 10 * MINUTE) > g.meta.nextMega + MEGA.leadMs); assert.equal(clearStart(g, m.at + 20 * MINUTE, 10 * MINUTE), m.at + 20 * MINUTE, '沒撞到就不動');
  for (let i = 0; i < 60; i++) { assert.notEqual(g.spawnSurge()?.company.id, m.companyId); assert.notEqual(g.spawnCrisis()?.company.id, m.companyId); }
  const c = world(6).g; let swans = 0, megas = 0; c.onEvent = (e) => { if (e.kind === 'mega' && e.move !== undefined) megas++; if (/^黑天鵝・/.test(e.text)) { swans++; assert.equal(c.meta.mega, null, '黑天鵝發生時沒有大事件在倒數'); } };
  for (let i = 0; i < 40; i++) { c.meta.nextBull = Infinity; c.meta.nextSwan = c.meta.now + 5 * HOUR * c.rng.uniform(); c.advance(c.meta.now + DAY); } assert.ok(swans >= 39, `${swans}`); assert.ok(megas > 370, `有凶兆時大事件照常舉辦：${megas}`);
});

test('持股的人會收到通知，離線報告寫得出大事件', () => {
  const { g, u } = world(7); g.advance(NOON + 45 * MINUTE); const c = g.company(g.meta.mega!.companyId); g.trade(u.id, c.id, 'buy', 50); g.touch(u.id); const from = snap(g, u.id);
  g.advance(NOON + HOUR); assert.ok(g.dirty.logs.some((x) => x.userId === u.id && /大事件揭曉：你持有的/.test(x.text)));
  const why = whyChanged(g, u, from, new Map(), g.dirty.ledger.filter((r) => r.userId === u.id && r.t > from.t), g.dirty.events); assert.match(why[1]!.lines[0]!.note!, /其中大事件 [+−]/);
});

test('重開機：倒數接著走、結果不重抽；停機錯過的不補辦；舊存檔讀得進來', async () => {
  const db = await openEmbedded(), store = new Store(db), g = await store.load(NOON, makeRng(8)), u = g.addUser('乙'); g.meta.nextMega = NOON + 30 * MINUTE;
  await store.commit(g, [{ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, 'b', 'a', 'a', JSON.stringify(u)] }]);
  g.advance(NOON + 45 * MINUTE); assert.ok(g.urgent); await store.commit(g, [], true); assert.equal(g.urgent, false);
  const two = await store.load(NOON, makeRng(9)); assert.deepEqual(two.meta.mega, g.meta.mega);
  skipMissed(two, NOON + 3 * HOUR); two.advance(NOON + 3 * HOUR); assert.equal(said(two, /揭曉：/).length, 1, '停機時到期，開回來就揭曉'); await store.commit(two, [], true);
  const three = await store.load(NOON, makeRng(10)), done = three.meta.megaDone; assert.deepEqual(done, two.meta.megaDone); assert.equal(said(three, /./).length, 0, '不會重抽');
  const back = NOON + 12 * HOUR; skipMissed(three, back); three.advance(back); assert.equal(said(three, /./).length, 0, '停機時沒預告到的不補辦'); assert.ok(three.meta.nextMega > back && three.meta.nextMega <= back + HOUR, '開機後一小時內重新開始');
  await db.query(`UPDATE meta SET value = value #- '{state,mega}' #- '{state,megaDone}' #- '{state,nextMega}' #- '{state,megaPast}' WHERE key = 'game'`, []);
  const old = await store.load(NOON, makeRng(11)); assert.deepEqual([old.meta.mega, old.meta.megaDone, old.meta.nextMega, old.meta.megaPast], [null, null, 0, []]); old.advance(old.meta.now + 2 * DAY); assert.ok(old.meta.megaDone);
  await db.close();
});

/** 一家上市的玩家公司，老闆是 boss。 */
function firm(g: Game, name: string) {
  const boss = g.addUser(name), c = g.found(boss.id, `${name}公司`, 'food');
  c.floors = 6; c.treasury = 300_000; c.ema = g.steady(c); g.ipo(boss.id, 0.2); c.listedAt -= 30 * DAY; c.lp = c.mean = Math.log(g.fairValue(c) / c.shares); c.peak = { v: c.mean, t: g.meta.now };
  c.nextOffer = c.nextTrouble = Infinity;
  return { boss, c };
}

test('玩家的公司：大約一半的大事件輪到它們，幅度比較大，一天左右不會再點到；正在搶經營權的不點', () => {
  const { g } = world(21), firms = Array.from({ length: 3 }, (_, i) => firm(g, `老闆${i}`).c); let mine = 0; const N = 3000, past: number[] = [];
  for (let i = 0; i < N; i++) {
    g.meta.mega = null; const m = announce(g, g.meta.now)!, c = g.company(m.companyId), studio = c.kind === 'studio';
    assert.ok((studio ? ODDS.studio : ODDS).sizes.some((x) => x === m.size), `${c.kind} ${m.size}`); assert.ok(!past.slice(-(studio ? ODDS.studio : ODDS).rest).includes(c.id)); past.push(c.id); mine += Number(studio);
  }
  assert.ok(mine / N > 0.2 && mine / N < 0.31, `只有三家時，大家都在休息就輪到電腦公司：${mine / N}`);
  const many = world(22).g; for (let i = 0; i < 12; i++) firm(many, `老闆${i}`); let n = 0; for (let i = 0; i < N; i++) { many.meta.mega = null; n += Number(many.company(announce(many, many.meta.now)!.companyId).kind === 'studio'); } assert.ok(Math.abs(n / N - 0.5) < 0.03, `${n / N}`);
  g.meta.battles = firms.map((c) => ({ id: c.id, companyId: c.id }) as never); for (let i = 0; i < 300; i++) { g.meta.mega = null; assert.equal(g.company(announce(g, g.meta.now)!.companyId).kind, 'npc'); }
});

test('玩家的公司大漲大跌只動股價：獲利、借款額度、催收、下市、買回價都不會因此變便宜或變寬；老闆收得到通知', () => {
  for (const up of [true, false]) {
    const { g } = world(23), { boss, c } = firm(g, '老闆'); g.meta.mega = { id: 1, companyId: c.id, name: c.name, up, size: 0.25, at: g.meta.now, text: 'x' };
    const seen = () => [g.fairValue(c), creditBase(g, c), creditCap(g, c), cap(g, c), g.calmPrice(c), c.trust, c.callUntil, g.size(c)], before = seen(), back = backPrice(g, c), owner = ownerPrice(g, c), price = g.price(c);
    settleMega(g); const { move } = g.meta.megaDone!; assert.ok(Math.abs(g.price(c) / price - 1 - move) < 0.001);
    seen().forEach((x, i) => assert.ok(Math.abs(x - before[i]!) < 1e-6 * Math.max(1, Math.abs(before[i]!)), `第 ${i} 項`));
    assert.ok(backPrice(g, c) >= back - 0.01, '跌了也不能便宜買回'); assert.ok(ownerPrice(g, c) <= owner + 0.01, '漲了也不能高價套現');
    assert.ok(g.dirty.logs.some((x) => x.userId === boss.id && /你的公司「.+」股價 [+−]/.test(x.text)));
    g.meta.nextMega = Infinity; g.advance(g.meta.now + 3 * DAY, 5 * MINUTE); assert.equal(c.status, 'listed'); assert.equal(c.callUntil, 0);
  }
  const { g } = world(24), { boss, c } = firm(g, '老闆'); g.active = () => [c]; announce(g, g.meta.now + HOUR); assert.ok(g.dirty.logs.some((x) => x.userId === boss.id && /被大事件點名/.test(x.text)));
});

test('老闆擋下壞的：整次取消、股價不變；好的賭加倍：四成 2 倍、六成 0.5 倍，相反時不算；別人、按錯、按兩次都不行', () => {
  const { g, u } = world(31), { boss, c } = firm(g, '老闆'), mega = (up: boolean) => (g.meta.mega = { id: ++g.meta.serial, companyId: c.id, name: c.name, up, size: 0.2, at: g.meta.now + HOUR, text: 'x' });
  let m = mega(false); const price = g.price(c);
  assert.throws(() => blockMega(g, u.id, m.id), /只有老闆/); assert.throws(() => doubleMega(g, boss.id, m.id), /不能賭加倍/); assert.throws(() => blockMega(g, boss.id, m.id - 1), /已經揭曉/);
  blockMega(g, boss.id, m.id); assert.equal(g.meta.mega, null); assert.equal(g.price(c), price); assert.equal(said(g, /^大事件取消：老闆/).length, 1); assert.throws(() => blockMega(g, boss.id, m.id), /已經揭曉/);
  m = mega(true); assert.throws(() => blockMega(g, boss.id, m.id), /不用擋/); doubleMega(g, boss.id, m.id); assert.throws(() => doubleMega(g, boss.id, m.id), /已經賭了/);
  const n: Record<string, number> = {}, N = 6000, { lp, tide } = c; for (let i = 0; i < N; i++) { Object.assign(c, { lp, tide }); mega(true); g.meta.mega!.bet = true; g.meta.mega!.at = g.meta.now; settleMega(g); const d = g.meta.megaDone!, k = d.move.toFixed(2); assert.equal(d.won, d.hit ? k === '0.40' : undefined); n[k] = (n[k] ?? 0) + 1; }
  assert.deepEqual(Object.keys(n).sort(), ['-0.30', '0.10', '0.40']); assert.ok(Math.abs(n['0.40']! / (n['0.40']! + n['0.10']!) - 0.4) < 0.03, JSON.stringify(n));
  for (const e of said(g, /賭加倍|取消/).slice(0, 9)) assert.ok(!/[46]0 ?%.*機|四成|六成|機率 ?\d/.test(e.text), e.text);
  m = mega(false); m.at = g.meta.now; assert.throws(() => blockMega(g, boss.id, m.id), /已經揭曉/, '時間到就來不及');
});

test('擋下來花公司現金：越大越貴，市值兩百萬以下一定成功，越大越容易失敗；失敗錢不退、不能再試，照常揭曉', () => {
  const { g } = world(33), { boss, c } = firm(g, '老闆'), at = (worth: number) => { c.lp = c.mean = Math.log(worth / c.shares); c.tide = c.tideMean = 0; return blockOf(g, c); };
  const list = [3e5, 2e6, 4e6, 8e6, 5e7].map(at); assert.deepEqual(list.map((x) => x.chance), [1, 1, 0.71, 0.5, ODDS.block.least]); assert.deepEqual(list.map((x) => x.cost), [3000, 20_000, 40_000, 80_000, 500_000]);
  const full = at(2e6); c.lp += Math.log(0.7); c.tide += Math.log(0.7); assert.equal(blockOf(g, c).cost, full.cost, '剛大跌不會變便宜'); at(8e6);
  const mega = () => (g.meta.mega = { id: ++g.meta.serial, companyId: c.id, name: c.name, up: false, size: 0.2, at: g.meta.now + HOUR, text: 'x' });
  c.treasury = 100; assert.throws(() => blockMega(g, boss.id, mega().id), /公司現金不夠/); assert.equal(c.treasury, 100); assert.throws(() => blockMega(g, boss.id, g.meta.mega!.id, 100), /請再確認/);
  let ok = 0; const N = 2000; for (let i = 0; i < N; i++) { c.treasury = 100_000; const m = mega(), r = blockMega(g, boss.id, m.id); assert.equal(c.treasury, 20_000); ok += Number(r.ok); if (r.ok) assert.equal(g.meta.mega, null); else { assert.equal(g.meta.mega, m); assert.throws(() => blockMega(g, boss.id, m.id), /已經擋過/); } } assert.ok(Math.abs(ok / N - 0.5) < 0.04, `${ok / N}`);
});
