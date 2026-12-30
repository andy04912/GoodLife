// 買鑽石的訂單：對帳與退款。用法：DATABASE_URL=… node scripts/orders.ts [天數]　或　node scripts/orders.ts refund <訂單編號>
// 退款：先在綠界後台把錢退給玩家，再執行 refund。遊戲一分鐘內會收回鑽石，已經花掉的收不回，會記下實際收回幾顆。
const url = process.env.DATABASE_URL, [cmd = '30', no = ''] = process.argv.slice(2);
if (!url || (cmd === 'refund' ? !/^GL\d{18}$/.test(no) : !/^\d{1,4}$/.test(cmd))) {
  console.error('用法：node scripts/orders.ts [最近幾天]\n　　　node scripts/orders.ts refund <訂單編號>\n要先設定 DATABASE_URL');
  process.exit(1);
}
const { default: pg } = await import('pg');
const db = new pg.Client({ connectionString: url });
await db.connect();
if (cmd === 'refund') {
  const r = await db.query(`UPDATE payments SET status = 'refund' WHERE no = $1 AND status = 'paid' RETURNING gems, twd`, [no]);
  console.log(r.rows[0] ? `已標記退款 NT$${r.rows[0].twd}，一分鐘內收回最多 ${r.rows[0].gems} 鑽。` : '找不到這張已付款的訂單，沒有更動。');
} else {
  const word: Record<string, string> = { pending: '等付款', paid: '已入帳', failed: '沒付成', refund: '收回中', refunded: '已退款' };
  const { rows } = await db.query(`SELECT p.*, u.data->>'name' AS name FROM payments p JOIN users u ON u.id = p.user_id WHERE p.created_at >= $1 ORDER BY p.created_at`, [Date.now() - Number(cmd) * 86_400_000]);
  console.table(rows.map((r) => ({ 訂單編號: r.no, 時間: new Date(Number(r.created_at)).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false }), 玩家: r.name, 金額: r.twd, 鑽石: r.gems, 狀態: word[r.status] ?? r.status, 收回: r.took ?? '', 付款方式: r.method ?? '', 綠界編號: r.trade_no ?? '' })));
  const paid = rows.filter((r) => r.status === 'paid');
  console.log(`已入帳 ${paid.length} 筆，共 NT$${paid.reduce((n, r) => n + r.twd, 0)}`);
}
await db.end();
