// 把遊戲的記憶體狀態寫進資料庫，以及開機時讀回來。
// 每次寫入都包含所有營運中的公司與時間點，所以資料庫裡永遠是同一瞬間的完整狀態。
import { BETA } from '../shared/beta.ts';
import { CFG, DAY, HOUR, newStaffing, studioRate } from '../shared/economy.ts';
import { newStats } from '../shared/goals.ts';
import type { Db, Row, Statement } from './db.ts';
import { fillCosts } from './gains.ts';
import { adopt, easePay, repay, reprice, resettle, syncAll } from './pros.ts';
import { coldStreak } from './gambles.ts';
import { fillOdds } from './mega.ts';
import { Game, broken, companyDefaults, newDirty, userDefaults, type Candle, type Rng } from './game.ts';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id integer PRIMARY KEY, name_key text NOT NULL UNIQUE, salt text NOT NULL, hash text NOT NULL, data jsonb NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (token_hash text PRIMARY KEY, user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires bigint NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS companies (id integer PRIMARY KEY, data jsonb NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS holdings (user_id integer NOT NULL REFERENCES users(id), company_id integer NOT NULL REFERENCES companies(id), qty bigint NOT NULL CHECK (qty > 0), cost double precision NOT NULL, PRIMARY KEY (user_id, company_id))`,
  `ALTER TABLE holdings ADD COLUMN IF NOT EXISTS bought jsonb`, // 第一次與最後一次買進的時間；沒有值是舊存檔還沒推算，JSON 的 null 是推不出來
  `CREATE TABLE IF NOT EXISTS orders (id integer PRIMARY KEY, data jsonb NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS events (id integer PRIMARY KEY, t bigint NOT NULL, data jsonb NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ledger (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id integer NOT NULL REFERENCES users(id), t bigint NOT NULL, data jsonb NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS ledger_user ON ledger (user_id, id DESC)`,
  `CREATE TABLE IF NOT EXISTS candles (company_id integer NOT NULL, res text NOT NULL, t bigint NOT NULL, o double precision NOT NULL, h double precision NOT NULL, l double precision NOT NULL, c double precision NOT NULL, PRIMARY KEY (company_id, res, t))`,
  `CREATE INDEX IF NOT EXISTS candles_age ON candles (res, t)`,
  `CREATE TABLE IF NOT EXISTS weeks (week integer NOT NULL, rank integer NOT NULL, user_id integer NOT NULL, name text NOT NULL, growth double precision NOT NULL, networth double precision NOT NULL, PRIMARY KEY (week, rank))`,
  `CREATE TABLE IF NOT EXISTS worth (user_id integer NOT NULL REFERENCES users(id), t bigint NOT NULL, cash double precision NOT NULL, stocks double precision NOT NULL, company double precision NOT NULL, PRIMARY KEY (user_id, t))`,
  `CREATE TABLE IF NOT EXISTS logs (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id integer NOT NULL REFERENCES users(id), t bigint NOT NULL, data jsonb NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS logs_user ON logs (user_id, id DESC)`,
  `CREATE TABLE IF NOT EXISTS gem_ledger (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id integer NOT NULL REFERENCES users(id), t bigint NOT NULL, amount integer NOT NULL, why text NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS codes (code_hash text PRIMARY KEY, gems integer NOT NULL, note text NOT NULL DEFAULT '', created_at bigint NOT NULL, used_by integer REFERENCES users(id), used_at bigint)`,
  `CREATE TABLE IF NOT EXISTS payments (no text PRIMARY KEY, user_id integer NOT NULL REFERENCES users(id), twd integer NOT NULL, gems integer NOT NULL, status text NOT NULL, stage boolean NOT NULL, created_at bigint NOT NULL, paid_at bigint, trade_no text, method text, asked integer NOT NULL DEFAULT 0, ask_at bigint, took integer)`, // 用真錢買鑽石的訂單，永久保留供對帳，見 pay.ts
  `CREATE INDEX IF NOT EXISTS payments_user ON payments (user_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS push (endpoint text PRIMARY KEY, user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE, p256dh text NOT NULL, auth text NOT NULL, note boolean NOT NULL, t bigint NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS meta (key text PRIMARY KEY, value jsonb NOT NULL)`,
];

const TABLES = SCHEMA.flatMap((s) => s.match(/^CREATE TABLE IF NOT EXISTS (\w+)/)?.[1] ?? []);
const SEASON = `INSERT INTO meta (key, value) VALUES ('season', $1::jsonb) ON CONFLICT (key) DO UPDATE SET value = excluded.value`;

const json = JSON.stringify;

export class Store {
  db: Db;
  private queue: Promise<void> = Promise.resolve();
  private lastClean = 0;
  onFatal: (e: Error) => void = (e) => { throw e; };

  constructor(db: Db) {
    this.db = db;
  }

  /** 換季：舊資料整批搬到 season_舊季數，再建立全新的資料表。搬移與記下季數在同一個交易裡，不會只做一半，也不會做兩次。 */
  private async turnSeason(season: number) {
    const has = async (key: string) => (await this.db.query('SELECT value FROM meta WHERE key = $1', [key]))[0]?.value;
    const stored = await has('season'), was: number = stored ?? ((await has('game')) ? 1 : season);
    const note: Statement = { sql: SEASON, params: [json(season)] }, plain = (sql: string): Statement => ({ sql, params: [] });
    if (was < season) {
      console.log(`第 ${was} 季結束，資料收進 season_${was}，第 ${season} 季重新開始`);
      await this.db.batch([plain(`CREATE SCHEMA season_${was}`), ...TABLES.map((t) => plain(`ALTER TABLE ${t} SET SCHEMA season_${was}`)), ...SCHEMA.map(plain), note]);
    } else if (stored === undefined) await this.db.batch([note]);
  }

  async load(now: number, rng?: Rng, season = BETA.season): Promise<Game> {
    for (const sql of SCHEMA) await this.db.query(sql);
    await this.turnSeason(season);
    const game = new Game(rng);
    const meta = (await this.db.query(`SELECT value FROM meta WHERE key = 'game'`))[0]?.value;
    if (!meta) {
      game.seed(now);
      // 暖機只留最近三天的分鐘線
      game.dirty.candles = game.dirty.candles.filter((k) => k.res === 'h' || k.t >= now - CFG.minuteKeepMs);
      await this.commit(game, [], true);
      return game;
    }
    const last = async (table: string) => ((await this.db.query(`SELECT max(id) AS id FROM ${table}`))[0]?.id ?? 0) + 1;
    // 舊存檔沒有的欄位用預設值補上
    game.meta = { ...game.meta, ...meta.state };
    game.meta.mega = fillOdds(game.meta.mega); game.meta.megaDone = fillOdds(game.meta.megaDone);
    if (meta.state.bigAt === undefined) game.meta.bigAt = game.meta.now; // 既有的世界從現在開始慢慢過渡，股價才不會一次掉下來
    for (const r of await this.db.query('SELECT data FROM users')) game.users.set(r.data.id, { ...userDefaults(), ...r.data, stats: { ...newStats(), ...r.data.stats }, daily: { ...r.data.daily, count: { ...newStats(), ...r.data.daily.count } } });
    for (const r of await this.db.query('SELECT data FROM companies ORDER BY id')) game.companies.set(r.data.id, { ...companyDefaults(r.data), ...r.data });
    for (const r of await this.db.query('SELECT data FROM orders ORDER BY id')) game.orders.set(r.data.id, r.data);
    for (const r of await this.db.query('SELECT * FROM holdings')) {
      if (!game.holdings.has(r.user_id)) game.holdings.set(r.user_id, new Map());
      game.holdings.get(r.user_id)!.set(r.company_id, { qty: r.qty, cost: r.cost, bought: r.bought });
    }
    await fillCosts(this.db, game);
    // 舊玩家沒有記錄本金：有公司的補上開業時的估值；今天的起點從現在算起
    for (const r of await this.db.query(`SELECT id FROM users WHERE NOT data ? 'capital'`)) {
      const u = game.users.get(r.id)!;
      if (game.studioOf(u.id)) u.capital += Math.round(studioRate(newStaffing()) * 24 * CFG.peDays);
      u.dayWorth = game.networth(u.id);
    }
    for (const r of await this.db.query('SELECT DISTINCT ON (company_id, res) * FROM candles ORDER BY company_id, res, t DESC'))
      if (r.company_id === 0 || game.companies.get(r.company_id)?.status === 'listed') game.live[r.res as 'm' | 'h'].set(r.company_id, toCandle(r));
    // 舊公司沒有收支累計：投入與分給老闆的錢看帳本，花費看公司紀錄；營收只剩扣掉薪水後的獲利可以查
    for (const r of await this.db.query(`SELECT id FROM companies WHERE NOT data ? 'tally' AND data->>'ownerId' IS NOT NULL AND data->>'status' <> 'retired'`)) {
      const c = game.companies.get(r.id)!, args = [c.ownerId, String(c.id)];
      const book = (await this.db.query(`SELECT coalesce(-sum((data->>'amount')::float8) FILTER (WHERE data->>'kind' IN ('inject', 'acquire')), 0) AS put, coalesce(sum((data->>'amount')::float8) FILTER (WHERE data->>'kind' IN ('collect', 'bonus')), 0) AS mine FROM ledger WHERE user_id = $1 AND data->>'companyId' = $2`, args))[0]!;
      const cost = (await this.db.query(`SELECT coalesce(-sum((data->>'amount')::float8), 0) AS spent FROM logs WHERE user_id = $1 AND data->>'companyId' = $2 AND (data->>'amount')::float8 < 0 AND data->>'text' !~ '還款|抵債'`, args))[0]!;
      c.tally = { put: Number(book.put), mine: Number(book.mine), spent: Number(cost.spent), income: c.totalProfit + c.pending, raised: 0 };
      game.dirty.companies.add(c.id);
    }
    // 舊公司沒有記連敗：照公司紀錄從最新的往回數到上一次賭贏
    for (const r of await this.db.query(`SELECT id FROM companies WHERE NOT data ? 'cold' AND data->>'ownerId' IS NOT NULL AND data->>'status' <> 'retired'`)) {
      const c = game.companies.get(r.id)!;
      c.cold = coldStreak((await this.db.query(`SELECT data->>'text' AS text, (data->>'amount')::float8 AS amount FROM logs WHERE user_id = $1 AND data->>'companyId' = $2 AND data->>'amount' IS NOT NULL ORDER BY id DESC`, [c.ownerId, String(c.id)])) as { text: string; amount: number }[]);
      game.dirty.companies.add(c.id);
    }
    game.nextId = { user: await last('users'), company: await last('companies'), event: await last('events'), order: Math.max(await last('orders'), meta.nextOrder) };
    if (!game.meta.pros.length) adopt(game);
    syncAll(game); // 舊存檔的公司名單沒寫是哪一位，照人才池重新排一次
    if (meta.state.earners === undefined) repay(game);
    if (meta.state.value === undefined) delete game.meta.value; // 還沒記錄過行情比例的舊存檔
    reprice(game);
    if (meta.state.value !== undefined && meta.state.raisedAt === undefined) game.meta.raisedAt = Date.UTC(2026, 11, 31, 17, 38); // 2027-01-01 01:38（台北）上線的那次調薪
    easePay(game);
    if (meta.state.settle12 === undefined) resettle(game);
    return game;
  }

  /** 先同步取出這一刻的狀態，再排隊寫入；同一時間只會有一筆交易在進行。 */
  commit(game: Game, extra: Statement[] = [], withLive = false): Promise<void> {
    const bad = broken(game);
    if (bad) { const e = new Error(`數值壞掉，停止寫入：${bad}`); this.onFatal(e); return Promise.reject(e); }
    const d = game.dirty;
    game.dirty = newDirty();
    game.urgent = false;
    const out: Statement[] = [];
    const add = (sql: string, ...params: unknown[]) => out.push({ sql, params });

    const companies = [...game.companies.values()].filter((c) => c.status !== 'retired' || d.companies.has(c.id));
    add(`INSERT INTO companies (id, data) SELECT (x->>'id')::int, x FROM jsonb_array_elements($1::jsonb) x ON CONFLICT (id) DO UPDATE SET data = excluded.data`, json(companies));
    add(`INSERT INTO meta (key, value) VALUES ('game', $1::jsonb) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, json({ state: game.meta, nextOrder: game.nextId.order }));
    out.push(...extra); // 新帳號要先寫入，後面的資料才有對應的玩家
    for (const id of d.users) add('UPDATE users SET data = $2::jsonb WHERE id = $1', id, json(game.users.get(id)));
    for (const key of d.holdings) {
      const [uid, cid] = key.split(':').map(Number) as [number, number];
      const h = game.holding(uid, cid);
      if (h.qty > 0) add('INSERT INTO holdings (user_id, company_id, qty, cost, bought) VALUES ($1,$2,$3,$4,$5::jsonb) ON CONFLICT (user_id, company_id) DO UPDATE SET qty = excluded.qty, cost = excluded.cost, bought = excluded.bought', uid, cid, h.qty, h.cost, json(h.bought));
      else add('DELETE FROM holdings WHERE user_id = $1 AND company_id = $2', uid, cid);
    }
    for (const id of d.orders) {
      const o = game.orders.get(id);
      if (o) add('INSERT INTO orders (id, data) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET data = excluded.data', id, json(o));
      else add('DELETE FROM orders WHERE id = $1', id);
    }
    if (d.events.length) add(`INSERT INTO events (id, t, data) SELECT (x->>'id')::int, (x->>'t')::bigint, x FROM jsonb_array_elements($1::jsonb) x`, json(d.events));
    if (d.ledger.length) add(`INSERT INTO ledger (user_id, t, data) SELECT (x->>'userId')::int, (x->>'t')::bigint, x FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS a(x, n) ORDER BY n`, json(d.ledger));
    if (d.logs.length) add(`INSERT INTO logs (user_id, t, data) SELECT (x->>'userId')::int, (x->>'t')::bigint, x FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS a(x, n) ORDER BY n`, json(d.logs));
    for (const x of d.gems) add('INSERT INTO gem_ledger (user_id, t, amount, why) VALUES ($1,$2,$3,$4)', x.userId, x.t, x.amount, x.why);
    for (const w of d.weeks) add('INSERT INTO weeks (week, rank, user_id, name, growth, networth) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING', w.week, w.rank, w.userId, w.name, w.growth, w.networth);
    if (d.worths.length) add(`INSERT INTO worth (user_id, t, cash, stocks, company) SELECT (x->>'userId')::int, (x->>'t')::bigint, (x->>'cash')::float8, (x->>'stocks')::float8, (x->>'company')::float8 FROM jsonb_array_elements($1::jsonb) x ON CONFLICT DO NOTHING`, json(d.worths));
    const candles = withLive ? [...d.candles, ...game.live.m.values(), ...game.live.h.values()] : d.candles;
    for (let i = 0; i < candles.length; i += 5000) out.push(candleInsert(candles.slice(i, i + 5000)));

    const now = game.meta.now;
    if (now - this.lastClean > HOUR) {
      this.lastClean = now;
      add(`DELETE FROM candles WHERE res = 'm' AND t < $1`, now - CFG.minuteKeepMs);
      add('DELETE FROM events WHERE t < $1', now - 30 * DAY);
      add('DELETE FROM worth WHERE t < $1 AND t % 3600000 <> 0', now - 2 * DAY); // 兩天前的只留整點
      add('DELETE FROM worth WHERE t < $1', now - 90 * DAY);
      add('DELETE FROM ledger WHERE t < $1', now - 60 * DAY);
      add('DELETE FROM logs WHERE t < $1', now - 60 * DAY);
      add('DELETE FROM sessions WHERE expires < $1', now);
    }

    const job = this.queue.then(() => this.db.batch(out));
    // 寫入失敗代表記憶體與資料庫已經不一致：停止服務，重啟後從資料庫讀回
    this.queue = job.catch((e) => this.onFatal(e));
    return job;
  }

  idle = () => this.queue;

  async candles(companyId: number, res: 'm' | 'h', since: number): Promise<Candle[]> {
    return (await this.db.query('SELECT * FROM candles WHERE company_id = $1 AND res = $2 AND t >= $3 ORDER BY t', [companyId, res, since])).map(toCandle);
  }
}

const toCandle = (r: Row): Candle => ({ companyId: r.company_id, res: r.res, t: r.t, o: r.o, h: r.h, l: r.l, c: r.c });

function candleInsert(ks: Candle[]): Statement {
  const col = (k: keyof Candle) => ks.map((x) => x[k]);
  return {
    sql: `INSERT INTO candles (company_id, res, t, o, h, l, c) SELECT * FROM unnest($1::int[], $2::text[], $3::bigint[], $4::float8[], $5::float8[], $6::float8[], $7::float8[])
      ON CONFLICT (company_id, res, t) DO UPDATE SET o = excluded.o, h = excluded.h, l = excluded.l, c = excluded.c`,
    params: [col('companyId'), col('res'), col('t'), col('o'), col('h'), col('l'), col('c')],
  };
}
