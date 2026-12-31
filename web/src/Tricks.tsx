// 小動作：對別家公司用的六招，以及自己被用的時候怎麼擋。
import type { ReactNode } from 'react';
import type { CompanyDetail, Effect, StudioView } from '../../shared/api.ts';
import { TRICK, TRICKS, TRICK_IDS, blowOf, type TrickId } from '../../shared/arena.ts';
import { HOUR } from '../../shared/economy.ts';
import { TROUBLE } from '../../shared/trouble.ts';
import { fund } from './Hire.tsx';
import { ask, openModal, report, tell } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { Facts2, Points } from './Table.tsx';
import { act, int, lackOf, set, span, useStore } from './store.ts';
import { tint } from './jsx/paint.ts';
import { Move, type Icon } from './ui.tsx';

const pct = (x: number) => `${Math.round(x * 100)}%`, hours = (ms: number) => `${ms / HOUR} 小時`;
const ICON: Record<TrickId, Parameters<typeof Icon>[0]['name']> = { karen: 'talk', booze: 'cup', stars: 'star', war: 'cut', mole: 'spy', plug: 'plug' };
const bad = (text: string): Effect => ({ text, tone: 'up', foe: true }), cost = (text: string): Effect => ({ text, tone: 'down' });
/** 按鈕上的一句話，和按下去之後列出來的結果。 */
const TEXT: Record<TrickId, { note: (c: CompanyDetail) => string; lines: (c: CompanyDetail) => Effect[]; block: string; risk: string[] }> = {
  karen: { note: () => '馬上多一件麻煩事', lines: () => [bad('它馬上遇到一次公司狀況'), bad(`${hours(TROUBLE.waitMs)}內沒處理會被罰錢`)], block: '快點處理狀況', risk: ['對方知道是你'] },
  booze: { note: () => `員工疲勞 +${TRICK.tired}`, lines: () => [bad(`它的員工疲勞 +${TRICK.tired}`), bad('員工更容易想離職')], block: '調成準時下班', risk: [] },
  stars: { note: () => `公司形象 −${TRICK.brand}`, lines: () => [bad(`它的公司形象 −${TRICK.brand}`)], block: '打形象廣告', risk: ['全城都知道是你', `你的公司形象 −${TRICK.shame}`] },
  war: { note: (c) => (c.tricks!.cut ? `營收 −${pct(c.tricks!.cut)}，${hours(TRICK.warMs)}` : '搶走它的客人'), lines: (c) => [bad(`它的營收 −${pct(c.tricks!.cut)}（${hours(TRICK.warMs)}）`), cost(`「${c.tricks!.home}」營收 −${pct(TRICK.warOwn)}（${hours(TRICK.warMs)}）`), ...(c.tricks!.cut > TRICK.met ? [cost(`它跟進降價：它變 −${pct(TRICK.met)}，你變 −${pct(TRICK.metOwn)}`)] : []), cost('全城都知道是你')], block: '跟進降價', risk: [] },
  mole: { note: () => `打市場信心多 ${pct(TRICK.moleHit)}`, lines: () => [{ text: `你打掉的市場信心多 ${pct(TRICK.moleHit)}`, tone: 'up' }, { text: '看得到它的現金、收入與靠山', tone: 'up' }, { text: `待 ${hours(TRICK.moleMs)}`, tone: 'up' }, cost('被抓到：全城都知道是你'), cost(`被抓到：你的公司形象 −${TRICK.shame}`)], block: '花錢抓臥底', risk: [] },
  plug: { note: () => `停工 ${hours(TRICK.plugMs)}`, lines: () => [bad(`它停工 ${hours(TRICK.plugMs)}，沒有收入`)], block: '租發電機', risk: ['全城都知道是你', `你的公司形象 −${TRICK.shame}`] },
};
const AGAIN: TrickId[] = ['karen', 'booze', 'stars'];

/** 對別家公司用的小動作。 */
export function Tricks({ c, done }: { c: CompanyDetail; done: () => void }) {
  const now = useStore((s) => s.now), me = useStore((s) => s.me)!, t = c.tricks;
  if (!t) return null;
  const go = async (id: TrickId) => {
    const x = TRICKS[id], blow = Math.round(blowOf(c.combo, 'trick', x.hit)), price = t.list[id].cost;
    const facts: [string, ReactNode][] = [['對象', c.name], ['對方怎麼擋', TEXT[id].block], ['被抓到的機會', x.caught ? pct(x.caught) : ''], ['一天內再用一次', AGAIN.includes(id) ? `費用 ×${TRICK.again}` : '']];
    if (!await ask({ title: `${x.name}？`, danger: true, yes: `花 ${int(price)}`, text: <Facts2 rows={facts} />, lines: [...TEXT[id].lines(c), ...(x.hit ? [bad(c.wind ? `它要還的錢 +${blow}%` : `它的市場信心 −${blow}`)] : []), ...TEXT[id].risk.map((t) => cost(`被抓到：${t}`))] })) return;
    const r = await act<{ caught: boolean; effects: Effect[] }>('trick/use', { companyId: c.id, trick: id, seen: price });
    if (!r) return;
    await tell(r.result.caught ? '被抓到了！' : '得手了', r.result.effects, { tone: r.result.caught ? 'danger' : 'gold', onPick: (k) => set({ sheet: k, tab: 'market', tall: true }) });
    done();
  };
  return (
    <div className="tricks"><small>小動作（花個人現金）</small>
      {t.inside && <div className="tip"><b>臥底回報（剩 {span(t.inside.until - now)}）</b><Facts2 two rows={[['公司現金', int(t.inside.treasury)], ['每小時淨賺', int(t.inside.rate)], ['員工疲勞', Math.round(t.inside.tired)], ['公司形象', Math.round(t.inside.brand)], ['政府靠山', t.inside.shieldUntil > now ? `剩 ${span(t.inside.shieldUntil - now)}` : '沒有']]} /></div>}
      <div className="moves">{TRICK_IDS.map((id) => <Move key={id} icon={ICON[id]} name={TRICKS[id].name} note={[TEXT[id].note(c), `花 ${int(t.list[id].cost)}`]} why={!t.list[id].ok ? t.list[id].why : lackOf(me, t.list[id].cost) ? `個人現金還差 ${int(lackOf(me, t.list[id].cost))}` : undefined} tone="evil" onRun={() => void go(id)} />)}</div>
    </div>
  );
}

// ───────── 自己被用的時候 ─────────

type Kind = 'war' | 'dark' | 'moles';
function PlotBox({ firm, kind, close }: { firm: number; kind: Kind; close: () => void }) {
  const s = useStore((x) => x.me?.studios.find((k) => k.id === firm)), now = useStore((x) => x.now), p = s?.plot;
  const over = <><p className="hint">這件事已經過去了。</p><Foot><button className="cta big" onClick={close}>知道了</button></Foot></>;
  if (!s || !p?.[kind]) return over;
  const later = <button className="cta big ghost" onClick={close}>先不要</button>;
  if (kind === 'war') {
    const w = p.war!, match = async () => { if (await act('trick/match', { at: s.id })) { report('跟進降價了'); close(); } };
    return <><Facts2 rows={[['對手', w.by], ['現在', <span className="minus">你的營收 −{pct(w.cut)}</span>], ['跟進之後', <span className="minus">你的營收 −{pct(TRICK.met)}</span>], ['對手的營收', tint(`−${pct(TRICK.warOwn)} 變 −${pct(TRICK.metOwn)}`, { foe: true })], ['剩', span(w.until - now)]]} />
      <Foot>{later}<button className="cta big" disabled={w.met} onClick={() => void match()}>跟進降價<small>不用錢</small></button></Foot></>;
  }
  if (kind === 'dark') {
    const d = p.dark!, fix = async () => { const pay = await fund(s, d.fix, '租發電機'); if (pay && await act('trick/power', { ...pay, at: s.id })) { report('電來了，馬上復工'); close(); } };
    return <><Facts2 rows={[['現在', <span className="minus">停工，沒有收入</span>], ['自己來電', `${span(d.until - now)}後`], ['租發電機', '馬上復工']]} />
      <Foot>{later}<button className="cta big" onClick={() => void fix()}>租發電機<small>{int(d.fix)}</small></button></Foot></>;
  }
  const m = p.moles!, hunt = async () => {
    const pay = await fund(s, m.cost, '抓臥底'); if (!pay) return;
    const r = await act<{ found: string | null }>('trick/hunt', { ...pay, at: s.id });
    if (!r) return;
    close();
    await tell(r.result.found ? '抓到了！' : '沒抓到', r.result.found ? [{ text: `是${r.result.found}派來的`, tone: 'up' }, { text: `他的公司形象 −${TRICK.shame}`, tone: 'up', foe: true }] : [{ text: '臥底還在公司裡', tone: 'down' }], { tone: r.result.found ? 'gold' : 'danger' });
  };
  return <><Points list={[`他在的時候，市場信心會多掉 ${pct(TRICK.moleHit)}`, '對手看得到你的公司現金與收入', '沒抓到，錢不退']} /><Facts2 rows={[['可疑的人', `${m.n} 個`], ['抓到的機會', pct(TRICK.hunt)], ['自己離開', `${span(m.until - now)}後`]]} />
    <Foot>{later}<button className="cta big" onClick={() => void hunt()}>抓臥底<small>{int(m.cost)}</small></button></Foot></>;
}
const NAMES: Record<Kind, [title: string, kind: string]> = { war: ['有人削價搶客', '可以跟進降價'], dark: ['總電源被拉掉', '停工中'], moles: ['公司裡有臥底', '可以抓他'] };
/** 放進「要你決定」的清單。 */
export const plotTodos = (s: StudioView) => (['dark', 'war', 'moles'] as const).filter((k) => s.plot[k] && !(k === 'war' && (s.plot.war!.met || s.plot.war!.cut <= TRICK.met))).map((k) => ({
  key: `${k}${s.id}`, title: NAMES[k][0], kind: NAMES[k][1], left: s.plot[k]!.until, open: () => void openModal({ title: NAMES[k][0], tone: 'danger', body: (close) => <PlotBox firm={s.id} kind={k} close={() => close(false)} /> }),
}));

/** 玩法說明用的一句話。 */
export const TRICK_ABOUT: Record<TrickId, string> = {
  karen: '對方多一次公司狀況', booze: `對方員工疲勞 +${TRICK.tired}`, stars: `對方公司形象 −${TRICK.brand}`, war: `同產業才行，對方營收最多 −${pct(TRICK.warCut)}，自己 −${pct(TRICK.warOwn)}`, mole: `市場信心多打掉 ${pct(TRICK.moleHit)}，看得到內部情況`, plug: `對方停工 ${hours(TRICK.plugMs)}，一天一次`,
};
