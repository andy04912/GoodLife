// 黑天鵝與牛市：全部一起動、不洩漏、不害人下市或被催收、長期不賺不賠、存檔。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BANK } from '../shared/arena.ts';
import { DAY, HOUR, INDUSTRY_IDS, MEGA } from '../shared/economy.ts';
import { openEmbedded } from '../server/db.ts';
import { Game, makeRng, type Company } from '../server/game.ts';
import * as money from '../server/money.ts';
import { cap } from '../server/politics.ts';
import { rallyCost } from '../server/delist.ts';
import { Store } from '../server/store.ts';
import { WAVE, beta, bullDrop, spawnBull, spawnSwan } from '../server/waves.ts';

const NOON = Date.UTC(2026, 11, 28, 2), near = (a: number, b: number, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`);
function world(seed: number) {
  const g = new Game(makeRng(seed)); g.seed(NOON, 2 * HOUR);
  Object.assign(g.meta, { nextSwan: Infinity, nextBull: Infinity, nextCrisis: Infinity, nextMega: Infinity });
  return g;
}
function firm(g: Game, name = '阿金工坊'): Company {
  const u = g.addUser(name), c = g.found(u.id, name, 'tech'); u.cash = 0;
  Object.assign(c, { floors: 5, treasury: 300_000 }); g.ipo(u.id, 0.3); c.nextOffer = c.nextTrouble = Infinity; c.listedAt -= 9 * DAY;
  return c;
}
const listed = (g: Game) => g.active().filter((c) => c.status === 'listed');

test('黑天鵝每一檔都跌、牛市每一檔都漲，玩家的公司也一樣；平常變動大的動得比較多', () => {
  for (let seed = 1; seed <= 12; seed++) for (const up of [false, true]) {
    const g = world(seed), mine = firm(g), r = up ? spawnBull(g) : spawnSwan(g);
    g.advance(r.end + 1000);
    for (const c of listed(g)) assert.ok(up ? c.tide > 0.03 : c.tide < -0.04, `${c.name} ${c.tide}`);
    assert.ok(Math.abs(mine.tide) > 0.09); const by = (i: string) => Math.abs(listed(g).find((c) => c.industry === i)!.tide); assert.ok(by('bio') > by('energy') && by('tech') > by('food'));
    near(g.meta.wave!.move, r.move); assert.equal(g.meta.wave!.up, up); assert.equal(up ? g.meta.bull?.name : g.meta.swan?.name, 'bull' in r ? r.bull.name : r.swan.name);
  }
});

test('快報發布後平均不賺不賠：反彈和餘震機會各半、一樣大；牛市結束吐回的剛好抵掉繼續漲的', () => {
  for (const i of INDUSTRY_IDS) near(WAVE.bull.perHour * beta(i), WAVE.bull.endPerHour * (1 - Math.exp(-bullDrop(i))));
  let up = 0; const N = 400, g = world(5); let sum = 0;
  for (let k = 0; k < N; k++) {
    g.meta.drifts = []; g.meta.queue = []; g.meta.shock = { at: g.meta.now, name: '測試', calm: '沒事了', falls: Object.fromEntries(listed(g).map((c) => [c.id, -0.2])) };
    g.advance(g.meta.now + 1000); assert.equal(g.meta.shock, null);
    const d = g.meta.drifts.find((x) => x.target === 'tide')!, move = Math.expm1(d.perMs * (d.until - d.from!)); assert.ok(Math.abs(move) >= 0.045 && Math.abs(move) <= 0.082, `${move}`); sum += move; if (move > 0) up++;
  }
  assert.ok(up > N * 0.42 && up < N * 0.58, `${up}`); assert.ok(Math.abs(sum / N) < 0.01, `${sum / N}`);
});

test('黑天鵝不動抵押品、宣傳費與公司規模：貸款快到催收線的公司也不會被催收、斷頭或下市', () => {
  const shake = (hit: boolean) => {
    const g = world(3), c = firm(g); c.loan = money.collateral(g, c) * 0.7; c.trust = 40;
    const fair = g.fairValue(c), before = [money.collateral(g, c), money.billing(g, c), cap(g, c), rallyCost(g, c)], price = g.price(c), shares = c.founderShares;
    if (hit) { const r = spawnSwan(g); g.meta.drifts.forEach((d) => { d.from = g.meta.now; d.until = g.meta.now + 1; d.perMs *= r.end - r.start; }); }
    const lp = c.lp - c.tide; g.advance(g.meta.now + 1000); c.lp = lp + c.tide; // 只看黑天鵝，拿掉這一秒的隨機起伏
    return { g, c, before, price, shares, fair };
  };
  const { g, c, before, price, shares, fair } = shake(true);
  assert.ok(g.price(c) < price * 0.9, '股價真的跌了'); [money.collateral(g, c), money.billing(g, c), cap(g, c), rallyCost(g, c)].forEach((x, i) => assert.ok(Math.abs(x / before[i]! - 1) < 0.002, `${i}：${before[i]} → ${x}`)); assert.ok(Math.abs(g.fairValue(c) / fair - 1) < 0.002);
  g.advance(g.meta.now + 20 * 60_000); assert.equal(c.callUntil, 0); assert.equal(c.warnUntil, 0); assert.equal(c.founderShares, shares); assert.equal(c.status, 'listed'); assert.ok(money.debtRatio(g, c) < BANK.callAt);
});

test('黑天鵝和牛市輪流來，不重疊，發布時沒有大事件在倒數', () => {
  const g = new Game(makeRng(8)); g.seed(NOON, 2 * HOUR); g.addUser('甲'); const seen = { swan: 0, bull: 0, over: 0 };
  g.onEvent = (e) => {
    if (e.kind !== 'swan' && e.kind !== 'bull') return;
    if (e.impact) assert.ok(!g.meta.mega || g.meta.mega.at - MEGA.leadMs > g.meta.now - 2 * 60_000, e.text); // 每一步推進兩分鐘，同一步裡先預告、後發快報不算撞到
    if (/^黑天鵝・/.test(e.text)) { seen.swan++; assert.equal(g.meta.bull, null, e.text); } if (/^牛市・/.test(e.text)) { seen.bull++; assert.equal(g.meta.swan, null); assert.equal(g.meta.shock, null); } if (/^牛市結束/.test(e.text)) { seen.over++; assert.equal(g.meta.bull, null); }
  };
  g.advance(NOON + 90 * DAY, 2 * 60_000);
  assert.ok(seen.swan >= 8 && seen.swan <= 20, `${seen.swan}`); assert.ok(seen.bull >= 11 && seen.bull <= 26, `${seen.bull}`); assert.ok(seen.bull - seen.over <= 1);
  for (const c of listed(g)) assert.ok(Math.abs(c.tide) < 0.9, `${c.tide}`);
});

test('舊存檔沒有這些欄位也能接著用；牛市進行到一半重開機照樣繼續', async () => {
  const db = await openEmbedded(), store = new Store(db), g = await store.load(NOON, makeRng(2)); await store.commit(g);
  await db.query(`UPDATE companies SET data = data - 'tide' - 'tideMean'`); await db.query(`UPDATE meta SET value = value #- '{state,nextBull}' #- '{state,bull}' #- '{state,shock}' #- '{state,wave}' WHERE key = 'game'`);
  const old = await store.load(NOON, makeRng(3)), price = listed(old).map((c) => old.price(c)); assert.ok(listed(old).every((c) => c.tide === 0)); assert.deepEqual(price, listed(g).map((c) => g.price(c)));
  old.advance(NOON + 1000); assert.ok(old.meta.nextBull > NOON + DAY - 1 && old.meta.nextBull < NOON + 3 * DAY + 2000);
  old.meta.nextSwan = Infinity; const r = spawnBull(old); old.advance(Math.ceil(r.end) + 1000); old.meta.nextSwan = NOON + 9 * DAY; await store.commit(old);
  const back = await store.load(NOON, makeRng(4)); assert.deepEqual(back.meta.bull, old.meta.bull); const c = listed(back)[0]!, was = c.tide; back.advance(back.meta.now + 60_000); assert.ok(back.meta.bull === null || c.tide > was);
});
