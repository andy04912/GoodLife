// 刪檔封測的公告，還有邀請連結帶來的邀請碼。
import { useEffect } from 'react';
import { ARENA } from '../../shared/arena.ts';
import { BETA } from '../../shared/beta.ts';
import { DAY } from '../../shared/economy.ts';
import { openModal } from './Modal.tsx';
import { recall, remember, span, useStore } from './store.ts';
import { Facts2 } from './Table.tsx';

/** 網址後面的 #invite=邀請碼。放在 # 後面，不會傳到伺服器或留在紀錄裡。 */
export let invited = new URLSearchParams(location.hash.slice(1)).get('invite') ?? '';
/** 登入後就忘掉，登出時才會回到登入畫面。 */
export const forgetInvite = () => { if (!invited) return; invited = ''; const hash = new URLSearchParams(location.hash.slice(1)); hash.delete('invite'); const rest = hash.toString(); history.replaceState(null, '', location.pathname + (rest && `#${rest}`)); };

const dateOf = (t: number) => new Date(t).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const ending = () => (BETA.ends === null ? '還沒決定，會先公告' : dateOf(BETA.ends));

/** 登入頁：註冊之前就要知道資料會清空。 */
export const BetaNote = () => BETA.on && <div className="betanote"><b>刪檔封測中</b><span>封測結束後，帳號和進度會全部清空。</span>{BETA.ends !== null && <span>結束時間：{ending()}</span>}</div>;

export const openBeta = () => void openModal({
  title: '刪檔封測中',
  body: (close) => (
    <>
      <Facts2 rows={[
        ['結束時間', ending()],
        ['結束後', '帳號和進度全部清空'],
        ['新人保護', `註冊後 ${ARENA.rookieMs / DAY} 天內不會被攻擊`],
        ['忘記密碼', '沒辦法找回，要重新註冊'],
        ['遇到問題', '截圖傳給邀請你的人'],
      ]} />
      <div className="acts one"><button data-go className="cta big" onClick={() => close(true)}>知道了</button></div>
    </>
  ),
});
/** 每個人看一次；結束時間有變就再看一次。之後可以從「？」再打開。 */
export function BetaNews() {
  useEffect(() => {
    const seen = `${BETA.season}:${BETA.ends}`;
    if (!BETA.on || recall('beta') === seen) return;
    remember('beta', seen);
    openBeta();
  }, []);
  return null;
}

/** 最後三天在最上面倒數。 */
export function BetaAlarm() {
  const left = useStore((s) => (BETA.on && BETA.ends !== null ? Math.floor((BETA.ends - s.now) / 60_000) * 60_000 : Infinity));
  if (left > 3 * DAY) return null;
  return <button className="alarm" onClick={openBeta}>{left > 0 ? `封測剩 ${span(left)}，結束後會清空` : '封測已經結束，資料隨時會清空'}</button>;
}
