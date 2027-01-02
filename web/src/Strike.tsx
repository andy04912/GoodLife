// 對別家公司出手：買新聞、查稅、結盟、挑戰經營權、買下公司。
import { useState } from 'react';
import type { AdQuote, CompanyDetail, Effect } from '../../shared/api.ts';
import { ADS, AD_IDS, DEAL, DOOM, GOV, PACT, blowOf, type AdId } from '../../shared/arena.ts';
import { HOUR } from '../../shared/economy.ts';
import { Strikes } from './Decree.tsx';
import { Cheer, Combos, Doomed, Rivals, onClock } from './Doom.tsx';
import { tint } from './jsx/paint.ts';
import { Facts2 } from './Table.tsx';
import { ask, openModal, tell, report } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { GangMoves } from './Gang.tsx';
import { Tricks } from './Tricks.tsx';
import { act, favor, int, manage, set, span, useStore, purse, lackOf } from './store.ts';
import { Move } from './ui.tsx';

const see = (id: number) => set({ sheet: id, tab: 'market', tall: true });

function AdForm({ c, up, q, close }: { c: CompanyDetail; up: boolean; q: AdQuote; close: (ok: boolean) => void }) {
  const [plan, setPlan] = useState<AdId>('front'), [busy, setBusy] = useState(false), me = useStore((s) => s.me)!, p = q.plans[plan], used = (me.gemsUsed.ad ?? 0) > 0;
  const full = q.room !== null && q.room < ADS[plan].hit[0] / 2 && '今天版面不夠', gap = lackOf(me, p.cost), noCash = full || (gap > 0 && `還差 ${int(gap)}`), noGem = used ? '今天用過了' : full || (me.gems < p.gems && `還差 ${int(p.gems - me.gems)} 鑽`), after = me.cash - p.cost * 2; // after：用現金買又被抓包，現金剩多少，可以是負的
  const buy = async (gem: boolean) => {
    setBusy(true);
    const r = await act<{ caught: boolean; effects: Effect[] }>('media/buy', { companyId: c.id, up, plan, gem });
    setBusy(false);
    if (!r) return;
    close(true);
    await tell(r.result.caught ? '被抓包了！' : '新聞登出來了', r.result.effects, { tone: r.result.caught ? 'danger' : 'gold', onPick: see, text: r.result.caught ? '全城都知道是你買的。' : '沒有人知道是你買的。' });
  };
  const range = (h: [number, number]) => (Math.round(h[0] * 1000) === Math.round(h[1] * 1000) ? `${(h[0] * 100).toFixed(1)}%` : `${(h[0] * 100).toFixed(1)}～${(h[1] * 100).toFixed(1)}%`);
  const points = (id: AdId) => (up ? `${Math.round(q.plans[id].hit[0] * 100)}～${Math.round(q.plans[id].hit[1] * 100)}` : `${Math.round(blowOf(c.combo, 'ad', DOOM.ad[id]))}`);
  return (
    <div className="adform">
      <div className="plans" role="radiogroup" aria-label="新聞方案">{AD_IDS.map((id) => <button key={id} role="radio" aria-checked={plan === id} onClick={() => setPlan(id)}><b>{ADS[id].name}</b><strong className={up ? 'up' : 'down'}>{c.wind ? tint(`+${points(id)}%`, { label: '要還的錢', foe: true }) : <>{up ? '+' : '−'}{range(q.plans[id].hit)}</>}</strong><small>被抓 {Math.round(ADS[id].caught * 100)}%</small></button>)}</div>
      <ul className="effects small">
        <li className={up || c.wind ? 'plus' : 'minus'}><i aria-hidden="true">{up || c.wind ? '＋' : '－'}</i><span>{tint(c.wind ? `要還的錢 +${points(plan)}%` : `股價約 ${up ? '+' : '−'}${range(p.hit)}（撐一天）`, { foe: !up })}</span></li>
        {ADS[plan].buff > 0 && c.kind === 'studio' && <li className="plus"><i aria-hidden="true">{up ? '＋' : '－'}</i><span>{tint(`營收 ${up ? '+' : '−'}${ADS[plan].buff * 100}%（半天）`, { foe: !up })}</span></li>}
        {c.kind === 'studio' && !c.wind && (up ? c.trust < DOOM.full : true) && <li className="plus"><i aria-hidden="true">{up ? '＋' : '－'}</i><span>{tint(`市場信心 ${up ? '+' : '−'}${points(plan)}`, { foe: !up })}</span></li>}
        {!up && c.kind === 'studio' && <li className="plus"><i aria-hidden="true">＋</i><span>{'自己最大的公司營收 +10%（12 小時）'}</span></li>}
        {q.team > 1 && <li><i aria-hidden="true">✓</i><span>有人一起買，效果 ×{q.team.toFixed(2)}</span></li>}
        {c.kind === 'npc' && <li><i aria-hidden="true">!</i><span>沒有漲跌上限，一天內被買越多次越貴</span></li>}
        {c.kind === 'npc' && <li><i aria-hidden="true">!</i><span>一再幫開槓桿的人買新聞，算內線交易，兩個人都罰</span></li>}
        {!c.wind && <li><i aria-hidden="true">!</i><span>{`買完半小時內，你不能買賣這檔股票${c.kind === 'npc' ? '；24 小時內不能對它開槓桿' : ''}`}</span></li>}
      </ul>
      <Facts2 rows={[['被抓包', `罰款再 −${int(p.cost)}`], ['被抓包，個人現金變成', !noCash && after < 0 && `−${int(Math.ceil(-after))}`], ['被抓包，自己最大的公司', '股價約 −8%'], ['個人現金', purse(me)]]} />
      <Foot kind="three"><button className="cta big ghost" onClick={() => close(false)}>取消</button><button className="cta big gem" disabled={busy || Boolean(noGem)} onClick={() => void buy(true)}>{p.gems} 鑽<small>{noGem || `你有 ${int(me.gems)} 鑽`}</small></button><button className={up ? 'cta big' : 'cta big risk'} disabled={busy || Boolean(noCash)} onClick={() => void buy(false)}>花 {int(p.cost)}<small>{noCash || '用個人現金'}</small></button></Foot>
    </div>
  );
}
const buyAd = (c: CompanyDetail, up: boolean, q: AdQuote) => void openModal({ title: up ? `幫「${c.name}」買好消息` : `買「${c.name}」的壞消息`, tone: up ? 'gold' : 'danger', wide: true, body: (close) => <AdForm c={c} up={up} q={q} close={close} /> });

const roomOf = (q: AdQuote, sign: string) => [q.room === null ? '越買越貴' : `股價最多 ${sign}${Math.round(q.room * 100)}%`, `個人現金 ${int(q.plans.whisper.cost)} 起`];

export function Strike({ c, done }: { c: CompanyDetail; done: () => void }) {
  const me = useStore((s) => s.me)!, mine = c.ownerId === me.id, rival = c.kind === 'studio' && !mine, home = me.studios.find((s) => s.status === 'listed'), now = useStore((s) => s.now), cheer = c.cheer;
  const noAd = cheer && cheer.until > now ? ['聲援中', `剩 ${span(cheer.until - now)}`] : cheer && cheer.again > now ? ['跌滿了', `${onClock(cheer.again, now)} 可以再買`] : c.media?.down.ok ? undefined : c.media?.down.why; // 為什麼現在不能買壞消息
  const run = async (p: Promise<unknown>) => { await p; done(); };
  const audit = async () => {
    if (!await ask({ title: `檢舉「${c.name}」逃稅？`, danger: true, yes: `花 ${c.audit.cost} 點人情`, text: <Facts2 rows={[['成功率', `${Math.round(c.audit.chance * 100)}%`]]} />, lines: [{ text: `罰它 ${GOV.auditHours} 小時的淨賺`, tone: 'up' }, { text: `它的營收 −${GOV.auditBuff * 100}%（12 小時）`, tone: 'up', foe: true }, ...(c.wind ? [] : [{ text: `它的股價約 −${GOV.auditHit * 100}%`, tone: 'up' as const, foe: true }]), { text: c.wind ? `它要還的錢 +${Math.round(blowOf(c.combo, 'audit', DOOM.audit))}%` : `它的市場信心 −${Math.round(blowOf(c.combo, 'audit', DOOM.audit))}`, tone: 'up', foe: true }, { text: '它有靠山：檢舉被擋下', tone: 'down' }, { text: '它有靠山：會知道是你', tone: 'down' }] })) return;
    const r = await act<{ result: 'blocked' | 'clean' | 'fined'; effects: Effect[] }>('gov/audit', { companyId: c.id });
    if (r) await tell({ blocked: '踢到鐵板', clean: '什麼都沒查到', fined: '查到了！' }[r.result.result], r.result.effects, { tone: r.result.result === 'fined' ? 'gold' : 'danger', onPick: see });
  };
  const pact = async () => {
    if (c.pact.state === 'allied') { if (await ask({ title: `背刺「${c.name}」？`, danger: true, yes: '背刺', text: '盟約立刻解除，之後你就能對它出手。', lines: [{ text: `你的公司營收 −${PACT.betray * 100}%（24 小時）`, tone: 'down' }, { text: '全城都會知道你背刺盟友', tone: 'down' }] }) && await act('pact/break', { at: home?.id, companyId: c.id })) report('盟約撕掉了'); return; }
    if (c.pact.state === 'invited') { if (await act('pact/reply', { companyId: c.id, yes: true })) report('結盟成功！'); return; }
    if (await ask({ title: `跟「${c.name}」結盟？`, yes: '送出邀請', lines: [{ text: `雙方營收 +${PACT.bonus * 100}%`, tone: 'up' }, { text: '互相買股票，每 1% 股份營收再 +1%', tone: 'up' }, { text: `結盟的加成，最多 +${PACT.cap * 100}%`, tone: 'up' }, { text: '結盟期間不能互相買壞消息、查稅或搶經營權', tone: 'down' }] }) && await act('pact/propose', { at: home?.id, companyId: c.id })) report('邀請送出了');
  };
  const fight = async () => { if (await ask({ title: `搶「${c.name}」的經營權？`, danger: true, yes: `開戰（${int(c.fight.fee)}）`, text: <Facts2 rows={[['個人現金', purse(me)], ['開票', `${DEAL.battleMs / HOUR} 小時後，票多的贏`], ['你的票', `${(c.fight.stake * 100).toFixed(1)}%`], ['其他股東', '可以選邊站'], ['散戶', '看雙方的宣傳費']]} />, lines: [{ text: `個人現金 −${int(c.fight.fee)}`, tone: 'down' }, { text: '贏了：你當老闆，人才一起過來', tone: 'up' }, { text: `贏了：可以加價 ${DEAL.takePremium * 100}% 買下原老闆的股份`, tone: 'up' }, { text: '輸了：7 天內不能再挑戰', tone: 'down' }, { text: '輸了：宣傳費不退', tone: 'down' }] }) && await act('battle/launch', { companyId: c.id })) { report('經營權大戰開打！'); set({ tab: 'power', sheet: null }); } };
  const buy = async () => {
    const { price, rate, talents, lost } = c.sale!;
    if (!await ask({ title: `買下「${c.name}」？`, yes: `付 ${int(price)}`, text: me.cash < price ? `個人現金不夠，還差 ${int(lackOf(me, price))}。` : undefined, lines: [{ text: `個人現金 −${int(price)}`, tone: 'down' }, { text: '老闆的股份全部變成你的', tone: 'up' }, { text: '員工、大樓、公司現金一起過來', tone: 'up' }, ...(talents ? [{ text: `${talents} 位人才一起過來`, tone: 'up' as const }] : []), ...(lost ? [{ text: `你的人才到上限，${lost} 位會離開`, tone: 'down' as const }] : []), { text: `每小時多賺 ${int(rate)}`, tone: 'up' }, { text: '如果公司有貸款，也由你接手', tone: 'down' }] })) return;
    if (await act('deal/buy', { companyId: c.id })) { report(`「${c.name}」是你的了`); manage(c.id); set({ tab: 'company', sheet: null }); }
  };
  if (!c.media || (mine && c.wind)) return null;
  const names = { none: '結盟', asked: '等對方答應', invited: '答應結盟', allied: '背刺盟友' };
  return (
    <>
    <section className="card strike"><header><b>{mine ? '幫自己宣傳' : rival ? '對這家公司出手' : '操作這檔股票'}</b></header>
      {c.sale !== null && !mine && <button className="cta big deal2" onClick={() => void run(buy())}>買下這間公司<small>個人現金 {int(c.sale.price)}</small></button>}
      {rival && !c.wind && <Doomed c={c} />}
      {rival && <Combos c={c} />}
      {rival && <Cheer c={c} />}
      <div className="moves">
        {!c.wind && <Move icon="mkt" name="買好消息" note={roomOf(c.media.up, '+')} why={c.media.up.ok ? undefined : c.media.up.why} tone="good" onRun={() => buyAd(c, true, c.media!.up)} />}
        {!mine && <Move icon="press" name="買壞消息" note={c.wind ? '讓它欠更多' : roomOf(c.media.down, '−')} why={noAd} tone="evil" onRun={() => buyAd(c, false, c.media!.down)} />}
        {rival && !c.wind && <><Move icon="pact" name={names[c.pact.state]} note={c.pact.state === 'allied' ? '解除盟約，付出代價' : '營收互相加成'} why={c.pact.ok || c.pact.state === 'allied' || c.pact.state === 'invited' ? undefined : c.pact.state === 'asked' ? '邀請已送出' : c.pact.why} tone="good" onRun={() => void run(pact())} />
          <Move icon="fight" name="搶經營權" note={[`${DEAL.battleMs / HOUR} 小時後開票`, `個人現金 ${int(c.fight.fee)}`]} why={c.fight.ok ? undefined : c.fight.why} tone="evil" onRun={() => void run(fight())} /></>}
      </div>
      {rival && <GangMoves c={c} done={done} />}
      {rival && <Tricks c={c} done={done} />}
    </section>
    {rival && <section className="card strike"><header><b>叫政府出手</b><small>人情 {favor(me.favor)}</small></header>
      <div className="moves">
        <Move icon="gov" name="檢舉查稅" note={[`成功率 ${Math.round(c.audit.chance * 100)}%`, `花 ${c.audit.cost} 點人情`]} why={c.audit.ok ? undefined : c.audit.why} tone="evil" onRun={() => void run(audit())} />
        <Strikes c={c} run={(p) => void run(p)} />
      </div>
    </section>}
    {rival && <Rivals c={c} />}
    </>
  );
}
