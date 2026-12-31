// 黑天鵝與牛市：全部股票一起跌、一起漲，沒有例外。幅度看產業平常的股價變動大小。
// 只推股價（Company.tide），不動公司賺錢的能力；銀行抵押、下市、宣傳費都用扣掉 tide 的股價算，所以不會有人因此被催收、被斷頭或下市。
// 消息發布後，接下來是漲是跌平均起來是 0：不然「跌完就買」或「看到牛市就買」會變成穩賺。改數字後跑 node scripts/waves.ts。
import { CFG, DAY, HOUR, INDUSTRIES, MEGA, type IndustryId } from '../shared/economy.ts';
import { BULLS, SWANS } from './content.ts';
import { onMarket } from './impact.ts';
import { insiders } from './insider.ts';
import type { Company, Game, GameEvent } from './game.ts';

const MINUTE = 60_000;
/** 要調整頻率與幅度只改這裡。玩家的畫面不寫這些數字，所以不放在 shared。 */
export const WAVE = {
  fadeH: 7 * 24, // 影響過多久剩一半：夠慢，撿便宜才不會變成穩賺
  restH: [6, 24], // 黑天鵝和牛市之間至少隔多久
  swan: {
    size: [0.17, 0.27], // 中等波動的股票跌多少（對數）
    lean: 0.25, // 劇本裡受災最重的產業多跌幾成，最輕的少跌幾成
    warned: 0.6, // 事前有凶兆的比例
    fallMs: [2 * MINUTE, 4 * MINUTE], // 跌完才發快報，來不及逃
    turnMs: [3 * HOUR, 10 * HOUR], // 過多久出現反彈或餘震，各一半
    turn: [0.25, 0.45], // 反彈或餘震是原本跌幅的幾成
  },
  bull: {
    gapMs: [3 * DAY, 6 * DAY], // 上一次結束到下一次開始
    size: [0.1, 0.15], // 發快報前先漲多少（對數）
    rampMs: [30 * MINUTE, 60 * MINUTE],
    perHour: 0.006, // 發快報後每小時再漲多少
    endPerHour: 1 / 12, // 每小時有多少機會結束；平均 12 小時，誰都不知道是哪一刻
    dropMs: [2 * MINUTE, 4 * MINUTE], // 結束時吐回一段
  },
} as const;

/** 進行中的牛市。endAt：已經抽到要結束，但大事件正在倒數，等揭曉後才結束。 */
export interface Bull { name: string; from: number; end: string; endAt: number }
/** 黑天鵝之後的反彈或餘震：到時間才抽是哪一種。 */
export interface Shock { at: number; name: string; calm: string; falls: Record<number, number> }

const between = (g: Game, [a, b]: readonly [number, number]) => a + (b - a) * g.rng.uniform();
/** 波動越大的產業漲跌越多；中等波動＝1。 */
export const beta = (i: IndustryId) => (INDUSTRIES[i].vol / 0.055) ** 0.7;
/** 牛市結束時吐回多少（對數）：剛好抵掉「繼續漲」的期望值，什麼時候買、什麼時候賣平均都一樣。 */
export const bullDrop = (i: IndustryId) => -Math.log(1 - (WAVE.bull.perHour * beta(i)) / WAVE.bull.endPerHour);

const listed = (g: Game) => g.active().filter((c) => c.status === 'listed');
/** 排好每一檔要漲跌多少，回傳大盤大約會動幾成。 */
function push(g: Game, start: number, span: number, by: (c: Company) => number) {
  let before = 0, after = 0;
  for (const c of listed(g)) {
    const x = by(c), value = c.shares * g.price(c);
    g.meta.drifts.push({ target: 'tide', id: c.id, perMs: x / span, from: start, until: start + span });
    before += value; after += value * Math.exp(x);
  }
  return before ? after / before - 1 : 0;
}
const say = (g: Game, t: number, kind: GameEvent['kind'], tone: 'up' | 'down', text: string, move?: number) => void g.meta.queue.push({ t, kind, tone, text, companyId: null, ...(move && { impact: [onMarket(move)], wave: move }) });

/** 大事件倒數時不插隊：從 start 起 span 毫秒撞到倒數（前面多留 5 分鐘，免得同一步裡剛好碰上），就延到揭曉之後。 */
export function clearStart(g: Game, start: number, span: number) {
  const { mega, nextMega } = g.meta, lead = MEGA.leadMs, ends = [mega?.at ?? 0, nextMega ? nextMega + lead : 0];
  for (const at of ends) if (start < at && start + span > at - lead - 5 * MINUTE) start = at + between(g, [2 * MINUTE, 15 * MINUTE]);
  return start;
}

/** 黑天鵝：幾分鐘內全部一起跌，跌完才發快報；幾小時後不是反彈就是餘震，剩下的慢慢補回來。 */
export function spawnSwan(g: Game) {
  const { rng, meta } = g, { swan: S } = WAVE, now = meta.now, s = g.pick(SWANS), warned = rng.uniform() < S.warned;
  const span = between(g, S.fallMs), start = clearStart(g, now + (warned ? (40 + 50 * rng.uniform()) * MINUTE : 0), span), end = start + span, size = between(g, S.size), falls: Shock['falls'] = {};
  if (warned) { meta.omenAt = now; g.event('rumor', 'down', s.omen); }
  const move = push(g, start, span, (c) => (falls[c.id] = -size * beta(c.industry) * (1 + S.lean * (s.hard.includes(c.industry) ? 1 : s.soft.includes(c.industry) ? -1 : 0)) * (0.9 + 0.2 * rng.uniform())));
  say(g, end, 'swan', 'down', `黑天鵝・${s.name}：${s.text}`, move);
  meta.swan = { name: s.name, from: end, until: end + 2 * HOUR };
  meta.shock = { at: end + between(g, S.turnMs), name: s.name, calm: s.calm, falls };
  meta.nextSwan = start + between(g, [CFG.swanMinDays * DAY, CFG.swanMaxDays * DAY]);
  if (meta.nextBull) meta.nextBull = Math.max(meta.nextBull, meta.shock.at + between(g, WAVE.restH) * HOUR);
  return { swan: s, start, end, move };
}
/** 反彈和餘震一樣大、機會各半，所以跌完買進平均不賺不賠。 */
function settleShock(g: Game) {
  const { meta } = g, x = meta.shock!, { swan: S } = WAVE, part = between(g, S.turn), up = g.rng.uniform() < 0.5, span = between(g, S.fallMs), end = meta.now + span;
  meta.shock = null;
  g.urgent = true;
  const move = push(g, meta.now, span, (c) => { const back = part * (1 - Math.exp(x.falls[c.id] ?? 0)); return Math.log(1 + (up ? back : -back)); });
  if (up) return say(g, end, 'swan', 'up', `${x.calm}，股市反彈`, move);
  say(g, end, 'swan', 'down', `餘震・${x.name}：大家回家想了想，越想越怕，又賣了一輪`, move);
  say(g, end + (12 + 10 * g.rng.uniform()) * HOUR, 'swan', 'up', x.calm);
}

/** 牛市：先悶著漲一段，發快報後再慢慢漲，隨時可能結束；結束時吐回一段。 */
export function spawnBull(g: Game) {
  const { meta } = g, { bull: B } = WAVE, s = g.pick(BULLS), span = between(g, B.rampMs), start = clearStart(g, meta.now, span), end = start + span, size = between(g, B.size);
  const move = push(g, start, span, (c) => size * beta(c.industry));
  say(g, end, 'bull', 'up', `牛市・${s.name}：${s.text}`, move);
  meta.bull = { name: s.name, from: end, end: s.end, endAt: 0 };
  return { bull: s, start, end, move };
}
/** 牛市每一步漲多少（對數）；還沒發快報或正在等結束都照常。 */
export const bullPerMs = (g: Game, i: IndustryId) => (g.meta.bull && g.meta.now > g.meta.bull.from ? (WAVE.bull.perHour * beta(i)) / HOUR : 0);
function endBull(g: Game) {
  const { meta } = g, b = meta.bull!, span = between(g, WAVE.bull.dropMs), move = push(g, meta.now, span, (c) => -bullDrop(c.industry));
  say(g, meta.now + span, 'bull', 'down', `牛市結束・${b.name}：${b.end}`, move);
  meta.bull = null;
  meta.nextBull = meta.now + between(g, WAVE.bull.gapMs);
  meta.nextSwan = Math.max(meta.nextSwan, meta.now + between(g, WAVE.restH) * HOUR);
  g.urgent = true;
}

/** 每一步都看：該來的來，該結束的結束。 */
export function waveStep(g: Game, dt: number) {
  const { meta } = g, { now } = meta, b = meta.bull;
  if (!meta.nextBull) meta.nextBull = now + (1 + 2 * g.rng.uniform()) * DAY; // 舊存檔第一次開機
  if (insiders(g)) return; // 有人買了內線情報：這十分鐘不開始新的全面漲跌，免得把情報蓋過去
  if (meta.shock && now >= meta.shock.at && (meta.shock.at = clearStart(g, now, WAVE.swan.fallMs[1])) <= now) settleShock(g);
  if (b && now > b.from) {
    if (!b.endAt && g.rng.uniform() < 1 - Math.exp((-WAVE.bull.endPerHour * dt) / HOUR)) b.endAt = clearStart(g, now, WAVE.bull.dropMs[1]);
    if (b.endAt && now >= b.endAt) endBull(g);
  }
  if (!b && !meta.shock && now >= meta.nextSwan) spawnSwan(g);
  else if (!b && !meta.shock && now >= meta.nextBull && now < meta.nextSwan) spawnBull(g);
}
