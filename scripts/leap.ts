// 玩家公司的股價「突破才漲、太久沒突破會跌」：隨便買抱兩天賺多少、有沒有人能穩賺、借錢的老闆會不會被催收。改 LEAP、CFG.peDays、分紅之後要跑。
// 用法：node scripts/leap.ts [幾個世界] [天數] [幾位玩家] [第幾個開始]；老闆照常經營，不含手續費與大量交易費。
// OFF=1：股價照舊一直靠攏合理價，拿來比。LOGIN：老闆幾小時上線一次。LOAN=1：老闆每次上線都借到滿。
// RIG：第 12 天老闆配合同夥，看同夥賺多少；加「沒做」兩個字是同樣時間買、但老闆什麼都不做。投錢：同夥先買，老闆投入市值三成並花掉；人才：人才全部回家 23 小時，同夥買，再叫回來；增資：老闆增資兩成五，同夥先做空（賺的是跌幅）。
import { HOUR, headcount } from '../shared/economy.ts';
import { Game, GameError, makeRng, type Company } from '../server/game.ts';
import { faith } from '../server/leap.ts';
import { billing, borrow, creditLeft } from '../server/money.ts';
import * as pros from '../server/pros.ts';
import { cope, grow, recruit } from './bot.ts';

const attempt = (fn: () => unknown) => { try { fn(); } catch (e) { if (!(e instanceof GameError)) throw e; } };
const [worlds = 8, days = 22, n = 8, first = 0] = process.argv.slice(2).map(Number), { OFF, LOAN } = process.env, LOGIN = Number(process.env.LOGIN ?? 6), RIG = process.env.RIG ?? '', IDLE = RIG.endsWith('沒做'), out = new Map<string, number[]>(), RIGDAY = 12 * 24;
const add = (k: string, x: number) => void (out.get(k) ?? out.set(k, []).get(k)!).push(x);
let calls = 0, gone = 0, ups = 0, downs = 0;
for (let r = first; r < first + worlds; r++) {
  const g = new Game(makeRng(700 + r)); g.seed(Date.UTC(2026, 11, 28), 2 * HOUR); g.meta.bigAt = 0;
  const t0 = g.meta.now, ps = Array.from({ length: n }, (_, i) => { const u = g.addUser(`玩家${i}`); g.found(u.id, `公司${i}`, (['food', 'farm', 'tech', 'energy', 'ship'] as const)[(i + r) % 5]!); return u; }), called = new Set<string>(), paid = new Map<number, number>();
  const x = g as unknown as { payDividend: (c: Company, per: number) => void }, pay = x.payDividend.bind(g); x.payDividend = (c, per) => { paid.set(c.id, (paid.get(c.id) ?? 0) + per); pay(c, per); };
  const wait: { at: number; key: string; c: Company; p: number; d: number }[] = [], later = (key: string, c: Company, hours: number) => wait.push({ at: g.meta.now + hours * HOUR, key, c, p: g.price(c), d: paid.get(c.id) ?? 0 });
  g.onEvent = (e) => { if (e.kind !== 'leap') return; const up = e.move! > 0, c = g.company(e.companyId!); up ? ups++ : downs++; add(up ? '突破時一次漲' : '失望時一次跌', e.move!); queueMicrotask(() => later(up ? '剛突破就買，抱兩天' : '剛失望就買，抱兩天', c, 48)); };
  let away: number[] = [];
  for (let h = 0; h < days * 24; h++) {
    const resting = RIG.startsWith('人才') && !IDLE && h >= RIGDAY && h < RIGDAY + 24;
    if (h % LOGIN === 0) for (const u of ps) { g.touch(u.id); attempt(() => g.collectAll(u.id)); for (const c of g.studiosOf(u.id)) g.at(c.id, () => { cope(g, u, c); if (!(resting && u === ps[0])) recruit(g, u, c); if (c.status === 'private') attempt(() => g.inject(u.id, Math.floor(u.cash))); if (LOAN && c.status === 'listed' && creditLeft(g, c) >= 1000) attempt(() => borrow(g, u.id, Math.floor(creditLeft(g, c)))); grow(g, u, c); attempt(() => g.ipo(u.id, 0.25)); }); }
    const c0 = g.studioOf(ps[0]!.id), at = h - RIGDAY, u0 = ps[0]!;
    if (RIG && c0?.status === 'listed') {
      if (RIG.startsWith('投錢') && at === 0) { for (const k of [24, 48]) later(`同夥先買，${k} 小時後賣`, c0, k); if (!IDLE) { const m = Math.round(g.price(c0) * c0.shares * 0.3); u0.cash += m; attempt(() => g.inject(u0.id, m)); g.at(c0.id, () => grow(g, u0, c0)); } }
      if (RIG.startsWith('增資') && at === 0) { for (const k of [6, 24]) later(`增資後 ${k} 小時的股價`, c0, k); if (!IDLE) { c0.lastRaise = 0; attempt(() => g.raise(u0.id, 0.25)); } }
      if (RIG === '人才' && at === 0) { away = pros.prosOf(g, u0.id).filter((p) => p.at === c0.id).map((p) => p.id); for (const id of away) attempt(() => pros.bench(g, u0.id, id)); }
      if (RIG.startsWith('人才') && at === 23) { later('同夥低點買，48 小時後賣', c0, 48); for (const id of away) attempt(() => pros.assign(g, u0.id, id)); }
    }
    const week = `第 ${Math.floor(h / 168) + 1} 週`;
    for (const c of g.active()) if (c.status === 'listed') {
      if (h % 12 === 0) { later(`${week}｜${c.kind === 'npc' ? '電腦' : '玩家'}公司抱兩天`, c, 48); if (c.leap && c.leap.seen < c.leap.top * 0.8) later('已經跌兩成以上才買，抱兩天', c, 48); }
      if (c.kind === 'studio' && [7, 12, 20].includes(h / 24)) { const d = `第 ${String(h / 24).padStart(2)} 天`; add(`${d}股價`, g.price(c)); add(`${d}反映幾成`, faith(c) * 100); add(`${d}搶它的宣傳費等於幾小時獲利`, billing(g, c) / Math.max(1, c.ema)); add(`${d}員工數`, headcount(c)); }
    }
    for (let m = 0; m < 30; m++) {
      g.advance(g.meta.now + 2 * 60_000, 2 * 60_000);
      if (OFF) for (const c of g.companies.values()) c.leap = null; // 每次都重新開始記，就等於沒有這個規則
    }
    await null;
    for (const w of wait.filter((k) => k.at <= g.meta.now)) if (w.c.status === 'listed') { const d = ((paid.get(w.c.id) ?? 0) - w.d) / w.p, q = g.price(w.c) / w.p - 1; add(w.key, q); if (/｜|同夥/.test(w.key)) add(`${w.key}（含分紅）`, q + d); }
    wait.splice(0, wait.length, ...wait.filter((k) => k.at > g.meta.now));
    for (const c of g.companies.values()) if (c.kind === 'studio' && c.callUntil) called.add(`${c.id}|${c.callUntil}`);
  }
  for (const u of ps) add('最後身家（萬）', g.networth(u.id) / 1e4);
  calls += called.size; gone += ps.filter((u) => !g.studiosOf(u.id).some((c) => c.status === 'listed')).length;
  if (g.meta.now - t0 < days * 24 * HOUR) throw new Error('時間不對');
}
const per = worlds * n * days / 7, pct = (v: number) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`.padStart(8);
console.log(`${OFF ? '照舊' : '突破才漲'}｜${worlds} 個世界、${n} 位玩家、${days} 天｜每家每週突破 ${(ups / per).toFixed(1)} 次、失望 ${(downs / per).toFixed(1)} 次｜被銀行催收 ${calls} 次，最後沒有上市公司的玩家 ${gone} 位`);
for (const [k, xs] of [...out].sort(([a], [b]) => a.localeCompare(b, 'zh-TW'))) {
  const s = [...xs].sort((a, b) => a - b), q = (p: number) => s[Math.floor(p * (s.length - 1))]!, mean = s.reduce((a, b) => a + b, 0) / s.length;
  console.log(/天股價|反映|身家|宣傳費|員工/.test(k) ? `${k}｜中位數 ${q(0.5).toFixed(0)}（${q(0.1).toFixed(0)}～${q(0.9).toFixed(0)}）` : `${k}｜平均 ${pct(mean)}｜賺的比例 ${(s.filter((v) => v > 0).length / s.length * 100).toFixed(0)}%｜最差一成 ${pct(q(0.1))}｜最好一成 ${pct(q(0.9))}｜${s.length} 筆`);
}
