import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** 每次建置給背景服務一個新編號，更新後舊的快取才會清掉。 */
const stampWorker = (): Plugin => ({
  name: 'stamp-worker', apply: 'build',
  closeBundle() {
    const id = /assets\/index-([\w-]+)\.js/.exec(readFileSync('dist/index.html', 'utf8'))![1]!;
    writeFileSync('dist/sw.js', readFileSync('dist/sw.js', 'utf8').replace('__BUILD__', id));
  },
});

export default defineConfig({
  root: 'web',
  plugins: [react({ jsxImportSource: '#jsx' }), stampWorker()], // 數字上色接在這裡，見 web/src/jsx/paint.ts,
  build: { outDir: '../dist', emptyOutDir: true, assetsInlineLimit: 0 },
  server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8080' } },
});
