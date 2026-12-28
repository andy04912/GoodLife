// 全服大事件：先預告、全城一起倒數，時間到才揭曉。數值在 shared/economy.ts 的 MEGA。
// 結果在揭曉的那一刻才抽，之前記憶體、資料庫、API 裡都沒有答案，所以沒有東西可以外洩。
import { HOUR, MEGA, megaMove, nextMegaAt, signedPct } from '../shared/economy.ts';
import { MEGAS } from './content.ts';
import type { Game } from './game.ts';

/** 一次黑天鵝從凶兆到跌完最久多久。 */
const SWAN_SPAN = 2 * HOUR;

/** 時間到了就預告下一次。 */
export function megaStep(g: Game) {
  const { meta } = g, now = meta.now;
  if (!g.users.size || meta.mega) return; // 還沒有玩家（開服暖機）就不辦
  if (!meta.nextMega) meta.nextMega = nextMegaAt(now + MEGA.leadMs) - MEGA.leadMs;
  if (now < meta.nextMega) return;
  const at = meta.nextMega + MEGA.leadMs;
  meta.nextMega = nextMegaAt(Math.max(at, now + MEGA.leadMs)) - MEGA.leadMs;
  if (at > now) announce(g, at);
}

/** 預告：只挑電腦公司，玩家的公司不會被點名；正在飆漲、危機、黑天鵝或被買新聞的股票也不挑。 */
export function announce(g: Game, at: number) {
  const { meta, rng } = g, pool = g.active().filter((c) => c.kind === 'npc' && c.status === 'listed' && !meta.hot.some((h) => h.id === c.id) && !meta.crises.some((x) => x.id === c.id) && !meta.drifts.some((d) => d.target === 'price' && d.id === c.id));
  if (!pool.length) return null;
  const c = g.lively(pool, 1), up = rng.uniform() < MEGA.upShare, size = g.pick([...MEGA.sizes]), text = g.fresh(MEGAS[up ? 'up' : 'down'].map((x) => x.say)).replace('{c}', c.name);
  meta.mega = { id: ++meta.serial, companyId: c.id, name: c.name, up, size, at, text };
  g.event('mega', up ? 'up' : 'down', `大事件預告：${text}。股價預計 ${signedPct(megaMove(up, size, true))}，${clock(at)} 揭曉`, c);
  g.urgent = true;
  return meta.mega;
}
const clock = (t: number) => new Date(t).toLocaleTimeString('zh-TW', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false });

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
  const hit = g.rng.uniform() < MEGA.hit, move = megaMove(m.up, m.size, hit), log = Math.log(1 + move), from = g.price(c);
  c.lp += log;
  c.fund *= 1 + move;
  g.dirty.companies.add(c.id);
  const to = g.price(c), story = MEGAS[m.up ? 'up' : 'down'].find((x) => x.say.replace('{c}', m.name) === m.text), line = story ? story[hit ? 'hit' : 'flip'] : '結果出爐';
  meta.megaDone = { ...m, text: line, hit, move, from, to };
  g.event('mega', move > 0 ? 'up' : 'down', `大事件揭曉：${line}。「${c.name}」股價 ${signedPct(move)}，${hit ? '照預告走' : '跟預告相反'}`, c, null, undefined, move);
  for (const [uid, held] of g.holdings) {
    const h = held.get(c.id), diff = h ? Math.round(h.qty * (to - from)) : 0;
    // 在線的人會看到橫幅，不用再跳一次提示；只留紀錄，離線報告會列出來
    if (h) g.dirty.logs.push({ userId: uid, t: meta.now, text: `大事件揭曉：你持有的「${c.name}」股價 ${signedPct(move)}，市值 ${diff >= 0 ? '+' : '−'}${Math.abs(diff).toLocaleString('zh-TW')}`, amount: null, tone: move > 0 ? 'up' : 'down', companyId: c.id, go: { sheet: c.id } });
  }
  return { id: c.id, move: log };
}

/** 黑天鵝會跟大事件撞期的話，回傳要延到什麼時候；沒有撞期回傳 0。 */
export function swanWait(g: Game) {
  const { mega, nextMega, now } = g.meta;
  if (!mega && (!nextMega || now + SWAN_SPAN < nextMega)) return 0;
  return (mega?.at ?? nextMega + MEGA.leadMs) + MEGA.swanGapMs + 3 * HOUR * g.rng.uniform();
}

/** 停機超過五分鐘才開回來：停機期間該預告的那一次沒有人看得到，直接跳過，不補辦。已經預告過的照常揭曉。 */
export function skipMissed(g: Game, now: number) {
  const { meta } = g;
  if (now - meta.now > 5 * 60_000 && meta.nextMega && meta.nextMega < now) meta.nextMega = nextMegaAt(now + MEGA.leadMs) - MEGA.leadMs;
}
