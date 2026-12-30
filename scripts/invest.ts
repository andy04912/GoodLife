// 投資檢查：隨便挑時間買玩家公司、電腦公司的股票，抱幾天，平均賺多少、幾成會賺。含分紅與手續費，不含大量交易費。
// 用法：node scripts/invest.ts [世界數] [天數]
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { CFG, HOUR, INDUSTRIES } from '../shared/economy.ts';
import { Game, GameError, makeRng, type Company, type User } from '../server/game.ts';
import { cope, grow, recruit } from './bot.ts';

const HOLD = [1, 3, 7], attempt = (fn: () => unknown) => { try { fn(); return true; } catch (e) { if (e instanceof GameError) return false; throw e; } };
type Row = Record<string, number[]>;
/** 七位玩家，照不同頻率上線；有的上線幾天後就不玩了。 */
const PLAYERS = [{ every: 2 }, { every: 4 }, { every: 6 }, { every: 6 }, { every: 12 }, { every: 24 }, { every: 6, quit: 10 }];

function world(out: Row, seed: number, days: number) {
  const g = new Game(makeRng(seed)), t0 = Date.UTC(2026, 11, 28), tr = new Map<number, number>(), dead = new Set<number>(), any = g as any;
  g.seed(t0, 2 * HOUR);
  const pay = any.payDividend.bind(g), bust = any.goBust.bind(g), add = (k: string, v: number) => (out[k] ??= []).push(v);
  any.payDividend = (c: Company, per: number) => { tr.set(c.id, (tr.get(c.id) ?? 1) * (1 + per / g.price(c))); pay(c, per); };
  any.goBust = (c: Company, ...a: unknown[]) => { dead.add(c.id); return bust(c, ...a); };
  const us = PLAYERS.map((_, i) => { const u = g.addUser(`玩家${i}`); u.taught = true; g.found(u.id, `公司${i}`, (['food', 'tech', 'farm', 'show', 'energy', 'bio', 'sport'] as const)[i]!); return u; });
  const play = (u: User, h: number) => {
    g.touch(u.id);
    if (!g.studioOf(u.id)) attempt(() => g.found(u.id, `重開${h}號${u.id}`, 'food'));
    const c = g.studioOf(u.id)!;
    attempt(() => g.collectAll(u.id));
    g.at(c.id, () => { attempt(() => g.inject(u.id, Math.floor(u.cash))); cope(g, u, c); recruit(g, u, c); grow(g, u, c); attempt(() => g.ipo(u.id, 0.25)); });
  };
  const open: { c: Company; h: number; v: number; tr: number; hold: number; name: string }[] = [], last = new Map<number, number>();
  for (let h = 0; h <= days * 24; h++) {
    PLAYERS.forEach((p, i) => { if (h % p.every === 0 && !(p.quit && h > p.quit * 24)) play(us[i]!, h); });
    for (const o of [...open]) if (h - o.h >= o.hold * 24 || o.c.status !== 'listed') {
      open.splice(open.indexOf(o), 1);
      const end = dead.has(o.c.id) ? 0 : o.c.status === 'listed' ? g.price(o.c) : last.get(o.c.id)!;
      const r = (end * (1 - CFG.fee) * ((tr.get(o.c.id) ?? 1) / o.tr)) / (o.v * (1 + CFG.fee)) - 1;
      add(`${o.name}|${o.hold}`, r); if (o.c.kind === 'npc') add(`電腦公司，${INDUSTRIES[o.c.industry].name}|${o.hold}`, r); add(`${o.name}，第${Math.floor(o.h / 168) + 1}週買|${o.hold}`, r);
    }
    for (const c of g.active()) if (c.status === 'listed') {
      last.set(c.id, g.price(c));
      if (h % 6 === 3) for (const hold of HOLD) if (h + hold * 24 <= days * 24) open.push({ c, h, v: g.price(c), tr: tr.get(c.id) ?? 1, hold, name: c.kind === 'npc' ? '電腦公司' : '玩家公司' });
    }
    g.advance(t0 + (h + 1) * HOUR, 5 * 60_000);
  }
  us.forEach((u, i) => add(`身家${PLAYERS[i]!.quit ? '停玩' : PLAYERS[i]!.every}|0`, g.networth(u.id)));
}

if (!isMainThread) {
  const { from, to, days } = workerData as { from: number; to: number; days: number }, out: Row = {};
  for (let s = from; s < to; s++) world(out, s + 1, days);
  parentPort!.postMessage(out);
} else {
  const N = Number(process.argv[2] ?? 8), days = Number(process.argv[3] ?? 28), n = Math.min(N, availableParallelism()), all: Row = {};
  await Promise.all(Array.from({ length: n }, (_, i) => new Promise<void>((done, fail) => new Worker(new URL(import.meta.url), { workerData: { from: Math.floor((N * i) / n), to: Math.floor((N * (i + 1)) / n), days } })
    .on('message', (o: Row) => { for (const [k, v] of Object.entries(o)) all[k] = [...(all[k] ?? []), ...v]; done(); }).on('error', fail))));
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`.padStart(7);
  console.log(`${N} 個世界各 ${days} 天\n買什麼｜抱幾天｜平均｜中位數｜最差一成｜最好一成｜賺錢的比例｜筆數`);
  for (const k of Object.keys(all).sort()) {
    const [name, hold] = k.split('|'), v = all[k]!.sort((a, b) => a - b), at = (q: number) => v[Math.floor(q * (v.length - 1))]!, m = v.reduce((a, b) => a + b, 0) / v.length;
    if (hold === '0') console.log(`${name}：平均 ${(m / 1e4).toFixed(0)} 萬`);
    else console.log(`${name}｜${hold}｜${pct(m)}｜${pct(at(0.5))}｜${pct(at(0.1))}｜${pct(at(0.9))}｜${Math.round((v.filter((x) => x > 0).length / v.length) * 100)}%｜${v.length}`);
  }
}
