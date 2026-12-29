// 花鑽石改名：公司名稱與玩家名稱共用一個視窗。
import { useId, useState, type ReactNode } from 'react';
import type { StudioView } from '../../shared/api.ts';
import { GEMS } from '../../shared/arena.ts';
import { openModal, report } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { Points } from './Table.tsx';
import { act, useStore } from './store.ts';

interface About { path: string; label: string; now: string; max: number; at?: number; note?: ReactNode; done: (name: string) => string }
function RenameForm({ a, close }: { a: About; close: (ok: boolean) => void }) {
  const form = useId(), gems = useStore((s) => s.me?.gems ?? 0), [raw, setRaw] = useState(a.now), [busy, setBusy] = useState(false), name = raw.trim(), size = [...name].length, short = GEMS.rename - gems;
  const save = async () => {
    setBusy(true);
    if (await act(a.path, { name, ...(a.at && { at: a.at }) })) { report('改名成功', false, { text: a.done(name) }); close(true); }
    setBusy(false);
  };
  return (
    <form id={form} className="amount" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {a.note && <div className="says">{a.note}</div>}
      <input autoFocus aria-label={a.label} value={raw} maxLength={a.max} placeholder={`2 到 ${a.max} 個字`} autoComplete="off" onFocus={(e) => e.target.select()} onChange={(e) => setRaw(e.target.value)} />
      <Foot><button type="button" className="cta big ghost" onClick={() => close(false)}>取消</button><button form={form} className="cta big" disabled={busy || short > 0 || size < 2 || name === a.now}>{short > 0 ? `還差 ${short} 鑽` : `改名（${GEMS.rename} 鑽）`}</button></Foot>
    </form>
  );
}
const open = (title: string, a: About) => void openModal({ title, body: (close) => <RenameForm a={a} close={close} /> });

export const renameCompany = (s: StudioView) => open('改公司名稱', { path: 'studio/rename', label: '公司名稱', now: s.name, max: 8, at: s.id, done: (name) => `公司現在叫「${name}」` });
export const renameUser = (now: string) => open('改玩家名稱', { path: 'user/rename', label: '玩家名稱', now, max: 10, note: <Points list={['這也是你的登入帳號', '改完要用新名字登入', '密碼不變']} />, done: (name) => `下次登入請輸入「${name}」` });
