// 多空力道的檢查：一群人（或一個人開很多帳號）輪流買賣、做多做空、故意讓自己人強制平倉，能不能從系統印出錢。改 FORCE、LEVER、SHORT 或手續費後要跑。
// 用法：node scripts/force.ts [起點數] [每個起點改幾次]。預設約一分鐘。
// 做法：公司價值固定不動，只剩力道會推股價，所以這群人賺到的都是系統多給的。用真正的買賣流程，讓電腦一直改打法，找最賺的一種。
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { DAY, FORCE, HOUR, LEVER, SHORT, decay, pushMean, pushOf } from '../shared/economy.ts';
import { Game, makeRng, type Company } from '../server/game.ts';
import { closeLever, leverStep, openLever } from '../server/lever.ts';
import { coverShort, openShort } from '../server/short.ts';

/** 錢：幾個人、各有多少；step：誰、做什麼、多大（占流通股幾成）、倍數、做完等幾分鐘。 */
interface Step { who: number; act: number; size: number; times: number; wait: number }
interface Plan { money: number[]; steps: Step[] }
const base = new Game(makeRng(7)); base.seed(Date.UTC(2026, 11, 28), 2 * HOUR);
const target = base.active().filter((c) => c.kind === 'npc').sort((a, b) => base.float(b) * base.price(b) - base.float(a) * base.price(a))[0]!;
const size = target.shares * base.price(target);

function play(plan: Plan, log?: string[]) {
  const g = new Game(makeRng(1)), c: Company = { ...structuredClone(target), bulls: 0, bears: 0, whim: 0, hype: 0, lendAt: 0 };
  g.meta.now = base.meta.now; g.companies.set(c.id, c);
  const team = plan.money.map((m, i) => { const u = g.addUser(`帳號${i}`); u.aid = 0; u.cash = Math.round(m * size); return u; }), start = team.reduce((n, u) => n + u.cash, 0);
  Object.assign(g.meta, { tips: [], drifts: [], pulse: {}, hot: [], crises: [], ads: [], mega: null });
  const pass = (ms: number) => { for (let t = 0; t < ms; t += 5 * 60_000) { const dt = Math.min(5 * 60_000, ms - t), k = decay(FORCE.halfH, dt); g.meta.now += dt; c.bulls *= k; c.bears *= k; leverStep(g); } };
  const run = (name: string, fn: () => unknown) => { try { fn(); log?.push(`${name}，股價 ${g.price(c).toFixed(2)}`); return true; } catch { return false; } };
  const flat = (u: (typeof team)[number]) => {
    if (u.levers[c.id]) run(`${u.name} 平倉`, () => closeLever(g, u.id, c.id));
    const s = u.shorts[c.id]; if (s) run(`${u.name} 回補`, () => coverShort(g, u.id, c.id, s.qty));
    const h = g.holding(u.id, c.id).qty; if (h) run(`${u.name} 賣股`, () => g.trade(u.id, c.id, 'sell', h));
  };
  for (const s of plan.steps) {
    const u = team[s.who % team.length]!, qty = Math.max(1, Math.floor(s.size * g.float(c)));
    if (s.act < 2) { const m = Math.floor((qty * g.price(c)) / s.times); run(`${u.name} ${s.act ? '做空' : '做多'} ${(s.size * 100).toFixed(0)}%・${s.times} 倍`, () => openLever(g, u.id, c.id, { dir: s.act ? -1 : 1, times: s.times, margin: Math.min(m, Math.floor(u.cash)), seen: g.price(c) })); }
    else if (s.act === 2) run(`${u.name} 買股 ${(s.size * 100).toFixed(0)}%`, () => g.trade(u.id, c.id, 'buy', qty));
    else if (s.act === 3) run(`${u.name} 借券做空 ${(s.size * 100).toFixed(0)}%`, () => openShort(g, u.id, c.id, qty));
    else flat(u);
    pass(s.wait * 60_000);
  }
  for (const u of team) flat(u);
  return (team.reduce((n, u) => n + u.cash, 0) - start) / size; // 欠款留在被丟掉的帳號上，不扣：這就是系統賠掉的
}

const rng = makeRng(isMainThread ? 1 : (workerData as { seed: number }).seed), any = (n: number) => Math.floor(rng.uniform() * n);
const newStep = (): Step => ({ who: any(6), act: any(5), size: rng.uniform() < 0.7 ? 0.2 * rng.uniform() : 9 ** rng.uniform() - 1 + 0.01, times: LEVER.times[any(LEVER.times.length)]!, wait: rng.uniform() < 0.6 ? 0 : 240 * rng.uniform() });
// 以前找到過的破口，每次都從這裡開始改幾次：大戶推高、小號在最高點開滿、大戶先走，小號的強制平倉由系統買單
const KNOWN: Plan[] = [
  { money: [0.043, 0.0037, 0.00057, 0.2113, 0.0158, 0.00853], steps: [{ who: 3, act: 0, size: 0.79, times: 50, wait: 0 }, { who: 5, act: 0, size: 0.125, times: 50, wait: 0 }] },
  { money: [0.05, 0.0066, 112.4, 0.0018, 0.0025, 0.0169], steps: [{ who: 2, act: 0, size: 0.4, times: 5, wait: 0 }, { who: 4, act: 0, size: 0.05, times: 100, wait: 0 }] },
];
/** 一個錢用不完的大戶，加上一到五個差不多大的帳號各自開到快滿，有人看漲有人看跌。 */
function squeeze(): Plan {
  const m = 10 ** (-3 + 4 * rng.uniform()), k = 1 + any(5), money = [3, ...Array.from({ length: 5 }, () => m * (0.7 + 0.6 * rng.uniform()))], big: Step = { who: 0, act: any(2), size: 0.05 + 6 * rng.uniform() ** 3, times: 5, wait: 0 };
  const rest = Array.from({ length: k }, (_, i): Step => ({ who: i + 1, act: any(4) ? 0 : 1, size: (money[i + 1]! * target.shares * (any(2) ? LEVER.wide * 0.97 : LEVER.wide + (LEVER.book - LEVER.wide) * 0.97 * rng.uniform())) / base.float(target), times: [20, 50, 100][any(3)]!, wait: 0 }));
  return { money, steps: any(2) ? [big, ...rest] : [...rest, big] };
}
const newPlan = (): Plan => ({ money: Array.from({ length: 6 }, () => 10 ** (-3 + 3.3 * rng.uniform())), steps: Array.from({ length: 3 + any(8) }, newStep) });
function change(p: Plan): Plan {
  const q = structuredClone(p), k = any(6), i = any(q.steps.length);
  if (k === 0) q.money[any(q.money.length)]! *= Math.exp(rng.normal() * 0.5);
  else if (k === 1) q.steps.splice(i, 0, newStep());
  else if (k === 2 && q.steps.length > 2) q.steps.splice(i, 1);
  else if (k === 3) q.steps[i]!.size = Math.min(99, Math.max(0.001, q.steps[i]!.size * Math.exp(rng.normal() * 0.4)));
  else if (k === 4) q.steps[i]!.wait = rng.uniform() < 0.5 ? 0 : 240 * rng.uniform();
  else q.steps[i] = { ...newStep(), size: q.steps[i]!.size };
  return q;
}

if (!isMainThread) {
  const { starts, tries } = workerData as { starts: number; tries: number };
  let best = { v: -Infinity, p: newPlan() };
  for (let s = 0; s < starts; s++) {
    let p = s % 3 === 1 ? newPlan() : s % 3 === 2 ? Array.from({ length: 400 }, squeeze).map((q) => ({ q, v: play(q) })).sort((a, b) => b.v - a.v)[0]!.q : structuredClone(KNOWN[(s / 3) % KNOWN.length]!), v = play(p);
    for (let t = 0; t < tries; t++) { const q = change(p), w = play(q); if (w > v || rng.uniform() < Math.exp((w - v) / (0.002 * (1 - t / tries) + 1e-9))) { p = q; v = w; } if (v > best.v && p.steps.length) best = { v, p }; }
  }
  parentPort!.postMessage(best);
} else {
  const starts = Number(process.argv[2] ?? 24), tries = Number(process.argv[3] ?? 1500), cores = Math.min(starts, availableParallelism()), all: { v: number; p: Plan }[] = [];
  await Promise.all(Array.from({ length: cores }, (_, i) => new Promise<void>((done, fail) => new Worker(new URL(import.meta.url), { workerData: { seed: 11 + i, starts: Math.ceil(starts / cores), tries } }).on('message', (m) => { all.push(m); done(); }).on('error', fail))));
  const top = all.sort((a, b) => b.v - a.v)[0]!, log: string[] = []; play(top.p, log);
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  console.log(`用 ${target.name}（流通市值 ${Math.round(size / 1e4)} 萬）試了 ${starts * tries} 種打法，全部平掉後最多賺：${Math.round(top.v * size)}（流通市值的 ${(top.v * 100).toFixed(3)}%）`);
  if (top.v > 1e-5) console.log(`有破口！打法：\n${log.join('\n')}\n每個人的錢：${top.p.money.map((m) => Math.round(m * size)).join('、')}`);
  console.log('— 淨買進占流通股幾成時，股價被推高多少（賣出、做空是反過來）—');
  for (const x of [0.01, 0.05, 0.1, 0.2, 0.3, 0.4, 0.7]) console.log(`${pct(x)}｜推 ${pct(Math.expm1(pushOf(x)))}｜自己平均多付 ${pct(Math.expm1(pushMean(0, x)))}`);
  console.log(`每人上限：槓桿最多資產 ${LEVER.book} 倍、做空 ${pct(SHORT.cap)}；力道 ${FORCE.halfH} 小時散一半，一天後剩 ${pct(decay(FORCE.halfH, DAY))}`);
}
