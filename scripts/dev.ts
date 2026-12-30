// 開發模式：同時啟動遊戲伺服器（8080）與 Vite（5173）。資料存在 data/pg。
import { spawn } from 'node:child_process';
import { createServer } from 'vite';

const api = spawn(process.execPath, ['--watch', 'server/main.ts'], {
  stdio: 'inherit',
  env: { INVITE_CODE: 'goodlife-dev', ECPAY_STAGE: 'true', ...process.env, SERVE_STATIC: 'false' },
});
const vite = await createServer();
await vite.listen();
vite.printUrls();
const stop = async () => { api.kill(); await vite.close(); process.exit(0); };
api.on('exit', stop);
process.on('SIGINT', stop).on('SIGTERM', stop);
