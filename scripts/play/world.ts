// 多人試玩場：時間加速，大家都按「下一回合」後才往前跳。改規則後用來實際對戰。
// 用法：node scripts/play/world.ts <埠> <老手名單> <新手名單> <天數> [種子]。老手的公司會先自動經營 5 天；名單用逗號分隔，沒有就寫 -。
import type { TowerId } from '../../shared/perks.ts';
import { appendFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { scryptSync } from 'node:crypto';
import { CAREER } from '../../shared/career.ts';
import { CFG, DAY, HOUR, headcount, seats, type DeptId, type IndustryId } from '../../shared/economy.ts';
import { createApp } from '../../server/app.ts';
import { openEmbedded } from '../../server/db.ts';
import { payConfig } from '../../server/ecpay.ts';
import { sellOff } from '../../server/owe.ts';
import { GameError, broken, makeRng, type Bought } from '../../server/game.ts';
import * as money from '../../server/money.ts';
import * as politics from '../../server/politics.ts';
import * as pros from '../../server/pros.ts';
import { openShort } from '../../server/short.ts';
import { delist } from '../../server/delist.ts';
import { GAMBLES } from '../../server/gambles.ts';
import { tipPrice } from '../../server/insider.ts';
import { announce } from '../../server/mega.ts';
import { spawnBull, spawnSwan } from '../../server/waves.ts';
import { cope, recruit } from '../bot.ts';
import { TROUBLES, startTrouble } from '../../server/troubles.ts';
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
  for (const c of g.studiosOf(id)) g.at(c.id, () => {
    attempt(() => g.collect(id));
    if (c.totalProfit < 3000) attempt(() => g.inject(id, 40_000));
    if (c.offer && !process.env.E2E) attempt(() => g.decide(id, 0)); // 瀏覽器測試不賭，免得主角公司剛好倒閉
    cope(g, u, c);
    recruit(g, u, c);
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
  for (const f of [...g.companies.values()].filter((x) => x.kind === 'studio' && x.status === 'private')) { f.floors = Math.max(5, f.floors); g.at(f.id, () => g.ipo(f.ownerId!, 0.3)); }
  for (const f of g.companies.values()) if (f.kind === 'studio') f.listedAt = Math.min(f.listedAt, g.meta.now - 9 * DAY); // 剛上市的不能打，測試時全部算上市很久了
  for (const u of [a!, b!, c!]) { u.cash += 5_000_000; u.favor = 12; u.guard = false; u.poachedAt = 0; }
  for (const f of [fa!, fb!, fc!]) { f.dealAt = 0; f.treasury += 200_000; f.lastRaise = 1; f.offer = null; f.nextOffer = Infinity; f.trouble = null; f.nextTrouble = Infinity; f.due = 0; }
  const topic = GAMBLES.findIndex((x) => x.title === process.env.OFFER); if (topic >= 0) fa!.offer = { gamble: topic, until: g.meta.now + 5 * HOUR, base: GAMBLES[topic]!.tip ? tipPrice(g, fa!.ema * 10) : Math.round((GAMBLES[topic]!.small ? CFG.offerSmallBet : 1) * fa!.ema * 10) }, fa!.cold = Number(process.env.COLD ?? 0); // 看某一題抉擇的畫面：OFFER=題目
  startTrouble(g, fa!, TROUBLES.findIndex((t) => t.title === '勞檢員來了')); fa!.nextTrouble = Infinity;
  fb!.founderShares = Math.floor(fb!.shares * 0.44);
  g.setHolding(c!.id, fb!.id, Math.round(fb!.shares * 0.16), 9000);
  money.launch(g, c!.id, fb!.id);
  g.at(fc!.id, () => money.setForSale(g, c!.id, true));
  // 人才：居裡夫人在找工作、牛蹲在大寶那裡沒有合約、百萬業務在小魚那裡有合約、話很多的業務主動來應徵、愛因斯袒是阿德的人
  const stage = (talent: string, o: Partial<pros.Pro>) => { const same = g.meta.pros.filter((p) => p.talent === talent); for (const p of same) pros.leave(g, p, false); const p = same[0] ?? (g.meta.pros.push({ ...structuredClone(g.meta.pros.find((x) => x.talent === 'curie')!), id: ++g.meta.serial, talent }), g.meta.pros.at(-1)!); Object.assign(p, { xp: 30, since: 0, ...o }); return p; };
  for (const f of [fa!, fb!, fc!]) f.floors += 2;
  Object.assign(fa!, { floors: Math.max(8, fa!.floors), brand: 92, tired: 20 }); // 主角達到傳說人才的條件；小魚沒有
  stage('curie', {}); stage('newton', { owner: c!.id, at: fc!.id, pay: 20, loy: 30, term: 0 }); stage('million', { owner: b!.id, at: fb!.id, pay: 12, loy: 70, term: g.meta.now + 5 * DAY }); stage('einstein', { owner: a!.id, at: fa!.id, pay: 20, loy: 55, term: g.meta.now + 3 * DAY });
  if (!g.meta.pros.some((p) => p.talent === 'talker' && p.owner === null && p.at === null)) g.meta.pros.push({ ...g.meta.pros.find((p) => p.talent === 'curie')!, id: ++g.meta.serial, talent: 'talker', no: {} });
  for (const p of g.meta.pros) if (p.owner === a!.id && p.talent === 'talker') pros.leave(g, p, false);
  g.meta.pros.find((p) => p.talent === 'talker' && p.owner === null && p.at === null)!.eye = { user: a!.id, until: g.meta.now + 6 * HOUR };
  stage('gossip', { owner: a!.id, at: null, pay: 4, loy: 60, term: g.meta.now + 5 * DAY, idle: g.meta.now - 19 * HOUR }); // 簽了約，在家等座位
  g.meta.pros.push({ ...structuredClone(g.meta.pros.find((p) => p.talent === 'gossip' && p.owner === a!.id)!), id: ++g.meta.serial, owner: b!.id, at: fb!.id, loy: 45, idle: 0 }); // 小魚也有一位一樣的
  // 名字一樣的人才：主角已經有兩位電話殺手，人才池裡有好幾位正在找工作，小魚那裡也有兩位；星數、薪水都不同
  const phone = g.meta.pros.find((p) => p.talent === 'gossip' && p.owner === a!.id)!, more = (o: Partial<pros.Pro>) => g.meta.pros.push({ ...structuredClone(phone), talent: 'phone', id: ++g.meta.serial, owner: null, at: null, idle: 0, term: 0, no: {}, ...o });
  g.meta.pros = g.meta.pros.filter((p) => p.talent !== 'phone');
  for (const [xp, pay] of [[110, 14], [30, 11]] as const) more({ xp, pay, owner: a!.id, at: fa!.id, loy: 60, term: g.meta.now + 6 * DAY });
  for (const [xp, mood] of [[0, 1.02], [30, 1.1], [110, 1.2], [280, 1.3], [0, 1.33]] as const) more({ xp, mood, free: g.meta.now });
  for (const [xp, pay] of [[280, 24], [30, 9]] as const) more({ xp, pay, owner: b!.id, at: fb!.id, loy: 65, term: g.meta.now + 4 * DAY });
  // 合約快到期：一位可能不續約（在「要你決定」），通知也發一次
  const lapse = stage('meme', { owner: a!.id, at: fa!.id, pay: 9, loy: 36, term: g.meta.now + 20 * HOUR }); lapse.told = lapse.term; g.notice(a!.id, `${pros.nameOf(lapse)}的合約再 20 小時到期，他可能不續約，可以先續約或加薪`, 'down', { tab: 'talent', pro: lapse.id });
  // 離職：兩名員工想走（一個留得住、一個留不住），一位人才很想走
  fa!.people.push(...[0, 1].map(() => ({ id: fa!.nextPerson++, d: 'sales' as const }))); g.recount(fa!);
  fa!.leaving = fa!.people.slice(-2).map((x, i) => ({ id: x.id, until: g.meta.now + 9 * HOUR, level: i ? 2 as const : 0 as const, why: i ? '他要回家接手阿公的橘子園' : '房東漲房租了，他也想漲', up: i ? 0 : 1.5 }));
  stage('retired', { owner: a!.id, at: fa!.id, pay: 9, loy: 30, term: 0, quit: 14, level: 1, why: '他說公司的咖啡一直都是溫的', contest: { why: 'quit', until: g.meta.now + 11 * HOUR, offers: [] } });
  // 主角的稀有人才留幾個空位（少一位換給合約快到期的人），才簽得了新的人；自動經營的結果每次改規則都會變，不能靠運氣
  for (const p of g.meta.pros.filter((x) => x.owner === a!.id && pros.rarityOf(x) === 'R' && !['phone', 'gossip', 'retired', 'meme'].includes(x.talent)).slice(CAREER.most.R - 8)) pros.leave(g, p, false);
  pros.syncAll(g); g.addGems(a!, 2000, '測試');
  // SKILLS=1：主角有兩間公司、成立集團，請了幾位股票、分公司、集團專長的人才，用來看新專長的畫面
  if (process.env.SKILLS) {
    g.found(a!.id, '阿德分店', 'farm'); const f2 = g.studiosOf(a!.id)[1]!; f2.floors = 4; g.recount(f2); a!.cash += 1e6; money.setGroup(g, a!.id, '阿德集團', { i: 'crown', c: 1, s: 2 });
    for (const [talent, at] of [['lubuwei', fa!], ['zhenghe', fa!], ['treasurer', fa!], ['saiweng', f2], ['expander', f2], ['lunch', f2]] as const) { const p = g.meta.pros.find((x) => x.talent === talent && x.owner === null) ?? (g.meta.pros.push({ ...structuredClone(g.meta.pros.find((x) => x.talent === 'curie')!), id: ++g.meta.serial, talent }), g.meta.pros.at(-1)!); Object.assign(p, { xp: 110, owner: a!.id, at: at.id, pay: 30, loy: 78, term: g.meta.now + 5 * DAY, rest: 0, idle: 0, contest: null, eye: null }); }
    pros.syncAll(g);
  }
  if (process.env.BIG) { fa!.dept.sales.lv = fa!.dept.rd.lv = 13; fa!.floors = 12; fa!.treasury = 2_200_000; const cut = 3000 / fa!.shares; fa!.shares = Math.round(fa!.shares * cut); fa!.founderShares = Math.round(fa!.founderShares * cut); for (const m of g.holdings.values()) m.delete(fa!.id); g.recount(fa!); fa!.ema = g.rate(fa!); fa!.lp = fa!.mean = Math.log(g.fairValue(fa!) / fa!.shares); fa!.offer = { gamble: 0, until: g.meta.now + 5 * HOUR, base: Math.round(fa!.ema * 10) }; } // BIG=1：主角的公司股價超過 1,000，看市值明細、抉擇金額、加蓋與升級的價錢
  if (process.env.FORCE) for (const f of g.active()) if (f.kind === 'npc') Object.assign(f, { bulls: 0.06, bears: 0.24 }); // FORCE=1：每一檔都有人做多、更多人做空，看多空力道
  if (process.env.OWED) Object.assign(c!, { owed: 24_000, cash: 0 }); // OWED=1：大寶有槓桿欠款，看欠款卡和還款
  if (process.env.DEBT) Object.assign(fa!, { treasury: -Math.round(money.creditBase(g, fa!) * Number(process.env.DEBT)), pending: 0, debtUntil: g.meta.now + 9 * HOUR }); // DEBT=0.3：主角的公司現金負到市值的三成，看銀行頁怎麼借來補
  if (process.env.RING) { // RING=1：主角開著賺錢的槓桿單，小魚買過同一檔的好消息，而且兩人兩天內已經配合過兩次；一平倉就被抓內線交易
    const f = g.active().find((x) => x.kind === 'npc' && !g.holding(a!.id, x.id).qty)!, p = g.price(f), t = g.meta.now;
    a!.cash = Math.max(a!.cash, 60_000); a!.levers[f.id] = { dir: 1, times: 50, qty: Math.floor(100_000 / p), margin: 2000, entry: p * 0.94, paid: 0, at: t - 25 * 60_000, fed: t, warned: false };
    g.meta.ads.push({ id: ++g.meta.serial, t: t - 24 * 60_000, buyer: b!.id, target: f.id, up: true, hit: 0.06, caught: false, known: false });
    for (const [k, gain] of [[9, 5200], [20, 3100]] as const) g.meta.ring.push({ a: a!.id, b: b!.id, t: t - k * HOUR, gain, deal: ++g.meta.serial });
  }
  if (process.env.SOLD) { Object.assign(c!, { owed: g.worthParts(c!.id).stocks + 100_000, cash: 0 }); sellOff(g, c!); } // SOLD=1：大寶槓桿賠光現金和股票，公司股份被賣掉一部分
  // 下市與倒閉：主角被打掉一些信心，機器大雄收到下市警告，機器阿土已經下市。DOOM=1 時改成主角收到警告、小魚正在還債
  const firm = (n: string) => [...g.companies.values()].find((f) => f.name === `${n}商行`)!, warn = (f: typeof fa) => Object.assign(f!, { trust: 24, warnUntil: g.meta.now + 15 * HOUR });
  fa!.trust = 62; warn(firm('機器大雄')); delist(g, firm('機器阿土'));
  if (process.env.DOOM) { const f = firm('機器大雄'); for (const p of g.meta.pros) if (['million', 'newton'].includes(p.talent) && p.owner !== null) Object.assign(p, { owner: f.ownerId, at: f.id, loy: 60, since: 0, term: g.meta.now + 5 * DAY }); pros.syncAll(g); }
  if (process.env.DOOM) { g.meta.battles = []; warn(fa); delist(g, fb!); fb!.treasury = Math.round(fb!.wind!.owe * 0.4); b!.cash = 5000; }
  // TRICK=1：主角的公司正被拉電源、削價搶客、有臥底，看怎麼擋；機器大雄跟主角同產業，可以對它用六招
  if (process.env.TRICK) { const f = firm('機器大雄'), { now } = g.meta; g.meta.battles = []; f.industry = fb!.industry; f.trust = 80; f.warnUntil = 0; f.trouble = null; f.nextTrouble = Infinity; fa!.plot = { war: { by: f.id, from: f.ownerId!, cut: 0.25, until: now + 12 * HOUR, met: false }, dark: { from: now, until: now + 2 * HOUR }, moles: [{ by: f.ownerId!, until: now + DAY }], log: [] }; g.addBuff(fa!, '被削價搶客', -0.25, 12); a!.cash = Math.max(a!.cash, 500_000); }
  // GANG=1：主角的公司被兩個人抵制、又被發放空報告；機器大雄正被小魚抵制，主角已經做空它，可以加入抵制、發報告
  if (process.env.GANG) {
    const f = firm('機器大雄'), h = firm('機器小美'), { now } = g.meta; g.meta.battles = []; Object.assign(f, { trust: 80, warnUntil: 0, fansUntil: 0 }); fa!.fansUntil = 0; g.meta.ads = [];
    fa!.gang = { ...fa!.gang, boycott: { until: now + 20 * HOUR, who: [f.ownerId!, h.ownerId!] }, report: { by: f.ownerId!, at: now - 2 * HOUR, due: now + 10 * HOUR, open: false, done: 0, won: false } }; g.addBuff(fa!, '全城抵制', -0.08, 20);
    f.gang = { ...f.gang, boycott: { until: now + 21 * HOUR, who: [b!.id] } }; g.addBuff(f, '全城抵制', -0.04, 21);
    a!.cash = 500_000; g.setHolding(a!.id, f.id, 0, 0); f.lendAt = 0; attempt(() => openShort(g, a!.id, f.id, Math.ceil(g.float(f) * 0.03)));
  }
  // CHEER=1：離全城聲援多近。機器小美被小魚打中一次、機器大雄正在被聲援、小魚的公司聲援剛結束但跌滿了
  if (process.env.CHEER) {
    const { now } = g.meta, m = firm('機器小美'), d = firm('機器大雄'), hit = (target: number, buyer: number, ago: number, x: number) => g.meta.ads.push({ id: ++g.meta.serial, t: now - ago * HOUR, buyer, target, up: false, hit: x, caught: false, known: false });
    g.meta.ads = []; g.meta.audits = []; g.meta.battles = []; a!.cash = 500_000; for (const f of [m, d, fb!]) Object.assign(f, { trust: 80, warnUntil: 0, fansUntil: 0 });
    hit(m.id, b!.id, 2, 0.16); hit(d.id, b!.id, 3, 0.15); hit(d.id, c!.id, 2, 0.2); d.fansUntil = now + 2 * HOUR + 10 * 60_000; hit(fb!.id, c!.id, 7, 0.3); hit(fb!.id, d.ownerId!, 6, 0.2); fb!.fansUntil = now - HOUR;
  }
  // 大事件：MEGA＝幾秒後揭曉，預設 90 分鐘；主角有持股，才看得到輸贏
  g.meta.mega = null; g.meta.megaDone = null; g.meta.drifts = g.meta.drifts.filter((d) => d.target !== 'price'); g.meta.nextMega = Infinity;
  const mega = announce(g, Math.max(g.meta.now, Date.now()) + Number(process.env.MEGA ?? 5400) * 1000)!;
  attempt(() => g.trade(a!.id, mega.companyId, 'buy', 500));
  // 黑天鵝與牛市：平常不排；WAVE=swan 或 bull 時幾秒後發快報，大事件先收起來
  Object.assign(g.meta, { nextSwan: Infinity, nextBull: Infinity, swan: null, bull: null, shock: null, wave: null, tips: [] }); // 剛有大消息或凶兆時不能開槓桿，先清掉
  if (process.env.WAVE) {
    g.meta.mega = null;
    g.meta.drifts = []; g.meta.queue = [];
    const from = g.meta.now, r = (process.env.WAVE === 'bull' ? spawnBull : spawnSwan)(g), start = Math.max(from, Date.now()), wait = Number(process.env.WAIT ?? 40) * 1000, late = start + wait - r.end; // 壓縮到 WAIT 秒內漲完或跌完，然後發布
    for (const d of g.meta.drifts) { d.perMs *= (d.until - d.from!) / wait; d.from = start; d.until = start + wait; }
    for (const q of g.meta.queue) q.t += late;
    for (const x of [g.meta.swan, g.meta.bull]) if (x) x.from += late;
    for (const f of g.active()) f.dayOpen = g.price(f); // 今天的漲跌從現在算起，看得出是不是全部一起動
    g.meta.index.open = g.meta.index.v;
  }
  // 已實現損益：賺一筆、賠一筆（賣很多，有大量交易費）、一筆舊紀錄推不出成本
  const held = g.active().filter((f) => f.kind === 'npc' && f.id !== mega.companyId).slice(-3);
  for (const [i, f] of held.entries()) { const qty = [800, Math.floor(g.float(f) * 0.04), 200][i]!; g.setHolding(a!.id, f.id, qty, Math.round(qty * g.price(f) * [0.8, 1.15, 1][i]!), [[g.meta.now - 50 * HOUR, g.meta.now - 3 * HOUR], [g.meta.now - 20 * HOUR, g.meta.now - 20 * HOUR], null][i] as Bought); attempt(() => g.trade(a!.id, f.id, 'sell', Math.ceil(qty / 2))); if (i === 2) { const r = g.dirty.ledger.at(-1)!; r.cost = null; delete r.quote; } }
  g.credit(a!.id, 126.4, 'dividend', held[0]!, 400); g.credit(a!.id, 3.27, 'dividend', held[2]!, 100);
  if (process.env.PASS) { // PASS=1：主角有老闆月卡；小魚和機器大雄的大樓也換了外觀。PASS=end：月卡剛到期
    const t = g.meta.now; a!.passUntil = process.env.PASS === 'end' ? t : t + 20 * DAY; a!.gems = 620; fa!.tower = (process.env.TOWER ?? 'palace') as TowerId; fb!.ownerId !== a!.id && (b!.passUntil = t + 9 * DAY, fb!.tower = 'neon'); const big = firm('機器大雄'); if (big.ownerId) { g.user(big.ownerId).passUntil = t + 9 * DAY; big.tower = 'gold'; }
  }
  if (process.env.BROKE) a!.cash = Number(process.env.BROKE); // BROKE=3000：主角的個人現金是這麼多，可以是負的，看買新聞等按鈕怎麼寫
  await store.commit(g, [], true);
  setInterval(() => { g.advance(Math.max(g.meta.now, Date.now())); app.tick(); }, 1000);
}
const app = createApp(g, store, { inviteCode: 'play', pay: process.env.NOPAY ? null : payConfig({ ECPAY_STAGE: 'true' }, false).pay, staticDir: join(import.meta.dirname, '../../dist') }), push = g.onEvent;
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
