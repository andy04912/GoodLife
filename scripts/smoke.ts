// 對執行中的伺服器走一次流程。用法：node scripts/smoke.ts 網址 邀請碼 first|again
// first：註冊、開公司、借款、買股票。again：重新啟動後登入，確認資產還在。
import assert from 'node:assert/strict';

const [base, invite, stage] = process.argv.slice(2) as [string, string, string];
let cookie = '';
async function call(path: string, body?: object) {
  const r = await fetch(`${base}/api/${path}`, { method: body ? 'POST' : 'GET', headers: { Origin: base, Cookie: cookie }, body: body && JSON.stringify(body) });
  cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie;
  const data = (await r.json()) as any;
  assert.ok(r.ok, `${path}：${JSON.stringify(data)}`);
  return data;
}
const account = { name: '驗證員', password: 'smoke-password' };
if (stage === 'first') {
  await call('register', { ...account, invite });
  await call('studio/found', { name: '驗證公司', industry: 'farm' });
  await call('studio/inject', { amount: 20_000 });
  await call('studio/hire', { dept: 'sales' });
  await call('bank/borrow', { amount: 2000 });
  await call('trade', { companyId: 1, side: 'buy', qty: 10 });
} else await call('login', account);
const me = await call('me'), market = await call('market');
assert.equal(me.studios[0].dept.sales.n, 2);
assert.ok(me.studios[0].loan.owed >= 2000);
assert.ok((await call('logs')).length >= 3);
assert.equal(me.holdings[0].qty, 10);
assert.equal(market.companies.filter((c: any) => c.status === 'listed').length, 20);
// 可以安裝到主畫面需要的檔案都要送得出來，類型也要對
for (const [path, type] of [['manifest.webmanifest', 'application/manifest+json'], ['sw.js', 'text/javascript'], ['offline.html', 'text/html'], ['icons/icon-512.png', 'image/png'], ['icons/apple-touch-icon.png', 'image/png']]) { const r = await fetch(`${base}/${path}`); assert.ok(r.ok && r.headers.get('content-type')?.startsWith(type!), `${path} ${r.status} ${r.headers.get('content-type')}`); assert.ok(path !== 'sw.js' || !(await r.text()).includes('__BUILD__'), '背景服務沒有編號'); }
console.log(`${stage} 通過：淨資產 ${Math.round(me.networth)}`);
