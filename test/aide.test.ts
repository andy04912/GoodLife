// 老闆月卡的秘書與大樓外觀。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAREER } from '../shared/career.ts';
import { DAY, HOUR } from '../shared/economy.ts';
import { AIDE, setAide, setTower, towerOf } from '../server/aide.ts';
import { GAMBLES } from '../server/gambles.ts';
import { Game, GameError, makeRng, type Company } from '../server/game.ts';
import { proView, renew } from '../server/pros.ts';
import { stage } from './help.ts';

const throws = (fn: () => unknown, msg: RegExp) => assert.throws(fn, (e) => e instanceof GameError && msg.test(e.message));
function world(vip = true) {
  const g = new Game(makeRng(3)); g.seed(Date.UTC(2026, 11, 23, 4), 2 * HOUR);
  const u = g.addUser('甲'), c = g.found(u.id, '甲公司', 'food');
  c.treasury = 1e6; c.nextTrouble = Infinity; c.nextOffer = Infinity; if (vip) u.passUntil = g.meta.now + 30 * DAY;
  return { g, u, c };
}
const has = (safe: boolean) => GAMBLES.findIndex((x) => !x.tip && x.choices.some((k) => k.tier === 'safe') === safe);
const offer = (g: Game, c: Company, safe = true) => { c.offer = { gamble: has(safe), until: g.meta.now + HOUR, base: 10_000 }; };
const notes = (g: Game) => g.dirty.logs.map((l) => l.text).join('\n');

test('秘書：抉擇到期前一刻才選穩的，留紀錄，不算老闆自己的任務', () => {
  const { g, u, c } = world(); offer(g, c);
  g.advance(g.meta.now + HOUR - 2 * 60_000); assert.ok(c.offer, '還有時間就留給老闆自己選'); assert.equal(u.aide.log.length, 0);
  g.advance(g.meta.now + 4 * 60_000); assert.equal(c.offer, null); assert.equal(u.aide.log.length, 1);
  const x = u.aide.log[0]!; assert.ok(x.gain > 0 && x.cost === 0 && x.companyId === c.id, JSON.stringify(x)); assert.equal(u.stats.decide, 0); assert.ok(c.nextOffer - g.meta.now <= HOUR);
});

test('秘書：沒有月卡、關掉、或沒有穩的選項，就照舊放過', () => {
  for (const [vip, on, safe] of [[false, true, true], [true, false, true], [true, true, false]] as const) {
    const { g, u, c } = world(vip), idx = has(safe); if (idx < 0) continue;
    u.aide.offer = on; offer(g, c, safe); const { treasury } = c; g.advance(g.meta.now + HOUR + 60_000);
    assert.equal(c.offer, null); assert.equal(u.aide.log.length, 0); assert.ok(Math.abs(c.treasury - treasury) < 1);
  }
});

/** 一位還有 hours 小時到期、忠誠 loy 的人才。 */
function expiring(hours: number, loy: number, renewOn = true, vip = true) {
  const w = world(vip), p = stage(w.g, 'talker', w.c, { loy, pay: 20 }); w.u.aide.renew = renewOn; w.u.guard = false; p.term = w.g.meta.now + hours * HOUR; p.told = p.term;
  const old = w.g.rng.uniform; w.g.rng.uniform = () => 0.9999; return { ...w, p, done: () => { w.g.rng.uniform = old; } };
}
test('秘書：合約剩最後兩小時才簽長約，錢照付並留紀錄', () => {
  const { g, u, c, p, done } = expiring(6, 38); assert.ok(proView(g, u, p).own!.end!.aide! > 0, '畫面先寫清楚會花多少');
  g.advance(g.meta.now + 2 * HOUR); assert.ok(p.term - g.meta.now < DAY, '還沒到最後兩小時，老闆還能自己處理');
  const before = c.treasury; g.advance(g.meta.now + 3.5 * HOUR); assert.ok(p.term - g.meta.now > 13 * DAY); done();
  const x = u.aide.log[0]!; assert.match(x.text, /長約/); assert.ok(x.cost >= Math.round(20 * CAREER.longFee)); assert.ok(c.treasury < before);
});
test('秘書：忠誠太低先發剛好的獎金再簽；不夠錢就提醒老闆，不會欠錢', () => {
  const low = expiring(1.5, 20); low.g.advance(low.g.meta.now + HOUR + 60_000); assert.ok(low.p.term - low.g.meta.now > 13 * DAY, `忠誠 ${low.p.loy}`); assert.ok(low.u.aide.log[0]!.cost > Math.round(20 * CAREER.longFee)); low.done();
  const poor = expiring(1.5, 38); poor.c.treasury = 1; poor.c.people.length = 0; poor.g.recount(poor.c); poor.g.advance(poor.g.meta.now + HOUR + 60_000); assert.equal(poor.u.aide.log.length, 0); assert.ok(poor.c.treasury >= 0); assert.match(notes(poor.g), /公司現金不夠付/); poor.done();
});
test('秘書：沒打開續約或沒有月卡就不會花錢', () => {
  for (const [on, vip] of [[false, true], [true, false]] as const) { const { g, u, p, done } = expiring(1.5, 38, on, vip); assert.equal(proView(g, u, p).own!.end!.aide, null); g.advance(g.meta.now + 3 * HOUR); assert.equal(u.aide.log.length, 0); assert.ok(p.term < g.meta.now); done(); }
  const { g, u, c, p, done } = expiring(6, 38); g.at(c.id, () => renew(g, u.id, p.id)); assert.equal(proView(g, u, p).own!.end, null, '老闆自己簽了就沒秘書的事'); done();
});

test('秘書設定與大樓外觀：要有月卡；到期變回原樣，續卡恢復', () => {
  const { g, u, c } = world(false); throws(() => setAide(g, u.id, { look: 'an' }), /要有老闆月卡/); throws(() => setTower(g, u.id, 'gold'), /要有老闆月卡/); setTower(g, u.id, '');
  u.passUntil = g.meta.now + HOUR; setAide(g, u.id, { look: 'mimi', renew: true }); assert.deepEqual([u.aide.look, u.aide.offer, u.aide.renew], ['mimi', true, true]);
  for (const bad of ['constructor', 1, null]) { throws(() => setAide(g, u.id, { look: bad }), /沒有這位/); throws(() => setTower(g, u.id, bad), /沒有這種/); } throws(() => setAide(g, u.id, { offer: 1 }), /設定不對/);
  setTower(g, u.id, 'neon'); assert.equal(towerOf(g, c), 'neon'); const v = g.listVersion;
  g.advance(g.meta.now + HOUR + 60_000); assert.equal(towerOf(g, c), ''); assert.ok(g.listVersion > v); assert.equal(notes(g).match(/老闆月卡到期/g)?.length, 1);
  u.passUntil = g.meta.now + DAY; assert.equal(towerOf(g, c), 'neon'); assert.equal(u.aide.look, 'mimi'); assert.ok(AIDE.keep > 0);
});
