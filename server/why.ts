// 總資產為什麼變多或變少：逐項列出來，加起來剛好等於變動的總數。
import type { WhyGroup, WhyLine } from '../shared/api.ts';
import { outPrice } from './force.ts';
import { CFG, INDUSTRIES, leverWorth, shortWorth } from '../shared/economy.ts';
import type { Company, Game, LedgerRow, User } from './game.ts';

/** 某個時間點的資產。held：持股的股數與股價；firms：自己的公司。 */
export interface Snap {
  t: number; worth: number; cash: number; stocks: number; company: number;
  held: Record<number, [number, number]>;
  short?: Record<number, number>; // 空單現在值多少；舊紀錄沒有
  lever?: Record<number, number>; // 槓桿單現在值多少；舊紀錄沒有
  firms: Record<number, { shares: number; price: number; money: number; stake: number; rate: number }>;
  rough?: boolean; // 從歷史紀錄回推的，說不出股價是被什麼推動的
}
/** 自家股價從某個時間點到現在，各種原因各推了多少（對數）。 */
export interface Sway { event: number; market: number; noise: number; value: number }
export const calmSway = (): Sway => ({ event: 0, market: 0, noise: 0, value: 0 });

/** 公司裡實際的錢：現金、花下去還沒反映的升級、待收成，扣掉欠款。 */
const moneyOf = (c: Company) => c.treasury + c.works + c.pending * (1 - CFG.payout) - c.loan - c.due - (c.wind?.owe ?? 0);
export function snap(g: Game, userId: number): Snap {
  const p = g.worthParts(userId), held: Snap['held'] = {}, firms: Snap['firms'] = {};
  for (const [id, h] of g.holdings.get(userId) ?? []) held[id] = [h.qty, g.price(g.company(id))];
  const short = Object.fromEntries(Object.entries(g.user(userId).shorts).map(([id, s]) => [id, shortWorth(s, g.price(g.company(Number(id))))]));
  const lever = Object.fromEntries(Object.entries(g.user(userId).levers).map(([id, l]) => [id, leverWorth(l, outPrice(g, g.company(Number(id)), l))]));
  for (const c of g.studiosOf(userId)) firms[c.id] = { shares: c.status === 'listed' ? c.founderShares : 0, price: c.status === 'listed' ? g.price(c) : 0, money: moneyOf(c), stake: g.stake(c), rate: g.rate(c) };
  return { t: g.meta.now, worth: g.networth(userId), ...p, held, short, lever, firms };
}

const pct = (x: number) => `${x >= 0 ? '+' : '−'}${(Math.abs(x) * 100).toFixed(1)}%`, int = (n: number) => Math.round(n).toLocaleString('zh-TW');
/** 四捨五入後把零頭併進最大的一項，讓每一組加起來剛好等於小計。 */
function tidy(name: string, key: WhyGroup['key'], total: number, lines: WhyLine[]): WhyGroup {
  const amount = Math.round(total), out = lines.map((x) => ({ ...x, amount: Math.round(x.amount) })).filter((x) => x.amount).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)), rest = amount - out.reduce((n, x) => n + x.amount, 0);
  if (rest && Math.abs(rest) <= out.length + 1 && out[0]) out[0].amount += rest; else if (rest) out.push({ text: '其他', amount: rest });
  return { key, name, amount, lines: out.filter((x) => x.amount) };
}

const CASH: Partial<Record<LedgerRow['kind'], string>> = { dividend: '股票分紅', collect: '公司收成，分給你的', bonus: '月卡多給的分紅', buy: '買進股票', sell: '賣出股票', short: '付做空押金', cover: '做空結束，拿回的錢', lever: '付槓桿押金', unlever: '槓桿平倉，拿回或賠的錢', inject: '投進公司', buyback: '買回自家股票', ad: '買新聞', trick: '小動作', fine: '罰款', donate: '政治獻金', leak: '選前爆料', battle: '大戰宣傳費', acquire: '買下公司', sold: '賣掉公司', fee: '手續費', comeback: '東山再起金', buyout: '下市收購' };
export function whyChanged(g: Game, u: User, from: Snap, sways: Map<number, Sway>, rows: Pick<LedgerRow, 'kind' | 'amount'>[], news: { companyId: number | null; text: string; move?: number }[]): WhyGroup[] {
  const now = snap(g, u.id), out: WhyGroup[] = [];
  // 個人現金：看帳本
  const sums = new Map<string, number>();
  for (const r of rows) sums.set(CASH[r.kind] ?? '其他', (sums.get(CASH[r.kind] ?? '其他') ?? 0) + r.amount);
  out.push(tidy('個人現金', 'cash', now.cash - from.cash, [...sums].map(([text, amount]) => ({ text, amount }))));
  // 股票：每一檔漲跌多少
  const ids = new Set([...Object.keys(from.held), ...Object.keys(now.held)].map(Number)), moves: WhyLine[] = [];
  for (const id of ids) {
    const [q0, p0] = from.held[id] ?? [0, 0], [q1, p1] = now.held[id] ?? [0, 0], c = g.companies.get(id), name = c?.name ?? '股票', bang = news.reduce((x, e) => (e.companyId === id && e.move !== undefined ? x * (1 + e.move) : x), 1) - 1, mega = bang ? `，其中大事件 ${pct(bang)}` : '', dead = c?.status === 'retired' && q0 > 0 && !q1;
    moves.push({ text: name, companyId: id, amount: q1 * p1 - q0 * p0, note: dead ? '倒閉或下市了' : !q0 ? '新買的' : !q1 ? '賣掉了' : `股價 ${pct(p1 / p0 - 1)}${mega}${q0 !== q1 ? '，股數也有變' : ''}` });
  }
  for (const id of new Set([...Object.keys(from.short ?? {}), ...Object.keys(now.short ?? {})])) {
    const a = from.short?.[Number(id)] ?? 0, b = now.short?.[Number(id)] ?? 0;
    moves.push({ text: `${g.companies.get(Number(id))?.name ?? '股票'}（做空）`, companyId: Number(id), amount: b - a, note: !a ? '新的空單，含押金' : !b ? '空單結束了' : '跌了賺，漲了賠' });
  }
  for (const id of new Set([...Object.keys(from.lever ?? {}), ...Object.keys(now.lever ?? {})])) {
    const a = from.lever?.[Number(id)] ?? 0, b = now.lever?.[Number(id)] ?? 0;
    moves.push({ text: `${g.companies.get(Number(id))?.name ?? '股票'}（槓桿）`, companyId: Number(id), amount: b - a, note: !a ? '新的槓桿單，含押金' : !b ? '槓桿單結束了' : '賺賠都放大' });
  }
  const big = moves.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)), few = big.slice(0, 4), more = big.slice(4);
  if (more.length) few.push({ text: `另外 ${more.length} 檔`, amount: more.reduce((n, x) => n + x.amount, 0) });
  out.push(tidy('股票', 'stocks', now.stocks - from.stocks, few));
  // 公司
  const list = g.studiosOf(u.id), many = list.length + Object.keys(from.firms).length > 2, lines: WhyLine[] = [];
  for (const c of list) {
    const a = from.firms[c.id], b = now.firms[c.id]!, tag = many ? `${c.name}・` : '';
    if (!a) { lines.push({ text: `${tag}新的公司`, amount: b.stake }); continue; }
    if (from.rough) { lines.push({ text: `${tag}${a.shares ? `自家股價${b.stake >= a.stake ? '上漲' : '下跌'}` : '公司估值變化'}`, amount: b.stake - a.stake }); continue; }
    if (!a.shares || !b.shares) { // 沒上市：看公司的錢和賺錢能力
      const money = b.money - a.money, rest = b.stake - a.stake - money;
      lines.push({ text: `${tag}${money >= 0 ? '公司賺到的錢' : '公司花掉的錢'}`, amount: money }, { text: `${tag}${a.shares === b.shares ? '賺錢能力變化，影響估值' : b.shares ? '上市，改看股價' : '下市，改看公司價值'}`, amount: rest, ...(a.shares === b.shares && { note: `每小時淨賺 ${int(a.rate)} → ${int(b.rate)}` }) });
      continue;
    }
    const s0 = b.shares * a.price, s1 = b.shares * b.price, k = sways.get(c.id) ?? calmSway(), whole = k.event + k.market + k.noise + k.value, moved = Math.log(b.price / a.price), w = Math.abs(moved) < 1e-9 ? s0 : (s1 - s0) / moved; // 對數平均：各項乘上去，加起來剛好等於總變動
    if (b.shares !== a.shares) lines.push({ text: `${tag}你的股份${b.shares > a.shares ? '變多' : '變少'}`, amount: (b.shares - a.shares) * a.price, note: `${int(a.shares)} → ${int(b.shares)} 股` });
    const said = news.filter((x) => x.companyId === c.id).at(-1)?.text;
    lines.push(
      { text: `${tag}${INDUSTRIES[c.industry].name}股整體${k.market >= 0 ? '上漲' : '下跌'}`, amount: k.market * w },
      { text: `${tag}新聞和事件`, amount: k.event * w, ...(said && { note: said }) },
      { text: `${tag}${k.value >= 0 ? '股價偏低，往上補' : '股價偏高，往下修'}`, amount: k.value * w, note: `每小時淨賺 ${int(a.rate)} → ${int(b.rate)}` },
      { text: `${tag}市場買賣的起伏`, amount: (k.noise + moved - whole) * w },
    );
  }
  for (const [id, a] of Object.entries(from.firms)) if (!list.some((c) => c.id === Number(id))) lines.push({ text: `${g.companies.get(Number(id))?.name ?? '公司'}${g.companies.get(Number(id))?.status === 'retired' ? '倒閉了' : '不是你的了'}`, amount: -a.stake });
  const one = list.length === 1 && !(from.rough && !from.firms[list[0]!.id]?.price) && from.firms[list[0]!.id]?.shares && now.firms[list[0]!.id]!.shares ? list[0]! : null, a = one && from.firms[one.id]!;
  out.push({ ...tidy('公司', 'company', now.company - from.company, lines), ...(one && a && { note: `自家股價 ${a.price.toFixed(2)} → ${g.price(one).toFixed(2)}（${pct(g.price(one) / a.price - 1)}）` }) });
  return out;
}
