// 槓桿的檢查：各種「看到什麼就開槓桿」的打法，會不會變成穩賺。改 shared/economy.ts 的 LEVER、飆漲、黑天鵝、大事件、分紅或股價起伏後要跑。
// 用法：node scripts/lever.ts [世界數] [天數] [只看這種打法]。預設約一分鐘；要下結論請跑 12 14（約四分鐘）。
// 每次看到訊號，就用真正的規則（needLever）問能不能開，再同時試多空、各種倍數、抱多久。股價五秒走一步：步子太大，100 倍會賠得比實際少。
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { DAY, HOUR, INDUSTRIES, LEVER, leverWorth, type Lever } from '../shared/economy.ts';
import { Game, GameError, makeRng, type Company, type GameEvent } from '../server/game.ts';
import { leverMost, needLever } from '../server/lever.ts';

const LOSE = 1 - LEVER.lose * LEVER.part; // 押金放到最多時，賠到這裡就強制平倉（個人資產是押金的 3 倍）
const STEP = 5_000, MINUTE = 60_000, TIMES = [5, 20, 50, 100], HOLD = [5, 60, 360].map((m) => m * MINUTE), GAP = HOUR;
const WATCH: [minutes: number, move: number][] = [[1, 0.008], [1, 0.015], [1, 0.0225], [3, 0.012], [3, 0.025], [3, 0.0375], [10, 0.02], [10, 0.04], [10, 0.06]], TIDE = [0.003, 0.009, 0.0135];
if (process.env.L) Object.assign(LEVER, JSON.parse(process.env.L, (_, x) => (x === 'Infinity' ? Infinity : x))); // 試別的數值，例如 L='{"loudMs":7200000}'
type Sum = [n: number, sum: number, square: number, wins: number];
type Out = Record<string, Sum>;
interface Bet { key: string; cid: number; l: Pick<Lever, 'dir' | 'qty' | 'margin' | 'entry' | 'paid'>; times: number; open: number; held: number }

function world(out: Out, seed: number, days: number) {
  const g = new Game(makeRng(seed)), t0 = Date.UTC(2026, 11, 28), end = t0 + days * DAY, news: GameEvent[] = [], late: { name: string; c: Company; dir: 1 | -1; t: number }[] = [], last = new Map<string, number>(), past = new Map<number, number[]>();
  g.seed(t0, 2 * HOUR);
  const me = g.addUser('看'), index: number[] = [];
  g.onEvent = (e) => void news.push(e);
  let bets: Bet[] = [], tick = 0;
  const add = (key: string, v: number) => { const a = (out[key] ??= [0, 0, 0, 0]); a[0]++; a[1] += v; a[2] += v * v; a[3] += Number(v > 0); };
  const go = (name: string, c: Company | null | undefined) => {
    const id = `${name}:${c?.id}`, { now } = g.meta;
    if (c?.kind !== 'npc' || c.status !== 'listed' || (last.get(id) ?? 0) > now - GAP) return;
    last.set(id, now);
    const can = ([1, -1] as const).filter((dir) => { try { needLever(g, me, c, dir); return true; } catch (e) { if (e instanceof GameError) return false; throw e; } });
    if (!can.length) return add(`${name}|不能開`, 0);
    const entry = g.price(c), most = leverMost(g, c);
    for (const dir of can) for (const times of TIMES) if (times <= most) bets.push({ key: `${name}|${dir > 0 ? '多' : '空'}|${times}`, cid: c.id, times, open: now, held: 0, l: { dir, margin: 1, qty: times / entry, entry, paid: times * LEVER.fee } });
  };
  while (g.meta.now < end) {
    g.advance(g.meta.now + STEP, STEP); tick++;
    const { now } = g.meta, listed = g.active().filter((c) => c.kind === 'npc' && c.status === 'listed'), price = new Map(listed.map((c) => [c.id, g.price(c)]));
    index.unshift(g.meta.index.v); index.length = Math.min(index.length, 121);
    for (const c of listed) { const p = past.get(c.id) ?? []; p.unshift(price.get(c.id)!); p.length = Math.min(p.length, 121); past.set(c.id, p); }
    bets = bets.filter((b) => {
      const p = price.get(b.cid) ?? 0;
      b.l.paid += (b.l.qty * p * LEVER.daily * STEP) / DAY;
      const v = leverWorth(b.l, p), over = v <= LOSE || !price.has(b.cid);
      while (b.held < HOLD.length && (over || now - b.open >= HOLD[b.held]!)) add(`${b.key}|${HOLD[b.held++]! / MINUTE}`, v - 1);
      return b.held < HOLD.length;
    });
    for (const w of late.splice(0)) { // 大消息：一直試到能順著開
      if (now - w.t > 9 * HOUR || w.c.status !== 'listed') continue;
      try { needLever(g, me, w.c, w.dir); last.delete(`${w.name}:${w.c.id}`); go(w.name, w.c); } catch { late.push(w); }
    }
    for (const e of news.splice(0)) {
      for (const i of e.impact ?? []) {
        const k = /(獲利|營收)約 ([+−])([\d.]+)%/.exec(i.text), size = Number(k?.[3]), dir = k?.[2] === '+' ? 1 : -1;
        if (k && size >= 4) for (const x of listed) if (k[1] === '獲利' ? x.id === e.companyId : i.text.startsWith(INDUSTRIES[x.industry].name)) late.push({ name: `寫著${dir > 0 ? '好' : '壞'}消息 ${size >= 12 ? '12% 以上' : size >= 8 ? '8～12%' : '4～8%'}`, c: x, dir, t: now });
      }
      const c = e.companyId ? g.companies.get(e.companyId) : null, name = `快報 ${e.kind} ${e.tone === 'up' ? '好' : '壞'}`;
      if (c) go(name, c); else if (['rumor', 'swan', 'bull'].includes(e.kind)) for (const x of listed) go(name, x); else if (e.kind === 'industry') for (const x of listed) if (x.industry === e.industry) go(name, x);
    }
    if (tick % 6 === 0) for (const c of listed) {
      const p = past.get(c.id)!, big = index.length > 60 ? Math.log(index[0]! / index[60]!) : 0;
      for (const [m, x] of WATCH) if (p.length > m * 12) { const r = Math.log(p[0]! / p[m * 12]!); if (Math.abs(r) > x) go(`${m} 分鐘內${r > 0 ? "漲" : "跌"} ${(x * 100).toFixed(2)}%`, c); }
      for (const x of TIDE) if (Math.abs(big) > x) go(`大盤 5 分鐘${big > 0 ? '漲' : '跌'} ${(x * 100).toFixed(1)}%`, c);
    }
    if (tick % 2160 === 0) for (const c of listed) {
      go('隨便挑', c);
      if (Math.abs(c.lp - c.mean) > 0.12) go(`比均價${c.lp > c.mean ? '高' : '低'} 12%`, c);
      if (g.meta.bull && now > g.meta.bull.from) go('牛市中', c);
      if (g.meta.shock) go('黑天鵝後等反轉', c);
    }
  }
}

if (!isMainThread) {
  const { seeds, days } = workerData as { seeds: number[]; days: number }, out: Out = {};
  for (const s of seeds) world(out, s, days);
  parentPort!.postMessage(out);
} else {
  const N = Number(process.argv[2] ?? 4), days = Number(process.argv[3] ?? 7), only = process.argv[4] ?? '', cores = Math.min(N, availableParallelism()), all: Out = {};
  await Promise.all(Array.from({ length: cores }, (_, i) => new Promise<void>((done, fail) => new Worker(new URL(import.meta.url), { workerData: { days, seeds: Array.from({ length: N }, (_, s) => s + 1).filter((s) => s % cores === i) } })
    .on('message', (o: Out) => { for (const [k, v] of Object.entries(o)) { const a = (all[k] ??= [0, 0, 0, 0]); v.forEach((x, j) => (a[j]! += x)); } done(); }).on('error', fail))));
  const rows = Object.entries(all).filter(([k]) => k.includes(only) && !k.endsWith('不能開')).map(([k, [n, s, q, w]]) => { const m = s / n; return { k, n, m, err: 2 * Math.sqrt(Math.max(0, q / n - m * m) / n), win: w / n }; }).sort((a, b) => b.m - b.err - (a.m - a.err));
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  console.log(`${N} 個世界各 ${days} 天，賺賠占押金，已扣手續費與利息。照「扣掉誤差後還賺多少」排，正的就要小心；同一時間的單子會一起漲跌，實際誤差比寫的大。\n打法｜方向｜倍數｜最多抱幾分鐘｜平均（±誤差）｜賺錢的比例｜次數`);
  for (const r of rows.filter((r) => r.n >= 30).slice(0, 25)) console.log(`${r.k}｜${pct(r.m)}（±${pct(r.err)}）｜${Math.round(r.win * 100)}%｜${r.n}`);
  console.log('— 隨便挑一檔 —');
  for (const r of rows.filter((r) => r.k.startsWith('隨便挑')).sort((a, b) => a.k.localeCompare(b.k, 'zh-TW', { numeric: true }))) console.log(`${r.k}｜${pct(r.m)}（±${pct(r.err)}）｜${Math.round(r.win * 100)}%｜${r.n}`);
  console.log('— 不能開的次數 —');
  for (const [k, v] of Object.entries(all).filter(([k]) => k.endsWith('不能開'))) console.log(`${k}｜${v[0]}`);
}
