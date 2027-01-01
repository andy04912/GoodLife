// 新手教學：光圈指著現在該按的地方，做完自動換下一步。另外有「玩法說明」。
import { TRICK_ABOUT } from './Tricks.tsx';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GUIDE, GUIDE_REWARD, type GuideStep } from '../../shared/guide.ts';
import { GANG, TRICKS, TRICK_IDS, ARENA, DEAL, DOOM, LISTED, RING } from '../../shared/arena.ts';
import { BONUS, CAREER, LEAVE, NEEDS } from '../../shared/career.ts';
import { SKILL_CAP } from '../../shared/talents.ts';
import { TROUBLE } from '../../shared/trouble.ts';
import { MEGA, CFG, FORCE, LEVER, SHORT } from '../../shared/economy.ts';
import { openBeta } from './Beta.tsx';
import { ask, openModal, tell, report } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { Facts2, Points } from './Table.tsx';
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
    title: '先開一間公司', text: (m) => <Points list={[!m.studio && !m.busts && <b>你拿到補助金 {m.capital.toLocaleString('zh-TW')}！</b>, '取個名字', '挑一個產業', '按「開張」，不用錢']} />,
    at: () => on('company', () => { const name = q('.founding input:not([type=radio])') as HTMLInputElement | null; return name && name.value.trim().length < 2 ? name : q('.founding > .cta.big'); }), go: () => set({ tab: 'company', sheet: null, tall: true }),
  },
  hire: {
    title: '請第一位員工', text: () => <Points list={['多請人，賺得更快', '公司還沒有錢，先用你的個人現金付']} />,
    at: () => on('company', () => q('[data-guide=hire]')), go: () => set({ tab: 'company', sheet: null, tall: true }),
  },
  team: {
    title: '找第一位人才', text: () => <Points list={['人才比一般員工強，還有特殊能力', '按「簽約」：馬上來上班', '點名字：看他的資料']} />,
    at: () => on('talent', () => q('[data-guide=sign]') ?? q('.poolcard')), go: () => set({ tab: 'talent', sheet: null, tall: true }),
  },
  collect: {
    title: '收成', text: (m) => (livePending({ ...get(), me: m }) < 1 ? `再 ${Math.max(1, Math.ceil(((1 - livePending({ ...get(), me: m })) / Math.max(1, m.studio?.rate ?? 1)) * 3600))} 秒就有第一筆錢` : <Points list={['公司賺的錢累積在這裡', '按「收成」：七成進公司，三成分給你', '離線也會累積']} />),
    at: () => on('company', () => q('.harvest .cta')), go: () => set({ tab: 'company', sheet: null, tall: true }),
  },
  build: {
    title: '加蓋第二層樓', text: () => <Points list={[`一層樓有 ${CFG.seatsPerFloor} 個座位`, '坐滿就不能再請人', `蓋到 ${CFG.ipoFloors} 層就能上市`]} />,
    at: () => on('expand', () => q('[data-guide=build]')), go: () => set({ tab: 'expand', sheet: null, tall: true }),
  },
  trade: {
    title: '買第一張股票', text: () => (get().sheet === null ? <Points list={['用個人現金買別人的公司', '紅色是漲，綠色是跌', '挑一家點進去']} /> : <Points list={['填要買幾股，按「買進」', '漲了賣掉：賺價差', '放著不賣：領分紅']} />),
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
    if (await ask({ title: '結束新手教學？', text: '之後可以在「設定」的「玩法說明」重看。', yes: '結束教學', no: '繼續學', lines: [{ text: `沒做完就拿不到 ${GUIDE_REWARD} 鑽`, tone: 'down' }] })) await act('guide/end');
  };
  return (
    <>
      <div ref={ring} className="ring" hidden aria-hidden="true" />
      <div ref={box} className="coach" hidden role="status"><div className="bubble">
        <small>新手教學 {at + 1}／{GUIDE.length}<span aria-hidden="true">{GUIDE.map((k, i) => <i key={k} className={i < at ? 'done' : i === at ? 'now' : ''} />)}</span></small>
        <b>{step.title}</b><section>{step.text(me)}</section>
        <div>{replay !== null ? <><button className="link" onClick={() => void quit()}>關閉</button><button className="chip" onClick={() => set({ replay: at + 1 < GUIDE.length ? at + 1 : null })}>{at + 1 < GUIDE.length ? '下一步' : '看完了'}</button></> : <><button className="link" onClick={() => void quit()}>結束教學</button><button className="link" onClick={() => setPaused(true)}>先自己逛逛</button>{id !== 'found' && <button className="link" onClick={() => void act('guide/skip', { step: id })}>略過這步</button>}</>}</div>
      </div></div>
    </>
  );
}

const graduate = (reward: number) => tell('教學完成！', [
  ...(reward ? [{ text: `鑽石 +${reward}`, tone: 'up' as const }] : []),
  { text: `蓋到 ${CFG.ipoFloors} 層樓就能上市`, tone: 'up' as const },
  { text: `上市後營收 +${LISTED.sign * 100}%`, tone: 'up' as const },
  { text: `上市滿 ${ARENA.listedMs / 3_600_000} 小時，就能買新聞、檢舉查稅、搶別人的公司`, tone: 'up' as const },
  { text: '每一兩個小時會有突發抉擇，多半是小事，偶爾有大機會', tone: 'up' as const },
  { text: '公司出狀況沒處理，會被罰錢', tone: 'down' as const },
], { tone: 'gold', text: '接下來可以朝這些目標走：' });

// ───────── 玩法說明 ─────────

const hours = (ms: number) => `${ms / 3_600_000} 小時`;
const TOPICS: [string, ReactNode][] = [
  ['錢有兩種', <><Facts2 rows={[['個人現金', '買股票、開公司、買公司'], ['公司現金', '請人、升級、加蓋']]} /><Points list={['公司現金不夠，可以用個人現金補', '投進公司的錢，不能直接拿回來']} /></>],
  ['怎麼賺得更快', <Facts2 rows={[['先請業務', '直接帶進營收'], ['人多了請研發', '放大業務的成績'], ['座位滿了', '加蓋']]} />],
  ['員工和人才', <Facts2 rows={[['員工', '付錢就請得到'], ['員工戰力', '都是 100'], ['人才', '全城都能搶'], ['人才戰力', '120 起跳'], ['一樣的人才', `最多 ${CAREER.same} 位`], ['稀有人才', `總共最多 ${CAREER.most.R} 位，每多一間公司 +${CAREER.more.R}`], ['史詩人才', `總共最多 ${CAREER.most.SR} 位，每多一間公司 +${CAREER.more.SR}`], ['加營收的專長', '加多少都算'], ['省錢的專長', `同一種最多 ${SKILL_CAP.pay * 100}%`], ['集團、分公司的專長', '你的每間公司都賺更多'], ['股票的專長', '自己的分紅、做空也有好處'], ['抉擇成功率', `專長最多 +${SKILL_CAP.luck * 100}%`], ['人才上班越久', '星等越高、越強']]} />],
  ['公司出狀況', <><Facts2 rows={[['多久一次', '平均一天三次'], ['處理時間', `${hours(TROUBLE.waitMs)}內`], ['放著不管', '罰錢，越罰越重'], ['處理方式', '花錢、自己扛、賭賭看']]} /><b>這樣比較容易出事</b><Points list={['員工太累', '公司形象太差', '公司現金放太多']} /></>],
  ['搶人才的方法', <><Facts2 rows={[['稀有，找工作中', '直接談薪水'], ['史詩、傳說', '達到條件才能開價'], ['開價後', `${hours(CAREER.huntMs)}，總分最高的得到`], ['想跳槽', '高薪挖角'], ['穩定在職', '強制收買，或先挑撥'], ['挑撥', '不限次數，被抓到公司形象會變差'], ['強制收買同一間公司', '不限次數，越買越貴'], ['高薪挖角', `老闆被搶走一位後，要等 ${hours(CAREER.victimMs)}`], ['公司形象好', '人才自己上門']]} /><b>傳說的條件</b><Points list={['公司已上市', `大樓 ${NEEDS.SSR!.floors} 層`, `公司形象 ${NEEDS.SSR!.brand}`, '員工不太累']} /></>],
  ['留住人才', <><b>忠誠度會掉</b><Points list={['薪水比行情低', '工時太長']} /><b>想離職的時候</b><Facts2 rows={[['有點想走、很想走', '加薪留得住'], ['心意已決', '留不住'], ['開著自動留人', '沒空處理時，系統幫你加薪']]} /><b>怎麼留得久</b><Facts2 rows={[[`忠誠 ${LEAVE.calm} 以上`, '不會自己想離職'], [`合約到期，忠誠 ${CAREER.renewAt} 以上`, '自動續約'], ['可能不續約的人', '到期前一天提醒你']]} /></>],
  ['發獎金', <><Facts2 rows={[['發多少', '一天薪水的 1～100%'], ['多久一次', '沒有限制，有錢就能發']]} /><b>全公司發（發滿 100%）</b><Points list={[`公司形象 +${BONUS.all.brand}`, `每位人才忠誠 +${BONUS.all.loy}`, `一般員工想離職的機率 −${BONUS.all.calm * 100}%，${BONUS.lastMs / 86_400_000} 天`]} /><b>只發給一個人（發滿 100%）</b><Points list={[`人才：忠誠 +${BONUS.one.loy}`, `一般員工：${BONUS.lastMs / 86_400_000} 天內不會想離職`, '有點想走的人會留下來', '不影響公司形象']} /></>],
  ['手勢', <Facts2 rows={[['左右滑', '切換分頁'], ['股票頁往右滑', '返回'], ['面板上緣往上拉', '展開'], ['面板上緣往下拉', '收起'], ['視窗往下拉', '關掉']]} />],
  ['收成和離線', <Facts2 rows={[['按「收成」', '錢才入帳'], ['公司', '拿七成'], ['老闆和股東', '分三成'], ['離線', '也會累積，滿了就停']]} />],
  ['股票怎麼挑', <><Facts2 rows={[['餐飲、能源', '股價變動小，配得多'], ['生技、娛樂', '股價變動大，配得少'], ['其他產業', '在中間']]} /><Points list={['想放著領：挑配得多的', '想賺價差：電腦公司忽冷忽熱，跌深了買，漲高了賣', '跌深了也可能再跌，不一定賺', '生技、娛樂比較容易倒閉', '股市頁按「分紅多」，從配最多的排起']} /></>],
  ['玩家公司的股價', <><b>不會一直自己漲</b><Facts2 rows={[['獲利有大突破', '股價一次往上跳'], ['太久沒有突破', '不定時往下跌'], ['什麼時候', '不固定，算不出來'], ['快報、黑天鵝', '照樣會影響']]} /><b>要注意</b><Points list={['把人才調走再調回來，不算突破', '股價比公司真正的價值低時，股東的分紅也會變少', '整間賣給玩家、買回股票、搶經營權，照公司真正的價值算']} /></>],
  ['做空', <><b>股價跌了賺，漲了賠</b><Facts2 rows={[['1. 做空', '借 100 股來賣，一股 50，押金 5,000'], ['2. 跌到 40 回補', '賺 1,000，拿回 6,000'], ['3. 漲到 60 回補', '賠 1,000，拿回 4,000']]} /><b>要注意</b><Points list={['最多賠光押金，不會欠錢', `押金賠到剩 ${SHORT.keep * 100}%，會自動回補`, `每天付股票金額的 ${SHORT.daily * 100}%，公司發的分紅也由你付`, '剛大漲、財務危機的股票借不到', '自己的公司不能做空']} /></>],
  ['槓桿', <><b>放一筆押金，賺賠照好幾倍算</b><Facts2 rows={[['押金 1,000，做多 100 倍', '等於買 100,000 的股票'], ['股價漲 1%', '大約賺 1,000'], ['股價跌不到 1%', '押金賠光，開始扣你的現金'], ['股價跌 5%', '大約賠 5,000']]} /><b>要注意</b><Points list={['做多、做空都可以，最高 100 倍', `最多賠到總資產的 ${LEVER.lose * 100}%，就全部強制平倉；賺沒有上限`, `全部槓桿單的股票金額，最多是總資產的 ${LEVER.book} 倍`, `股票金額超過總資產 ${LEVER.wide} 倍的，同一檔做多、做空各有名額，滿了要等別人平倉；${LEVER.wide} 倍以內沒有名額限制`, '總資產是現金、股票加上公司，不算補助金；好幾張單合起來算', '賠超過押金會扣現金，不夠就賣你的股票，最後賣你公司的股份', `公司股份賣到剩不到 ${CFG.founderFloor * 100}%，公司就由創投接手，剩下的變成一般持股`, '沒上市的公司先拿公司現金，不夠就整間賣掉；開張不到 7 天的只拿公司現金', '算總資產時，公司照現在賣得掉的價錢算', '股價一次跳太多，全部賣完還不夠才會欠債，之後的收入全部拿來還', `開倉、平倉各收股票金額的 ${LEVER.fee * 100}%，借錢的利息每小時 ${(LEVER.daily / 24) * 100}%`, '沒有分紅，也沒有投票權', '只有電腦公司的股票可以開', '同一檔可以加碼：方向和倍數要一樣，開倉價變成平均', '股價動得太快、財務危機的時候不能開', '買了哪一家的新聞，24 小時內不能對它開槓桿；手上有單，要先平倉才能買它的新聞', `內線交易：同一組人一個開槓桿、一個買新聞，${RING.ms / 86_400_000} 天內第 ${RING.times} 次就抓，不管哪一檔。這幾次賺的全部沒收，兩個人再各罰一半`, '剛有大的好消息，先不能做多；大的壞消息，先不能做空', `大事件倒數中，那一檔最高 ${LEVER.mega} 倍；預告前就開好的不受影響`]} /></>],
  ['多空力道', <><b>大家的買賣會推動電腦公司的股價</b><Facts2 rows={[['買進、做多', '推高'], ['賣出、做空', '壓低'], ['有人做多，很多人做空', '漲不上去'], ['看什麼', '金額，不看人數'], ['最多推動', `約 ${FORCE.max * 100}%`], ['散掉一半', `${FORCE.halfH} 小時`]]} /><b>要注意</b><Points list={['買越多，自己先把股價推越高，成交價越差', '平倉時會往反方向推回來，強制平倉也一樣', '玩家的公司不受影響', '個股頁看得到做多、做空各有多少錢，不寫是誰']} /></>],
  ['大事件', <><Facts2 rows={[['多久一次', '兩三個小時，時間不固定'], ['預告', `揭曉前 ${MEGA.leadMs / 60_000} 分鐘`], ['很有機率', '照預告走'], ['些微機率', `反過來，幅度 ${MEGA.flip} 倍`]]} /><Points list={['要不要賭一把，由你決定', '到「設定」可以打開通知']} /></>],
  ['黑天鵝和牛市', <><b>黑天鵝：全部股票一起跌</b><Points list={['來得很突然，看到快報時已經跌完', '之後可能反彈，也可能再跌一段', '剩下的會慢慢補回來']} /><b>牛市：全部股票一起漲</b><Points list={['會慢慢漲，什麼時候結束沒人知道', '結束的時候會跌回一段']} /><b>你的公司</b><Points list={['上市的公司，股價也會一起漲跌', '賺的錢不變', '不會因為黑天鵝被銀行催收，也不會因此下市']} /></>],
  ['數字的顏色', <Facts2 rows={[['對你有利', <b className="plus">紅色</b>], ['對你不利', <b className="minus">綠色</b>], ['股價', '漲紅跌綠'], ['其他數字', '一般顏色']]} />],
  ['上市之後', <><Facts2 rows={[['上市條件', `大樓 ${CFG.ipoFloors} 層`], ['上市滿', `${hours(ARENA.listedMs)}，可以用權謀`]]} /><b>權謀可以做的事</b><Points list={['買新聞影響股價', '檢舉查稅', '搶經營權', '別人也能這樣對你']} /></>],
  ['把對手打到倒閉', <><b>打掉市場信心的方法</b><Points list={['買壞消息', '檢舉查稅', '挑撥人才', '挖走人才', '用小動作']} /><b>怎麼打比較快</b><Facts2 rows={[['一招一直打', '一個人也打得倒'], ['搭配幾種手法', '更快'], ['找人一起打', '更快']]} /><b>倒閉的過程</b><Facts2 rows={[[`低於 ${DOOM.warn}`, '收到下市警告'], [`${hours(DOOM.warnMs)}內沒回到 ${DOOM.safe}`, '下市'], [`下市後 ${hours(DOOM.windMs)}沒還清`, '倒閉']]} /><b>打倒之後</b><Facts2 rows={[['有出力的人', `營收最多 +${DOOM.prize * 100}%（${hours(DOOM.prizeMs)}）`], ['它的人才', '大家都能搶']]} /></>],
  ['小動作', <><b>花個人現金就能用</b><Facts2 rows={TRICK_IDS.map((id) => [TRICKS[id].name, TRICK_ABOUT[id]])} /><b>自己被用的時候</b><Points list={['「公司」頁的「要你決定」會列出來', '削價大戰：可以跟進降價，不用錢', '臥底：花錢抓', '停電：租發電機']} /></>],
  ['抵制與放空報告', <><b>壓低別家公司的股價，誰出手全城都知道</b><Facts2 rows={[['揪團抵制', `每人營收 −${GANG.each * 100}%，最多 ${GANG.most} 人`], ['抵制多久', hours(GANG.ms)], ['放空報告', `先做空，股價跌約 ${GANG.first * 100}%`], ['沒回應', `${hours(GANG.waitMs)}後再跌約 ${GANG.next * 100}%`]]} /><b>自己被打的時候</b><Points list={['被抵制：發折扣券，馬上結束', '被發報告：公開帳本，一半機會拆穿', '營收被打，股價也會跟著跌']} /></>],
  ['公司被搶走怎麼辦', <><b>還是你的</b><Points list={['個人現金和其他股票', '原本公司的股份，會變成一般股票']} /><b>重新開始</b><Facts2 rows={[['手上沒有公司', '開新公司免費'], ['24 小時內', '沒人能攻擊你'], [`總資產不到 ${CFG.comeback.toLocaleString('zh-TW')}`, `補到 ${CFG.comeback.toLocaleString('zh-TW')}`], ['這筆錢多久能領一次', `${DEAL.rescueMs / 86_400_000} 天`]]} /></>],
  ['怎樣會倒閉', <><b>只掛機、沒人打你，不會倒閉。這三種才會</b><Points list={['借錢還不出來', '突發抉擇全押賭輸，負債沒補上', '被打到下市，還不出股東的錢']} /><b>市場信心變低時</b><Points list={['到「公司」頁開記者會', '買自己的好消息']} /></>],
];
export const openHelp = () => void openModal({
  title: '玩法說明', wide: true,
  body: (close) => (
    <>
      <button className="tip betatip" onClick={openBeta}>公測中，進度都會保留<em>看說明</em></button>
      <div className="topics">{TOPICS.map(([t, x], i) => <details key={t} open={i === 0}><summary>{t}</summary>{x}</details>)}</div>
      <Foot><button className="cta big ghost" onClick={() => close(true)}>關閉</button><button className="cta big" onClick={() => { close(true); if (!get().me?.studio) report('先開一間公司，教學會帶著你走'); else set({ replay: 1 }); }}>重看教學</button></Foot>
    </>
  ),
});
