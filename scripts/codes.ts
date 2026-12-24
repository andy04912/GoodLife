// 產生鑽石兌換碼。用法：DATABASE_URL=… node scripts/codes.ts <數量> <每組鑽石> [備註]
// 資料庫只存雜湊，兌換碼只會在這裡印出一次。
import { createHash } from 'node:crypto';
import { cleanCode, newCode } from '../server/shop.ts';

const [count, gems, note = ''] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]];
if (!Number.isInteger(count) || count < 1 || count > 500 || !Number.isInteger(gems) || gems < 1 || gems > 100_000) {
  console.error('用法：node scripts/codes.ts <數量 1～500> <每組鑽石 1～100000> [備註]');
  process.exit(1);
}
const url = process.env.DATABASE_URL;
if (!url) { console.error('要先設定 DATABASE_URL'); process.exit(1); }
const { default: pg } = await import('pg');
const db = new pg.Client({ connectionString: url });
await db.connect();
for (let i = 0; i < count; i++) {
  const code = newCode();
  await db.query('INSERT INTO codes (code_hash, gems, note, created_at) VALUES ($1, $2, $3, $4)', [createHash('sha256').update(cleanCode(code)).digest('hex'), gems, note, Date.now()]);
  console.log(code);
}
await db.end();
