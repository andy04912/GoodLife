// 設定視窗：左上角（手機在右上角）的齒輪打開。各種設定都收在這裡，一行一項，按鈕和勾選都靠右。
import { AIDES } from '../../shared/perks.ts';
import { openAide } from './Aide.tsx';
import { openHelp } from './Guide.tsx';
import { InstallButton } from './Install.tsx';
import { openModal, tell } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { PushToggle } from './push.tsx';
import { RELEASES, VERSION } from './releases.ts';
import { renameUser } from './Rename.tsx';
import { canNote, setNote, setTone, type Tone } from './skin.ts';
import { act, logout, setLow, useStore } from './store.ts';
import { Points } from './Table.tsx';
import { Icon } from './ui.tsx';

export const TONES: [Tone, string][] = [['light', '淺色'], ['dark', '深色'], ['auto', '使用系統設定']];
const wearNote = (on: boolean) => { setNote(on); if (on) void tell('已經換成記事本', [{ text: '按 Esc：馬上變成會議紀錄', tone: 'up' }, { text: '再按 Esc：回到剛剛的畫面', tone: 'up' }, { text: '按 F11：全螢幕，看不到網址', tone: 'up' }]); };

/** 每一版改了什麼，最新的在最上面。 */
const openReleases = () => void openModal({
  title: '更新紀錄', wide: true,
  body: (close) => (
    <>
      <div className="releases">{RELEASES.map((r, i) => <section key={VERSION - i}><h3>第 {VERSION - i} 版<small>{r.date}</small></h3><Points list={r.list} /></section>)}</div>
      <Foot kind="one"><button className="cta big ghost" onClick={() => close(true)}>關閉</button></Foot>
    </>
  ),
});

function Settings({ close }: { close: (ok: boolean) => void }) {
  const me = useStore((s) => s.me), low = useStore((s) => s.low), note = useStore((s) => s.note), tone = useStore((s) => s.tone), now = useStore((s) => s.now);
  if (!me) return null;
  const loans = me.studios.filter((s) => s.loan.owed > 0);
  return (
    <>
      <div className="prefs">
        <button onClick={() => { close(true); openHelp(); }}>玩法說明<em>›</em></button>
        <button onClick={() => renameUser(me.name)}>改玩家名稱<em>{me.name} ›</em></button>
        {me.passUntil > now && <button onClick={openAide}>我的秘書<em>{AIDES[me.aide.look].name} ›</em></button>}
        {(note || canNote()) && <label className="toggle"><input type="checkbox" checked={note} onChange={(e) => wearNote(e.target.checked)} />記事本外觀</label>}
        {note && <div>深淺<span className="seg">{TONES.map(([k, label]) => <button key={k} aria-pressed={tone === k} onClick={() => setTone(k)}>{label}</button>)}</span></div>}
        <PushToggle />
        <label className="toggle"><input type="checkbox" checked={low} onChange={(e) => setLow(e.target.checked)} />省電模式<small>停止動畫，手機發燙時可以開</small></label>
        <label className="toggle"><input type="checkbox" checked={me.guard} onChange={(e) => void act('talent/guard', { on: e.target.checked })} />自動加薪留人<small>沒空處理時才加</small></label>
        {loans.map((s) => <label key={s.id} className="toggle"><input type="checkbox" checked={s.loan.autoPay} onChange={(e) => void act('bank/auto', { at: s.id, on: e.target.checked })} />收成時自動還款{me.studios.length > 1 && <small>{s.name}</small>}</label>)}
        <InstallButton arrow />
        <button onClick={openReleases}>目前版本<em>第 {VERSION} 版，看更新紀錄 ›</em></button>
        <button onClick={() => { close(true); void logout(); }}>登出<em>›</em></button>
      </div>
      <Foot kind="one"><button className="cta big ghost" onClick={() => close(true)}>關閉</button></Foot>
    </>
  );
}
export const openSettings = () => void openModal({ title: '設定', body: (close) => <Settings close={close} /> });
export const GearButton = () => <button className="gearbtn" onClick={openSettings} aria-label="設定"><Icon name="gear" /></button>;
