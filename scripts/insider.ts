// 內線情報的檢查：是不是每次都準、買的人和他的朋友一次能賺多少、公告後跟著猜會不會穩賺。改 server/insider.ts 的 INSIDER、CFG.offerTip 或股價起伏後要跑。
// 用法：node scripts/insider.ts [世界數] [天數]。預設約二十秒。
import { CFG, DAY, HOUR, LEVER, SHORT, execPrice } from '../shared/economy.ts';
import { Game, makeRng, type Company } from '../server/game.ts';
import { INSIDER, pickTip, tipPrice } from '../server/insider.ts';

const N = Number(process.argv[2] ?? 24), days = Number(process.argv[3] ?? 14), STEP = 5_000, MINUTE = 60_000, CASH = [30_000, 100_000, 300_000, 1_000_000, 5_000_000, Infinity];
const mean = (a: number[]) => a.reduce((n, x) => n + x, 0) / Math.max(1, a.length), at = (a: number[], k: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * k))] ?? 0, wan = (n: number) => `${(n / 1e4).toFixed(2)} 萬`, pct = (n: number) => `${(n * 100).toFixed(1)}%`;
/** 花 cash 照遊戲的手續費與大量交易費買（或做空），到時間一次出清賺多少；買多少股選最划算的。 */
function profit(g: Game, c: Company, from: number, to: number, dir: 1 | -1, cash: number) {
  const float = g.float(c), cap = Math.floor(Math.min(float * (dir > 0 ? CFG.holdCap : SHORT.cap), cash / from / 1.04));
  let best = 0;
  for (let k = 1; k <= 20; k++) { const qty = Math.floor((cap * k) / 20); if (!qty) continue; const a = execPrice(from, dir > 0 ? 'buy' : 'sell', qty, float, 0), b = execPrice(to, dir > 0 ? 'sell' : 'buy', qty, float, 0); best = Math.max(best, qty * (dir * (b - a) - CFG.fee * (a + b))); }
  return best;
}
const move: number[] = [], up: number[] = [], gain = CASH.map(() => [] as number[]), later: Record<number, number[]> = { 10: [], 60: [], 360: [] }, watch: Record<string, number[]> = {}, dear: number[] = [], lever: number[] = [];
let wrong = 0, none = 0;
for (let s = 1; s <= N; s++) {
  const g = new Game(makeRng(s)); g.seed(Date.UTC(2026, 11, 28), 2 * HOUR); const u = g.addUser('買'), end = g.meta.now + days * DAY;
  while (g.meta.now < end) {
    g.advance(g.meta.now + 2 * HOUR * g.rng.uniform(), MINUTE);
    let t; try { t = pickTip(g, u.id); } catch { none++; continue; }
    const { c, ...tip } = t, dir = tip.move > 0 ? 1 : -1; g.meta.insider.push(tip);
    dear.push(tipPrice(g, 1e12));
    const from = g.price(c), start = new Map(g.active().filter((x) => x.kind === 'npc' && x.status === 'listed').map((x) => [x.id, x.lp])), seen = new Set<number>();
    const bets: { key: string; c: Company; dir: number; lp: number }[] = [];
    while (g.meta.now < tip.until) {
      g.advance(g.meta.now + STEP, STEP);
      for (const m of [1, 2, 4]) if (g.meta.now - tip.at >= m * MINUTE && !seen.has(m)) { seen.add(m); const [top] = [...start].map(([id, lp]) => ({ x: g.companies.get(id)!, d: g.companies.get(id)!.lp - lp })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)); bets.push({ key: `公告後 ${m} 分鐘，買動最多的那檔`, c: top!.x, dir: Math.sign(top!.d), lp: top!.x.lp }); }
    }
    const to = g.price(c), real = to / from - 1; if (dir * Math.log(to / from) < Math.abs(tip.move) - 1e-3) wrong++;
    move.push(dir * real); up.push(Number(dir > 0)); CASH.forEach((k, i) => gain[i]!.push(profit(g, c, from, to, dir, k)));
    lever.push(g.float(c) * LEVER.cap * (dir * (to - from) - LEVER.fee * (from + to)));
    for (const b of bets) (watch[b.key] ??= []).push(b.dir * Math.expm1(b.c.lp - b.lp));
    let past = 0; for (const m of [10, 60, 360]) { g.advance(g.meta.now + (m - past) * MINUTE, MINUTE); past = m; if (c.status === 'listed') later[m]!.push(dir * (g.price(c) / to - 1)); }
  }
}
console.log(`${N} 個世界各 ${days} 天，${move.length} 則情報（${INSIDER.move.map(pct).join('～')}），會漲的占 ${pct(mean(up))}，沒有消息可買 ${none} 次`);
console.log(`不準的：${wrong} 則\n實際動了：平均 ${pct(mean(move))}，中間 ${pct(at(move, 0.5))}，最大 ${pct(at(move, 1))}`);
console.log('— 不開槓桿，用這麼多現金，一次賺多少（扣掉手續費和大量交易費；沒扣情報費）—');
CASH.forEach((k, i) => console.log(`${k === Infinity ? '錢用不完' : wan(k)}｜平均 ${wan(mean(gain[i]!))}｜最多 ${wan(at(gain[i]!, 1))}`));
console.log(`情報費：最便宜 ${3000 * INSIDER.bet}，公司越大越貴，封頂平均 ${Math.round(mean(dear))}\n如果可以開槓桿，每個帳號一次平均多賺 ${wan(mean(lever))}，最多 ${wan(at(lever, 1))}；要放的押金最少只要 ${Math.round(mean(lever) / mean(move) / Math.max(...LEVER.times))}（所以現在擋掉）`);
console.log('— 沒買的人跟著猜，到時間平均賺幾成（還沒扣至少 0.6% 的手續費）—');
for (const [k, v] of Object.entries(watch)) console.log(`${k}｜${pct(mean(v))}`);
console.log('— 時間到之後，股價繼續往同方向走多少 —');
for (const [k, v] of Object.entries(later)) console.log(`${k} 分鐘後｜${pct(mean(v))}`);
