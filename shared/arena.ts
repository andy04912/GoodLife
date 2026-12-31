// 對抗玩法的數值與純計算公式，前後端共用。規則說明在 docs/大亂鬥設計.md。
import type { Factor } from './api.ts';
import { CFG, DAY, HOUR, SYNERGY, revenue, type IndustryId, type Staffing } from './economy.ts';

export const ARENA = {
  rookieMs: 0, // 新帳號多久內不會被攻擊、也不能攻擊；0＝沒有新手保護（2026-12-28 決定）
  rebirthMs: 3 * DAY, // 倒閉後的保護期
  listedMs: 12 * HOUR, // 上市後的保護期
};

/** 補助金（開局拿到的錢）：活躍玩家總資產中位數的幾成，最少是 CFG.startCash，最多到 max。 */
export const AID = {
  share: 0.3,
  max: 500_000,
  players: 3, // 至少要有幾位活躍玩家才算得出中位數；不夠就給最少的
  ageMs: 2 * DAY, activeMs: 3 * DAY, // 註冊滿多久、幾天內上線過才列入中位數
};
export function openingCash(worths: number[]) {
  if (worths.length < AID.players) return CFG.startCash;
  const s = [...worths].sort((a, b) => a - b), k = s.length >> 1, middle = s.length % 2 ? s[k]! : (s[k - 1]! + s[k]!) / 2;
  return Math.max(CFG.startCash, Math.min(AID.max, Math.floor((middle * AID.share) / 1000) * 1000));
}

/** 銀行。比例都是欠款占公司價值；借款額度與催收看的價值不同，見 server/money.ts。 */
export const BANK = {
  limit: { private: 0.2, listed: 0.4 }, // 最多借到公司價值的幾成
  short: 0.5, // 公司現金負到公司價值的幾成就不借（使用者 2026-12-31）；沒負那麼多可以借來補
  daily: { private: 0.06, listed: 0.04 }, // 每天利率
  callAt: 0.75, // 超過就催收
  safeAt: 0.6, // 還到這個比例才解除催收
  autoPay: 0.3, // 每次收成，公司那份自動拿幾成還款
  seize: 0.9, // 斷頭時銀行用幾成的市價賣掉老闆的股份
  seizeKeep: 0.1, // 老闆至少留下的持股比例
  newOwnerMs: 7 * DAY, // 公司換老闆後多久不能借錢、付簽約金，免得把別人的公司掏空
  callMs: DAY,
  min: 1000,
};

/** 開第 N 間公司要準備的開辦資金（個人現金），全部放進新公司的公司現金。 */
export const SLOTS = [0, 80_000, 250_000, 600_000, 1_500_000];
export const GROUP = { cost: 50_000, same: 0.06, sameMax: 2, other: 0.03, cap: 0.3 };
const capped = (sum: number) => Math.round(Math.min(GROUP.cap, sum) * 1000) / 1000;
/** 其他公司各給這個產業多少加成（還沒看規模打折）；同產業最多算兩間，再多就是 0。 */
export function groupParts(industry: IndustryId, others: { industry: IndustryId }[]) {
  let same = 0;
  return others.map((x) => (x.industry === industry && ++same > GROUP.sameMax ? 0 : synergyOf(industry, x.industry)));
}
/** 開這個產業的公司，最多能從其他公司拿到多少加成。 */
export const groupMax = (industry: IndustryId, others: { industry: IndustryId }[]) => capped(groupParts(industry, others).reduce((n, x) => n + x, 0));
/** 集團裡其他公司給這一間的加成；對方規模比較小就打折。 */
export function groupPct(c: Staffing & { industry: IndustryId }, others: (Staffing & { industry: IndustryId })[]) {
  const size = (x: Staffing) => revenue(x, 1), parts = groupParts(c.industry, others);
  return capped(others.reduce((n, x, i) => n + (parts[i] ? parts[i] * Math.min(1, size(x) / size(c)) : 0), 0));
}
/** 所有營收加成相加；常駐類與限時類各有上限，限時類最多也只扣這麼多。 */
export const BOOST_CAP = { lasting: 0.6, brief: 0.4 };
export function boostOf(list: Factor[]) {
  let long = 0, brief = 0;
  for (const f of list) if (f.until) brief += f.pct; else long += f.pct;
  return 1 + Math.min(BOOST_CAP.lasting, long) + Math.max(-BOOST_CAP.brief, Math.min(BOOST_CAP.brief, brief));
}
/** 集團裡兩間公司的加成；對方太小會打折，空殼公司沒有用。 */
export const synergyOf = (a: IndustryId, b: IndustryId) => (a === b ? GROUP.same : SYNERGY.find((x) => x.pair.includes(a) && x.pair.includes(b))?.bonus ?? GROUP.other);

/** 老闆套現：把自己的股份賣給市場，換成個人現金。 */
export const CASHOUT = { min: 0.05, max: 0.2, tax: 0.05 };

/** 老闆買回：用個人現金，把散戶手上的股票買回來，不限次數與數量（使用者 2026-12-30）。min：一次最少買幾成；float：外面至少留幾成，股票才能繼續交易。 */
export const BUYBACK = { min: 0.01, premium: 0.1, peakMs: 7 * DAY, float: 0.1 };

/** 買賣公司與經營權。 */
export const DEAL = {
  listedMs: 7 * DAY, // 上市滿幾天才能賣
  tax: 0.05,
  fund: 0.75, // 創投收購價
  lockMs: 3 * DAY, // 成交後多久不能再轉手
  holdMin: 0.1, // 挑戰經營權要持有多少股份
  launchFee: 0.02, // 發動挑戰的宣傳費，占市值
  battleMs: 12 * HOUR, // 開戰後多久開票；改了只影響之後開打的，進行中的照原訂時間
  takeMs: 2 * DAY, takePremium: 0.1, // 贏家多久內可以加價幾成，買下原老闆的全部股份
  rescueMs: 7 * DAY, // 公司被搶走的東山再起金，同一個人多久最多領一次
  restMs: DAY, // 一場打完後休息多久
  loserMs: 7 * DAY, // 輸掉的挑戰者多久不能再挑戰同一家
  campaignCap: 0.05, // 每一邊的宣傳費上限，占市值
  retailBase: 0.02, // 散戶本來就挺現任老闆，相當於這個比例市值的宣傳費
};

export type AdId = 'whisper' | 'front' | 'blitz';
/** 買新聞的三種方案；hit 是股價影響範圍。 */
export const ADS: Record<AdId, { name: string; rate: number; min: number; hit: [number, number]; caught: number; buff: number }> = {
  whisper: { name: '小道消息', rate: 0.004, min: 1000, hit: [0.03, 0.05], caught: 0.1, buff: 0 },
  front: { name: '報紙頭版', rate: 0.01, min: 2500, hit: [0.07, 0.1], caught: 0.2, buff: 0 },
  blitz: { name: '全台連播', rate: 0.016, min: 4000, hit: [0.13, 0.18], caught: 0.25, buff: 0.08 },
};
export const AD_IDS = Object.keys(ADS) as AdId[];
export const MEDIA = {
  windowMs: 12 * HOUR, // 聯手的時間範圍
  allyBonus: 0.35, // 每多一位不同的買家，效果加多少
  allyMax: 2,
  repeat: 0.7, // 同一人重複買，效果打幾折
  capMs: DAY, down: 0.35, up: 0.15, // 玩家公司 24 小時內買來的漲跌上限；電腦公司沒有上限（使用者 2026-12-31：「大家要一直買同一間的好消息，沒有問題啊，但一定會有禿鷹」）
  steep: 0.3, // 電腦公司越買越貴：一天內已經買出 10% 的話，下一則多收市值的 10% × 這個數。只用股票的人連買、聯手買都不會穩賺（scripts/ads.ts）
  buffMs: 12 * HOUR,
  noTradeMs: 0.5 * HOUR, // 買了新聞的人多久不能買賣那檔股票；股價約 20 分鐘反應完
  noLeverMs: DAY, // 買了新聞的人多久不能對那檔開槓桿
  rebound: 1.2, // 被抓包時目標反彈的倍數
  shame: 0.08, // 被抓包時自己公司跌多少
  steal: 0.1, // 壞消息沒被抓到，自己最大的公司搶到客人，營收加多少
  detective: 1000, reveal: 0.6,
  fans: 0.05, fansMs: 4 * HOUR, fansHits: 3, // 全城聲援：被打滿上限或被成功攻擊幾次後，免疫多久、營收加多少；結束後重新算次數
};
/** 抓內線交易（server/ring.ts）：同一組人一個開槓桿、一個買同方向的新聞，平倉有賺算一次。改完跑 node scripts/ads.ts 和 node scripts/ring.ts。 */
export const RING = {
  ms: 2 * DAY, times: 3, // 多久內第幾次就抓，不管是哪一檔（使用者 2026-12-31：「一天三次，然後兩天去紀錄」「不管哪一隻」）
  beforeMs: HOUR / 6, // 開倉前多久內買的新聞也算：先買新聞再馬上開一樣穩賺，等超過 10 分鐘再開就賺不到了；放到半小時的話，看到快報才跟著開的人會常被誤抓
  fine: 0.5, // 沒收這幾次賺的以外，每個人再罰多少（占沒收的幾成）
};
/** 買新聞的費用：看自己和目標兩家市值的幾何平均，小公司打得動大公司，大公司欺負小公司不划算。 */
export const adCost = (id: AdId, mine: number, target: number) => Math.round(Math.max(ADS[id].min, Math.sqrt(Math.max(1, mine) * Math.max(1, target)) * ADS[id].rate));
/** 以小博大：打比自己大的公司更有效，打小的比較弱。 */
export const upset = (mine: number, target: number) => Math.min(1.5, Math.max(0.7, (target / Math.max(1, mine)) ** 0.2));

/** 市場信心、下市與倒閉。只有被攻擊才會掉信心；每個數字都可以單獨調整。 */
export const DOOM = {
  full: 100,
  warn: 30, safe: 50, warnMs: DAY, // 低於 warn 收到下市警告；warnMs 內沒回到 safe 就下市
  heal: 5, // 每天自己恢復多少
  comboMs: 3 * DAY, combo: 0.25, // 幾天內對同一家用過的手法算在一起；每多一種，威力加多少
  perDay: 30, perWay: 6, allDay: 50, // 同一個人一天最多打掉多少、每多一種手法上限加多少；所有人加起來一天最多打掉多少
  ad: { whisper: 3, front: 6, blitz: 9 }, audit: 15, poach: 12, stir: 5, // 壞消息、查稅成功、挖走人才、挑撥各掉多少；重複買同一招不打折，才能一直打到倒
  rally: 20, rallyFee: 0.02, rallyMin: 1000, rallyMs: DAY, // 記者會：恢復多少、費用占市值、多久一次
  fresh: 60, // 換老闆後至少有多少信心
  windMs: 2 * DAY, owe: 1.2, oweMin: 0.2, // 下市後多久要還清；要還的錢＝公司價值 × 外面的股份（至少兩成）× 1.2
  relistMs: 3 * DAY, // 下市後多久才能重新上市
  prize: 0.2, prizeMs: DAY, // 打倒公司的人營收最多加多少、多久
  memoryMs: 7 * DAY, // 幾天內出過手的才算有出力
};
/** 打掉對手市場信心的手法。 */
export const WAYS = { ad: '壞消息', audit: '查稅', stir: '挑撥', poach: '挖角', trick: '小動作' } as const;
export type Way = keyof typeof WAYS;
/** 出手的人最近的紀錄：用過哪些手法、自己今天打掉多少、所有人今天打掉多少；mole：有臥底在裡面，威力更大。 */
export interface Combo { used: Way[]; mine: number; all: number; mole?: boolean }
export const comboPower = (n: number) => 1 + DOOM.combo * Math.max(0, n - 1);
/** 再用一招會打掉多少。搭配越多種，威力越大、每天的上限也越高；所有人加起來也有上限，再多人都不會一個晚上就打倒一間公司。 */
export function blowOf({ used, mine, all, mole }: Combo, way: Way, points: number) {
  const n = new Set([...used, way]).size;
  return Math.max(0, Math.min(points * comboPower(n) * (mole ? 1 + TRICK.moleHit : 1), DOOM.perDay + DOOM.perWay * (n - 1) - mine, DOOM.allDay - all));
}

/** 小動作：六種花個人現金就能用的招。hit：打掉多少市場信心；caught：被發現的機率；費用算法跟買新聞一樣，看兩家公司的規模。 */
export const TRICKS = {
  karen: { name: '派奧客上門', rate: 0.004, min: 1000, hit: 4, caught: 0.3 },
  booze: { name: '請員工喝通宵', rate: 0.004, min: 1000, hit: 4, caught: 0 },
  stars: { name: '一星負評灌爆', rate: 0.005, min: 1500, hit: 4, caught: 0.25 },
  war: { name: '削價大戰', rate: 0.008, min: 2000, hit: 6, caught: 0 },
  mole: { name: '安插臥底', rate: 0.004, min: 1000, hit: 0, caught: 0 },
  plug: { name: '拉掉總電源', rate: 0.02, min: 4000, hit: 8, caught: 0.3 },
} as const;
export type TrickId = keyof typeof TRICKS;
export const TRICK_IDS = Object.keys(TRICKS) as TrickId[];
export const TRICK = {
  again: 1.5, // 奧客、喝通宵、負評：同一個人 24 小時內對同一家再用一次，費用變幾倍；沒有冷卻時間
  tired: 25, tiredMax: 90, // 喝通宵：疲勞加多少；已經這麼累就不能再灌
  brand: 10, brandMin: 5, // 負評：公司形象扣多少；已經這麼低就不能再扣
  shame: 8, // 被抓到，自己最大的公司形象扣多少
  warMs: 12 * HOUR, warCut: 0.25, warOwn: 0.1, warLeast: 0.05, // 削價大戰：對方營收最多扣多少（自己比較小就打折）、自己扣多少、至少要能扣多少才能開
  met: 0.1, metOwn: 0.2, // 對方跟進降價後：對方扣多少、發動的人扣多少
  moleMs: DAY, moleHit: 0.25, huntRate: 0.002, huntMin: 1000, hunt: 0.6, // 臥底：待多久、市場信心多打掉幾成；抓臥底的費用與機率
  plugMs: 2 * HOUR, restMs: DAY, fix: 0.5, // 拉電源：停工多久、同一個人與同一家公司多久一次；發電機的價錢是剩下停工損失的幾成
};
/** 一招要多少錢；times：這 24 小時內對同一家用過幾次。 */
export const trickCost = (id: TrickId, mine: number, target: number, times = 0) => Math.round(Math.max(TRICKS[id].min, Math.sqrt(Math.max(1, mine) * Math.max(1, target)) * TRICKS[id].rate) * TRICK.again ** times);
/** 大家一起壓低一家玩家公司股價的兩招：揪團抵制、放空報告。都不打市場信心，改完跑 node scripts/ganged.ts 和 siege、shortwar。 */
export const GANG = {
  each: 0.04, most: 5, ms: DAY, own: 0.03, // 抵制：每人讓對方營收少多少、最多幾人、多久、參加的人自己少多少
  rate: 0.003, min: 1000, // 參加費：兩家市值幾何平均的幾成、最少多少
  restMs: DAY, // 抵制結束後，多久才能再抵制同一家
  coupon: 0.5, couponLeast: 0.12, couponMin: 1000, // 折扣券＝剩下時間少賺的錢 × coupon；人少時也照營收少這麼多算，免得剛發起就便宜收掉
  stake: 0.01, // 發報告的人至少要做空流通股的幾成
  first: 0.08, next: 0.07, back: 0.02, // 報告登出時跌多少；沒回應或查出問題再跌多少；被拆穿後比原本高多少
  waitMs: 12 * HOUR, stayMs: DAY, // 多久後揭曉；揭曉後股價被影響多久
  fee: 0.01, feeMin: 1500, // 發報告、公開帳本各要多少：流通市值的幾成、最少多少
  win: 0.5, shame: 8, // 公開帳本後拆穿的機率；被拆穿的人公司形象扣多少
  reportRestMs: 2 * DAY, // 揭曉後多久才能再對同一家發報告
  noBuyMs: 2 * DAY, noShortMs: DAY, // 出手的人多久內不能買這檔股票、不能再做空它
  lateMs: 3 * HOUR, // 揭曉前多久就不能做空：老闆沒回應時，結果大家都猜得到
  propMs: 36 * HOUR, // 買過好消息或拆穿報告後多久內不能做空：撐著的股價一定會退
};
/** 削價大戰能搶走對方多少營收：自己比較小就打折。 */
export const warCut = (mine: number, target: number) => Math.round(TRICK.warCut * Math.min(1, Math.sqrt(Math.max(1, mine) / Math.max(1, target))) * 100) / 100;
export const trustAfter = (trust: number, ms: number) => Math.min(DOOM.full, trust + (DOOM.heal * ms) / DAY);

export type PartyId = 'chill' | 'grind';
export const GOV = {
  offline: 4 * HOUR, loan: 0.75, revenue: 0.06, build: 0.2,
  donateMin: 1000, sway: 0.15, swayHalf: 20_000, // 一個人最多影響民調多少；兩黨捐款的差額到 swayHalf 時影響一半
  most: 0.85, // 民調最多到多少；民調就是贏的機率，所以再怎麼領先也有一成五會翻盤（使用者 2026-12-31：75% 根本不可能輸）
  tired: 0.1, tiredMax: 0.3, // 執政黨每連任一次，民調少多少；最多少多少
  everyMs: 3 * DAY, // 幾天選一次
  bonus: 1, // 捐在野黨又選贏，除了當下拿到的，再多拿幾份
  lateMs: DAY, // 選前多久捐的沒有多的那一份
  daily: 0.5, // 每天第一次操作送的人情；要有上市滿 12 小時的公司，免得開小號領
  keep: 0.8, // 每次選舉後人情留下幾成
  audit: 3, shield: 2, contract: 3, bailout: 4, // 花費的人情
  auditWin: 0.7, auditDirty: 0.2, auditHours: 6, auditCap: 0.05, auditHit: 0.06, auditBuff: 0.1, buffMs: 12 * HOUR, auditMax: 2, auditMs: DAY, // 每家公司 auditMs 內最多被查稅成功幾次；同一人這段時間也只能檢舉同一家一次
 
  shieldMs: 2 * DAY, contractPct: 0.2,
  bailoutMs: 2 * DAY, bailoutRestMs: 14 * DAY, // 紓困：催收延後，期間不計息；不減本金
  gemFavor: 2, // 用鑽石捐一次拿到的人情
};
/** 政府的新招：四招打人的，加上部長、法案、爆料。都不打市場信心。 */
export const DECREE = {
  digName: '門口在挖馬路', dig: 0.15, digMs: 12 * HOUR, rush: 0.5, rushMin: 500, // 催工費＝剩下時間少賺的錢 × rush
  squeeze: 2, squeezeMs: DAY, // 金管會關切：利息變幾倍，多久不能借錢
  summonMs: 6 * HOUR, sick: 1, // 傳喚多久；請病假花幾點人情
  rootMs: 6 * HOUR, // 剛找的靠山多久內拔不掉
  rest: { dig: DAY, squeeze: 2 * DAY, summon: DAY, uproot: 0 }, // 同一個目標多久以後才能再被打一次
  minister: 1, // 部長用人情每次少花幾點
  law: 2, voteMs: 12 * HOUR, lawMs: DAY, lawRestMs: 3 * DAY, tax: 0.1, rich: 3, over: 0.1,
  leak: 0.05, leakFail: 0.3, leakCap: 0.15, leakMin: 5000, leakRate: 0.005, // 爆料：民調幾成、被打臉的機率、每一黨合計上限、最低費用、身家幾成
};
export type StrikeId = 'dig' | 'squeeze' | 'summon' | 'uproot';
/** what：打中會怎樣；save：對方怎麼躲。 */
export const STRIKES: Record<StrikeId, { name: string; cost: number; what: [string, string][]; save: string }> = {
  dig: { name: '門口挖馬路', cost: 3, what: [['對方營收', `−${DECREE.dig * 100}%`], ['時間', `${DECREE.digMs / HOUR} 小時`]], save: '花公司現金催工' },
  squeeze: { name: '金管會關切', cost: 3, what: [['對方借錢', '不行'], ['對方貸款利息', `×${DECREE.squeeze}`], ['時間', `${DECREE.squeezeMs / HOUR} 小時`]], save: '先還清貸款' },
  summon: { name: '傳喚老闆質詢', cost: 4, what: [['對方買新聞', '不行'], ['對方檢舉別人', '不行'], ['時間', `${DECREE.summonMs / HOUR} 小時`]], save: `花 ${DECREE.sick} 點人情請病假` },
  uproot: { name: '拔樁', cost: 2, what: [['對方的靠山', '拿掉'], ['沒有靠山', '白忙一場']], save: `剛找的靠山 ${DECREE.rootMs / HOUR} 小時內拔不掉` },
};
export const STRIKE_IDS = Object.keys(STRIKES) as StrikeId[];
export type LawId = 'tax' | 'over';
export const LAWS: Record<LawId, { name: string; what: [string, string][] }> = {
  tax: { name: '富人稅', what: [[`總資產前 ${DECREE.rich} 名的公司`, `營收 −${DECREE.tax * 100}%`]] },
  over: { name: '全民加班', what: [['全城的公司', `營收 +${DECREE.over * 100}%`]] },
};
export const LAW_IDS = Object.keys(LAWS) as LawId[];
/** 執政的好處：名稱與數字分開，畫面一行一項；數字都從 GOV 帶出，改規則時畫面會跟著變。 */
export const PARTIES: Record<PartyId, { name: string; post: string; slogan: string; perks: [string, string][] }> = {
  chill: { name: '躺著賺黨', post: '午睡部長', slogan: '能躺著賺，就不要站著賺。', perks: [['離線多累積', `${GOV.offline / HOUR} 小時`], ['貸款利率', `打 ${Math.round(GOV.loan * 100)} 折`]] },
  grind: { name: '衝衝衝黨', post: '加班部長', slogan: '先衝再說，方向之後再決定。', perks: [['全城營收', `+${Math.round(GOV.revenue * 100)}%`], ['加蓋快', `${Math.round(GOV.build * 100)}%`]] },
};
/** 這一屆累計獻金換人情；拆成很多筆不會比較多。身家越大，一點人情越貴。 */
export const favorOf = (total: number, worth: number) => Math.sqrt(Math.max(0, total) / Math.max(1000, worth * 0.001));

/** 結盟：基本加成，加上盟友持有對方股份的比例（每 1% 股份再 +1%）。 */
export const PACT = { bonus: 0.02, perShare: 1, cap: 0.1, max: 3, idleMs: 7 * DAY, betray: 0.12, betrayMs: DAY, offerMs: 2 * DAY };

/** 黑馬：總資產低於活躍玩家平均就有加成，落後越多加越多，最多 +50%；每天 00:00 算一次，固定一整天。 */
export const dogBonus = (mine: number, average: number) => Math.round(Math.min(0.5, Math.max(0, 0.5 * (1 - mine / Math.max(1, average)))) * 100) / 100;
export const DOG_ACTIVE = 3 * DAY; // 幾天內上線過才算活躍
export const DOG_MIN = 0.25; // 加成到這個數才算黑馬，享有抉擇與人情的優惠
export const DOG_WIN = 1.5; // 黑馬賭贏時多拿幾倍

/** 上市的好處：招牌加成；老闆持股低於一半（可能被搶）再加。 */
export const LISTED = { sign: 0.2, open: 0.1 };

/** 全城有幾位：傳說只有一位，史詩每兩位玩家一位，稀有不限量。 */
export const copiesOf = (rarity: 'R' | 'SR' | 'SSR', players: number) => (rarity === 'R' ? Infinity : rarity === 'SSR' ? 1 : Math.max(1, Math.ceil(players / 2)));

// ───────── 鑽石 ─────────

/** 鑽石價。 */
export const GEMS = { pass: 300, sprint: 30, finish: 20, insure: 80, donate: 30, rename: 10 };
/** 每天最多用幾次。 */
export const GEM_DAILY = { ad: 1, donate: 1, sprint: 2, finish: 3, insure: 1, pass: 1 } as const;
export const SHOP = { passMs: 30 * DAY, passBonus: 0.2, passHours: 6, sprintPct: 0.3, sprintHours: 4, gems: 5 };
/** 用鑽石買新聞：跟現金價一樣看公司規模，規模每大一倍貴五成。 */
export const gemAd = (id: AdId, cost: number) => Math.round({ whisper: 10, front: 25, blitz: 40 }[id] * Math.max(1, (cost / ADS[id].min) ** 0.585));

/** 週排行分三組，用週一開始時的身家跟全城平均比。 */
export const LEAGUES = [{ name: '大戶組', about: '身家高於平均' }, { name: '中堅組', about: '平均的四分之一以上' }, { name: '黑馬組', about: '低於平均的四分之一' }];
export const leagueOf = (worth: number, average: number) => (worth >= average ? 0 : worth >= average / 4 ? 1 : 2);

/** 玩家自己取的名字可能已經有「集團」兩個字。 */
export const groupTitle = (name: string) => (name.endsWith('集團') ? name : `${name}集團`);
