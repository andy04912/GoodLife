// 走勢圖：股價、大盤與資產共用。滑鼠、觸控與左右鍵都能看各時間點。
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { clock, useStore } from './store.ts';

export type Range = '1h' | '1d' | '1w' | '1m';
export const stamp = (t: number, r: Range) => (r === '1h' || r === '1d' ? clock(t) : new Date(t).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', ...(r === '1w' ? { hour: '2-digit', hour12: false } : {}) }));

function niceTicks(lo: number, hi: number, n = 4) {
  const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(v);
  return { ticks: out, digits: Math.max(0, Math.min(2, -Math.floor(Math.log10(step) + 1e-9))) };
}
/** 時間軸：照寬度決定放幾個，平均分布，而且不重複。跨好幾天只寫日期，一兩天才寫幾點。 */
function axis(t0: number, t1: number, range: Range, width: number) {
  const days = (t1 - t0) / 86_400_000, text = (t: number) => { const d = new Date(t); return range === '1h' || days < 0.9 ? clock(t) : days < 3 ? `${d.getDate()}日 ${d.getHours()}時` : `${d.getMonth() + 1}/${d.getDate()}`; };
  const room = Math.max(...[t0, t1].map((t) => [...text(t)].reduce((n, c) => n + (c > '\u2e80' ? 14 : 8), 0))) + 22, n = Math.max(2, Math.min(4, Math.floor(width / room))), out: { t: number; text: string }[] = [];
  for (let i = 0; i < n; i++) { const t = t0 + ((t1 - t0) * i) / (n - 1), s = text(t); if (out.at(-1)?.text !== s) out.push({ t, text: s }); }
  return out;
}
const short = (v: number, digits: number) => (Math.abs(v) >= 1e8 ? `${(v / 1e8).toFixed(2)}億` : Math.abs(v) >= 1e4 ? `${Number((v / 1e4).toFixed(2))}萬` : v.toFixed(digits));

type ChartProps = Parameters<typeof Chart>[0];
/** 記事本外觀先收起來，圖太顯眼。 */
export function LineChart(p: ChartProps) {
  const note = useStore((s) => s.note), [open, setOpen] = useState(false);
  if (!note) return <Chart {...p} />;
  return <div><button className="link" onClick={() => setOpen(!open)}>{open ? '收起走勢' : '看走勢'}</button>{open && <Chart {...p} />}</div>;
}
function Chart({ pts, range, stale, mark, height = 196, format, label }: { pts: { t: number; v: number }[]; range: Range; stale?: boolean; mark?: { v: number; text: string } | null; height?: number; format: (v: number) => string; label: string }) {
  const [hover, setHover] = useState<number | null>(null), [W, setW] = useState(400), box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.max(220, e!.contentRect.width)));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);
  const H = height, R = 52, B = 24, T = 10;
  const geo = useMemo(() => {
    if (pts.length < 2) return null;
    const vs = pts.map((p) => p.v), lo0 = Math.min(...vs), hi0 = Math.max(...vs), pad = Math.max((hi0 - lo0) * 0.12, Math.abs(hi0) * 0.002, 0.01);
    const lo = lo0 - pad, hi = hi0 + pad, t0 = pts[0]!.t, t1 = pts.at(-1)!.t;
    const x = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * (W - R - 6), y = (v: number) => T + ((hi - v) / (hi - lo)) * (H - T - B);
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join('');
    return { x, y, lo, hi, line, area: `${line}V${H - B}H0z`, ...niceTicks(lo, hi) };
  }, [pts, W, H]);
  const at = hover !== null ? pts[hover] : undefined, last = pts.at(-1);
  const move = (clientX: number) => {
    if (!geo) return;
    // 介面放大時，畫面上的距離要換算回圖表自己的座標
    const r = box.current!.getBoundingClientRect(), px = (clientX - r.left) * (W / r.width);
    let best = 0;
    pts.forEach((p, i) => { if (Math.abs(geo.x(p.t) - px) < Math.abs(geo.x(pts[best]!.t) - px)) best = i; });
    setHover(best);
  };
  return (
    <div ref={box} className={stale ? 'plot stale' : 'plot'} style={{ minHeight: H }}>
      <svg width={W} height={H} tabIndex={0} role="img" aria-label={at ? `${stamp(at.t, range)}，${format(at.v)}` : `${label}，目前 ${last ? format(last.v) : '沒有資料'}，用左右鍵查看各時間點`}
        onPointerMove={(e) => move(e.clientX)} onPointerDown={(e) => move(e.clientX)} onPointerLeave={() => setHover(null)} onBlur={() => setHover(null)}
        onKeyDown={(e) => { const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (d) { e.preventDefault(); setHover(Math.min(pts.length - 1, Math.max(0, (hover ?? pts.length - 1) + d))); } }}>
        <defs><linearGradient id="wash" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffb163" stopOpacity=".34" /><stop offset="1" stopColor="#ffb163" stopOpacity="0" /></linearGradient></defs>
        {geo && last ? (
          <>
            {geo.ticks.map((v) => <g key={v}><path className="grid" d={`M0 ${geo.y(v)}H${W - R}`} /><text x={W - R + 6} y={geo.y(v) + 4}>{short(v, geo.digits)}</text></g>)}
            {axis(pts[0]!.t, last.t, range, W - R).map((k, i, a) => <text key={k.t} x={geo.x(k.t)} y={H - 6} textAnchor={i === 0 ? 'start' : i === a.length - 1 ? 'end' : 'middle'}>{k.text}</text>)}
            <path className="area" d={geo.area} /><path className="line" d={geo.line} />
            {mark && mark.v > geo.lo && mark.v < geo.hi && <g className="avg"><path d={`M0 ${geo.y(mark.v)}H${W - R}`} /><text x="4" y={geo.y(mark.v) - 5}>{mark.text}</text></g>}
            {at ? <><path className="cross" d={`M${geo.x(at.t)} ${T}V${H - B}`} /><circle className="nowdot" cx={geo.x(at.t)} cy={geo.y(at.v)} r="4.5" /></> : <circle className="nowdot" cx={geo.x(last.t)} cy={geo.y(last.v)} r="4.5" />}
          </>
        ) : <text x={W / 2} y={H / 2} textAnchor="middle">資料累積中，過一會兒再看</text>}
      </svg>
      {at && geo && <div className="tipbox" style={{ left: Math.min(W - R - 104, Math.max(0, geo.x(at.t) - 52)) }}><b>{format(at.v)}</b><span>{stamp(at.t, range)}</span></div>}
    </div>
  );
}
export const Ranges = <T extends Range>({ list, value, onPick, children }: { list: readonly (readonly [T, string])[]; value: T; onPick: (r: T) => void; children?: React.ReactNode }) => <div className="ranges">{list.map(([r, l]) => <button key={r} aria-pressed={value === r} onClick={() => onPick(r)}>{l}</button>)}{children}</div>;
