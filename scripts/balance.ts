// 平衡模擬：同一個世界裡放進各種打法，比較 28 天後的淨資產。改數值後一定要跑。
// 用法：npm run balance [輪數] [天數]
import { setAide } from '../server/aide.ts';
import { HOUR, INDUSTRIES, INDUSTRY_IDS } from '../shared/economy.ts';
import { Game, GameError, makeRng, type User } from '../server/game.ts';
import * as money from '../server/money.ts';
import { bonusAll, setHours } from '../server/career.ts';
import { bonusPro, prosOf } from '../server/pros.ts';
import { cope, grow, recruit } from './bot.ts';
import * as shop from '../server/shop.ts';

const attempt = (fn: () => unknown) => { try { fn(); return true; } catch (e) { if (e instanceof GameError) return false; throw e; } };
interface Bot { name: string; every: number; cards?: false; list?: false; pass?: true; whale?: true; loan?: true; firms?: true; fund?: true; stocks?: true; grind?: true; lazy?: true; hold?: true; bonus?: true }
const bots: Bot[] = [
  { name: '免費，6 小時上線一次', every: 6 }, { name: '免費，一天上線一次', every: 24 }, { name: '免費，不上市', every: 6, list: false }, { name: '免費，不找人才', every: 6, cards: false },
  { name: '月卡，6 小時一次', every: 6, pass: true }, { name: '月卡，一天一次', every: 24, pass: true }, { name: '重課，每天買滿', every: 6, pass: true, whale: true },
  { name: '每次都借滿', every: 6, loan: true }, { name: '開滿公司組集團', every: 6, firms: true }, { name: '滿 7 天就賣創投', every: 6, fund: true }, { name: '只炒股', every: 6, stocks: true }, { name: '輪流爆肝和休息', every: 6, grind: true }, { name: '免費，不處理狀況', every: 6, lazy: true }, { name: '只存股，分紅再買', every: 24, hold: true }, { name: '獎金每次發滿', every: 6, bonus: true },
];
function play(g: Game, u: User, b: Bot, h: number) {
  g.touch(u.id);
  if (b.hold) { const best = g.active().filter((c) => c.kind === 'npc' && c.status === 'listed').sort((x, y) => INDUSTRIES[y.industry].pay - INDUSTRIES[x.industry].pay).slice(0, 5); for (const c of best) attempt(() => g.trade(u.id, c.id, 'buy', Math.floor((u.cash * 0.24) / g.price(c)))); return; }
  if (b.stocks) { if (h === 0) for (const c of g.active().slice(0, 8)) attempt(() => g.trade(u.id, c.id, 'buy', Math.floor(12_000 / g.price(c)))); return; }
  if (!g.studioOf(u.id)) attempt(() => g.found(u.id, `重開${h}號${u.id}`, 'food'));
  if (b.pass && !g.vip(u.id)) { shop.buyPass(g, u.id); setAide(g, u.id, { offer: true, renew: true }); } // 秘書全部打開
  if (b.whale) { const c = g.studioOf(u.id); if (c) g.at(c.id, () => { attempt(() => shop.sprint(g, u.id)); attempt(() => shop.finish(g, u.id)); }); }
  attempt(() => g.collectAll(u.id));
  const fee = money.slotFee(g, u);
  if (b.firms) { if (fee && u.cash > fee * 1.1) attempt(() => g.found(u.id, `分店${h}號${u.id}`, INDUSTRY_IDS[(g.studiosOf(u.id).length * 3 + 2) % 8])); attempt(() => money.setGroup(g, u.id, `集團${u.id}`, { i: 'cat', c: 0, s: 0 })); }
  const firms = g.studiosOf(u.id);
  if (!b.firms || firms.length >= 5 || h < 48) g.at(firms[0]!.id, () => attempt(() => g.inject(u.id, Math.floor(u.cash))));
  for (const c of firms) g.at(c.id, () => {
    if (!b.lazy) cope(g, u, c);
    if (b.cards !== false) recruit(g, u, c);
    if (b.grind) attempt(() => setHours(g, u.id, c.tired < 45 ? 3 : c.tired > 70 ? 0 : c.hours));
    if (b.loan) attempt(() => money.borrow(g, u.id, money.creditLeft(g, c)));
    if (b.bonus) { attempt(() => bonusAll(g, u.id, 100)); for (const p of prosOf(g, u.id)) if (p.at === c.id) attempt(() => bonusPro(g, u.id, p.id, 100)); }
    grow(g, u, c);
    if (b.list !== false) attempt(() => g.ipo(u.id, 0.2));
    if (b.fund) attempt(() => money.sellToFund(g, u.id));
  });
}

const RUNS = Number(process.argv[2] ?? 3), DAYS = Number(process.argv[3] ?? 28), marks = [1, 3, 7, 14, 21, 28].filter((d) => d <= DAYS), sum = bots.map(() => marks.map(() => 0)), busts = bots.map(() => 0);
for (let r = 0; r < RUNS; r++) {
  const g = new Game(makeRng(300 + r));
  g.seed(Date.UTC(2026, 11, 28), 2 * HOUR);
  const t0 = g.meta.now, us = bots.map((b, i) => { const u = g.addUser(`玩家${i}`); if (b.pass) u.gems = 1e6; if (!b.stocks && !b.hold) g.found(u.id, `公司${i}`, 'food'); return u; });
  for (let h = 0; h <= DAYS * 24; h += 6) {
    for (let k = 0; k < bots.length; k++) { const i = (k + h / 6 + r * 5) % bots.length, b = bots[i]!; if (h % b.every === 0) play(g, us[i]!, b, h); } // 輪流先行動，免得排第一個的每次都先搶到人才
    const m = marks.indexOf(h / 24);
    if (m >= 0) us.forEach((u, i) => { sum[i]![m]! += g.networth(u.id) / RUNS; });
    g.advance(t0 + (h + 6) * HOUR, 5 * 60_000);
  }
  us.forEach((u, i) => { busts[i]! += u.busts; });
}
const wan = (x: number) => `${(x / 1e4).toFixed(x < 1e6 ? 1 : 0)}萬`;
console.log(`打法（${RUNS} 輪平均）`.padEnd(18), marks.map((d) => `${d} 天`.padStart(9)).join(''), '  倒閉');
bots.forEach((b, i) => console.log(b.name.padEnd(18, '　'), sum[i]!.map((x) => wan(x).padStart(9)).join(''), `   ${busts[i]}`));
// 課金要有感，但同樣上線頻率下不能差太多
const at = marks.length - 1, ratio = (a: number, b: number) => sum[a]![at]! / sum[b]![at]!;
console.log(`第 ${marks[at]} 天差距：月卡（6 小時）×${ratio(4, 0).toFixed(2)}、月卡（一天一次）×${ratio(5, 1).toFixed(2)}、重課 ×${ratio(6, 0).toFixed(2)}；目標月卡 ≤1.5、重課 ≤2。`);
