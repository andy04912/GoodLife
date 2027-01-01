// 大事件點到玩家公司：買了抱兩天賺多少、跟著預告買或撿便宜會不會穩賺、有沒有人因此被催收或下市。改 ODDS、WAVE.fadeH、CFG.big* 後要跑。
// 用法：node scripts/fate.ts [幾個世界] [天數] [幾位玩家] [第幾個開始]；老闆照常經營、每 6 小時上線，不含分紅與手續費。
import { HOUR } from '../shared/economy.ts';
import { Game, GameError, makeRng, type Company } from '../server/game.ts';
import { cope, grow, recruit } from './bot.ts';

const attempt = (fn: () => unknown) => { try { fn(); } catch (e) { if (!(e instanceof GameError)) throw e; } };
const [worlds = 4, days = 21, n = 8, first = 0] = process.argv.slice(2).map(Number), out = new Map<string, number[]>(), KINDS = ['food', 'farm', 'tech', 'energy', 'ship'] as const;
const add = (k: string, x: number) => void (out.get(k) ?? out.set(k, []).get(k)!).push(x);
let calls = 0, gone = 0, hits = 0;
for (let r = first; r < first + worlds; r++) {
  const g = new Game(makeRng(700 + r)); g.seed(Date.UTC(2026, 11, 28), 2 * HOUR); g.meta.bigAt = 0;
  const t0 = g.meta.now, ps = Array.from({ length: n }, (_, i) => { const u = g.addUser(`玩家${i}`); g.found(u.id, `公司${i}`, KINDS[(i + r) % 5]!); return u; }), called = new Set<string>();
  const wait: { at: number; key: string; c: Company; p: number }[] = [], later = (key: string, c: Company, hours: number) => wait.push({ at: g.meta.now + hours * HOUR, key, c, p: g.price(c) });
  g.onEvent = (e) => {
    const c = e.kind === 'mega' && e.companyId ? g.companies.get(e.companyId) : null;
    if (c?.kind !== 'studio') return;
    if (e.move === undefined) later(`跟著預告${e.tone === 'up' ? '漲' : '跌'}買，揭曉後 6 分鐘賣`, c, 0.6);
    else { hits++; for (const h of [1, 24, 48]) later(`揭曉${e.move > 0 ? '大漲' : '大跌'}後買，抱 ${String(h).padStart(2)} 小時`, c, h); }
  };
  for (let h = 0; h < days * 24; h++) {
    if (h % 6 === 0) for (const u of ps) { g.touch(u.id); attempt(() => g.collectAll(u.id)); for (const c of g.studiosOf(u.id)) g.at(c.id, () => { cope(g, u, c); recruit(g, u, c); if (c.status === 'private') attempt(() => g.inject(u.id, Math.floor(u.cash))); grow(g, u, c); attempt(() => g.ipo(u.id, 0.25)); }); }
    const listed = g.active().filter((c) => c.status === 'listed'), week = `第 ${Math.floor(h / 168) + 1} 週`;
    if (h % 12 === 0) for (const c of listed) later(`${week}｜${c.kind === 'npc' ? '電腦' : '玩家'}公司抱兩天`, c, 48);
    if ([7, 12, 20].includes(h / 24)) for (const c of listed) if (c.kind === 'studio') add(`第 ${String(h / 24).padStart(2)} 天股價`, g.price(c));
    for (let m = 0; m < 10; m++) {
      g.advance(g.meta.now + HOUR / 10, 2 * 60_000);
      for (const w of wait.filter((x) => x.at <= g.meta.now)) if (w.c.status === 'listed') add(w.key, g.price(w.c) / w.p - 1);
      wait.splice(0, wait.length, ...wait.filter((x) => x.at > g.meta.now));
    }
    for (const c of g.companies.values()) if (c.kind === 'studio' && c.callUntil) called.add(`${c.id}|${c.callUntil}`);
  }
  calls += called.size; gone += ps.filter((u) => !g.studiosOf(u.id).some((c) => c.status === 'listed')).length;
  if (g.meta.now - t0 < days * 24 * HOUR) throw new Error('時間不對');
}
const pct = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`.padStart(8);
console.log(`${worlds} 個世界、${n} 位玩家、${days} 天：玩家公司每家平均 ${(hits / worlds / n / days * 2).toFixed(2)} 次／兩天；被銀行催收 ${calls} 次，最後沒有上市公司的玩家 ${gone} 位`);
for (const [k, xs] of [...out].sort(([a], [b]) => a.localeCompare(b, 'zh-TW'))) {
  const s = [...xs].sort((a, b) => a - b), q = (p: number) => s[Math.floor(p * (s.length - 1))]!, mean = s.reduce((a, b) => a + b, 0) / s.length;
  console.log(k.includes('股價') ? `${k}｜中位數 ${q(0.5).toFixed(0)}（${q(0.1).toFixed(0)}～${q(0.9).toFixed(0)}）` : `${k}｜平均 ${pct(mean)}｜賺的比例 ${(s.filter((x) => x > 0).length / s.length * 100).toFixed(0)}%｜最差一成 ${pct(q(0.1))}｜最好一成 ${pct(q(0.9))}｜${s.length} 筆`);
}
