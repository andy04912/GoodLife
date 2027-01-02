// 老闆月卡的大樓外觀。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, HOUR } from '../shared/economy.ts';
import { setTower, towerOf } from '../server/tower.ts';
import { Game, GameError, makeRng } from '../server/game.ts';

const throws = (fn: () => unknown, msg: RegExp) => assert.throws(fn, (e) => e instanceof GameError && msg.test(e.message));
const notes = (g: Game) => g.dirty.logs.filter((l) => /老闆月卡到期/.test(l.text)).length;

test('大樓外觀：要有月卡；到期變回原樣並通知一次，續卡恢復', () => {
  const g = new Game(makeRng(3)); g.seed(Date.UTC(2026, 11, 23, 4), 2 * HOUR);
  const u = g.addUser('甲'), c = g.found(u.id, '甲公司', 'food'), plain = g.addUser('乙'); g.found(plain.id, '乙公司', 'food');
  throws(() => setTower(g, u.id, 'gold'), /要有老闆月卡/); setTower(g, u.id, ''); assert.equal(towerOf(g, c), '');
  u.passUntil = plain.passUntil = g.meta.now + HOUR;
  for (const bad of ['constructor', 1, null]) throws(() => setTower(g, u.id, bad), /沒有這種/);
  const before = g.listVersion; setTower(g, u.id, 'neon'); assert.equal(towerOf(g, c), 'neon'); assert.ok(g.listVersion > before, '別人的地圖也要更新'); const v = g.listVersion;
  g.advance(g.meta.now + HOUR + 60_000); assert.equal(towerOf(g, c), ''); assert.ok(g.listVersion > v); assert.equal(notes(g), 1, '沒換過外觀的不用通知');
  u.passUntil = g.meta.now + DAY; assert.equal(towerOf(g, c), 'neon');
});
