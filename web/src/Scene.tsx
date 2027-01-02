// 把遊戲狀態接到 3D 舞台。
import { useEffect, useRef, useState } from 'react';
import { DEPTS } from '../../shared/economy.ts';
import { defaultLogo } from '../../shared/logos.ts';
import { talentById } from '../../shared/talents.ts';
import { LOOKS } from './portrait.ts';
import type { Neighbor } from './scene/city.ts';
import { BD, BW, type FloorLabel, type OfficeState } from './scene/office.ts';
import { Stage } from './scene/stage.ts';
import { get, set, useStore } from './store.ts';

const DEMO: OfficeState = { id: 7, name: '股得人生', logo: { i: 'crown', c: 1, s: 0 }, industry: 'food', floors: 4, building: true, crown: false, staff: { sales: 9, rd: 6, mkt: 4, fin: 3, hr: 2 }, team: [] };
const FONT = "800 100px 'Chiron GoRound TC Variable'";

export function Scene() {
  const host = useRef<HTMLDivElement>(null), stage = useRef<Stage | null>(null), pins = useRef<HTMLDivElement>(null);
  const home = useRef<HTMLSpanElement>(null);
  const hudBox = useRef<DOMRect | null>(null); // 資產卡的位置，避免樓層標籤疊在下面
  const [labels, setLabels] = useState<FloorLabel[]>([]), [broken, setBroken] = useState(false);
  const map = useStore((s) => s.map), ready = useStore((s) => s.phase === 'ready');
  const low = useStore((s) => s.low), crisis = useStore((s) => s.swan !== null), version = useStore((s) => s.version), mine = useStore((s) => s.me?.studio?.id ?? 0);
  // 只有外觀相關的欄位改變時才重建大樓
  const office = useStore((s) => {
    const st = s.me?.studio;
    if (st) return JSON.stringify({ id: st.id, name: st.name, logo: st.logo, industry: st.industry, floors: st.floors, building: st.buildUntil > 0, tower: st.tower, crown: st.crown, staff: Object.fromEntries(Object.entries(st.dept).map(([k, d]) => [k, d.n])), team: st.team.map((m) => ({ d: talentById.get(m.id)!.dept, cloth: LOOKS[m.id]!.cloth })) });
    if (s.phase === 'ready') return JSON.stringify({ ...DEMO, name: s.preview?.name || '你的招牌', logo: s.preview?.logo ?? defaultLogo('', 'food', 0), industry: s.preview?.industry ?? 'food', floors: 1, building: false, staff: { sales: 1, rd: 0, mkt: 0, fin: 0, hr: 0 } });
    return JSON.stringify(DEMO);
  });

  useEffect(() => {
    let s: Stage;
    try { s = new Stage(host.current!); } catch { return setBroken(true); } // 裝置不支援 3D 時只顯示底色
    stage.current = s;
    s.onPick = (id) => set({ sheet: id, tab: 'market', tall: true, map: false });
    s.onMap = (open) => { if (get().phase === 'ready') set({ map: open }); };
    s.onFrame = (project) => {
      const el = pins.current;
      const hud = hudBox.current;
      if (home.current) { const [x, y] = project(0, s.top, 0); home.current.style.transform = `translate(${x}px, ${y - 8}px) translate(-50%, -100%)`; }
      if (el) for (const p of el.children as Iterable<HTMLElement>) { const [x, y] = project(-BW / 2 - 0.2, Number(p.dataset.y) + 1.7, BD / 2); p.style.transform = `translate(${Math.max(x - 20, p.offsetWidth + 10)}px, ${y}px) translate(-100%, -50%)`; p.style.visibility = hud && y < hud.bottom + 16 && x - 20 - p.offsetWidth < hud.right ? 'hidden' : 'visible'; }
    };
    // 讓出面板遮住的區域，大樓永遠在看得到的地方置中
    const fit = () => {
      hudBox.current = document.querySelector('.hud .purse')?.getBoundingClientRect() ?? null;
      const r = document.querySelector('.panel')?.getBoundingClientRect(), wide = innerWidth > 960;
      s.setInsets(wide ? { left: hudBox.current ? hudBox.current.right - 20 : 24, top: 40, right: r ? innerWidth - r.left : 24, bottom: 80 } : { left: 0, top: 106, right: 0, bottom: r ? Math.min(innerHeight * 0.62, innerHeight - r.top) : 0 });
    };
    const ro = new ResizeObserver(fit), watch = () => { ro.disconnect(); ro.observe(document.body); const p = document.querySelector('.panel'); if (p) ro.observe(p); fit(); };
    const mo = new MutationObserver(watch);
    mo.observe(document.querySelector('.app')!, { childList: true });
    watch();
    return () => { mo.disconnect(); ro.disconnect(); s.dispose(); stage.current = null; set({ map: false }); };
  }, []);

  useEffect(() => {
    stage.current?.setMap(map);
    if (!map) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') set({ map: false }); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [map]);

  useEffect(() => {
    let on = true;
    const o = JSON.parse(office) as OfficeState;
    void document.fonts.load(FONT, o.name).catch(() => {}).then(() => {
      if (!on || !stage.current) return;
      stage.current.setOffice(o);
      setLabels(stage.current.labels);
    });
    return () => { on = false; };
  }, [office]);

  const built = useRef('');
  useEffect(() => {
    const { companies, prices } = get();
    const size = (cap: number) => Math.min(1, Math.max(0, (Math.log10(Math.max(1, cap)) - 5.4) / 1.5));
    // 換過大樓外觀的排最近，再來是玩家的公司，都看得到
    const list: (Neighbor & { rank: number })[] = companies.filter((c) => c.id !== mine).map((c) => ({ id: c.id, name: c.name, logo: c.logo, tower: c.tower, size: c.status === 'listed' ? size(c.shares * (prices[c.id] ?? c.price)) : c.floors * 0.05, rank: (c.tower ? 2 : 0) + (c.kind === 'studio' ? 1 : 0) }));
    list.sort((a, b) => b.rank - a.rank || b.size - a.size);
    // 大樓沒有變就不用重蓋；股價小漲小跌不算
    const look = JSON.stringify(list.map((n) => [n.id, n.name, n.logo, n.tower, Math.round(n.size * 9)]));
    if (look === built.current) return;
    let on = true;
    void document.fonts.load(FONT, list.map((n) => n.name).join('')).catch(() => {}).then(() => { if (on && stage.current) { stage.current.setNeighbors(list); built.current = look; } });
    return () => { on = false; };
  }, [version, mine]);

  useEffect(() => stage.current?.setLow(low), [low]);
  useEffect(() => stage.current?.setCrisis(crisis), [crisis]);

  return (
    <>
      <div ref={host} className={broken ? 'stage3d flat' : 'stage3d'} role="img" aria-label="公司大樓的立體剖面，看得到各樓層的員工" />
      {ready && !broken && (map ? <><button className="cta big cityback" onClick={() => set({ map: false })}>{mine > 0 ? '回我的大樓' : '回來'}</button>{mine > 0 && <span ref={home} className="cityhome">我的大樓</span>}</> : <button className="citybtn" onClick={() => set({ map: true })}>看全城</button>)}
      {mine > 0 && <div ref={pins} className="pins" aria-hidden="true">{labels.map((l) => <span key={l.y} data-y={l.y}>{l.dept ? DEPTS[l.dept].name : '空樓層'}{l.n > 0 && <i>{l.n} 人</i>}{l === labels.at(-1) && <i>＋老闆</i>}</span>)}</div>}
    </>
  );
}
