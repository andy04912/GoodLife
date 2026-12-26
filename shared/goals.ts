// 每日任務與成就，獎勵都是鑽石。
import { TALENTS } from './talents.ts';

export interface Stats { collect: number; grow: number; trade: number; decide: number; scout: number; hire: number; win: number; lose: number; build: number; dividend: number; borrow: number; poach: number; won: number; sign: number; ad: number; donate: number; favor: number; pact: number; betray: number; deal: number; fight: number; conquer: number; defend: number }
export const newStats = (): Stats => ({ collect: 0, grow: 0, trade: 0, decide: 0, scout: 0, hire: 0, win: 0, lose: 0, build: 0, dividend: 0, borrow: 0, poach: 0, won: 0, sign: 0, ad: 0, donate: 0, favor: 0, pact: 0, betray: 0, deal: 0, fight: 0, conquer: 0, defend: 0 });

export const TASKS: { key: keyof Stats; goal: number; text: string }[] = [
  { key: 'collect', goal: 2, text: '收成 2 次' },
  { key: 'grow', goal: 3, text: '招募或升級部門 3 次' },
  { key: 'trade', goal: 2, text: '買賣股票 2 次' },
  { key: 'decide', goal: 1, text: '做一次突發抉擇' },
  { key: 'scout', goal: 1, text: '跟一位人才談條件' },
];
export const TASKS_PER_DAY = 3, TASK_REWARD = 2, TASK_BONUS = 4; // 全部完成再加 TASK_BONUS
/** 同一位玩家同一天的任務固定。 */
export const tasksOf = (userId: number, day: number) => {
  const start = (userId * 7 + day * 3) % TASKS.length, step = 1 + ((userId + day) % 2);
  return Array.from({ length: TASKS_PER_DAY }, (_, i) => (start + i * step) % TASKS.length);
};

export interface Progress { stats: Stats; floors: number; staff: number; listed: boolean; worth: number; crowns: number; busts: number; cards: number; ssr: number; maxStar: number; holdings: number }
export interface Goal { id: string; name: string; text: string; reward: number; done: (p: Progress) => boolean }
const g = (id: string, name: string, text: string, reward: number, done: Goal['done']): Goal => ({ id, name, text, reward, done });
export const GOALS: Goal[] = [
  g('hire1', '不再孤單', '招募第一名員工', 5, (p) => p.stats.hire >= 1),
  g('staff10', '小有規模', '公司達到 10 人', 10, (p) => p.staff >= 10),
  g('staff25', '叫不出名字了', '公司達到 25 人', 15, (p) => p.staff >= 25),
  g('floor3', '往上長', '大樓蓋到 3 層', 5, (p) => p.floors >= 3),
  g('floor6', '看得到夜景', '大樓蓋到 6 層', 15, (p) => p.floors >= 6),
  g('floor10', '擋到別人的夜景', '大樓蓋到 10 層', 25, (p) => p.floors >= 10),
  g('ipo', '敲鐘', '公司上市', 15, (p) => p.listed),
  g('collect10', '按到手痠', '收成 10 次', 5, (p) => p.stats.collect >= 10),
  g('collect100', '收成達人', '收成 100 次', 25, (p) => p.stats.collect >= 100),
  g('trade1', '第一次就上手', '完成第一筆買賣', 5, (p) => p.stats.trade >= 1),
  g('trade50', '手癢', '買賣 50 次', 15, (p) => p.stats.trade >= 50),
  g('hold5', '雞蛋分籃', '同時持有 5 家公司', 10, (p) => p.holdings >= 5),
  g('worth30', '三十萬俱樂部', '淨資產達到 30 萬', 5, (p) => p.worth >= 3e5),
  g('worth100', '百萬富翁', '淨資產達到 100 萬', 15, (p) => p.worth >= 1e6),
  g('worth500', '全城側目', '淨資產達到 500 萬', 25, (p) => p.worth >= 5e6),
  g('win1', '運氣也是實力', '賭贏一次突發抉擇', 5, (p) => p.stats.win >= 1),
  g('win10', '賭神本人', '賭贏 10 次突發抉擇', 15, (p) => p.stats.win >= 10),
  g('lose5', '越挫越勇', '賭輸 5 次突發抉擇', 10, (p) => p.stats.lose >= 5),
  g('bust1', '脫褲之後', '第一次倒閉', 25, (p) => p.busts >= 1),
  g('crown1', '金冠加身', '拿下一次週冠軍', 25, (p) => p.crowns >= 1),
  g('card5', '伯樂', '和 5 位人才合作過', 5, (p) => p.cards >= 5),
  g('card15', '人才濟濟', '和 15 位人才合作過', 15, (p) => p.cards >= 15),
  g('cardall', '全員到齊', '和全部人才合作過', 50, (p) => p.cards >= TALENTS.length),
  g('ssr1', '傳說降臨', '請到第一位傳說人才', 10, (p) => p.ssr >= 1),
  g('star5', '栽培有成', '把一位人才帶到五星', 15, (p) => p.maxStar >= 5),
];
