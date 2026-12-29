// 公測的說明，還有邀請連結帶來的邀請碼。
import { useEffect } from 'react';
import { openModal } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { recall, remember } from './store.ts';
import { Facts2 } from './Table.tsx';

/** 網址後面的 #invite=邀請碼。放在 # 後面，不會傳到伺服器或留在紀錄裡。 */
export let invited = new URLSearchParams(location.hash.slice(1)).get('invite') ?? '';
/** 登入後就忘掉，登出時才會回到登入畫面。 */
export const forgetInvite = () => { if (!invited) return; invited = ''; const hash = new URLSearchParams(location.hash.slice(1)); hash.delete('invite'); const rest = hash.toString(); history.replaceState(null, '', location.pathname + (rest && `#${rest}`)); };

/** 登入頁的一行說明。 */
export const BetaNote = () => <div className="betanote"><b>公測中</b><span>帳號和進度都會保留。</span></div>;

export const openBeta = () => void openModal({
  title: '公測中',
  body: (close) => (
    <>
      <Facts2 rows={[
        ['帳號和進度', '都會保留，不會清空'],
        ['忘記密碼', '沒辦法找回，要重新註冊'],
        ['遇到問題', '截圖傳給邀請你的人'],
      ]} />
      <Foot kind="one"><button data-go className="cta big" onClick={() => close(true)}>知道了</button></Foot>
    </>
  ),
});
/** 這台裝置看過以前「結束後會清空」的公告（記成「季數:結束時間」），就更正一次；新玩家不會看到。之後可以從「設定」的「玩法說明」再打開。 */
export function BetaNews() {
  useEffect(() => {
    if (!recall('beta')?.includes(':')) return;
    remember('beta', 'open');
    openBeta();
  }, []);
  return null;
}
