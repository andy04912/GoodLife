// 共用小元件與圖示。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { DeptId } from '../../shared/economy.ts';
import { calm } from './effects.ts';
import { ask, type Ask } from './Modal.tsx';
import { arrow, int, pct, tone, type Tab } from './store.ts';

const PATHS: Record<DeptId | Tab, string> = {
  sales: 'M4 19h16M6 15l4-5 4 3 5-8M19 9V5h-4',
  rd: 'M9.500 3.500h5M10.500 3.500v6L5.500 18c-.600 1.200.200 2.500 1.500 2.500h10c1.300 0 2.100-1.300 1.500-2.500l-5-8.500v-6M8 15h8',
  mkt: 'M4 10v4h3l8 4.500v-13L7 10zM18 9.500a3.500 3.500 0 0 1 0 5M8 14.500l1.500 5',
  fin: 'M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17zM14.800 9c-.500-1-1.500-1.500-2.800-1.500-1.600 0-2.800.800-2.800 2.200 0 3 5.800 1.500 5.800 4.500 0 1.500-1.300 2.300-3 2.300-1.500 0-2.600-.600-3.100-1.700M12 6v12',
  hr: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3.500 19c0-3 2.300-5 5.500-5s5.500 2 5.500 5M16 5.500a3 3 0 0 1 0 5.500M17.500 14.300c1.900.700 3 2.400 3 4.700',
  talent: 'M6 4h12v16H6zM12 8.500a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM8.800 17c.300-1.700 1.500-2.700 3.200-2.700s2.900 1 3.200 2.700',
  company: 'M5 20V8l7-4 7 4v12M3 20h18M9.500 20v-5h5v5M9 10.500h1M14 10.500h1',
  expand: 'M12 20V9M8 13l4-4 4 4M4 20h16M7 5h10',
  assets: 'M4 8h16v11H4zM4 8l2.500-3.500h11L20 8M15.500 13.500h1.500',
  market: 'M4 19h16M6 15l4-5 4 3 5-8M19 9V5h-4',
  rank: 'M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3.500 4M17 6h3a3 3 0 0 1-3.500 4M12 14v3M8.500 20h7M10 17h4',
  log: 'M6 4h12v16H6zM9 8.500h6M9 12h6M9 15.500h4',
};
export const Icon = ({ name }: { name: DeptId | Tab }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>;

export const Delta = ({ x }: { x: number }) => <span className={`delta ${tone(x)}`}>{arrow(x)} {pct(Math.abs(x)).replace('+', '')}</span>;

/** 數字平滑滾動到新值。 */
export function Rolling({ value }: { value: number }) {
  const [shown, setShown] = useState(value), ref = useRef(value);
  useEffect(() => {
    const from = ref.current, t0 = performance.now();
    if (from === value) return;
    if (calm()) { ref.current = value; return setShown(value); }
    let id = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 700), v = from + (value - from) * (1 - (1 - k) ** 3);
      ref.current = v;
      setShown(v);
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [value]);
  return <>{int(shown)}</>;
}

/** 股價一次跳動夠大時閃一下底色；小波動不閃，畫面才不會一直閃。 */
export function Tick({ v }: { v: number }) {
  const last = useRef(v), n = useRef(0), up = v > last.current;
  if (last.current && Math.abs(v / last.current - 1) > 0.0025) { n.current++; }
  const color = useRef('');
  if (v !== last.current) { color.current = up ? 'rgb(255 110 90 / .55)' : 'rgb(40 200 140 / .5)'; last.current = v; }
  return <span key={n.current} className={n.current ? 'flash' : undefined} style={{ '--flash': color.current } as React.CSSProperties}>{v.toFixed(2)}</span>;
}

export const HEAT = ['寒冬', '走弱', '持平', '回溫', '熱絡'];
export const heatLevel = (z: number) => (z < -1.2 ? 0 : z < -0.4 ? 1 : z < 0.4 ? 2 : z < 1.2 ? 3 : 4);
export const HeatBar = ({ z }: { z: number }) => <span className="heat" aria-hidden="true">{HEAT.map((_, i) => <i key={i} className={i <= heatLevel(z) ? 'on' : ''} />)}</span>;

/** 不能反悔的按鈕：按下後跳出視窗，說明會發生什麼事，確定才執行。 */
export function Confirm({ children, about, onRun, disabled, className = 'cta' }: { children: ReactNode; about: Ask; onRun: () => void; disabled?: boolean; className?: string }) {
  return <button type="button" className={className} disabled={disabled} onClick={() => void ask(about).then((ok) => { if (ok) onRun(); })}>{children}</button>;
}

export const Quick = ({ onPick, last = '全部' }: { onPick: (r: number) => void; last?: string }) => <>{[0.25, 0.5, 1].map((r) => <button type="button" key={r} onClick={() => onPick(r)}>{r === 1 ? last : `${r * 100}%`}</button>)}</>;
