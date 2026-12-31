// 抓內線交易：一個人開槓桿、另一個人買同方向的新聞，互相配合就穩賺。同一組人一再這樣做，就沒收賺的錢，兩個人都罰。
// 使用者 2026-12-31：「如果經常出現同一組人馬購買槓桿 + 買新聞，這樣就直接抓內線交易，直接扣收入，並且罰款」。數值在 shared/arena.ts 的 RING。
import { round2, type Lever } from '../shared/economy.ts';
import { RING } from '../shared/arena.ts';
import type { Company, Game, User } from './game.ts';

/** 配合一次：a 平倉賺了 gain，中間 b 幫忙買了新聞。deal 是同一張槓桿單，好幾個人幫忙買會有好幾筆；done 是已經沒收過。 */
export interface Hit { a: number; b: number; t: number; gain: number; deal: number; done?: boolean }
const num = (n: number) => Math.round(n).toLocaleString('zh-TW');

/** 平倉有賺時呼叫；次數到了當場處理。沒到以前不提示，剛好碰上的人才不會莫名其妙。回傳平倉的人被沒收加罰款多少。 */
export function ringStep(g: Game, u: User, c: Company, l: Lever, gain: number): number {
  const { meta } = g, { now } = meta;
  meta.ring = meta.ring.filter((x) => now - x.t < RING.ms);
  if (gain <= 0) return 0;
  const helpers = new Set(meta.ads.filter((x) => x.target === c.id && !x.caught && x.up === l.dir > 0 && x.buyer !== u.id && x.t >= l.at - RING.beforeMs).map((x) => x.buyer)), deal = ++meta.serial;
  for (const b of helpers) meta.ring.push({ a: u.id, b, t: now, gain, deal });
  const same = (x: Hit, b: number) => (x.a === u.id && x.b === b) || (x.a === b && x.b === u.id); // 兩個人輪流當開槓桿的人也算同一組
  const bad = [...helpers].filter((b) => new Set(meta.ring.filter((x) => same(x, b)).map((x) => x.deal)).size >= RING.times);
  if (!bad.length) return 0;
  const deals = new Set(meta.ring.filter((x) => !x.done && bad.some((b) => same(x, b))).map((x) => x.deal)), hits = [...deals].map((d) => meta.ring.find((x) => x.deal === d)!), team = [u.id, ...bad]; // 一張單只沒收一次
  for (const x of meta.ring) if (deals.has(x.deal)) x.done = true;
  const all = round2(hits.reduce((n, x) => n + x.gain, 0)), fine = round2(all * RING.fine);
  let paid = 0;
  for (const id of team) {
    const who = g.user(id), took = round2(hits.reduce((n, x) => n + (x.a === id ? x.gain : 0), 0)), bill = round2(took + fine);
    g.credit(id, -bill, 'fine', c); // 跟買新聞被抓包一樣照扣，現金可以變成負的
    g.notice(id, `你和${team.filter((x) => x !== id).map((x) => g.user(x).name).join('、')}一個開槓桿、一個買新聞，聯手操作股價被抓：${took ? `沒收賺的 ${num(took)}，` : ''}罰款 ${num(fine)}${who.cash < 0 ? `。現金變成 −${num(-who.cash)}，之後的收入會補回來` : ''}`, 'down', { tab: 'assets' });
    if (id === u.id) paid = bill;
  }
  g.event('expose', 'down', `抓到內線交易！${team.map((x) => g.user(x).name).join('、')}一個開槓桿、一個買新聞，一再聯手操作股價。沒收 ${num(all)}，每人再罰 ${num(fine)}`);
  return paid;
}
