// 人才池：六種狀態、直接談、公開搶人、挖角、強制收買、挑撥、離職、升星。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ARENA } from '../shared/arena.ts';
import { CAREER, askPay, careOf, dealChance, fairPay, lowRatio, mostOf, offerParts, offerScore, payToBeat, proItch, signingOf, starOf, wantsOf } from '../shared/career.ts';
import { DAY, HOUR, INDUSTRY_IDS, floorTimeMs, headcount, moveCost, newStaffing, round2, seats, studioRate, talentValue, trainCost } from '../shared/economy.ts';
import { GOALS } from '../shared/goals.ts';
import { SKILL_CAP, TALENTS, basePay, skillSum, type Member } from '../shared/talents.ts';
import { Game, GameError, makeRng, type User } from '../server/game.ts';
import * as pros from '../server/pros.ts';
import { stage } from './help.ts';

const throws = (fn: () => unknown, msg: RegExp) => assert.throws(fn, (e) => e instanceof GameError && msg.test(e.message));
const world = (seed = 1) => { const g = new Game(makeRng(seed)); g.seed(Date.UTC(2026, 11, 23, 4), 2 * HOUR); return g; };
function boss(g: Game, name: string, floors = 8) {
  const u = g.addUser(name), c = g.found(u.id, `${name}公司`, 'food');
  c.floors = floors; u.createdAt -= 30 * DAY; // 不在新人保護期
  for (let i = 0; i < 20; i++) c.people.push({ id: c.nextPerson++, d: i % 3 ? 'sales' : 'rd' });
  g.recount(c); g.ipo(u.id, 0.2); c.listedAt -= 30 * DAY; c.treasury = 1e6; c.brand = 90; c.nextTrouble = Infinity; u.cash = 1e6; u.goals = GOALS.map((x) => x.id);
  return { u, c };
}
function rig<T>(g: Game, values: number[], fn: () => T): T { const old = g.rng.uniform; g.rng.uniform = () => (values.length ? values.shift()! : old()); try { return fn(); } finally { g.rng.uniform = old; } }
/** 電腦公司和其他人都不出手，只看玩家之間。 */
const quiet = (g: Game, ms: number) => { const old = g.rng.uniform; g.rng.uniform = () => 0.999; try { g.advance(g.meta.now + ms, 5 * 60_000); } finally { g.rng.uniform = old; } };
const notes = (g: Game, u: User) => g.dirty.logs.filter((l) => l.userId === u.id).map((l) => l.text).join('\n');

test('人才池：傳說各一位、史詩看玩家人數、隨時有稀有人才在找工作', () => {
  const g = world(3); for (let i = 0; i < 5; i++) g.addUser(`玩家${i}`); g.advance(g.meta.now + 60_000);
  for (const t of TALENTS.filter((x) => x.rarity !== 'R')) assert.equal(g.meta.pros.filter((p) => p.talent === t.id).length, t.rarity === 'SSR' ? 1 : 2, t.name);
  const hunting = () => g.meta.pros.filter((p) => TALENTS.find((t) => t.id === p.talent)!.rarity === 'R' && pros.statusOf(g, p) === 'hunt').length;
  assert.ok(hunting() >= 10); assert.ok(g.meta.pros.filter((p) => p.at !== null).length > 10, '開城時很多人已經有工作');
  g.advance(g.meta.now + 10 * DAY, 30 * 60_000); assert.ok(hunting() >= 10); assert.ok(g.meta.pros.length < 110, `${g.meta.pros.length}`);
});

/** 一間付不出薪水的分公司：人才都是 2027-01-01 調薪前用舊行情三倍簽的，調薪又多乘一次。 */
function crushed(g: Game) {
  const { u, c } = boss(g, '慘慘'), was = { R: 0.2, SR: 0.28, SSR: 0.45 }; c.people = c.people.slice(0, 5); g.recount(c);
  const list = TALENTS.filter((t) => t.rarity === 'SR').slice(0, 14).map((t) => stage(g, t.id, c, { star: 2, loy: 90 })), old = list.map((p) => round2(fairPay(c, pros.memberOf(p), undefined, was) * 3));
  list.forEach((p, i) => { p.pay = round2(old[i]! * fairPay(c, pros.memberOf(p)) / fairPay(c, pros.memberOf(p), undefined, was)); }); pros.syncAll(g);
  c.ema = g.steady(c) || 100; c.nextOffer = Infinity; g.meta.raisedAt = g.meta.now;
  return { u, c, list, old };
}
test('調薪多乘到的薪水：公司虧錢時退回調薪前、不低於行情，還債期限延長，只退一次', () => {
  const g = world(4), { u, c, list, old } = crushed(g); assert.ok(pros.netOf(g, c) < 0); assert.equal(g.rate(c), 0);
  c.treasury = -3000; c.debtUntil = g.meta.now + HOUR; const pay = list.map((p) => p.pay), end = g.meta.now + 3 * DAY;
  list[0]!.since = g.meta.now + 1; // 調薪之後才簽的人，是照新行情自己開的價，不動
  pros.easePay(g);
  assert.equal(list[0]!.pay, pay[0]); assert.ok(pros.netOf(g, c) > 0, '又賺錢了'); assert.equal(c.debtUntil, end);
  list.slice(1).forEach((p, i) => { assert.ok(p.pay < pay[i + 1]!); assert.ok(p.pay >= fairPay(c, pros.memberOf(p)) - 0.01); assert.ok(p.pay >= old[i + 1]! * 0.97, `${p.pay} ${old[i + 1]}`); });
  assert.match(notes(g, u), /薪水退回來了/); for (const m of c.team) assert.equal(m.pay, g.meta.pros.find((p) => p.id === m.pro)!.pay);
  const now = list.map((p) => p.pay); g.meta.now += HOUR; pros.easePay(g); assert.deepEqual(list.map((p) => p.pay), now); assert.equal(c.debtUntil, end, '不能一直延期');
});
test('調薪多乘到的薪水：被銀行催收的上市公司也救得到；退到調薪前還是虧就退到行情；自己請人先回家，銀行也會停止催收', () => {
  const make = () => { const g = world(4), x = crushed(g); for (const p of x.list) p.pay = round2(p.pay * 2); pros.syncAll(g); x.c.ema = 0; x.c.treasury = 1900; x.c.lp = x.c.mean = Math.log(1); x.c.loan = x.c.shares * 1; x.c.callUntil = g.meta.now + 11 * HOUR; assert.ok(pros.netOf(g, x.c) < 0); return { g, ...x }; };
  const a = make(), end = a.g.meta.now + 3 * DAY; pros.easePay(a.g); assert.ok(pros.netOf(a.g, a.c) > 0); assert.equal(a.c.callUntil, end); a.list.forEach((p) => assert.ok(p.pay >= fairPay(a.c, pros.memberOf(p)) * 0.9, `${p.pay} ${fairPay(a.c, pros.memberOf(p))}`)); // 專長會互相影響，其他人的薪水變了，行情會差一點點
  a.g.advance(a.g.meta.now + 12 * HOUR, 10 * 60_000); assert.equal(a.c.status, 'listed'); assert.equal(a.c.callUntil, 0, '價值回升，停止催收');
  // 退到調薪前只剛好打平：還是還不了錢，要直接退到行情
  const d = make(), sum = () => d.c.team.reduce((n, m) => n + m.pay!, 0), rest = pros.netOf(d.g, d.c) + sum(), k = (rest * 1.55) / sum(); for (const p of d.list) p.pay = round2(p.pay * k); pros.syncAll(d.g); assert.ok(pros.netOf(d.g, d.c) < 0); pros.easePay(d.g); assert.ok(pros.netOf(d.g, d.c) > rest * 0.25, `${pros.netOf(d.g, d.c)} ${rest}`);
  const b = make(); b.g.meta.raisedAt = 0; pros.benchMany(b.g, b.u.id, b.list.map((p) => p.id)); b.g.advance(b.g.meta.now + 12 * HOUR, 10 * 60_000); assert.equal(b.c.status, 'listed'); assert.equal(b.c.callUntil, 0);
});
test('調薪多乘到的薪水：沒虧錢、現金也不是負的公司不動；沒經過那次調薪的世界不動', () => {
  const g = world(4), { c, list } = crushed(g), pay = list.map((p) => p.pay); g.meta.raisedAt = 0; pros.easePay(g); assert.deepEqual(list.map((p) => p.pay), pay);
  g.meta.raisedAt = g.meta.now; for (const p of list) p.pay = round2(p.pay / 3); pros.syncAll(g); const low = list.map((p) => p.pay); assert.ok(pros.netOf(g, c) > 0); pros.easePay(g); assert.deepEqual(list.map((p) => p.pay), low);
});
test('行情再調高時，只補到新行情；本來就比新行情高的不再加', () => {
  const g = world(4), { c, list } = crushed(g), was = { R: 0.2, SR: 0.28, SSR: 0.45 }, [a, b, d] = list as [pros.Pro, pros.Pro, pros.Pro], fair = (p: pros.Pro) => fairPay(c, pros.memberOf(p));
  a.pay = fairPay(c, pros.memberOf(a), undefined, was); b.pay = fair(b) * 1.5; d.pay = fair(d) * 0.95; const high = b.pay; pros.syncAll(g); g.meta.value = { ...was }; pros.reprice(g);
  assert.ok(Math.abs(a.pay / fair(a) - 1) < 0.05, `${a.pay} ${fair(a)}`); assert.equal(b.pay, high); assert.ok(d.pay <= fair(d) * 1.05);
});
test('一次請好幾位先回家：公司現金是負的也可以，有一位不對就全部不動', () => {
  const g = world(4), { u, c, list } = crushed(g); c.treasury = -5000; const ids = list.map((p) => p.id);
  throws(() => pros.benchMany(g, u.id, [ids[0], 999999]), /離開這座城市/); throws(() => pros.benchMany(g, u.id, [ids[0], ids[0]]), /請選/); throws(() => pros.benchMany(g, u.id, 'x'), /請選/); assert.equal(c.team.length, 14);
  assert.equal(pros.benchMany(g, u.id, ids.slice(0, 10)).n, 10); assert.equal(c.team.length, 4); assert.equal(c.treasury, -5000); assert.equal(list[0]!.owner, u.id);
  throws(() => pros.benchMany(g, u.id, [ids[0]]), /已經不在/);
});

test('放著不管，人才池自己會動：電腦公司會搶人，也有人想跳槽或離職', () => {
  const seen = new Set<string>(), run = (seed: number) => { const g = world(seed), u = g.addUser('路人'); for (let i = 0; i < 14 * 24; i++) { g.advance(g.meta.now + HOUR, 30 * 60_000); for (const p of g.meta.pros) seen.add(pros.statusOf(g, p)); } return { g, u }; };
  const { g, u } = run(8); for (let seed = 9; seed < 15; seed++) run(seed); // 休息中比較少見，單一種子不一定遇得到
  assert.deepEqual([...seen].sort(), ['bid', 'bound', 'hunt', 'open', 'quit', 'rest']);
  const v = g.meta.pros.map((p) => pros.proView(g, u, p)); assert.equal(v.length, g.meta.pros.length); assert.ok(v.every((x) => !x.own), '看不到別人的忠誠度'); JSON.stringify(v);
});

test('直接談：照開價一定成，殺價看機率，三次談不攏就不理你', () => {
  const g = world(), { u, c } = boss(g, '甲'), p = stage(g, 'talker'), ask = pros.askFor(g, u, p);
  throws(() => pros.sign(g, u.id, p.id, ask * 0.4), /至少要開到/); throws(() => pros.sign(g, u.id, p.id, NaN), /請輸入薪水/); throws(() => pros.sign(g, u.id, -1, 9), /離開這座城市/);
  const r = [1, 2, 3].map(() => rig(g, [0.99], () => pros.sign(g, u.id, p.id, ask * 0.8)).state); assert.deepEqual(r, ['refused', 'refused', 'gone']);
  throws(() => pros.sign(g, u.id, p.id, ask), /不想再跟你談/);
  const q = stage(g, 'phone'); rig(g, [0], () => pros.sign(g, u.id, q.id, pros.askFor(g, u, q) * 0.7)); const cheap = q.loy; assert.ok(q.owner === u.id && q.at === c.id && c.team.some((m) => m.id === 'phone'));
  const k = stage(g, 'ontime'); pros.sign(g, u.id, k.id, pros.askFor(g, u, k)); assert.ok(k.loy > cheap, '殺價來的比較不忠心'); assert.ok(k.term > g.meta.now);
  throws(() => pros.sign(g, u.id, stage(g, 'jobs').id, 1e4), /公開搶/);
  assert.ok(askPay(20, 1, 90, false) < 20 && askPay(20, 1, 20, false) > 20); assert.ok(dealChance(16, 20, 90) > dealChance(16, 20, 20));
});

test('公開搶人：時間到選分數最高的，沒選上全額退費；最後十分鐘出價會延長', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), p = stage(g, 'jobs'), fair = pros.fairFor(g, a.u, p);
  throws(() => pros.offer(g, a.u.id, p.id, fair * 0.3), /至少要開到/);
  const r1 = pros.offer(g, a.u.id, p.id, fair); assert.ok(r1.lead); assert.equal(pros.statusOf(g, p), 'bid'); assert.equal(p.contest!.until, g.meta.now + CAREER.huntMs); assert.equal(a.c.treasury, 1e6 - signingOf('jobs', round2(fair)));
  const r2 = pros.offer(g, b.u.id, p.id, fair * 1.4); assert.ok(r2.lead && r2.score > r1.score); assert.match(notes(g, a.u), /條件超過你/);
  throws(() => pros.offer(g, a.u.id, p.id, fair), /比上次好/);
  pros.offer(g, a.u.id, p.id, fair * 1.2); assert.equal(p.contest!.offers.length, 2, '再出價是更新，不是多一份'); assert.equal(a.c.treasury, 1e6 - signingOf('jobs', round2(fair * 1.2)), '舊的簽約金先退');
  quiet(g, CAREER.huntMs - 5 * 60_000); const until = p.contest!.until; pros.offer(g, a.u.id, p.id, fair * 1.7); assert.ok(p.contest!.until > until, '最後十分鐘有人出價就延長');
  const before = b.c.treasury, fee = p.contest!.offers.find((o) => o.user === b.u.id)!.fee; quiet(g, 20 * 60_000);
  assert.equal(p.owner, a.u.id); assert.ok(a.c.team.some((m) => m.id === 'jobs')); assert.equal(p.contest, null); assert.ok(b.c.treasury >= before + fee, '沒選上全額退費'); assert.match(notes(g, b.u), /選了「甲公司」/); assert.equal(a.u.stats.won, 1);
});

test('每個人在意的事不一樣：在意形象或工時的人，不一定選錢最多的', () => {
  assert.equal(careOf('jobs'), 'brand'); assert.equal(careOf('einstein'), 'rest'); assert.equal(careOf('million'), 'pay');
  assert.ok(offerScore('jobs', 1, 85, 20) > offerScore('jobs', 1.3, 45, 20)); assert.ok(offerScore('million', 1, 85, 20) < offerScore('million', 1.5, 45, 20)); assert.ok(offerScore('einstein', 1, 60, 5) > offerScore('einstein', 1.1, 60, 95));
});

test('傳說和史詩會挑公司：條件沒到不能搶也不能收買，說得出差在哪裡', () => {
  const g = world(), { u, c } = boss(g, '甲'), p = stage(g, 'jobs'), pay = pros.fairFor(g, u, p) * 1.5; g.advance(g.meta.now + 1000);
  c.brand = 60; throws(() => pros.offer(g, u.id, p.id, pay), /達不到假伯斯的要求：公司形象 75 以上（現在 60）/); c.brand = 80; c.floors = 6; throws(() => pros.offer(g, u.id, p.id, pay), /大樓 7 層以上/); c.floors = 8;
  c.tired = 80; assert.deepEqual(wantsOf('jobs', { ...c, listed: true }).filter((x) => !x.ok).map((x) => x.key), ['tired']); c.tired = 20; throws(() => pros.offer(g, u.id, p.id, pros.fairFor(g, u, p) * 0.9), /至少要開到/);
  pros.offer(g, u.id, p.id, pay); c.brand = 50; pros.offer(g, u.id, p.id, pay * 1.1); assert.equal(p.contest!.offers.length, 1, '已經在搶的人，加價不再檢查');
  const npc = g.active().find((x) => x.kind === 'npc')!, q = stage(g, 'curie', null, { at: npc.id, loy: 60, term: g.meta.now + DAY }); throws(() => pros.buyout(g, u.id, q.id), /達不到/); assert.equal(c.team.length, 0);
  assert.equal(wantsOf('talker', { floors: 1, brand: 0, tired: 100, listed: false }).length, 0, '稀有人才不挑公司'); assert.ok(wantsOf('cat', { floors: 2, brand: 50, tired: 20, listed: false }).some((x) => !x.ok));
  assert.ok(lowRatio('napoleon') > lowRatio('jobs') && lowRatio('jobs') > lowRatio('talker'), '在意薪水的傳說要開更高'); assert.ok(signingOf('jobs', 100) === 3 * signingOf('talker', 100));
});

test('分數滿分 100、三項加起來就是總分；「加到多少會贏」算得準', () => {
  for (const t of TALENTS) for (const [ratio, brand, tired] of [[0.6, 20, 90], [1, 50, 20], [1.4, 77, 41], [3, 100, 0]] as const) {
    const x = offerParts(t.id, ratio, brand, tired), sum = x.pay.got + x.brand.got + x.rest.got; assert.equal(sum, offerScore(t.id, ratio, brand, tired)); assert.equal(x.pay.max + x.brand.max + x.rest.max, 100); if (ratio === 3) assert.equal(sum, 100);
    for (const target of [40, 60, 75]) { const pay = payToBeat(t.id, 50, brand, tired, 0, target); if (pay === null) assert.ok(offerScore(t.id, 9, brand, tired) <= target); else { assert.ok(offerScore(t.id, pay / 50, brand, tired) > target, `${t.id} ${pay}`); if (pay > 0.3) assert.ok(offerScore(t.id, (pay - 0.2) / 50, brand, tired) <= target, '不會叫人多付'); } }
  }
});

test('座位滿了也能搶，但他只等一天；沒班可上就回去找工作', () => {
  const g = world(), { u, c } = boss(g, '甲', 7), p = stage(g, 'jobs'); while (headcount(c) < seats(c.floors)) { c.people.push({ id: c.nextPerson++, d: 'sales' }); g.recount(c); }
  pros.offer(g, u.id, p.id, pros.fairFor(g, u, p) * 1.3); quiet(g, CAREER.huntMs + 60_000); assert.equal(p.owner, u.id); assert.equal(p.at, null); throws(() => pros.assign(g, u.id, p.id), /座位滿了/);
  quiet(g, CAREER.idleMs); assert.equal(p.owner, null); assert.equal(pros.statusOf(g, p), 'hunt'); assert.match(notes(g, u), /一天沒班可上/);
});

test('座位上的人才直接換人：在家等的補上、兩間公司互換、還沒簽約的先簽再換；換下來的不會被解僱', () => {
  const g = world(), { u, c } = boss(g, '甲', 7), a = stage(g, 'cat', c), b = stage(g, 'million', null, { owner: u.id, idle: g.meta.now - 20 * HOUR }); while (headcount(c) < seats(c.floors)) { c.people.push({ id: c.nextPerson++, d: 'sales' }); g.recount(c); }
  const used = headcount(c), team = () => c.team.map((m) => m.pro);
  pros.swap(g, u.id, a.id, b.id, undefined); assert.deepEqual([team(), a.at, a.owner, a.idle, b.idle, headcount(c)], [[b.id], null, u.id, g.meta.now, 0, used], '座位滿了也能換');
  throws(() => pros.swap(g, u.id, a.id, b.id, undefined), /不在這間公司/); throws(() => pros.swap(g, u.id, b.id, b.id, undefined), /已經在這間公司/);
  // 還沒簽約：開價要對得上，簽不成就什麼都不變
  const n = stage(g, 'gossip', null), ask = pros.askFor(g, u, n);
  throws(() => pros.swap(g, u.id, b.id, n.id, ask * 0.9), /開價變成/); throws(() => pros.swap(g, u.id, b.id, n.id, undefined), /開價變成/); assert.deepEqual([team(), n.owner], [[b.id], null]);
  pros.swap(g, u.id, b.id, n.id, ask); assert.deepEqual([team(), n.owner, n.pay, b.at, b.owner, headcount(c)], [[n.id], u.id, round2(ask), null, u.id, used]);
  c.people.pop(); g.recount(c); const m = stage(g, 'phone', null); pros.swap(g, u.id, n.id, m.id, pros.askFor(g, u, m)); assert.deepEqual([team(), n.at], [[m.id], null], '有空位時也一樣是換，不是多一位');
  // 傳說要公開搶，別人的人才也不能直接換過來
  const jobs = stage(g, 'jobs', null), other = boss(g, '乙'), his = stage(g, 'engineer', other.c);
  throws(() => pros.swap(g, u.id, m.id, jobs.id, 1e5), /不能直接簽約/); throws(() => pros.swap(g, u.id, m.id, his.id, 1e5), /不能直接簽約/); throws(() => pros.swap(g, other.u.id, m.id, his.id, 1), /不在你手上/); assert.deepEqual([team(), his.at], [[m.id], other.c.id]);
  // 自己的兩間公司：互換座位，沒有人回家
  other.c.ownerId = u.id; his.owner = u.id; pros.syncAll(g); const at = c.id;
  g.at(at, () => pros.swap(g, u.id, m.id, his.id, undefined)); assert.deepEqual([team(), other.c.team.map((x) => x.pro), m.idle, his.idle], [[his.id], [m.id], 0, 0]);
});

test('一般員工的座位換成人才：付資遣費請他離職，人才坐他的位子；錢不夠或簽不成就什麼都不變', () => {
  const g = world(), { u, c } = boss(g, '甲', 7), a = stage(g, 'cat', null, { owner: u.id, idle: g.meta.now }); while (headcount(c) < seats(c.floors)) { c.people.push({ id: c.nextPerson++, d: 'hr' }); g.recount(c); }
  const used = headcount(c), cost = moveCost(c), out = c.people.at(-1)!, snap = () => [c.people.length, c.team.length, c.treasury, u.cash];
  c.treasury = 1e6; const before = snap(); throws(() => pros.swapStaff(g, u.id, -1, a.id, undefined, false), /找不到這名員工/);
  c.treasury = 0; u.cash = 0; throws(() => pros.swapStaff(g, u.id, out.id, a.id, undefined, false), /公司現金不夠/); throws(() => pros.swapStaff(g, u.id, out.id, a.id, undefined, true), /還是不夠/); assert.equal(a.at, null); assert.equal(c.people.length, before[0]);
  c.treasury = 1e6; pros.swapStaff(g, u.id, out.id, a.id, undefined, false); assert.deepEqual([a.at, a.idle, headcount(c), c.people.includes(out), c.treasury], [c.id, 0, used, false, 1e6 - cost], '座位滿了也能換');
  throws(() => pros.swapStaff(g, u.id, c.people[0]!.id, a.id, undefined, false), /已經在這間公司/);
  // 還沒簽約的：錢先檢查，不會簽了約位子卻沒空出來；公司現金不夠用個人現金補
  const n = stage(g, 'gossip', null), ask = pros.askFor(g, u, n), next = c.people.at(-1)!; c.treasury = 0;
  throws(() => pros.swapStaff(g, u.id, next.id, n.id, ask, true), /還是不夠/); assert.equal(n.owner, null); u.cash = 1e6; throws(() => pros.swapStaff(g, u.id, next.id, n.id, ask * 0.9, true), /開價變成/); assert.deepEqual([n.owner, c.people.includes(next), u.cash], [null, true, 1e6]);
  pros.swapStaff(g, u.id, next.id, n.id, ask, true); assert.deepEqual([n.owner, n.at, headcount(c), c.people.includes(next)], [u.id, c.id, used, false]); assert.ok(u.cash < 1e6);
  // 從自己別間公司調來：那邊空出一個座位
  const other = boss(g, '乙'), his = stage(g, 'engineer', other.c); throws(() => pros.swapStaff(g, u.id, c.people[0]!.id, his.id, 1e5, true), /不能直接簽約/); other.c.ownerId = u.id; his.owner = u.id; pros.syncAll(g); c.treasury = 1e6;
  g.at(c.id, () => pros.swapStaff(g, u.id, c.people[0]!.id, his.id, undefined, false)); assert.deepEqual([his.at, other.c.team.length, headcount(c)], [c.id, 0, used]);
});

test('挖角：條件比現在好才會走，原老闆可以加薪留人，也可以自動留人', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'); a.u.guard = false;
  const p = stage(g, 'million', a.c, { pay: 20, loy: 60, term: 0 }), fair = pros.fairFor(g, b.u, p);
  throws(() => pros.offer(g, b.u.id, p.id, 21), /至少要開到每小時 22/);
  const r = pros.offer(g, b.u.id, p.id, fair * 1.5); assert.ok(r.score > r.stay!); assert.match(notes(g, a.u), /在挖你的人才「百萬業務」/);
  const need = pros.proView(g, a.u, p).own!.keep!; assert.ok(need > p.pay); pros.raise(g, a.u.id, p.id, need);
  quiet(g, CAREER.poachMs + 60_000); assert.equal(p.owner, a.u.id, '加薪之後留下來'); assert.ok(b.c.treasury >= 1e6 - 1, '沒挖到全額退費');
  // 沒處理就會走；同一位玩家 4 小時內最多被挖走一位
  Object.assign(p, { since: 0, term: 0, loy: 45, pay: 20 }); const q = stage(g, 'engineer', a.c, { term: 0 }); pros.syncAll(g);
  pros.offer(g, b.u.id, p.id, fair * 1.5); quiet(g, CAREER.poachMs + 60_000); assert.equal(p.owner, b.u.id); assert.ok(!a.c.team.some((m) => m.id === 'million')); q.term = 0; throws(() => pros.offer(g, b.u.id, q.id, 500), /剛被搶走一位，4 小時後/);
  const lost = a.u.poachedAt; g.meta.now = lost + 4 * HOUR - 1; throws(() => pros.offer(g, b.u.id, q.id, 500), /1 小時後/); assert.ok(pros.proView(g, b.u, q).calm > g.meta.now); assert.ok(pros.proView(g, b.u, q).canStir); pros.stir(g, b.u.id, q.id); q.loy = 60; g.meta.now = lost + 4 * HOUR; assert.equal(pros.proView(g, b.u, q).calm, 0);
  // 自動留人：加到剛好留得住，不超過貢獻的六成
  const c = boss(g, '丙'), d = boss(g, '丁'), x = stage(g, 'foreman', c.c, { pay: 8, loy: 60, term: 0 }); pros.offer(g, d.u.id, x.id, Math.max(10, pros.fairFor(g, d.u, x))); quiet(g, CAREER.poachMs + 60_000);
  assert.equal(x.owner, c.u.id); assert.ok(x.pay <= pros.guardLimit(g, x) * 1.01);
});

test('同時挖同一位老闆的好幾位：只會走一位，其他的退簽約金', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), team = (['million', 'engineer', 'foreman'] as const).map((id) => stage(g, id, a.c, { term: 0, loy: 5, pay: 5 })); a.u.guard = false; b.c.treasury = 1e7; pros.syncAll(g);
  for (const p of team) pros.offer(g, b.u.id, p.id, 100);
  quiet(g, CAREER.poachMs + 60_000); const won = team.filter((p) => p.owner === b.u.id); assert.equal(won.length, 1); assert.ok(team.every((p) => p === won[0] || (p.owner === a.u.id && p.contest === null))); assert.match(notes(g, b.u), /這次沒挖成，簽約金退回/);
});

test('有合約、剛到職、鎖定、保護期：都不能挖', (t) => {
  const old = ARENA.rookieMs; ARENA.rookieMs = 3 * DAY; t.after(() => { ARENA.rookieMs = old; });
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), n = boss(g, '新手'); n.u.createdAt = g.meta.now;
  const p = stage(g, 'million', a.c); throws(() => pros.offer(g, b.u.id, p.id, 500), /還有合約/); throws(() => pros.offer(g, a.u.id, p.id, 500), /已經是你的人/);
  Object.assign(p, { term: 0, since: g.meta.now }); throws(() => pros.offer(g, b.u.id, p.id, 500), /剛到職/); p.since = 0;
  pros.toggleLock(g, a.u.id, p.id); throws(() => pros.offer(g, b.u.id, p.id, 500), /鎖定/); throws(() => pros.buyout(g, b.u.id, p.id), /鎖定/); pros.toggleLock(g, a.u.id, p.id);
  const q = stage(g, 'cat', n.c, { term: 0 }); throws(() => pros.offer(g, b.u.id, q.id, 500), /保護期/); throws(() => pros.offer(g, n.u.id, p.id, 500), /保護期間/);
  p.lock = false; for (const id of ['jobs', 'cat', 'night'] as const) stage(g, id, a.c); const mine = pros.prosOf(g, a.u.id); pros.toggleLock(g, a.u.id, mine[0]!.id); pros.toggleLock(g, a.u.id, mine[1]!.id); throws(() => pros.toggleLock(g, a.u.id, mine[2]!.id), /最多鎖定/);
});

test('到職保護 12 小時：挖角、強制收買、挑撥都擋；時間到就開放；挖不走留下來的人重新保護 12 小時', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), p = stage(g, 'million', a.c, { term: 0, loy: 60, pay: 20, since: g.meta.now }), start = g.meta.now;
  const tries = [() => pros.offer(g, b.u.id, p.id, 500), () => pros.buyout(g, b.u.id, p.id), () => pros.stir(g, b.u.id, p.id)], blocked = () => { for (const x of tries) throws(x, /剛到職/); };
  assert.equal(CAREER.settleMs, 12 * HOUR); blocked(); assert.match(pros.proView(g, b.u, p).why!, /12 小時後/);
  g.meta.now = start + 12 * HOUR - 1; blocked(); g.meta.now = start + 12 * HOUR; assert.equal(pros.proView(g, b.u, p).why, null);
  pros.offer(g, b.u.id, p.id, pros.fairFor(g, b.u, p) * 1.5); pros.raise(g, a.u.id, p.id, pros.proView(g, a.u, p).own!.keep!); quiet(g, CAREER.poachMs + 60_000);
  assert.equal(p.owner, a.u.id); assert.equal(p.contest, null); p.term = 0; blocked(); g.meta.now = p.since + 12 * HOUR; assert.equal(pros.proView(g, b.u, p).why, null);
});

test('強制收買：很貴、對方不能留人、忠誠度低、公司形象變差；電腦公司的人也可以', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), p = stage(g, 'jobs', a.c, { star: 2, pay: 14, loy: 80 }); b.c.treasury = 10;
  throws(() => pros.buyout(g, b.u.id, p.id), /不夠付違約金/); b.c.treasury = 1e6;
  const cost = pros.buyoutCost(g, b.u, p), brand = b.c.brand, best = pros.bestFirm(g, b.u, p).v; assert.ok(cost > signingOf('jobs', p.pay * 1.5, best) * 1.9);
  const r = pros.buyout(g, b.u.id, p.id); assert.equal(b.c.treasury, 1e6 - cost); assert.ok(p.owner === b.u.id && pros.starsOf(p) === 2 && r.loy <= 50 && p.loy === r.loy); assert.ok(b.c.brand < brand); assert.match(notes(g, a.u), /強制收買走了/);
  const npc = g.active().find((c) => c.kind === 'npc')!, q = stage(g, 'curie', null, { at: npc.id, loy: 60, term: g.meta.now + DAY }); b.u.poachedAt = 0; pros.buyout(g, b.u.id, q.id); assert.equal(q.owner, b.u.id);
  throws(() => pros.buyout(g, b.u.id, stage(g, 'einstein').id), /沒有工作/);
});

test('強制收買的違約金，七成進原公司；電腦公司不付，在家等座位的付給第一間公司', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), p = stage(g, 'million', a.c, { loy: 80, pay: 10 }); a.u.aid = b.u.aid = 0; b.c.treasury = 1e7;
  const cash = b.c.treasury, had = a.c.treasury, income = a.c.tally.income, cost = pros.buyoutCost(g, b.u, p), back = Math.floor(cost * 0.7); assert.equal(pros.amendsOf(g, b.u, p), back);
  assert.equal(pros.buyout(g, b.u.id, p.id).cost, cost); assert.equal(b.c.treasury, cash - cost); assert.equal(a.c.treasury, had + back); assert.equal(a.c.tally.income, income + back);
  assert.ok(notes(g, a.u).includes(`「${a.c.name}」公司現金 +${back.toLocaleString('zh-TW')}`)); assert.match(notes(g, a.u), /收到違約金/);
  g.meta.now += DAY; const home = stage(g, 'engineer', a.c, { loy: 80, pay: 10, term: g.meta.now + DAY }); pros.bench(g, a.u.id, home.id); a.c.treasury = -500; a.c.debtUntil = g.meta.now + HOUR;
  const more = pros.amendsOf(g, b.u, home); assert.ok(more > 500); pros.buyout(g, b.u.id, home.id); assert.equal(a.c.treasury, more - 500); assert.equal(a.c.debtUntil, 0, '先補洞，不用倒閉');
  const npc = g.active().find((c) => c.kind === 'npc')!, till = npc.treasury, q = stage(g, 'curie', null, { at: npc.id, loy: 60, term: g.meta.now + DAY }); assert.equal(pros.amendsOf(g, b.u, q), 0); pros.buyout(g, b.u.id, q.id); assert.equal(npc.treasury, till);
});

test('違約金不管多少都付七成；補助金和欠款的人不付給原公司', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), [x, y] = (['million', 'engineer'] as const).map((id) => stage(g, id, a.c, { loy: 80, pay: 10 })) as [pros.Pro, pros.Pro]; a.u.aid = b.u.aid = 0; b.c.treasury = 1e9; pros.syncAll(g);
  const seven = (p: pros.Pro) => Math.floor(pros.buyoutCost(g, b.u, p) * 0.7); x.pay = 1000; assert.equal(pros.amendsOf(g, b.u, x), seven(x), '天價薪水也照付'); x.pay = 10;
  pros.buyout(g, b.u.id, x.id); assert.equal(pros.proView(g, b.u, y).bought, 1); assert.equal(pros.amendsOf(g, b.u, y), seven(y), '連續收買變貴的部分也照付');
  b.u.aid = g.networth(b.u.id); assert.equal(pros.amendsOf(g, b.u, y), 0); b.u.aid = 0; b.u.owed = 1; assert.equal(pros.amendsOf(g, b.u, y), 0); b.u.owed = 0;
  b.u.aid = g.networth(b.u.id); const had = a.c.treasury; pros.buyout(g, b.u.id, y.id); assert.equal(a.c.treasury, had, '還是買得到，只是錢照舊消失'); assert.doesNotMatch(notes(g, a.u).split('\n').at(-1)!, /公司現金 \+/);
});

test('強制收買可以連續買同一間公司，每多一位費用和薪水都往上乘；過 24 小時回到原價', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), team = (['million', 'engineer', 'foreman'] as const).map((id) => stage(g, id, a.c, { loy: 80, pay: 10 })), [x, y, z] = team as [pros.Pro, pros.Pro, pros.Pro]; b.c.treasury = 1e8; pros.syncAll(g);
  const start = g.meta.now, price = (p: pros.Pro) => pros.buyoutCost(g, b.u, p), fresh = pros.proView(g, b.u, y); assert.deepEqual([fresh.bought, fresh.buyoutPay], [0, 15]);
  assert.equal(pros.buyout(g, b.u.id, x.id).pay, 15); const up = price(y), log = a.c.bought; a.c.bought = []; assert.ok(Math.abs(up / price(y) - CAREER.again.fee) < 0.001); a.c.bought = log; assert.equal(pros.proView(g, b.u, y).bought, 1);
  const cash = b.c.treasury; throws(() => pros.buyout(g, b.u.id, y.id, 15), /變貴了/); assert.equal(b.c.treasury, cash, '變貴了就不買，不扣錢');
  const r = pros.buyout(g, b.u.id, y.id, 18); assert.equal(r.pay, 18); assert.ok(r.loy <= 50); assert.equal(pros.buyoutPay(g, z), 21.6);
  throws(() => pros.buyout(g, a.u.id, x.id), /剛到職/); throws(() => pros.offer(g, b.u.id, Object.assign(z, { term: 0 }).id, 500), /只能強制收買/);
  g.meta.now = start + DAY; assert.equal(pros.buyoutPay(g, z), 15);
});

test('挑撥：忠誠度掉到夠低，合約就綁不住；不限次數，被抓到才扣形象；現金不夠就不行', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), p = stage(g, 'jobs', a.c, { loy: 60 }), cash = b.u.cash;
  const r = rig(g, [0.9, 0.99], () => pros.stir(g, b.u.id, p.id)); assert.ok(!r.caught && r.hit > 14); assert.ok(b.u.cash < cash); assert.match(notes(g, a.u), /有人在跟你的假伯斯說閒話/);
  const brand = b.c.brand, r2 = rig(g, [0.9, 0], () => pros.stir(g, b.u.id, p.id)); assert.ok(r2.caught && r2.open); assert.ok(b.c.brand < brand); assert.match(notes(g, a.u), /乙在挑撥/);
  const low = b.c.brand; for (let i = 0; i < 10; i++) rig(g, [0.5, 0.99], () => pros.stir(g, b.u.id, p.id)); assert.equal(p.loy, 0); assert.equal(b.c.brand, low, '沒被抓到就不扣');
  assert.equal(pros.statusOf(g, p), 'open'); pros.offer(g, b.u.id, p.id, 200); p.contest = null; b.u.cash = 0; throws(() => pros.stir(g, b.u.id, p.id), /個人現金不夠/);
});

test('可以有好幾位一樣的人才：直接談、一次簽約、挖角、收買、挑撥都可以；升星、薪水、離開都只算那一位', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), twin = (p: pros.Pro, o: Partial<pros.Pro>) => { const x = { ...structuredClone(p), id: ++g.meta.serial, ...o }; g.meta.pros.push(x); return x; };
  const p = stage(g, 'million', a.c, { loy: 70, pay: 12 }), mine = twin(p, { owner: b.u.id, at: b.c.id, xp: 600, pay: 30 }); pros.syncAll(g); const see = () => pros.proView(g, b.u, p);
  assert.equal(see().why, null); const r = rig(g, [0.9, 0.99], () => pros.stir(g, b.u.id, p.id)); assert.ok(r.loy < 70); const cost = pros.buyoutCost(g, b.u, p); assert.ok(cost > 0); pros.buyout(g, b.u.id, p.id);
  assert.deepEqual(b.c.team.map((m) => [m.id, m.pro, m.star]), [p, mine].map((k) => ['million', k.id, pros.starsOf(k)]), '公司名單分得出哪一位');
  pros.raise(g, b.u.id, p.id, 50); assert.equal(mine.pay, 30); assert.equal(b.c.team.find((m) => m.pro === p.id)!.pay, 50); assert.equal(b.c.team.find((m) => m.pro === mine.id)!.pay, 30);
  pros.bench(g, b.u.id, p.id); assert.deepEqual(b.c.team.map((m) => m.pro), [mine.id], '請一位回家，另一位還在'); pros.assign(g, b.u.id, p.id); pros.letGo(g, b.u.id, mine.id); assert.deepEqual(b.c.team.map((m) => m.pro), [p.id]);
  // 公開搶：已經有一位一樣的，時間到還是搶得到
  const q = twin(p, { owner: a.u.id, at: a.c.id, term: 0, pay: 8, loy: 30, since: 0 }); a.u.poachedAt = 0; a.u.guard = false; pros.syncAll(g); pros.offer(g, b.u.id, q.id, pros.fairFor(g, b.u, q) * 1.8); quiet(g, CAREER.poachMs + 60_000); assert.equal(q.owner, b.u.id);
  // 一次簽下兩位一樣的
  const x = stage(g, 'talker'), y = twin(x, {}), n = b.c.team.length; assert.equal(pros.bestPicks(g, b.u, b.c).filter((k) => k.talent === 'talker').length >= 2, true); const joined = pros.signMany(g, b.u.id, [x.id, y.id]).joined; assert.deepEqual(joined, ['talker', 'talker']); assert.equal(b.c.team.length, n + 2);
});

test('一樣的人才最多 5 位：滿了不能簽、出價、收買，一次簽約會跳過；別的玩家的那一位還能挑撥，寫得出原因', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), more = (p: pros.Pro, o: Partial<pros.Pro>) => { const x = { ...structuredClone(p), id: ++g.meta.serial, ...o }; g.meta.pros.push(x); return x; };
  const p = stage(g, 'phone', a.c, { loy: 70 }), see = () => pros.proView(g, b.u, p), free = Array.from({ length: 8 }, () => more(p, { owner: null, at: null, term: 0, loy: 60 }));
  assert.ok(!see().full); assert.equal(pros.bestPicks(g, b.u, b.c).filter((x) => x.talent === 'phone').length, 5); assert.equal(pros.signMany(g, b.u.id, free.map((x) => x.id)).joined.length, 5); assert.equal(b.c.team.length, 5);
  const left = free.find((x) => x.owner === null)!; throws(() => pros.sign(g, b.u.id, left.id, 999), /已經有 5 位電話殺手，到上限了/); throws(() => pros.offer(g, b.u.id, p.id, 500), /到上限/); throws(() => pros.buyout(g, b.u.id, p.id), /到上限/); assert.match(pros.proView(g, b.u, left).why!, /已經有 5 位/);
  assert.ok(see().full && see().why === null); const r = rig(g, [0.9, 0.99], () => pros.stir(g, b.u.id, p.id)); assert.ok(r.loy < 70); p.lock = true; assert.match(see().why!, /鎖定/); p.lock = false;
  pros.handPros(g, a.c, b.u); assert.equal(p.owner, null, '買公司時多的那位回到市場'); pros.letGo(g, b.u.id, b.c.team[0]!.pro!); assert.ok(!see().full); pros.sign(g, b.u.id, left.id, pros.askFor(g, b.u, left)); assert.equal(left.owner, b.u.id);
  // 出價之後才滿：時間到不會變成第 6 位，簽約金退回
  const q = stage(g, 'million', a.c, { term: 0, loy: 30, pay: 8 }); a.u.guard = false; a.u.poachedAt = 0; pros.offer(g, b.u.id, q.id, pros.fairFor(g, b.u, q) * 1.8); for (let i = 0; i < 5; i++) more(q, { owner: b.u.id, at: null, idle: g.meta.now, contest: null }); quiet(g, CAREER.poachMs + 60_000); assert.equal(q.owner, a.u.id); assert.equal(q.contest, null);
});

test('同一種專長最多加到上限；多賺多少是算「這一位」，不是把一樣的全部拿掉', () => {
  const c = newStaffing(); c.floors = 20; const one = (pro: number, id = 'phone', star = 5): Member => ({ id, star, pay: 0, pro }), of = (n: number, id = 'phone') => Array.from({ length: n }, (_, i) => one(i + 1, id));
  c.team = of(3); const v = talentValue(c, one(3)); assert.ok(Math.abs(v - (studioRate(c) - studioRate({ ...c, team: of(2) }))) < 1e-6, '已經在公司的：少了他一位差多少'); assert.ok(Math.abs(talentValue(c, one(9)) - (studioRate({ ...c, team: of(4) }) - studioRate(c))) < 1e-6, '還沒來的：多了他一位差多少');
  for (const [id, kind] of [['monk', 'train'], ['groupbuy', 'hire'], ['gossip', 'luck'], ['chair', 'build'], ['retired', 'pay'], ['cat', 'auto']] as const) { assert.equal(skillSum(of(100, id), kind), SKILL_CAP[kind], id); assert.ok(skillSum(of(1, id), kind) < SKILL_CAP[kind]); }
  for (const [id, kind, v] of [['phone', 'revenue', 0.024], ['meme', 'market', 0.06]] as const) assert.ok(Math.abs(skillSum(of(100, id), kind) - 100 * v) < 1e-6, `${id} 沒有上限`);
  assert.equal(SKILL_CAP.luck, 0.2); c.team = of(100, 'monk'); assert.ok(trainCost(c, 'sales') >= 0.5 * trainCost({ ...c, team: [] }, 'sales') - 1); c.team = of(100, 'chair'); assert.equal(floorTimeMs(c), floorTimeMs({ ...c, team: [] }) / 2);
});

test('離職：太累或薪水低會提；慰留、預約、沒人要就休息一天', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'); a.u.guard = false; const p = stage(g, 'million', a.c, { pay: 0.5, loy: 12, term: 0 });
  for (let i = 0; i < 90 && !p.quit; i++) g.advance(g.meta.now + HOUR); assert.ok(p.quit > 0.5); assert.equal(pros.statusOf(g, p), 'quit'); assert.match(notes(g, a.u), /想離職/); p.level = 0; // 程度是抽的；心意已決留不住的情況在下一個測試
  pros.offer(g, b.u.id, p.id, pros.fairFor(g, b.u, p) * 1.2); const ask = p.quit; pros.stay(g, a.u.id, p.id); assert.equal(p.pay, ask); assert.ok(p.loy >= 55 && !p.contest); assert.match(notes(g, b.u), /慰留/); assert.ok(b.c.treasury >= 1e6 - 1);
  const again = () => { b.u.guard = false; Object.assign(p, { quit: 30, level: 0, contest: { why: 'quit', until: g.meta.now + CAREER.quitMs, offers: [] } }); };
  again(); pros.offer(g, b.u.id, p.id, pros.fairFor(g, b.u, p) * 1.2); quiet(g, CAREER.quitMs + 60_000); assert.equal(p.owner, b.u.id, '預約的人優先');
  again(); quiet(g, CAREER.quitMs + 60_000); assert.equal(pros.statusOf(g, p), 'rest'); throws(() => pros.offer(g, a.u.id, p.id, 500), /先休息/); quiet(g, CAREER.restMs + 60_000); assert.equal(pros.statusOf(g, p), 'hunt');
});

test('離職分程度：不嚴重的加薪留得住，心意已決的加多少都沒用；老闆可以先自己決定，沒空才自動加薪', () => {
  const g = world(4), { u, c } = boss(g, '甲'), p = stage(g, 'million', c, { pay: 90, loy: 75 }); g.touch(u.id); const quit = (level: 0 | 1 | 2) => Object.assign(p, { pay: 90, quit: 99, level, why: '想換工作', contest: { why: 'quit', until: g.meta.now + CAREER.quitMs, offers: [] } });
  quit(2); throws(() => pros.stay(g, u.id, p.id), /心意已決/); pros.raise(g, u.id, p.id, 500); assert.ok(p.quit, '加薪也沒用'); assert.equal(pros.proView(g, u, p).own!.level, 2); quiet(g, CAREER.quitMs + 60_000); assert.equal(p.owner, null, '開著自動留人也留不住'); assert.equal(pros.statusOf(g, p), 'rest');
  const q = stage(g, 'engineer', c, { pay: 30, loy: 75 }); Object.assign(q, { quit: 33, level: 0, contest: { why: 'quit', until: g.meta.now + CAREER.quitMs, offers: [] } }); quiet(g, HOUR); assert.equal(pros.statusOf(g, q), 'quit', '先讓老闆自己決定'); quiet(g, CAREER.quitMs); assert.equal(q.owner, u.id); assert.equal(q.pay, 33); assert.match(notes(g, u), /你沒空處理，自動幫頂尖工程師加薪/);
  u.guard = false; Object.assign(q, { quit: 36, level: 1, contest: { why: 'quit', until: g.meta.now + CAREER.quitMs, offers: [] } }); quiet(g, CAREER.quitMs + 60_000); assert.equal(q.owner, null, '沒開自動留人又沒處理，就走了');
});

test('工時正常也會有人想走，但不常；老闆三天沒上線就不再發生', () => {
  const count = (tired: number, online: boolean) => { let n = 0; for (let seed = 1; seed <= 18; seed++) { const g = world(seed), { u, c } = boss(g, '甲'), hold = ['million', 'engineer', 'retired', 'talker', 'phone', 'sheet'].map((id) => stage(g, id, c, { pay: 400, loy: 80 })); for (let h = 0; h < 10 * 24; h++) { if (online || !h) g.touch(u.id); c.tired = tired; for (const p of hold) if (p.owner === u.id) { p.loy = 65; if (p.quit) { n++; Object.assign(p, { quit: 0, contest: null }); } } g.advance(g.meta.now + HOUR, 30 * 60_000); } } return n; };
  const usual = count(20, true); assert.ok(usual >= 7 && usual <= 32, `180 天 ${usual} 次`); assert.ok(count(20, false) < usual, '沒上線就停了');
});

test('忠誠度 80 以上完全不會因為個人因素想離職；不到 80 還是會', () => {
  assert.equal(proItch(80), 0); assert.equal(proItch(79.5), 0, '畫面寫 80 就算 80'); assert.equal(proItch(100), 0); assert.ok(proItch(79) > 0.015 && proItch(40) > proItch(79));
  const quits = (loy: number) => { const g = world(6), { u, c } = boss(g, '甲'), p = stage(g, 'million', c, { pay: 400, loy, term: g.meta.now + 6 * DAY }); let n = 0; for (let h = 0; h < 48; h++) { g.touch(u.id); p.loy = loy; const old = g.rng.uniform; g.rng.uniform = () => 0.0001; try { pros.prosStep(g, g.meta.now - HOUR); } finally { g.rng.uniform = old; } if (p.quit) { n++; Object.assign(p, { quit: 0, contest: null }); } } return n; };
  assert.equal(quits(85), 0); assert.ok(quits(70) > 0);
});

test('合約到期前一天提醒：只提醒忠誠度不到 45 的，一份合約一次；自動留人會處理的寫清楚；舊存檔沒有這一欄也行', () => {
  const g = world(2), { u, c } = boss(g, '甲'), told = () => g.dirty.logs.filter((l) => l.userId === u.id && /合約再/.test(l.text)); g.touch(u.id); u.guard = false; c.brand = 48;
  const hold = (p: pros.Pro, loy: number, h: number) => { for (let i = 0; i < h; i++) { p.loy = loy; quiet(g, HOUR); } }, p = stage(g, 'million', c, { pay: 20, loy: 35, term: g.meta.now + 30 * HOUR }); assert.equal(p.told, undefined);
  hold(p, 35, 3); assert.equal(told().length, 0, '還有一天多，先不吵'); assert.equal(pros.proView(g, u, p).own!.end, null);
  hold(p, 35, 8); assert.equal(told().length, 1, '只提醒一次'); assert.match(told()[0]!.text, /再 24 小時到期，他可能不續約，可以先續約或加薪/); assert.deepEqual(told()[0]!.go, { tab: 'talent', pro: p.id }); assert.deepEqual(pros.proView(g, u, p).own!.end, { pay: null });
  g.at(c.id, () => pros.renew(g, u.id, p.id)); assert.equal(pros.proView(g, u, p).own!.end, null, '續約就不用再提醒'); p.term = g.meta.now + 20 * HOUR; hold(p, 35, 2); assert.equal(told().length, 2, '新的一份合約會再提醒');
  const q = stage(g, 'engineer', c, { pay: 30, loy: 60, term: g.meta.now + 20 * HOUR }); hold(q, 60, 5); assert.equal(told().length, 2, '會自動續約的不提醒'); hold(q, 20, 2); assert.equal(told().length, 3, '最後一天才掉下去的也提醒'); assert.match(told()[2]!.text, /要先加薪/);
  u.guard = true; const r = stage(g, 'retired', c, { pay: 1, loy: 44, term: g.meta.now + 12 * HOUR }); hold(r, 44, 1); const last = told().at(-1)!, pay = pros.proView(g, u, r).own!.end!.pay!; assert.match(last.text, /自動加薪到每小時 .+ 續約，不用處理/); assert.equal(last.tone, null); assert.ok(pay > 1); hold(r, 44, 13); assert.ok(r.term > g.meta.now + 6 * DAY && r.pay >= pay * 0.99, '說到做到');
});

test('只掛機的人不會無緣無故少人：自動加薪留人，薪水不超過他幫公司多賺的六成', () => {
  const g = world(2), { u, c } = boss(g, '甲'); for (const id of ['jobs', 'million', 'retired']) stage(g, id, c, { pay: basePay(id) });
  g.advance(g.meta.now + 20 * DAY, 30 * 60_000); const mine = pros.prosOf(g, u.id); assert.equal(mine.length, 3); assert.equal(c.team.length, 3); for (const p of mine) assert.ok(p.pay <= pros.guardLimit(g, p) * 1.01, `${p.talent} ${p.pay}`);
});

test('上班累積經驗升星，進修比較快；換公司星等不變', () => {
  assert.deepEqual([0, 23, 24, 96, 264, 599, 600, 9999].map(starOf), [1, 1, 2, 3, 4, 4, 5, 5]);
  const g = world(), { u, c } = boss(g, '甲'), p = stage(g, 'million', c); g.advance(g.meta.now + 25 * HOUR); assert.equal(pros.starsOf(p), 2); assert.equal(c.team[0]!.star, 2); assert.match(notes(g, u), /升到 2 星/);
  const xp = p.xp, cash = c.treasury, r = pros.study(g, u.id, p.id); assert.equal(p.xp, round2(xp + CAREER.study.hours)); assert.equal(c.treasury, round2(cash - r.cost)); throws(() => pros.study(g, u.id, p.id), /一天只能/);
  pros.letGo(g, u.id, p.id); assert.equal(p.owner, null); assert.equal(pros.starsOf(p), 2); assert.equal(c.team.length, 0);
});

test('主動應徵：公司形象好才常有人來，六小時內只等你一家，開價比較低', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), p = stage(g, 'jobs'), usual = pros.askFor(g, a.u, p); p.eye = { user: a.u.id, until: g.meta.now + CAREER.eyeMs };
  assert.ok(pros.askFor(g, a.u, p) < usual); throws(() => pros.offer(g, b.u.id, p.id, 500), /正在跟別家/); pros.sign(g, a.u.id, p.id, pros.askFor(g, a.u, p)); assert.ok(p.owner === a.u.id && p.loy > 75);
  let good = 0, bad = 0; for (let i = 0; i < 20 * 24; i++) { a.c.brand = 95; b.c.brand = 10; g.advance(g.meta.now + HOUR); } good = (notes(g, a.u).match(/主動來應徵/g) ?? []).length; bad = (notes(g, b.u).match(/主動來應徵/g) ?? []).length; assert.ok(good > bad * 2 && good > 8, `${good} ${bad}`);
});

test('新公司一定找得到划算的人，照推薦簽下來會賺更多', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const g = world(seed), u = g.addUser('新手'), c = g.found(u.id, '小店', INDUSTRY_IDS[seed % 8]!); g.hire(u.id, 'sales', true); g.advance(g.meta.now + 60_000);
    const ids = pros.bestPicks(g, u, c).map((p) => p.id), before = g.rate(c); assert.ok(ids.length > 0, `種子 ${seed}`); pros.signMany(g, u.id, ids); assert.ok(g.rate(c) > before);
  }
});

test('保護期：找工作的人和電腦公司的人都請得到，只有其他玩家的人不能挖', (t) => {
  const old = ARENA.rookieMs; ARENA.rookieMs = 3 * DAY; t.after(() => { ARENA.rookieMs = old; });
  const g = world(), a = boss(g, '甲'), n = boss(g, '新手'); n.u.createdAt = g.meta.now; assert.ok(g.shielded(n.u));
  const free = stage(g, 'phone'); pros.sign(g, n.u.id, free.id, pros.askFor(g, n.u, free)); assert.equal(free.owner, n.u.id, '直接簽得到');
  const star = stage(g, 'engineer'); pros.offer(g, n.u.id, star.id, pros.fairFor(g, n.u, star) * 1.5); assert.equal(star.contest!.offers.length, 1, '可以公開搶');
  const npc = g.active().find((c) => c.kind === 'npc')!, theirs = stage(g, 'connector'); Object.assign(theirs, { at: npc.id, owner: null, term: 0, since: 0 }); pros.offer(g, n.u.id, theirs.id, 100); assert.equal(theirs.contest!.offers.length, 1, '電腦公司的人可以挖');
  const held = stage(g, 'million', a.c, { term: 0 }); for (const f of [() => pros.offer(g, n.u.id, held.id, 500), () => pros.buyout(g, n.u.id, held.id), () => pros.stir(g, n.u.id, held.id)]) throws(f, /保護期間不能挖其他玩家的員工/);
  Object.assign(held, { quit: 30, contest: { why: 'quit', until: g.meta.now + HOUR, offers: [] } }); throws(() => pros.offer(g, n.u.id, held.id, 500), /保護期間不能挖其他玩家的員工/);
});

test('放棄搶人：簽約金一毛不差退回，由下一名遞補，24 小時內不能再出價', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), p = stage(g, 'jobs'), fair = pros.fairFor(g, a.u, p), view = (u: User) => pros.proView(g, u, p), money0 = a.c.treasury, spent = a.c.tally.spent;
  throws(() => pros.drop(g, a.u.id, p.id), /沒有在搶他/);
  pros.offer(g, b.u.id, p.id, fair); pros.offer(g, a.u.id, p.id, fair * 1.2); pros.offer(g, a.u.id, p.id, fair * 1.4); // 加價過一次，也只退實際付的
  const until = p.contest!.until, paid = money0 - a.c.treasury, mine = view(a.u).contest!.offers.find((o) => o.mine)!; assert.ok(paid > 0); assert.equal(mine.back, paid); assert.equal(view(a.u).contest!.offers.find((o) => !o.mine)!.back, 0, '看不到別人付多少');
  assert.deepEqual(pros.drop(g, a.u.id, p.id), { back: paid, company: '甲公司' }); assert.equal(a.c.treasury, money0); assert.equal(a.c.tally.spent, spent, '收支也還原');
  throws(() => pros.drop(g, a.u.id, p.id), /沒有在搶他/); assert.equal(a.c.treasury, money0, '不能退兩次');
  assert.equal(p.contest!.offers.length, 1); assert.equal(p.contest!.until, until, '時間不變'); assert.match(notes(g, b.u), /「甲公司」放棄搶人才/);
  throws(() => pros.offer(g, a.u.id, p.id, fair * 1.6), /放棄過他，24 小時後/); assert.equal(view(a.u).wait, g.meta.now + CAREER.dropMs); assert.equal(view(b.u).wait, 0);
  quiet(g, CAREER.huntMs - CAREER.holdMs + 60_000); throws(() => pros.drop(g, b.u.id, p.id), /1 小時不能放棄/); quiet(g, CAREER.holdMs); assert.equal(p.owner, b.u.id, '遞補的人得到他'); assert.equal(a.c.treasury >= money0, true);
});

test('放棄搶人：只有自己在搶就結束；挖角會告訴老闆；提離職的人照樣等時間到', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), p = stage(g, 'jobs'), fair = pros.fairFor(g, a.u, p);
  pros.offer(g, a.u.id, p.id, fair); pros.drop(g, a.u.id, p.id); assert.equal(p.contest, null); assert.equal(pros.statusOf(g, p), 'hunt'); throws(() => pros.offer(g, a.u.id, p.id, fair), /放棄過他/); quiet(g, CAREER.dropMs + 60_000); pros.offer(g, a.u.id, p.id, fair); assert.equal(p.contest!.offers.length, 1, '隔天可以再搶');
  const q = stage(g, 'million', a.c, { term: 0, loy: 60, pay: 20 }), cash = b.c.treasury; pros.offer(g, b.u.id, q.id, 60); pros.drop(g, b.u.id, q.id); assert.equal(q.contest, null); assert.equal(q.owner, a.u.id); assert.equal(q.pay, 20); assert.equal(b.c.treasury, cash); assert.match(notes(g, a.u), /「乙公司」放棄挖你的人才/);
  const r = stage(g, 'engineer', a.c, { pay: 30 }); a.u.guard = false; Object.assign(r, { quit: 36, level: 1, contest: { why: 'quit', until: g.meta.now + CAREER.quitMs, offers: [] } }); pros.offer(g, b.u.id, r.id, 60); pros.drop(g, b.u.id, r.id); assert.equal(pros.statusOf(g, r), 'quit'); assert.equal(r.quit, 36); assert.equal(r.contest!.offers.length, 0);
});

test('放棄搶人：公司負債時退款先補負債；公司換老闆後不能放棄拿錢', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), p = stage(g, 'jobs'); pros.offer(g, a.u.id, p.id, pros.fairFor(g, a.u, p));
  const { fee } = p.contest!.offers[0]!; Object.assign(a.c, { treasury: -100, debtUntil: g.meta.now + DAY }); pros.drop(g, a.u.id, p.id); assert.equal(a.c.treasury, round2(fee - 100)); assert.equal(a.c.debtUntil, 0);
  const q = stage(g, 'curie'); a.c.treasury = 1e6; pros.offer(g, a.u.id, q.id, pros.fairFor(g, a.u, q) * 1.2); const left = a.c.treasury; a.c.ownerId = b.u.id; assert.equal(pros.proView(g, a.u, q).contest!.offers[0]!.back, 0); throws(() => pros.drop(g, a.u.id, q.id), /不是你的了/); assert.equal(a.c.treasury, left);
});

test('稀有人才總數有上限：滿了不能再請，史詩不算；超過的保留，買公司時多的回到市場', () => {
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), kinds = TALENTS.filter((t) => t.rarity === 'R').map((t) => t.id), p = stage(g, 'phone'), more = (talent: string, o: Partial<pros.Pro>) => { const x = { ...structuredClone(p), id: ++g.meta.serial, talent, ...o }; g.meta.pros.push(x); return x; };
  const own = (n: number) => Array.from({ length: n }, (_, i) => more(kinds[(i % 6) + 6]!, { owner: b.u.id, idle: g.meta.now })), first = own(CAREER.most.R - 2);
  const free = Array.from({ length: 4 }, () => more('talker', {})); b.c.floors = 9; assert.equal(pros.bestPicks(g, b.u, b.c).filter((x) => pros.rarityOf(x) === 'R').length, 2, '只剩兩個名額');
  assert.equal(pros.signMany(g, b.u.id, free.map((x) => x.id)).joined.length, 2); assert.equal(pros.countOf(g, b.u.id, 'R'), CAREER.most.R);
  const left = free.find((x) => x.owner === null)!; throws(() => pros.sign(g, b.u.id, left.id, 999), new RegExp(`稀有人才已經有 ${CAREER.most.R} 位，到上限了`)); assert.match(pros.proView(g, b.u, left).why!, /稀有人才.*到上限了/);
  const epic = stage(g, 'million'); assert.equal(pros.proView(g, b.u, epic).full, null, '史詩不受影響');
  // 買公司：連多一間的名額也滿了，稀有回到市場，史詩照樣過來
  own(CAREER.more.R); const r = more('sheet', { owner: a.u.id, at: a.c.id }), e = more('engineer', { owner: a.u.id, at: a.c.id }); pros.syncAll(g); assert.deepEqual(pros.comeAlong(g, a.c, b.u).map((x) => x.id), [e.id]); pros.handPros(g, a.c, b.u); assert.equal(r.owner, null); assert.equal(e.owner, b.u.id);
  // 改規則前就超過的：全部留著，降到上限以下才能再請
  own(5); pros.syncAll(g); assert.equal(pros.countOf(g, b.u.id, 'R'), CAREER.most.R + CAREER.more.R + 5); assert.match(pros.proView(g, b.u, left).full!, /超過上限/); for (const x of first.slice(0, CAREER.more.R + 6)) pros.letGo(g, b.u.id, x.id); assert.equal(pros.proView(g, b.u, left).full, null);
});

test('稀有滿了：換人不能順便簽一位新的稀有，自己在家等的可以換上來', () => {
  const g = world(), a = boss(g, '甲'), p = stage(g, 'phone'), more = (o: Partial<pros.Pro>) => { const x = { ...structuredClone(p), id: ++g.meta.serial, talent: 'talker', ...o }; g.meta.pros.push(x); return x; };
  const out = more({ talent: 'sheet', owner: a.u.id, at: a.c.id }), home = more({ talent: 'monk', owner: a.u.id, idle: g.meta.now }); for (let i = 0; i < CAREER.most.R - 2; i++) more({ talent: ['meme', 'gossip', 'chair'][i % 3]!, owner: a.u.id, idle: g.meta.now });
  pros.syncAll(g); assert.equal(pros.countOf(g, a.u.id, 'R'), CAREER.most.R); const fresh = more({}); assert.ok(pros.proView(g, a.u, fresh).direct); assert.match(pros.proView(g, a.u, fresh).full!, /到上限了/);
  throws(() => pros.swap(g, a.u.id, out.id, fresh.id, 9999), /稀有人才.*到上限了/); assert.equal(out.at, a.c.id, '被擋下時原本的人不動'); assert.equal(fresh.owner, null);
  pros.swap(g, a.u.id, out.id, home.id, undefined); assert.deepEqual([home.at, out.at], [a.c.id, null]);
});

test('史詩人才總數有上限：同時搶好幾位，滿了就退簽約金；稀有、傳說不受影響', () => {
  const g = world(), a = boss(g, '甲'), epic = stage(g, 'million'), kinds = TALENTS.filter((t) => t.rarity === 'SR' && !['million', 'engineer'].includes(t.id)).map((t) => t.id), more = (talent: string, o: Partial<pros.Pro>) => { const x = { ...structuredClone(epic), id: ++g.meta.serial, talent, ...o }; g.meta.pros.push(x); return x; };
  const own = Array.from({ length: CAREER.most.SR - 1 }, (_, i) => more(kinds[i % 4]!, { owner: a.u.id, idle: g.meta.now })), next = more('engineer', {}); a.c.treasury = 1e6;
  for (const p of [epic, next]) pros.offer(g, a.u.id, p.id, pros.fairFor(g, a.u, p) * 2);
  const paid = next.contest!.offers[0]!.fee, before = a.c.treasury; pros.settle(g, epic); assert.equal(epic.owner, a.u.id); assert.equal(pros.countOf(g, a.u.id, 'SR'), CAREER.most.SR);
  pros.settle(g, next); assert.equal(next.owner, null); assert.equal(a.c.treasury, round2(before + paid), '簽約金全額退回');
  assert.match(pros.proView(g, a.u, next).full!, new RegExp(`史詩人才已經有 ${CAREER.most.SR} 位，到上限了`)); for (const t of ['phone', 'einstein']) assert.equal(pros.proView(g, a.u, stage(g, t)).full, null);
  more(kinds[4]!, { owner: a.u.id, idle: g.meta.now }); assert.match(pros.proView(g, a.u, next).full!, /超過上限/); for (const x of own.slice(0, 2)) pros.letGo(g, a.u.id, x.id); assert.equal(pros.proView(g, a.u, next).full, null);
  // 超過上限時，在家等座位的史詩照樣可以換上去：本來就算在總數裡
  const seat = more(kinds[0]!, { owner: a.u.id, at: a.c.id }), home = own.at(-1)!; while (pros.countOf(g, a.u.id, 'SR') <= CAREER.most.SR) more(kinds[3]!, { owner: a.u.id, idle: g.meta.now }); pros.syncAll(g); assert.equal(pros.proView(g, a.u, home).full, null); pros.swap(g, a.u.id, seat.id, home.id, undefined); assert.deepEqual([home.at, seat.at, seat.owner], [a.c.id, null, a.u.id]);
});

test('多開一間公司，稀有、史詩的上限變高但不到兩倍；少一間時超過的留著，買公司照買下後的間數算', () => {
  assert.deepEqual([1, 2, 3, 5].map((n) => mostOf('R', n)), [1, 2, 3, 5].map((n) => CAREER.most.R + CAREER.more.R * (n - 1))); assert.equal(mostOf('R', 0), CAREER.most.R); assert.equal(mostOf('SSR', 3), Infinity);
  for (const k of ['R', 'SR'] as const) assert.ok(mostOf(k, 2) > mostOf(k, 1) && mostOf(k, 2) < 2 * mostOf(k, 1), k);
  const g = world(), a = boss(g, '甲'), b = boss(g, '乙'), kinds = TALENTS.filter((t) => t.rarity === 'R').map((t) => t.id), p = stage(g, 'phone'), more = (talent: string, o: Partial<pros.Pro>) => { const x = { ...structuredClone(p), id: ++g.meta.serial, talent, ...o }; g.meta.pros.push(x); return x; };
  const own = (n: number) => Array.from({ length: n }, (_, i) => more(kinds[(i % 5) + 5]!, { owner: b.u.id, idle: g.meta.now })), full = () => pros.proView(g, b.u, p).full; own(CAREER.most.R); assert.match(full()!, /到上限了/);
  const c2 = g.found(b.u.id, '分店', 'tech'); assert.equal(full(), null, '開了分公司就有新名額'); own(CAREER.more.R); assert.match(full()!, new RegExp(`已經有 ${mostOf('R', 2)} 位，到上限了`));
  // 分公司沒了：人都留著，降到上限以下才能再請
  c2.status = 'retired'; pros.syncAll(g); assert.equal(pros.countOf(g, b.u.id, 'R'), mostOf('R', 2)); assert.match(full()!, new RegExp(`超過上限 ${CAREER.most.R} 位`));
  // 買公司：原本滿 15 位，買下第二間後多出來的名額馬上能用，畫面預告的和真的過來的一樣
  for (const x of pros.prosOf(g, b.u.id).slice(CAREER.most.R)) pros.leave(g, x, false);
  const come = Array.from({ length: CAREER.more.R + 2 }, (_, i) => more(kinds[i % 5]!, { owner: a.u.id, at: a.c.id })); pros.syncAll(g); assert.equal(pros.comeAlong(g, a.c, b.u).length, CAREER.more.R);
  pros.handPros(g, a.c, b.u); assert.equal(come.filter((x) => x.owner === b.u.id).length, CAREER.more.R); assert.equal(pros.countOf(g, b.u.id, 'R'), mostOf('R', 2));
});

test('全部加薪：高於行情的也加，所有公司一起；分很多次小幅加，忠誠不會比較多', () => {
  const g = world(), { u, c } = boss(g, '甲'), c2 = g.found(u.id, '分店', 'tech');
  const a = stage(g, 'phone', c, { pay: 500, loy: 40 }), b = stage(g, 'talker', c2, { pay: 10, loy: 40 }), home = stage(g, 'ontime', null, { owner: u.id, pay: 10, loy: 40, idle: g.meta.now }), gone = stage(g, 'cat', c, { pay: 10, loy: 40, quit: 12, level: 2 }), leaving = stage(g, 'night', c, { pay: 10, loy: 40, quit: 11, level: 1 });
  for (const bad of [0, -5, 101, 1.5, NaN, '10', undefined]) throws(() => pros.raiseEveryone(g, u.id, bad, true), /1～100%/);
  assert.equal(c.wage, 0, '擋下時什麼都沒動');
  const r = pros.raiseEveryone(g, u.id, 10, true); assert.deepEqual(r, { pros: 3, staff: c.people.length + c2.people.length, kept: 1 });
  assert.equal(a.pay, 550); assert.equal(b.pay, 11); assert.ok(Math.abs(a.loy - 45) < 1e-6 && Math.abs(b.loy - 45) < 1e-6); assert.equal(c.team.find((m) => m.pro === a.id)!.pay, 550, '公司名單跟著改');
  assert.equal(home.pay, 10, '在家待命的不加'); assert.equal(gone.pay, 10, '心意已決的不加'); assert.equal(leaving.quit, 0, '加到他要的就留下來'); assert.deepEqual([c.wage, c2.wage], [1, 1]);
  pros.raiseEveryone(g, u.id, 10, false); assert.deepEqual([c.wage, c2.wage], [1, 1], '沒勾一般員工就不動');
  a.pay = b.pay = 100; a.loy = b.loy = 0; for (let i = 0; i < 30; i++) pros.raiseEveryone(g, u.id, 1, false);
  const small = a.loy, end = a.pay; a.pay = 100; a.loy = 0; pros.raise(g, u.id, a.id, end); assert.ok(small <= a.loy + 0.1, `小幅 ${small}、一次 ${a.loy}`);
  a.pay = 1e5; const top = a.loy; pros.raiseEveryone(g, u.id, 100, false); assert.equal(a.pay, 1e5); assert.equal(a.loy, top, '到最高薪水就不再加忠誠');
});
