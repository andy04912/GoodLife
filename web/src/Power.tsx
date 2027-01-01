// 權謀頁：經營權大戰、政府、結盟、待查的壞消息與可以出手的對象。
import { useState } from 'react';
import type { ArenaView, CompanyView } from '../../shared/api.ts';
import { ARENA, DEAL, GEMS, GOV, MEDIA, PARTIES, favorOf, groupTitle, type PartyId } from '../../shared/arena.ts';
import { HOUR } from '../../shared/economy.ts';
import { LawCard, LeakButton, Stuck } from './Decree.tsx';
import { Emblem } from './Emblem.tsx';
import { LogoMark } from './Logo.tsx';
import { NumField, quickOf } from './NumField.tsx';
import { ask, askAmount, openModal, report } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { Facts2, Points } from './Table.tsx';
import { act, big, change, favor, get, int, manage, set, span, useArena, useStore, lackOf } from './store.ts';
import { Delta, Icon } from './ui.tsx';
import { PARTY_IDS, openVote } from './Vote.tsx';

const useNow = () => useStore((s) => s.now);

export function Power() {
  const me = useStore((s) => s.me)!, now = useStore((s) => s.now), a = useArena(), ready = me.studios.some((s) => s.status === 'listed'), [view, setView] = useState<'war' | 'gov'>('war');
  return (
    <div className="stack">
      <div className="seg"><button aria-pressed={view === 'war'} onClick={() => setView('war')}>商戰</button><button aria-pressed={view === 'gov'} onClick={() => setView('gov')}>政府{me.toVote && view === 'war' && <i className="dot" aria-label="有法案還沒投票" />}</button></div>
      <Stuck />
      {me.safeUntil > now && <div className="tip shield"><Icon name="shield" /><Facts2 rows={[['保護期剩', span(me.safeUntil - now)], ['別人', '不能攻擊你'], ['你', '不能出手']]} /></div>}
      {!ready && <div className="tip"><Facts2 rows={[[`上市滿 ${ARENA.listedMs / 3_600_000} 小時`, '可以買新聞、結盟、搶經營權'], ['還沒上市', '不會被攻擊']]} /></div>}
      {!a ? <p className="hint">載入中…</p> : view === 'war' ? <War a={a} /> : <><section className="warchest"><div><small>政府人情</small><strong>{favor(me.favor)}</strong><small>{me.cheaper > 0 ? `每次少花 ${me.cheaper} 點` : '捐獻金換來的'}</small></div></section><Gov g={a.gov} war={() => setView('war')} /></>}
    </div>
  );
}

function War({ a }: { a: ArenaView }) {
  const me = useStore((s) => s.me)!, companies = useStore((s) => s.companies), now = useNow(), rivals = companies.filter((c) => c.kind === 'studio' && c.ownerId !== me.id && (c.status === 'listed' || c.wind));
  const trace = async (at: number) => { if (!await ask({ title: '請徵信社？', yes: `花 ${int(MEDIA.detective)}`, text: `${MEDIA.reveal * 100}% 機率查出是誰買的壞消息。` })) return; const r = await act<{ found: string | null }>('media/trace', { at }); if (r) report(r.result.found ? `查到了，是${r.result.found}！` : '這次沒查到，可以再試一次', !r.result.found); };
  return (
    <>
      {a.battles.map((b) => <Battle key={b.id} b={b} />)}
      {a.claims.map((k) => <section key={k.companyId} className="card claim"><header><b>收購「{k.company}」剩下的股份</b><small>剩 {span(k.until - now)}</small></header><Facts2 rows={[['原老闆', k.from], ['剩下', `${int(k.qty)} 股`], ['價格', `市價加 ${DEAL.takePremium * 100}%`]]} /><button className="cta" disabled={me.cash < k.cost} onClick={() => void ask({ title: `買下${k.from}的股份？`, yes: `付 ${int(k.cost)}`, lines: [{ text: `你在「${k.company}」多 ${int(k.qty)} 股`, tone: 'up' }] }).then((ok) => { if (ok) void act('battle/claim', { companyId: k.companyId }).then((r) => r && report('全部買下來了')); })}>全部買下 {int(k.cost)}<small>個人現金{me.cash < k.cost && `還差 ${int(lackOf(me, k.cost))}`}</small></button></section>)}
      {a.traces.map((t) => <section key={t.companyId} className="card"><header><b>有人在打「{t.company}」</b><small>{t.n} 則壞消息來源不明</small></header><div className="line"><p className="hint">請徵信社查是誰買的。</p><button className="cta" onClick={() => void trace(t.companyId)}>去查 {int(MEDIA.detective)}</button></div></section>)}
      <Pacts />
      <section className="card"><header><b>選一家公司出手</b><small>{rivals.length} 家玩家公司</small></header>
        {rivals.length === 0 ? <p className="hint">目前沒有其他玩家的公司上市。電腦公司也可以買新聞，到股市點進去就行。</p> : <ul className="stocks">{rivals.map((c) => <Target key={c.id} c={c} />)}</ul>}
      </section>
    </>
  );
}
function Target({ c }: { c: CompanyView }) {
  const price = useStore((s) => s.prices[c.id] ?? c.price);
  return <li><button onClick={() => set({ sheet: c.id })}><Emblem c={c} /><span className="who2"><b>{c.name}</b><small>{c.owner}{c.group && `・${groupTitle(c.group)}`}</small><Flags c={c} /></span><span className="px">{c.wind ? <><small>還欠</small>{big(c.wind.owe)}</> : <>{big(price * c.shares)}<Delta x={change(c, price)} /></>}</span></button></li>;
}
export const Flags = ({ c }: { c: { open: boolean; battle: boolean; fans: boolean; forSale: boolean; warnUntil: number; wind: object | null } }) => <>{c.wind && <i className="flag dark">還債中，快倒了</i>}{c.warnUntil > 0 && <i className="flag">下市警告</i>}{c.battle && <i className="flag">大戰中</i>}{c.forSale && <i className="flag gold">出售中</i>}{c.fans && <i className="flag blue">全城聲援</i>}{c.open && !c.battle && <i className="flag dark">可搶經營權</i>}</>;

function Battle({ b }: { b: ArenaView['battles'][number] }) {
  const now = useNow(), { stake } = b, side = b.role === 'atk' ? 'atk' : b.role === 'def' ? 'def' : b.vote, pct = (x: number) => `${(x * 100).toFixed(1)}%`, idle = Math.max(0, 1 - stake.atk - stake.def - stake.retail);
  const pay = async (s: 'atk' | 'def') => { const me = get().me!, n = await askAmount({ title: `幫${s === 'atk' ? b.attacker : b.defender}出宣傳費`, max: Math.min(b.room[s], me.cash), yes: '出錢', text: <Points list={['花個人現金', '散戶看宣傳費投票', '花四倍的錢，只多一倍效果', '雙方出多少，開票才公開']} /> }); if (n && await act('battle/campaign', { id: b.id, side: s, amount: n })) report('宣傳車出發了'); };
  return (
    <section className="battle"><header><LogoMark logo={b.logo} size={46} /><div><small>經營權大戰・剩 {span(b.until - now)}</small><h2>{b.company}</h2></div></header>
      <div className="versus"><span className={side === 'atk' ? 'on' : ''}><small>挑戰者</small><b>{b.attacker}</b><strong>{pct(stake.atk)}</strong></span><i>VS</i><span className={side === 'def' ? 'on' : ''}><small>現任老闆</small><b>{b.defender}</b><strong>{pct(stake.def)}</strong></span></div>
      <div className="tug" role="img" aria-label={`挑戰者 ${pct(stake.atk)}，散戶 ${pct(stake.retail)}，現任 ${pct(stake.def)}`}><i className="atk" style={{ flexGrow: stake.atk }} /><i className="mid" style={{ flexGrow: stake.retail }}>散戶 {pct(stake.retail)}</i>{idle > 0.005 && <i className="idle" style={{ flexGrow: idle }}>未表態 {pct(idle)}</i>}<i className="def" style={{ flexGrow: stake.def }} /></div>
      {b.role === 'holder' && <><Facts2 rows={[['你的票', pct(stake.mine)], ['投給', b.vote ? `${b.vote === 'atk' ? b.attacker : b.defender}（開票前都能改）` : '還沒選']]} /><div className="pair even"><button className="cta risk" aria-pressed={b.vote === 'atk'} onClick={() => void act('battle/vote', { id: b.id, side: 'atk' }).then((r) => r && report(`投給${b.attacker}了`))}>挺挑戰者</button><button className="cta" aria-pressed={b.vote === 'def'} onClick={() => void act('battle/vote', { id: b.id, side: 'def' }).then((r) => r && report(`投給${b.defender}了`))}>挺現任老闆</button></div></>}
      {side ? <button className="cta ghost" disabled={b.noPay !== null} onClick={() => void pay(side)}>出宣傳費爭取散戶{(b.noPay ?? (b.mySpend > 0 && `你已經出了 ${int(b.mySpend)}`)) && <small>{b.noPay ?? `你已經出了 ${int(b.mySpend)}`}</small>}</button> : b.role === 'none' && <p className="hint">買它的股票，就能投票決定誰當老闆。<button className="link" onClick={() => set({ sheet: b.companyId })}>去買</button></p>}
    </section>
  );
}

function Pacts() {
  const me = useStore((s) => s.me)!, rows = me.studios.flatMap((s) => s.pacts.map((p) => ({ s, p }))), invites = rows.filter((x) => !x.p.ok && !x.p.mine), allies = rows.filter((x) => x.p.ok), sent = rows.filter((x) => !x.p.ok && x.p.mine);
  if (!rows.length) return <section className="card"><header><b>盟友</b><small>互相加成、不能互打</small></header><Points list={['點一家玩家公司，送出結盟邀請', '盟友買你的股票，你的營收再增加']} /></section>;
  return (
    <section className="card"><header><b>盟友</b><small>{allies.length} 個</small></header>
      {invites.map(({ s, p }) => <div key={`${s.id}-${p.id}`} className="line ally"><LogoMark logo={p.logo} size={38} /><span className="who2"><b>{p.name}</b><small>{p.boss}想跟「{s.name}」結盟</small></span><button className="cta" onClick={() => void act('pact/reply', { companyId: p.id, yes: true }).then((r) => r && report('結盟成功！'))}>答應</button><button className="chip" onClick={() => void act('pact/reply', { companyId: p.id, yes: false })}>婉拒</button></div>)}
      {allies.map(({ s, p }) => <button key={`${s.id}-${p.id}`} className="line ally" onClick={() => { manage(s.id); set({ sheet: p.id }); }}><LogoMark logo={p.logo} size={38} /><span className="who2"><b>{p.name}</b><small>{p.boss}・跟「{s.name}」結盟</small><small>對方持有你 {(p.share * 100).toFixed(1)}% 股份</small></span><em>+{Math.round((0.02 + p.share) * 1000) / 10}%</em></button>)}
      {sent.map(({ s, p }) => <div key={`${s.id}-${p.id}`} className="line ally"><LogoMark logo={p.logo} size={38} /><span className="who2"><b>{p.name}</b><small>等{p.boss}答應</small></span><button className="chip" onClick={() => void act('pact/break', { at: s.id, companyId: p.id })}>收回</button></div>)}
    </section>
  );
}

function Donate({ g, start, close }: { g: ArenaView['gov']; start: PartyId; close: (ok: boolean) => void }) {
  const me = useStore((s) => s.me)!, [party, setParty] = useState(start), [raw, setRaw] = useState(''), [busy, setBusy] = useState(false), n = Number(raw) || 0, max = Math.max(0, me.cash), worth = me.networth + g.gift.chill + g.gift.grind, used = (me.gemsUsed.donate ?? 0) > 0, gain = favorOf(g.gift[party] + n, worth) - favorOf(g.gift[party], worth), more = useStore((s) => g.term - s.now > GOV.lateMs) && g.ruling !== party;
  const give = async (gem: boolean) => { setBusy(true); const r = await act<{ gain: number }>('gov/donate', { party, amount: n, gem }); setBusy(false); if (!r) return; close(true); report(`捐給${PARTIES[party].name}，人情 +${r.result.gain.toFixed(1)}`); };
  return (
    <div className="amount">
      <div className="plans two">{(['chill', 'grind'] as const).map((p) => <button key={p} role="radio" aria-checked={party === p} onClick={() => setParty(p)}><b>{PARTIES[p].name}</b><small>{g.ruling === p ? '執政中' : '在野'}</small></button>)}</div>
      <NumField autoFocus label="捐獻金額" min={GOV.donateMin} max={Math.floor(max)} value={raw} onChange={setRaw} quick={quickOf(max, '全部')} />
      <Facts2 rows={[['馬上換到人情約', n > 0 && `${gain.toFixed(1)} 點`], ['選贏再多拿約', n > 0 && more && `${(gain * GOV.bonus).toFixed(1)} 點`], ['捐越多', '每一點越貴'], ['每次選舉後', `沒用完的人情剩 ${GOV.keep * 100}%`]]} />
      <Foot kind="three"><button className="cta big ghost" onClick={() => close(false)}>取消</button><button className="cta big gem" disabled={busy || used || me.gems < GEMS.donate} onClick={() => void give(true)}>{GEMS.donate} 鑽<small>{used ? '今天捐過了' : me.gems < GEMS.donate ? `還差 ${int(GEMS.donate - me.gems)} 鑽` : `人情 +${GOV.gemFavor}`}</small></button><button className="cta big" disabled={busy || n < GOV.donateMin || n > max} onClick={() => void give(false)}>捐獻<small>用個人現金</small></button></Foot>
    </div>
  );
}
function Gov({ g, war }: { g: ArenaView['gov']; war: () => void }) {
  const now = useNow(), me = useStore((s) => s.me)!, s = me.studio, cost = (n: number) => Math.max(1, n - me.cheaper), chill = Math.round(g.poll * 100);
  const donate = (p: PartyId) => void openModal({ title: '政治獻金', tone: 'gold', body: (close) => <Donate g={g} start={p} close={close} /> });
  const use = async (path: string, title: string, n: number, lines: string[], done: string) => { if (await ask({ title, yes: `花 ${cost(n)} 點人情`, lines: lines.map((text) => ({ text, tone: 'up' as const })) }) && await act(path)) report(done); };
  return (
    <>
      <section className="card gov"><header><b>{PARTIES[g.ruling].name}執政中<button className="info2" aria-label="選舉說明" onClick={() => openVote(g, cost)}>?</button></b><small>{span(g.term - now)}後選舉</small></header>
        <div className="poll">{PARTY_IDS.map((p) => <button key={p} onClick={() => donate(p)}><b>{PARTIES[p].name}</b><small>{g.ruling === p ? '執政中' : '在野'}</small>{PARTIES[p].perks.map(([k, v]) => <span key={k} className="perk"><span>{k}</span><strong>{v}</strong></span>)}</button>)}</div>
        <div className="tug poll2" role="img" aria-label={`民調：躺著賺黨 ${chill}%，衝衝衝黨 ${100 - chill}%`}><i className="chill" style={{ flexGrow: chill }}>{chill}%</i><i className="grind" style={{ flexGrow: 100 - chill }}>{100 - chill}%</i></div>
        <Facts2 rows={[[g.minister ? PARTIES[g.minister.party].post : '部長', g.minister ? `${g.minister.name}${g.minister.mine ? '（你）' : ''}` : '等下次選舉'], ['連任太久，執政黨民調', g.tired > 0 && `−${Math.round(g.tired * 100)}%`], ['贏的機會', '跟民調一樣'], ['你這一屆捐給躺著賺黨', g.gift.chill > 0 && int(g.gift.chill)], ['你這一屆捐給衝衝衝黨', g.gift.grind > 0 && int(g.gift.grind)]]} />
        <div className="pair even"><button className="cta" onClick={() => donate(g.ruling)}>捐政治獻金</button><LeakButton g={g} /></div>
      </section>
      <LawCard g={g} />
      <section className="card"><header><b>用人情辦事</b><small>{g.daily === 'got' ? `今天已送 ${GOV.daily} 點` : g.daily === 'wait' ? `今天還會送 ${GOV.daily} 點` : `上市滿 ${ARENA.listedMs / HOUR} 小時，每天送 ${GOV.daily} 點`}</small></header>
        {!s ? <p className="hint">先開一間公司。</p> : <div className="moves">
          <Favor name="找靠山" note={s.shieldUntil > now ? `靠山還在，剩 ${span(s.shieldUntil - now)}` : '兩天內擋一次檢舉或政府的招'} n={cost(GOV.shield)} off={s.shieldUntil > now || s.status !== 'listed'} have={me.favor} onRun={() => void use('gov/shield', `幫「${s.name}」找靠山？`, GOV.shield, ['擋下一次查稅、挖馬路、金管會或傳喚（48 小時內）', '你會知道是誰做的'], '有靠山了')} />
          <Favor name="政府標案" note={[`營收 +${GOV.contractPct * 100}%`, '持續 12 小時']} n={cost(GOV.contract)} off={s.factors.some((f) => f.name === '政府標案')} have={me.favor} onRun={() => void use('gov/contract', `讓「${s.name}」接標案？`, GOV.contract, [`營收 +${GOV.contractPct * 100}%（12 小時）`], '標案到手')} />
          <button className="move evil" onClick={war}><span className="badge2"><Icon name="fight" /></span><span><b>對付對手</b><small>查稅、挖馬路、傳喚</small><small>選一家公司</small></span></button>
        </div>}
      </section>
      {g.donors.length > 0 && <section className="card"><header><b>這一屆的金主</b><small>獻金全部公開</small></header><ul className="rows inner">{g.donors.map((d, i) => <li key={i}><span>{d.name}<small>{PARTIES[d.party].name}</small></span><b>{int(d.amount)}</b></li>)}</ul></section>}
    </>
  );
}
const Favor = ({ name, note, n, off, have, onRun }: { name: string; note: string | string[]; n: number; off: boolean; have: number; onRun: () => void }) => <button className="move good" disabled={off || have < n} onClick={onRun}><span className="badge2"><b>{n}</b></span><span><b>{name}</b>{[!off && have < n ? `人情還差 ${favor(Math.ceil((n - have) * 10) / 10)} 點` : note].flat().map((t) => <small key={t}>{t}</small>)}</span></button>;
