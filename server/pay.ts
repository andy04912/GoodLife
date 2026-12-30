// 買鑽石：訂單、入帳、對帳與退款。
// 訂單狀態：pending 等付款 → paid 已入帳 → refund 要收回鑽石（scripts/orders.ts 標記）→ refunded 收回了；failed 沒付成。
import { randomInt } from 'node:crypto';
import type { PayView } from '../shared/api.ts';
import { PACKS } from '../shared/sale.ts';
import { checkout, queryTrade, verified, type Fields, type PayConfig } from './ecpay.ts';
import { GameError, type Game } from './game.ts';
import type { Store } from './store.ts';

const MINUTE = 60_000;
/** 綠界的通知可能送不到，所以還沒付款的訂單會主動去問：成立後第幾分鐘各問一次。ATM 和超商可以隔好幾天才繳。 */
const ASK_AT = [10, 40, 120, 720, 1440, 4320, 10_080];

export function createPay(game: Game, store: Store, cfg: PayConfig | null, ask?: typeof fetch) {
  const { db } = store, settling = new Map<string, Promise<string>>();
  let nextWork = 0, askAfter = 0, working = false;

  /** 前面是時間，後面是亂數；只用數字，免得湊出會被綠界防火牆擋下的英文字。 */
  const newNo = () => `GL${Date.now()}${String(randomInt(100_000)).padStart(5, '0')}`;

  async function start(userId: number, pack: unknown, origin: string) {
    if (!cfg) throw new GameError('現在沒有開放買鑽石', 404);
    const p = PACKS.find((x) => x.id === pack);
    if (!p) throw new GameError('沒有這個包裝');
    const no = newNo(), t = Date.now();
    await db.query('INSERT INTO payments (no, user_id, twd, gems, status, stage, created_at, ask_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [no, userId, p.twd, p.gems, 'pending', cfg.stage, t, t + ASK_AT[0]! * MINUTE]);
    return checkout(cfg, { no, twd: p.twd, gems: p.gems, t, origin });
  }

  /** 入帳。同一張訂單不管通知幾次都只加一次鑽：改訂單狀態、加鑽石、寫帳本在同一筆交易。 */
  function settle(no: string, twd: number, tradeNo: string, method: string): Promise<string> {
    const run = settling.get(no) ?? (async () => {
      const row = (await db.query('SELECT * FROM payments WHERE no = $1', [no]))[0];
      if (!row || row.stage !== cfg!.stage) return '沒有這張訂單';
      if (row.twd !== twd) return `金額不對，應該是 ${row.twd}，收到 ${twd}`;
      if (row.status !== 'pending' && row.status !== 'failed') return '';
      game.addGems(game.user(row.user_id), row.gems, `買鑽石 ${no}`);
      game.log(row.user_id, `買了 ${row.gems} 鑽`, null, null, 'up');
      game.onUserChange(row.user_id);
      await store.commit(game, [{ sql: `UPDATE payments SET status = 'paid', paid_at = $2, trade_no = $3, method = $4, ask_at = NULL WHERE no = $1`, params: [no, Date.now(), tradeNo, method] }]);
      return '';
    })().finally(() => settling.delete(no));
    settling.set(no, run);
    return run;
  }

  /** 綠界的伺服器通知。回傳 1|OK 代表收到了；其他內容綠界會再送。 */
  async function notify(f: Fields): Promise<string> {
    if (!cfg) throw new GameError('沒有這個功能', 404);
    const no = String(f.MerchantTradeNo ?? '').replace(/\W/g, '').slice(0, 20), say = (why: string) => { console.error(`綠界通知沒有入帳：${no} ${why}`); return '0|Error'; };
    if (!verified(f, cfg)) return say('檢查碼不對');
    if (f.MerchantID !== cfg.id) return say('特店編號不對');
    if (f.SimulatePaid === '1') { console.log(`綠界的模擬付款，不入帳：${no}`); return '1|OK'; } // 後台按「模擬付款」，沒有真的收到錢
    if (f.RtnCode !== '1') { console.log(`綠界回報沒付成：${no} 代碼 ${Number(f.RtnCode)}`); return '1|OK'; }
    const bad = await settle(no, Number(f.TradeAmt), f.TradeNo ?? '', f.PaymentType ?? '');
    return bad ? say(bad) : '1|OK';
  }

  /** 還沒收到通知的訂單，主動問綠界。 */
  async function reconcile() {
    if (!cfg || Date.now() < askAfter) return;
    for (const r of await db.query(`SELECT no, asked, created_at FROM payments WHERE status = 'pending' AND stage = $1 AND ask_at <= $2 ORDER BY ask_at LIMIT 5`, [cfg.stage, Date.now()])) {
      const next = ASK_AT[r.asked + 1];
      await db.query('UPDATE payments SET asked = asked + 1, ask_at = $2 WHERE no = $1', [r.no, next ? Math.max(Date.now() + 10 * MINUTE, r.created_at + next * MINUTE) : null]);
      try {
        const f = await queryTrade(cfg, r.no, ask);
        if (f.TradeStatus === '1') { const bad = await settle(r.no, Number(f.TradeAmt), f.TradeNo ?? '', f.PaymentType ?? ''); if (bad) console.error(`綠界對帳沒有入帳：${r.no} ${bad}`); }
        else if (f.TradeStatus === '10200095') await db.query(`UPDATE payments SET status = 'failed', ask_at = NULL WHERE no = $1 AND status = 'pending'`, [r.no]);
      } catch (e) {
        console.error(`問不到綠界訂單 ${r.no}：${(e as Error).message}`);
        askAfter = Date.now() + 30 * MINUTE; // 綠界規定問太快被擋時要等 30 分鐘
        return;
      }
    }
  }
  /** 在綠界後台退款並標記之後，把鑽石收回來；已經花掉的收不回，記下實際收回幾顆。 */
  async function takeBack() {
    for (const r of await db.query(`SELECT no, user_id, gems FROM payments WHERE status = 'refund'`)) {
      const u = game.user(r.user_id), n = Math.max(0, Math.min(u.gems, r.gems));
      if (n) game.addGems(u, -n, `退款 ${r.no}`);
      game.log(u.id, `退款，收回 ${n} 鑽`, null, null, 'down');
      game.onUserChange(u.id);
      await store.commit(game, [{ sql: `UPDATE payments SET status = 'refunded', took = $2 WHERE no = $1`, params: [r.no, n] }]);
    }
  }
  /** 每秒呼叫，實際上一分鐘做一次。 */
  async function work(now = Date.now()) {
    if (working || now < nextWork) return;
    working = true; nextWork = now + MINUTE;
    try { await takeBack(); await reconcile(); } catch (e) { console.error('對帳失敗：', (e as Error).message); } finally { working = false; }
  }

  const view = async (userId: number): Promise<PayView> => ({
    packs: cfg ? PACKS : [], contact: cfg?.contact ?? '', stage: cfg?.stage ?? false,
    orders: (await db.query('SELECT no, twd, gems, status, created_at AS t FROM payments WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20', [userId])) as PayView['orders'],
  });

  return { start, notify, work, view };
}
