// 先做空、再動手打對手：能不能賺回出手的錢？改 SHORT、DOOM、CAREER、MEDIA 後要跑。
// 用法：node scripts/shortwar.ts [每種情況幾輪] [只跑這種對象：玩家公司、外面七成、電腦公司] [只跑這種手法] [只跑幾小時] [第幾輪開始]，可以分開同時跑。
// 做空的人（含同夥）借到上限，出手的錢另外算。多賺＝空單賺賠 − 同一輪不出手的空單賺賠，這樣不會被公司本來就在成長蓋掉。
import { MEDIA } from '../shared/arena.ts';
import { HOUR } from '../shared/economy.ts';
import { stirHit } from '../server/delist.ts';
import { Game, GameError, makeRng, type Company, type User } from '../server/game.ts';
import { boycott, publish } from '../server/gang.ts';
import * as pol from '../server/politics.ts';
import * as pros from '../server/pros.ts';
import { coverShort, openShort, shortRoom } from '../server/short.ts';
import { playTrick } from '../server/tricks.ts';
import { cope, grow, recruit } from './bot.ts';

const attempt = (fn: () => unknown) => { try { fn(); return true; } catch (e) { if (e instanceof GameError) return false; throw e; } };
const rounds = Number(process.argv[2] ?? 12), only = process.argv[3] ?? '', way = process.argv[4] ?? '', hour = Number(process.argv[5] ?? 0), first = Number(process.argv[6] ?? 0), WARM = 12;
const crew = (g: Game, c: Company) => g.meta.pros.filter((p) => p.at === c.id);
/** 只挑撥：一直打到今天的上限；掏空：不管上限，一直挑撥、收買到沒人；全部手法：再加查稅與壞消息；收買：電腦公司也適用。 */
const STYLES = {
  不出手: () => {},
  一直挑撥: (g: Game, u: User, c: Company) => { for (const p of crew(g, c)) { const h = stirHit(g, c, u.id); if (h && h.trust > 0) attempt(() => pros.stir(g, u.id, p.id)); } },
  全部收買: (g: Game, u: User, c: Company) => { const home = g.studiosOf(u.id)[0]!; for (const p of crew(g, c)) g.at(home.id, () => attempt(() => pros.buyout(g, u.id, p.id))); },
  挑撥加收買: (g: Game, u: User, c: Company) => { STYLES.全部收買(g, u, c); STYLES.一直挑撥(g, u, c); },
  買壞消息: (g: Game, u: User, c: Company) => { for (const plan of ['blitz', 'front', 'whisper']) if (attempt(() => pol.buyAd(g, u.id, c.id, false, plan))) break; },
  小動作: (g: Game, u: User, c: Company) => { for (const id of ['mole', 'war', 'plug', 'stars', 'karen', 'booze'] as const) attempt(() => playTrick(g, u.id, c.id, id, undefined)); },
  抵制加報告: (g: Game, u: User, c: Company) => { attempt(() => publish(g, u.id, c.id)); attempt(() => boycott(g, u.id, c.id)); },
  全部手法: (g: Game, u: User, c: Company) => { if (u.favor < 6) attempt(() => pol.donate(g, u.id, g.meta.gov.ruling, Math.floor(u.cash * 0.3))); attempt(() => pol.audit(g, u.id, c.id)); STYLES.挑撥加收買(g, u, c); STYLES.小動作(g, u, c); STYLES.抵制加報告(g, u, c); STYLES.買壞消息(g, u, c); },
} satisfies Record<string, (g: Game, u: User, c: Company) => void>;
type Style = keyof typeof STYLES;
function run(g: Game, u: User, h: number) {
  if (h % 6) return;
  g.touch(u.id); attempt(() => g.collectAll(u.id));
  for (const c of g.studiosOf(u.id)) g.at(c.id, () => { cope(g, u, c); recruit(g, u, c); if (c.status === 'private') attempt(() => g.inject(u.id, Math.floor(u.cash))); grow(g, u, c); attempt(() => g.ipo(u.id, 0.25)); });
}
console.log(`每種 ${rounds} 輪。四個帳號合計做空到全部上限（見 SHORT），只有一個人出手。金額是平均，單位千；市值也是。`);
const base = new Map<string, number>(); // 不出手時，每一輪空單賺賠多少
for (const target of ['玩家公司', '外面七成', '電腦公司'].filter((x) => x.includes(only))) for (const style of (Object.keys(STYLES) as Style[]).filter((x) => x === '不出手' || x.includes(way))) for (const days of [2 / 24, 1, 3].filter((x) => !hour || Math.round(x * 24) === hour)) {
  let size = 0, more = 0, gain = 0, cost = 0, margin = 0, win = 0, out = 0, n = 0; const nets: number[] = [];
  for (let r = first; r < first + rounds; r++) {
    const g = new Game(makeRng(700 + r)); g.seed(Date.UTC(2026, 11, 28), 2 * HOUR); const t0 = g.meta.now;
    const us = Array.from({ length: 5 }, (_, i) => { const u = g.addUser(`玩家${i}`); g.found(u.id, `公司${i}`, (['food', 'farm', 'tech', 'energy', 'ship'] as const)[(i + r) % 5]!); return u; }), v = us[0]!, gang = us.slice(1), a = gang[0]!;
    for (let h = 0; h < WARM * 24; h += 6) { for (const u of us) run(g, u, h); g.advance(t0 + (h + 6) * HOUR, 5 * 60_000); }
    const c = target !== '電腦公司' ? g.studioOf(v.id)! : [...g.active()].filter((x) => x.kind === 'npc' && x.status === 'listed').sort((x, y) => crew(g, y).length - crew(g, x).length)[0]!;
    if (target === '外面七成') c.founderShares = Math.floor(c.shares * 0.3) - (c.shares - c.founderShares - g.float(c));
    for (const u of gang) { u.cash = 5e7; attempt(() => openShort(g, u.id, c.id, shortRoom(g, u, c))); }
    g.at(g.studiosOf(a.id)[0]!.id, () => attempt(() => g.inject(a.id, 1e7)));
    const m = gang.reduce((s, u) => s + (u.shorts[c.id]?.margin ?? 0), 0); if (!m) continue;
    size += g.price(c) * c.shares; g.dirty.ledger.length = 0; let paid = 0; const pay = g.fund.bind(g); g.fund = ((x: Company, amount: number, why: string) => { if (/強制收買/.test(why)) paid -= amount; return pay(x, amount, why); }) as typeof g.fund;
    const t1 = g.meta.now;
    for (let h = 0; h < days * 24; h += 2) {
      if (h % 24 === 0) { run(g, v, 0); } 
      if (h % 6 === 0 && h < days * 24 - (days > 1 ? 24 : 0)) STYLES[style](g, a, c); // 買過新聞要等 MEDIA.noTradeMs 才能回補
      g.advance(t1 + (h + 2) * HOUR, 5 * 60_000);
    }
    for (const u of gang) if (u.shorts[c.id]) if (!attempt(() => coverShort(g, u.id, c.id, u.shorts[c.id]!.qty))) { g.advance(g.meta.now + MEDIA.noTradeMs, 5 * 60_000); if (u.shorts[c.id]) attempt(() => coverShort(g, u.id, c.id, u.shorts[c.id]!.qty)); }
    const ids = new Set(gang.map((u) => u.id)), rows = g.dirty.ledger.filter((x) => ids.has(x.userId)), got = rows.filter((x) => x.kind === 'cover').reduce((s, x) => s + x.amount - x.cost!, 0), spent = paid - rows.filter((x) => ['ad', 'fine', 'trick', 'donate'].includes(x.kind)).reduce((s, x) => s + x.amount, 0);
    const key = `${target}${days}|${r}`; if (style === '不出手') base.set(key, got); const extra = got - (base.get(key) ?? 0); more += extra;
    gain += got; cost += spent; margin += m; n++; win += Number(extra > spent); out += Number(c.status !== 'listed'); nets.push(extra - spent);
  }
  const k = (x: number) => (x / n / 1000).toFixed(1).padStart(8);
  console.log(`${target}｜${style}｜${Math.round(days * 24)} 小時｜市值 ${k(size)}｜押金 ${k(margin)}｜空單賺賠 ${k(gain)}（${((gain / margin) * 100).toFixed(1)}%）｜出手花費 ${k(cost)}｜多賺 ${k(more)}｜多賺減花費 ${k(more - cost)}（±${(Math.sqrt(nets.reduce((t, x) => t + (x - (more - cost) / n) ** 2, 0)) / n / 1000).toFixed(1)}）｜划算的輪數 ${win}/${n}｜下市或倒閉 ${out}`);
}
