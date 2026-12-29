// 公司狀況：會罰錢的麻煩事。文字、處理方式與罰款都在這裡；金額以「每小時淨賺」為單位。
import type { Effect, TroubleView } from '../shared/api.ts';
import { HOUR, headcount, power, type IndustryId } from '../shared/economy.ts';
import { TROUBLE } from '../shared/trouble.ts';
import { fame } from './career.ts';
import { onPrice, onSales } from './impact.ts';
import { need, type Company, type Game } from './game.ts';

/** 金額以外的後果。boost：營收變化 [比例, 小時]。 */
interface Hurt { boost?: [number, number]; brand?: number; tired?: number }
/** 一種處理方式。pay：花幾小時的淨賺；odds：看機率，沒成功就罰錢。 */
interface Way extends Hurt { label: string; done: string; pay?: number; odds?: { chance: (c: Company) => number; why: string; lose: string } }
export interface Trouble { title: string; text: string; tip: string; only?: IndustryId; weight: (c: Company) => number; ways: Way[]; late: string; hurt: Hurt }

const pay = (hours: number, label: string, done: string, x: Hurt = {}): Way => ({ label, done, pay: hours, ...x });
const work = (label: string, done: string, x: Hurt): Way => ({ label, done, ...x });
const bet = (label: string, chance: (c: Company) => number, why: string, done: string, lose: string): Way => ({ label, done, odds: { chance, why, lose } });

// 句子會接在公司名稱後面。tip 告訴玩家怎麼少遇到、怎麼比較好過關。
export const TROUBLES: Trouble[] = [
  { title: '勞檢員來了', text: '勞檢員站在門口，手上拿著你們公司的打卡紀錄，眉頭皺得很深。', tip: '員工越累、越常加班，越容易遇到。', weight: (c) => 0.4 + c.tired / 25 + (c.hours >= 2 ? 1.5 : 0), ways: [
    pay(1.2, '認錯，補發加班費', '補發了加班費，勞檢員點點頭走了'), bet('請他慢慢看打卡紀錄', (c) => 0.95 - c.tired / 110, '員工越不累越高', '的打卡紀錄乾乾淨淨，勞檢員還稱讚了一句', '的打卡紀錄寫著「凌晨四點下班、四點半上班」')], late: '沒理勞檢員，被開了最重的那一張', hurt: { brand: -6 } },
  { title: '消防檢查', text: '消防隊來檢查，發現逃生門後面堆滿了尾牙用的椅子。', tip: '大樓越高，越常被檢查。', weight: (c) => 0.4 + c.floors / 6, ways: [
    pay(1, '請人清乾淨', '把逃生門清出來了，順利過關'), work('全員停工搬椅子', '全公司搬了一下午的椅子', { boost: [-0.12, 6] }), bet('說那是裝置藝術', () => 0.45, '純看運氣', '的椅子被認定是裝置藝術，還有人來拍照', '的「裝置藝術」被貼上紅單')], late: '的逃生門還是打不開，被連開三張罰單', hurt: { boost: [-0.1, 8] } },
  { title: '國稅局的信', text: '國稅局寄來一封信，第一句是「您好」，第二句開始就看不懂了。', tip: '公司現金放越多越容易被盯上；財務部越強，越容易過關。', weight: (c) => 0.4 + Math.min(2, c.treasury / Math.max(3000, c.ema * 24)), ways: [
    pay(1.5, '直接補稅', '乖乖補了稅，換到一張收據'), bet('搬出帳本跟他算', (c) => 0.45 + power(c, 'fin') * 0.05, '財務部越強越高', '的帳算得比國稅局還清楚，一毛都不用補', '的帳本第三頁夾著一張火鍋店的發票，解釋不清楚')], late: '把國稅局的信拿去墊便當，結果加倍罰', hurt: { brand: -4 } },
  { title: '客人在網路上罵', text: '一篇「這家公司的客服叫我多喝熱水」的文章，留言已經兩千則。', tip: '公司形象越好越少遇到，也越多人幫你說話。', weight: (c) => 1.7 - c.brand / 80, ways: [
    pay(1, '公開道歉送贈品', '公開道歉還送了保溫杯，網友說這次先放過'), bet('在底下留言解釋', (c) => 0.2 + c.brand / 140, '公司形象越好越高', '的回覆被網友推爆，還多了一批粉絲', '的回覆被截圖做成梗圖，越描越黑')], late: '對客訴裝死，被網友洗版一整晚', hurt: { brand: -9 } },
  { title: '冷氣壞了', text: '全公司的冷氣同時停了，溫度計顯示三十四度，仙人掌看起來很開心。', tip: '有時間就先處理，不然大家會越來越累。', weight: () => 0.8, ways: [
    pay(0.8, '換新的', '換了新冷氣，全公司鼓掌三分鐘'), work('大家撐一下', '靠著十七台電風扇撐過來了', { tired: 18 })], late: '一直沒修冷氣，影印機先中暑了', hurt: { boost: [-0.12, 8], tired: 12 } },
  { title: '薪水算錯了', text: '會計把小數點放錯位置，這個月有人領到三塊錢，有人領到三百萬。', tip: '人越多越容易算錯；人資部越強，大家越好溝通。', weight: (c) => 0.4 + headcount(c) / 30, ways: [
    pay(1, '馬上補發', '當天就把薪水補齊，大家鬆了一口氣'), bet('說這是驚喜活動', (c) => 0.35 + power(c, 'hr') * 0.06, '人資部越強越高', '的員工竟然相信這是驚喜活動，還玩得很開心', '的員工拿著三塊錢的薪資單去找記者')], late: '一直沒把薪水算對，員工集體去申訴', hurt: { brand: -6, tired: 8 } },
  { title: '客戶倒帳', text: '大客戶的電話變成空號，地址是一座公園。', tip: '業務部等級越高，越追得回來。', weight: () => 0.9, ways: [
    pay(1.2, '認賠，打掉重來', '認賠這一筆，並在牆上貼了客戶的照片'), bet('派業務去討', (c) => 0.32 + c.dept.sales.lv * 0.05, '業務部等級越高越高', '的業務在公園長椅上堵到客戶，錢全部要回來', '的業務去討錢，結果又借了他一筆')], late: '沒去追倒帳，其他客戶也開始裝死', hurt: { boost: [-0.08, 8] } },
  { title: '小編用錯圖', text: '小編貼文用了一張很美的夕陽，攝影師留言：「這是我拍的喔。」', tip: '行銷部越大，發的文越多，越容易出事。', weight: (c) => 0.4 + c.dept.mkt.n * 0.15, ways: [
    pay(0.8, '買下授權', '付了授權費，攝影師還多送兩張'), bet('說這是致敬', () => 0.35, '純看運氣', '的致敬打動了攝影師，決定不追究', '的「致敬」讓攝影師更生氣，直接提告')], late: '不理攝影師，被存證信函塞爆信箱', hurt: { brand: -6 } },
  { title: '金庫打不開', text: '保險箱的密碼只有前任會計知道，而他正在無人島度假。', tip: '純粹倒楣，跟經營無關。', weight: () => 0.6, ways: [
    pay(0.8, '請鎖匠', '請鎖匠打開了，密碼是 1234'), bet('讓警衛大叔踹開', () => 0.5, '純看運氣', '的警衛大叔一腳踹開，姿勢還很帥', '的警衛大叔踹歪了，整面牆一起倒')], late: '的金庫一直打不開，帳單全部逾期', hurt: { boost: [-0.08, 6] } },
  { title: '天花板漏水', text: '會議室在下雨。只有會議室。', tip: '大樓越高，水管越長。', weight: (c) => 0.3 + c.floors / 8, ways: [
    pay(1, '找師傅抓漏', '請師傅抓到漏水，順便抓到一隻壁虎'), work('先拿水桶接', '用了二十個水桶輪流接水', { boost: [-0.1, 8] })], late: '放著漏水不管，樓下的公司也開始下雨', hurt: { boost: [-0.15, 8] } },
  { title: '全公司拉肚子', text: '團購主揪訂了五十份「便宜到有點可疑」的便當。', tip: '人越多越容易中獎。', weight: (c) => 0.3 + headcount(c) / 35, ways: [
    pay(1, '付醫藥費，放一天假', '付了醫藥費，大家在家休息', { tired: -8 }), work('還能動的人撐住', '靠著三個沒吃便當的人撐過一天', { boost: [-0.1, 5], tired: 12 })], late: '的廁所排隊排到馬路上，沒有人在上班', hurt: { boost: [-0.18, 6], brand: -3 } },
  { title: '公務車被拖走', text: '公務車停在紅線上，車窗上貼著「我馬上回來」，日期是上個月。', tip: '純粹倒楣，跟經營無關。', weight: () => 0.6, ways: [
    pay(0.6, '去領車', '繳完錢把車領回來，油箱已經空了'), bet('跑去追拖吊車', () => 0.4, '純看運氣', '的員工真的追上拖吊車，司機感動到直接放行', '的員工追到一半抽筋，還要叫救護車')], late: '一直沒去領車，保管費比車還貴', hurt: {} },

  { title: '資料外洩', text: '客戶名單出現在網路上，檔名是「千萬不要外流_最終版」。', tip: '科技業專屬。研發部越強，越容易查到源頭。', only: 'tech', weight: () => 1.4, ways: [
    pay(1.4, '通知客戶並賠償', '主動通知客戶並賠償，保住了信任'), bet('叫工程師連夜補洞', (c) => 0.3 + power(c, 'rd') * 0.04, '研發部越強越高', '的工程師一個晚上就把洞補好，沒人發現', '的工程師補了一個洞，又開了三個')], late: '假裝沒有資料外洩，結果上了頭條', hurt: { brand: -10 } },
  { title: '白老鼠跑出來了', text: '實驗室的籠子是空的，白板上留著一行字：「謝謝這段時間的照顧」。', tip: '生技業專屬。', only: 'bio', weight: () => 1.4, ways: [
    pay(1.2, '請專業的來抓', '請專人把老鼠全部請回來，一隻都沒少'), work('全員一起找', '全公司趴在地上找了一天', { boost: [-0.12, 6], tired: 6 }), bet('用起司引誘', () => 0.45, '純看運氣', '用一塊起司讓老鼠自己排隊回籠', '的起司引來了全城的老鼠')], late: '的老鼠搬進了市政府，被重罰', hurt: { brand: -7 } },
  { title: '食安抽驗', text: '衛生局的人夾起一塊滷肉，對著光看了很久，一句話都沒說。', tip: '餐飲業專屬。員工越累，廚房越容易出錯。', only: 'food', weight: () => 1.4, ways: [
    pay(1.2, '整批下架重做', '主動下架重做，衛生局的人順便外帶一份'), bet('請他直接吃吃看', (c) => 0.9 - c.tired / 130, '員工越不累越高', '的滷肉讓衛生局的人連吃三碗，當場過關', '的滷肉裡有一張優惠券，衛生局的人笑不出來')], late: '沒回應抽驗，被貼上大大的「不合格」', hurt: { brand: -9 } },
  { title: '男主角失蹤', text: '開拍前十分鐘，男主角傳來訊息：「我想了很久，我想當農夫。」', tip: '娛樂業專屬。公司形象越好，越留得住人。', only: 'show', weight: () => 1.4, ways: [
    pay(1.3, '付違約金換人', '換了新主角，觀眾說這個比較帥'), bet('去田裡把他勸回來', (c) => 0.25 + c.brand / 160, '公司形象越好越高', '在田裡把男主角勸回來，順便帶回兩顆高麗菜', '派去勸人的製作人也留在田裡了')], late: '的戲開天窗，電視播了一小時的彩色條紋', hurt: { boost: [-0.12, 8], brand: -4 } },
  { title: '貨櫃卡住了', text: '船在港口轉彎的時候卡住，後面排了四十艘，全部在按喇叭。', tip: '航運業專屬。', only: 'ship', weight: () => 1.4, ways: [
    pay(1.4, '叫拖船', '請了三艘拖船，慢慢拉出來了'), bet('等漲潮', () => 0.5, '純看運氣', '等到漲潮，船自己漂出來，完全不用錢', '等到退潮，船卡得更緊了')], late: '的船堵了港口一整天，後面四十艘都來求償', hurt: { boost: [-0.12, 8] } },
  { title: '跳電了', text: '半個城市突然變暗，技師說他只是想泡一碗麵。', tip: '能源業專屬。研發部越強，越快修好。', only: 'energy', weight: () => 1.4, ways: [
    pay(1.3, '賠償停電戶', '賠償了停電戶，還附上一根蠟燭'), bet('五分鐘內修好', (c) => 0.3 + power(c, 'rd') * 0.04, '研發部越強越高', '四分五十九秒就修好，沒有人發現跳過電', '的技師接錯線，另外半個城市也暗了')], late: '讓大家摸黑吃晚餐，被市政府重罰', hurt: { brand: -8 } },
  { title: '蟲蟲大軍', text: '整片菜園一夜之間變成蕾絲，蟲吃得非常有藝術感。', tip: '農產業專屬。', only: 'farm', weight: () => 1.4, ways: [
    pay(1, '請專家除蟲', '請專家把蟲請走，菜園恢復正常'), work('全員下田抓蟲', '全公司在田裡抓了一天蟲', { boost: [-0.1, 6], tired: 8 }), bet('放一百隻鴨子進去', () => 0.5, '純看運氣', '的鴨子把蟲吃光，還生了一堆蛋', '的鴨子沒吃蟲，把菜吃光了')], late: '的菜被蟲吃光，只剩下竹竿', hurt: { boost: [-0.16, 8] } },
  { title: '球員打群架', text: '兩隊為了一根香蕉打起來，聯盟的電話已經響了十七次。', tip: '運動業專屬。員工越累，火氣越大。', only: 'sport', weight: (c) => 1.1 + c.tired / 80, ways: [
    pay(1.2, '繳罰款，禁賽一場', '乖乖繳了罰款，球員互相道歉'), bet('說那是新的暖身操', () => 0.4, '純看運氣', '的「暖身操」爆紅，聯盟決定全面推廣', '的說法讓聯盟主席笑了，然後罰更多')], late: '不接聯盟電話，被罰到全隊沒有便當', hurt: { brand: -7 } },
];

const clamp = (x: number) => Math.max(0.05, Math.min(0.95, x)), hourOf = (g: Game, c: Company) => Math.max(TROUBLE.min, g.steady(c), c.ema);
const between = (g: Game, [a, b]: readonly number[]) => (a! + (b! - a!) * g.rng.uniform()) * HOUR;
/** 公司越多，事情越多，但不會加倍。 */
const gap = (g: Game, c: Company, hours: readonly number[] = TROUBLE.gapH) => between(g, hours) * (1 + 0.5 * (g.studiosOf(c.ownerId!).length - 1));
const lateHours = (c: Company) => TROUBLE.late[Math.min(c.slack, TROUBLE.late.length - 1)]!;

/** 罰款：先扣公司現金，不夠的記成欠繳，之後公司有錢會先扣。不會讓公司現金變負數，所以不會因此倒閉。 */
export function charge(g: Game, c: Company, amount: number, why: string) {
  const now = Math.floor(Math.min(amount, Math.max(0, c.treasury))), owed = Math.max(0, Math.min(amount - now, Math.round(hourOf(g, c) * TROUBLE.debtH) - c.due));
  if (now) g.fund(c, -now, why);
  if (owed) { c.due += owed; c.tally.spent += owed; g.log(c.ownerId!, `${why}：公司現金不夠，欠繳 ${owed.toLocaleString('zh-TW')}`, c, null, 'down'); }
  g.touchCompany(c);
}
/** 公司有錢了，先補繳罰款。 */
export function payDue(g: Game, c: Company) {
  const n = Math.min(c.due, Math.floor(Math.max(0, c.treasury)));
  if (n < 1) return;
  c.due -= n;
  g.fund(c, -n, '補繳罰款', 'none'); // 罰的時候就算過支出了
}

function hurtLines(x: Hurt): Effect[] {
  const out: Effect[] = [], sign = (n: number) => (n > 0 ? '+' : '−'), tone = (good: boolean) => (good ? 'up' as const : 'down' as const);
  if (x.boost) out.push({ text: `營收 ${sign(x.boost[0])}${Math.round(Math.abs(x.boost[0]) * 100)}%，${x.boost[1]} 小時`, tone: tone(x.boost[0] > 0) });
  if (x.brand) out.push({ text: `公司形象 ${sign(x.brand)}${Math.abs(x.brand)}`, tone: tone(x.brand > 0) });
  if (x.tired) out.push({ text: `員工疲勞 ${sign(x.tired)}${Math.abs(x.tired)}`, tone: tone(x.tired < 0) });
  return out;
}
const fine = (n: number): Effect => ({ text: `罰款 −${n.toLocaleString('zh-TW')}`, tone: 'down' });
const stockLine = (c: Company): Effect[] => (c.status === 'listed' ? [{ text: `自家股價 −${TROUBLE.stock * 100}%`, tone: 'down' }] : []);
function hurt(g: Game, c: Company, x: Hurt, title: string) {
  if (x.boost) g.addBuff(c, title, x.boost[0], x.boost[1]);
  if (x.brand) fame(g, c, x.brand);
  if (x.tired) c.tired = Math.max(0, Math.min(100, c.tired + x.tired));
  g.touchCompany(c);
}
/** 出包上新聞：上市公司的股價跟著跌一點。 */
function scandal(g: Game, c: Company, text: string, x: Hurt) {
  const on = c.status === 'listed';
  g.event('gossip', 'down', `${c.name}${text}`, c, { impact: [...(x.boost ? [onSales(x.boost[0], { hours: x.boost[1] })] : []), ...(on ? [onPrice(-TROUBLE.stock, { about: true })] : [])] });
  if (on) g.meta.drifts.push({ target: 'price', id: c.id, perMs: -TROUBLE.stock / (10 * 60_000), until: g.meta.now + 10 * 60_000 });
}

export function startTrouble(g: Game, c: Company, id?: number) {
  const pool = TROUBLES.map((t, k) => ({ k, w: (!t.only || t.only === c.industry) && !c.troubled.includes(k) ? Math.max(0, t.weight(c)) : 0 }));
  let r = g.rng.uniform() * pool.reduce((n, x) => n + x.w, 0);
  const k = id ?? (pool.find((x) => x.w > 0 && (r -= x.w) <= 0) ?? pool.find((x) => x.w > 0)!).k, t = TROUBLES[k]!;
  c.troubled = [...c.troubled, k].slice(-8);
  c.trouble = { id: k, until: g.meta.now + TROUBLE.waitMs, base: Math.round(hourOf(g, c)) };
  c.nextTrouble = g.meta.now + gap(g, c);
  g.touchCompany(c);
  g.notice(c.ownerId!, `${g.studiosOf(c.ownerId!).length > 1 ? `「${c.name}」` : '公司'}出狀況了：${t.title}。${TROUBLE.waitMs / HOUR} 小時內沒處理會被罰錢`, 'down', { tab: 'company', firm: c.id });
}
function late(g: Game, c: Company) {
  const { id, until, base } = c.trouble!, t = TROUBLES[id]!, amount = Math.round(base * lateHours(c));
  c.trouble = null;
  c.slack++;
  c.nextTrouble = Math.max(c.nextTrouble, until - TROUBLE.waitMs + gap(g, c, TROUBLE.lateGapH));
  charge(g, c, amount, `${t.title}沒處理，罰款`);
  hurt(g, c, t.hurt, t.title);
  scandal(g, c, t.late, t.hurt);
  g.notice(c.ownerId!, `「${c.name}」${t.late}，罰 ${amount.toLocaleString('zh-TW')}`, 'down', { tab: 'company', firm: c.id });
}

/** 處理狀況。own：公司現金不夠時，差額從老闆的個人現金付。 */
export function handle(g: Game, userId: number, choice: unknown, own = false) {
  const c = g.ownStudio(userId);
  need(c.trouble, '這件事已經過去了');
  const { id, base } = c.trouble, t = TROUBLES[id]!, w = typeof choice === 'number' && Number.isInteger(choice) ? t.ways[choice] : undefined;
  need(w, '沒有這個選項');
  const cost = Math.round(base * (w.pay ?? 0)), win = !w.odds || g.rng.uniform() < clamp(w.odds.chance(c)), effects: Effect[] = [];
  if (cost) {
    if (own) g.cover(userId, cost);
    need(c.treasury >= cost, `公司現金不夠，需要 ${cost.toLocaleString('zh-TW')}`);
    g.fund(c, -cost, `${t.title}・${w.label}`);
    effects.push({ text: `公司現金 −${cost.toLocaleString('zh-TW')}`, tone: 'down' });
  }
  c.trouble = null;
  c.slack = 0;
  c.nextTrouble = Math.max(c.nextTrouble, g.meta.now + TROUBLE.restH * HOUR);
  if (win) { hurt(g, c, w, t.title); effects.push(...hurtLines(w)); if (w.odds) effects.push({ text: '沒有被罰', tone: 'up' }); } else {
    const amount = Math.round(base * TROUBLE.bet);
    charge(g, c, amount, `${t.title}・${w.label}，罰款`);
    hurt(g, c, t.hurt, t.title);
    scandal(g, c, w.odds!.lose, t.hurt);
    effects.push(fine(amount), ...hurtLines(t.hurt), ...stockLine(c));
  }
  const text = win ? w.done : w.odds!.lose;
  if (!cost && win) g.log(userId, `${t.title}・${w.label}：${text.replace(/^的/, '')}`, c, null, w.odds ? 'up' : null);
  g.touchCompany(c);
  return { win, text, effects };
}

export function troubleView(c: Company): TroubleView | null {
  if (!c.trouble) return null;
  const { id, until, base } = c.trouble, t = TROUBLES[id]!;
  return {
    title: t.title, text: t.text, tip: t.tip, until, slack: c.slack,
    late: [fine(Math.round(base * lateHours(c))), ...hurtLines(t.hurt), ...stockLine(c)],
    ways: t.ways.map((w) => ({
      label: w.label, cost: Math.round(base * (w.pay ?? 0)), chance: w.odds ? clamp(w.odds.chance(c)) : 1, why: w.odds?.why ?? '', good: hurtLines(w),
      bad: w.odds ? [fine(Math.round(base * TROUBLE.bet)), ...hurtLines(t.hurt), ...stockLine(c)] : [],
    })),
  };
}

export function troubleStep(g: Game) {
  const { now } = g.meta;
  for (const c of [...g.companies.values()]) {
    if (c.kind !== 'studio' || c.status === 'retired' || !c.ownerId) continue;
    if (c.due >= 1 && c.treasury >= 1) payDue(g, c);
    if (c.trouble) { if (now >= c.trouble.until) late(g, c); continue; }
    if (!c.nextTrouble) c.nextTrouble = now + between(g, TROUBLE.firstH);
    if (now < c.nextTrouble) continue;
    if (c.debtUntil || now - g.user(c.ownerId).seen.t > TROUBLE.awayMs) { c.nextTrouble = now + 2 * HOUR; continue; } // 已經在還債，或老闆很久沒上線：先不落井下石
    startTrouble(g, c);
  }
}
