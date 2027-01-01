// 人才的詳細頁：先看他會不會走，再看他多強，最後是能對他做的事。
import { useState } from 'react';
import type { ProView, StudioView } from '../../shared/api.ts';
import { CAREER, CARES, LEAVE, fairPay, loyaltyGoal, loyaltyWord } from '../../shared/career.ts';
import { DEPTS, headcount, seats, teamWithout, type DeptId } from '../../shared/economy.ts';
import { RARITY, STAR, might, skillSum, skillText, talentById } from '../../shared/talents.ts';
import { ProBonus } from './Bonus.tsx';
import { ask, askAmount, report, tell } from './Modal.tsx';
import { Bar, Moves, Status, asMember, capText, skillNeed, letGo, stateRows, useHave } from './Pool.tsx';
import { Foot, Sheet } from './Sheet.tsx';
import { Facts2, Points } from './Table.tsx';
import { netOf } from './Talent.tsx';
import { signed } from './Why.tsx';
import { Stars } from './Emblem.tsx';
import { lapsing, openWait } from './Decide.tsx';
import { openSwap } from './Swap.tsx';
import { useTalentFace } from './portrait.ts';
import { act, goSeat, int, span, useStore, wage } from './store.ts';
import { Line } from './ui.tsx';

const list = (x: (string | false)[]) => x.filter(Boolean) as string[];

/** 戰力越高，這幾項越好。 */
const STRONG: Record<DeptId, string[]> = { sales: ['帶進的營收越多'], rd: ['全公司的營收放大越多'], mkt: ['帶進的營收越多', '公司評價越高'], fin: ['帶進的營收越多', '全公司薪水越省'], hr: ['帶進的營收越多', '請人和升級越便宜'] };
/** 三個重點數字；戰力點下去有說明。 */
function Facts({ p, c, pay, label }: { p: ProView; c: StudioView | null; pay: number; label: string }) {
  const t = talentById.get(p.talent)!, m = asMember(p), n = might(m), net = useStore((x) => (c ? netOf(c, { ...m, pay }, x.now) : null));
  const explain = () => void tell('戰力是什麼？', [...STRONG[t.dept].map((x) => ({ text: `戰力越高，${x}`, tone: 'up' as const })), ...(p.star < STAR.max ? [{ text: `升到 ${p.star + 1} 星，戰力變成 ${might({ ...m, star: p.star + 1 })}`, tone: 'up' as const }] : [])], { text: <Facts2 rows={[['一般員工', '100'], [t.name, `${n}`], ['等於', `${(n / 100).toFixed(1)} 個員工一起做`]]} /> });
  return <dl className="profacts"><div><dt>{label}</dt><dd>{wage(pay)}</dd></div>{net !== null && <div><dt>{p.mine ? '每小時帶來' : '每小時多賺'}</dt><dd>{signed(net)}</dd></div>}<button type="button" onClick={explain}><span>戰力<i>?</i></span><b>{n}</b></button></dl>;
}

/** 保護：別的公司動不了他；名額有限，要選最重要的人。 */
async function protect(p: ProView, name: string, used: number) {
  if (!p.lock && used >= CAREER.locks) return void report(`最多保護 ${CAREER.locks} 位`, true, { text: '先取消保護別人，才能換他。' });
  if (!p.lock && !await ask({ title: `保護${name}？`, yes: '保護他', text: <Facts2 rows={[['已經保護', `${used}／${CAREER.locks} 位`], ['取消', '隨時可以']]} />, lines: [{ text: '別的公司不能高薪挖角、強制收買或挑撥他', tone: 'up' }, { text: '他自己想離職時，保護沒有用', tone: 'down' }] })) return;
  if (await act('talent/lock', { id: p.id })) void report(p.lock ? `不再保護${name}了` : `${name}受到保護了`);
}

/** 自己的人才能做的事，以及現在的狀況。 */
function useCare(p: ProView, at: StudioView | null) {
  const now = useStore((x) => x.now), used = useStore((x) => x.me!.mates.filter((k) => k.lock).length), own = p.own!, { name } = talentById.get(p.talent)!, fair = at ? fairPay(at, asMember(p)) : p.fair, loyal = at ? skillSum(at.team, 'loyal') : 0, goal = at ? loyaltyGoal(p.pay, fair, at.brand, at.tired, loyal) : own.loy, fast = at ? 1 + skillSum(teamWithout(at.team, p.id), 'teach') : 1; // fast：同公司的人才讓他升星快幾倍
  const next = CAREER.xp[p.star], from = CAREER.xp[p.star - 1] ?? 0, long = Math.round(p.pay * CAREER.longFee), low = p.pay < fair * 0.97, id = { id: p.id, ...(at && { at: at.id }) };
  const save = own.quit && own.level < 2 ? own.quit : !own.quit && own.keep && own.keep > p.pay ? own.keep : 0; // 要加到多少才留得住
  const raiseTo = async (n: number) => { if (await act('talent/raise', { ...id, pay: n })) void report(`${name}加薪到每小時 ${wage(n)}`); };
  return {
    own, name, fair, goal, low, next, fast, now, long, used, save,
    stay: async () => { if (await act(own.quit ? 'talent/stay' : 'talent/raise', { id: p.id, pay: save })) void report(`${name}決定留下來`, false, { list: [{ text: `薪水 ${wage(p.pay)} → ${wage(save)}／時`, tone: 'down' }] }); },
    step: next ? (own.xp - from) / (next - from) : 1,
    why: at ? list([low && `薪水低於行情 ${wage(fair)}`, at.tired > 45 && '工作太累', at.brand < 45 && '公司形象普通', !low && at.tired <= 45 && at.brand >= 45 && '待遇不錯，會越來越忠心']) : ['在家待命'],
    toFair: () => void ask({ title: `幫${name}加到行情？`, yes: '加薪', lines: [{ text: `薪水 ${wage(p.pay)} → ${wage(fair)}／時`, tone: 'down' }, { text: `忠誠馬上 +${Math.round(Math.min(25, 50 * (fair / p.pay - 1)))}`, tone: 'up' }, { text: `忠誠之後慢慢到 ${loyaltyGoal(fair, fair, at!.brand, at!.tired, loyal)}`, tone: 'up' }] }).then((ok) => { if (ok) void raiseTo(fair); }),
    custom: async () => { const pay = p.pay, n = await askAmount({ title: `幫${name}加薪`, min: Math.ceil(pay * 10 + 1) / 10, max: Math.max(20, Math.round(pay * 5)), start: Math.max(Math.ceil(pay * 11) / 10, fair), decimal: true, yes: '加薪', quick: [['行情', fair], ['加 20%', Math.ceil(pay * 12) / 10], ['兩倍', Math.ceil(pay * 2)]], text: <Facts2 rows={[['現在', `${wage(pay)}／時`], ['行情約', `${wage(fair)}／時`]]} />, preview: (x) => x > pay && at && <Facts2 rows={[['忠誠馬上', `+${Math.round(Math.min(25, 50 * (x / pay - 1)))}`], ['之後慢慢到', `${loyaltyGoal(x, fair, at.brand, at.tired, loyal)}`]]} /> }); if (n) await raiseTo(n); },
    study: { off: !next || !at || own.studyAt > now || at.treasury < own.study, text: !next ? '已滿星' : own.studyAt > now ? `${span(own.studyAt - now)}後` : int(own.study), run: () => void ask({ title: `送${name}去進修？`, yes: `付 ${int(own.study)}`, lines: [{ text: `公司現金 −${int(own.study)}`, tone: 'down' }, { text: `少上班 ${CAREER.study.hours} 小時就能升星`, tone: 'up' }, { text: '忠誠 +4', tone: 'up' }, { text: '一天一次', tone: 'down' }] }).then(async (ok) => { if (!ok) return; const r = await act<{ up: boolean; star: number }>('talent/study', id); if (r) void report(r.result.up ? `${name}升到 ${r.result.star} 星了！` : '進修完成，離下一顆星更近了'); }) },
    renew: { off: !at || p.term - now > CAREER.longMs - 86_400_000 || own.loy < CAREER.quitAt || at.treasury < long || Boolean(p.contest), text: int(long), run: () => void ask({ title: `跟${name}續約兩週？`, yes: `付 ${int(long)}`, lines: [{ text: `公司現金 −${int(long)}（簽約獎金）`, tone: 'down' }, { text: '兩週內別人不能直接挖', tone: 'up' }, { text: '忠誠 +6', tone: 'up' }] }).then(async (ok) => { if (ok && await act('talent/renew', id)) void report('續約兩週了'); }) },
    guard: () => void protect(p, name, used),
  };
}
type Care = ReturnType<typeof useCare>;

/** 忠誠度：現在多少、會往哪裡走、為什麼，以及怎麼留住他。 */
function Loyalty({ c, p }: { c: Care; p: ProView }) {
  const { own, goal } = c, hunted = p.contest?.why === 'poach', down = goal < own.loy - 2, up = goal > own.loy + 2, risk = own.quit > 0 || hunted || goal < CAREER.openAt;
  return (
    <section className={risk ? 'loyal risk' : 'loyal'}>
      <header><span>忠誠</span><strong className={own.loy < CAREER.openAt ? 'fail' : ''}>{own.loy}</strong>{!down && !risk && <em>{loyaltyWord(own.loy)}</em>}<b className={`to ${own.quit || hunted ? 'warn' : down ? 'minus' : up ? 'plus' : ''}`}>{own.quit ? `想離職・${LEAVE.names[own.level]}` : hunted ? '有人在挖他' : down ? `↘ 會掉到 ${goal}` : up ? `↗ 會升到 ${goal}` : '穩定'}</b></header>
      <Bar v={own.loy} tone={own.loy >= 55 ? 'good' : own.loy >= CAREER.openAt ? 'mid' : 'bad'} mark={goal} />
      <Points list={[...(own.quit ? [own.why, own.level === 2 && '加多少薪水都留不住了'] : hunted ? [c.save ? '別家的條件比較好，不加薪他就會走' : '他目前比較想留下來'] : c.why), p.contest && `剩 ${span(p.contest.until - c.now)}決定`]} />
      {own.quit && own.level === 2 ? null : c.save ? <button className="cta" onClick={() => void c.stay()}>加到 {wage(c.save)} 留住他</button> : p.company && (c.low ? <div className="pair even"><button className="cta" onClick={c.toFair}>加到行情 {wage(c.fair)}</button><button className="cta ghost" onClick={() => void c.custom()}>自己決定</button></div> : <button className="cta ghost" onClick={() => void c.custom()}>再加薪</button>)}
    </section>
  );
}
const Switch = ({ on, name, onClick }: { on: boolean; name: string; onClick: () => void }) => <button type="button" role="switch" aria-checked={on} aria-label={name} className="switch" onClick={onClick}><i /></button>;

export function ProDetail({ id, close }: { id: number; close: () => void }) {
  const me = useStore((x) => x.me)!, pool = useStore((x) => x.pool), p = me.mates.find((x) => x.id === id) ?? pool.find((x) => x.id === id);
  if (!p) return <Sheet title="人才資料" close={close}><p className="says">他已經離開這座城市了。</p><Foot kind="one"><button className="cta big" onClick={close}>知道了</button></Foot></Sheet>;
  return p.own ? <Mine p={p} close={close} /> : <Other p={p} close={close} />;
}

function Head({ p }: { p: ProView }) {
  const t = talentById.get(p.talent)!, face = useTalentFace(p.talent);
  return (
    <header className={`prohead ${t.rarity}`}>
      <span className="proface">{face ? <img src={face} alt="" /> : <i>{t.name[0]}</i>}</span>
      <div><Stars n={p.star} /><p className="protags"><i className={`rar ${t.rarity}`}>{RARITY[t.rarity].name}</i><i>{DEPTS[t.dept].name}</i>{!p.mine && <Status p={p} />}</p><p className="proquote">「{t.quote}」</p></div>
    </header>
  );
}

function Mine({ p, close }: { p: ProView; close: () => void }) {
  const me = useStore((x) => x.me)!, s = me.studio, at = me.studios.find((x) => x.id === p.companyId) ?? null, c = useCare(p, at), [busy, setBusy] = useState(false), full = s ? headcount(s) >= seats(s.floors) : true;
  const run = async (path: string, done: string) => { setBusy(true); if (await act(path, { id: p.id })) { close(); void report(done); } setBusy(false); };
  return (
    <Sheet title={talentById.get(p.talent)!.name} close={close}><div className="prox">
      <Head p={p} />
      {at && <button className="whereat" onClick={() => goSeat(p.id, at.id)}><small>位置</small><b>{at.name}・{DEPTS[talentById.get(p.talent)!.dept].name}</b></button>}
      {at ? <Loyalty c={c} p={p} /> : <section className="loyal risk"><header><span>在家待命</span><b className="to warn">再 {span(p.idle - c.now)}就離開</b></header><p>沒班可上，他就會去找別的工作。</p></section>}
      <Facts p={p} c={at ?? s} pay={p.pay} label="薪水／時" />
      <p className="proskill"><b>專屬技能</b>{skillText({ id: p.talent, star: p.star })}</p>
      {skillNeed(p.talent, me) && <p className="proskill"><b>專長還沒生效</b>{skillNeed(p.talent, me)}</p>}
      {at && capText(at.team, p.talent) && <p className="proskill"><b>專長已到上限</b>{capText(at.team, p.talent)}</p>}
      <ul className="prolines">
        <Line icon="rank" name={c.next ? `升到 ${p.star + 1} 星` : '滿星'} note={<>{c.next ? `再 ${span(((c.next - c.own.xp) * 3_600_000) / c.fast)}` : '已經最強了'}<Bar v={c.step * 100} tone="good" /></>}>{c.next && <button className="chip" disabled={c.study.off} onClick={c.study.run}>進修 {c.study.text}</button>}</Line>
        <Line icon="log" name="合約" note={p.term > c.now ? <>剩 {span(p.term - c.now)}{c.own.end && <em className={lapsing(p) ? 'late' : ''}>{c.own.end.aide !== null ? `到期前秘書會花 ${int(c.own.end.aide)} 續約` : c.own.end.pay === null ? '到期可能不續約' : c.own.end.pay > p.pay ? `到期自動加到 ${wage(c.own.end.pay)} 續約` : '到期自動續約'}</em>}</> : '沒有合約，容易被挖'}><button className="chip" disabled={c.renew.off} onClick={c.renew.run}>續約 {c.renew.text}</button></Line>
        <Line icon="shield" name="保護" note={p.lock ? '別人動不了他' : `別人可以挖他（${c.used}／${CAREER.locks}）`}><Switch on={p.lock} name="保護" onClick={c.guard} /></Line>
        {at && <ProBonus p={p} at={at} />}
      </ul>
    </div>
      <Foot kind="proexit">
        <button className="chip danger" disabled={busy} onClick={() => void letGo(p).then((ok) => { if (ok) close(); })}>讓他離開</button>
        {at && <button className="chip" disabled={busy} onClick={() => void run('studio/bench', `${c.name}先回家待命`)}>請他先回家</button>}
        {s && at !== s && <button className="chip" disabled={busy || full} onClick={() => void run('studio/assign', `${c.name}到「${s.name}」上班了`)}>{full ? '座位滿了' : at ? '調來這間公司' : '請來上班'}</button>}
        <button className="cta swapbtn" disabled={busy} onClick={() => (at ? void openSwap(p) : openWait(p.id))}>{at ? '換人' : '換下別人'}</button>
      </Foot>
    </Sheet>
  );
}

/** 別人的，或還沒有公司的人才。 */
function Other({ p, close }: { p: ProView; close: () => void }) {
  const s = useStore((x) => x.me!.studio), now = useStore((x) => x.now), have = useHave(p.talent), need = useStore((x) => skillNeed(p.talent, x.me!));
  return (
    <Sheet title={talentById.get(p.talent)!.name} close={close}><div className="prox">
      <Head p={p} />
      <Facts p={p} c={s} pay={p.direct ? p.ask : Math.max(p.fair, p.min)} label={p.direct ? '他要／時' : '行情／時'} />
      <Facts2 rows={[['你已經有', have ? `${have}／${CAREER.same} 位` : null], ['專屬技能', skillText({ id: p.talent, star: p.star })], ['專長還沒生效', need], ['專長已到上限', s && capText(s.team, p.talent)], ['最在意', CARES[p.care].name], ...stateRows(p, now)]} />
    </div>
      <Foot kind="does"><Moves p={p} /></Foot>
    </Sheet>
  );
}
