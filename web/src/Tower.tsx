// 老闆月卡的大樓外觀。沒有月卡也能打開來看，底部按鈕改成買月卡。
import { useState } from 'react';
import { GEMS } from '../../shared/arena.ts';
import { TOWERS, TOWER_IDS, type TowerId } from '../../shared/perks.ts';
import { openModal, report } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { act, get, int, useStore } from './store.ts';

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
export function TowerCard() {
  const vip = useVip(), tower = useStore((s) => s.me!.studio!.tower);
  return vip && <button className="look" onClick={openTower}><Shot id={tower} /><span>大樓外觀</span><b>{TOWERS[tower].name} ›</b></button>;
}
