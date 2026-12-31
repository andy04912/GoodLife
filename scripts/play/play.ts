// 試玩場的文字介面，資料全部來自跟網頁相同的 API。用法：node scripts/play/play.ts <埠> <名字> <指令…>；同一行可以用「/」隔開多個指令。
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ArenaView, CompanyDetail, LogView, MarketView, MeView, NewsView, RankingView, ProView } from '../../shared/api.ts';
import { DEPT_IDS, INDUSTRIES, floorCost, headcount, hireCost, payroll, revenue, seats, trainCost } from '../../shared/economy.ts';
import { basePay, skillText, talentById } from '../../shared/talents.ts';

const [port, name, ...rest] = process.argv.slice(2), base = `http://127.0.0.1:${port}`, file = join(import.meta.dirname, `../../data/play-${port}-${name}.json`);
const saved: { cookie: string; log: number } = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { cookie: '', log: 0 };
async function call<T>(method: string, path: string, body?: object): Promise<T> {
  const r = await fetch(`${base}/api/${path}`, { method, headers: { Cookie: saved.cookie, Origin: base, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }), cookie = r.headers.get('set-cookie');
  if (cookie) { saved.cookie = cookie.split(';')[0]!; writeFileSync(file, JSON.stringify(saved)); }
  const d = await r.json() as T & { error?: string };
  if (!r.ok) throw new Error(`${r.status} ${d.error}`);
  return d;
}
const n = (x: number) => Math.round(x).toLocaleString('en-US'), pct = (x: number, d = 0) => `${(x * 100).toFixed(d)}%`, T = (id: string) => talentById.get(id)!, can = (x: { ok: boolean; why?: string }) => (x.ok ? '可以' : `不行（${x.why}）`);
async function look() {
  const [me, mk, logs] = await Promise.all([call<MeView>('GET', 'me'), call<MarketView>('GET', 'market'), call<LogView[]>('GET', 'logs')]), h = (t: number) => `${Math.max(0, (t - mk.t) / 3600e3).toFixed(0)}小時`;
  console.log(`【${me.name}】總資產 ${n(me.networth)} 現金 ${n(me.cash)} 人情 ${me.favor.toFixed(1)} 鑽 ${me.gems}${me.dog ? ` 黑馬+${pct(me.dog)}` : ''}${me.safeUntil ? ` 保護期剩${h(me.safeUntil)}` : ''} 下一間開辦資金 ${me.slotFee ?? '已滿'}`);
  for (const s of me.studios) {
    console.log(`#${s.id}「${s.name}」${INDUSTRIES[s.industry].name} ${s.status === 'listed' ? `上市 持股${pct(s.ownership)}` : '未上市'} ${s.floors}層 座位${headcount(s)}/${seats(s.floors)} 市值${n(s.value)} 資金${n(s.treasury)} 待收成${n(s.pending)} 每小時營收${n(revenue(s, s.cycle))}−薪水${n(payroll(s))}＝${n(s.rate)}`);
    console.log(`  招募${n(hireCost(s))} 加蓋${n(floorCost(s.floors, s.size))}${s.buildUntil ? `(施工剩${h(s.buildUntil)})` : ''} 培訓 ${DEPT_IDS.map((d) => `${d}Lv${s.dept[d].lv}(${s.dept[d].n}人):${n(trainCost(s, d, s.size))}`).join(' ')}`);
    console.log(`  加成 ${s.factors.map((f) => `${f.name}${f.pct > 0 ? '+' : ''}${pct(f.pct)}`).join('、') || '無'}｜欠款${n(s.loan.owed)} 還能借${n(s.loan.left)}${s.loan.owed ? ` 催收線${n(s.loan.call)}` : ''}${s.loan.callUntil ? ` ⚠催收剩${h(s.loan.callUntil)}` : ''}${s.debtUntil ? ` ⚠負債剩${h(s.debtUntil)}` : ''}｜賣價${n(s.sale.price)}${s.sale.from > mk.t ? `(${h(s.sale.from)}後可賣)` : ''}${s.raiseAt > mk.t ? '' : ' 可增資'}${s.fansUntil > mk.t ? ' 聲援中' : ''}${s.battle ? ' ⚠大戰中' : ''}`);
    if (s.team.length) console.log(`  人才 ${s.team.map((m) => `${T(m.id).name}[${m.id}]${T(m.id).rarity}★${m.star}薪${m.pay ?? basePay(m.id)}`).join('、')}`);
    for (const p of s.pacts) console.log(`  盟約 #${p.id}${p.name}(${p.boss}) ${p.ok ? '已結盟' : p.mine ? '等對方' : '★等你答應'}`);
    if (s.offer) console.log(`  ★抉擇「${s.offer.title}」${s.offer.text} ${s.offer.choices.map((c, i) => `${i})${c.label} 成功${pct(c.chance)} +${n(c.gain)}/−${n(c.loss)}${c.debt ? '(輸了負債)' : ''}`).join('；')}`);
  }
  const word = { hunt: '找工作中', open: '想跳槽', quit: '提離職中', bound: '穩定在職', bid: '搶人中', rest: '休息中' };
  for (const p of me.mates) console.log(`我的人才 #${p.id}${T(p.talent).name} ${T(p.talent).rarity}★${p.star} ${p.company ?? '在家待命'} 薪${p.pay} 行情${p.fair} 忠誠${p.own!.loy} ${word[p.status]}${p.own!.keep ? ` ★有人在挖，加到${p.own!.keep}可留` : ''}${p.own!.quit ? ` ★想離職，要${p.own!.quit}` : ''}`);
  for (const p of me.bids) console.log(`★${p.walk ? '主動應徵' : '搶人中'} #${p.id}${T(p.talent).name} 開價${p.ask} ${p.contest?.offers.map((o) => `${o.mine ? '我' : o.name}${o.score}分`).join('、') ?? ''}`);
  const pool = await call<ProView[]>('GET', 'pool'); for (const p of pool.filter((x) => !x.mine && ['hunt', 'open', 'quit', 'bid'].includes(x.status)).slice(0, 25)) console.log(`人才池 #${p.id}${T(p.talent).name} ${T(p.talent).rarity}★${p.star} ${word[p.status]} ${p.direct ? `直接談${p.ask}` : `最低${p.min} 行情${p.fair}`} ${skillText({ id: p.talent, star: p.star })}${p.why ? `（${p.why}）` : ''}`);
  if (me.holdings.length) console.log(`持股 ${me.holdings.map((x) => { const c = mk.companies.find((k) => k.id === x.companyId); return `#${x.companyId}${c?.name}${x.qty}股 成本${n(x.cost)}現值${n(x.qty * (c?.price ?? 0))}`; }).join('；')}`);
  const fresh = logs.filter((l) => l.t > saved.log).reverse();
  if (logs[0]) { saved.log = logs[0].t; writeFileSync(file, JSON.stringify(saved)); }
  if (fresh.length) console.log(`新紀錄：${fresh.slice(-14).map((l) => `${l.text}${l.amount === null ? '' : ` ${l.amount >= 0 ? '+' : ''}${n(l.amount)}`}`).join('｜')}`);
}
const HELP = `look 自己的狀態｜market 全部股票｜rivals 玩家公司｜company <id> 能對它做什麼｜power 政府與大戰｜news｜rank｜next 結束這回合（往前 8 小時）｜quit｜gems 領 1000 鑽（一次）
do <動作> <JSON>：有兩間以上公司時 JSON 要加 "at":公司id
studio/found{name,industry:tech|bio|food|show|ship|energy|farm|sport} studio/collect-all studio/inject{amount} studio/hire{dept:sales|rd|mkt|fin|hr} studio/train{dept} studio/build studio/wage{wage:0-2} studio/decide{choice} studio/ipo{pct:0.1-0.4} studio/raise{pct:0.05-0.25}
talent/sign{id,pay} talent/offer{id,pay} talent/buyout{id} talent/stir{id} talent/raise{id,pay} talent/raise-all talent/raise-everyone{pct,staff} talent/renew{id} talent/study{id} talent/stay{id} talent/let-go{id} talent/lock{id} talent/guard{on} studio/assign{id} studio/bench{id} studio/swap{id,to,pay} studio/hours{hours:0-3} studio/image
trade{companyId,side:buy|sell,qty} order{companyId,side,qty,limit} bank/borrow{amount} bank/repay{amount} group/set{name,logo:{i:"crown",c:1,s:2}} deal/sell{on} deal/buy{companyId} deal/fund
battle/launch{companyId} battle/vote{id,side:atk|def} battle/campaign{id,side,amount} battle/claim{companyId} media/buy{companyId,up,plan:whisper|front|blitz,gem} media/trace gov/donate{party:chill|grind,amount,gem} gov/audit{companyId} gov/shield gov/contract gov/bailout
pact/propose{companyId} pact/reply{companyId,yes} pact/break{companyId} shop/pass shop/sprint shop/finish shop/insure`;
async function run(cmd: string, args: string[]) {
  if (cmd === 'join') { await call('POST', existsSync(file) ? 'login' : 'register', { name, password: 'password-1', invite: 'play' }).catch(() => call('POST', 'login', { name, password: 'password-1' })); console.log('進場'); }
  else if (cmd === 'look') await look();
  else if (cmd === 'market' || cmd === 'rivals') { const m = await call<MarketView>('GET', 'market'); for (const c of m.companies) if (cmd === 'market' ? c.status === 'listed' : c.kind === 'studio') console.log(`#${c.id}${c.name} ${INDUSTRIES[c.industry].name}(景氣${m.heat[c.industry]}) ${c.status === 'listed' ? `${c.price} 今天${pct(c.price / c.dayOpen - 1, 1)} 市值${n(c.price * c.shares)}` : '未上市'}${c.owner ? ` ${c.owner} ${c.floors}層` : ''}${c.forSale ? ' 出售中' : ''}${c.open ? ' 可搶' : ''}${c.battle ? ' 大戰' : ''}${c.fans ? ' 聲援' : ''}`); }
  else if (cmd === 'company') {
    const c = await call<CompanyDetail>('GET', `company?id=${args[0]}`), ad = (x: NonNullable<CompanyDetail['media']>['up']) => `${can(x)} 剩${x.room === null ? '不限' : pct(x.room)} ${Object.entries(x.plans).map(([k, p]) => `${k}:${n(p.cost)}元/${p.gems}鑽→${pct(p.hit[0], 1)}~${pct(p.hit[1], 1)}`).join(' ')}`;
    console.log(`#${c.id}${c.name} 股價${c.price} 市值${n(c.price * c.shares)} 可買${n(c.available)}股 股東 ${c.holders.map((x) => `${x.name}${x.owner ? '(老闆)' : ''}${pct(x.pct, 1)}`).join('、')}\n好消息 ${c.media ? ad(c.media.up) : '-'}\n壞消息 ${c.media ? ad(c.media.down) : '-'}\n查稅 ${can(c.audit)} ${c.audit.cost}點 成功${pct(c.audit.chance)}｜結盟 ${c.pact.state} ${can(c.pact)}｜搶經營權 ${can(c.fight)} 你持股${pct(c.fight.stake, 1)} 宣傳費${n(c.fight.fee)}｜${c.sale ? `出售 ${n(c.sale.price)}` : '沒有要賣'}`);
  } else if (cmd === 'power') { const a = await call<ArenaView>('GET', 'arena'); console.log(JSON.stringify({ gov: a.gov, battles: a.battles.map(({ logo: _, ...b }) => b), claims: a.claims, traces: a.traces, sales: a.sales })); }
  else if (cmd === 'news') console.log((await call<NewsView[]>('GET', 'news')).slice(0, 15).map((e) => e.text).join('｜'));
  else if (cmd === 'rank') console.log((await call<RankingView>('GET', 'ranking')).now.sort((a, b) => b.networth - a.networth).map((x) => `${x.name}${n(x.networth)}(${x.firms}間，倒${x.busts})`).join('、'));
  else if (cmd === 'do') { const r = await call<{ result: unknown; me: MeView }>('POST', args[0]!, args[1] ? JSON.parse(args.slice(1).join(' ')) : {}); console.log(`${args[0]} ✔ ${(JSON.stringify(r.result) ?? '').slice(0, 500)}｜現金${n(r.me.cash)} 總資產${n(r.me.networth)} ${r.me.studios.map((s) => `#${s.id}資金${n(s.treasury)}`).join(' ')}`); }
  else if (['next', 'quit', 'gems', 'info'].includes(cmd)) { const r = await (await fetch(`http://127.0.0.1:${Number(port) + 1}/${cmd}/${encodeURIComponent(name!)}`, { signal: AbortSignal.timeout(580e3) })).json() as { over?: boolean }; console.log(JSON.stringify(r)); if (cmd === 'next' && !r.over) await look(); }
  else console.log(HELP);
}
for (const line of rest.join(' ').split(' / ')) { const [cmd = 'help', ...args] = line.trim().split(' '); try { await run(cmd, args); } catch (e) { console.log(`✖ ${line.trim().slice(0, 80)} → ${(e as Error).message}`); } }
