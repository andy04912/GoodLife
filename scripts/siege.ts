// 圍攻模擬：幾個人認真打，多久能把一間公司打到下市、倒閉？改 DOOM、MEDIA、GOV 的數字後要跑。
// OLD=1：不用政府的新招；NOGANG=1：不用抵制與放空報告，拿來比較。
// 用法：node scripts/siege.ts [每種情況幾輪] [只跑名稱裡有這段文字的情況]
import { DOOM } from '../shared/arena.ts';
import { DAY, HOUR } from '../shared/economy.ts';
import * as gov from '../server/decrees.ts';
import { rally, settleWind, stirHit } from '../server/delist.ts';
import { Game, GameError, makeRng, type Company, type User } from '../server/game.ts';
import * as mob from '../server/gang.ts';
import * as pol from '../server/politics.ts';
import * as pros from '../server/pros.ts';
import { openShort, shortRoom } from '../server/short.ts';
import { fixPower, huntMole, matchWar, playTrick } from '../server/tricks.ts';
import { cope, grow, recruit } from './bot.ts';

const attempt = (fn: () => unknown) => { try { fn(); return true; } catch (e) { if (e instanceof GameError) return false; throw e; } };
/** idle：完全不上線；auto：一天上線一次，只收成和升級，不理警告；fight：一天三次，會開記者會、買好消息、信心不到一半就先存錢、還債。 */
type Defence = 'idle' | 'auto' | 'fight';
/** ad：只買壞消息；mix：能用的手法都用；trick：只用小動作。 */
type Style = 'ad' | 'mix' | 'trick';
interface Plan { name: string; foes: number; every: number; def: Defence; style: Style }
const plans: Plan[] = [
  ...(['idle', 'auto', 'fight'] as const).map((def) => ({ name: `1 人只買壞消息／${{ idle: '不上線', auto: '不理警告', fight: '會自救' }[def]}`, foes: 1, every: 6, def, style: 'ad' as const })),
  ...(['idle', 'auto', 'fight'] as const).flatMap((def) => [1, 2, 3, 4].map((foes) => ({ name: `${foes} 人多手法／${{ idle: '不上線', auto: '不理警告', fight: '會自救' }[def]}`, foes, every: 6, def, style: 'mix' as const }))),
  ...(['idle', 'auto', 'fight'] as const).map((def) => ({ name: `1 人只用小動作／${{ idle: '不上線', auto: '不理警告', fight: '會自救' }[def]}`, foes: 1, every: 6, def, style: 'trick' as const })),
  { name: '沒人打／不上線', foes: 0, every: 6, def: 'idle', style: 'mix' }, { name: '沒人打／不理警告', foes: 0, every: 6, def: 'auto', style: 'mix' },
];
const WARM = 12, WAR = 21;

function run(g: Game, u: User, h: number, save = false) {
  if (h % 6) return;
  g.touch(u.id);
  if (!g.studioOf(u.id)) attempt(() => g.found(u.id, `重開${h}號${u.id}`, 'food'));
  attempt(() => g.collectAll(u.id));
  for (const c of g.studiosOf(u.id)) g.at(c.id, () => { cope(g, u, c); recruit(g, u, c); if (c.status === 'private') attempt(() => g.inject(u.id, Math.floor(u.cash))); if (!save) grow(g, u, c); attempt(() => g.ipo(u.id, 0.25)); });
}
/** 出手的人：人情不夠就捐獻金，能用的手法都用，最後才把剩的錢拿去買壞消息。 */
const tricks = (g: Game, u: User, c: Company) => { for (const id of ['mole', 'war', 'plug', 'stars', 'karen', 'booze'] as const) attempt(() => playTrick(g, u.id, c.id, id, undefined)); };
function strike(g: Game, u: User, c: Company, style: Style) {
  if (style !== 'ad') tricks(g, u, c);
  if (style === 'trick') return;
  if (style === 'mix') {
    pol.dailyFavor(g, u.id);
    if (u.favor < 6) attempt(() => pol.donate(g, u.id, g.meta.gov.ruling, Math.floor(u.cash * 0.3))); // 捐款沒有上限：不夠用就捐三成現金
    attempt(() => pol.audit(g, u.id, c.id));
    if (!process.env.OLD) for (const kind of ['summon', 'dig', 'squeeze'] as const) attempt(() => gov.strike(g, u.id, c.id, kind));
    const home = g.studiosOf(u.id)[0];
    for (const p of g.meta.pros.filter((x) => x.owner === c.ownerId && x.at === c.id)) if (home) g.at(home.id, () => { if (!attempt(() => pros.buyout(g, u.id, p.id))) { const hit = stirHit(g, c, u.id); if (hit && hit.trust + hit.owe > 0) attempt(() => pros.stir(g, u.id, p.id)); } }); // 挑撥不限次數，今天打到上限就先把錢留著
  }
  if (style === 'mix' && !process.env.NOGANG) {
    if (!u.shorts[c.id]) attempt(() => openShort(g, u.id, c.id, Math.min(shortRoom(g, u, c), Math.ceil(g.float(c) * 0.011))));
    attempt(() => mob.publish(g, u.id, c.id)); attempt(() => mob.boycott(g, u.id, c.id));
  }
  for (const plan of ['blitz', 'front', 'whisper']) if (attempt(() => pol.buyAd(g, u.id, c.id, false, plan))) break;
}
function defend(g: Game, u: User, c: Company) {
  if (u.summonUntil > g.meta.now) attempt(() => gov.sickLeave(g, u.id));
  if (c.treasury > gov.rushFee(g, c) * 3) attempt(() => gov.rush(g, u.id));
  attempt(() => mob.openBooks(g, u.id)); attempt(() => mob.coupon(g, u.id));
  attempt(() => matchWar(g, u.id)); attempt(() => fixPower(g, u.id)); attempt(() => huntMole(g, u.id));
  if (c.wind) return void attempt(() => settleWind(g, u.id, true));
  if (c.status === 'listed' && c.trust < 75) attempt(() => rally(g, u.id, true));
  if (c.warnUntil) for (const plan of ['blitz', 'front', 'whisper']) if (attempt(() => pol.buyAd(g, u.id, c.id, true, plan))) break;
}

const rounds = Number(process.argv[2] ?? 6), only = process.argv[3] ?? '';
console.log(`公司先經營 ${WARM} 天，再打 ${WAR} 天，每種 ${rounds} 輪。天數是從開打算起的中位數。`);
for (const p of plans.filter((x) => x.name.includes(only))) {
  const days = { warn: [] as number[], out: [] as number[], bust: [] as number[] }, spent: number[] = [], lost: number[] = []; let night = 0, day = 0;
  let alive = 0;
  for (let r = 0; r < rounds; r++) {
    const g = new Game(makeRng(900 + r)); g.seed(Date.UTC(2026, 11, 28), 2 * HOUR);
    const t0 = g.meta.now, us = Array.from({ length: 5 }, (_, i) => { const u = g.addUser(`玩家${i}`); g.found(u.id, `公司${i}`, (['food', 'farm', 'tech', 'energy', 'ship'] as const)[(i + r) % 5]!); return u; }), v = us[0]!, gang = us.slice(1, 1 + p.foes);
    for (let h = 0; h < WARM * 24; h += 6) { for (const u of us) run(g, u, h); g.advance(t0 + (h + 6) * HOUR, 5 * 60_000); }
    const c = g.studioOf(v.id)!, t1 = g.meta.now, seen = { warn: 0, out: 0, bust: 0 }, gone: number[] = [];
    g.dirty.ledger.length = 0;
    for (let h = 0; h < WAR * 24 && !seen.bust; h += 2) {
      for (const u of us) if (u !== v) run(g, u, h);
      if (p.def === 'fight' ? h % 8 === 0 : p.def === 'auto' && h % 24 === 0) { if (p.def === 'fight') g.at(c.id, () => defend(g, v, c)); if (c.wind) attempt(() => g.collectAll(v.id)); else run(g, v, 0, p.def === 'fight' && c.trust < 50); if (p.def === 'fight') g.at(c.id, () => defend(g, v, c)); }
      const had = pros.prosOf(g, v.id);
      gang.forEach((u, i) => { if ((h + 2 * i) % p.every === 0) strike(g, u, c, p.style); });
      g.advance(t1 + (h + 2) * HOUR, 5 * 60_000);
      for (const x of had) if (gang.some((u) => u.id === x.owner)) gone.push(g.meta.now);
      const at = (g.meta.now - t1) / DAY;
      if (c.warnUntil) seen.warn ||= at; if (c.wind || c.relistAt) seen.out ||= at; if (c.status === 'retired') seen.bust ||= at;
    }
    for (const k of ['warn', 'out', 'bust'] as const) if (seen[k]) days[k].push(seen[k]);
    if (!seen.bust) alive++;
    const most = (ms: number) => Math.max(0, ...gone.map((t) => gone.filter((x) => x >= t && x < t + ms).length));
    lost.push(gone.length); night = Math.max(night, most(8 * HOUR)); day = Math.max(day, most(DAY));
    spent.push(-g.dirty.ledger.reduce((n, r) => n + (['ad', 'fine', 'trick', 'donate', 'battle'].includes(r.kind) && gang.some((u) => u.id === r.userId) ? r.amount : 0), 0));
  }
  const mid = (a: number[]) => (a.length ? `${a.length}/${rounds}（第 ${[...a].sort((x, y) => x - y)[a.length >> 1]!.toFixed(1)} 天）` : `0/${rounds}`);
  console.log(`${p.name.padEnd(14, '　')} 警告 ${mid(days.warn)}｜下市 ${mid(days.out)}｜倒閉 ${mid(days.bust)}｜活著 ${alive}｜被挖走平均 ${(lost.reduce((a, b) => a + b, 0) / rounds).toFixed(1)} 位（8 小時內最多 ${night}、一天最多 ${day}）｜合計花費約 ${Math.round(spent.reduce((a, b) => a + b, 0) / rounds / 1e4)} 萬`);
}
console.log(`目前的數字：低於 ${DOOM.warn} 警告，每人每天最多打 ${DOOM.perDay}＋每多一招 ${DOOM.perWay}，每天恢復 ${DOOM.heal}。`);
