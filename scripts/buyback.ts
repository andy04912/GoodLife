// 買回股票的刷錢檢查：同一個世界、同樣的經營方式，比較多做「套現＋買回」這些花招後，總資產有沒有變多。改 BUYBACK、CASHOUT 或估價後要跑。
// 用法：node scripts/buyback.ts [世界數] [天數]
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { BUYBACK } from '../shared/arena.ts';
import { CFG, DAY, HOUR } from '../shared/economy.ts';
import { Game, GameError, makeRng, type Company, type User } from '../server/game.ts';
import { backRoom, buyBack, cashOut } from '../server/money.ts';
import * as pros from '../server/pros.ts';
import { stage } from '../test/help.ts';
import { TALENTS } from '../shared/talents.ts';

const PLANS = ['都不做', '每天買回', '馬上買回再套現', '跌了買回、漲了套現', '兩間公司輪流搬人才', '只套現不買回，也搬人才', '投錢進公司再套現', '買回後投錢再套現', '只投錢'] as const;
type Plan = (typeof PLANS)[number];
const attempt = (fn: () => unknown) => { try { fn(); return true; } catch (e) { if (e instanceof GameError) return false; throw e; } };
/** 買到散戶沒有股票，或現金不夠為止。 */
function buy(g: Game, u: User, c: Company) { g.at(c.id, () => { const r = backRoom(g, c), pct = Math.min(r.most, Math.floor(u.cash / r.price)) / c.shares; if (pct >= BUYBACK.min) attempt(() => buyBack(g, u.id, pct)); }); }
const sell = (g: Game, u: User, c: Company) => g.at(c.id, () => attempt(() => cashOut(g, u.id, Math.min(0.2, Math.floor((c.founderShares / c.shares - CFG.founderFloor) * 100) / 100))));

function play(seed: number, plan: Plan, days: number) {
  const g = new Game(makeRng(seed)); g.seed(Date.UTC(2026, 11, 28), 2 * HOUR);
  g.meta.nextMega = Infinity;
  const u = g.addUser('甲'); u.cash = 3e6;
  const firms = ['food', 'farm'].map((x, i) => {
    const c = g.found(u.id, `公司${i}`, x as 'food'); c.floors = 8;
    for (let k = 0; k < 24; k++) c.people.push({ id: c.nextPerson++, d: k % 3 ? 'sales' : 'rd' });
    g.recount(c); c.ema = g.steady(c); g.at(c.id, () => g.ipo(u.id, 0.4)); c.listedAt -= 30 * DAY; c.dealAt = 0; return c;
  }), [a, b] = firms as [Company, Company], t = g.meta.now;
  const team = TALENTS.filter((x) => x.rarity !== 'SSR').slice(0, 14).map((x) => stage(g, x.id, a, { term: Infinity, star: 3 })), with14 = g.steady(a) / g.steady(b);
  u.cash = 1e6;
  g.advance(t + 2 * DAY, 10 * 60_000);
  const from = g.networth(u.id);
  for (let h = 0; h < days * 24; h += 6) {
    g.touch(u.id);
    attempt(() => g.collectAll(u.id));
    for (const c of firms) { c.offer = null; c.trouble = null; c.leaving = []; c.tired = 20; } // 只比股份的花招，其他事都不要發生
    for (const p of team) { p.quit = 0; p.loy = 80; p.term = Infinity; }
    if (plan === '每天買回') for (const c of firms) buy(g, u, c);
    if (plan === '馬上買回再套現') for (const c of firms) { buy(g, u, c); sell(g, u, c); }
    if (plan === '買回後投錢再套現') for (const c of firms) if (h % 48 === 0) buy(g, u, c);
    if (/投錢/.test(plan) && h % 48 === 0) g.at(a.id, () => attempt(() => g.inject(u.id, Math.floor(u.cash))));
    if (plan === '投錢進公司再套現' || plan === '買回後投錢再套現') { if (h % 48 === 24) sell(g, u, a); }
    if (plan === '跌了買回、漲了套現') for (const c of firms) { const x = g.price(c) / g.average(c); if (x < 0.95) buy(g, u, c); if (x > 1.05) sell(g, u, c); }
    if (plan === '兩間公司輪流搬人才' || plan === '只套現不買回，也搬人才') {
      const CYCLE = Number(process.env.CYCLE ?? 4) * 24, now = h % CYCLE, half = CYCLE / 2, [high, low] = h % (2 * CYCLE) < CYCLE ? [a, b] : [b, a];
      if (now === 0) for (const p of team) { attempt(() => pros.bench(g, u.id, p.id)); g.at(high.id, () => attempt(() => pros.assign(g, u.id, p.id))); }
      if (now >= half) { sell(g, u, high); if (plan === '兩間公司輪流搬人才') buy(g, u, low); }
    }
    g.advance(t + 2 * DAY + (h + 6) * HOUR, 10 * 60_000);
  }
  return { swing: with14, gain: g.networth(u.id) / from - 1, own: firms.reduce((n, c) => n + (c.ownerId === u.id ? c.founderShares / c.shares : 0), 0) / 2, at: team.filter((p) => p.at !== null).length, back: g.dirty.ledger.filter((r) => r.kind === 'buyback').length };
}

if (!isMainThread) {
  const { seeds, days } = workerData as { seeds: number[]; days: number };
  parentPort!.postMessage(seeds.map((s) => PLANS.map((p) => play(s, p, days))));
} else {
  const worlds = Number(process.argv[2] ?? 12), days = Number(process.argv[3] ?? 28), n = Math.min(availableParallelism(), worlds), lists = Array.from({ length: n }, (_, i) => Array.from({ length: worlds }, (_, s) => s + 1).filter((s) => s % n === i));
  const rows = (await Promise.all(lists.map((seeds) => new Promise<ReturnType<typeof play>[][]>((done, fail) => { const w = new Worker(import.meta.filename, { workerData: { seeds, days } }); w.on('message', done); w.on('error', fail); })))).flat();
  const mean = (f: (r: ReturnType<typeof play>[]) => number) => rows.reduce((s, r) => s + f(r), 0) / rows.length;
  console.log(`人才在的時候公司賺 ${mean((r) => r[0]!.swing).toFixed(1)} 倍。${worlds} 個世界，每個 ${days} 天。總資產成長是平均；「勝過都不做」是同一個世界互相比。`);
  PLANS.forEach((p, i) => console.log(p, `成長 ${(mean((r) => r[i]!.gain) * 100).toFixed(1)}%`, `勝過都不做 ${rows.filter((r) => r[i]!.gain > r[0]!.gain).length}/${rows.length}`, `最後持股 ${(mean((r) => r[i]!.own) * 100).toFixed(0)}%`, `買回 ${mean((r) => r[i]!.back).toFixed(1)} 次`, `在職人才 ${mean((r) => r[i]!.at).toFixed(1)}`));
}
