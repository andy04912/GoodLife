// 老闆月卡的專屬外觀：秘書的長相和大樓的樣子。只有外觀，不影響任何數字。
export type AideId = 'lin' | 'an' | 'zhou' | 'mimi' | 'zero';
export const AIDES: Record<AideId, { name: string; job: string; say: string }> = {
  lin: { name: '林秘書', job: '首席秘書', say: '行程排好了，就差老闆本人。' },
  an: { name: '小安', job: '新人助理', say: '好的！收到！……請問是哪一件？' },
  zhou: { name: '周管家', job: '老派管家', say: '茶泡好了，麻煩也處理好了。' },
  mimi: { name: '喵特助', job: '貓界特助', say: '蓋章可以，先給罐罐。' },
  zero: { name: '零號', job: '機器人秘書', say: '老闆離線，我沒有離線。' },
};
export const AIDE_IDS = Object.keys(AIDES) as AideId[];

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
