// 用真錢買鑽石的包裝。價格只看這裡，玩家送來的只有包裝代號；改價不影響已經成立的訂單。
export interface Pack { id: string; gems: number; twd: number }
export const PACKS: Pack[] = [
  { id: 'a', gems: 100, twd: 50 },
  { id: 'b', gems: 330, twd: 150 }, // 剛好買一張老闆月卡，再加一張衝刺券
  { id: 'c', gems: 720, twd: 300 },
  { id: 'd', gems: 1600, twd: 600 },
];
/** 跟最小包比，同樣的錢多拿幾成。 */
export const extraOf = (p: Pack) => Math.round((p.gems / p.twd / (PACKS[0]!.gems / PACKS[0]!.twd) - 1) * 100);
