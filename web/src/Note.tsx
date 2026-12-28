// 記事本外觀的外框，還有老闆鍵：按 Esc 馬上換成會議紀錄，再按一次回來。
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ask } from './Modal.tsx';
import { setNote, setTone, type Tone } from './skin.ts';
import { recall, remember, useStore } from './store.ts';

const day = (n: number) => { const d = new Date(Date.now() + n * 86_400_000); return `${d.getMonth() + 1}/${d.getDate()}`; };
const sample = () => `${day(0)} 例會

出席：全員

一、上週進度
  - 報表格式已調整，等主管確認
  - 客戶回饋整理到共用資料夾
  - 測試環境帳號重新申請中

二、本週待辦
  - [ ] 整理盤點清單
  - [ ] 更新專案時程表
  - [x] 回覆廠商報價信
  - [ ] 準備下次簡報

三、其他
  - 請假單提早送
  - 印表機送修，先用三樓那台

下次會議：${day(7)} 10:00
`;

const full = () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
const TONES: [Tone, string][] = [['light', '淺色'], ['dark', '深色'], ['auto', '使用系統設定']];
function Frame({ memo, onMemo, where, count }: { memo: boolean; onMemo: () => void; where: string; count: number }) {
  const view = useId(), tone = useStore((s) => s.tone);
  const back = async () => { if (await ask({ title: '換回原本的外觀？', text: '之後可以在「紀錄」頁或「？」再換成記事本。', yes: '換回原本的' })) setNote(false); };
  return (
    <>
      <div className="np-title"><img src="/note.svg" alt="" /><span className="np-tab">工作紀錄.txt<i aria-hidden="true">✕</i></span><button className="np-plus" onClick={onMemo} aria-label="切換會議紀錄">＋</button>
        <span className="np-win"><button onClick={onMemo} aria-label="切換會議紀錄">─</button><button onClick={full} aria-label="全螢幕">☐</button><button onClick={onMemo} aria-label="切換會議紀錄">✕</button></span></div>
      <div className="np-menu"><button onClick={onMemo}>檔案</button><button onClick={onMemo}>編輯</button><button popoverTarget={view}>檢視</button></div>
      <div id={view} popover="auto" className="np-view">
        {TONES.map(([k, label]) => <button key={k} popoverTarget={view} popoverTargetAction="hide" aria-pressed={tone === k} onClick={() => setTone(k)}>{label}</button>)}
        {!memo && <><hr /><button popoverTarget={view} popoverTargetAction="hide" onClick={() => void back()}>換回原本的外觀</button></>}
      </div>
      <div className="np-stat"><span>{where}</span><span>{count.toLocaleString('zh-TW')} 個字元</span><span>100%</span><span>Windows (CRLF)</span><span>UTF-8</span></div>
    </>
  );
}

/** 開著會議紀錄時重新整理（遊戲更新時會自己發生），回來還是會議紀錄。 */
const wasOpen = () => { try { return sessionStorage.getItem('memo-open') === '1'; } catch { return false; } };
const keepOpen = (on: boolean) => { try { sessionStorage.setItem('memo-open', on ? '1' : '0'); } catch { /* 記不住就算了 */ } };

export function NoteSkin() {
  const [memo, setMemo] = useState(wasOpen), [text, setText] = useState(() => recall('memo') ?? sample()), box = useRef<HTMLDialogElement>(null), online = useStore((s) => s.online);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault(); e.stopImmediatePropagation(); // 不要讓遊戲的視窗也跟著關掉，回來時才會停在原本的地方
      if (!e.repeat) setMemo((x) => !x); // 按住不放也不會跳回來
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle('memo', memo);
    keepOpen(memo);
    if (!memo) return;
    const d = box.current!, input = d.querySelector('textarea')!;
    d.showModal(); input.focus();
    // 這時遊戲又跳出視窗的話，會議紀錄要搶回最上層，不然不能打字
    const watch = new MutationObserver((list) => { if (!list.some((m) => m.target !== d && (m.target as HTMLDialogElement).open)) return; const at = input.selectionStart; d.close(); d.showModal(); input.focus(); input.setSelectionRange(at, at); });
    watch.observe(document.getElementById('root')!, { subtree: true, attributes: true, attributeFilter: ['open'] });
    return () => { watch.disconnect(); document.documentElement.classList.remove('memo'); };
  }, [memo]);
  const flip = () => setMemo((x) => !x), lines = text.split('\n').length;
  return (
    <>
      <div className="np"><Frame memo={false} onMemo={flip} where={online ? '第 1 行，第 1 欄' : '連線中斷，重新連接中…'} count={1284} /></div>
      {memo && createPortal(
        <dialog ref={box} className="np np-memo" aria-label="會議紀錄" onCancel={(e) => e.preventDefault()}>
          <Frame memo onMemo={flip} where={`第 ${lines} 行，第 1 欄`} count={text.length} />
          <textarea aria-label="會議紀錄內容" spellCheck={false} value={text} onChange={(e) => { setText(e.target.value); remember('memo', e.target.value); }} />
        </dialog>, document.body)}
    </>
  );
}
