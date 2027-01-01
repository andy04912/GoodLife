// HTTP API、登入與每秒推播。
import { blockMega, blockOf, doubleMega } from './mega.ts';
import { boycott, coupon, gangView, guardView, openBooks, publish } from './gang.ts';
import { handle, troubleView } from './troubles.ts';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { promisify } from 'node:util';
import { ARENA, DEAL, DECREE, DOOM, GOV, LAW_IDS, STRIKES, STRIKE_IDS, type AdId } from '../shared/arena.ts';
import { CFG, DAY, HOUR, INDUSTRIES, MEGA, INDUSTRY_IDS, dayIndex, headcount, round2, weekIndex, weekStart } from '../shared/economy.ts';
import { backRoom, cashRoom, battleStakes, billing, borrow, buyBack, buyCompany, callLine, campaign, cashOut, claimShares, contestable, creditBase, creditCap, creditLeft, creditStop, launch, loanRate, needLaunch, ownerPrice, repay, safeLine, salePrice, sellToFund, setAutoPay, setForSale, setGroup, slotFee, vote } from './money.ts';
import { castVote, checkLaw, checkLeak, checkStrike, digOf, leak, leakFee, propose as proposeLaw, rush, rushFee, sickLeave, strike, toVote } from './decrees.ts';
import { debtOf } from './owe.ts';
import { audit, bailout, banned, betray, buyAd, canDaily, cheaper, checkAudit, checkPact, contract, dailyFavor, donate, favorCost, investigate, pactsOf, poll, propose, quote, replyPact, shield, tired } from './politics.ts';
import { bonusAll, bonusPerson, imageAd, imageCost, keepPerson, releasePerson, setHours } from './career.ts';
import { assign, bench, bonusPro, buyout, comeAlong, drop, letGo, offer, poolView, proView, prosOf, raise, raiseAll, raiseEveryone, renew, setGuard, sign, signMany, stay, stir, study, swap, swapStaff, toggleLock } from './pros.ts';
import { darkFor, fixPower, huntMole, matchWar, playTrick, plotView, tricksView } from './tricks.ts';
import { comboFor, rally, rallyCost, settleWind } from './delist.ts';
import { closeLever, leverView, openLever, leverOff } from './lever.ts';
import { coverShort, openShort, shortView } from './short.ts';
import type { PayConfig } from './ecpay.ts';
import { createPay } from './pay.ts';
import { createPush, type Post } from './push.ts';
import { buyPass, cleanCode, finish, insure, renameCompany, renameUser, sprint } from './shop.ts';
import type { Forces, WhyGroup, ArenaView, AwayView, Can, Candle2, WorthPoint, CompanyDetail, CompanyView, MarketView, MeView, Mood, StudioView, TickMessage } from '../shared/api.ts';
import type { Statement } from './db.ts';
import { gainsOf } from './gains.ts';
import { GameError, broken, nameKey, type Company, type Game, type LedgerRow, type User } from './game.ts';
import { whyChanged, type Snap } from './why.ts';
import type { Store } from './store.ts';

export interface AppOptions {
  inviteCode: string;
  production?: boolean;
  origin?: string; // 正式網址；沒設定時用 Host 標頭比對
  staticDir?: string;
  post?: Post; // 測試用：代替真的送出推播
  pay?: PayConfig | null; // 綠界；沒有就不賣鑽石
  ask?: typeof fetch; // 測試用：代替真的去問綠界
}

const SESSION_MS = 30 * DAY;
const MINUTE = 60_000;
const COOKIE = 'goodlife_session';
const RANGES = {
  '1h': { res: 'm', span: HOUR, bucket: MINUTE },
  '1d': { res: 'm', span: DAY, bucket: 10 * MINUTE },
  '1w': { res: 'h', span: 7 * DAY, bucket: HOUR },
  '1m': { res: 'h', span: 30 * DAY, bucket: 4 * HOUR },
} as const;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json',
};
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

const derive = promisify(scrypt) as (p: string, s: string, n: number) => Promise<Buffer>;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const sameText = (a: string, b: string) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));

export function createApp(game: Game, store: Store, opts: AppOptions) {
  const streams = new Map<ServerResponse, number>();
  const unread = new Map<number, number>(); // 離線報告還沒拿走的人；等到這個時間為止，先不要更新他最後在線的紀錄
  const changed = new Set<number>();
  const failures = new Map<string, { n: number; until: number }>();
  const push = createPush(store.db, opts.origin, opts.post), pushMega = push.watch(game), pay = createPay(game, store, opts.pay ?? null, opts.ask);
  const csp = opts.pay ? `${CSP} https://*.ecpay.com.tw` : CSP; // 付款表單要送到綠界；form-action 在 CSP 的最後一項

  game.onEvent = (e) => broadcast('news', e);
  game.onGoal = (id, name, reward) => { for (const [res, uid] of streams) if (uid === id) send(res, 'goal', { name, reward }); };
  game.onUserChange = (id) => void changed.add(id);
  game.onNotice = (row) => { for (const [res, uid] of streams) if (uid === row.userId) send(res, 'notice', { text: row.text, tone: row.tone, go: row.go }); };

  // 前端版本：打包檔名改變就代表有更新，開著的分頁會自動重新整理
  let build = '';
  if (opts.staticDir) void readFile(join(opts.staticDir, 'index.html'), 'utf8').then((h) => { build = h.match(/assets\/index-[\w-]+\.js/)?.[0] ?? ''; }, () => {});

  // ───────── 推播 ─────────

  function send(res: ServerResponse, type: string, data: unknown) {
    if (res.writableLength > 512_000) return res.destroy(); // 對方收不動就斷線，讓它重連
    res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  }
  function broadcast(type: string, data: unknown) {
    for (const res of streams.keys()) send(res, type, data);
  }
  const heat = () => Object.fromEntries(INDUSTRY_IDS.map((i) => [i, Math.round((game.meta.cycles[i] / INDUSTRIES[i].amp) * 10) / 10])) as MarketView['heat'];

  /** 只公布已經發布消息的飆股、黑天鵝與牛市，不洩漏還沒發生的。 */
  const mood = (): Mood => {
    const { now, hot, swan, bull, wave, mega, megaDone } = game.meta;
    return { hot: hot.filter((h) => h.from <= now).map((h) => h.id), crises: game.meta.crises.map((x) => x.id), swan: swan && swan.from <= now ? swan.name : null, bull: bull && bull.from <= now ? bull.name : null, wave: wave && now - wave.at < MEGA.showMs ? wave : null, mega, megaDone: megaDone && now - megaDone.at < MEGA.showMs ? megaDone : null };
  };

  const forces = (): Forces => Object.fromEntries(game.active().filter((c) => c.bulls || c.bears).map((c) => [c.id, [Number(c.bulls.toFixed(6)), Number(c.bears.toFixed(6))]]));

  /** 每秒呼叫一次。 */
  function tick() {
    for (const id of new Set(streams.values())) if ((unread.get(id) ?? 0) < Date.now()) { unread.delete(id); game.touch(id); }
    const p: Record<number, number> = {};
    for (const c of game.active()) if (c.status === 'listed') p[c.id] = game.price(c);
    broadcast('tick', { b: build, t: game.meta.now, v: game.listVersion, i: round2(game.meta.index.v), p, f: forces(), heat: heat(), ...mood() } satisfies TickMessage);
    notify();
    void pushMega();
    void pay.work();
  }
  function notify() {
    if (!changed.size) return;
    for (const [res, uid] of streams) if (changed.has(uid)) send(res, 'me', {});
    changed.clear();
  }

  // ───────── 畫面資料（只給公開資訊，不含合理價值與新聞的真實影響） ─────────

  const companyView = (c: Company): CompanyView => ({
    id: c.id, name: c.name, logo: c.logo, industry: c.industry, kind: c.kind, status: c.status, motto: c.motto,
    owner: c.ownerId ? game.user(c.ownerId).name : null, ownerId: c.ownerId, group: c.ownerId ? game.user(c.ownerId).group?.name ?? null : null, forSale: c.forSale, open: contestable(c), battle: game.meta.battles.some((b) => b.companyId === c.id), fans: c.fansUntil > game.meta.now, trust: Math.round(c.trust), warnUntil: c.warnUntil, wind: c.wind && { until: c.wind.until, owe: c.wind.owe }, crown: c.crown, floors: c.floors, building: c.buildUntil > 0, staff: c.kind === 'studio' ? headcount(c) : 0,
    price: c.status === 'listed' ? game.price(c) : 0, dayOpen: c.dayOpen, shares: c.shares, float: game.float(c), report: Math.round(c.report),
  });
  const marketView = (): MarketView => ({ index: round2(game.meta.index.v), indexOpen: round2(game.meta.index.open), t: game.meta.now, v: game.listVersion, f: forces(), heat: heat(), ...mood(), companies: game.active().map(companyView) });

  const backView = (s: Company): StudioView['back'] => {
    if (s.status !== 'listed') return { price: 0, least: 0, most: 0, stop: null };
    return backRoom(game, s);
  };
  const studioView = (s: Company): StudioView => ({
    id: s.id, name: s.name, ...(game.meta.mega?.companyId === s.id && !game.meta.mega.up && !game.meta.mega.miss && { block: blockOf(game, s) }), logo: s.logo, buffs: s.buffs, industry: s.industry, status: s.status, motto: s.motto, crown: s.crown,
    floors: s.floors, size: game.size(s), dept: s.dept, people: s.people, team: s.team, wage: s.wage, buildUntil: s.buildUntil, offer: game.offerView(s), trouble: troubleView(s), due: s.due, leaving: s.leaving, debtUntil: s.debtUntil, moraleUntil: s.moraleUntil, cycle: game.cycle(s.industry) * game.boost(s),
    treasury: s.treasury, pending: s.pending, rate: darkFor(s, game.meta.now, game.meta.now + 1) ? 0 : game.rate(s), plot: plotView(game, s), guard: guardView(game, s), at: game.meta.now, fullAt: s.lastCollect + game.offlineCap(s),
    value: round2(s.status === 'listed' ? s.shares * game.price(s) : game.fairValue(s)),
    worth: s.status === 'listed' ? null : { rate: s.ema, works: s.works, cut: game.bigLoss(s) },
    price: s.status === 'listed' ? game.price(s) : 0,
    ownership: s.status === 'listed' ? s.founderShares / s.shares : 1,
    tally: s.tally, brand: s.brand, tired: s.tired, hours: s.hours, adAt: s.brandAt + DAY, adCost: imageCost(s), bonus: s.bonus, raiseAt: s.lastRaise ? s.lastRaise + CFG.raiseCooldownMs : 0, totalProfit: s.totalProfit,
    factors: game.factors(s), shieldUntil: s.shieldUntil, squeezeUntil: s.squeezeUntil, dig: digOf(game, s) && { until: digOf(game, s)!.until, fee: rushFee(game, s) }, fansUntil: s.fansUntil, battle: game.meta.battles.some((b) => b.companyId === s.id),
    trust: s.trust, warnUntil: s.warnUntil, rally: { cost: s.status === 'listed' ? rallyCost(game, s) : 0, at: s.rallyAt + DOOM.rallyMs }, wind: s.wind && { until: s.wind.until, owe: s.wind.owe }, relistAt: s.relistAt,
    loan: { owed: s.loan, rate: loanRate(game, s), left: creditLeft(game, s), base: round2(creditBase(game, s)), cap: creditCap(game, s), stop: creditStop(game, s), call: callLine(game, s), safe: safeLine(game, s), callUntil: s.callUntil, autoPay: s.autoPay, bailoutAt: s.bailoutAt },
    issue: s.status === 'listed' ? Math.min(game.price(s), game.average(s)) * s.shares : game.fairValue(s), cashValue: s.status === 'listed' ? ownerPrice(game, s) * s.shares : 0, back: backView(s), shares: s.shares, out: s.status === 'listed' ? cashRoom(s) : { least: 0, most: 0 }, cashAt: s.status === 'listed' ? s.dealAt + DEAL.lockMs : 0,
    sale: { on: s.forSale, price: s.status === 'listed' ? salePrice(game, s) : 0, from: s.status === 'listed' ? Math.max(s.listedAt + DEAL.listedMs, s.dealAt + DEAL.lockMs) : 0 },
    pacts: pactsOf(game, s).map(({ p, other }) => ({ id: other.id, name: other.name, logo: other.logo, boss: other.ownerId ? game.user(other.ownerId).name : '', ok: p.ok, mine: p.by === s.id, share: other.ownerId ? game.holding(other.ownerId, s.id).qty / Math.max(1, s.shares) : 0 })),
  });
  function meView(userId: number): MeView {
    const u = game.user(userId);
    return {
      id: u.id, name: u.name, cash: Math.max(0, u.cash), owed: debtOf(u), leverOff: leverOff(game, u), crowns: u.crowns, busts: u.busts,
      tasks: game.tasks(u), goals: u.goals, guide: game.guide(u), realized: u.realized, dividends: u.dividends, capital: u.capital, dayWorth: u.dayWorth, baseline: u.baseline, networth: game.networth(userId), growth: game.growth(userId),
      weekEnds: weekStart(weekIndex(game.meta.now) + 1),
      studios: game.studiosOf(userId).map(studioView),
      safeUntil: game.shielded(u) ? Math.max(u.createdAt + ARENA.rookieMs, u.safeUntil) : 0, dog: u.dog, favor: u.favor, cheaper: cheaper(game, u), summonUntil: u.summonUntil > game.meta.now ? u.summonUntil : 0, toVote: toVote(game, u), group: u.group, slotFee: slotFee(game, u),
      guard: u.guard, mates: prosOf(game, userId).map((p) => proView(game, u, p)), bids: game.meta.pros.filter((p) => p.eye?.user === userId || p.contest?.offers.some((o) => o.user === userId)).map((p) => proView(game, u, p)),
      players: game.users.size, gems: u.gems, passUntil: u.passUntil, insured: u.insured, gemsUsed: u.used.day === dayIndex(game.meta.now) ? u.used.n : {},
      holdings: [...(game.holdings.get(userId) ?? [])].map(([companyId, h]) => ({ companyId, ...h, locked: game.lockedQty(userId, companyId) })),
      shorts: Object.entries(u.shorts).map(([id, s]) => ({ companyId: Number(id), ...s })),
      levers: Object.entries(u.levers).map(([id, l]) => ({ companyId: Number(id), ...l })),
      orders: [...game.orders.values()].filter((o) => o.userId === userId),
    };
  }

  /** 試跑檢查，把不能做的原因告訴畫面。 */
  const can = (fn: () => void): Can => { try { fn(); return { ok: true }; } catch (e) { if (e instanceof GameError) return { ok: false, why: e.message }; throw e; } };

  const needFavor = (u: User, cost: number) => { if (u.favor < cost) throw new GameError(`人情還差 ${Math.ceil(Number(((cost - u.favor) * 10).toFixed(4))) / 10} 點`); };

  async function companyDetail(id: number, viewer: number): Promise<CompanyDetail> {
    const c = game.company(id), u = game.user(viewer), mine = c.ownerId === viewer, rival = c.kind === 'studio' && c.status === 'listed' && !mine;
    const holders: { name: string; pct: number; owner: boolean }[] = [];
    if (c.status === 'listed') {
      if (c.ownerId) holders.push({ name: game.user(c.ownerId).name, pct: c.founderShares / c.shares, owner: true });
      for (const [uid, m] of game.holdings) {
        const h = m.get(id);
        if (h) holders.push({ name: game.user(uid).name, pct: h.qty / c.shares, owner: false });
      }
      holders.sort((a, b) => b.pct - a.pct);
    }
    const pact = game.studiosOf(viewer).flatMap((s) => pactsOf(game, s).filter((x) => x.other === c)).at(0)?.p, home = game.studiosOf(viewer).find((s) => s.status === 'listed');
    const dirty = game.meta.ads.some((a) => a.buyer === c.ownerId && a.known && game.meta.now - a.t < DAY); // 只算已經曝光的，不洩漏誰買過新聞
    return {
      ...companyView(c), holders, available: c.status === 'listed' ? game.float(c) - game.heldTotal(id) : 0, short: shortView(game, u, c), lever: leverView(game, u, c), prior: { buy: game.prior(viewer, id, 'buy'), sell: game.prior(viewer, id, 'sell') },
      banned: banned(game, viewer, id), sale: c.forSale ? { price: salePrice(game, c), rate: game.rate(c), talents: comeAlong(game, c, game.user(viewer)).length, lost: c.team.length - comeAlong(game, c, game.user(viewer)).length } : null,
      media: c.status === 'listed' || c.wind ? { up: quote(game, u, c, true), down: quote(game, u, c, false) } : null,
      combo: comboFor(game, c, viewer), tricks: tricksView(game, u, c), gang: gangView(game, u, c),
      strikes: Object.fromEntries(STRIKE_IDS.map((k) => { const cost = favorCost(game, u, STRIKES[k].cost); return [k, { ...can(() => { checkStrike(game, u, c, k); needFavor(u, cost); }), cost }]; })) as CompanyDetail['strikes'],
      audit: { ...can(() => { checkAudit(game, u, c); needFavor(u, favorCost(game, u, GOV.audit)); }), cost: favorCost(game, u, GOV.audit), chance: GOV.auditWin + (dirty ? GOV.auditDirty : 0) },
      pact: { ...can(() => { if (!rival) throw new GameError('只能跟其他玩家的上市公司結盟'); if (!home) throw new GameError('你要先有一間上市公司'); checkPact(game, home, c); }), state: !pact ? 'none' : pact.ok ? 'allied' : game.company(pact.by).ownerId === viewer ? 'asked' : 'invited' },
      fight: { ...can(() => needLaunch(game, u, c)), stake: c.status === 'listed' ? game.holding(viewer, id).qty / c.shares : 0, fee: billing(game, c) },
    };
  }

  /** 權謀頁：政府、經營權大戰、待查的壞消息與掛牌出售的公司。 */
  function arenaView(userId: number): ArenaView {
    const u = game.user(userId), { gov, battles, claims, decrees: { minister, vote, law } } = game.meta, lawCost = favorCost(game, u, DECREE.law), votes = Object.values(vote?.votes ?? {}), gift = gov.gifts[userId];
    return {
      gov: {
        ruling: gov.ruling, term: gov.term, poll: poll(game), last: gov.last && { winner: gov.last.winner, share: gov.last.share }, gift: { chill: gift?.chill ?? 0, grind: gift?.grind ?? 0 },
        tired: tired(gov), daily: game.today(u).favor ? 'got' : canDaily(game, u) ? 'wait' : 'no',
        donors: Object.entries(gov.gifts).flatMap(([id, x]) => (['chill', 'grind'] as const).filter((p) => x[p] > 0).map((p) => ({ name: game.user(Number(id)).name, party: p, amount: x[p] }))).sort((a, b) => b.amount - a.amount).slice(0, 8),
        minister: minister && { name: game.user(minister.id).name, party: minister.party, mine: minister.id === userId },
        vote: vote && { kind: vote.kind, by: game.user(vote.by).name, until: vote.until, yes: votes.filter(Boolean).length, no: votes.filter((x) => !x).length, mine: vote.votes[userId] ?? null, why: can(() => game.needFighter(u)).why ?? null },
        law: law && { kind: law.kind, until: law.until, who: law.who.map((id) => game.user(id).name) },
        laws: Object.fromEntries(LAW_IDS.map((k) => [k, can(() => { checkLaw(game, u, k); needFavor(u, lawCost); })])) as ArenaView['gov']['laws'], lawCost,
        leak: { ...can(() => checkLeak(game, u)), fee: leakFee(game, u) },
      },
      battles: battles.map((b) => {
        const c = game.company(b.companyId), me = game.holding(userId, c.id).qty, role = userId === b.attacker ? 'atk' as const : userId === c.ownerId ? 'def' as const : me ? 'holder' as const : 'none' as const, x = battleStakes(game, b);
        return { id: b.id, companyId: c.id, company: c.name, logo: c.logo, attacker: game.user(b.attacker).name, defender: game.user(c.ownerId!).name, until: b.until, role, vote: b.votes[userId] ?? null, stake: { ...x.stake, mine: role === 'def' ? c.founderShares / c.shares : me / c.shares }, noPay: role === 'def' ? null : can(() => game.needFighter(u)).why ?? null, mySpend: (b.spend.atk[userId] ?? 0) + (b.spend.def[userId] ?? 0), room: x.room };
      }),
      claims: claims.filter((k) => k.buyer === userId).map((k) => { const c = game.company(k.companyId), qty = game.holding(k.from, c.id).qty; return { companyId: c.id, company: c.name, from: game.user(k.from).name, qty, cost: round2(qty * Math.max(game.price(c), game.average(c)) * (1 + DEAL.takePremium)), until: k.until }; }).filter((k) => k.qty > 0),
      traces: game.studiosOf(userId).map((c) => ({ companyId: c.id, company: c.name, n: game.meta.ads.filter((a) => a.target === c.id && !a.up && !a.known && a.buyer !== userId && game.meta.now - a.t < DAY).length })).filter((x) => x.n > 0),
      sales: game.active().filter((c) => c.forSale).map((c) => ({ companyId: c.id, price: salePrice(game, c) })),
    };
  }

  /** 兌換鑽石：先在資料庫把碼標記成用過，成功才加鑽石。 */
  async function redeem(userId: number, raw: unknown) {
    guard(`code:${userId}`);
    const code = cleanCode(raw), row = code && (await store.db.query('UPDATE codes SET used_by = $2, used_at = $3 WHERE code_hash = $1 AND used_by IS NULL RETURNING gems', [sha(code), userId, Date.now()]))[0];
    if (!row) { fail(`code:${userId}`); throw new GameError('兌換碼不對，或已經用過了'); }
    const u = game.user(userId);
    game.addGems(u, row.gems, `兌換碼 ${code.slice(0, 4)}…`);
    game.log(userId, `兌換 ${row.gems} 鑽`, null, null, 'up');
    return act(userId, () => ({ gems: row.gems }));
  }

  /** 改版前的離線紀錄只有總數：用當時的股價與資產歷史回推持股和公司各值多少。 */
  async function guess(u: User, from: User['seen']): Promise<User['seen'] | undefined> {
    const row = (await store.db.query('SELECT cash FROM worth WHERE user_id = $1 AND t <= $2 ORDER BY t DESC LIMIT 1', [u.id, from.t]))[0];
    if (!row) return;
    const at = async (id: number) => Number((await store.db.query(`SELECT c FROM candles WHERE company_id = $1 AND res = 'm' AND t <= $2 ORDER BY t DESC LIMIT 1`, [id, from.t]))[0]?.c ?? 0), held: Snap['held'] = {}, firms: Snap['firms'] = {};
    for (const [id, h] of game.holdings.get(u.id) ?? []) { const p = await at(id); if (!p) return; held[id] = [h.qty, p]; }
    const cash = Number(row.cash), stocks = Object.values(held).reduce((n, [q, p]) => n + q * p, 0), company = from.worth - cash - stocks, list = game.studiosOf(u.id);
    for (const c of list) { const p = c.status === 'listed' ? await at(c.id) : 0, shares = p ? c.founderShares : 0; firms[c.id] = { shares, price: p, money: 0, stake: list.length === 1 ? company : shares * p, rate: 0 }; }
    return { ...from, cash, stocks, company, held, firms, rough: true };
  }
  /** 總資產從某個時間點到現在為什麼變動；太舊的紀錄沒有細項時回傳空的。 */
  async function why(u: User, from: User['seen'] | undefined, bucket: 'away' | 'day'): Promise<WhyGroup[]> {
    if (!from) return [];
    if (!from.held || !from.firms) from = await guess(u, from);
    if (!from?.held) return [];
    const sways = new Map(game.studiosOf(u.id).map((c) => [c.id, { ...c.sway[bucket] }])); // 查資料庫的時候，累計可能會被歸零，先抄下來
    const rows = (await store.db.query('SELECT data FROM ledger WHERE user_id = $1 AND t > $2', [u.id, from.t])).map((r) => r.data as LedgerRow), waiting = game.dirty.ledger.filter((r) => r.userId === u.id && r.t > from.t);
    const mine = game.studiosOf(u.id).map((c) => String(c.id)); // 自己公司的消息，加上揭曉過的大事件（說明持股為什麼漲跌）
    const news = (await store.db.query(`SELECT data FROM events WHERE t > $1 AND (data->>'companyId' = ANY($2) AND data->>'kind' NOT IN ('floor', 'talent', 'founded', 'crown') OR data->>'kind' = 'mega' AND data ? 'move') ORDER BY id`, [from.t, mine])).map((r) => r.data);
    return whyChanged(game, u, from as Snap, sways, [...rows, ...waiting], news);
  }
  /** 離開超過 10 分鐘才有報告。 */
  async function away(userId: number): Promise<AwayView | null> {
    const u = game.user(userId), from = u.seen, all = game.studiosOf(userId), since = from.t, ms = game.meta.now - since;
    if (ms < 10 * MINUTE) return null;
    const reasons = await why(u, from, 'away');
    unread.delete(userId);
    const rows = (await store.db.query('SELECT data FROM ledger WHERE user_id = $1 AND t > $2', [userId, since])).map((r) => r.data);
    const sum = (kind: string) => round2(rows.filter((r) => r.kind === kind).reduce((n, r) => n + r.amount, 0));
    // 大事件一天有十次左右，會把其他消息擠掉；跟自己持股有關的在 mine 裡
    const major = `('swan','bull','bust','crown','talent','battle','deal','gov','surge')`;
    const mine = (await store.db.query(`SELECT data FROM logs WHERE user_id = $1 AND t > $2 AND data ? 'go' ORDER BY id DESC LIMIT 6`, [userId, since])).map((r) => r.data);
    const news = (await store.db.query(`SELECT data FROM events WHERE t > $1 AND data->>'kind' IN ${major} ORDER BY id DESC LIMIT 5`, [since])).map((r) => r.data);
    return {
      why: reasons, ms, worthFrom: from.worth, worthTo: game.networth(userId), pending: all.reduce((n, s) => n + Math.floor(s.pending), 0), full: all.some((s) => game.meta.now >= s.lastCollect + game.offlineCap(s)),
      dividend: sum('dividend'), collected: sum('collect'), lost: rows.filter((r) => r.kind === 'bust').map((r) => game.companies.get(r.companyId)?.name ?? ''), news, mine,
    };
  }

  async function history(id: number, range: string): Promise<Candle2[]> {
    if (id !== 0) game.company(id); // 0 是大盤指數
    if (!Object.hasOwn(RANGES, range)) throw new GameError('沒有這個時間範圍');
    const { res, span, bucket } = RANGES[range as keyof typeof RANGES];
    const rows = await store.candles(id, res, game.meta.now - span);
    const live = game.live[res].get(id);
    if (live) {
      if (rows.at(-1)?.t === live.t) rows.pop();
      rows.push(live);
    }
    const out: Candle2[] = [];
    for (const k of rows) {
      const t = Math.floor(k.t / bucket) * bucket, b = out.at(-1);
      if (b && b.t === t) {
        b.h = Math.max(b.h, k.h);
        b.l = Math.min(b.l, k.l);
        b.c = k.c;
      } else out.push({ t, o: k.o, h: k.h, l: k.l, c: k.c });
    }
    return out;
  }

  /** 每檔最近 24 小時的小走勢圖，一分鐘重算一次。 */
  let sparkCache = { at: 0, data: {} as Record<number, number[]> };
  async function sparks() {
    if (game.meta.now - sparkCache.at < MINUTE) return sparkCache.data;
    const data: Record<number, number[]> = {};
    for (const r of await store.db.query(`SELECT company_id, c FROM candles WHERE res = 'h' AND t >= $1 ORDER BY t`, [game.meta.now - DAY])) (data[r.company_id] ??= []).push(r.c);
    sparkCache = { at: game.meta.now, data };
    return data;
  }

  async function worthHistory(userId: number, range: string): Promise<WorthPoint[]> {
    const spans: Record<string, number> = { '1d': DAY, '1w': 7 * DAY, '1m': 30 * DAY };
    if (!Object.hasOwn(spans, range)) throw new GameError('沒有這個時間範圍');
    const span = spans[range]!;
    const rows = await store.db.query(`SELECT t, cash, stocks, company FROM worth WHERE user_id = $1 AND t >= $2 ${range === '1d' ? '' : 'AND t % 3600000 = 0'} ORDER BY t`, [userId, game.meta.now - span]);
    return [...rows, { t: game.meta.now, ...game.worthParts(userId) }] as WorthPoint[];
  }

  // ───────── 登入 ─────────

  const clientIp = (req: IncomingMessage) =>
    (opts.production && (req.headers['cf-connecting-ip'] as string)) || req.socket.remoteAddress || '?';

  function guard(key: string, max = 10) {
    const f = failures.get(key);
    if (f && f.until < Date.now()) failures.delete(key);
    else if (f && f.n >= max) throw new GameError('試太多次了，請 10 分鐘後再試', 429);
  }
  function fail(key: string) {
    const f = failures.get(key);
    failures.set(key, { n: (f?.n ?? 0) + 1, until: Date.now() + 10 * MINUTE });
    if (failures.size > 5000) failures.clear();
  }

  function sessionFor(userId: number): { cookie: string; statement: Statement } {
    const token = randomBytes(32).toString('base64url');
    return {
      cookie: cookie(token, SESSION_MS / 1000),
      statement: { sql: 'INSERT INTO sessions (token_hash, user_id, expires) VALUES ($1,$2,$3)', params: [sha(token), userId, Date.now() + SESSION_MS] },
    };
  }
  const cookie = (value: string, age: number) => `${COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${opts.production ? '; Secure' : ''}`;
  const tokenOf = (req: IncomingMessage) => req.headers.cookie?.match(new RegExp(`(?:^|; )${COOKIE}=([\\w-]+)`))?.[1];

  async function currentUser(req: IncomingMessage) {
    const token = tokenOf(req);
    const row = token && (await store.db.query('SELECT user_id FROM sessions WHERE token_hash = $1 AND expires > $2', [sha(token), Date.now()]))[0];
    if (!row) throw new GameError('請先登入', 401);
    return row.user_id as number;
  }

  /** 註冊與改名共用的暱稱檢查。 */
  function cleanName(raw: unknown) {
    const name = typeof raw === 'string' ? raw.trim() : '';
    if (!/^[\p{L}\p{N}_\-. ]{2,10}$/u.test(name)) throw new GameError('暱稱要 2 到 10 個字，不能有特殊符號');
    return name;
  }
  function needFree(name: string, self?: number) {
    if ([...game.users.values()].some((u) => u.id !== self && nameKey(u.name) === nameKey(name))) throw new GameError('這個暱稱有人用了');
  }

  async function register(req: IncomingMessage, res: ServerResponse, b: any) {
    const key = `reg:${clientIp(req)}`;
    guard(key, 30);
    if (typeof b.invite !== 'string' || !sameText(b.invite.trim(), opts.inviteCode)) {
      fail(key);
      throw new GameError('邀請碼不對', 403);
    }
    const name = cleanName(b.name);
    if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 200) throw new GameError('密碼至少 8 個字');
    const salt = randomBytes(16).toString('hex'), hash = (await derive(b.password, salt, 32)).toString('hex');
    // 檢查與新增之間沒有 await，不會有兩個人同時搶到同一個名字
    needFree(name);
    const u = game.addUser(name), s = sessionFor(u.id);
    await store.commit(game, [
      { sql: 'INSERT INTO users (id, name_key, salt, hash, data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, nameKey(name), salt, hash, JSON.stringify(u)] },
      s.statement,
    ]);
    res.setHeader('Set-Cookie', s.cookie);
    return meView(u.id);
  }

  async function login(req: IncomingMessage, res: ServerResponse, b: any) {
    if (typeof b.name !== 'string' || typeof b.password !== 'string' || b.password.length > 200) throw new GameError('請輸入暱稱和密碼');
    const id = nameKey(b.name.trim()), ip = clientIp(req), keys = [`ip:${ip}:${id}`, `name:${id}`, `ip:${ip}`];
    // 同一個辦公室的人共用一個 IP：一個人打錯密碼，不能讓其他人也登不進來
    guard(keys[0]!);
    guard(keys[1]!, 60);
    guard(keys[2]!, 60);
    const row = (await store.db.query('SELECT id, salt, hash FROM users WHERE name_key = $1', [id]))[0];
    const hash = await derive(b.password, row?.salt ?? 'x', 32);
    if (!row || !timingSafeEqual(hash, Buffer.from(row.hash, 'hex'))) {
      keys.forEach(fail);
      throw new GameError('暱稱或密碼不對', 401);
    }
    keys.slice(0, 2).forEach((k) => failures.delete(k));
    const s = sessionFor(row.id);
    await store.db.query(s.statement.sql, s.statement.params);
    res.setHeader('Set-Cookie', s.cookie);
    return meView(row.id);
  }

  /** 改玩家名稱：暱稱就是登入帳號，扣鑽、換名字、換帳號寫在同一筆交易。 */
  async function rename(userId: number, raw: unknown) {
    const name = cleanName(raw);
    needFree(name, userId);
    return act(userId, () => renameUser(game, userId, name), [{ sql: 'UPDATE users SET name_key = $2 WHERE id = $1', params: [userId, nameKey(name)] }]);
  }

  // ───────── 路由 ─────────

  const act = async (userId: number, fn: () => unknown, extra: Statement[] = []) => {
    const result = fn();
    await store.commit(game, extra);
    notify();
    return { result: result ?? null, me: meView(userId) };
  };

  const actions: Record<string, (uid: number, b: any) => unknown> = {
    'studio/found': (u, b) => void game.found(u, b.name, b.industry, b.motto ?? '', b.logo),
    'studio/rally': (u, b) => rally(game, u, b.own === true),
    'studio/settle': (u, b) => settleWind(game, u, b.own === true),
    'studio/logo': (u, b) => void game.setLogo(u, b.logo),
    'studio/rename': (u, b) => renameCompany(game, u, b.name),
    'studio/collect': (u) => game.collect(u),
    'studio/collect-all': (u) => game.collectAll(u),
    'studio/inject': (u, b) => game.inject(u, b.amount),
    'studio/hire': (u, b) => game.hire(u, b.dept, b.own === true),
    'studio/train': (u, b) => game.train(u, b.dept, b.own === true),
    'studio/move': (u, b) => game.move(u, b.person, b.to, b.own === true),
    'studio/fire': (u, b) => game.fire(u, b.person, b.own === true),
    'studio/assign': (u, b) => assign(game, u, b.id),
    'studio/bench': (u, b) => bench(game, u, b.id),
    'studio/swap': (u, b) => swap(game, u, b.id, b.to, b.pay),
    'studio/swap-staff': (u, b) => swapStaff(game, u, b.person, b.to, b.pay, b.own === true),
    'talent/sign': (u, b) => sign(game, u, b.id, b.pay),
    'talent/sign-many': (u, b) => signMany(game, u, b.ids),
    'talent/offer': (u, b) => offer(game, u, b.id, b.pay),
    'talent/drop': (u, b) => drop(game, u, b.id),
    'talent/buyout': (u, b) => buyout(game, u, b.id, b.pay),
    'talent/stir': (u, b) => stir(game, u, b.id),
    'talent/raise': (u, b) => raise(game, u, b.id, b.pay),
    'talent/raise-all': (u) => raiseAll(game, u),
    'talent/raise-everyone': (u, b) => raiseEveryone(game, u, b.pct, b.staff === true),
    'talent/renew': (u, b) => renew(game, u, b.id),
    'talent/study': (u, b) => study(game, u, b.id),
    'talent/stay': (u, b) => stay(game, u, b.id),
    'talent/let-go': (u, b) => letGo(game, u, b.id),
    'talent/lock': (u, b) => toggleLock(game, u, b.id),
    'talent/guard': (u, b) => setGuard(game, u, b.on),
    'studio/hours': (u, b) => setHours(game, u, b.hours),
    'studio/image': (u) => imageAd(game, u),
    'studio/bonus': (u, b) => bonusAll(game, u, b.pct, b.own === true),
    'studio/bonus-one': (u, b) => bonusPerson(game, u, b.person, b.pct, b.own === true),
    'talent/bonus': (u, b) => bonusPro(game, u, b.id, b.pct, b.own === true),
    'bank/borrow': (u, b) => borrow(game, u, b.amount),
    'bank/repay': (u, b) => repay(game, u, b.amount),
    'bank/auto': (u, b) => setAutoPay(game, u, b.on),
    'group/set': (u, b) => setGroup(game, u, b.name, b.logo),
    'deal/sell': (u, b) => setForSale(game, u, b.on),
    'deal/buy': (u, b) => buyCompany(game, u, b.companyId),
    'deal/fund': (u) => sellToFund(game, u),
    'studio/buyback': (u, b) => buyBack(game, u, b.pct, b.qty, b.seen),
    'studio/cashout': (u, b) => cashOut(game, u, b.pct, b.qty, b.seen),
    'battle/launch': (u, b) => void launch(game, u, b.companyId),
    'battle/vote': (u, b) => vote(game, u, b.id, b.side),
    'battle/campaign': (u, b) => campaign(game, u, b.id, b.side, b.amount),
    'battle/claim': (u, b) => claimShares(game, u, b.companyId),
    'media/buy': (u, b) => buyAd(game, u, b.companyId, b.up, b.plan as AdId, b.gem === true),
    'media/trace': (u) => investigate(game, u),
    'trick/use': (u, b) => playTrick(game, u, b.companyId, b.trick, b.seen),
    'trick/match': (u) => matchWar(game, u),
    'trick/hunt': (u, b) => huntMole(game, u, b.own === true),
    'mega/block': (u, b) => blockMega(game, u, b.id, b.seen),
    'mega/double': (u, b) => doubleMega(game, u, b.id),
    'gang/join': (u, b) => boycott(game, u, b.companyId, b.seen),
    'gang/coupon': (u, b) => coupon(game, u, b.own === true),
    'gang/report': (u, b) => publish(game, u, b.companyId, b.seen),
    'gang/books': (u, b) => openBooks(game, u, b.own === true),
    'trick/power': (u, b) => fixPower(game, u, b.own === true),
    'gov/donate': (u, b) => donate(game, u, b.party, b.amount, b.gem === true),
    'gov/audit': (u, b) => audit(game, u, b.companyId),
    'gov/strike': (u, b) => strike(game, u, b.companyId, b.kind),
    'gov/rush': (u) => rush(game, u),
    'gov/sick': (u) => sickLeave(game, u),
    'gov/propose': (u, b) => proposeLaw(game, u, b.kind),
    'gov/vote': (u, b) => castVote(game, u, b.yes),
    'gov/leak': (u, b) => leak(game, u, b.party),
    'gov/shield': (u) => shield(game, u),
    'gov/contract': (u) => contract(game, u),
    'gov/bailout': (u) => bailout(game, u),
    'pact/propose': (u, b) => propose(game, u, b.companyId),
    'pact/reply': (u, b) => replyPact(game, u, b.companyId, b.yes),
    'pact/break': (u, b) => betray(game, u, b.companyId),
    'shop/pass': (u) => buyPass(game, u),
    'shop/sprint': (u) => sprint(game, u),
    'shop/finish': (u) => finish(game, u),
    'shop/insure': (u) => insure(game, u),
    'studio/wage': (u, b) => void game.setWage(u, b.wage),
    'studio/build': (u, b) => game.build(u, b.own === true),
    'guide/skip': (u, b) => game.skipStep(u, b.step),
    'guide/end': (u) => game.endGuide(u),
    'studio/keep': (u, b) => keepPerson(game, u, b.person),
    'studio/release': (u, b) => releasePerson(game, u, b.person),
    'studio/handle': (u, b) => handle(game, u, b.choice, b.own === true),
    'studio/decide': (u, b) => game.decide(u, b.choice ?? null, b.own === true),
    'studio/ipo': (u, b) => game.ipo(u, b.pct),
    'studio/raise': (u, b) => game.raise(u, b.pct),
    trade: (u, b) => (b.side === 'short' ? openShort(game, u, b.companyId, b.qty, b.seen) : b.side === 'cover' ? coverShort(game, u, b.companyId, b.qty, b.seen) : game.trade(u, b.companyId, b.side, b.qty, b.seen)),
    'lever/open': (u, b) => openLever(game, u, b.companyId, b),
    'lever/close': (u, b) => closeLever(game, u, b.companyId),
    order: (u, b) => void game.placeOrder(u, b.companyId, b.side, b.qty, b.limit),
    'order/cancel': (u, b) => game.cancelOrder(u, b.id),
  };

  async function api(req: IncomingMessage, res: ServerResponse, path: string, query: URLSearchParams): Promise<unknown> {
    if (path === 'health') { const bad = broken(game); if (bad) throw new GameError('數值異常', 503); return { ok: true }; }
    if (req.method === 'POST') {
      const origin = req.headers.origin;
      if (!origin || (opts.origin ? origin !== opts.origin : origin.replace(/^https?:\/\//, '') !== req.headers.host)) throw new GameError('來源不符', 403);
      const b = await readBody(req);
      if (path === 'register') return register(req, res, b);
      if (path === 'login') return login(req, res, b);
      const uid = await currentUser(req);
      if (path === 'push/on') return push.on(uid, b);
      if (path === 'push/off') return push.off(uid, b.endpoint);
      if (path === 'logout') {
        await push.off(uid, b.endpoint); // 登出後這台裝置就不再收到通知
        await store.db.query('DELETE FROM sessions WHERE token_hash = $1', [sha(tokenOf(req)!)]);
        res.setHeader('Set-Cookie', cookie('', 0));
        return {};
      }
      if (path === 'user/rename') return rename(uid, b.name);
      if (path === 'pay/start') {
        guard(`pay:${uid}`, 20);
        fail(`pay:${uid}`); // 不是失敗，只是算次數：10 分鐘最多 20 張訂單
        return pay.start(uid, b.pack, opts.origin ?? origin);
      }
      if (path === 'shop/redeem') return redeem(uid, b.code);
      if (Object.hasOwn(actions, path)) return act(uid, () => { const r = game.at(b.at, () => actions[path]!(uid, b)); dailyFavor(game, uid); return r; }); // at：對哪一間公司做
      throw new GameError('沒有這個功能', 404);
    }
    if (req.method !== 'GET') throw new GameError('不支援的方法', 405);
    const uid = await currentUser(req);
    const id = Number(query.get('id'));
    switch (path) {
      case 'me': return meView(uid);
      case 'away': return away(uid);
      case 'today': { const u = game.user(uid); return { from: u.dayWorth, to: game.networth(uid), why: await why(u, u.day, 'day') }; }
      case 'market': return marketView();
      case 'arena': return arenaView(uid);
      case 'company': return companyDetail(id, uid);
      case 'history': return history(id, query.get('range') ?? '');
      case 'sparks': return sparks();
      case 'worth': return worthHistory(uid, query.get('range') ?? '');
      case 'ranking': return {
        now: game.ranking(),
        past: (await store.db.query('SELECT week, rank, user_id, name, growth, networth FROM weeks WHERE rank <= 3 ORDER BY week DESC, rank LIMIT 24')).map(({ user_id, ...r }) => ({ ...r, name: game.users.get(user_id)?.name ?? r.name })), // 改過名的顯示現在的名字
        lord: game.meta.lord && { userId: game.meta.lord.id, name: game.users.get(game.meta.lord.id)?.name ?? '', since: game.meta.lord.since },
      };
      case 'news': return (await store.db.query('SELECT data FROM events ORDER BY id DESC LIMIT 60')).map((r) => r.data);
      case 'push': return { key: await push.publicKey() };
      case 'pool': return poolView(game, game.user(uid));
      case 'ledger': return (await store.db.query('SELECT data FROM ledger WHERE user_id = $1 ORDER BY id DESC LIMIT 100', [uid]))
        .map((r) => ({ ...r.data, company: game.companies.get(r.data.companyId)?.name ?? '' }));
      case 'pay': return pay.view(uid);
      case 'gains': return gainsOf(store.db, game, uid);
      case 'logs': return (await store.db.query('SELECT data FROM logs WHERE user_id = $1 ORDER BY id DESC LIMIT 120', [uid])).map((r) => r.data);
      default: throw new GameError('沒有這個功能', 404);
    }
  }

  async function stream(req: IncomingMessage, res: ServerResponse) {
    const uid = await currentUser(req);
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n');
    if (game.meta.now - game.user(uid).seen.t >= 10 * MINUTE) unread.set(uid, Date.now() + 15_000);
    streams.set(res, uid);
    res.on('close', () => streams.delete(res));
  }

  async function serveStatic(res: ServerResponse, path: string) {
    const root = opts.staticDir!;
    let file = normalize(join(root, decodeURIComponent(path)));
    if (file !== root && !file.startsWith(root + sep)) throw new GameError('找不到檔案', 404);
    let ok = await stat(file).then((s) => s.isFile(), () => false);
    if (!ok) {
      if (extname(path)) throw new GameError('找不到檔案', 404);
      file = join(root, 'index.html');
      ok = await stat(file).then((s) => s.isFile(), () => false);
      if (!ok) throw new GameError('找不到檔案', 404);
    }
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      ...(opts.production && { 'Strict-Transport-Security': 'max-age=31536000' }),
      'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
    });
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://x');
      // 正式站由 Cloudflare 處理 HTTPS；用 http 開啟的訪客轉到正式網址，否則登入 Cookie 不會生效
      if (opts.production && opts.origin && String(req.headers['cf-visitor'] ?? '').includes('"http"')) {
        res.writeHead(301, { Location: opts.origin + url.pathname });
        return void res.end();
      }
      if (url.pathname === '/api/stream' && req.method === 'GET') return await stream(req, res);
      if (url.pathname === '/api/pay/notify' && req.method === 'POST') { // 綠界的伺服器送來的，沒有登入也沒有 Origin，靠檢查碼確認
        const answer = await pay.notify(Object.fromEntries(new URLSearchParams(await readText(req))));
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        return void res.end(answer);
      }
      if (url.pathname.startsWith('/api/')) {
        const data = JSON.stringify(await api(req, res, url.pathname.slice(5), url.searchParams));
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        return void res.end(data);
      }
      if (!opts.staticDir) throw new GameError('找不到檔案', 404);
      await serveStatic(res, url.pathname);
    } catch (e) {
      const known = e instanceof GameError;
      if (!known) console.error(e);
      if (res.headersSent) return void res.destroy();
      res.writeHead(known ? e.status : 500, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: known ? e.message : '伺服器出錯了，請稍後再試' }));
    }
  });

  return {
    server, tick,
    closeStreams: () => { for (const res of streams.keys()) res.end(); },
  };
}

async function readText(req: IncomingMessage) {
  let text = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 10_000) throw new GameError('資料太大', 413);
  }
  return text;
}
async function readBody(req: IncomingMessage): Promise<any> {
  const text = await readText(req);
  try {
    const b = JSON.parse(text || '{}');
    if (b && typeof b === 'object' && !Array.isArray(b)) return b;
  } catch { /* 下面統一回報 */ }
  throw new GameError('資料格式不對');
}
