// 共用小元件與圖示。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { DeptId } from '../../shared/economy.ts';
import { tint } from './jsx/paint.ts';
import { calm } from './effects.ts';
import { ask, type Ask } from './Modal.tsx';
import { arrow, int, pct, recall, remember, tone, type Tab } from './store.ts';

type IconName = DeptId | Tab | 'shield' | 'press' | 'gov' | 'pact' | 'fight' | 'lock' | 'gear' | 'talk' | 'cup' | 'star' | 'cut' | 'spy' | 'plug';
const PATHS: Record<IconName, string> = {
  bank: 'M4 9l8-5 8 5M5 9h14M6.5 9v8M10 9v8M14 9v8M17.5 9v8M4 19.5h16',
  found: 'M12 5v14M5 12h14',
  power: 'M5.5 16.5L4 8l4.8 3.2L12 5l3.2 6.2L20 8l-1.5 8.5zM6 20h12',
  shield: 'M12 3.5l7 2.5v5c0 5-3 8-7 9.5-4-1.5-7-4.5-7-9.500V6z',
  talk: 'M5 5h14v10H11l-4 4v-4H5zM12 7.5v3M12 12.4v.2',
  cup: 'M6 7h9v12H6zM15 10h3v6h-3M6 11h9M8 4.5v2.5M12 4v3',
  star: 'M12 4l2.400 5 5.400.700-4 3.800 1 5.500-4.800-2.700L7.200 19l1-5.500-4-3.800 5.400-.700z',
  cut: 'M4 11l7-7h8v8l-8 8zM15.500 8.400v.2M9 11.500l3.500 3.500',
  spy: 'M4 11h16M7 11l1.500-6h7L17 11M9 13.500a2.500 2.500 0 1 0 .01 0M15 13.500a2.500 2.500 0 1 0 .01 0M11.500 15.500h1',
  plug: 'M9 4v5M15 4v5M6.500 9h11v3a5.500 5.500 0 0 1-11 0zM12 17.500V21',
  press: 'M5 5h11v14H6.500A1.500 1.500 0 0 1 5 17.500zM16 9h3v8.500a1.500 1.500 0 0 1-3 0M8 8.500h5M8 12h5M8 15.500h3',
  gov: 'M12 3.500v3M6 10c0-4.500 12-4.500 12 0M4.500 10h15M7 10v6.500M12 10v6.500M17 10v6.500M4 19.500h16',
  pact: 'M9.500 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM14.500 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8z',
  fight: 'M4.500 4.500l10 10M19.500 4.500l-10 10M7 13.500l3.500 3.500M17 13.500L13.500 17M4.500 19.500l3-3M19.500 19.500l-3-3',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M5.500 11h13v9h-13z',
  gear: 'M10.2 5.6L10.5 3.2L13.5 3.2L13.8 5.6L15.3 6.3L17.1 4.7L19.3 6.9L17.7 8.7L18.4 10.2L20.8 10.5L20.8 13.5L18.4 13.8L17.7 15.3L19.3 17.1L17.1 19.3L15.3 17.7L13.8 18.4L13.5 20.8L10.5 20.8L10.2 18.4L8.7 17.7L6.9 19.3L4.7 17.1L6.3 15.3L5.6 13.8L3.2 13.5L3.2 10.5L5.6 10.2L6.3 8.7L4.7 6.9L6.9 4.7L8.7 6.3zM12 9.2a2.8 2.8 0 1 0 0 5.600 2.8 2.8 0 0 0 0-5.600z',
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
export const Icon = ({ name }: { name: IconName }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>;
/** 資料視窗裡的一列：圖示、名稱、說明，右邊放按鈕。 */
/** 一個動作按鈕；不能做時直接寫原因。 */
export function Move({ icon, name, note, why, onRun, tone }: { icon: Parameters<typeof Icon>[0]['name']; name: string; note: string | string[]; why?: string | string[]; onRun: () => void; tone?: string }) {
  return <button className={`move ${tone ?? ''}`} disabled={Boolean(why)} onClick={onRun}><span className="badge2"><Icon name={icon} /></span><span><b>{name}</b>{[why ?? note].flat().map((t) => <small key={t}>{tint(t, { foe: tone === 'evil' })}</small>)}</span></button>;
}
export const Line = ({ icon, name, note, children }: { icon: Parameters<typeof Icon>[0]['name']; name: string; note: ReactNode; children: ReactNode }) => <li><span className="lineicon"><Icon name={icon} /></span><span><b>{name}</b><small>{note}</small></span>{children}</li>;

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

/** 電腦、手機都能收合的清單：平常收成一行，寫著總數；會記住上次是開還是關。 */
export function Drawer({ id, name, now, children }: { id: string; name: string; now: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(() => recall(`open:${id}`) === '1');
  return <div className={open ? 'drawer open' : 'drawer'}><button className="drawerhead" aria-expanded={open} onClick={() => { remember(`open:${id}`, open ? '0' : '1'); setOpen(!open); }}><b>{name}</b><span>{now}</span></button>{open && children}</div>;
}
/** 不是天天要動的設定：手機收成一行，寫著現在是多少，點了才展開；電腦直接看到整張卡片。 */
export function Fold({ name, now, open, flip, children }: { name: string; now?: string; open: boolean; flip: () => void; children: ReactNode }) {
  return <div className={open ? 'fold open' : 'fold'}><button className="foldhead" aria-expanded={open} onClick={flip}><b>{name}</b>{now && <span>{now}</span>}</button>{children}</div>;
}
