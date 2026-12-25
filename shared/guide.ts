// 新手教學的步驟。完成與否由伺服器依照實際做過的事判斷，畫面只負責指路。
export const GUIDE = ['found', 'hire', 'draw', 'team', 'build', 'trade', 'collect'] as const;
export type GuideStep = (typeof GUIDE)[number];
export const GUIDE_REWARD = 5; // 全部做完送幾份履歷
