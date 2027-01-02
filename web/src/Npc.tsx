// NPC 顧問：月卡會員專屬的公司小助手，會根據公司狀況說不同的話。
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { StudioView } from '../../shared/api.ts'; // NpcInner still uses it
import { DOOM } from '../../shared/arena.ts';
import { set, useStore } from './store.ts';

// ─── 對話內容 ───

interface Advice { text: string; action?: () => void; label?: string }

const CHEERS = [
  '今天也辛苦了，繼續加油！',
  '公司經營得不錯呢～',
  '穩紮穩打，慢慢來就好。',
  '有什麼需要隨時問我喔！',
  '別忘了看看有沒有好人才。',
  '收成記得收，錢不嫌多！',
  '好的經營者懂得什麼時候休息。',
  '公司形象很重要，記得維護喔。',
  '想擴張的話，可以考慮加蓋。',
  '保持信心，市場總會回來的。',
];

// ─── 觸控反應 ───

const REACTIONS: { cls: string; text: string }[] = [
  { cls: 'npc-wave', text: '嗨嗨！有什麼事嗎？' },
  { cls: 'npc-bounce', text: '欸？又點我！' },
  { cls: 'npc-shake', text: '別一直戳我啦！' },
  { cls: 'npc-spin', text: '好啦好啦，我知道了！' },
  { cls: 'npc-bounce', text: '再點就要生氣囉～' },
];

// ─── 打字機效果 ───

function useTypewriter(text: string, speed = 45) {
  const [shown, setShown] = useState('');
  const idx = useRef(0);
  const current = useRef(text);
  useEffect(() => {
    if (text === current.current && idx.current >= text.length) return;
    current.current = text;
    idx.current = 0;
    setShown('');
    const tick = setInterval(() => {
      idx.current++;
      setShown(text.slice(0, idx.current));
      if (idx.current >= text.length) clearInterval(tick);
    }, speed);
    return () => clearInterval(tick);
  }, [text, speed]);
  return shown;
}

// ─── 佔位立繪：CSS 畫的卡通顧問圖示 ───

function NpcPortrait({ anim, onClick }: { anim: string; onClick: () => void }) {
  return (
    <button className={`npc-portrait ${anim}`} onClick={onClick} aria-label="NPC 顧問">
      <svg viewBox="0 0 80 120" width="80" height="120" aria-hidden="true">
        {/* 身體：深色西裝 */}
        <rect x="20" y="58" width="40" height="42" rx="6" fill="#2a3a5c" />
        {/* 領帶 */}
        <polygon points="40,62 36,80 40,84 44,80" fill="#ffc990" />
        {/* 頭 */}
        <circle cx="40" cy="36" r="18" fill="#e8c9a0" />
        {/* 頭髮 */}
        <ellipse cx="40" cy="24" rx="17" ry="10" fill="#2a3a5c" />
        {/* 眼睛 */}
        <circle cx="33" cy="36" r="2.5" fill="#1a1a2e" />
        <circle cx="47" cy="36" r="2.5" fill="#1a1a2e" />
        {/* 眼睛高光 */}
        <circle cx="34" cy="35" r="1" fill="#fff" />
        <circle cx="48" cy="35" r="1" fill="#fff" />
        {/* 微笑 */}
        <path d="M34 43 Q40 48 46 43" stroke="#1a1a2e" strokeWidth="1.5" fill="none" strokeLinecap="round" />
        {/* 襯衫領 */}
        <path d="M30 58 L40 66 L50 58" stroke="#e0e6f0" strokeWidth="2" fill="none" />
      </svg>
    </button>
  );
}

// ─── 主元件 ───

export function NpcAdvisor() {
  const isPass = useStore((x) => x.me!.passUntil > x.now);
  const s = useStore((x) => x.me!.studio);
  if (!isPass || !s) return null;
  return <NpcInner s={s} />;
}

function NpcInner({ s }: { s: StudioView }) {
  const now = useStore((x) => x.now);
  const hasMega = useStore((x) => Boolean(x.mega));
  const isPoached = useStore((x) => x.me!.mates.some((p) => p.contest));
  const fullAt = s.fullAt;

  // 決定對話
  const getAdvice = useCallback((): Advice => {
    if (s.leaving.length > 0) return { text: '有員工想走了，快去看看！', action: () => set({ tab: 'talent' }), label: '去人才' };
    if (s.treasury < 0) return { text: '公司快沒錢了...要不要去銀行看看？', action: () => set({ tab: 'bank' }), label: '去銀行' };
    if (s.warnUntil > 0) return { text: '下市警告中！快想辦法！' };
    if (hasMega) return { text: '聽說要有大事了！', action: () => set({ tab: 'market' }), label: '去看看' };
    if (now >= fullAt) return { text: '收成滿了，快來收！' };
    if (isPoached) return { text: '有人在挖我們的人！', action: () => set({ tab: 'talent' }), label: '去看看' };
    if (s.status === 'listed' && s.trust < DOOM.safe) return { text: '公司的市場信心不太好...', action: () => set({ tab: 'market' }), label: '去看看' };
    if (s.wind) return { text: '正在下市還債中，撐住！' };
    return { text: '' };
  }, [s, now, fullAt, hasMega, isPoached]);

  const [advice, setAdvice] = useState<Advice>(() => getAdvice());
  const [cheerIdx, setCheerIdx] = useState(() => Math.floor(Math.random() * CHEERS.length));
  const [tapCount, setTapCount] = useState(0);
  const [anim, setAnim] = useState('');
  const [mobileBubble, setMobileBubble] = useState(false);
  const tapTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // 更新對話
  useEffect(() => {
    setAdvice(getAdvice());
  }, [getAdvice]);

  const displayText = advice.text || CHEERS[cheerIdx % CHEERS.length]!;
  const typed = useTypewriter(displayText);

  // 點擊立繪：觸控反應（手機版同時切換氣泡顯示）
  const handleTap = () => {
    if (window.innerWidth <= 960) { setMobileBubble((v) => !v); }
    const next = tapCount % REACTIONS.length;
    const r = REACTIONS[next]!;
    setAnim(r.cls);
    setTapCount(tapCount + 1);
    const newAdvice = getAdvice();
    if (newAdvice.text) {
      setAdvice(newAdvice);
    } else {
      setCheerIdx((cheerIdx + 1) % CHEERS.length);
      setAdvice({ text: r.text });
    }
    clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => setAnim(''), 600);
  };

  // 點擊對話氣泡
  const handleBubble = () => {
    if (advice.action) advice.action();
  };

  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      if (window.innerWidth <= 960) { el.style.cssText = ''; return; }
      const dock = document.querySelector('.dock');
      if (!dock || (dock as HTMLElement).offsetHeight === 0) { el.style.cssText = ''; return; }
      const cs = getComputedStyle(document.documentElement);
      const ui = parseFloat(cs.getPropertyValue('--ui')) || 1;
      const glass = dock.querySelector('.glass:not(.pick):not(.news)') as HTMLElement | null;
      const btns = dock.querySelectorAll('button:not(.news)');
      const last = btns[btns.length - 1];
      if (!last) { el.style.cssText = ''; return; }
      const lr = last.getBoundingClientRect();
      const gr = glass ? glass.getBoundingClientRect() : lr;
      el.style.left = `${lr.right + 14}px`;
      el.style.bottom = `${window.innerHeight - gr.bottom}px`;
      const pw = parseFloat(cs.getPropertyValue('--panel')) || 470;
      const panelLeft = window.innerWidth - pw * ui - 24;
      el.style.maxWidth = `${Math.max(120, panelLeft - lr.right - 28)}px`;
    };
    let tid: ReturnType<typeof setTimeout>;
    const place = () => {
      clearTimeout(tid);
      if (window.innerWidth <= 960) { el.style.cssText = ''; return; }
      const dock = document.querySelector('.dock');
      if (!dock) { measure(); return; }
      const anims = [...dock.querySelectorAll('*')].flatMap(e => e.getAnimations());
      if (anims.some(a => a.playState !== 'finished' && a.playState !== 'idle')) {
        Promise.all(anims.map(a => a.finished.catch(() => {}))).then(measure);
        return;
      }
      measure();
    };
    const deferPlace = () => { clearTimeout(tid); tid = setTimeout(place, 100); };
    deferPlace();
    window.addEventListener('resize', deferPlace);
    const mo = new MutationObserver(deferPlace);
    mo.observe(document.querySelector('.dock') ?? document.body, { childList: true, subtree: true });
    return () => { clearTimeout(tid); window.removeEventListener('resize', deferPlace); mo.disconnect(); };
  }, []);

  return (
    <div className={`npc-advisor${mobileBubble ? ' npc-open' : ''}`} ref={box}>
      <div className={`npc-bubble${advice.action ? ' npc-clickable' : ''}`} onClick={handleBubble} role={advice.action ? 'button' : undefined} tabIndex={advice.action ? 0 : undefined}>
        <span className="npc-text">{typed}<i className="npc-cursor" /></span>
        {advice.action && advice.label && <small className="npc-go">{advice.label} ›</small>}
      </div>
      <NpcPortrait anim={anim} onClick={handleTap} />
    </div>
  );
}
