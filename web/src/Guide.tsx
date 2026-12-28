// 新手教學：光圈指著現在該按的地方，做完自動換下一步。另外有「玩法說明」。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GUIDE, GUIDE_REWARD, type GuideStep } from '../../shared/guide.ts';
import { ARENA, DOOM, LISTED } from '../../shared/arena.ts';
import { CAREER, NEEDS } from '../../shared/career.ts';
import { TROUBLE } from '../../shared/trouble.ts';
import { MEGA, CFG } from '../../shared/economy.ts';
import { BETA } from '../../shared/beta.ts';
import { canNote, setNote } from './skin.ts';
import { openBeta } from './Beta.tsx';
import { ask, openModal, tell, report } from './Modal.tsx';
import { act, get, inCompany, livePending, set, useStore, type Me, type Tab } from './store.ts';

const q = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.getClientRects().length > 0) ?? null;
const NAV: Tab[] = ['company', 'talent', 'market'];
const nav = (t: Tab) => q(`.panel nav button:nth-child(${NAV.indexOf(t) + 1})`);
const sub = (n: number) => q(`.panel .seg button:nth-child(${n})`);
/** 先確認在對的分頁；不在就指向分頁按鈕。 */
const on = (t: Tab, then: () => HTMLElement | null) => { const s = get(); return s.sheet === null && s.tab === t ? then() : inCompany(t) && s.sheet === null && inCompany(s.tab) && s.tab !== 'found' ? sub(t === 'company' ? 1 : 2) : nav(inCompany(t) ? 'company' : t); };

interface Step { title: string; text: (m: Me) => ReactNode; at: () => HTMLElement | null; go: () => void }
const STEPS: Record<GuideStep, Step> = {
  found: {
    title: '先開一間公司', text: (m) => <>{m.aid > 0 && !m.studio && !m.busts && <><b>你拿到晚加入補助 {m.aid.toLocaleString('zh-TW')}！</b><br /></>}取個名字，挑一個喜歡的產業，再按「開張」。開公司免費，之後放著也會自己賺錢。</>,
    at: () => on('company', () => { const name = q('.founding input:not([type=radio])') as HTMLInputElement | null; return name && name.value.trim().length < 2 ? name : q('.founding > .cta.big'); }), go: () => set({ tab: 'company', sheet: null, tall: true }),
  },
  hire: {
    title: '請第一位員工', text: () => '公司現在只有你和一名員工。多請人就賺得更快。公司還沒有資金，會先用你的個人現金付。',
    at: () => on('company', () => q('[data-guide=hire]')), go: () => set({ tab: 'company', sheet: null, tall: true }),
  },
  team: {
    title: '找第一位人才', text: () => '人才比一般員工強很多，還有特殊能力。按「簽約」他就來上班；想先看資料，點他的名字。',
    at: () => on('talent', () => q('[data-guide=sign]') ?? q('.poolcard')), go: () => set({ tab: 'talent', sheet: null, tall: true }),
  },
  collect: {
    title: '收成', text: (m) => (livePending({ ...get(), me: m }) < 1 ? `公司賺的錢會累積在這裡，再 ${Math.max(1, Math.ceil(((1 - livePending({ ...get(), me: m })) / Math.max(1, m.studio?.rate ?? 1)) * 3600))} 秒就有第一筆。` : '公司賺的錢累積在這裡。按「收成」，七成進公司現金，三成分給你。離線也會繼續累積，記得回來收。'),
    at: () => on('company', () => q('.harvest .cta')), go: () => set({ tab: 'company', sheet: null, tall: true }),
  },
  build: {
    title: '加蓋第二層樓', text: () => `一層樓有 ${CFG.seatsPerFloor} 個座位，坐滿就不能再請人。蓋到 ${CFG.ipoFloors} 層，公司就能上市。`,
    at: () => on('expand', () => q('[data-guide=build]')), go: () => set({ tab: 'expand', sheet: null, tall: true }),
  },
  trade: {
    title: '買第一張股票', text: () => (get().sheet === null ? '你的個人現金可以買別人的公司。挑一家點進去，紅色是漲、綠色是跌。' : '填要買幾股，再按「買進」。漲了賣掉就賺價差，放著也會分紅。'),
    at: () => (get().sheet === null ? on('market', () => q('.stocks button')) : q('.trade')), go: () => set({ tab: 'market', sheet: null, tall: true }),
  },
};

/** 把說明泡泡擺在目標旁邊：左邊有空間就放左邊，不然放上面或下面。 */
function place(box: HTMLElement, t: DOMRect, edge: number) { // edge：面板的左緣，泡泡不要蓋住面板
  const w = box.offsetWidth, h = box.offsetHeight, gap = 20, W = innerWidth, H = innerHeight, notch = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--notch')) || 0, clamp = (x: number, max: number, min = 12) => Math.max(min, Math.min(x, max - 12));
  const side = edge - gap - w >= 12 ? 'left' : t.top - gap - h >= 12 + notch ? 'above' : 'below';
  const x = side === 'left' ? edge - gap - w : clamp(t.left + t.width / 2 - w / 2, W - w), y = side === 'left' ? clamp(t.top + t.height / 2 - h / 2, H - h) : side === 'above' ? t.top - gap - h : clamp(t.bottom + gap, H - h, 12 + notch);
  box.dataset.side = side;
  box.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  box.style.setProperty('--tip', `${Math.round(side === 'left' ? t.top + t.height / 2 - y : t.left + t.width / 2 - x)}px`);
}

/** 目標要在面板看得到的範圍裡，被收成列蓋住也不行。 */
function reveal(el: HTMLElement) {
  const body = el.closest('.body');
  if (!body) return;
  const r = el.getBoundingClientRect(), b = body.getBoundingClientRect(), foot = el.closest('.harvest') ? 0 : q('.panel .harvest')?.getBoundingClientRect(), bottom = foot && foot.top > b.top + b.height / 2 ? foot.top : b.bottom;
  if (r.top < b.top || r.bottom > bottom) el.scrollIntoView({ block: 'center' });
}

export function Coach() {
  const me = useStore((s) => s.me), replay = useStore((s) => s.replay), [paused, setPaused] = useState(false), ring = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null);
  useStore((s) => (s.me?.guide || s.replay !== null ? `${s.tab}${s.sheet}${livePending(s) < 1 ? s.now : ''}` : '')); // 說明文字會跟著畫面換
  const done = me?.guide ?? null, id = replay !== null ? GUIDE[replay]! : done ? GUIDE.find((k) => !done.includes(k)) ?? null : null, over = done !== null && done.length === GUIDE.length && replay === null, step = id && STEPS[id];
  const ending = useRef(false);
  useEffect(() => {
    if (!over || ending.current) return;
    ending.current = true;
    void act<{ reward: number }>('guide/end').then((r) => { if (r) void graduate(r.result.reward); ending.current = false; });
  }, [over]);
  useEffect(() => {
    if (!step || paused) return;
    if (replay !== null) step.go();
    let last: HTMLElement | null = null;
    const follow = () => {
      const a = ring.current, b = box.current;
      if (!a || !b) return;
      const t = document.querySelector('dialog[open], .away, .reveal') ? null : step.at(), hide = !t; // 視窗打開時先讓開，視窗自己會說明
      a.hidden = b.hidden = hide;
      if (hide) { last = null; return; }
      if (t !== last) { reveal(t); last = t; }
      const r = t.getBoundingClientRect(), pad = 7;
      a.style.transform = `translate(${r.left - pad}px, ${r.top - pad}px)`; a.style.width = `${r.width + pad * 2}px`; a.style.height = `${r.height + pad * 2}px`;
      place(b, r, t.closest('.panel')?.getBoundingClientRect().left ?? r.left);
    };
    const first = setTimeout(follow, 60), t = setInterval(follow, 120);
    addEventListener('resize', follow);
    return () => { clearTimeout(first); clearInterval(t); removeEventListener('resize', follow); };
  }, [id, paused, replay]);
  if (!me || !step || !id) return null;
  const at = GUIDE.indexOf(id);
  if (paused) return <button className="coachpill" onClick={() => setPaused(false)}>繼續教學 {at + 1}／{GUIDE.length}</button>;
  const quit = async () => {
    if (replay !== null) return set({ replay: null });
    if (await ask({ title: '結束新手教學？', text: '之後隨時可以按左上角的「？」重看。', yes: '結束教學', no: '繼續學', lines: [{ text: `沒做完就拿不到 ${GUIDE_REWARD} 鑽`, tone: 'down' }] })) await act('guide/end');
  };
  return (
    <>
      <div ref={ring} className="ring" hidden aria-hidden="true" />
      <div ref={box} className="coach" hidden role="status"><div className="bubble">
        <small>新手教學 {at + 1}／{GUIDE.length}<span aria-hidden="true">{GUIDE.map((k, i) => <i key={k} className={i < at ? 'done' : i === at ? 'now' : ''} />)}</span></small>
        <b>{step.title}</b><p>{step.text(me)}</p>
        <div>{replay !== null ? <><button className="link" onClick={() => void quit()}>關閉</button><button className="chip" onClick={() => set({ replay: at + 1 < GUIDE.length ? at + 1 : null })}>{at + 1 < GUIDE.length ? '下一步' : '看完了'}</button></> : <><button className="link" onClick={() => void quit()}>結束教學</button><button className="link" onClick={() => setPaused(true)}>先自己逛逛</button>{id !== 'found' && <button className="link" onClick={() => void act('guide/skip', { step: id })}>略過這步</button>}</>}</div>
      </div></div>
    </>
  );
}

const graduate = (reward: number) => tell('教學完成！', [
  ...(reward ? [{ text: `鑽石 +${reward}`, tone: 'up' as const }] : []),
  { text: `蓋到 ${CFG.ipoFloors} 層樓就能上市，營收 +${LISTED.sign * 100}%`, tone: 'up' as const },
  { text: `上市滿 ${ARENA.listedMs / 3_600_000} 小時，就能買新聞、檢舉查稅、搶別人的公司`, tone: 'up' as const },
  { text: '每幾個小時會有突發抉擇，賭贏賺很多', tone: 'up' as const },
  { text: '公司偶爾會出狀況，記得回來處理，不然會被罰錢', tone: 'down' as const },
], { tone: 'gold', text: '接下來可以朝這些目標走：' });

// ───────── 玩法說明 ─────────

const TOPICS: [string, ReactNode][] = [
  ['錢有兩種', <><b>個人現金</b>是你自己的，用來買股票、開公司、買公司。<b>公司現金</b>用來請人、升級部門、加蓋。公司現金不夠時，可以用個人現金補；投進公司的錢不能直接拿回來。</>],
  ['怎麼賺得更快', <>先請<b>業務</b>，業務直接帶進營收。人多了再請<b>研發</b>，放大全部業務的成績。座位滿了就<b>加蓋</b>。每顆按鈕上都有寫每小時能多賺多少。</>],
  ['員工和人才', <><b>員工</b>付錢就請得到，每個人戰力都是 100。<b>人才</b>是城市裡的人，每一位在哪家公司、有沒有在找工作，都看得到。戰力從 120 起跳，上班越久星等越高、越強。</>],
  ['公司出狀況', <>公司平均一天會出兩次狀況，要在 {TROUBLE.waitMs / 3_600_000} 小時內處理。放著不管會被罰錢，連續不管越罰越重。可以花錢解決、自己扛，或賭賭看。員工太累、形象太差、公司現金放太多，都比較容易出事。</>],
  ['搶人才的方法', <><b>找工作中</b>的稀有人才直接談薪水；史詩和傳說會挑公司，達到條件才能開價。傳說要求<b>上市、大樓 {NEEDS.SSR!.floors} 層、公司形象 {NEEDS.SSR!.brand}、員工不太累</b>，薪水和簽約金也貴很多。開價後 {CAREER.huntMs / 3_600_000} 小時，他去總分最高的公司。<b>想跳槽</b>的可以高薪挖角。<b>穩定在職</b>的只能強制收買，或先挑撥。公司形象好，人才會自己上門。</>],
  ['留住人才', <>薪水比行情低、工時太長，忠誠度就會掉，低到一個程度會<b>提離職</b>；工時正常，也偶爾有人因為個人因素想走。<b>有點想走、很想走</b>的加薪留得住，<b>心意已決</b>的留不住。員工越累、公司形象越差，越容易一去不回。開著自動留人時，你沒空處理，系統會幫你加薪。</>],
  ['手勢', <><b>左右滑</b>切換分頁；在股票頁<b>往右滑</b>返回。面板上緣<b>往上拉</b>展開、<b>往下拉</b>收起。視窗<b>往下拉</b>就關掉。</>],
  ['收成和離線', <>公司賺的錢會先累積，按<b>收成</b>才入帳：七成進公司，三成分給老闆和股東。離線也會累積，但有時數上限，滿了就停。</>],
  ['股票怎麼挑', <>每檔都寫著<b>每天配多少 %</b>。餐飲、能源股價變動小、配得多，買了放著領。生技、娛樂股價變動大、配得少，也比較容易倒閉，靠低買高賣賺。其他產業在中間。股市頁按<b>分紅多</b>就會從配最多的排起。</>],
  ['大事件', <>每隔兩三個小時就有一次，時間不固定。揭曉前 {MEGA.leadMs / 60_000} 分鐘，跑馬燈會預告是哪一檔、會漲還是會跌，<b>要不要賭一把</b>由你決定：很有機率照預告走，些微機率反過來，而且幅度是 {MEGA.flip} 倍。到<b>紀錄</b>頁最下面打開<b>大事件通知</b>，沒開遊戲也收得到。</>],
  ['數字的顏色', <><b className="plus">紅色</b>對你有利：賺到、省到、變好。<b className="minus">綠色</b>對你不利：付出、賠錢、變差、分數不及格。股價照台股，漲紅跌綠。其他數字是一般顏色。</>],
  ['上市之後', <>公司蓋到 {CFG.ipoFloors} 層就能上市，別人可以買你的股票。上市滿 {ARENA.listedMs / 3_600_000} 小時，就能用<b>權謀</b>：買新聞影響股價、檢舉查稅、搶經營權；別人也能這樣對你。</>],
  ['把對手打到倒閉', <>壞消息、查稅、挑撥、挖走人才，都會打掉對手的<b>市場信心</b>。一個人<b>一招一直打</b>也打得倒，<b>搭配幾種手法</b>或找人一起打更快。低於 {DOOM.warn} 會收到<b>下市警告</b>，{DOOM.warnMs / 3_600_000} 小時內沒回到 {DOOM.safe} 就<b>下市</b>。下市後 {DOOM.windMs / 3_600_000} 小時內還不出股東的錢，就<b>倒閉</b>。有出力的人營收最多 +{DOOM.prize * 100}%，{DOOM.prizeMs / 3_600_000} 小時，它的人才大家都能搶。</>],
  ['怎樣會倒閉', <>沒人打你，只掛機<b>不會</b>倒閉，但狀況沒處理會一直被罰錢。會倒的情況有三種：借錢還不出來；突發抉擇全押賭輸，公司現金變負數又沒補上；上市後被打到下市，又還不出股東的錢。市場信心變低時，到<b>公司</b>頁開記者會，或買自己的好消息。</>],
];
export const openHelp = () => void openModal({
  title: '玩法說明', wide: true,
  body: (close) => (
    <>
      {BETA.on && <button className="tip betatip" onClick={openBeta}>刪檔封測中，結束後會清空<em>看說明</em></button>}
      {canNote() && <button className="tip betatip" onClick={() => { const on = !get().note; close(true); setNote(on); if (on) void tell('已經換成記事本', [{ text: '按 Esc：馬上變成會議紀錄', tone: 'up' }, { text: '再按 Esc：回到剛剛的畫面', tone: 'up' }, { text: '按 F11：全螢幕，看不到網址', tone: 'up' }, { text: '上方「檢視」：換深色或淺色', tone: 'up' }]); }}>{get().note ? '現在是記事本外觀' : '上班不方便？換成記事本外觀'}<em>{get().note ? '換回原本的' : '換外觀'}</em></button>}
      <div className="topics">{TOPICS.map(([t, x], i) => <details key={t} open={i === 0}><summary>{t}</summary><p>{x}</p></details>)}</div>
      <div className="acts"><button className="cta big ghost" onClick={() => close(true)}>關閉</button><button className="cta big" onClick={() => { close(true); if (!get().me?.studio) report('先開一間公司，教學會帶著你走'); else set({ replay: 1 }); }}>重看教學</button></div>
    </>
  ),
});
