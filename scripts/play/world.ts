// 多人試玩場：時間加速，大家都按「下一回合」後才往前跳。改規則後用來實際對戰。
// 用法：node scripts/play/world.ts <埠> <老手名單> <新手名單> <天數> [種子]。老手的公司會先自動經營 5 天；名單用逗號分隔，沒有就寫 -。
import { appendFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { scryptSync } from 'node:crypto';
import { DAY, HOUR, headcount, seats, type DeptId, type IndustryId } from '../../shared/economy.ts';
import { createApp } from '../../server/app.ts';
import { openEmbedded } from '../../server/db.ts';
import { GameError, broken, makeRng } from '../../server/game.ts';
import * as money from '../../server/money.ts';
import * as politics from '../../server/politics.ts';
import * as roster from '../../server/roster.ts';
import * as career from '../../server/career.ts';
import { Store } from '../../server/store.ts';

const list = (s?: string) => (s && s !== '-' ? s.split(',') : []), port = Number(process.argv[2]), vets = list(process.argv[3]), fresh = list(process.argv[4]), days = Number(process.argv[5] ?? 8), names = [...vets, ...fresh], WARM = vets.length ? 5 : 0;
const store = new Store(await openEmbedded()), g = await store.load(Date.now() - WARM * DAY, makeRng(Number(process.argv[6] ?? 1))), log = join(import.meta.dirname, `../../data/play-${port}.log`);
let start = g.meta.now;
writeFileSync(log, '');
const note = (s: string) => appendFileSync(log, `[第${((g.meta.now - start) / DAY).toFixed(2)}天] ${s}\n`), attempt = (f: () => unknown) => { try { f(); return true; } catch (e) { if (e instanceof GameError) return false; throw e; } };
const complain = console.error;
console.error = (...a) => { note(`伺服器錯誤：${a.map((x) => (x instanceof Error ? x.stack : String(x))).join(' ')}`); complain(...a); };
const hash = scryptSync('password-1', 'aa', 32).toString('hex'), bots = ['機器小美', '機器大雄', '機器阿土'], auto = new Set<number>();
for (const [i, n] of [...vets, ...bots].entries()) {
  const u = g.addUser(n); u.taught = true;
  await store.commit(g, [{ sql: 'INSERT INTO users (id,name_key,salt,hash,data) VALUES ($1,$2,$3,$4,$5::jsonb)', params: [u.id, n.toLowerCase(), 'aa', hash, JSON.stringify(u)] }]);
  g.found(u.id, `${n}商行`.slice(0, 8), (['food', 'tech', 'farm', 'show', 'energy', 'ship', 'bio'] as IndustryId[])[i % 7]);
  auto.add(u.id);
}
/** 自動經營：一般玩家的打法。 */
function autopilot(id: number) {
  const u = g.user(id), botNo = bots.indexOf(u.name);
  g.touch(id);
  if (!g.studioOf(id)) attempt(() => g.found(id, `重生${Math.floor(g.rng.uniform() * 999)}`, 'food'));
  if (u.resumes >= 10) roster.draw(g, id, 10);
  for (const c of g.studiosOf(id)) g.at(c.id, () => {
    attempt(() => g.collect(id));
    if (c.totalProfit < 3000) attempt(() => g.inject(id, 40_000));
    if (c.offer && !process.env.E2E) attempt(() => g.decide(id, 0)); // 瀏覽器測試不賭，免得主角公司剛好倒閉
    for (const t of Object.keys(u.talents)) attempt(() => g.assign(id, t));
    { const best = career.worthSigning(g, u, c).map((m) => m.id); if (best.length) attempt(() => career.signMany(g, id, best)); }
    for (let n = 0; n < 15; n++) if (headcount(c) >= seats(c.floors) ? !attempt(() => g.build(id)) && !attempt(() => g.train(id, g.rng.uniform() < 0.6 ? 'sales' : 'rd')) : !attempt(() => g.hire(id, (['sales', 'sales', 'rd', 'mkt', 'hr'] as DeptId[])[headcount(c) % 5]))) break;
    attempt(() => g.ipo(id, 0.3));
    if (botNo < 0) return;
    if (botNo === 1) attempt(() => g.raise(id, 0.2));
    if (botNo === 2 && !c.loan) attempt(() => money.borrow(g, id, Math.floor(money.creditLeft(g, c) * 0.8)));
    const foes = g.active().filter((x) => x.kind === 'studio' && x.status === 'listed' && x.ownerId !== id && !auto.has(x.ownerId!));
    if (foes.length && g.rng.uniform() < 0.15) attempt(() => politics.buyAd(g, id, g.pick(foes).id, false, 'whisper'));
    for (const { p } of politics.pactsOf(g, c)) if (!p.ok && p.by !== c.id) attempt(() => politics.replyPact(g, id, p.by, true));
  });
}
for (let h = 0; h < WARM * 24; h += 8) { for (const id of auto) autopilot(id); g.advance(start + (h + 8) * HOUR, 5 * 60_000); }
for (const n of vets) auto.delete([...g.users.values()].find((u) => u.name === n)!.id);
start = g.meta.now;
await store.commit(g, [], true);

if (process.env.E2E) { // 瀏覽器測試用：把各種狀態一次擺好，主角是第一位老手
  const [a, b, c] = vets.map((n) => [...g.users.values()].find((u) => u.name === n)!), [fa, fb, fc] = [a, b, c].map((u) => g.studioOf(u!.id)!);
  for (const f of [fa!, fb!, fc!]) if (f.status !== 'listed') { f.floors = Math.max(5, f.floors); g.ipo(f.ownerId!, 0.3); }
  for (const u of [a!, b!, c!]) { u.cash += 5_000_000; u.purse += 300_000; u.favor = 12; u.guard = false; u.locks = []; u.poachedAt = 0; }
  for (const f of [fa!, fb!, fc!]) { f.listedAt -= 9 * DAY; f.dealAt = 0; f.treasury += 200_000; f.lastRaise = 1; f.offer = null; f.nextOffer = Infinity; }
  fb!.founderShares = Math.floor(fb!.shares * 0.44);
  g.setHolding(c!.id, fb!.id, Math.round(fb!.shares * 0.16), 9000);
  money.launch(g, c!.id, fb!.id);
  g.at(fc!.id, () => money.setForSale(g, c!.id, true));
  c!.talents.newton = 1; c!.away = c!.away.filter((x) => x !== 'newton'); for (const u of g.users.values()) if (u !== c && roster.holds(u, 'newton')) roster.lose(g, u, 'newton');
  fc!.people.splice(0, 1); g.recount(fc!); if (!g.working(c!.id).has('newton')) g.at(fc!.id, () => attempt(() => g.assign(c!.id, 'newton'))); c!.moved.newton = 0;
  c!.bonds.newton = { loy: 60, until: 0 }; for (const id of ['curie', 'million']) for (const u of g.users.values()) if (roster.holds(u, id)) roster.lose(g, u, id);
  b!.talents.million = 2; b!.away = b!.away.filter((x) => x !== 'million'); fb!.people.splice(0, 1); g.recount(fb!); g.at(fb!.id, () => attempt(() => g.assign(b!.id, 'million'))); b!.bonds.million = { loy: 60, until: g.meta.now + 5 * DAY }; b!.moved.million = 0; fa!.floors++;
  a!.leads = [{ talent: 'newton', from: c!.id, until: g.meta.now + DAY }, { talent: 'million', from: b!.id, until: g.meta.now + DAY }, { talent: 'curie', from: 0, until: g.meta.now + DAY, mood: 1, left: 3 }]; a!.resumes = 12; g.addGems(a!, 2000, '測試');
  setInterval(() => { g.advance(Math.max(g.meta.now, Date.now())); app.tick(); }, 1000);
}
const app = createApp(g, store, { inviteCode: 'play', staticDir: join(import.meta.dirname, '../../dist') }), push = g.onEvent;
g.onEvent = (e) => { push(e); if (!['meme', 'industry', 'company', 'rumor', 'gossip', 'surge', 'floor'].includes(e.kind)) note(e.text); };
let round = 0, waiting = new Map<string, (r: object) => void>(), timer: NodeJS.Timeout | null = null;
const gone = new Set<string>(), day = () => (g.meta.now - start) / DAY, over = () => day() >= days, ready = () => names.every((n) => waiting.has(n) || gone.has(n));
async function next() {
  if (timer) clearTimeout(timer);
  timer = null;
  const here = [...waiting.keys()], reply = [...waiting.values()], end = g.meta.now + 8 * HOUR;
  waiting = new Map();
  round++;
  for (const id of auto) autopilot(id);
  while (g.meta.now < end) g.advance(Math.min(end, g.meta.now + 5 * 60_000));
  await store.commit(g, [], true);
  if (broken(g)) note(`數字壞掉：${broken(g)}`);
  note(`回合 ${round}｜${g.ranking().sort((a, b) => b.networth - a.networth).map((r) => `${r.name} ${Math.round(r.networth / 1000)}k`).join('、')}`);
  for (const f of reply) f({ round, day: Number(day().toFixed(2)), over: over(), missed: names.filter((n) => !here.includes(n) && !gone.has(n)) });
}
createServer((q, r) => {
  const [, path, name = ''] = decodeURIComponent(q.url!).split('/'), send = (x: object) => { r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify(x)); };
  if (path === 'gems') { const u = [...g.users.values()].find((x) => x.name === name); if (u && !u.gems) g.addGems(u, 1000, '試玩贈送'); return send({ ok: true }); }
  if (path === 'quit') { gone.add(name); send({ ok: true }); if (waiting.size && ready()) void next(); return; }
  if (path !== 'next' || !names.includes(name)) return send({ round, day: day(), over: over(), waitingFor: names.filter((n) => !waiting.has(n) && !gone.has(n)) });
  if (over()) return send({ over: true });
  waiting.set(name, send);
  if (ready()) void next(); else timer ??= setTimeout(() => void next(), 6 * 60_000);
}).listen(port + 1, '127.0.0.1');
app.server.listen(port, '127.0.0.1', () => console.log('ready', port));
