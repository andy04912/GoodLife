// 周轉金（信貸）的模擬：同一批愛賭又借滿的公司，比較沒有周轉金和各種額度下，倒閉幾次、還不還得出來。規則還沒進遊戲，這裡先在外面模擬。
// 用法：node scripts/credit.ts [輪數] [天數] [只跑第幾種]；五種可以分開同時跑。
import { HOUR } from '../shared/economy.ts';
import { Game, GameError, makeRng, type Company, type User } from '../server/game.ts';
import * as money from '../server/money.ts';
import { cope, grow, recruit } from './bot.ts';

const attempt = (fn: () => unknown) => { try { fn(); return true; } catch (e) { if (e instanceof GameError) return false; throw e; } };
const RUNS = Number(process.argv[2] ?? 2), DAYS = Number(process.argv[3] ?? 14), RATE = 0.08, HALF = 0.5;
type Cap = (r: number) => number;
const plans: [string, Cap | null][] = [['沒有周轉金', null], ['24 小時獲利', (r) => r * 24], ['48 小時獲利', (r) => r * 48], ['72 小時獲利', (r) => r * 72], ['一律最多 5 萬', () => 50_000]];
const bots = Array.from({ length: 12 }, (_, i) => ({ every: i % 2 ? 24 : 6, loan: i % 4 >= 2, tier: i % 3 ? 'insane' : 'risky' }));

const only = process.argv[4];
for (const [name, cap] of only ? [plans[Number(only)]!] : plans) {
  let busts = 0, lent = 0, no = 0, cleared = 0, left = 0, negative = 0, calls = 0, took = 0, lost = 0, worth = 0;
  for (let r = 0; r < RUNS; r++) {
    const g = new Game(makeRng(700 + r)), debt = new Map<number, { owed: number; at: number }>(), was = new Set<number>();
    g.seed(Date.UTC(2026, 11, 28), 2 * HOUR);
    const collect = g.collect.bind(g);
    g.collect = (id, auto) => {
      const c = g.ownStudio(id), raw = Math.floor(c.pending), h = collect(id, auto), d = debt.get(c.id);
      if (d && raw > 0) { const pay = Math.min(d.owed, Math.max(0, c.treasury), h.profit * 0.7 * HALF); c.treasury -= pay; d.owed -= pay; if (d.owed < 1) { debt.delete(c.id); cleared++; took += (g.meta.now - d.at) / (24 * HOUR); } }
      return h;
    };
    const t0 = g.meta.now, us = bots.map((_, i) => { const u = g.addUser(`玩家${i}`); g.found(u.id, `公司${i}`, 'food'); return u; });
    const help = (c: Company) => {
      if (c.treasury >= 0 && !c.callUntil) { was.delete(c.id); return; }
      if (!was.has(c.id)) { was.add(c.id); if (c.treasury < 0) negative++; else calls++; }
      if (!cap || debt.has(c.id)) return;
      const rate = g.steady(c), need = c.treasury < 0 ? -c.treasury : Math.ceil(c.loan - money.safeLine(g, c) + 1 - c.treasury);
      if (need <= 0) return;
      if (rate <= 0 || need > cap(rate)) { no++; return; }
      c.treasury += need; debt.set(c.id, { owed: need, at: g.meta.now }); lent++;
      if (c.callUntil) money.pay(g, c, Math.min(c.treasury, c.loan), '周轉金還貸款');
      if (c.treasury >= 0) c.debtUntil = 0;
    };
    const play = (u: User, b: (typeof bots)[number], h: number) => {
      g.touch(u.id);
      if (!g.studioOf(u.id)) attempt(() => g.found(u.id, `重開${h}號${u.id}`, 'food'));
      attempt(() => g.collectAll(u.id));
      const c = g.studioOf(u.id);
      if (!c) return;
      g.at(c.id, () => {
        if (c.offer) { const list = g.offerView(c)!.choices, i = list.findIndex((x) => x.tier === (debt.has(c.id) ? 'safe' : b.tier)), safe = list.findIndex((x) => x.tier === 'safe'); attempt(() => g.decide(u.id, i >= 0 ? i : safe >= 0 ? safe : null)); }
        help(c);
        cope(g, u, c); recruit(g, u, c);
        if (b.loan) attempt(() => money.borrow(g, u.id, money.creditLeft(g, c)));
        grow(g, u, c);
        attempt(() => g.ipo(u.id, 0.2));
      });
    };
    for (let h = 0; h < DAYS * 24; h += 6) {
      bots.forEach((b, i) => { if (h % b.every === 0) play(us[i]!, b, h); });
      for (let m = 1; m <= 6; m++) {
        g.advance(t0 + (h + m) * HOUR, 5 * 60_000);
        for (const [id, d] of debt) { d.owed *= 1 + RATE / 24; const c = g.companies.get(id)!; if (c.status === 'retired') { lost += d.owed; debt.delete(id); } }
      }
    }
    left += debt.size;
    for (const u of us) { busts += u.busts; worth += g.networth(u.id) / RUNS / us.length; }
  }
  console.log(`${name}｜倒閉 ${busts}｜現金變負 ${negative}、被催收 ${calls}｜借到 ${lent}、不夠格 ${no}｜還清 ${cleared}（平均 ${(took / Math.max(1, cleared)).toFixed(1)} 天）｜還在還 ${left}｜倒閉時沒還 ${Math.round(lost)}｜平均身家 ${Math.round(worth)}`);
}
