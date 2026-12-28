// 已實現損益：賣出、被收購、倒閉各一筆，分紅同一家公司一天合成一筆。
import type { GainView } from '../shared/api.ts';
import { DAY, TAIPEI, dayIndex, round2 } from '../shared/economy.ts';
import type { Db } from './db.ts';
import type { Game, Holding, LedgerRow } from './game.ts';

type Old = LedgerRow & { id: number };
const MOST = 100, OUT = `('sell', 'buyout', 'bust')`;

/** 舊紀錄沒有記成本：把同一人同一檔的買賣從頭算一次。算完的持股要和現在的持股一致才可信，對不起來就回傳 null，不猜。 */
export function replay(rows: Old[], now: Holding): Map<number, number> | null {
  const out = new Map<number, number>();
  let qty = 0, cost = 0;
  for (const r of rows) {
    if (r.kind === 'buy') { qty += r.qty; cost = round2(cost - r.amount); continue; }
    if (r.qty > qty || (r.kind !== 'sell' && r.qty !== qty)) return null;
    out.set(r.id, round2(r.amount - round2(r.amount - (cost * r.qty) / qty)));
    cost = r.qty === qty ? 0 : round2(cost * (1 - r.qty / qty));
    qty -= r.qty;
  }
  return qty === now.qty && Math.abs(cost - now.cost) < 1 ? out : null;
}

/** 開機時補上舊紀錄的成本；推不出來的記成 null，下次開機不用再算。 */
export async function fillCosts(db: Db, g: Game) {
  const rows = await db.query(`SELECT id, data FROM ledger WHERE data->>'kind' IN ('buy', 'sell', 'buyout', 'bust') AND (user_id, data->>'companyId') IN (SELECT user_id, data->>'companyId' FROM ledger WHERE data->>'kind' IN ${OUT} AND NOT data ? 'cost') ORDER BY id`);
  const groups = new Map<string, Old[]>();
  for (const r of rows) { const x: Old = { ...r.data, id: r.id }, key = `${x.userId}:${x.companyId}`; groups.set(key, [...(groups.get(key) ?? []), x]); }
  const fix = [...groups.values()].flatMap((list) => { const costs = replay(list, g.holding(list[0]!.userId, list[0]!.companyId!)); return list.filter((x) => x.kind !== 'buy' && x.cost === undefined).map((x) => ({ id: x.id, cost: costs?.get(x.id) ?? null })); });
  if (fix.length) await db.query(`UPDATE ledger SET data = data || jsonb_build_object('cost', x->'cost') FROM jsonb_array_elements($1::jsonb) x WHERE ledger.id = (x->>'id')::bigint`, [JSON.stringify(fix)]);
}

/** 新的在前面；同一天先列買賣，再列分紅，每小時的分紅才不會把買賣擠下去。 */
export async function gainsOf(db: Db, g: Game, userId: number): Promise<GainView[]> {
  const name = (id: number | null) => g.companies.get(id ?? 0)?.name ?? '';
  const [out, paid] = await Promise.all([
    db.query(`SELECT data FROM ledger WHERE user_id = $1 AND data->>'kind' IN ${OUT} ORDER BY id DESC LIMIT ${MOST}`, [userId]),
    db.query(`SELECT (data->>'companyId')::int AS company, (t + ${TAIPEI}) / ${DAY} AS day, max(t) AS t, sum((data->>'amount')::float8) AS amount FROM ledger WHERE user_id = $1 AND data->>'kind' = 'dividend' GROUP BY 1, 2 ORDER BY 2 DESC, 4 DESC LIMIT ${MOST}`, [userId]),
  ]);
  const list: GainView[] = [
    ...out.map(({ data: r }) => ({ t: r.t, kind: r.kind, company: name(r.companyId), amount: r.amount, gain: typeof r.cost === 'number' ? round2(r.amount - r.cost) : null, qty: r.qty, price: r.price, quote: r.quote ?? null, cost: r.cost ?? null })),
    ...paid.map((r) => ({ t: Number(r.t), kind: 'dividend' as const, company: name(r.company), amount: round2(r.amount), gain: round2(r.amount), qty: 0, price: 0, quote: null, cost: null })),
  ];
  const late = (x: GainView) => (x.kind === 'dividend' ? 1 : 0);
  return list.sort((a, b) => dayIndex(b.t) - dayIndex(a.t) || late(a) - late(b) || (late(a) ? b.amount - a.amount : b.t - a.t)).slice(0, MOST);
}
