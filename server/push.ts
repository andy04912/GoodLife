// 手機與電腦的推播通知（Web Push）：沒開遊戲也收得到大事件、黑天鵝與牛市。加密照 RFC 8291，身分驗證照 RFC 8292，不用額外套件。
// 金鑰第一次用到時自動產生並存在資料庫，不用設定環境變數，也不會出現在存放庫裡。推播失敗只留紀錄，不影響遊戲。
import { leversOn } from './lever.ts';
import { shortsOn } from './short.ts';
import { createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign, type webcrypto } from 'node:crypto';
import { HOUR, megaMove, megaPitch, round2, signedPct } from '../shared/economy.ts';
import type { Db } from './db.ts';
import { GameError, type Game } from './game.ts';
import { clock } from './mega.ts';

const PER_USER = 8; // 每個人最多幾台裝置，超過就丟掉最舊的
const QUIET = [23, 8]; // 台北時間深夜不推播
const HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[\w-]+\.push\.apple\.com|[\w.-]+\.notify\.windows\.com)$/; // 只送到瀏覽器廠商的推播主機，免得有人拿別的網址叫伺服器去連

export interface Target { endpoint: string; p256dh: string; auth: string }
interface Sub extends Target { userId: number; note: boolean }
export interface Notice { title: string; body: string; id: number; note: boolean; tag?: 'wave' } // id：哪一檔股票，0＝全部；tag：同一種的新通知蓋掉舊的
export type Post = (url: string, init: { method: string; headers: Record<string, string>; body: Uint8Array<ArrayBuffer>; redirect: 'error'; signal: AbortSignal }) => Promise<{ status: number }>;

const raw = (s: string) => Buffer.from(s, 'base64url'), b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
export const quiet = (t: number) => { const h = Math.floor((t / HOUR + 8) % 24); return h >= QUIET[0]! || h < QUIET[1]!; };

/** 把內容加密成只有那台裝置解得開。salt 與 secret 只有測試會指定。 */
export function seal(text: string, to: Omit<Target, 'endpoint'>, salt = randomBytes(16), secret?: Buffer) {
  const me = createECDH('prime256v1');
  if (secret) me.setPrivateKey(secret); else me.generateKeys();
  const theirs = raw(to.p256dh), mine = me.getPublicKey(), derive = (key: Uint8Array, s: Uint8Array, info: Uint8Array | string, n: number) => Buffer.from(hkdfSync('sha256', key, s, info, n));
  const ikm = derive(me.computeSecret(theirs), raw(to.auth), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, mine]), 32);
  const cipher = createCipheriv('aes-128-gcm', derive(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), derive(ikm, salt, 'Content-Encoding: nonce\0', 12));
  const head = Buffer.alloc(5);
  head.writeUInt32BE(4096); head[4] = mine.length;
  return Buffer.concat([salt, head, mine, cipher.update(text, 'utf8'), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()]);
}

/** 檢查瀏覽器交來的訂閱；不合格就拒絕。 */
export function readTarget(b: any): Target {
  const bad = new GameError('這個瀏覽器的通知資料不對');
  if (![b.endpoint, b.p256dh, b.auth].every((x) => typeof x === 'string' && x.length <= 1500)) throw bad;
  const url = URL.parse(b.endpoint);
  if (url?.protocol !== 'https:' || url.port || url.username || url.password || !HOSTS.test(url.hostname) || raw(b.auth).length !== 16) throw bad;
  try { const e = createECDH('prime256v1'); e.generateKeys(); e.computeSecret(raw(b.p256dh)); } catch { throw bad; }
  return { endpoint: url.href, p256dh: b.p256dh, auth: b.auth };
}

export function createPush(db: Db, origin = 'https://localhost', post: Post = fetch) {
  let vapid: Promise<webcrypto.JsonWebKey> | undefined;
  const keys = () => (vapid ??= (async () => {
    const made = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
    await db.query(`INSERT INTO meta (key, value) VALUES ('vapid', $1::jsonb) ON CONFLICT (key) DO NOTHING`, [JSON.stringify(made)]);
    return (await db.query(`SELECT value FROM meta WHERE key = 'vapid'`))[0]!.value as webcrypto.JsonWebKey;
  })().catch((e) => { vapid = undefined; throw e; }));
  const publicKey = async () => { const k = await keys(); return b64(Buffer.concat([Buffer.from([4]), raw(k.x!), raw(k.y!)])); };

  /** 證明是我們送的；每家推播主機各簽一張。 */
  async function passes(hosts: Iterable<string>) {
    const key = createPrivateKey({ key: await keys(), format: 'jwk' }), pub = await publicKey(), part = (x: object) => b64(Buffer.from(JSON.stringify(x)));
    return new Map([...hosts].map((aud) => {
      const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: origin })}`;
      return [aud, `vapid t=${body}.${b64(sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }))}, k=${pub}`];
    }));
  }

  async function on(userId: number, b: any) {
    const t = readTarget(b);
    await db.query(`INSERT INTO push (endpoint, user_id, p256dh, auth, note, t) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, note = excluded.note, t = excluded.t`, [t.endpoint, userId, t.p256dh, t.auth, b.note === true, Date.now()]);
    await db.query('DELETE FROM push WHERE user_id = $1 AND endpoint NOT IN (SELECT endpoint FROM push WHERE user_id = $1 ORDER BY t DESC LIMIT $2)', [userId, PER_USER]);
    return {};
  }
  async function off(userId: number, endpoint: unknown) {
    if (typeof endpoint === 'string') await db.query('DELETE FROM push WHERE user_id = $1 AND endpoint = $2', [userId, endpoint]);
    return {};
  }

  /** 送給一群裝置；ttl 是送不到時對方主機最多保留幾秒，過了就不用送了。 */
  async function send(subs: Sub[], say: (s: Sub) => Notice, ttl: number, topic = 'mega') {
    if (!subs.length) return;
    const pass = await passes(new Set(subs.map((s) => new URL(s.endpoint).origin)));
    const one = async (s: Sub) => {
      const host = new URL(s.endpoint).origin;
      try {
        const { status } = await post(s.endpoint, {
          method: 'POST', body: new Uint8Array(seal(JSON.stringify(say(s)), s)), redirect: 'error', signal: AbortSignal.timeout(10_000),
          headers: { Authorization: pass.get(host)!, 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'aes128gcm', TTL: String(ttl), Urgency: 'high', Topic: topic },
        });
        if (status === 404 || status === 410) await db.query('DELETE FROM push WHERE endpoint = $1', [s.endpoint]); // 對方已經關掉通知或移除 App
        else if (status >= 300) console.error(`推播被 ${host} 拒絕：${status}`);
      } catch (e) { console.error(`推播送不到 ${host}：${(e as Error).message}`); }
    };
    for (let i = 0; i < subs.length; i += 20) await Promise.all(subs.slice(i, i + 20).map(one));
  }
  const rows = async (users?: number[]) => (await db.query(`SELECT * FROM push ${users ? 'WHERE user_id = ANY($1)' : ''}`, users ? [users] : [])).map((r): Sub => ({ endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth, userId: r.user_id, note: r.note }));

  /** 每秒看一次有沒有新的大事件：預告推給所有開通知的人，揭曉只推給有持股的人和那家公司的老闆。 */
  function watch(game: Game) {
    let told = game.meta.mega?.id ?? 0, shown = game.meta.megaDone?.id ?? 0, waved = game.meta.wave?.id ?? 0;
    return async () => {
      const { mega, megaDone: done, wave, now } = game.meta;
      try {
        if (wave && wave.id !== waved) {
          waved = wave.id;
          const [title, body = ''] = wave.text.split('：'), move = `大盤約 ${signedPct(round2(wave.move))}`;
          if (!quiet(now)) await send(await rows(), (s) => s.note ? { title: '工作紀錄', body: '有一則新公告', id: 0, note: true, tag: 'wave' } : { title: body ? `${title}，${move}` : move, body: body || title!, id: 0, note: false, tag: 'wave' }, 3600, 'wave');
        }
        if (mega && mega.id !== told) {
          told = mega.id;
          const secs = Math.round((mega.at - now) / 1000);
          if (!quiet(now) && secs > 0) await send(await rows(), (s) => s.note
            ? { title: '工作紀錄', body: `有一則新公告，${clock(mega.at)} 截止`, id: mega.companyId, note: true }
            : { title: `大事件：「${mega.name}」${signedPct(megaMove(mega.up, mega.size, true))}？`, body: `${mega.text}。要不要賭一把？${megaPitch(mega.up, mega.size)}，${clock(mega.at)} 揭曉`, id: mega.companyId, note: false }, secs);
        }
        if (done && done.id !== shown) {
          shown = done.id;
          const mine = new Map([...game.holdings].flatMap(([uid, held]) => { const h = held.get(done.companyId); return h ? [[uid, Math.round(h.qty * (done.to - done.from))] as const] : []; }));
          for (const { u, s } of shortsOn(game, done.companyId)) mine.set(u.id, Math.round(s.qty * (done.from - done.to)));
          for (const { u, l } of leversOn(game, done.companyId)) mine.set(u.id, (mine.get(u.id) ?? 0) + Math.round(l.dir * l.qty * (done.to - done.from)));
          const firm = game.companies.get(done.companyId), boss = firm?.ownerId;
          if (boss) mine.set(boss, Math.round(firm.founderShares * (done.to - done.from)));
          if (!quiet(now) && mine.size) await send(await rows([...mine.keys()]), (s) => {
            const diff = mine.get(s.userId)!;
            return s.note
              ? { title: '工作紀錄', body: '公告有結果了', id: done.companyId, note: true }
              : { title: `揭曉：「${done.name}」${signedPct(done.move)}`, body: `${done.text}。你${s.userId === boss ? '的公司' : game.user(s.userId).shorts[done.companyId] ? '的空單' : game.user(s.userId).levers[done.companyId] ? '在這檔' : '的持股'} ${diff >= 0 ? '+' : '−'}${Math.abs(diff).toLocaleString('zh-TW')}`, id: done.companyId, note: false };
          }, 3600);
        }
      } catch (e) { console.error('推播失敗：', (e as Error).message); }
    };
  }
  return { publicKey, on, off, watch };
}
