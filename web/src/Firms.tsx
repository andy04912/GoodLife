// 多間公司：切換、開新公司、集團、賣公司，以及公司安全度與營收明細。
import type { StudioView } from '../../shared/api.ts';
import { BANK, BOOST_CAP, DEAL, GROUP, boostOf, groupPct, groupTitle } from '../../shared/arena.ts';
import { mostOf } from '../../shared/career.ts';
import { INDUSTRIES, payroll, revenue } from '../../shared/economy.ts';
import type { Logo } from '../../shared/logos.ts';
import { RARITY } from '../../shared/talents.ts';
import { LogoMark, pickLogo } from './Logo.tsx';
import { ask, openModal, report } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { Facts2 } from './Table.tsx';
import { act, goTab, int, manage, set, span, useStore } from './store.ts';
import { HEAT, heatLevel } from './ui.tsx';
import { useId, useState } from 'react';

/** 公司切換列；只有一間而且還不能開第二間時不顯示。 */
export function Switcher() {
  const me = useStore((s) => s.me)!, tab = useStore((s) => s.tab), can = me.slotFee !== null && me.studios.some((s) => s.status === 'listed');
  if (me.studios.length < 2 && !can) return null;
  return (
    <div className="firms">
      {me.studios.map((s) => <button key={s.id} aria-pressed={tab !== 'found' && me.studio?.id === s.id} onClick={() => { manage(s.id); if (tab === 'found') set({ tab: 'company' }); }}><LogoMark logo={s.logo} size={34} /><span>{s.name}</span>{(s.offer || s.trouble || s.leaving.length > 0 || s.debtUntil > 0 || s.loan.callUntil > 0 || s.warnUntil > 0 || s.wind) && <i className="dot" aria-label="需要處理" />}</button>)}
      {can && <button className="add" aria-pressed={tab === 'found'} onClick={() => set({ tab: 'found' })}><i aria-hidden="true">＋</i><span>開新公司</span></button>}
    </div>
  );
}

/** 成立集團後，每間公司大約多多少。 */
const Preview = () => { const list = useStore((s) => s.me!.studios); return <ul className="effects small">{list.map((c) => <li key={c.id} className="plus"><i aria-hidden="true">＋</i><span>{`「${c.name}」營收 +${Math.round(groupPct(c, list.filter((x) => x !== c)) * 1000) / 10}%`}</span></li>)}</ul>; };
function GroupForm({ close, start }: { close: (ok: boolean) => void; start: { name: string; logo: Logo } | null }) {
  const form = useId(), [name, setName] = useState(start?.name ?? ''), [logo, setLogo] = useState<Logo>(start?.logo ?? { i: 'crown', c: 1, s: 2 }), [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); if (await act('group/set', { name, logo })) { report(start ? '集團資料改好了' : `「${groupTitle(name.trim())}」成立！`); close(true); } setBusy(false); };
  return (
    <form id={form} className="amount" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {!start && <div className="says">旗下公司的營收互相加成<Facts2 rows={[['相關產業', '最多 +12%'], ['同產業', '+6%'], ['其他產業', '+3%'], ['規模太小的公司', '加成打折']]} /></div>}
      {!start && <Preview />}
      <button type="button" className="brand" onClick={() => void pickLogo(logo, setLogo)}><LogoMark logo={logo} size={64} /><span><b>集團標誌</b><small>圖案、顏色、外框都能換</small></span><em>設計</em></button>
      <input autoFocus aria-label="集團名稱" value={name} maxLength={8} placeholder="集團名稱，2 到 8 個字" onChange={(e) => setName(e.target.value)} />
      <Foot><button type="button" className="cta big ghost" onClick={() => close(false)}>取消</button><button form={form} className="cta big" disabled={busy || [...name.trim()].length < 2}>{start ? '儲存' : `成立（${int(GROUP.cost)}）`}</button></Foot>
    </form>
  );
}
/** 集團卡片。 */
export function GroupCard() {
  const me = useStore((s) => s.me)!;
  if (me.studios.length < 2) return null;
  const edit = () => void openModal({ title: me.group ? '集團資料' : '成立集團', tone: 'gold', body: (close) => <GroupForm close={close} start={me.group} /> });
  if (!me.group) return <button className="card groupup" onClick={edit}><LogoMark logo={{ i: 'crown', c: 1, s: 2 }} size={48} /><span><b>成立集團</b><small>{me.studios.length} 間公司組成集團，營收互相加成</small></span><em>{int(GROUP.cost)}</em></button>;
  return <button className="card groupup on" onClick={edit}><LogoMark logo={me.group.logo} size={48} /><span><b>{groupTitle(me.group.name)}</b><small>旗下 {me.studios.length} 間公司，綜效 {me.studios.map((s) => `+${Math.round((s.factors.find((f) => f.name === '集團綜效')?.pct ?? 0) * 100)}%`).join('、')}</small></span><em>編輯</em></button>;
}

/** 一句話說明公司現在安不安全，最危險的先講。 */
export function Safety({ s }: { s: StudioView }) {
  const now = useStore((x) => x.now), owed = s.loan.owed, rows: [string, string, [string, () => void] | null, [string, string][]?][] = [];
  if (s.debtUntil > now) rows.push(['danger', '公司現金是負的', ['投入現金', () => goTab('expand')], [['公司現金', int(s.treasury)], ...(s.loan.left >= BANK.min ? [['銀行還能借', int(s.loan.left)] as [string, string]] : []), ['剩', span(s.debtUntil - now)], ['沒補上', '公司倒閉']]]);
  if (s.loan.callUntil > now) rows.push(['danger', '銀行催收中', ['去還款', () => goTab('bank')], [['剩', span(s.loan.callUntil - now)], ['要還到', `${int(s.loan.safe)} 以下`]]]);
  if (s.battle) rows.push(['warn', '經營權大戰進行中，快去拉票', ['去看戰況', () => goTab('power')]]);
  if (s.fansUntil > now) rows.push(['good', '全城聲援中，沒人能打你', null, [['剩', span(s.fansUntil - now)]]]);
  if (owed > 0 && s.loan.callUntil <= now) rows.push([owed > s.loan.call * 0.8 ? 'warn' : 'good', '有貸款', ['銀行', () => goTab('bank')], [['欠款', int(owed)], ['欠到多少會被催收', int(s.loan.call)]]]);
  if (s.status === 'listed' && s.ownership < 0.5) rows.push(['warn', '別人可以挑戰經營權', null, [['你的持股', `${(s.ownership * 100).toFixed(0)}%`]]]);
  if (!rows.length && (s.wind || s.warnUntil)) return null; // 上面的自救卡片已經寫了
  if (!rows.length) rows.push(['good', s.status === 'listed' && s.trust < 99.5 ? '沒有欠債' : '安全，沒有欠債', null]);
  const [level, text, go, facts] = rows[0]!;
  return <div className={`safety ${level}`}><i aria-hidden="true">{level === 'good' ? '✓' : '!'}</i><span>{text}{rows.length > 1 && <small>還有 {rows.length - 1} 件事要注意</small>}</span>{go && <button className="chip" onClick={go[1]}>{go[0]}</button>}{facts && <Facts2 rows={facts} />}</div>;
}

/** 營收為什麼是這個數字：逐條列出。 */
export function explain(s: StudioView, morale: number, heat: number, now: number) {
  const boost = boostOf(s.factors), base = revenue(s, s.cycle / boost), pay = payroll(s), total = base * boost * morale, long = s.factors.filter((f) => !f.until && !f.skill).reduce((n, f) => n + f.pct, 0), brief = s.factors.filter((f) => f.until).reduce((n, f) => n + f.pct, 0);
  const pct = (x: number) => `${x > 0 ? '+' : '−'}${Math.round(Math.abs(x) * 1000) / 10}%`;
  void openModal({
    title: '營收怎麼來的',
    body: (close) => (
      <>
        <ul className="bill">
          <li><span>本業營收<small>員工與部門等級，{INDUSTRIES[s.industry].name}景氣{HEAT[heatLevel(heat)]}</small></span><b>{int(base)}</b></li>
          {s.factors.map((f) => <li key={f.name + (f.until ?? '')} className={f.pct > 0 ? 'up' : 'down'}><span>{`${f.name} ${pct(f.pct)}`}{f.until && <small>剩 {span(f.until - now)}</small>}</span><b>{f.pct > 0 ? '+' : '−'}{int(Math.abs(base * f.pct))}</b></li>)}
          {long > BOOST_CAP.lasting && <li className="down"><span>長期加成最多 +{BOOST_CAP.lasting * 100}%</span><b>−{int(base * (long - BOOST_CAP.lasting))}</b></li>}
          {Math.abs(brief) > BOOST_CAP.brief && <li className={brief > 0 ? 'down' : 'up'}><span>限時加成最多 ±{BOOST_CAP.brief * 100}%</span><b>{brief > 0 ? '−' : '+'}{int(base * (Math.abs(brief) - BOOST_CAP.brief))}</b></li>}
          {morale < 1 && <li className="down"><span>{`士氣低落 −${Math.round((1 - morale) * 100)}%`}</span><b>−{int(base * boost * (1 - morale))}</b></li>}
          <li className="down"><span>薪水<small>自動扣，不用另外付</small></span><b>−{int(pay)}</b></li>
          <li className="sum"><span>每小時淨賺</span><b>+{int(Math.max(0, total - pay))}</b></li>
        </ul>
        <p className="hint">限時加成只影響收成，不會影響股價。</p>
        <Foot kind="one"><button autoFocus className="cta big" onClick={() => close(true)}>看懂了</button></Foot>
      </>
    ),
  });
}

/** 賣公司：掛牌等人買，或馬上賣給創投。 */
export function SellCard({ s }: { s: StudioView }) {
  const now = useStore((x) => x.now), many = useStore((x) => x.me!.studios.length), wait = s.sale.from - now;
  if (s.status !== 'listed') return <section className="card"><header><b>賣公司</b></header><p className="hint">上市滿 7 天就能把公司賣給其他玩家或創投。</p></section>;
  const talents = s.team.length ? [{ text: `裡面的 ${s.team.length} 位人才一起賣掉`, tone: 'down' as const }, { text: '想留的人才，先請他回家', tone: 'down' as const }] : [];
  const fewer = many > 1 ? (['R', 'SR'] as const).map((k) => ({ text: `${RARITY[k].name}人才上限 ${mostOf(k, many)} → ${mostOf(k, many - 1)} 位`, tone: 'down' as const })) : [];
  const list = async () => {
    if (s.sale.on) { if (await act('deal/sell', { on: false })) report('不賣了'); return; }
    if (await ask({ title: `掛牌出售「${s.name}」？`, yes: '掛牌', text: '價格跟著市價走，不能自己喊價。', lines: [{ text: `成交時你約拿到 ${int(s.sale.price * (1 - DEAL.tax))}（已扣 5% 稅）`, tone: 'up' }, { text: '有人買下後，公司就是他的了', tone: 'down' }, ...talents, ...fewer] }) && await act('deal/sell', { on: true })) report('掛牌了，全城都看得到');
  };
  const fund = async () => { if (await ask({ title: `把「${s.name}」賣給創投？`, danger: true, yes: '賣掉', text: '立刻成交，不能反悔。', lines: [{ text: `個人現金 +${int(s.sale.price * DEAL.fund)}`, tone: 'up' }, { text: '公司之後由電腦經營', tone: 'down' }, ...talents, ...fewer, ...(many === 1 ? [{ text: '你會變成沒有公司', tone: 'down' as const }, { text: '可以免費重新開一間', tone: 'up' as const }] : [])] }) && await act('deal/fund')) { report('成交！錢已經進你的口袋'); set({ tab: 'company' }); } };
  return (
    <section className="card"><header><b>賣公司</b><small>估價 {int(s.sale.price)}</small></header>
      {wait > 0 ? <p className="hint">{span(wait)}後才能賣。</p> : <>{s.sale.on ? <p className="hint">掛牌中，任何人都能買下你的全部股份。</p> : <Facts2 rows={[['賣給玩家', `估價的 ${(1 - DEAL.tax) * 100}%，等人買`], ['賣給創投', `估價的 ${DEAL.fund * 100}%，馬上成交`]]} />}
        <div className="pair even"><button className={s.sale.on ? 'cta ghost' : 'cta'} onClick={() => void list()}>{s.sale.on ? '取消掛牌' : '掛牌出售'}<small>{int(s.sale.price * (1 - DEAL.tax))}</small></button><button className="cta ghost" onClick={() => void fund()}>賣給創投<small>{int(s.sale.price * DEAL.fund)}</small></button></div></>}
    </section>
  );
}
