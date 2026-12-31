// 員工卡：一般員工由編號產生名字與怪癖；人才是城市裡的人，星等跟著他自己走。
import type { DeptId } from './economy.ts';

export type Rarity = 'R' | 'SR' | 'SSR';
/** tired 之後的：tired、brand、loyal、teach、calm、trust 只影響他上班的公司；branch 影響老闆的其他公司，group 影響整個集團；divi、borrow 影響老闆自己的股票。 */
export type SkillKind = 'revenue' | 'train' | 'hire' | 'market' | 'luck' | 'build' | 'pay' | 'auto' | 'tired' | 'brand' | 'loyal' | 'teach' | 'calm' | 'trust' | 'branch' | 'group' | 'divi' | 'borrow';
export interface Talent { id: string; name: string; title: string; rarity: Rarity; dept: DeptId; skill: { kind: SkillKind; value: number }; quote: string }

export const RARITY: Record<Rarity, { name: string; power: number; pay: number }> = {
  R: { name: '稀有', power: 1.2, pay: 5 }, // power：抵幾個普通員工；pay：底薪（每小時）
  SR: { name: '史詩', power: 1.6, pay: 10 },
  SSR: { name: '傳說', power: 2.4, pay: 40 },
};
export const STAR = { max: 5, power: 0.1, skill: 0.05 }; // 每多一星，戰力與技能加多少

const t = (rarity: Rarity, id: string, name: string, title: string, dept: DeptId, kind: SkillKind, value: number, quote: string): Talent => ({ id, name, title, rarity, dept, skill: { kind, value }, quote });

export const TALENTS: Talent[] = [
  t('SSR', 'jobs', '假伯斯', '一直說還有一件事的人', 'rd', 'revenue', 0.12, '喔對了，還有一件事……我忘記是什麼了。'),
  t('SSR', 'einstein', '愛因斯袒', '相對論不穿外套學者', 'rd', 'train', 0.35, '成功是九十九分的午睡，加一分的咖啡。'),
  t('SSR', 'newton', '牛蹲', '蹲著等蘋果的人', 'rd', 'build', 0.4, '蘋果不是掉下來，是我蹲得夠久。'),
  t('SSR', 'napoleon', '拿破輪', '永不下班的將軍', 'sales', 'revenue', 0.1, '我的字典裡沒有「下班」，因為那一頁被撕掉了。'),
  t('SSR', 'zhuge', '諸葛暗', '忘記開燈的軍師', 'fin', 'luck', 0.1, '我夜觀天象，然後就睡著了。'),
  t('SSR', 'vangogh', '梵穀', '在田裡畫星空的人', 'mkt', 'market', 0.3, '我畫的是稻田，你們看到的是星空。'),
  t('SSR', 'beethoven', '貝多煩', '敲門特別大聲的音樂家', 'mkt', 'pay', 0.35, '登登登登——是我，快開門。'),
  t('SSR', 'curie', '居裡夫人', '拿過兩次諾貝爾獎，獎牌拿來墊桌腳', 'rd', 'train', 0.3, '沒有什麼好怕的，只有還沒弄懂的。（桌上的東西在發光）'),
  t('SSR', 'alexander', '壓力山大', '三十歲就打下半個世界的年輕老闆', 'sales', 'build', 0.35, '世界還有多大？先把這一季的業績打完再說。'),
  t('SSR', 'columbus', '哥倫步', '出門找印度，結果找到新大陸', 'sales', 'revenue', 0.1, '我沒有迷路，我是在開發新市場。'),
  t('SSR', 'fanli', '飯蠡', '三次散盡家財，又三次變回首富', 'fin', 'market', 0.2, '錢再賺就有，飯要趁熱吃。'),
  t('SSR', 'wuzetian', '武則添', '把龍椅坐成辦公椅的女皇', 'fin', 'pay', 0.3, '愛卿平身。薪水的事？跪著再談一次。'),
  t('SSR', 'liubei', '留備', '為了請一個人，跑了三趟', 'hr', 'hire', 0.35, '先生不在？沒關係，我明天再來，後天也來。'),
  t('SSR', 'nightingale', '南丁格餓', '提著燈巡夜，順便找宵夜', 'hr', 'revenue', 0.1, '大家都睡了嗎？那公司交給我顧。'),
  t('SSR', 'shakespeare', '傻士比亞', '寫了三十七部戲，每一部都拖稿', 'mkt', 'luck', 0.1, '做，還是不做？這題我建議全押。'),
  t('SSR', 'guanyu', '關魚', '紅著臉守住整間公司', 'sales', 'loyal', 15, '桃園的事，就是我的事。'),
  t('SSR', 'huatuo', '滑陀', '什麼痠痛都說要開刀的名醫', 'hr', 'tired', 35, '先別動，我找一下刀放哪。'),
  t('SSR', 'confucius', '恐子', '帶過三千個實習生', 'rd', 'teach', 0.8, '三人行，必有一人要加班。'),
  t('SSR', 'qinshihuang', '勤始皇', '把五間公司併成一間，統一報帳格式', 'hr', 'group', 0.06, '以後大家的發票，都用同一種格式。'),
  t('SSR', 'zhenghe', '正和', '七次出海，每到一個港口就開一間分店', 'sales', 'branch', 0.12, '船先別開，這裡再展一間店。'),
  t('SSR', 'lubuwei', '驢不韋', '看到什麼都說奇貨可居', 'fin', 'divi', 0.35, '別人買貨，我買老闆。'),
  t('SSR', 'saiweng', '賽翁', '丟了一匹馬，反而賺了一筆', 'mkt', 'borrow', 0.8, '跌了？你怎麼知道不是好事。'),

  t('SR', 'engineer', '頂尖工程師', '一行程式解決三個部門', 'rd', 'revenue', 0.05, '這個很簡單。（真的很簡單）'),
  t('SR', 'million', '百萬業務', '連電梯都能賣給一樓住戶', 'sales', 'revenue', 0.05, '不買沒關係，我們先交個朋友。'),
  t('SR', 'cat', '貓主任', '踩過鍵盤就算簽核', 'hr', 'auto', 1, '喵。（收成這種小事交給我）'),
  t('SR', 'operator', '傳奇總機', '聲音好聽到客戶捨不得掛斷', 'mkt', 'market', 0.12, '您好，請問要轉接夢想還是現實？'),
  t('SR', 'actuary', '精算阿姨', '買菜順便算出公司盈虧', 'fin', 'revenue', 0.05, '這個三塊錢，你藏在哪裡我都知道。'),
  t('SR', 'connector', '人脈王', '每個人都是他表哥', 'hr', 'hire', 0.15, '你要找誰？喔，他是我表哥。'),
  t('SR', 'night', '夜班之神', '沒有人見過他白天的樣子', 'fin', 'revenue', 0.05, '月亮出來了，上班。'),
  t('SR', 'negotiator', '談判專家', '曾經把房東談到付他房租', 'sales', 'pay', 0.14, '你先別說話，聽我沉默三秒。'),
  t('SR', 'crisis', '危機處理大師', '火燒到眉毛還在喝茶', 'hr', 'luck', 0.05, '沒事，都在意料之外的意料之中。'),
  t('SR', 'foreman', '工地主任', '一眼看出水泥心情不好', 'hr', 'build', 0.2, '這個喔，喝完這罐就好了。'),
  t('SR', 'lecturer', '王牌講師', '講課講到粉筆會自己寫字', 'rd', 'teach', 0.35, '這題會考，會考，真的會考。'),
  t('SR', 'quant', '股市模型師', '螢幕有九個，朋友沒有一個', 'rd', 'borrow', 0.45, '模型說會跌，我也說會跌。'),
  t('SR', 'architect', '系統架構師', '讓每間公司都用同一組密碼', 'rd', 'group', 0.03, '畫一張圖就懂了。（畫了四十張）'),
  t('SR', 'expander', '展店狂人', '對面開一間，隔壁再開一間', 'sales', 'branch', 0.06, '這個路口很好，四個角都要。'),
  t('SR', 'guard', '保全大哥', '一個眼神就讓八卦停在門口', 'hr', 'calm', 0.4, '找誰？先登記。'),
  t('SR', 'publicist', '公關教主', '把道歉信寫成得獎感言', 'mkt', 'brand', 10, '這不是危機，是曝光。'),
  t('SR', 'spokesman', '集團發言人', '講了一小時，什麼都沒說', 'mkt', 'trust', 0.25, '關於這個問題，我們審慎樂觀。'),
  t('SR', 'cheer', '啦啦隊長', '連影印機卡紙都有人幫它加油', 'mkt', 'loyal', 7, '給我一個報！給我一個表！'),
  t('SR', 'dividend', '存股達人', '每天早上先算今天領多少', 'fin', 'divi', 0.15, '我不看股價，我只看便當錢。'),
  t('SR', 'treasurer', '集團財務長', '左手借右手，還要右手付利息', 'fin', 'group', 0.03, '錢都在，只是在別間公司。'),

  t('R', 'ontime', '準時下班工程師', '五點五十九分已經站起來', 'rd', 'revenue', 0.02, '明天的 bug，明天再修。'),
  t('R', 'monk', '除錯和尚', '用平常心面對紅字', 'rd', 'train', 0.06, '施主，你少了一個分號。'),
  t('R', 'talker', '話很多的業務', '一通電話可以講完一集八點檔', 'sales', 'revenue', 0.02, '我再講一句就好。（三小時後）'),
  t('R', 'phone', '電話殺手', '一天打壞三支話筒', 'sales', 'revenue', 0.02, '喂？喂？喂！'),
  t('R', 'retired', '退休返聘阿伯', '退休五次，回來六次', 'sales', 'pay', 0.05, '我當年啊，一個人就是一個部門。'),
  t('R', 'meme', '梗圖小編', '開會都在存圖', 'mkt', 'market', 0.05, '這個可以做成圖。'),
  t('R', 'designer', '咖啡續命設計師', '第十七版其實是第一版', 'mkt', 'market', 0.05, '這是最終版_真的最終版_2。'),
  t('R', 'sheet', '試算表忍者', '不用滑鼠，沒人看得清他的手', 'fin', 'revenue', 0.02, '忍法・樞紐分析之術！'),
  t('R', 'stamp', '印章守護者', '沒有他，什麼都蓋不了', 'fin', 'revenue', 0.02, '要蓋章，先說說你的故事。'),
  t('R', 'gossip', '茶水間情報員', '消息比公告早三天', 'hr', 'luck', 0.02, '這個你聽聽就好，不要說是我說的。'),
  t('R', 'groupbuy', '團購主揪', '湊滿免運是他的使命', 'hr', 'hire', 0.05, '還差兩份，你要不要？'),
  t('R', 'chair', '搬椅子大隊長', '活動還沒開始椅子已經排好', 'hr', 'build', 0.06, '借過借過，後面還有三十張。'),
  t('R', 'senior', '資深學姊', '電腦裡有每一屆新人的筆記', 'rd', 'teach', 0.15, '這個我教過三次了喔。'),
  t('R', 'intern', '天才實習生', '第一天就把系統重寫了', 'rd', 'branch', 0.025, '我順手把分公司的也改好了。'),
  t('R', 'bughunter', '抓蟲獵人', '看到小數點不對會睡不著', 'rd', 'trust', 0.12, '這裡少一塊錢，我找到了。'),
  t('R', 'charter', '看盤工程師', '程式沒寫完，線圖先畫完', 'rd', 'borrow', 0.2, '這條線往下，看到沒有？'),
  t('R', 'hawker', '夜市叫賣哥', '聲音可以傳到隔壁夜市', 'sales', 'brand', 4, '來喔來喔，公司俗俗賣！'),
  t('R', 'franchise', '加盟推廣員', '傳單已經發到第三個縣市', 'sales', 'branch', 0.025, '加盟金可以談，夢想不打折。'),
  t('R', 'taxi', '計程車股神', '一趟車程講完整個大盤', 'sales', 'divi', 0.06, '這支我跟你說，領股息就好。'),
  t('R', 'complaint', '客訴滅火員', '被罵了十年，聲音還是很甜', 'mkt', 'brand', 4, '您罵得對，請繼續。'),
  t('R', 'streamer', '直播小幫手', '一次幫全部公司開播', 'mkt', 'group', 0.012, '各位家人，旗下五間公司同時特價！'),
  t('R', 'slogan', '口號產生器', '早會喊完，大家眼眶都紅了', 'mkt', 'loyal', 4, '我們不是同事，是家人。（要加班了）'),
  t('R', 'supporter', '應援團長', '下午三點準時帶大家拉筋', 'mkt', 'tired', 6, '左邊一下，右邊一下，業績上來一下。'),
  t('R', 'saver', '存股小資女', '一天一杯咖啡錢，存成股東', 'fin', 'divi', 0.06, '今天沒喝咖啡，又多了兩股。'),
  t('R', 'receipt', '發票對獎王', '中過三次兩百，自稱財神', 'fin', 'luck', 0.02, '末三碼差一號，下次一定中。'),
  t('R', 'daytrader', '當沖大學生', '上課看黑板，下課看黑Ｋ', 'fin', 'borrow', 0.2, '老師，我今天放空。'),
  t('R', 'bookkeeper', '總部會計', '五間公司的帳記在同一本', 'fin', 'group', 0.012, '這筆是哪一間的？都算你的。'),
  t('R', 'lunch', '便當阿姨', '記得每個人不吃什麼', 'hr', 'tired', 6, '多給你一支雞腿，別說出去。'),
  t('R', 'mediator', '和事佬里長', '兩邊都說好，兩邊都信了', 'hr', 'calm', 0.2, '那些話聽聽就好，先喝茶。'),
  t('R', 'scheduler', '調班高手', '一張班表排完全部分公司', 'hr', 'branch', 0.025, '你禮拜三去分店，禮拜四回來。'),
];
export const talentById = new Map(TALENTS.map((x) => [x.id, x]));

export interface Member { id: string; star: number; pay?: number; pro?: number } // id：哪一種人才；pay：每小時薪水，沒寫就是底薪；pro：是城市裡的哪一位，同一種人才可以有好幾位，要靠它分辨
export const basePay = (id: string) => RARITY[talentById.get(id)!.rarity].pay;
export const talentPower = (m: Member) => RARITY[talentById.get(m.id)!.rarity].power * (1 + STAR.power * (m.star - 1));
/** 給玩家看的戰力：一般員工是 100，越高越強。 */
export const might = (m: Member) => Math.round(talentPower(m) * 100);
export const skillValue = (m: Member) => talentById.get(m.id)!.skill.value * (1 + STAR.skill * (m.star - 1));
/** 同一種技能全部加起來最多到多少。公司加成類（營收、分公司、集團、市場評價）沒有上限（使用者 2026-12-31：「如果可以洗到人才，為什麼不行?」「公司加成不用有上限」）；打折、機率類有，不然會變免費或穩贏。 */
export const SKILL_CAP: Record<SkillKind, number> = { revenue: Infinity, train: 0.5, hire: 0.5, market: Infinity, luck: 0.2, build: 0.5, pay: 0.5, auto: 2, tired: 45, brand: 20, loyal: 20, teach: 1.5, calm: 0.6, trust: 0.5, branch: Infinity, group: Infinity, divi: 0.5, borrow: 0.9 }; // auto：每 1 是代收多收 10%
/** 團隊裡某種技能的總和，還沒套上限。 */
export const skillRaw = (team: Member[], kind: SkillKind) => team.reduce((n, m) => n + (talentById.get(m.id)!.skill.kind === kind ? skillValue(m) : 0), 0);
/** 團隊裡某種技能真正有用的總和，最多到上限。 */
export const skillSum = (team: Member[], kind: SkillKind) => Math.min(SKILL_CAP[kind], skillRaw(team, kind));

/** 老闆所有公司的人才加起來，某種技能有多少，最多到上限；股票和集團的技能看的是整個老闆，不是一間公司。 */
export const skillAll = (firms: { team: Member[] }[], kind: SkillKind) => Math.min(SKILL_CAP[kind], firms.reduce((n, c) => n + skillRaw(c.team, kind), 0));
/** 直接加幾點、不是百分比的技能。 */
export const isPoints = (kind: SkillKind) => kind === 'tired' || kind === 'brand' || kind === 'loyal';
/** 技能的數字：點數或百分比，最多一位小數。 */
export const skillNum = (kind: SkillKind, v: number) => (isPoints(kind) ? `${Math.round(v * 10) / 10}` : `${Math.round(v * 1000) / 10}%`);

export const skillText = (m: Member) => {
  const { kind } = talentById.get(m.id)!.skill, p = skillNum(kind, skillValue(m));
  return { revenue: `全公司營收 +${p}`, train: `部門升級費用 −${p}`, hire: `招募費用 −${p}`, market: `市場評價 +${p}`, luck: `突發抉擇成功率 +${p}`, build: `加蓋時間 −${p}`, pay: `薪水支出 −${p}`, auto: '自動收成不限次數，每次多收 10%',
    tired: `員工比較不累，疲勞少 ${p}`, brand: `公司形象 +${p}`, loyal: `全公司人才忠誠 +${p}`, teach: `其他人才升星快 ${p}`, calm: `被挑撥的效果 −${p}`, trust: `市場信心受到的傷害 −${p}`,
    branch: `其他分公司營收 +${p}`, group: `集團每間公司營收 +${p}`, divi: `你領的股票分紅 +${p}`, borrow: `你做空的借股費 −${p}` }[kind];
};

// ───────── 一般員工 ─────────

export interface Person { id: number; d: DeptId; up?: number; bonus?: Bonus } // up：慰留時多加的薪水（每小時）
/** 上次領獎金的時間，以及想離職的機率少幾成；from：效果從什麼時候算起，沒寫就是 at。 */
export interface Bonus { at: number; calm: number; from?: number }
const NAMES = ['阿明', '小雯', '阿宏', '佩佩', '大頭', '小安', '阿哲', '婷婷', '阿賢', '小米', '阿國', '莉莉', '阿凱', '小玲', '阿德', '圓圓', '阿信', '小魚', '阿豪', '靜靜', '阿水', '小花', '阿忠', '妮妮', '阿勇', '小芳', '阿義', '安安', '阿福', '小桃', '阿龍', '珊珊', '阿吉', '小慧', '阿昌', '真真', '阿文', '小虎', '阿源', '蓉蓉'];
const QUIRKS = [
  '專長是準時下班', '每天帶便當，每天忘記吃', '會用三種語言說「我再看看」', '桌上有七個沒洗的杯子', '影印機只聽他的話', '對空調溫度非常堅持', '會議中負責點頭', '抽屜裡什麼零食都有', '記得每個人的生日，除了主管的',
  '走路特別快，但不知道要去哪', '開機要十分鐘，人也是', '養了一盆叫做「業績」的仙人掌', '午休睡得比晚上還熟', '說「馬上好」的意思是明天', '擅長找到不見的筆', '每週一都說要減肥', '檔案命名非常隨緣', '電話響三聲後會假裝去廁所', '永遠坐在會議室最靠門的位子',
  '能分辨十二種咖啡的味道', '上班第一件事是問午餐吃什麼', '下雨天會自動變慢', '從來不看公告，但什麼都知道', '相信重開機能解決人生', '便利貼已經貼到隔壁桌', '講電話時會走三公里', '每次抽獎都是參加獎', '把待辦事項寫在手上', '負責叫飲料，從不出錯', '椅子調得比誰都高',
];
const mix = (n: number) => { let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35); return (x ^ (x >>> 16)) >>> 0; };
/** 同一個編號永遠是同一個人。 */
export const personInfo = (companyId: number, id: number) => {
  const seed = mix(companyId * 1009 + id);
  return { seed, name: NAMES[seed % NAMES.length]!, quirk: QUIRKS[mix(seed) % QUIRKS.length]! };
};
