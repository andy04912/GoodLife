// 公司標誌與挑選標誌的視窗。
import { useId, useState } from 'react';
import { LOGO_COLORS, LOGO_ICONS, LOGO_SHAPES, type Logo } from '../../shared/logos.ts';
import { openModal } from './Modal.tsx';
import { Foot } from './Sheet.tsx';

export function LogoMark({ logo, size = 42 }: { logo: Logo; size?: number }) {
  const id = useId(), [a, b] = LOGO_COLORS[logo.c]!, shape = LOGO_SHAPES[logo.s]![1], icon = LOGO_ICONS[logo.i]![1], y = logo.s === 2 ? 18 : 21;
  return (
    <svg className="logo" viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}a`} x1="0" y1="0" x2="1" y2="1"><stop stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff" stopOpacity=".42" /><stop offset=".5" stopColor="#fff" stopOpacity="0" /></linearGradient>
      </defs>
      <path d={shape} fill={`url(#${id}a)`} /><path d={shape} fill={`url(#${id}b)`} />
      <path d={icon} fill="#000" opacity=".2" transform={`translate(21 ${y + 3}) scale(.227)`} /><path d={icon} fill="#fff" transform={`translate(21 ${y}) scale(.227)`} />
    </svg>
  );
}

function Picker({ start, onDone, close }: { start: Logo; onDone: (l: Logo) => void; close: (ok: boolean) => void }) {
  const [l, setL] = useState(start);
  return (
    <div className="picker">
      <div className="preview"><LogoMark key={`${l.i}${l.c}${l.s}`} logo={l} size={116} /></div>
      <div className="colors" role="group" aria-label="顏色">{LOGO_COLORS.map(([a, b], c) => <button key={c} aria-label={`顏色 ${c + 1}`} aria-pressed={l.c === c} style={{ background: `linear-gradient(135deg, ${a}, ${b})` }} onClick={() => setL({ ...l, c })} />)}</div>
      <div className="shapes" role="group" aria-label="外框">{LOGO_SHAPES.map(([name], s) => <button key={s} aria-label={name} aria-pressed={l.s === s} onClick={() => setL({ ...l, s })}><LogoMark logo={{ ...l, s }} size={42} /></button>)}</div>
      <div className="icons" role="group" aria-label="圖案">{Object.entries(LOGO_ICONS).map(([i, [name, d]]) => <button key={i} aria-label={name} title={name} aria-pressed={l.i === i} onClick={() => setL({ ...l, i })}><svg viewBox="0 0 256 256" aria-hidden="true"><path d={d} fill="currentColor" /></svg></button>)}</div>
      <Foot><button className="cta big ghost" onClick={() => close(false)}>取消</button><button className="cta big" onClick={() => { onDone(l); close(true); }}>就用這個</button></Foot>
    </div>
  );
}
export const pickLogo = (start: Logo, onDone: (l: Logo) => void) => openModal({ title: '設計公司標誌', wide: true, body: (close) => <Picker start={start} onDone={onDone} close={close} /> });
