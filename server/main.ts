import { resolve } from 'node:path';
import { createApp } from './app.ts';
import { payConfig } from './ecpay.ts';
import { openEmbedded, openPostgres } from './db.ts';
import { skipMissed } from './mega.ts';
import { Store } from './store.ts';

const env = process.env;
const production = env.NODE_ENV === 'production';
const die = (why: string, e?: unknown): never => {
  console.error(why, e ?? '');
  process.exit(1);
};

const inviteCode = env.INVITE_CODE ?? '';
if (inviteCode.length < 6) die('請設定 INVITE_CODE（至少 6 個字），玩家註冊時要用');
if (production && !env.DATABASE_URL) die('正式環境必須設定 DATABASE_URL');
if (production && !env.APP_ORIGIN) die('正式環境必須設定 APP_ORIGIN，例如 https://example.com');

const db = env.DATABASE_URL
  ? await openPostgres(env.DATABASE_URL, (e) => die('資料庫鎖定連線中斷，停止服務避免重複運算', e))
  : await openEmbedded(resolve(env.DATA_DIR ?? 'data/pg'));
const store = new Store(db);
store.onFatal = (e) => die('寫入資料庫失敗，停止服務以免資料不一致', e);

const game = await store.load(Date.now());
const behind = Date.now() - game.meta.now;
if (behind > 5000) console.log(`補算停機期間 ${Math.round(behind / 1000)} 秒的行情`);
skipMissed(game, Date.now());
game.advance(Date.now());
await store.commit(game, [], true);

const { pay, why } = payConfig(env, production);
console.log(pay ? `綠界付款：已開啟${pay.stage ? '（測試商店）' : ''}` : `綠界付款：關閉（${why}）`); // scripts/ecpay-setup.sh 會找這一行

const app = createApp(game, store, {
  inviteCode, production, pay, origin: env.APP_ORIGIN, staticDir: env.SERVE_STATIC === 'false' ? undefined : resolve('dist'),
});

let ticks = 0;
const loop = setInterval(() => {
  game.advance(Date.now());
  if (++ticks % 10 === 0 || game.urgent) void store.commit(game, [], true).catch(() => {});
  app.tick();
}, 1000);

const port = Number(env.PORT ?? 8080), host = env.HOST ?? '127.0.0.1';
app.server.listen(port, host, () => console.log(`股得人生伺服器：http://${host}:${port}`));

let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    clearInterval(loop);
    app.closeStreams();
    app.server.close();
    await store.commit(game, [], true).catch(() => {});
    await store.idle();
    await db.close();
    process.exit(0);
  });
