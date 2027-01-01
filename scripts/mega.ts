// 大事件的檢查：機率公開之後，照高機率買、賭大幅度、做空、開滿槓桿、兩個帳號多空對開，會不會變成穩賺。改 MEGA、LEVER、SHORT 或手續費後要跑。
// 用法：node scripts/mega.ts。約半分鐘。
// 做法：同一個時刻分別走「漲」和「跌」兩種結果，用真正的買賣流程算賺賠，再照機率平均。不是抽樣，所以沒有誤差；公司平常的起伏跟大事件無關，先停住。
import { HOUR, LEVER, MEGA, megaOdds, megaPitch, type MegaOdds } from '../shared/economy.ts';
import { Game, makeRng, type Company, type User } from '../server/game.ts';
import { closeLever, leverStep, openLever } from '../server/lever.ts';
import { settleMega } from '../server/mega.ts';
import { coverShort, openShort } from '../server/short.ts';

const CASH = 20_000, LEAD = MEGA.leadMs / HOUR;
const base = new Game(makeRng(7)); base.seed(Date.UTC(2026, 11, 28), 2 * HOUR);
const target = base.active().filter((c) => c.kind === 'npc').sort((a, b) => base.float(b) * base.price(b) - base.float(a) * base.price(a))[0]!;
type Play = (g: Game, c: Company, us: User[]) => void;
/** 回傳平均賺賠占本金幾成。early：預告前就開好。欠款留在被丟掉的帳號上，所以一個帳號最多賠光本金。 */
function expect(x: MegaOdds, play: Play, { early = false, people = 1 } = {}) {
  const once = (rise: boolean) => {
    const g = new Game(makeRng(1)), c: Company = { ...structuredClone(target), bulls: 0, bears: 0, whim: 0, hype: 0, lendAt: 0 }, up = true;
    g.meta.now = base.meta.now; g.companies.set(c.id, c);
    Object.assign(g.meta, { tips: [], drifts: [], pulse: {}, hot: [], crises: [], ads: [], mega: null });
    const us = Array.from({ length: people }, (_, i) => { const u = g.addUser(`帳號${i}`); u.aid = 0; u.cash = CASH; return u; });
    if (early) play(g, c, us);
    g.meta.mega = { id: 1, companyId: c.id, name: c.name, up, ...x, at: g.meta.now + MEGA.leadMs, text: '' };
    if (!early) play(g, c, us);
    g.meta.now += MEGA.leadMs; g.rng = { uniform: () => (rise ? 0 : 0.999999), normal: () => 0 };
    settleMega(g); leverStep(g);
    for (const u of us) { const h = g.holding(u.id, c.id).qty, s = u.shorts[c.id]; if (h) g.trade(u.id, c.id, 'sell', h); if (s) coverShort(g, u.id, c.id, s.qty); if (u.levers[c.id]) closeLever(g, u.id, c.id); }
    return us.reduce((n, u) => n + Math.max(0, u.cash - u.owed), 0) / (CASH * people) - 1;
  };
  const a = once(true), b = once(false);
  return { mean: x.odds * a + (1 - x.odds) * b, best: Math.max(a, b), worst: Math.min(a, b) };
}
const lever = (dir: 1 | -1, times: number, part = 1 / (LEVER.part + 0.1)) => (g: Game, c: Company, u: User) => openLever(g, u.id, c.id, { dir, times, margin: Math.floor(CASH * part), seen: g.price(c) });
const qty = (g: Game, c: Company) => Math.floor((CASH * 0.9) / g.price(c)), book = (LEVER.book / 100) * 0.95;
const PLAYS: [string, Play, { early?: boolean; people?: number }?][] = [
  ['買股票', (g, c, [u]) => void g.trade(u!.id, c.id, 'buy', qty(g, c))],
  ['做空', (g, c, [u]) => void openShort(g, u!.id, c.id, qty(g, c))],
  ...[5, 20].flatMap((t): [string, Play][] => [[`做多 ${t} 倍，押到滿`, (g, c, [u]) => void lever(1, t)(g, c, u!)], [`做空 ${t} 倍，押到滿`, (g, c, [u]) => void lever(-1, t)(g, c, u!)]]),
  ['兩個帳號多空對開 20 倍', (g, c, [a, b]) => { lever(1, 20)(g, c, a!); lever(-1, 20)(g, c, b!); }, { people: 2 }],
  ['預告前，兩個帳號多空對開 100 倍', (g, c, [a, b]) => { lever(1, 100, book)(g, c, a!); lever(-1, 100, book)(g, c, b!); }, { people: 2, early: true }],
];
const all: MegaOdds[] = []; for (let k = Math.round(MEGA.odds[0] * 20); k <= Math.round(MEGA.odds[1] * 20); k++) for (const big of MEGA.big) all.push(megaOdds(k / 20, big));
const before: MegaOdds[] = [0.06, 0.08, 0.1].flatMap((s) => [{ odds: 0.6, rise: s, fall: s * 1.5 }, { odds: 0.4, rise: s * 1.5, fall: s }]); // 2027-01-01 以前：六成照預告、四成反向 1.5 倍
const pct = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(2)}%`, mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
console.log(`${all.length} 種賭局，抱 ${LEAD} 小時，賺賠占本金，費用都算進去\n打法｜平均｜最划算的一種賭局｜單次最多賺｜單次最多賠｜改版前平均`);
for (const [name, play, o] of PLAYS) {
  const r = all.map((x) => ({ x, ...expect(x, play, o) })), top = r.reduce((a, b) => (b.mean > a.mean ? b : a));
  console.log(`${name}｜${pct(mean(r.map((y) => y.mean)))}｜${pct(top.mean)}（${megaPitch(top.x)}）｜${pct(Math.max(...r.map((y) => y.best)))}｜${pct(Math.min(...r.map((y) => y.worst)))}｜${pct(mean(before.map((x) => expect(x, play, o).mean)))}`);
}
const sd = (list: MegaOdds[]) => Math.sqrt(mean(list.map((x) => x.odds * x.rise ** 2 + (1 - x.odds) * x.fall ** 2)));
console.log(`一次大事件的股價起伏（標準差）：現在 ${pct(sd(all))}，改版前 ${pct(sd(before))}`);
