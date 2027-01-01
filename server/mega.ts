// 全服大事件：先預告、全城一起倒數，時間到才揭曉。
// 結果在揭曉的那一刻才抽，之前記憶體、資料庫、API 裡都沒有答案，所以沒有東西可以外洩。下一次的時間也只留在伺服器。
import { HOUR, MEGA, megaLuck, megaOdds, megaPitch, signedPct } from '../shared/economy.ts';
import type { MegaDone, MegaView } from '../shared/api.ts';
import { MEGAS } from './content.ts';
import type { Game } from './game.ts';
import { isTipped } from './insider.ts';
import { leversOn } from './lever.ts';
import { shortsOn } from './short.ts';

const MINUTE = 60_000;
/** 多久一次、怎麼點名。玩家不該知道下一次什麼時候來，所以不放在 shared；機率與幅度是公開的，在 shared/economy.ts 的 MEGA。 */
export const ODDS = {
  gapMs: [2 * HOUR, 3 * HOUR], // 兩次揭曉相隔多久，每次隨機
  upShare: 0.5, // 故事是好事的比例；只影響文字，漲跌的機率另外抽
  rest: 5, // 最近幾次點名過的公司不再點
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

/** 預告：只挑電腦公司，玩家的公司不會被點名；正在飆漲、危機、黑天鵝或被買新聞的股票也不挑。 */
export function announce(g: Game, at: number) {
  const { meta, rng } = g, pool = g.active().filter((c) => c.kind === 'npc' && c.status === 'listed' && !isTipped(g, c.id) && !meta.hot.some((h) => h.id === c.id) && !meta.crises.some((x) => x.id === c.id) && !meta.drifts.some((d) => d.target === 'price' && d.id === c.id && (d.from ?? 0) < at));
  if (!pool.length) return null;
  const fresh = pool.filter((c) => !meta.megaPast.includes(c.id)), c = g.lively(fresh.length ? fresh : pool, 1), up = rng.uniform() < ODDS.upShare, [lo, hi] = MEGA.odds, odds = (Math.round(lo * 20) + Math.floor(rng.uniform() * (Math.round((hi - lo) * 20) + 1))) / 20, bet = megaOdds(odds, g.pick([...MEGA.big])), text = g.fresh(MEGAS[up ? 'up' : 'down'].map((x) => x.say)).replace('{c}', c.name);
  meta.mega = { id: ++meta.serial, companyId: c.id, name: c.name, up, ...bet, at, text };
  meta.megaPast = [...meta.megaPast, c.id].slice(-ODDS.rest);
  g.event('mega', null, `大事件預告：${text}。要不要賭一把？${megaPitch(bet)}，${clock(at)} 揭曉`, c);
  g.urgent = true;
  return meta.mega;
}
export const clock = (t: number) => new Date(t).toLocaleTimeString('zh-TW', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false });

/**
 * 揭曉：這一刻才抽結果，股價一次到位。慢慢漲的話，看到結果再買就穩賺。
 * 公司獲利同步調整，合理價值跟著股價走，之後不會自己漲回來或跌回去，事後撿便宜也沒有好處。
 * 回傳股價變動的對數，給大盤計算用。
 */
export function settleMega(g: Game): { id: number; move: number } | null {
  const { meta } = g, m = meta.mega;
  if (!m || meta.now < m.at) return null;
  meta.mega = null;
  g.urgent = true;
  const c = g.companies.get(m.companyId);
  if (c?.status !== 'listed') { g.event('mega', null, `大事件取消：「${m.name}」已經不在市場上`); return null; }
  const rise = g.rng.uniform() < m.odds, move = rise ? m.rise : -m.fall, log = Math.log(1 + move), from = g.price(c);
  c.lp += log;
  c.fund *= 1 + move;
  g.dirty.companies.add(c.id);
  const to = g.price(c), story = MEGAS[m.up ? 'up' : 'down'].find((x) => x.say.replace('{c}', m.name) === m.text), line = story ? story[rise === m.up ? 'hit' : 'flip'] : '結果出爐';
  meta.megaDone = { ...m, text: line, move, from, to };
  g.event('mega', move > 0 ? 'up' : 'down', `大事件揭曉：${line}。「${c.name}」股價 ${signedPct(move)}，${megaLuck(m.odds, move)}`, c, { move });
  for (const [uid, held] of g.holdings) {
    const h = held.get(c.id), diff = h ? Math.round(h.qty * (to - from)) : 0;
    // 在線的人會看到橫幅，不用再跳一次提示；只留紀錄，離線報告會列出來
    if (h) g.dirty.logs.push({ userId: uid, t: meta.now, text: `大事件揭曉：你持有的「${c.name}」股價 ${signedPct(move)}，市值 ${diff >= 0 ? '+' : '−'}${Math.abs(diff).toLocaleString('zh-TW')}`, amount: null, tone: move > 0 ? 'up' : 'down', companyId: c.id, go: { sheet: c.id } });
  }
  for (const { u, s } of shortsOn(g, c.id)) { const diff = Math.round(s.qty * (from - to)); g.dirty.logs.push({ userId: u.id, t: meta.now, text: `大事件揭曉：你做空的「${c.name}」股價 ${signedPct(move)}，空單 ${diff >= 0 ? '+' : '−'}${Math.abs(diff).toLocaleString('zh-TW')}`, amount: null, tone: diff >= 0 ? 'up' : 'down', companyId: c.id, go: { sheet: c.id } }); }
  for (const { u, l } of leversOn(g, c.id)) { const diff = Math.round(l.dir * l.qty * (to - from)); g.dirty.logs.push({ userId: u.id, t: meta.now, text: `大事件揭曉：你開槓桿的「${c.name}」股價 ${signedPct(move)}，槓桿單 ${diff >= 0 ? '+' : '−'}${Math.abs(diff).toLocaleString('zh-TW')}`, amount: null, tone: diff >= 0 ? 'up' : 'down', companyId: c.id, go: { sheet: c.id } }); }
  return { id: c.id, move: log };
}

/** 改版前就在倒數或剛揭曉的大事件：那時只存方向與幅度，照當時的規則（六成照預告、四成反向 1.5 倍）補上機率。 */
export function fillOdds<T extends MegaView | MegaDone>(m: (T & { size?: number }) | null): T | null {
  if (!m || m.odds !== undefined) return m;
  const { size = 0, ...x } = m, far = size * 1.5;
  return { ...x, ...(m.up ? { odds: 0.6, rise: size, fall: far } : { odds: 0.4, rise: far, fall: size }) } as unknown as T;
}

/** 停機超過五分鐘才開回來：停機期間該預告的那一次沒有人看得到，不補辦，重新抽時間。已經預告過的照常揭曉。 */
export function skipMissed(g: Game, now: number) {
  const { meta } = g;
  if (now - meta.now > 5 * MINUTE && meta.nextMega < now) meta.nextMega = now + HOUR * g.rng.uniform();
}
