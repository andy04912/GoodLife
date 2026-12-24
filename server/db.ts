// 資料庫連線：有 DATABASE_URL 用 PostgreSQL，沒有就用內嵌的 PGlite（開發與測試）。
export type Row = Record<string, any>;
export interface Statement { sql: string; params: unknown[] }
export interface Db {
  query(sql: string, params?: unknown[]): Promise<Row[]>;
  /** 依序在同一個交易裡執行。 */
  batch(statements: Statement[]): Promise<void>;
  close(): Promise<void>;
}

const LOCK_KEY = 20261224;

export async function openPostgres(url: string, onLost: (e: Error) => void): Promise<Db> {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(20, Number); // bigint：毫秒時間與股數都在安全整數範圍內
  const conn = { connectionString: url, connectionTimeoutMillis: 5000 };
  const pool = new pg.Pool({ ...conn, max: 5 });
  pool.on('error', (e) => console.error('資料庫閒置連線中斷：', e.message));

  // 同一時間只能有一個遊戲伺服器在算股價，否則兩份記憶體狀態會互相覆蓋
  // 主機重開機時資料庫可能比較慢啟動，所以短逾時、多試幾次
  let lock = new pg.Client(conn);
  for (let left = 60; ; left--) {
    lock.on('error', () => {}); // 連上之前的錯誤由下面的重試處理
    try {
      await lock.connect();
      break;
    } catch (e) {
      if (left <= 1) throw e;
      console.log(`資料庫還沒就緒（${(e as Error).message}），2 秒後重試`);
      await lock.end().catch(() => {});
      await new Promise((r) => setTimeout(r, 2000));
      lock = new pg.Client(conn);
    }
  }
  lock.removeAllListeners('error');
  lock.on('error', onLost);
  while (!(await lock.query('SELECT pg_try_advisory_lock($1) AS ok', [LOCK_KEY])).rows[0].ok) {
    console.log('另一個遊戲伺服器還在執行，等待它結束…');
    await new Promise((r) => setTimeout(r, 2000));
  }

  return {
    query: async (sql, params = []) => (await pool.query(sql, params)).rows,
    async batch(statements) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        for (const s of statements) await c.query(s.sql, s.params);
        await c.query('COMMIT');
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    },
    async close() {
      await pool.end();
      await lock.end();
    },
  };
}

export async function openEmbedded(dir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = await PGlite.create({ dataDir: dir, parsers: { 20: Number } });
  return {
    query: async (sql, params = []) => (await db.query<Row>(sql, params as any[])).rows,
    async batch(statements) {
      await db.transaction(async (tx) => {
        for (const s of statements) await tx.query(s.sql, s.params as any[]);
      });
    },
    close: () => db.close(),
  };
}
