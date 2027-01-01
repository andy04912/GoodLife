// 老闆月卡的秘書與大樓外觀。沒有月卡也能打開來看，底部按鈕改成買月卡。
import { useState } from 'react';
import type { AideLog } from '../../shared/api.ts';
import { GEMS } from '../../shared/arena.ts';
import { AIDES, AIDE_IDS, TOWERS, TOWER_IDS, type AideId, type TowerId } from '../../shared/perks.ts';
import { AideFace } from './Emblem.tsx';
import { openModal, report } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { act, get, int, span, useStore } from './store.ts';

// 縮圖是用遊戲裡的 3D 大樓拍的，改了 scene/skins.ts 要重拍：scripts/play/looks.mjs
const SHOTS = import.meta.glob<string>('./towers/*.webp', { eager: true, query: '?url', import: 'default' });
const Shot = ({ id }: { id: TowerId }) => <img className="pic" src={SHOTS[`./towers/${id || 'plain'}.webp`]} alt="" />;
const useVip = () => useStore((s) => s.me!.passUntil > s.now);

/** 有月卡就是關閉，沒有就是買月卡；買完這個視窗直接可以用。 */
function PassFoot({ close }: { close: (ok: boolean) => void }) {
  const vip = useVip(), gems = useStore((s) => s.me!.gems), [busy, setBusy] = useState(false), lack = GEMS.pass - gems;
  if (vip) return <Foot kind="one"><button className="cta big ghost" onClick={() => close(true)}>關閉</button></Foot>;
  const buy = async () => { setBusy(true); const r = await act('shop/pass'); setBusy(false); if (r) void report('月卡生效！'); };
  return <Foot><button className="cta big ghost" onClick={() => close(false)}>關閉</button><button data-go className="cta big" disabled={busy || lack > 0} onClick={() => void buy()}>{lack > 0 ? `月卡還差 ${int(lack)} 鑽` : `買老闆月卡 ${GEMS.pass} 鑽`}</button></Foot>;
}

/** 秘書做過的事，一行一件。 */
export function AideList({ list }: { list: AideLog[] }) {
  const firms = useStore((s) => s.me!.studios), now = useStore((s) => s.now);
  return <ul className="aidelog">{list.map((x, i) => <li key={`${x.t}-${i}`}><span>{x.text}<small>{firms.length > 1 && `${firms.find((f) => f.id === x.companyId)?.name ?? '以前的公司'}・`}{span(Math.max(60_000, now - x.t))}前</small></span><b>{x.cost > 0 ? `−${int(x.cost)}` : x.gain > 0 ? `+${int(x.gain)}` : '沒花錢'}</b></li>)}</ul>;
}

function AideBox({ close }: { close: (ok: boolean) => void }) {
  const aide = useStore((s) => s.me!.aide), vip = useVip(), [tried, setTried] = useState<AideId>(aide.look), look = vip ? aide.look : tried, who = AIDES[look];
  const choose = (id: AideId) => { if (vip) void act('aide/set', { look: id }); else setTried(id); };
  const flip = (k: 'offer' | 'renew', label: string, note: string) => <label className="toggle"><input type="checkbox" disabled={!vip} checked={aide[k]} onChange={(e) => void act('aide/set', { [k]: e.target.checked })} />{label}<small>{note}</small></label>;
  return (
    <div className="aide">
      <div className="aidewho"><AideFace key={look} id={look} /><div><b>{who.name}</b><small>{who.job}</small><p>「{who.say}」</p></div></div>
      <div className="aidepick" role="group" aria-label="換秘書">{AIDE_IDS.map((id) => <button key={id} aria-pressed={id === look} onClick={() => choose(id)}><AideFace id={id} /><small>{AIDES[id].name}</small></button>)}</div>
      <h3>老闆沒空時，自動處理</h3>
      <div className="prefs">
        {flip('offer', '突發抉擇選穩的', '快過期還沒選才處理，不花錢')}
        {flip('renew', '人才合約到期前續約', '可能不續約的人才處理，花公司現金')}
      </div>
      {vip && <><h3>處理紀錄</h3>{aide.log.length ? <AideList list={aide.log} /> : <p className="hint">還沒有需要處理的事</p>}</>}
      <PassFoot close={close} />
    </div>
  );
}
export const openAide = () => void openModal({ title: '我的秘書', wide: true, body: (close) => <AideBox close={close} /> });

function TowerBox({ at, close }: { at: number; close: (ok: boolean) => void }) {
  const firm = useStore((s) => s.me!.studios.find((c) => c.id === at)), vip = useVip(), [busy, setBusy] = useState(false), [tried, setTried] = useState<TowerId>('');
  const now = vip ? firm?.tower ?? '' : tried;
  const choose = async (id: TowerId) => { if (!vip || !firm) return setTried(id); if (id === now) return; setBusy(true); await act('studio/tower', { at, tower: id }); setBusy(false); };
  return (
    <div className="towers">
      <ul>{[...TOWER_IDS.filter(Boolean), '' as const].map((id) => <li key={id}><button disabled={busy} aria-pressed={id === now} onClick={() => void choose(id)}><Shot id={id} /><b>{TOWERS[id].name}</b><small>{TOWERS[id].about}</small>{vip && id === now && <em>使用中</em>}</button></li>)}</ul>
      <PassFoot close={close} />
    </div>
  );
}
/** 換目前這間公司的外觀；別人在街上也看得到。 */
export const openTower = () => { const c = get().me!.studio; void openModal({ title: c ? `「${c.name}」的大樓外觀` : '大樓外觀', wide: true, body: (close) => <TowerBox at={c?.id ?? 0} close={close} /> }); };

/** 公司頁：有月卡才出現。 */
export function PerkCard() {
  const vip = useVip(), aide = useStore((s) => s.me!.aide), tower = useStore((s) => s.me!.studio!.tower);
  if (!vip) return null;
  return <div className="perks"><button onClick={openAide}><AideFace key={aide.look} id={aide.look} /><span><small>我的秘書</small><b>{AIDES[aide.look].name}</b></span></button><button onClick={openTower}><Shot id={tower} /><span><small>大樓外觀</small><b>{TOWERS[tower].name}</b></span></button></div>;
}
