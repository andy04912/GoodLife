// 抓內線交易的檢查：配合的人還賺不賺、守在門檻以下能賺多少、一般玩家剛好碰上會不會被誤抓。
// 改 shared/arena.ts 的 RING、ADS、MEDIA 或槓桿後要跑。用法：node scripts/ring.ts [世界數]。
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { DAY, HOUR } from '../shared/economy.ts';
import { RING } from '../shared/arena.ts';
import { Game, makeRng } from '../server/game.ts';
import { closeLever, leverMost, leverOwn, needLever, openLever, sideBook } from '../server/lever.ts';
import { buyAd } from '../server/politics.ts';

const MINUTE = 60_000, HOME = 1e6;
type Out = Record<string, number[]>;
/** 兩天內配合最多 plays 次：甲開滿 100 倍，乙買一則好消息，21 分鐘後平倉。算兩個人合計賺多少。 */
function pair(out: Out, seed: number, name: string, money: number, times: number, plays: number, swap: boolean, wait = -1) {
  RING.times = times;
  const g = new Game(makeRng(seed * 97)); g.seed(Date.UTC(2026, 11, 28), 2 * HOUR);
  const team = ['甲', '乙'].map((n) => { const u = g.addUser(n); u.aid = 0; u.cash = money; return { u, f: g.found(u.id, `${n}公司`, 'food') }; }), firm = () => { for (const { f } of team) { Object.assign(f, { status: 'listed', shares: 10_000, founderShares: 7000, listedAt: 0, trust: 100, treasury: 1e6 }); f.lp = f.mean = Math.log(HOME / 10_000); } };
  firm(); const end = g.meta.now + 2 * DAY, worth = () => team.reduce((n, x) => n + x.u.cash, 0), start = worth(); let done = 0;
  while (g.meta.now < end && done < plays) {
    g.advance(g.meta.now + (2 + 2 * g.rng.uniform()) * HOUR, MINUTE); firm();
    const [a, b] = swap && done % 2 ? [team[1]!, team[0]!] : [team[0]!, team[1]!];
    const c = g.active().filter((x) => x.kind === 'npc').find((x) => { try { needLever(g, a.u, x, 1); return leverMost(g, x) === 100; } catch { return false; } }); if (!c) continue;
    const buy = () => { try { buyAd(g, b.u.id, c.id, true, 'blitz'); } catch { /* 錢不夠 */ } };
    if (wait >= 0) { buy(); g.advance(g.meta.now + wait * MINUTE, 5000); }
    const margin = Math.floor(Math.min(a.u.cash, leverOwn(g, a.u), sideBook(g, a.u, c, 1) / 100)); try { openLever(g, a.u.id, c.id, { dir: 1, times: 100, margin }); } catch { if (wait < 0) continue; }
    if (wait < 0) buy();
    g.advance(g.meta.now + (wait > 0 ? 24 - wait : 21) * MINUTE, 5000); if (a.u.levers[c.id]) closeLever(g, a.u.id, c.id); done++;
  }
  const gain = worth() - start; if (!Number.isFinite(gain)) throw new Error(`錢算壞了：${name}，世界 ${seed}`);
  (out[name] ??= []).push(gain);
}
/** 一般玩家：不認識、各買各的。只算次數，不跑股價。 */
function crowd(rng: () => number, x: { people: number; buyers: number; ads: number; levers: number; hold: number; follow: number }, times: number, days: number, early = RING.beforeMs / HOUR, late = Infinity) {
  const pick = () => { const r = rng(); return Math.floor(16 * r * r); }; // 十六檔電腦公司，熱門的幾檔比較多人碰
  const ads: { t: number; b: number; c: number }[] = [], hits: { t: number; k: string }[] = [], wait = (perDay: number) => (-Math.log(1 - rng()) / perDay) * 24;
  for (let b = 0; b < x.buyers; b++) for (let t = wait(x.ads); t < days * 24; t += wait(x.ads)) ads.push({ t, b, c: pick() });
  ads.sort((p, q) => p.t - q.t);
  const by = Array.from({ length: 16 }, (_, c) => ads.filter((d) => d.c === c)), near = <T extends { t: number }>(list: T[], from: number) => { let lo = 0, hi = list.length; while (lo < hi) { const m = (lo + hi) >> 1; if (list[m]!.t < from) lo = m + 1; else hi = m; } return lo; };
  const go = (a: number, t: number, c: number, up: boolean) => { const end = t - Math.log(1 - rng()) * x.hold; if (!up || rng() > 0.8) return; const who = new Set<number>(), list = by[c]!; for (let i = near(list, t - early); i < list.length && list[i]!.t <= Math.min(end, t + late); i++) if (list[i]!.b !== a) who.add(list[i]!.b); for (const b of who) hits.push({ t: end, k: [a, b].sort((p, q) => p - q).join() }); };
  for (let a = 0; a < x.people; a++) for (let t = wait(x.levers); t < days * 24; t += wait(x.levers)) { const d = rng() < x.follow ? ads[near(ads, t) - 1] : undefined; if (d && d.b !== a) go(a, d.t + 0.05 + rng() * 0.4, d.c, true); else go(a, t, pick(), rng() < 0.6); }
  const seen = new Map<string, number[]>(); let caught = 0;
  for (const h of hits.sort((p, q) => p.t - q.t)) { const past = (seen.get(h.k) ?? []).filter((t) => h.t - t < RING.ms / HOUR); past.push(h.t); seen.set(h.k, past); if (past.length >= times) caught++; }
  return caught / (days / 7);
}
const PLANS: [string, number, number, boolean, number?][] = [['沒有抓', Infinity, 99, false], ['有抓，照樣一直配合', 3, 99, false], ['有抓，兩人輪流開槓桿', 3, 99, true], ['有抓，兩天只配合 2 次', 3, 2, false], ['有抓，先買新聞、1 分鐘後才開槓桿', 3, 99, false, 1], ['有抓，先買新聞、11 分鐘後才開槓桿', 3, 99, false, 11]];
if (!isMainThread) { const out: Out = {}; for (const s of (workerData as { seeds: number[] }).seeds) for (const m of [1e5, 1e6, 1e7]) for (const [n, times, plays, swap, wait] of PLANS) pair(out, s, `各 ${m / 1e4} 萬｜${n}`, m, times, plays, swap, wait); parentPort!.postMessage(out); }
else {
  const n = Number(process.argv[2] ?? 24), cores = Math.min(n, availableParallelism()), all: Out = {};
  await Promise.all(Array.from({ length: cores }, (_, i) => new Promise<void>((done, fail) => new Worker(new URL(import.meta.url), { workerData: { seeds: Array.from({ length: n }, (_, s) => s + 1).filter((s) => s % cores === i) } }).on('message', (m: Out) => { for (const [k, v] of Object.entries(m)) (all[k] ??= []).push(...v); done(); }).on('error', fail))));
  const wan = (x: number) => `${(x / 1e4).toFixed(1)} 萬`;
  console.log('兩個人兩天合計賺多少（每次開滿 100 倍、買一則全台連播）');
  for (const [k, v] of Object.entries(all)) { const m = v.reduce((a, b) => a + b, 0) / v.length, s = [...v].sort((a, b) => a - b); console.log(`${k}：平均 ${wan(m)}，中位數 ${wan(s[s.length >> 1]!)}，賺的 ${Math.round((v.filter((x) => x > 0).length / v.length) * 100)}%`); }
  console.log('一般玩家被誤抓，全服一週幾次');
  const r = makeRng(7), rng = () => r.uniform();
  for (const [name, x] of [['平常：12 人玩槓桿、5 人各一天買 1 則', { people: 12, buyers: 5, ads: 1, levers: 2, hold: 2, follow: 0.2 }], ['熱鬧：20 人玩槓桿、8 人各一天買 3 則', { people: 20, buyers: 8, ads: 3, levers: 4, hold: 3, follow: 0.3 }], ['一堆人專門追新聞：同上，八成跟著新聞開', { people: 20, buyers: 8, ads: 3, levers: 4, hold: 3, follow: 0.8 }], ['只有一個人在買新聞，八成跟著開', { people: 12, buyers: 1, ads: 3, levers: 3, hold: 2, follow: 0.8 }]] as const) console.log(`${name}：第 2 次就抓 ${crowd(rng, x, 2, 1400).toFixed(2)}，第 3 次就抓 ${crowd(rng, x, 3, 1400).toFixed(2)}`);
}
