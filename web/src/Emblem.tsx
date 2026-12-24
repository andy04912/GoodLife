// 公司標誌、頭像與賺賠文字。
import type { IndustryId } from '../../shared/economy.ts';
import { useBossFace, usePersonFace, useTalentFace } from './portrait.ts';
import { int, pct, tone } from './store.ts';

const HUE: Record<IndustryId, [string, string]> = {
  tech: ['#5fb4ff', '#1f5fc4'], bio: ['#5fe0a8', '#13805a'], food: ['#ffb765', '#c65a17'], show: ['#ff8ab8', '#b02a66'], ship: ['#6fdcec', '#1a7f95'], energy: ['#ffdd6b', '#b98408'], farm: ['#b4e36a', '#4f8f1c'], sport: ['#ff9583', '#c23a28'],
};
const SHAPES = ['22%', '50%', '50% 50% 22% 22%', '50% 14% 50% 14%'];
/** 每家公司固定的標誌：產業決定顏色，編號決定形狀，取名稱裡最有代表性的一個字。 */
export function Emblem({ id, name, industry, size = 42 }: { id: number; name: string; industry: IndustryId; size?: number }) {
  const [a, b] = HUE[industry], chars = [...name], char = chars[id % Math.min(2, chars.length)]!;
  return <span className="emblem" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.5, borderRadius: SHAPES[id % SHAPES.length], background: `linear-gradient(145deg, ${a}, ${b})` }}>{char}</span>;
}

const Face = ({ url, label }: { url: string | null; label: string }) => <span className="face1">{url ? <img src={url} alt="" /> : label[0]}</span>;
export const BossFace = ({ userId }: { userId: number }) => <Face url={useBossFace(userId)} label="闆" />;
export const PersonFace = ({ companyId, id }: { companyId: number; id: number }) => <Face url={usePersonFace(companyId, id)} label="員" />;
export const TalentFace = ({ id }: { id: string }) => <Face url={useTalentFace(id)} label="才" />;

/** 直接寫出賺或賠多少，不讓人猜。 */
export function Gain({ v, base, plain }: { v: number; base?: number; plain?: boolean }) {
  const n = Math.round(v), t = n > 0 ? 'up' : n < 0 ? 'down' : 'flat';
  return <span className={`gain ${t}${plain ? ' plain' : ''}`}>{n > 0 ? '賺' : n < 0 ? '賠' : '持平'}{n !== 0 && <b>{int(Math.abs(n))}</b>}{base ? <small className={t}>{pct(v / base, 1)}</small> : null}</span>;
}

/** 小走勢圖。 */
export function Spark({ data, now, w = 64, h = 26 }: { data: number[] | undefined; now?: number; w?: number; h?: number }) {
  const v = now ? [...(data ?? []), now] : (data ?? []);
  if (v.length < 2) return <svg className="spark" width={w} height={h} aria-hidden="true" />;
  const lo = Math.min(...v), hi = Math.max(...v), k = hi - lo || 1;
  const d = v.map((x, i) => `${i ? 'L' : 'M'}${((i / (v.length - 1)) * (w - 4) + 2).toFixed(1)} ${(h - 3 - ((x - lo) / k) * (h - 6)).toFixed(1)}`).join('');
  return <svg className={`spark ${tone(v.at(-1)! / v[0]! - 1)}`} width={w} height={h} aria-hidden="true"><path d={`${d}V${h}H2z`} className="fill" /><path d={d} className="stroke" /></svg>;
}
