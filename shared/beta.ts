// 刪檔封測：結束後所有帳號與進度都會清空。
export const BETA = {
  on: true,
  /** 第幾季。加 1 再上線，伺服器啟動時就會把目前的資料收進資料庫的 season_舊季數，所有人重新開始。 */
  season: 1,
  /** 封測什麼時候結束，例如 Date.parse('2027-01-18T22:00:00+08:00')；null＝還沒決定。只用來公告，時間到不會自己清空。 */
  ends: null as number | null,
};
