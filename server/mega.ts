// 全服大事件：先預告、全城一起倒數，時間到才揭曉。
// 結果在揭曉的那一刻才抽，之前記憶體、資料庫、API 裡都沒有答案，所以沒有東西可以外洩。下一次的時間也只留在伺服器。
import { HOUR, MEGA, megaMove, megaPitch, signedPct } from '../shared/economy.ts';
import { MEGAS } from './content.ts';
import type { Company, Game } from './game.ts';
import { isTipped } from './insider.ts';
import { leversOn } from './lever.ts';
import { shortsOn } from './short.ts';

const MINUTE = 60_000;
/** 要調整頻率、幅度與機率只改這裡。玩家的畫面不寫機率，所以不放在 shared。 */
export const ODDS = {
  gapMs: [2 * HOUR, 3 * HOUR], // 兩次揭曉相隔多久，每次隨機
  sizes: [0.06, 0.08, 0.1], // 預告的漲跌幅，每次抽一個
  upShare: 0.5, // 預告「漲」的比例。可以做空之後，使用者 2026-12-30 同意從七成改成漲跌各半；不影響長期賺賠，見 scripts/short.ts
  hit: 0.6, // 照預告走的機率。hit ＝ (1 − hit) × MEGA.flip 時長期不賺不賠，兩個要一起改
  rest: 5, // 最近幾次點名過的公司不再點
  studio: { share: 0.5, sizes: [0.15, 0.2, 0.25], rest: 9 }, // 玩家的公司：多少次輪到它們、預告的漲跌幅、最近幾次點名過的不再點（大約一天）；見 scripts/fate.ts
} as const;

const between = (g: Game, [a, b]: readonly [number, number]) => a + (b - a) * g.rng.uniform();

/** 時間到了就預告下一次。 */
export function megaStep(g: Game) {
  const { meta } = g, now = meta.now;
  if (!g.users.size || meta.mega) return; // 還沒有玩家（開服暖機）就不辦
  if (!meta.nextMega) meta.nextMega = now + HOUR * g.rng.uniform();
  if (now < meta.nextMega) return;
  const at = Math.max(meta.nextMega, now - 5 * MINUTE) + MEGA.leadMs;
  if (announce(g, at)) meta.nextMega = at + between(g, ODDS.gapMs) - MEGA.leadMs; // 沒有股票可以點名就下一秒再試
}

/** 預告：電腦公司和玩家的公司都可能被點名；正在飆漲、危機、黑天鵝、被買新聞或正在搶經營權的股票不挑。 */
export function announce(g: Game, at: number) {
  const { meta, rng } = g, all = g.active().filter((c) => c.status === 'listed' && ![...meta.battles, ...meta.claims].some((b) => b.companyId === c.id) && !isTipped(g, c.id) && !meta.hot.some((h) => h.id === c.id) && !meta.crises.some((x) => x.id === c.id) && !meta.drifts.some((d) => d.target === 'price' && d.id === c.id && (d.from ?? 0) < at));
  const fresh = (kind: Company['kind'], rest: number) => all.filter((c) => c.kind === kind && !meta.megaPast.slice(-rest).includes(c.id)), { studio } = ODDS;
  const npcs = all.filter((c) => c.kind === 'npc'), mine = fresh('studio', studio.rest), rested = fresh('npc', ODDS.rest), pool = mine.length && (!npcs.length || rng.uniform() < studio.share) ? mine : rested.length ? rested : npcs;
  if (!pool.length) return null;
  const c = g.lively(pool, 1), up = rng.uniform() < ODDS.upShare, size = g.pick([...(c.kind === 'studio' ? studio : ODDS).sizes]), text = g.fresh(MEGAS[up ? 'up' : 'down'].map((x) => x.say)).replace('{c}', c.name);
  meta.mega = { id: ++meta.serial, companyId: c.id, name: c.name, up, size, at, text };
  meta.megaPast = [...meta.megaPast, c.id].slice(-Math.max(ODDS.rest, studio.rest));
  g.event('mega', up ? 'up' : 'down', `大事件預告：${text}。要不要賭一把？${megaPitch(up, size)}，${clock(at)} 揭曉`, c);
  if (c.ownerId) g.notice(c.ownerId, `你的公司「${c.name}」被大事件點名，${clock(at)} 揭曉：${megaPitch(up, size)}`, null, { sheet: c.id });
  g.urgent = true;
  return meta.mega;
}
export const clock = (t: number) => new Date(t).toLocaleTimeString('zh-TW', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false });

/**
 * 揭曉：這一刻才抽結果，股價一次到位。慢慢漲的話，看到結果再買就穩賺。
 * 電腦公司的獲利同步調整，合理價值跟著股價走，之後不會自己漲回來或跌回去，事後撿便宜也沒有好處。
 * 回傳股價變動的對數，給大盤計算用。
 */
export function settleMega(g: Game): { id: number; move: number } | null {
  const { meta } = g, m = meta.mega;
  if (!m || meta.now < m.at) return null;
  meta.mega = null;
  g.urgent = true;
  const c = g.companies.get(m.companyId);
  if (c?.status !== 'listed') { g.event('mega', null, `大事件取消：「${m.name}」已經不在市場上`); return null; }
  const hit = g.rng.uniform() < ODDS.hit, move = megaMove(m.up, m.size, hit), log = Math.log(1 + move), from = g.price(c);
  c.lp += log;
  if (c.kind === 'npc') c.fund *= 1 + move;
  else c.tide += log; // 玩家的公司只動股價，跟黑天鵝一樣：銀行、下市、宣傳費都看扣掉它的股價，之後 7 天消退一半
  g.dirty.companies.add(c.id);
  const to = g.price(c), story = MEGAS[m.up ? 'up' : 'down'].find((x) => x.say.replace('{c}', m.name) === m.text), line = story ? story[hit ? 'hit' : 'flip'] : '結果出爐';
  meta.megaDone = { ...m, text: line, hit, move, from, to };
  g.event('mega', move > 0 ? 'up' : 'down', `大事件揭曉：${line}。「${c.name}」股價 ${signedPct(move)}，${hit ? '照預告走' : '跟預告相反'}`, c, { move });
  if (c.ownerId) g.dirty.logs.push({ userId: c.ownerId, t: meta.now, text: `大事件揭曉：你的公司「${c.name}」股價 ${signedPct(move)}，公司賺的錢和借款額度不變`, amount: null, tone: move > 0 ? 'up' : 'down', companyId: c.id, go: { sheet: c.id } });
  for (const [uid, held] of g.holdings) {
    const h = held.get(c.id), diff = h ? Math.round(h.qty * (to - from)) : 0;
    // 在線的人會看到橫幅，不用再跳一次提示；只留紀錄，離線報告會列出來
    if (h) g.dirty.logs.push({ userId: uid, t: meta.now, text: `大事件揭曉：你持有的「${c.name}」股價 ${signedPct(move)}，市值 ${diff >= 0 ? '+' : '−'}${Math.abs(diff).toLocaleString('zh-TW')}`, amount: null, tone: move > 0 ? 'up' : 'down', companyId: c.id, go: { sheet: c.id } });
  }
  for (const { u, s } of shortsOn(g, c.id)) { const diff = Math.round(s.qty * (from - to)); g.dirty.logs.push({ userId: u.id, t: meta.now, text: `大事件揭曉：你做空的「${c.name}」股價 ${signedPct(move)}，空單 ${diff >= 0 ? '+' : '−'}${Math.abs(diff).toLocaleString('zh-TW')}`, amount: null, tone: diff >= 0 ? 'up' : 'down', companyId: c.id, go: { sheet: c.id } }); }
  for (const { u, l } of leversOn(g, c.id)) { const diff = Math.round(l.dir * l.qty * (to - from)); g.dirty.logs.push({ userId: u.id, t: meta.now, text: `大事件揭曉：你開槓桿的「${c.name}」股價 ${signedPct(move)}，槓桿單 ${diff >= 0 ? '+' : '−'}${Math.abs(diff).toLocaleString('zh-TW')}`, amount: null, tone: diff >= 0 ? 'up' : 'down', companyId: c.id, go: { sheet: c.id } }); }
  return { id: c.id, move: log };
}

/** 停機超過五分鐘才開回來：停機期間該預告的那一次沒有人看得到，不補辦，重新抽時間。已經預告過的照常揭曉。 */
export function skipMissed(g: Game, now: number) {
  const { meta } = g;
  if (now - meta.now > 5 * MINUTE && meta.nextMega < now) meta.nextMega = now + HOUR * g.rng.uniform();
}
