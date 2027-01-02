// 全服大事件：公平性、保密、排程、存檔與撞期。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, HOUR, MEGA, megaLuck, megaOdds, megaPitch } from '../shared/economy.ts';
import { openEmbedded } from '../server/db.ts';
import { Game, makeRng } from '../server/game.ts';
import { ODDS, announce, fillOdds, settleMega, skipMissed } from '../server/mega.ts';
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

test('長期不賺不賠：機率低的那邊動得多，平均不到 0.05%，比手續費少；抽出來的機率、比例與幅度都對', () => {
  for (let k = MEGA.odds[0] * 20; k <= MEGA.odds[1] * 20; k++) for (const big of MEGA.big) {
    const x = megaOdds(k / 20, big), y = megaOdds(1 - k / 20, big);
    assert.ok(Math.abs(x.odds * x.rise - (1 - x.odds) * x.fall) < 0.0005, megaPitch(x)); assert.equal(Math.max(x.rise, x.fall), big); assert.ok(Math.min(x.rise, x.fall) >= 0.025);
    assert.ok(k === 10 || (x.odds < 0.5) === (x.rise > x.fall)); assert.deepEqual([x.rise, x.fall], [y.fall, y.rise], '漲跌對稱');
  }
  const { g } = world(1); let sum = 0, rises = 0, want = 0; const N = 6000, odds = new Map<number, number>(), sizes = new Set<number>();
  for (let i = 0; i < N; i++) {
    g.meta.mega = null;
    const m = announce(g, g.meta.now)!, c = g.company(m.companyId), lp = c.lp, fund = c.fund;
    odds.set(m.odds, (odds.get(m.odds) ?? 0) + 1); sizes.add(Math.max(m.rise, m.fall)); want += m.odds;
    settleMega(g);
    const d = g.meta.megaDone!, real = Math.exp(c.lp - lp) - 1;
    assert.ok(Math.abs(real - (d.move > 0 ? m.rise : -m.fall)) < 1e-9); assert.ok(Math.abs(c.fund / fund - 1 - real) < 1e-9, '獲利同步調整，事後不會自己漲跌回去');
    rises += Number(d.move > 0); sum += real; c.lp = lp; c.fund = fund;
  }
  assert.ok(Math.abs(rises - want) / N < 0.025, `漲 ${rises / N}，預告平均 ${want / N}`); assert.ok(Math.abs(sum / N) < 0.005, `平均 ${sum / N}`);
  assert.equal(odds.size, 13); assert.ok([...odds.values()].every((n) => Math.abs(n / N - 1 / 13) < 0.02), '每種機率一樣常見'); assert.equal(sizes.size, MEGA.big.length);
});

test('預告、倒數、揭曉：間隔隨機 2～3 小時，全天都有，只挑電腦公司，不會連續點名同一檔', () => {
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

test('預告直接寫出兩邊的機率和幅度，跟真的會發生的一樣；揭曉寫開出多少機率', () => {
  const { g } = world(12); let n = 0; const all = new Set<string>();
  g.onEvent = (e) => { const m = g.meta.mega; if (e.kind !== 'mega' || e.move !== undefined || !m) return; n++; all.add(megaPitch(m)); assert.ok(e.text.includes(megaPitch(m)), e.text); assert.equal(e.tone, null, '還不知道漲跌，不標方向'); };
  g.advance(NOON + 3 * DAY); assert.ok(n > 25 && all.size > 10); for (const e of said(g, /揭曉：/)) assert.match(e.text, /股價 [+−][\d.]+%，(爆冷，)?開出 \d\d% 的機率/);
  assert.equal(megaPitch(megaOdds(0.3, 0.15)), '30% 機率 +15%，70% 機率 −6.4%'); assert.equal(megaPitch(megaOdds(0.8, 0.1)), '80% 機率 +2.5%，20% 機率 −10%');
  assert.equal(megaLuck(0.3, 0.15), '爆冷，開出 30% 的機率'); assert.equal(megaLuck(0.3, -0.064), '開出 70% 的機率');
});

test('改版前就預告的那一次，照當時的規則揭曉', () => {
  const old = { id: 1, companyId: 1, name: '甲', at: 0, text: 'x' };
  for (const [up, size, want] of [[true, 0.08, { odds: 0.6, rise: 0.08, fall: 0.12 }], [false, 0.08, { odds: 0.4, rise: 0.12, fall: 0.08 }]] as const) { const x = fillOdds({ ...old, up, size } as never)!; assert.deepEqual(x, { ...old, up, ...want }); assert.equal(fillOdds(x), x); }
  assert.equal(fillOdds(null), null);
});

test('揭曉前任何地方都沒有答案：同一個存檔可以走向兩種結果', () => {
  const { g } = world(3); g.advance(NOON + 45 * MINUTE);
  assert.deepEqual(Object.keys(g.meta.mega!).sort(), ['at', 'companyId', 'fall', 'id', 'name', 'odds', 'rise', 'text', 'up']); assert.ok(!g.meta.drifts.some((d) => d.target === 'price' && d.id === g.meta.mega!.companyId));
  const seen = new Set<boolean>(), saved = structuredClone(g.meta);
  for (let i = 0; i < 20; i++) { g.meta = structuredClone(saved); g.meta.now = saved.mega!.at; g.rng = makeRng(i); settleMega(g); seen.add(g.meta.megaDone!.move > 0); }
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
