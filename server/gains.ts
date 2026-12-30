// 已實現損益：賣出、被收購、倒閉各一筆，分紅同一家公司一天合成一筆。
import type { GainView } from '../shared/api.ts';
import { DAY, TAIPEI, dayIndex, round2 } from '../shared/economy.ts';
import type { Db } from './db.ts';
import type { Bought, Game, Holding, LedgerRow } from './game.ts';

type Old = LedgerRow & { id: number };
const MOST = 100, OUT = `('sell', 'buyout', 'bust')`;

/** 又買進一次之後的買進時間。原本有股份卻不知道什麼時候買的，合起來還是不知道。 */
export const addBuy = (h: Pick<Holding, 'qty' | 'bought'>, t: number): Bought => (h.qty ? h.bought && [h.bought[0], t] : [t, t]);

/** 賣出、收購、倒閉的一筆。賣出後跳出的結果和資產頁都用這一份，數字才會一樣。 */
export const gainView = (r: LedgerRow, company: string): GainView => ({ t: r.t, kind: r.kind as GainView['kind'], company, amount: r.amount, gain: typeof r.cost === 'number' ? round2(r.amount - r.cost) : null, qty: r.qty, price: r.price, quote: r.quote ?? null, cost: r.cost ?? null, bought: r.bought ?? null, ...(r.short && { short: r.short }), ...(r.lever && { lever: r.lever }) });

/** 舊紀錄沒有記成本和買進時間：把同一人同一檔的買賣從頭算一次。算完的持股要和現在的持股一致才可信，對不起來就回傳 null，不猜。 */
export function replay(rows: Old[], now: Pick<Holding, 'qty' | 'cost'>): { sales: Map<number, { cost: number; bought: Bought }>; bought: Bought } | null {
  const sales = new Map<number, { cost: number; bought: Bought }>();
  let qty = 0, cost = 0, bought: Bought = null;
  for (const r of rows) {
    if (r.kind === 'buy') { bought = addBuy({ qty, bought }, r.t); qty += r.qty; cost = round2(cost - r.amount); continue; }
    if (r.qty > qty || (r.kind !== 'sell' && r.qty !== qty)) return null;
    sales.set(r.id, { cost: round2(r.amount - round2(r.amount - (cost * r.qty) / qty)), bought });
    cost = r.qty === qty ? 0 : round2(cost * (1 - r.qty / qty));
    qty -= r.qty;
  }
  return qty === now.qty && Math.abs(cost - now.cost) < 1 ? { sales, bought: qty ? bought : null } : null;
}

/** 開機時補上舊紀錄的成本與買進時間；推不出來的記成 null，下次開機不用再算。 */
export async function fillCosts(db: Db, g: Game) {
  const held = await db.query('SELECT user_id, company_id FROM holdings WHERE bought IS NULL');
  const rows = await db.query(`SELECT id, data FROM ledger WHERE data->>'kind' IN ('buy', 'sell', 'buyout', 'bust') AND (user_id, (data->>'companyId')::int) IN (SELECT user_id, (data->>'companyId')::int FROM ledger WHERE data->>'kind' IN ${OUT} AND NOT (data ? 'cost' AND data ? 'bought') UNION SELECT user_id, company_id FROM holdings WHERE bought IS NULL) ORDER BY id`);
  const groups = new Map<string, Old[]>();
  for (const r of rows) { const x: Old = { ...r.data, id: r.id }, key = `${x.userId}:${x.companyId}`; groups.set(key, [...(groups.get(key) ?? []), x]); }
  const done = new Map([...groups].map(([key, list]) => [key, replay(list, g.holding(list[0]!.userId, list[0]!.companyId!))]));
  const fix = [...groups].flatMap(([key, list]) => list.filter((x) => x.kind !== 'buy' && (x.cost === undefined || x.bought === undefined)).map((x) => { const old = done.get(key)?.sales.get(x.id); return { id: x.id, set: { cost: x.cost === undefined ? old?.cost ?? null : x.cost, bought: x.bought === undefined ? old?.bought ?? null : x.bought } }; }));
  if (fix.length) await db.query(`UPDATE ledger SET data = data || (x->'set') FROM jsonb_array_elements($1::jsonb) x WHERE ledger.id = (x->>'id')::bigint`, [JSON.stringify(fix)]);
  const own = held.map((r) => { const bought = done.get(`${r.user_id}:${r.company_id}`)?.bought ?? null; g.holdings.get(r.user_id)!.get(r.company_id)!.bought = bought; return { u: r.user_id, c: r.company_id, bought }; });
  if (own.length) await db.query(`UPDATE holdings SET bought = x->'bought' FROM jsonb_array_elements($1::jsonb) x WHERE user_id = (x->>'u')::int AND company_id = (x->>'c')::int`, [JSON.stringify(own)]);
}

/** 新的在前面；同一天先列買賣，再列分紅，每小時的分紅才不會把買賣擠下去。 */
export async function gainsOf(db: Db, g: Game, userId: number): Promise<GainView[]> {
  const name = (id: number | null) => g.companies.get(id ?? 0)?.name ?? '';
  const [out, paid] = await Promise.all([
    db.query(`SELECT data FROM ledger WHERE user_id = $1 AND data->>'kind' IN ('cover', 'unlever', 'sell', 'buyout', 'bust') ORDER BY id DESC LIMIT ${MOST}`, [userId]),
    db.query(`SELECT (data->>'companyId')::int AS company, (t + ${TAIPEI}) / ${DAY} AS day, max(t) AS t, sum((data->>'amount')::float8) AS amount FROM ledger WHERE user_id = $1 AND data->>'kind' = 'dividend' GROUP BY 1, 2 ORDER BY 2 DESC, 4 DESC LIMIT ${MOST}`, [userId]),
  ]);
  const list: GainView[] = [
    ...out.map(({ data: r }) => gainView(r, name(r.companyId))),
    ...paid.map((r) => ({ t: Number(r.t), kind: 'dividend' as const, company: name(r.company), amount: round2(r.amount), gain: round2(r.amount), qty: 0, price: 0, quote: null, cost: null, bought: null })),
  ];
  const late = (x: GainView) => (x.kind === 'dividend' ? 1 : 0);
  return list.sort((a, b) => dayIndex(b.t) - dayIndex(a.t) || late(a) - late(b) || (late(a) ? b.amount - a.amount : b.t - a.t)).slice(0, MOST);
}
