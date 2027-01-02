// 老闆月卡的大樓外觀。只有外觀，不影響任何數字。
/** '' 是原本的大樓，沒有月卡也能用。 */
export type TowerId = '' | 'gold' | 'neon' | 'garden' | 'palace';
export const TOWERS: Record<TowerId, { name: string; about: string }> = {
  '': { name: '原本的大樓', about: '白色樓板、金色收邊' },
  gold: { name: '黃金大樓', about: '金圓頂、噴泉和會轉的大金幣' },
  neon: { name: '霓虹大樓', about: '流動燈管、全像地球和探照燈' },
  garden: { name: '櫻花大樓', about: '滿屋頂櫻花、瀑布和飄落的花瓣' },
  palace: { name: '宮殿大樓', about: '翹角大屋頂、石獅和滿街燈籠' },
};
export const TOWER_IDS = Object.keys(TOWERS) as TowerId[];
