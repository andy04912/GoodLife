// 公司標誌、頭像與賺賠文字。
import { STAR } from '../../shared/talents.ts';
import type { Logo } from '../../shared/logos.ts';
import { LogoMark } from './Logo.tsx';
import { AIDES, type AideId } from '../../shared/perks.ts';
import { useAideFace, useBossFace, usePersonFace, useTalentFace } from './portrait.ts';
import { int, pct, tone } from './store.ts';

export const Emblem = ({ c, size = 42 }: { c: { logo: Logo }; size?: number }) => <LogoMark logo={c.logo} size={size} />;

const Face = ({ url, label }: { url: string | null; label: string }) => <span className="face1">{url ? <img src={url} alt="" /> : label[0]}</span>;
export const BossFace = ({ userId }: { userId: number }) => <Face url={useBossFace(userId)} label="闆" />;
export const AideFace = ({ id }: { id: AideId }) => <Face url={useAideFace(id)} label={AIDES[id].name} />;
export const PersonFace = ({ companyId, id }: { companyId: number; id: number }) => <Face url={usePersonFace(companyId, id)} label="員" />;
/** 星等：亮的是現在幾星，暗的是還能升的。人才卡、人才介紹都用這個。 */
export const Stars = ({ n }: { n: number }) => <span className="stars" aria-label={`${n} 星`}>{'★'.repeat(n)}<i>{'★'.repeat(STAR.max - n)}</i></span>;
export const TalentFace = ({ id }: { id: string }) => <Face url={useTalentFace(id)} label="才" />;

/** 已經實現的賺或賠，直接寫出多少，不讓人猜。還沒賣的用 Diff。 */
export function Gain({ v, base, plain }: { v: number; base?: number; plain?: boolean }) {
  const n = Math.round(v), t = n > 0 ? 'up' : n < 0 ? 'down' : 'flat';
  return <span className={`gain ${t}${plain ? ' plain' : ''}`}>{n > 0 ? '賺' : n < 0 ? '賠' : '持平'}{n !== 0 && <b>{int(Math.abs(n))}</b>}{base && base > 0 ? <small className={t}>{pct(v / base, 1)}</small> : null}</span>;
}

/** 帳面或總資產的變動：只寫加減多少，不說賺賠。 */
export function Diff({ v, base }: { v: number; base?: number }) {
  const n = Math.round(v), t = n > 0 ? 'up' : n < 0 ? 'down' : 'flat';
  return <span className={`gain plain ${t}`}><b>{n > 0 ? '+' : n < 0 ? '−' : ''}{int(Math.abs(n))}</b>{base && base > 0 ? <small className={t}>{pct(v / base, 1)}</small> : null}</span>;
}

/** 小走勢圖。 */
export function Spark({ data, now, w = 64, h = 26 }: { data: number[] | undefined; now?: number; w?: number; h?: number }) {
  const v = now ? [...(data ?? []), now] : (data ?? []);
  if (v.length < 2) return <svg className="spark" width={w} height={h} aria-hidden="true" />;
  const lo = Math.min(...v), hi = Math.max(...v), k = hi - lo || 1;
  const d = v.map((x, i) => `${i ? 'L' : 'M'}${((i / (v.length - 1)) * (w - 4) + 2).toFixed(1)} ${(h - 3 - ((x - lo) / k) * (h - 6)).toFixed(1)}`).join('');
  return <svg className={`spark ${tone(v.at(-1)! / v[0]! - 1)}`} width={w} height={h} aria-hidden="true"><path d={`${d}V${h}H2z`} className="fill" /><path d={d} className="stroke" /></svg>;
}
