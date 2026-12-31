// 突發抉擇與公司狀況的頻率模擬：同一個世界裡放進不同上線習慣、不同賭法的玩家。改頻率、賭注或罰款後要跑。
// 用法：[SEED=700] node scripts/pace.ts [輪數] [天數] [old|flat]；flat＝沒有連敗保底；old＝用 2026-12-30 以前的抉擇（次數少、全部都是大機會）當對照
import { CFG, HOUR } from '../shared/economy.ts';
import { GAMBLES, type Tier } from '../server/gambles.ts';
import { Game, GameError, makeRng, type Company, type User } from '../server/game.ts';
import { cope, grow, recruit } from './bot.ts';

const RUNS = Number(process.argv[2] ?? 3), DAYS = Number(process.argv[3] ?? 14);
if (process.argv[4] === 'old') Object.assign(CFG, { offerGapH: [1.5, 3.5], offerSmall: 0, offerPity: 0 });
if (process.argv[4] === 'flat') Object.assign(CFG, { offerPity: 0 });
const attempt = (fn: () => unknown) => { try { fn(); return true; } catch (e) { if (e instanceof GameError) return false; throw e; } };
const habits: [string, (h: number) => boolean][] = [
  ['一直在線', () => true], ['白天在線，睡 8 小時', (h) => h % 24 >= 8], ['一天上線三次', (h) => [8, 13, 22].includes(h % 24)], ['一天上線一次', (h) => h % 24 === 20],
];
const plans: [string, Tier | 'wait' | null][] = [['都跳過', null], ['都選穩的', 'safe'], ['都賭一把', 'risky'], ['都全押', 'insane'], ['連輸兩次才全押', 'wait']];
const bots = habits.flatMap(([habit, on]) => plans.map(([plan, tier]) => ({ habit, on, plan, tier, worth: 0, offers: 0, small: 0, troubles: 0, late: 0, busts: 0, worst: 0 })));

function decide(g: Game, u: User, c: Company, plan: Tier | 'wait' | null) {
  if (!c.offer) return 0;
  const tier = plan === 'wait' ? (c.cold >= 2 ? 'insane' : 'risky') : plan;
  const { choices } = GAMBLES[c.offer.gamble]!, i = choices.findIndex((x) => x.tier === tier), k = i < 0 && tier !== 'safe' ? choices.findIndex((x) => x.tier === (tier === 'insane' && choices.some((y) => y.tier === 'risky') ? 'risky' : 'safe')) : i;
  attempt(() => g.decide(u.id, k < 0 ? null : k)); // 沒有想選的就跳過；想賭但沒有那麼大的，改選小一級的
  return 1;
}
for (let r = 0; r < RUNS; r++) {
  const g = new Game(makeRng(Number(process.env.SEED ?? 700) + r)); g.seed(Date.UTC(2026, 11, 28), 2 * HOUR);
  const t0 = g.meta.now, us = bots.map((_, i) => { const u = g.addUser(`玩家${i}`); g.found(u.id, `公司${i}`, 'food'); return u; }), away = bots.map(() => 0), had = bots.map(() => 0);
  for (let h = 0; h < DAYS * 24; h++) {
    for (let k = 0; k < bots.length; k++) {
      const i = (k + h + r * 5) % bots.length, b = bots[i]!, u = us[i]!;
      if (!b.on(h)) continue;
      away[i] = 0; g.touch(u.id);
      if (!g.studioOf(u.id)) attempt(() => g.found(u.id, `重開${h}號${i}`, 'food'));
      const c = g.studioOf(u.id); if (!c) continue;
      g.at(c.id, () => { attempt(() => g.collectAll(u.id)); if (c.offer && GAMBLES[c.offer.gamble]!.small) b.small++; b.offers += decide(g, u, c, b.tier); if (c.trouble) b.troubles++; if (c.treasury < 0) attempt(() => g.inject(u.id, Math.min(u.cash, -c.treasury))); cope(g, u, c); if (h % 3 === 0 || b.habit.startsWith('一天')) { attempt(() => g.inject(u.id, Math.floor(u.cash))); recruit(g, u, c); grow(g, u, c); attempt(() => g.ipo(u.id, 0.2)); } });
    }
    for (let i = 0; i < us.length; i++) had[i] = g.studioOf(us[i]!.id)?.slack ?? 0;
    g.advance(t0 + (h + 1) * HOUR, 5 * 60_000);
    us.forEach((u, i) => { const n = (g.studioOf(u.id)?.slack ?? 0) - had[i]!; if (n > 0) { bots[i]!.late += n; away[i]! += n; bots[i]!.worst = Math.max(bots[i]!.worst, away[i]!); } });
  }
  us.forEach((u, i) => { bots[i]!.worth += g.networth(u.id) / RUNS; bots[i]!.busts += u.busts; });
}
const day = (n: number) => (n / RUNS / DAYS).toFixed(1).padStart(8);
console.log(`${DAYS} 天、${RUNS} 輪平均\n${'上線習慣／賭法'.padEnd(18, '　')}  總資產(萬)  一天抉擇  其中小事  一天處理狀況  一天被罰  離開一次最多被罰  倒閉總數`);
for (const b of bots) console.log(`${b.habit}／${b.plan}`.padEnd(18, '　'), (b.worth / 1e4).toFixed(1).padStart(9), day(b.offers), day(b.small), day(b.troubles), day(b.late), String(b.worst).padStart(8), String(b.busts).padStart(8));
