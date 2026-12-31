// 大家一起壓低玩家公司的股價：每一招跌多少、多久回來，以及先做空或趁低買進能不能套利。改 GANG、MEDIA、SHORT 後要跑。
// 用法：node scripts/ganged.ts [幾輪] [第幾輪開始] [只跑名稱裡有這段文字的]。雜訊關掉，老闆開打後只收成、不再擴張。
import { AD_IDS, GANG } from '../shared/arena.ts';
import { CFG, HOUR } from '../shared/economy.ts';
import { strike } from '../server/decrees.ts';
import { Game, GameError, makeRng, type Company, type User } from '../server/game.ts';
import * as gang from '../server/gang.ts';
import * as pol from '../server/politics.ts';
import { coverShort, openShort, shortRoom } from '../server/short.ts';
import { playTrick } from '../server/tricks.ts';
import { cope, grow, recruit } from './bot.ts';

const attempt = (fn: () => unknown) => { try { fn(); return true; } catch (e) { if (e instanceof GameError) return false; throw e; } };
const rounds = Number(process.argv[2] ?? 2), first = Number(process.argv[3] ?? 0), only = process.argv[4] ?? '', WARM = 10, T = [1, 6, 12, 24, 48, 72];
interface Env { g: Game; c: Company; boss: User; us: User[]; h: number }
type Act = (e: Env) => void;
const at = (hour: number, fn: Act): Act => (e) => { if (e.h === hour) fn(e); };
const all = (...x: Act[]): Act => (e) => x.forEach((f) => f(e));
const short = (n: number) => at(0, ({ g, c, us }) => { for (const u of us.slice(0, n)) attempt(() => openShort(g, u.id, c.id, shortRoom(g, u, c))); });
const cover = (hour: number) => at(hour, ({ g, c, us }) => { for (const u of us) if (u.shorts[c.id]) attempt(() => coverShort(g, u.id, c.id, u.shorts[c.id]!.qty)); });
const join = (n: number, from = 0) => at(0, ({ g, c, us }) => { for (const u of us.slice(from, from + n)) gang.boycott(g, u.id, c.id); });
const report = at(0, ({ g, c, us }) => void gang.publish(g, us[0]!.id, c.id));
const books = at(6, ({ g, boss }) => void gang.openBooks(g, boss.id, true));
/** 指定公開帳本之後會不會拆穿。 */
const win = (yes: boolean) => at(0, () => { GANG.win = yes ? 1 : 0; });
const ad = (from = 0) => at(0, ({ g, c, us }) => { g.rng.uniform = () => 0.5; for (const id of [...AD_IDS].reverse()) if (attempt(() => pol.buyAd(g, us[from]!.id, c.id, false, id))) return; });
const buy = (hour: number, from: number) => at(hour, ({ g, c, us }) => { for (const u of us.slice(from)) attempt(() => { const f = g.float(c); g.trade(u.id, c.id, 'buy', Math.floor(Math.min(f - g.heldTotal(c.id), f * CFG.holdCap))); }); });
const sell = (hour: number) => at(hour, ({ g, c, us }) => { for (const u of us) { const n = g.holding(u.id, c.id).qty; if (n) attempt(() => g.trade(u.id, c.id, 'sell', n)); } });
const old = at(0, ({ g, c, us }) => { const u = us[0]!; u.favor = 30; for (const k of ['dig', 'squeeze'] as const) attempt(() => strike(g, u.id, c.id, k)); attempt(() => pol.audit(g, u.id, c.id)); for (const id of ['war', 'plug', 'stars', 'karen', 'booze'] as const) attempt(() => playTrick(g, u.id, c.id, id, undefined)); });
const tests: Record<string, Act> = {
  '跌｜抵制 1 人': join(1), '跌｜抵制 3 人': join(3), '跌｜抵制 5 人': join(5), '跌｜放空報告，沒回應': all(short(1), report), '跌｜放空報告，拆穿': all(short(1), report, books, win(true)), '跌｜放空報告，沒拆穿': all(short(1), report, books, win(false)),
  '跌｜5 人抵制＋報告': all(short(1), report, join(5)), '跌｜舊的全部（查稅、挖馬路、削價…）＋連播': all(old, ad()), '跌｜新舊全部一起': all(short(1), report, join(5), old, ad(1)),
  '做空｜1 人，不出手': all(short(1), cover(13)), '做空｜1 人＋報告，沒回應': all(short(1), report, cover(13)), '做空｜1 人＋報告，拆穿': all(short(1), report, books, win(true), cover(13)),
  '做空｜滿額，不出手': all(short(5), cover(24)), '做空｜滿額＋報告，沒回應': all(short(5), report, cover(24)), '做空｜滿額＋報告＋5 人抵制': all(short(5), report, join(5), cover(24)), '做空｜滿額＋連播': all(short(5), ad(), cover(24)),
  '抄底｜不出手，24 時買 72 時賣': all(buy(24, 1), sell(72)), '抄底｜連播後': all(ad(), buy(24, 1), sell(72)), '抄底｜小號 3 人抵制後': all(join(3), buy(24, 3), sell(72)), '抄底｜報告沒回應後': all(short(1), report, cover(13), buy(24, 1), sell(72)),
  '抄底｜報告＋3 人抵制後': all(short(1), report, join(3, 1), cover(13), buy(24, 4), sell(72)),
  '賭拆穿｜公開帳本後買，拆穿': all(short(1), report, books, win(true), buy(7, 1), sell(13)), '賭拆穿｜公開帳本後買，沒拆穿': all(short(1), report, books, win(false), buy(7, 1), sell(13)),
};
const sum = new Map<string, { path: number[]; gain: number; cost: number; n: number }>();
for (let r = first; r < first + rounds; r++) {
  let base: number[] = [];
  for (const [name, act] of [['不出手', () => {}], ...Object.entries(tests).filter(([k]) => k.includes(only))] as [string, Act][]) {
    const g = new Game(makeRng(700 + r)); g.seed(Date.UTC(2026, 11, 28), 2 * HOUR); const t0 = g.meta.now;
    const all = Array.from({ length: 7 }, (_, i) => { const u = g.addUser(`玩家${i}`); g.found(u.id, `公司${i}`, i === 1 ? (['food', 'farm', 'tech', 'energy', 'ship'] as const)[r % 5]! : (['food', 'farm', 'tech', 'energy', 'ship'] as const)[(i + r) % 5]!); return u; });
    for (let h = 0; h < WARM * 24; h += 6) { for (const u of all) { g.touch(u.id); attempt(() => g.collectAll(u.id)); for (const c of g.studiosOf(u.id)) g.at(c.id, () => { cope(g, u, c); recruit(g, u, c); if (c.status === 'private') attempt(() => g.inject(u.id, Math.floor(u.cash))); grow(g, u, c); attempt(() => g.ipo(u.id, 0.25)); }); } g.advance(t0 + (h + 6) * HOUR, 5 * 60_000); }
    const [boss, ...us] = all as [User, ...User[]], c = g.studioOf(boss.id)!;
    g.rng = { uniform: () => 0.5, normal: () => 0 }; g.meta.drifts = []; g.meta.hot = []; g.meta.ads = []; g.meta.nextCrisis = g.meta.nextSwan = Infinity; c.lendAt = 0; c.fansUntil = 0; c.trust = 100;
    for (const u of us) u.cash = 5e8;
    const cap = g.price(c) * c.shares, t1 = g.meta.now, path: number[] = [], free = us.map((u) => u.id), e = { g, c, boss, us, h: 0 };
    g.dirty.ledger.length = 0;
    for (; e.h < 73; e.h++) { if (e.h % 6 === 0 && e.h) attempt(() => g.collectAll(boss.id)); act(e); g.advance(t1 + (e.h + 1) * HOUR, 5 * 60_000); if (T.includes(e.h + 1)) path.push(g.price(c)); }
    if (name === '不出手') base = path;
    const rows = g.dirty.ledger.filter((x) => free.includes(x.userId)), cost = -rows.filter((x) => ['trick', 'ad', 'fine'].includes(x.kind)).reduce((n, x) => n + x.amount, 0), gain = rows.filter((x) => ['cover', 'short', 'buy', 'sell'].includes(x.kind) && x.companyId === c.id).reduce((n, x) => n + x.amount, 0), s = sum.get(name) ?? { path: T.map(() => 0), gain: 0, cost: 0, n: 0 };
    path.forEach((p, i) => { s.path[i]! += p / base[i]! - 1; }); s.gain += gain / cap; s.cost += cost / cap; s.n++; sum.set(name, s);
  }
}
for (const [name, s] of sum) console.log(name.startsWith('跌') ? `${name}｜${T.map((t, i) => `${t} 時 ${((100 * s.path[i]!) / s.n).toFixed(1)}%`).join('｜')}｜出手花市值的 ${((100 * s.cost) / s.n).toFixed(2)}%` : `${name}｜賺賠是市值的 ${((100 * s.gain) / s.n).toFixed(2)}%｜出手花 ${((100 * s.cost) / s.n).toFixed(2)}%｜淨 ${((100 * (s.gain - s.cost)) / s.n).toFixed(2)}%`);
