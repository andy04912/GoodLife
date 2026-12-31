// 數字的明細：點公司頁的數字就打開，逐項列出由什麼組成。計算在 shared/parts.ts。
import type { ReactNode } from 'react';
import type { StudioView } from '../../shared/api.ts';
import { DOOM, TRICKS, boostOf } from '../../shared/arena.ts';
import { HOURS, brandGoal, brandParts, overtime, tiredGoal, walkRate } from '../../shared/career.ts';
import { CFG, DEPTS, INDUSTRIES, hrDiscount, marketBoost, studioRate, type DeptId } from '../../shared/economy.ts';
import { deptParts, incomeParts, isFull, limits, payParts, skillLimits, worthParts, type Limit, type Part } from '../../shared/parts.ts';
import { tint } from './jsx/paint.ts';
import { RARITY, SKILL_CAP, isPoints, skillNum, skillSum, talentById, type Member, type SkillKind } from '../../shared/talents.ts';
import { TalentFace } from './Emblem.tsx';
import { openModal } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { Facts2 } from './Table.tsx';
import { signed } from './Why.tsx';
import { get, int, set, span, useStore } from './store.ts';
import { HEAT, heatLevel } from './ui.tsx';

const pct = (x: number) => `${Math.abs(x) < 5e-4 ? '' : x < 0 ? '−' : '+'}${Math.round(Math.abs(x) * 1000) / 10}%`;
const bare = (x: number) => `${Math.round(x * 1000) / 10}%`;
const morale = (s: StudioView) => (s.moraleUntil > get().now ? CFG.payCutOutput : 1);
const show = (title: string, body: ReactNode) => void openModal({ title, body: (close) => <>{body}<Foot kind="one"><button autoFocus className="cta big" onClick={() => close(true)}>知道了</button></Foot></> });

/** 薪水少付是好事，減少的數字用有利的顏色。 */
const saved = (x: string) => tint(x, { foe: true });

/** 可以點的數字：點了打開明細。 */
export const Num = ({ label, onClick, children, className = '' }: { label: string; onClick: () => void; children: ReactNode; className?: string }) => <button className={`tapnum ${className}`} aria-label={label} onClick={onClick}>{children}</button>;

/** 一行一項：名稱、百分比、金額，三欄對齊。plain：這一項是本來就有的，不是增減，不加正負號。 */
const Row = ({ x, plain, note }: { x: Part; plain?: boolean; note?: string | undefined }) => <li className={plain ? '' : x.v < 0 ? 'down' : 'up'}><span>{x.name}{note && <small>{note}</small>}</span><em>{x.pct !== undefined && pct(x.pct)}</em><b>{plain ? int(x.v) : signed(x.v)}</b></li>;
const Head = ({ name, limit }: { name: string; limit?: Limit }) => <li className="part"><span>{name}</span>{limit && <Cap x={limit} />}</li>;
/** 加起來多少。 */
const Cap = ({ x }: { x: Limit }) => <small className="cap">{pct(x.raw)}</small>;
const Sum = ({ name, v, sign }: { name: string; v: number; sign?: boolean }) => <li className="sum"><span>{name}</span><b>{sign ? signed(v) : int(v)}</b></li>;

export function openIncome(s: StudioView) {
  const p = incomeParts(s, morale(s)), pay = payParts(s).total, now = get().now, heat = get().heat?.[s.industry] ?? 0;
  const group = (name: string, g: typeof p.long) => <><Head name={name} limit={g.limit} />{g.list.map((x) => <Row key={x.name + (x.until ?? '')} x={x} note={x.until === undefined ? undefined : `剩 ${span(x.until - now)}`} />)}{Math.abs(g.over) >= 0.5 && <Row x={{ name: `限時最多扣 ${bare(-(g.limit.low ?? 0))}`, v: g.over }} />}</>;
  show('營收明細', (
    <ul className="bill parts">
      <Head name="部門" />
      {p.base.filter((x) => x.v >= 0.5).map((x) => <Row key={x.d} plain x={{ name: DEPTS[x.d].name, v: x.v }} />)}
      {p.skill.pct > 0 && <Row x={{ name: '營收專長', ...p.skill }} />}
      {Math.abs(p.heat.v) >= 0.5 && <Row x={{ name: `${INDUSTRIES[s.industry].name}業`, ...p.heat }} note={`景氣${HEAT[heatLevel(heat)]}`} />}
      {group('長期加成', p.long)}
      {group('限時加成', p.brief)}
      {p.morale.v < 0 && <Row x={{ name: '士氣低落', ...p.morale }} />}
      <Sum name="每小時營收" v={p.total} />
      <Row x={{ name: '薪水', v: -pay }} />
      <Sum name={p.total >= pay ? '每小時淨賺' : '每小時倒賠'} v={p.total - pay} sign />
    </ul>
  ));
}

export function openPay(s: StudioView) {
  const p = payParts(s);
  show('薪水明細', (
    <ul className="bill parts">
      <Head name="一般員工" />
      {p.staff.map((x) => <Row key={x.d} plain x={{ name: `${DEPTS[x.d].name} ${x.n} 人`, v: x.v }} />)}
      {p.raised > 0 && <Row plain x={{ name: '慰留加薪', v: p.raised }} />}
      {s.team.length > 0 && <><Head name="人才" /><Row plain x={{ name: `人才 ${s.team.length} 位`, v: p.team }} /></>}
      {(p.fin.pct > 0 || p.skill.pct > 0) && <Head name="少付" />}
      {p.fin.pct > 0 && <li className="up"><span>財務部<small>最多 30%</small></span><em>{saved(pct(-p.fin.pct))}</em><b>{saved(signed(p.fin.v))}</b></li>}
      {p.skill.pct > 0 && <li className="up"><span>薪水專長<small>最多 50%</small></span><em>{saved(pct(-p.skill.pct))}</em><b>{saved(signed(p.skill.v))}</b></li>}
      {p.over.v >= 0.5 && <Row x={{ name: `合計最多 ${bare(p.over.max)}`, v: p.over.v }} />}
      <Sum name="每小時薪水" v={p.total} />
    </ul>
  ));
}

export function openWorth(s: StudioView) {
  const p = worthParts(s);
  if (p) return show('估值明細', <ul className="bill parts">{p.rows.map((x, i) => <Row key={x.name} plain={i === 0} x={x} />)}<Sum name="公司估值" v={p.total} /></ul>);
  const mine = Math.round(s.shares * s.ownership), heat = incomeParts(s, 1).heat.pct + 1, steady = studioRate(s, heat * boostOf(s.factors.filter((f) => f.lasting)));
  show('市值明細', (
    <>
      <ul className="bill parts">
        <Head name={`股價 ${s.price} × ${int(s.shares)} 股`} />
        <li><span>你的股份<small>{int(mine)} 股</small></span><em>{bare(s.ownership)}</em><b>{int(mine * s.price)}</b></li>
        <li><span>其他股東<small>{int(s.shares - mine)} 股</small></span><em>{bare(1 - s.ownership)}</em><b>{int((s.shares - mine) * s.price)}</b></li>
        <Sum name="公司市值" v={s.value} />
      </ul>
      <ul className="bill parts">
        <Head name="影響股價的" />
        <Row plain x={{ name: '每小時獲利', v: steady }} note="限時的扣分會慢慢反映" />
        {steady * 24 > CFG.peTiers[0]![0] && <Row plain x={{ name: '一天賺', v: steady * 24 }} note={`超過 ${CFG.peTiers[0]![0] / 1e4} 萬的部分會打折`} />}
        <li className="up"><span>評價加成</span><em /><b>{pct(marketBoost(s))}</b></li>
        <Row plain x={{ name: '公司現金', v: s.treasury }} />
        {s.loan.owed > 0 && <Row x={{ name: '貸款', v: -s.loan.owed }} />}
      </ul>
    </>
  ));
}

const staffing = (s: StudioView) => ({ ...s, listed: s.status === 'listed' });
const LEAST: Record<string, string> = { 大樓: '最多 10', 行銷部: '最多 14', 人才專長: `最多 ${SKILL_CAP.brand}`, 員工太累: '最多 30' };
export function openBrand(s: StudioView) {
  const goal = Math.round(brandGoal(staffing(s))), now = Math.round(s.brand);
  show('公司形象明細', (
    <>
      <ul className="bill parts">
        {brandParts(staffing(s)).map((x, i) => <li key={x.name} className={i === 0 ? '' : x.v < 0 ? 'down' : 'up'}><span>{x.name}{LEAST[x.name] && <small>{LEAST[x.name]}</small>}</span><em /><b>{i === 0 ? x.v : signed(x.v)}</b></li>)}
        <li className="part"><span>平常的水準</span><b>{goal}</b></li>
        {now !== goal && <Row x={{ name: '最近的變化', v: now - goal }} note="慢慢回到平常的水準" />}
        <li className="sum"><span>公司形象</span><b>{now}</b></li>
      </ul>
      <Facts2 rows={[['主動應徵', `平均一天 ${walkRate(s.brand).toFixed(1)} 人`], ['會加分', '好消息、形象廣告、全公司發獎金'], ['會扣分', '壞消息、被查稅、強制收買、背刺、挑撥被抓']]} />
    </>
  ));
}

export function openTired(s: StudioView) {
  const { name } = HOURS[s.hours]!, tired = tiredGoal(s), less = skillSum(s.team, 'tired'), now = Math.round(s.tired), full = HOURS[s.hours]!.boost, real = overtime(s.hours, s.tired), hurt = brandParts(staffing(s)).find((x) => x.name === '員工太累')?.v ?? 0;
  show('員工疲勞明細', (
    <>
      <ul className="bill parts">
        <Head name="每種工時最後停在" />
        {HOURS.map((h, i) => <li key={h.name}><span>{h.name}{i === s.hours && <small>現在的工時</small>}</span><em /><b>{tiredGoal({ ...s, hours: i as typeof s.hours })}</b></li>)}
        {less > 0 && <li className="up"><span>人才專長<small>上面已經算進去</small></span><em /><b>{saved(`−${skillNum('tired', less)}`)}</b></li>}
        <li className="sum"><span>現在的疲勞</span><b>{now}</b></li>
      </ul>
      <Facts2 rows={[['變化', now < tired ? `慢慢升到 ${tired}` : now > tired ? `慢慢降到 ${tired}` : '穩定'], [`「${name}」的營收`, full === 0 ? '沒有加減' : real === full ? pct(real) : `${pct(real)}（不累時 ${pct(full)}）`], ['公司形象', hurt ? signed(hurt) : '沒有扣分']]} />
    </>
  ));
}

export function openTrust(s: StudioView) {
  const { ad } = DOOM, less = skillSum(s.team, 'trust');
  show('市場信心明細', (
    <>
      <ul className="bill parts">
        <Head name="會增加" />
        <li className="up"><span>自己回升<small>每天</small></span><em /><b>+{DOOM.heal}</b></li>
        <li className="up"><span>開記者會<small>一天一次</small></span><em /><b>+{DOOM.rally}</b></li>
        <li className="up"><span>買自己的好消息<small>股價漲 1%</small></span><em /><b>+1</b></li>
        <li className="part"><span>會減少</span><small className="cap">一天最多 −{DOOM.allDay}</small></li>
        <li className="down"><span>被用小動作</span><em /><b>−{TRICKS.karen.hit}～{TRICKS.plug.hit}</b></li>
        <li className="down"><span>被買壞消息</span><em /><b>−{ad.whisper}～{ad.blitz}</b></li>
        <li className="down"><span>被查稅</span><em /><b>−{DOOM.audit}</b></li>
        <li className="down"><span>人才被挖走</span><em /><b>−{DOOM.poach}</b></li>
        <li className="down"><span>人才被挑撥</span><em /><b>−{DOOM.stir}</b></li>
        {less > 0 && <li className="up"><span>人才專長<small>每次少扣</small></span><em /><b>{saved(pct(-less))}</b></li>}
        <li className="sum"><span>現在的信心</span><b>{Math.round(s.trust)}／{DOOM.full}</b></li>
      </ul>
      <Facts2 rows={[['同一個人換手法打', `每多一種，多扣 ${bare(DOOM.combo)}`], [`低於 ${DOOM.warn}`, '收到下市警告'], [`回到 ${DOOM.safe}`, '解除警告']]} />
    </>
  ));
}

/** 行銷、財務、人資另外幫的忙：部門戰力給多少、專長給多少，各自的上限。人資的專長分成好幾種，看「人才專長」。 */
const helps = (s: StudioView, d: DeptId): [title: string, sign: '+' | '−', all: number, max: number, skill: SkillKind | null] | null => (d === 'mkt' ? ['公司評價', '+', marketBoost(s), 0.8, 'market'] : d === 'fin' ? ['全公司薪水', '−', payParts(s).fin.pct + payParts(s).skill.pct, 0.3, 'pay'] : d === 'hr' ? ['請人與升級費用', '−', hrDiscount(s), 0.3, null] : null);
/** 部門展開後的明細。 */
export function DeptParts({ s, d }: { s: StudioView; d: DeptId }) {
  const m = useStore((x) => (s.moraleUntil > x.now ? CFG.payCutOutput : 1)), p = deptParts(s, d, m), help = helps(s, d);
  if (!p.rows.length && !(help && help[2] > 0)) return null;
  const line = (name: string, v: number, max: number) => v > 0 && <li key={name}><span>{name}{max < Infinity && <small>最多 {bare(max)}</small>}</span><em /><b>{help![1] === '−' ? saved(pct(-v)) : pct(v)}</b></li>, skill = help?.[4] ? skillSum(s.team, help[4]) : 0;
  return (
    <ul className="bill parts">
      {p.rows.map((x) => <Row key={x.name} plain={!/專長|景氣|加成|士氣/.test(x.name)} x={x} />)}
      {p.rows.length > 0 && <Sum name="每小時帶進" v={p.total} />}
      {help && help[2] > 0 && <><Head name={help[0]} />{line(DEPTS[d].name, help[2] - skill, help[3])}{line('專長', skill, help[4] ? SKILL_CAP[help[4]] : 0)}</>}
    </ul>
  );
}

const SKILL: Record<SkillKind, [name: string, sign: '+' | '−']> = { revenue: ['全公司營收', '+'], pay: ['薪水', '−'], market: ['公司評價', '+'], luck: ['抉擇成功率', '+'], train: ['升級費用', '−'], hire: ['招募費用', '−'], build: ['加蓋時間', '−'], auto: ['代收多收', '+'], tired: ['員工疲勞', '−'], brand: ['公司形象', '+'], loyal: ['人才忠誠', '+'], teach: ['其他人才升星', '+'], calm: ['被挑撥的效果', '−'], trust: ['市場信心的傷害', '−'], branch: ['其他分公司帶來', '+'], group: ['集團帶來', '+'], divi: ['股票分紅', '+'], borrow: ['做空借股費', '−'] };
/** 一項加成：目前／上限，到頂才變金色。沒有上限（Infinity）或 short 只寫目前。num：數字怎麼寫。 */
export function Meter({ x, sign = '+', num = bare, short }: { x: Limit; sign?: '+' | '−'; num?: (v: number) => string; short?: boolean }) {
  const real = Math.max(x.low ?? -Infinity, Math.min(x.max, x.raw)), low = real < 0, max = low ? -(x.low ?? 0) : x.max, now = `${low || sign === '−' ? '−' : real > 0 ? '+' : ''}${num(Math.abs(real))}`;
  return <b className={`rate ${isFull(x) ? 'full' : low ? 'minus' : real > 0 ? 'plus' : ''}`}>{now}{!short && max < Infinity && <i>/{num(max)}</i>}</b>;
}
/** 營收的長期、限時加成各加起來多少；放在加分、扣分的清單下面。 */
export function Pools({ s }: { s: StudioView }) {
  const { long, brief } = limits(s.factors);
  return <ul className="meters">{([['長期', long], ['限時', brief]] as const).map(([name, x]) => <li key={name}><span>{name}</span><Meter x={x} /></li>)}</ul>;
}
/** 一位人才：小圓圈頭像，圈的顏色是稀有度，下面是他帶來多少；點了看他的資料。記事本沒有圖，改寫名字。 */
function Give({ m, v }: { m: Member; v: string }) {
  const t = talentById.get(m.id)!, label = `${t.name}（${RARITY[t.rarity].name}）${v}`;
  return <button className={`giver ${t.rarity}`} aria-label={label} title={t.name} onClick={() => { if (m.pro) set({ card: { pro: m.pro } }); }}><TalentFace id={m.id} /><span className="gname">{t.name}</span><b>{v}</b></button>;
}
/** 人才專長：每一項是誰帶來的、現在多少、還能加多少。 */
export function Skills({ s }: { s: StudioView }) {
  return (
    <div className="card skillcard"><header><b>人才專長</b></header>
      <ul className="meters">{skillLimits(s, get().me?.studios ?? [], Boolean(get().me?.group)).map((x) => { const [name, sign] = SKILL[x.kind], num = x.kind === 'auto' ? (v: number) => bare(v * 0.1) : isPoints(x.kind) ? (v: number) => skillNum(x.kind, v) : bare; return (
        <li key={x.kind}><span>{name}</span><Meter x={x} sign={sign} num={num} />
          <p>{x.from.map((g, i) => <Give key={g.m.pro ?? i} m={g.m} v={num(g.v)} />)}</p></li>
      ); })}</ul></div>
  );
}
