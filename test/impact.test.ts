// 消息當下造成的影響：數字要跟實際發生的一樣，而且不能洩漏還沒公開的事。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOUR, INDUSTRIES, INDUSTRY_IDS, signedPct } from '../shared/economy.ts';
import { MEDIA } from '../shared/arena.ts';
import { Game, makeRng, type Company, type GameEvent } from '../server/game.ts';
import { spawnSwan } from '../server/waves.ts';
import { audit, buyAd } from '../server/politics.ts';

const T0 = Date.UTC(2026, 11, 23, 4), MINUTE = 60_000;
function world(seed = 1) {
  const g = new Game(makeRng(seed)), news: GameEvent[] = [];
  g.seed(T0, 2 * HOUR);
  g.onEvent = (e) => void news.push(e);
  return { g, news };
}
const texts = (e: GameEvent | undefined) => e?.impact?.map((x) => x.text) ?? [];
const num = (t: string) => Number(/([+−])([\d.]+)%/.exec(t)!.slice(1).join('').replace('−', '-')) / 100;
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 0.0051, `${what}：寫 ${a}，實際 ${b}`);
function firm(g: Game, name: string): { id: number; c: Company } {
  const u = g.addUser(`老闆${name}`), c = g.found(u.id, name, 'food');
  c.floors = 5; g.ipo(u.id, 0.2); c.listedAt = 0; u.createdAt = 0; u.cash = u.purse = 1e7; u.favor = 50; u.capital = 1e7;
  return { id: u.id, c };
}

test('隨機消息寫的數字，就是它真正推動的幅度；傳聞和虛驚的凶兆不寫', () => {
  const { g, news } = world(), kinds = new Map<string, number>(), spawn = (g as unknown as { spawnNews(): void }).spawnNews.bind(g);
  firm(g, '阿金工坊'); news.length = 0;
  for (let i = 0; i < 600; i++) {
    g.meta.drifts = []; news.length = 0; spawn();
    const e = news[0]!, drifts = g.meta.drifts;
    kinds.set(e.kind, (kinds.get(e.kind) ?? 0) + 1);
    if (e.kind === 'rumor') { assert.equal(e.impact, undefined, '傳聞寫了影響就等於說出真假'); continue; }
    assert.equal(e.impact!.length, drifts.length, e.text);
    drifts.forEach((d, k) => { const x = e.impact![k]!, real = Math.expm1(d.perMs * (d.until - g.meta.now)); near(num(x.text), real, `${e.kind} ${x.text}`); assert.equal(x.tone, real > 0 ? 'up' : 'down'); if (d.target === 'industry') assert.ok(x.text.startsWith(INDUSTRIES[INDUSTRY_IDS.find((q) => q === d.id)!].name)); });
  }
  for (const k of ['meme', 'industry', 'company', 'gossip', 'rumor']) assert.ok(kinds.get(k), `沒有測到 ${k}`);
});

test('飆漲和回落只寫發布前已經發生的，不透露之後還會怎麼走', () => {
  let early = 0, late = 0;
  for (let seed = 1; seed < 30; seed++) {
    const { g } = world(seed); g.meta.queue = []; g.meta.drifts = [];
    const r = g.spawnSurge()!, moved = (t: number) => Math.expm1(g.meta.drifts.filter((d) => d.target === 'price' && d.id === r.company.id).reduce((n, d) => n + d.perMs * Math.max(0, Math.min(t, d.until) - Math.max(g.meta.now, d.from ?? 0)), 0));
    const [start, end] = g.meta.queue; near(num(start!.impact![0]!.text), moved(start!.t), '飆漲');
    assert.ok(start!.t < r.top, '回落前一定發了'); if (start!.t < r.peak) early++; else late++;
    if (r.real) near(num(end!.impact![0]!.text), moved(end!.t), '守住'); else near(num(end!.impact![0]!.text), (1 + moved(end!.t)) / (1 + moved(r.top)) - 1, '回落');
  }
  assert.ok(early > 5 && late > 5, `發布時間要隨機：還在漲 ${early} 次、已經漲完 ${late} 次`);
});

test('財務危機每次都寫同一個範圍，看不出會跌到哪裡、會不會倒', () => {
  const seen = new Set<string>(); for (let seed = 1; seed < 12; seed++) { const { g, news } = world(seed); news.length = 0; assert.ok(g.spawnCrisis()); seen.add(texts(news.at(-1)).join()); }
  assert.deepEqual([...seen], ['股價約 −36～53%']);
});

test('黑天鵝寫大盤跌多少；凶兆不寫', () => {
  for (let seed = 1; seed < 9; seed++) { const { g, news } = world(seed); news.length = 0; spawnSwan(g); const [down, ...more] = g.meta.queue.filter((q) => q.kind === 'swan'); assert.match(down!.impact![0]!.text, /^大盤約 −\d+%$/); assert.equal(more.length, 0, '反彈還是餘震，到時候才決定'); for (const e of news) assert.equal(e.impact, undefined, e.text); }
});

test('買新聞：沒被抓到只寫股價，被抓到寫出兩家公司；國稅局寫股價和營收', () => {
  const { g, news } = world(), a = firm(g, '阿金工坊'), b = firm(g, '小魚商行'), at = (r: number, f: () => unknown) => { const old = g.rng.uniform; g.rng.uniform = () => r; news.length = 0; try { f(); } finally { g.rng.uniform = old; } };
  at(0.99, () => buyAd(g, a.id, b.c.id, false, 'front'));
  assert.equal(news[0]!.kind, 'ad'); assert.equal(news[0]!.impact!.length, 1, '寫營收或誰得利就看得出是買的'); assert.match(texts(news[0])[0]!, /^股價約 −\d+%$/); near(-num(texts(news[0])[0]!), g.meta.ads[0]!.hit, '買新聞');
  at(0, () => buyAd(g, a.id, b.c.id, false, 'whisper'));
  assert.equal(news[0]!.kind, 'expose'); assert.equal(texts(news[0])[0], `「阿金工坊」股價約 ${signedPct(-MEDIA.shame)}`); assert.match(texts(news[0])[1]!, /^「小魚商行」股價約 \+/); assert.equal(news[0]!.impact![1]!.companyId, b.c.id);
  at(0, () => audit(g, a.id, b.c.id));
  assert.deepEqual(texts(news.find((e) => e.kind === 'gov')), ['股價約 −6%', '營收 −10%，12 小時']);
});

test('影響存在消息裡不會再變；排隊中的舊消息沒有這一項也照常發布', () => {
  const { g, news } = world(), c = g.active()[0]!; news.length = 0;
  g.meta.queue = [{ t: g.meta.now + MINUTE, kind: 'company', tone: 'up', text: '舊消息', companyId: c.id }, { t: g.meta.now + MINUTE, kind: 'company', tone: 'up', text: '新消息', companyId: c.id, impact: [{ text: '股價 +5%', tone: 'up' }] }];
  g.advance(g.meta.now + 2 * MINUTE);
  const old = news.find((e) => e.text === '舊消息')!, fresh = news.find((e) => e.text === '新消息')!, was = JSON.stringify(fresh);
  assert.ok(!('impact' in old)); g.advance(g.meta.now + HOUR); assert.equal(JSON.stringify(fresh), was); assert.deepEqual(texts(fresh), ['股價 +5%']);
  g.goBust(c, '{c}倒了'); assert.deepEqual(texts(news.find((e) => e.kind === 'bust')), ['股價歸零']);
});
