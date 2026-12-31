// 內線情報的檢查：是不是每次都準、買的人和他的朋友一次能賺多少、公告後跟著猜會不會穩賺。改 server/insider.ts 的 INSIDER、CFG.offerTip 或股價起伏後要跑。
// 用法：node scripts/insider.ts [世界數] [天數]。預設約四十秒。
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { CFG, DAY, HOUR, LEVER, SHORT, execPrice } from '../shared/economy.ts';
import { Game, makeRng, type Company } from '../server/game.ts';
import { INSIDER, pickTip, tipPrice } from '../server/insider.ts';
import { closeLever, openLever } from '../server/lever.ts';
import { openShort } from '../server/short.ts';

const N = Number(process.argv[2] ?? 24), days = Number(process.argv[3] ?? 14), STEP = 5_000, MINUTE = 60_000, CASH = [30_000, 100_000, 300_000, 1_000_000, 5_000_000, Infinity];
const mean = (a: number[]) => a.reduce((n, x) => n + x, 0) / Math.max(1, a.length), at = (a: number[], k: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * k))] ?? 0, wan = (n: number) => `${(n / 1e4).toFixed(2)} 萬`, pct = (n: number) => `${(n * 100).toFixed(1)}%`;
/** 花 cash 照遊戲的手續費與大量交易費買（或做空），到時間一次出清賺多少；買多少股選最划算的。 */
function profit(g: Game, c: Company, from: number, to: number, dir: 1 | -1, cash: number) {
  const float = g.float(c), cap = Math.floor(Math.min(float * (dir > 0 ? CFG.holdCap : SHORT.cap), cash / from / 1.04));
  let best = 0;
  for (let k = 1; k <= 20; k++) { const qty = Math.floor((cap * k) / 20); if (!qty) continue; const a = execPrice(from, dir > 0 ? 'buy' : 'sell', qty, float, 0), b = execPrice(to, dir > 0 ? 'sell' : 'buy', qty, float, 0); best = Math.max(best, qty * (dir * (b - a) - CFG.fee * (a + b))); }
  return best;
}
const move: number[] = [], up: number[] = [], gain = CASH.map(() => [] as number[]), later: Record<number, number[]> = { 10: [], 60: [], 360: [] }, watch: Record<string, number[]> = {}, dear: number[] = [], lever: number[][] = [];
const FULL = 0.2; // 模擬裡「開滿」是流通股的幾成；真的規則沒有這個上限
// 多空力道：買情報的人開滿槓桿，其他人看到力道後跟著開，或跟他對做。每則情報輪流試一種
const CROWD: { name: string; same: number; against: number; plain: number }[] = [
  { name: '只有他一個人', same: 0, against: 0, plain: 0 }, { name: '1 個人跟著開滿', same: 1, against: 0, plain: 0 }, { name: '1 個人對做，開一半', same: 0, against: 0.5, plain: 0 },
  { name: '1 個人對做，開滿', same: 0, against: 1, plain: 0 }, { name: '2 個人對做，開滿', same: 0, against: 2, plain: 0 }, { name: '2 個人開滿、3 個人一般做空', same: 0, against: 2, plain: 3 }];
const crowd = CROWD.map(() => ({ price: [] as number[], base: [] as number[], me: [] as number[], fan: [] as number[], foe: [] as number[], stake: [] as number[], n: 0, tries: 0 }));
let wrong = 0, none = 0, turn = 0;
if (!isMainThread) {
  for (const s of (workerData as { seeds: number[] }).seeds) {
    const g = new Game(makeRng(s)); g.seed(Date.UTC(2026, 11, 28), 2 * HOUR); const u = g.addUser('買'), end = g.meta.now + days * DAY;
    while (g.meta.now < end) {
      g.advance(g.meta.now + 2 * HOUR * g.rng.uniform(), MINUTE);
      let t; try { t = pickTip(g, u.id); } catch { none++; continue; }
      const { c, ...tip } = t, dir = tip.move > 0 ? 1 : -1; g.meta.insider.push(tip);
      dear.push(tipPrice(g, 1e12));
      const from = g.price(c), start = new Map(g.active().filter((x) => x.kind === 'npc' && x.status === 'listed').map((x) => [x.id, x.lp])), seen = new Set<number>();
      const kind = turn++ % CROWD.length, plan = CROWD[kind]!, box = crowd[kind]!, team: { id: number; dir: 1 | -1; part: number; plain: boolean; who: 'me' | 'fan' | 'foe'; on: boolean; cash: number }[] = [];
      const join = (who: 'me' | 'fan' | 'foe', part: number, plain = false) => { const x = g.addUser(`人${turn}-${team.length}`); x.aid = 0; x.cash = 1e9; team.push({ id: x.id, dir: who === 'foe' ? (-dir as 1 | -1) : (dir as 1 | -1), part, plain, who, on: false, cash: 1e9 }); };
      join('me', 1); for (let i = 0; i < plan.same; i++) join('fan', 1); for (let i = 0; i < plan.against; i++) join('foe', Math.min(1, plan.against - i)); if (dir > 0) for (let i = 0; i < plan.plain; i++) join('foe', 1, true);
      const enter = (late: boolean) => { for (const m of team) if (!m.on && late === (m.who !== 'me')) try { const now = g.price(c), room = Math.floor(g.float(c) * (m.plain ? SHORT.cap : FULL) * m.part) - 1; if (m.plain) openShort(g, m.id, c.id, room); else openLever(g, m.id, c.id, { dir: m.dir, times: 10, margin: Math.floor((room * now) / 10), seen: now }); m.on = true; } catch { /* 現在不能開，下一步再試 */ } };
      box.tries++; enter(false);
      const bets: { key: string; c: Company; dir: number; lp: number }[] = [];
      while (g.meta.now < tip.until) {
        g.advance(g.meta.now + STEP, STEP);
        if (g.meta.now - tip.at >= 2 * STEP) enter(true);
        for (const m of [1, 2, 4]) if (g.meta.now - tip.at >= m * MINUTE && !seen.has(m)) { seen.add(m); const [top] = [...start].map(([id, lp]) => ({ x: g.companies.get(id)!, d: g.companies.get(id)!.lp - lp })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)); bets.push({ key: `公告後 ${m} 分鐘，買動最多的那檔`, c: top!.x, dir: Math.sign(top!.d), lp: top!.x.lp }); }
      }
      const shown = g.price(c); // 有人買賣時，畫面上的股價
      if (team.every((m) => m.on)) {
        box.n++; box.price.push(dir * (shown / from - 1)); box.base.push(dir * (g.plainPrice(c) / from - 1)); box.stake.push(g.float(c) * from);
        for (const m of team.filter((x) => !x.plain)) { closeLever(g, m.id, c.id); box[m.who].push(g.user(m.id).cash - m.cash); }
      }
      for (const m of team) { delete g.user(m.id).levers[c.id]; delete g.user(m.id).shorts[c.id]; } c.bulls = c.bears = 0; // 清乾淨，下面照沒有人買賣算
      const to = g.price(c), real = to / from - 1; if (dir * Math.log(to / from) < Math.abs(tip.move) - 1e-3) wrong++;
      move.push(dir * real); up.push(Number(dir > 0)); CASH.forEach((k, i) => gain[i]!.push(profit(g, c, from, to, dir, k)));
      lever.push(LEVER.times.map((n) => (Math.min(n / LEVER.part, LEVER.book)) * (dir * (to / from - 1) - LEVER.fee * (1 + to / from)))); // 押金放滿，賺的是資產的幾倍；沒算途中先被強制平倉、自己推動股價
      for (const b of bets) (watch[b.key] ??= []).push(b.dir * Math.expm1(b.c.lp - b.lp));
      let past = 0; for (const m of [10, 60, 360]) { g.advance(g.meta.now + (m - past) * MINUTE, MINUTE); past = m; if (c.status === 'listed') later[m]!.push(dir * (g.price(c) / to - 1)); }
    }
  }
  parentPort!.postMessage({ move, up, gain, later, watch, dear, lever, crowd, wrong, none });
} else {
  const cores = Math.min(N, availableParallelism()), join = (to: any, from: any) => { for (const k of Object.keys(from)) if (Array.isArray(from[k])) (to[k] ??= []).push(...from[k]); else if (typeof from[k] === 'number') to[k] += from[k]; else join((to[k] ??= {}), from[k]); };
  await Promise.all(Array.from({ length: cores }, (_, i) => new Promise<void>((done, fail) => new Worker(new URL(import.meta.url), { argv: process.argv.slice(2), workerData: { seeds: Array.from({ length: N }, (_, s) => s + 1).filter((s) => s % cores === i) } })
    .on('message', (m) => { m.crowd.forEach((x: object, k: number) => join(crowd[k], x)); m.gain.forEach((x: number[], k: number) => gain[k]!.push(...x)); for (const [k, v] of Object.entries({ move, up, dear, lever })) v.push(...m[k]); join(later, m.later); join(watch, m.watch); wrong += m.wrong; none += m.none; done(); }).on('error', fail))));
  console.log(`${N} 個世界各 ${days} 天，${move.length} 則情報（${INSIDER.move.map(pct).join('～')}），會漲的占 ${pct(mean(up))}，沒有消息可買 ${none} 次`);
  console.log(`不準的：${wrong} 則\n實際動了：平均 ${pct(mean(move))}，中間 ${pct(at(move, 0.5))}，最大 ${pct(at(move, 1))}`);
  console.log('— 不開槓桿，用這麼多現金，一次賺多少（扣掉手續費和大量交易費；沒扣情報費）—');
  CASH.forEach((k, i) => console.log(`${k === Infinity ? '錢用不完' : wan(k)}｜平均 ${wan(mean(gain[i]!))}｜最多 ${wan(at(gain[i]!, 1))}`));
  console.log(`情報費：最便宜 ${3000 * INSIDER.bet}，公司越大越貴，封頂平均 ${Math.round(mean(dear))}\n開槓桿、押金放滿，一次平均賺資產的：${LEVER.times.map((n, i) => `${n} 倍 ${pct(mean(lever.map((x) => x[i]!)))}`).join('、')}`);
  console.log('— 沒買的人跟著猜，到時間平均賺幾成（還沒扣至少 0.6% 的手續費）—');
  for (const [k, v] of Object.entries(watch)) console.log(`${k}｜${pct(mean(v))}`);
  console.log('— 時間到之後，股價繼續往同方向走多少 —');
  for (const [k, v] of Object.entries(later)) console.log(`${k} 分鐘後｜${pct(mean(v))}`);
  console.log(`— 多空力道：買情報的人開滿槓桿（流通股的 ${pct(FULL)}），其他人 10 秒後才進場，時間到全部平倉（流通市值平均 ${wan(mean(crowd.flatMap((x) => x.stake)))}）—\n情況｜情報原本會動｜畫面上實際動｜他賺｜跟的人賺｜對做的人每人賺｜大家都開得成的比例`);
  CROWD.forEach(({ name }, i) => { const x = crowd[i]!; console.log(`${name}｜${pct(mean(x.base))}｜${pct(mean(x.price))}｜${wan(mean(x.me))}｜${x.fan.length ? wan(mean(x.fan)) : '-'}｜${x.foe.length ? wan(mean(x.foe)) : '-'}｜${pct(x.n / x.tries)}`); });
}
