// 黑天鵝與牛市的檢查：看到快報就買會不會變成穩賺、長期下來股市會不會被推高或壓低。改 server/waves.ts 的 WAVE 後要跑。
// 用法：node scripts/waves.ts [世界數] [長期天數]
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { DAY, HOUR } from '../shared/economy.ts';
import { Game, makeRng } from '../server/game.ts';
import { spawnBull, spawnSwan } from '../server/waves.ts';

const HOLD = [1, 6, 24, 72], KINDS = ['平常', '黑天鵝', '牛市'] as const, COST = 0.006; // 買賣手續費合計
type Row = Record<string, number[]>;
const add = (o: Row, k: string, x: number) => void (o[k] ??= []).push(x);

function world(seed: number) {
  const g = new Game(makeRng(seed));
  g.seed(Date.UTC(2026, 11, 28), 2 * HOUR);
  g.meta.nextCrisis = Infinity;
  return g;
}
const stocks = (g: Game) => g.active().filter((c) => c.status === 'listed');
/** 快報一出來就平均買進每一檔，抱一段時間。 */
function chase(out: Row, seed: number, kind: (typeof KINDS)[number]) {
  const g = world(seed), u = g.addUser('甲'), { meta } = g;
  meta.nextMega = meta.nextSwan = meta.nextBull = Infinity;
  const from = stocks(g).map((c) => g.price(c)), r = kind === '黑天鵝' ? spawnSwan(g) : kind === '牛市' ? spawnBull(g) : null;
  meta.nextSwan = meta.nextBull = Infinity;
  if (r) { g.advance(r.end); const to = stocks(g).map((c, i) => g.price(c) / from[i]! - 1); add(out, `${kind}全體`, to.reduce((n, x) => n + x, 0) / to.length); for (const x of to) add(out, `${kind}單檔`, x); }
  u.cash = 0;
  for (const c of stocks(g)) g.setHolding(u.id, c.id, Math.round(1e6 / g.price(c)), 1e6);
  const t = meta.now, worth = g.networth(u.id);
  let over = 0;
  for (const h of HOLD) {
    for (let k = t + (over || 0) * HOUR; k < t + h * HOUR; k += HOUR) { const was = meta.bull; g.advance(Math.min(t + h * HOUR, k + HOUR), 2 * 60_000); if (was && !meta.bull) add(out, '牛市幾小時', (meta.now - t) / HOUR); meta.nextSwan = meta.nextBull = Infinity; }
    over = h;
    add(out, `${kind}${h}`, g.networth(u.id) / worth - 1);
  }
}
/** 放著不管好幾週，比較有沒有黑天鵝與牛市的大盤。 */
function long(out: Row, seed: number, days: number) {
  for (const on of [true, false]) {
    const g = world(seed), { meta } = g, t = meta.now;
    if (!on) meta.nextSwan = meta.nextBull = Infinity;
    let swans = 0, bulls = 0;
    g.onEvent = (e) => { if (/^黑天鵝/.test(e.text)) swans++; if (/^牛市・/.test(e.text)) bulls++; };
    for (let d = 1; d <= days; d++) { g.advance(t + d * DAY, 5 * 60_000); if (on) { const all = stocks(g); add(out, '推高或壓低', all.reduce((n, c) => n + c.tide, 0) / all.length); } }
    add(out, on ? '大盤' : '大盤（沒有這兩種）', meta.index.v / 10_000);
    if (on) { add(out, '黑天鵝次數', swans); add(out, '牛市次數', bulls); }
  }
}

if (!isMainThread) {
  const { from, to, days } = workerData as { from: number; to: number; days: number }, out: Row = {};
  for (let s = from; s < to; s++) { for (const k of KINDS) chase(out, s + 1, k); if (s % 4 === 0) long(out, s + 1, days); }
  parentPort!.postMessage(out);
} else {
  const N = Number(process.argv[2] ?? 240), days = Number(process.argv[3] ?? 28), n = availableParallelism(), all: Row = {};
  await Promise.all(Array.from({ length: n }, (_, i) => new Promise<void>((done, fail) => new Worker(new URL(import.meta.url), { workerData: { from: Math.floor((N * i) / n), to: Math.floor((N * (i + 1)) / n), days } })
    .on('message', (o: Row) => { for (const [k, v] of Object.entries(o)) (all[k] ??= []).push(...v); done(); }).on('error', fail))));
  const mean = (k: string) => all[k]!.reduce((a, b) => a + b, 0) / all[k]!.length, at = (k: string, q: number) => [...all[k]!].sort((a, b) => a - b)[Math.floor((all[k]!.length - 1) * q)]!, pct = (x: number) => `${(x * 100).toFixed(1)}%`.padStart(7), err = (k: string) => Math.sqrt(all[k]!.reduce((s, x) => s + (x - mean(k)) ** 2, 0)) / all[k]!.length;
  for (const k of ['黑天鵝', '牛市']) console.log(`${k}發快報時：全體平均 ${pct(mean(`${k}全體`))}（${pct(at(`${k}全體`, 0))}～${pct(at(`${k}全體`, 1))}），單檔 ${pct(at(`${k}單檔`, 0.01))}～${pct(at(`${k}單檔`, 0.99))}`);
  console.log(`牛市再漲多久（72 小時內結束的）：中位數 ${at('牛市幾小時', 0.5).toFixed(0)} 小時，${at('牛市幾小時', 0.1).toFixed(0)}～${at('牛市幾小時', 0.9).toFixed(0)}`);
  console.log('\n看到快報就買全部股票：平均報酬（比平常買多多少 ± 誤差）、扣手續費後賺錢的比例');
  for (const h of HOLD) console.log(`抱 ${String(h).padStart(2)} 小時  `, KINDS.map((k) => `${k} ${pct(mean(k + h))}${k === '平常' ? '' : `（${pct(mean(k + h) - mean(`平常${h}`))} ±${pct(err(k + h) * 2)}）`} 賺 ${Math.round((all[k + h]!.filter((x) => x > COST).length / all[k + h]!.length) * 100)}%`).join('｜'));
  console.log(`\n${days} 天：黑天鵝 ${mean('黑天鵝次數').toFixed(1)} 次、牛市 ${mean('牛市次數').toFixed(1)} 次；股價平均被推高或壓低 ${pct(mean('推高或壓低'))}；大盤 ×${mean('大盤').toFixed(2)}，沒有這兩種時 ×${mean('大盤（沒有這兩種）').toFixed(2)}`);
}
