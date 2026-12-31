// 買新聞的檢查：電腦公司沒有漲跌上限，一個人或一群人先買滿股票、連買好消息、漲完賣掉，會不會穩賺；別人做空壓不壓得住；壞消息一直買會不會把股價打壞。
// 改 shared/arena.ts 的 ADS、MEDIA，或股價起伏、大量交易費後要跑。用法：node scripts/ads.ts [世界數]。預設約一分鐘。
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { DAY, HOUR, SHORT } from '../shared/economy.ts';
import { MEDIA, type AdId } from '../shared/arena.ts';
import { Game, makeRng } from '../server/game.ts';
import { closeLever, leverMost, leverOwn, needLever, openLever, sideBook } from '../server/lever.ts';
import { buyAd } from '../server/politics.ts';
import { openShort } from '../server/short.ts';

if (process.env.STEEP) Object.assign(MEDIA, { steep: Number(process.env.STEEP) });
const MINUTE = 60_000, HOME = 1e6, PLANS: AdId[] = ['whisper', 'front', 'blitz'];
type Out = Record<string, number[]>;
function world(out: Out, seed: number) {
  const add = (k: string, v: number) => void (out[k] ??= []).push(v), g = new Game(makeRng(seed * 17)); g.seed(Date.UTC(2026, 11, 28), 2 * HOUR);
  const team = Array.from({ length: 4 }, (_, i) => { const u = g.addUser(`人${i}`); u.aid = 0; u.cash = 1e10; return { u, f: g.found(u.id, `公司${i}`, 'food') }; }), foes = Array.from({ length: 6 }, (_, i) => { const u = g.addUser(`鷹${i}`); u.aid = 0; u.cash = 1e10; return u; });
  for (let t = 0; t < 60; t++) {
    g.advance(g.meta.now + (3 + 3 * g.rng.uniform()) * HOUR, MINUTE);
    for (const { u, f } of team) { Object.assign(f, { status: 'listed', shares: 10_000, founderShares: 7000, listedAt: 0, trust: 100, treasury: 1e6 }); f.lp = f.mean = Math.log(HOME / 10_000); u.cash = 1e10; }
    const cs = g.active().filter((c) => c.kind === 'npc' && c.status === 'listed' && g.meta.mega?.companyId !== c.id && !g.meta.ads.some((a) => a.target === c.id) && !g.meta.crises.some((x) => x.id === c.id)); if (!cs.length) continue;
    const c = cs[Math.floor(g.rng.uniform() * cs.length)]!, people = [1, 1, 2, 4][t % 4]!, times = [1, 2, 3, 5][Math.floor(t / 4) % 4]!, hawk = t % 3 === 2, id = PLANS[Math.floor(g.rng.uniform() * 3)]!, gang = team.slice(0, people), p0 = g.price(c), start = gang.reduce((n, x) => n + x.u.cash, 0), key = `${people} 人｜連買 ${times} 則${hawk ? '｜有禿鷹' : ''}`;
    const free = Math.floor((g.float(c) - g.heldTotal(c.id)) / people); let caught = 0, spent = 0;
    for (const { u } of gang) g.trade(u.id, c.id, 'buy', Math.min(free, Math.floor(g.float(c) * 0.39)));
    for (let i = 0; i < times; i++) { const { u } = gang[i % people]!, was = u.cash; try { if (buyAd(g, u.id, c.id, true, id).caught) caught++; } catch (e) { add(`買不成 ${(e as Error).message.slice(0, 12)}`, 1); } spent += was - u.cash; g.advance(g.meta.now + MINUTE, 5000); }
    if (hawk) for (const u of foes) { u.cash = 1e10; try { openShort(g, u.id, c.id, Math.floor(g.float(c) * SHORT.cap) - 1); } catch { /* 借不到 */ } }
    g.advance(g.meta.now + 31 * MINUTE, 5000); if (c.status !== 'listed') continue;
    add(`${key}｜股價`, g.price(c) / p0 - 1);
    for (const { u } of gang) { const q = g.holding(u.id, c.id).qty; if (q) g.trade(u.id, c.id, 'sell', q); }
    const gain = gang.reduce((n, x) => n + x.u.cash, 0) - start - caught * MEDIA.shame * 0.7 * HOME; add(key, gain); add(`${key}｜新聞費`, spent);
    // 漲完後做空，等一天後退掉
    const foe = foes[0]!; for (const u of foes) { delete u.shorts[c.id]; delete u.levers[c.id]; } c.bulls = c.bears = 0; foe.cash = 1e6; const at = g.meta.now;
    try { openLever(g, foe.id, c.id, { dir: -1, times: 5, margin: 3e5 }); } catch { continue; }
    g.advance(at + 1.5 * DAY, MINUTE); if (foe.levers[c.id]) closeLever(g, foe.id, c.id); add(`漲完做空 5 倍抱一天半，賺資產幾成｜買過 ${times} 則`, foe.cash / 1e6 - 1); delete foe.shorts[c.id];
  }
}
/** 小號先開 100 倍做多，押金放滿；本尊一個人，或四個人輪流，連買好消息。 */
function pair(out: Out, seed: number) {
  const add = (k: string, v: number) => void (out[k] ??= []).push(v), g = new Game(makeRng(seed * 31)); g.seed(Date.UTC(2026, 11, 28), 2 * HOUR); const gang = Array.from({ length: 4 }, (_, i) => { const u = g.addUser(`人${i}`); u.aid = 0; u.cash = 1e10; return { u, f: g.found(u.id, `公司${i}`, 'food') }; });
  for (let t = 0; t < 72; t++) {
    g.advance(g.meta.now + (3 + 3 * g.rng.uniform()) * HOUR, MINUTE);
    for (const { u, f } of gang) { Object.assign(f, { status: 'listed', shares: 10_000, founderShares: 7000, listedAt: 0, trust: 100, treasury: 1e6 }); f.lp = f.mean = Math.log(HOME / 10_000); u.cash = 1e10; }
    const cs = g.active().filter((c) => c.kind === 'npc' && !g.meta.ads.some((a) => a.target === c.id)), money = [1e4, 1e6, 1e7][t % 3]!, times = [1, 2, 3, 5][Math.floor(t / 3) % 4]!, people = [1, 4][Math.floor(t / 12) % 2]!, a = g.addUser(`小號${t}`); a.aid = 0; a.cash = money;
    const c = cs.filter((x) => { try { needLever(g, a, x, 1); return leverMost(g, x) === 100; } catch { return false; } })[0]; if (!c) continue;
    const margin = Math.floor(Math.min(leverOwn(g, a), sideBook(g, a, c, 1) / 100)); try { openLever(g, a.id, c.id, { dir: 1, times: 100, margin }); } catch { continue; }
    let spent = 0, shame = 0; for (let i = 0; i < times; i++) { const { u } = gang[i % people]!, was = u.cash; try { if (buyAd(g, u.id, c.id, true, 'blitz').caught) shame += MEDIA.shame * 0.7 * HOME; } catch { /* 不能買 */ } spent += was - u.cash; g.advance(g.meta.now + 5000, 5000); }
    g.advance(g.meta.now + 21 * MINUTE, 5000); if (a.levers[c.id]) closeLever(g, a.id, c.id); const key = `配合｜小號資產 ${money / 1e4} 萬｜${people} 人買 ${times} 則`; add(`${key}｜小號賺`, a.cash - money); add(`${key}｜扣掉新聞費`, a.cash - money - spent - shame); a.levers = {};
  }
}
if (!isMainThread) { const out: Out = {}; for (const s of (workerData as { seeds: number[] }).seeds) { if (process.argv[3] !== 'pair') world(out, s); pair(out, s); } parentPort!.postMessage(out); }
else {
  const n = Number(process.argv[2] ?? 24), cores = Math.min(n, availableParallelism()), all: Out = {};
  await Promise.all(Array.from({ length: cores }, (_, i) => new Promise<void>((done, fail) => new Worker(new URL(import.meta.url), { argv: process.argv.slice(2), workerData: { seeds: Array.from({ length: n }, (_, s) => s + 1).filter((s) => s % cores === i) } }).on('message', (m: Out) => { for (const [k, v] of Object.entries(m)) (all[k] ??= []).push(...v); done(); }).on('error', fail))));
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length, wan = (x: number) => `${(x / 1e4).toFixed(1)} 萬`, pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  console.log(`越買越貴 ${MEDIA.steep}；每人自己的公司市值 ${wan(HOME)}，先把股票買滿（一人最多流通股四成），最後一則買完 31 分鐘賣光`);
  for (const [k, v] of Object.entries(all).filter((x) => !/新聞費$/.test(x[0]) || x[0].startsWith('配合')).sort((a, b) => a[0].localeCompare(b[0], 'zh', { numeric: true }))) { const m = mean(v), e = 2 * Math.sqrt(mean(v.map((x) => (x - m) ** 2)) / v.length), f = /股價|做空/.test(k) ? pct : wan; console.log(`${k}：平均 ${f(m)} ±${f(e)}，賺的次數 ${pct(v.filter((x) => x > 0).length / v.length)}（${v.length} 次）`); }
}
