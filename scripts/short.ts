// 做空的檢查：各種「看到什麼就做空」的打法，會不會變成穩賺。改 shared/economy.ts 的 SHORT、飆漲、危機、大事件後要跑。
// 用法：node scripts/short.ts [世界數] [天數]
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { DAY, HOUR } from '../shared/economy.ts';
import { Game, makeRng, type Company, type GameEvent } from '../server/game.ts';
import { coverShort, needShort, openShort } from '../server/short.ts';

const MINUTE = 60_000, SIZE = 1_000, HOLD = [1, 6, 24, 72];
type Row = Record<string, number[]>;

function world(out: Row, seed: number, days: number) {
  const g = new Game(makeRng(seed)), end = Date.UTC(2026, 11, 28) + days * DAY, bots = new Map<string, number>(), due: { t: number; uid: number; cid: number }[] = [];
  g.seed(Date.UTC(2026, 11, 28), 2 * HOUR);
  const listed = () => g.active().filter((c) => c.status === 'listed'), free = (uid: number, c: Company) => { try { needShort(g, g.user(uid), c); return true; } catch { return false; } };
  /** 每種打法、每種抱法各用一個人，走真正的做空流程；借不到就算了。 */
  const go = (name: string, c: Company, holds = HOLD) => {
    for (const h of holds) {
      const key = `${name}|${h}`;
      if (!bots.has(key)) { const u = g.addUser(`${bots.size}`); u.taught = true; bots.set(key, u.id); }
      const uid = bots.get(key)!, u = g.user(uid);
      if (u.shorts[c.id]) continue;
      u.cash = 1e12;
      if (!free(uid, c)) { (out[`${key}|擋`] ??= []).push(1); continue; }
      openShort(g, uid, c.id, Math.max(1, Math.round(SIZE / g.price(c))));
      due.push({ t: g.meta.now + h * HOUR, uid, cid: c.id });
    }
  };
  const wait: { name: string; c: Company; until: number }[] = [], news: GameEvent[] = [], past = new Map<number, number[]>(), watch = g.addUser('看');
  g.onEvent = (e) => void news.push(e);
  let n = 0;
  while (g.meta.now < end) {
    g.advance(g.meta.now + MINUTE);
    n++;
    for (const e of news.splice(0)) {
      const c = e.companyId ? g.companies.get(e.companyId) : null, on = c?.status === 'listed' ? c : null;
      if (on && e.kind === 'mega' && e.text.startsWith('大事件預告')) go(g.meta.mega && g.meta.mega.odds > 0.5 ? '大事件預告，漲的機率高' : '大事件預告，漲的機率五成以下', on, [0.6]);
      if (on && (e.kind === 'surge' || e.kind === 'crisis')) { const name = e.kind === 'surge' ? '飆漲快報' : e.tone === 'down' ? '危機快報' : '危機獲救'; go(name, on); wait.push({ name: `${name}，一借得到就空`, c: on, until: g.meta.now + 2 * DAY }); }
      if (on && e.kind === 'company') go(e.tone === 'down' ? '公司壞消息' : '公司好消息', on);
      if (e.kind === 'industry' && e.tone === 'down') for (const x of listed()) if (x.industry === e.industry) go('產業壞消息', x);
      if (e.kind === 'rumor' && !on) for (const x of listed()) go('黑天鵝凶兆', x, [1.5]);
      if (e.kind === 'swan' && e.text.startsWith('黑天鵝')) for (const x of listed()) go('黑天鵝快報', x);
      if (e.kind === 'bull' && e.text.startsWith('牛市・')) for (const x of listed()) go('牛市快報', x);
    }
    for (const w of [...wait]) if (w.until < g.meta.now || w.c.status !== 'listed') wait.splice(wait.indexOf(w), 1); else if (free(watch.id, w.c)) { go(w.name, w.c); wait.splice(wait.indexOf(w), 1); }
    for (const c of listed()) {
      const p = past.get(c.id) ?? [], now = g.price(c); p.push(now); if (p.length > 11) p.shift(); past.set(c.id, p);
      if (now / p[0]! > 1.05) go('十分鐘內漲 5%', c);
      if (now / p[0]! < 0.95) go('十分鐘內跌 5%', c);
      if (n % 60 === 0 && g.calmPrice(c) / g.calmAverage(c) > 1.06) go('比均價高 6% 以上', c);
      if (n % (12 * 60) === 0) go('平常隨便挑', c);
    }
    for (const d of [...due]) if (d.t <= g.meta.now) { due.splice(due.indexOf(d), 1); const s = g.user(d.uid).shorts[d.cid]; if (s) coverShort(g, d.uid, d.cid, s.qty); }
  }
  const name = new Map([...bots].map(([k, id]) => [id, k]));
  for (const r of g.dirty.ledger) if (r.kind === 'cover') { const k = name.get(r.userId)!; (out[k] ??= []).push((r.amount - r.cost!) / r.cost!); if (r.short!.end !== 'self') (out[`${k}|${r.short!.end}`] ??= []).push(1); if (r.amount < 0) throw new Error('賠超過押金'); }
}

if (!isMainThread) {
  const { from, to, days } = workerData as { from: number; to: number; days: number }, out: Row = {};
  for (let s = from; s < to; s++) world(out, s + 1, days);
  parentPort!.postMessage(out);
} else {
  const N = Number(process.argv[2] ?? 32), days = Number(process.argv[3] ?? 28), n = availableParallelism(), all: Row = {};
  await Promise.all(Array.from({ length: n }, (_, i) => new Promise<void>((done, fail) => new Worker(new URL(import.meta.url), { workerData: { from: Math.floor((N * i) / n), to: Math.floor((N * (i + 1)) / n), days } })
    .on('message', (o: Row) => { for (const [k, v] of Object.entries(o)) all[k] = [...(all[k] ?? []), ...v]; done(); }).on('error', fail))));
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`.padStart(7);
  console.log(`${N} 個世界各 ${days} 天，報酬占押金，已扣手續費、借股費用與分紅；買很少股，沒有大量交易費\n打法｜抱幾小時｜平均（±誤差）｜賺錢的比例｜每個世界幾次｜借不到｜自動回補｜倒閉`);
  for (const k of Object.keys(all).filter((k) => k.split('|').length === 2 || !all[k.split('|').slice(0, 2).join('|')]).sort()) {
    const [name, h, tag] = k.split('|'), v = all[k]!;
    if (tag) { if (tag === '擋') console.log(`${name}｜${h}｜全部借不到（${v.length} 次）`); continue; }
    const m = v.reduce((a, b) => a + b, 0) / v.length, se = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0)) / v.length;
    console.log(`${name}｜${h}｜${pct(m)}（±${pct(se * 2).trim()}）｜${Math.round((v.filter((x) => x > 0).length / v.length) * 100)}%｜${(v.length / N).toFixed(1)}｜${all[`${k}|擋`]?.length ?? 0}｜${all[`${k}|auto`]?.length ?? 0}｜${all[`${k}|bust`]?.length ?? 0}`);
  }
}
