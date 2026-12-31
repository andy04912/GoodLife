// 有人打的時候，不同打法 28 天後的身家。用法：SEED=n node scripts/raid.ts 輪數
import { HOUR, headcount, seats, studioRate, talentValue } from '../shared/economy.ts';
import { SKILL_CAP, skillAll, skillValue, talentById, type SkillKind } from '../shared/talents.ts';
import { lowRatio, signingOf, wantsMet } from '../shared/career.ts';
import * as gov from '../server/decrees.ts';
import { rally, settleWind, stirHit } from '../server/delist.ts';
import { Game, GameError, makeRng, type Company, type User } from '../server/game.ts';
import * as mob from '../server/gang.ts';
import * as money from '../server/money.ts';
import * as pol from '../server/politics.ts';
import * as pros from '../server/pros.ts';
import { openShort, shortRoom } from '../server/short.ts';
import { fixPower, huntMole, matchWar, playTrick } from '../server/tricks.ts';
import { cope, grow, recruit } from './bot.ts';
type Style = 'ad' | 'mix' | 'trick';
const attempt = (fn: () => unknown) => { try { fn(); return true; } catch (e) { if (e instanceof GameError) return false; throw e; } };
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


const GROUPS = ['tech', 'bio', 'tech', 'bio', 'bio'] as const;
/** 疊分公司、集團人才的人：把對其他公司的加成也算進人才的價值。 */
function stack(g: Game, u: User, c: Company) {
  const firms = g.studiosOf(u.id), rates = new Map(firms.map((x) => [x.id, studioRate(x)])), total = [...rates.values()].reduce((a, b) => a + b, 0);
  const extra = (p: (typeof g.meta.pros)[number]) => { const k = talentById.get(p.talent)!.skill.kind as SkillKind; if ((k !== 'branch' && k !== 'group') || skillAll(firms, k) >= SKILL_CAP[k]) return 0; return skillValue(pros.memberOf(p)) * (k === 'group' ? total : total - rates.get(c.id)!); };
  const busy = g.meta.pros.filter((p) => p.contest?.offers.some((o) => o.user === u.id)).length; let room = Math.min(4, seats(c.floors) - headcount(c)) - busy;
  const list = g.meta.pros.filter((p) => ['hunt', 'bid', 'quit', 'open'].includes(pros.statusOf(g, p)) && p.owner !== u.id && !p.eye && extra(p) > 0 && wantsMet(p.talent, { ...c, listed: c.status === 'listed' })).map((p) => { const value = talentValue(c, pros.memberOf(p)) + extra(p), hired = p.at !== null || p.owner !== null, pay = Math.ceil(Math.max(pros.fairFor(g, u, p) * Math.max(1.3, lowRatio(p.talent)), hired ? p.pay * 1.2 : 0) * 10) / 10; return { p, pay, net: value - pay, fee: signingOf(p.talent, pay, hired ? value : 0) }; });
  for (const x of list.filter((k) => k.net > 0 && k.fee < c.treasury * 0.5).sort((a, b) => b.net - a.net)) { if (room <= 0) return; if (attempt(() => pros.offer(g, u.id, x.p.id, x.pay))) room--; }
}
type Kind = '一般' | '五間疊人才' | '盟友大量持股';
function live(g: Game, u: User, kind: Kind, h: number, pals: User[], save: boolean) {
  g.touch(u.id);
  if (!g.studioOf(u.id)) attempt(() => g.found(u.id, `重開${h}號${u.id}`, 'food'));
  attempt(() => g.collectAll(u.id));
  if (kind === '五間疊人才') { const fee = money.slotFee(g, u); if (fee && u.cash > fee * 1.05) attempt(() => g.found(u.id, `分店${h}號${u.id}`, GROUPS[g.studiosOf(u.id).length]!)); attempt(() => money.setGroup(g, u.id, `集團${u.id}`, { i: 'cat', c: 0, s: 0 })); }
  const firms = g.studiosOf(u.id);
  if (kind === '盟友大量持股') for (const p of pals) { const own = firms[0], c = g.studioOf(p.id); if (p === u || !c || !own) continue;
    attempt(() => pol.propose(g, u.id, c.id)); attempt(() => pol.replyPact(g, u.id, c.id, true));
    if (pol.allied(g, u, c)) for (const part of [0.9, 0.45, 0.2, 0.05]) if (attempt(() => { const { available, cap } = (g as unknown as { buyLimit(id: number, c: Company): { available: number; cap: number } }).buyLimit(u.id, c); g.trade(u.id, c.id, 'buy', Math.min(available, cap, Math.floor((u.cash * part) / g.price(c)))); })) break; }
  if (kind === '盟友大量持股' && firms[0]?.status === 'listed' && pol.pactsOf(g, firms[0]).some((x) => x.p.ok)) { const c = firms[0]; g.at(c.id, () => attempt(() => money.cashOut(g, u.id, undefined, Math.min(money.cashRoom(c).most, Math.floor(c.shares * 0.1))))); }
  if (kind === '一般' || (kind === '五間疊人才' ? firms.length >= 5 || h < 48 : h < 48)) g.at(firms[0]!.id, () => attempt(() => g.inject(u.id, Math.floor(u.cash))));
  for (const c of firms) g.at(c.id, () => { cope(g, u, c); if (kind === '五間疊人才' && firms.length > 1) stack(g, u, c); recruit(g, u, c); if (!save || c.trust >= 50) grow(g, u, c); attempt(() => g.ipo(u.id, 0.2)); });
}
const RUNS = Number(process.argv[2] ?? 1), seed = Number(process.env.SEED ?? 500), START = 12;
for (let r = 0; r < RUNS; r++) for (const kind of ['一般', '五間疊人才', '盟友大量持股'] as Kind[]) for (const foes of [0, 2, 4]) {
  const g = new Game(makeRng(seed + r)); g.seed(Date.UTC(2026, 11, 28), 2 * HOUR); const t0 = g.meta.now;
  const us = Array.from({ length: 8 }, (_, i) => { const u = g.addUser(`玩家${i}`); g.found(u.id, `公司${i}`, i === 0 && kind === '五間疊人才' ? 'tech' : (['food', 'farm', 'tech', 'energy', 'ship'] as const)[(i + r) % 5]!); return u; }), v = us[0]!, pals = us.slice(0, 4), gang = us.slice(4, 4 + foes);
  let mid = 0, busts = 0;
  for (let h = 0; h < 28 * 24; h += 6) {
    if (h === START * 24) mid = g.networth(v.id);
    for (let k = 0; k < 8; k++) { const i = (k + h / 6) % 8, u = us[i]!, war = foes > 0 && h >= START * 24;
      const guard = () => { if (war && u === v) for (const c of g.studiosOf(v.id)) g.at(c.id, () => defend(g, v, c)); };
      guard(); live(g, u, i === 0 || (kind === '盟友大量持股' && i < 4) ? kind : '一般', h, pals, war && u === v); guard();
      if (war && gang.includes(u)) for (const c of g.studiosOf(v.id).filter((x) => x.status === 'listed' || x.wind).sort((a, b) => pol.cap(g, b) - pol.cap(g, a))) strike(g, u, c, 'mix');
    }
    g.advance(t0 + (h + 6) * HOUR, 5 * 60_000); busts = v.busts;
  }
  const f = g.studiosOf(v.id), sum = (n: string) => Math.max(0, ...f.map((c) => g.factors(c).filter((x) => x.name === n).reduce((a, x) => a + x.pct, 0)));
  console.log(JSON.stringify({ kind, foes, mid, end: g.networth(v.id), rest: us.slice(4).reduce((a, u) => a + g.networth(u.id), 0) / 4, busts, firms: f.length, pact: sum('結盟'), branch: sum('分公司人才'), group: sum('集團人才'), boost: Math.max(0, ...f.map((c) => g.boost(c))) }));
}
