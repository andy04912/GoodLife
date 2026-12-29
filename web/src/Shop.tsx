import { Commerce } from './Commerce.tsx';
// 鑽石商店與兌換碼。
import { useEffect, useId, useRef, useState } from 'react';
import { GEMS, GEM_DAILY, SHOP } from '../../shared/arena.ts';
import { openModal, report } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { Points } from './Table.tsx';
import { act, int, span, useStore } from './store.ts';

export function Gem({ n }: { n?: number }) {
  const id = useId(); // 同一頁有好幾顆鑽石，漸層要各用各的，不然第一顆被藏起來時全部都會變透明
  return <span className="gemtag"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12l4 6-10 11L2 10z" fill={`url(#${id})`} /><path d="M2 10h20M6 4l6 6 6-6M12 10v11" stroke="#fff" strokeOpacity=".55" fill="none" /><defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#a8f0ff" /><stop offset="1" stopColor="#4a7dff" /></linearGradient></defs></svg>{n !== undefined && int(n)}</span>;
}

function Shop({ close }: { close: (ok: boolean) => void }) {
  const me = useStore((s) => s.me)!, now = useStore((s) => s.now), s = me.studio, [code, setCode] = useState(''), [busy, setBusy] = useState(false), vip = me.passUntil > now;
  const [confirm, setConfirm] = useState('');
  const confirmBox = useRef<HTMLDivElement>(null);
  useEffect(() => { if (confirm) confirmBox.current?.focus(); },[confirm]);
  const run = async (path: string, done: string, body = {}) => { setBusy(true); const r = await act(path, body); if (r) report(done); setBusy(false); return r; };
  const left = (k: keyof typeof GEM_DAILY) => GEM_DAILY[k] - (me.gemsUsed[k] ?? 0);
  const items: { name: string; note: string[]; price: number; path: string; done: string; off?: string | false }[] = [
    { name: '老闆月卡', note: ['效期 30 天', `離線多累積 ${SHOP.passHours} 小時`, '自動收成不限次數', `分紅 +${SHOP.passBonus * 100}%`, `每天回饋 ${SHOP.gems} 鑽`], price: GEMS.pass, path: 'shop/pass', done: '月卡生效！', off: vip && me.passUntil - now > SHOP.passMs && '還有一個月以上' },
    { name: '衝刺券', note: s ? [`「${s.name}」營收 +${SHOP.sprintPct * 100}%`, `持續 ${SHOP.sprintHours} 小時`, `今天剩 ${left('sprint')} 次`] : ['先開一間公司'], price: GEMS.sprint, path: 'shop/sprint', done: '衝刺開始！', off: !s ? '沒有公司' : s.factors.some((f) => f.name === '衝刺券') ? '作用中' : left('sprint') < 1 && '今天用完了' },
    { name: '立刻完工', note: [s?.buildUntil ? `「${s.name}」${s.floors + 1} 樓馬上蓋好` : '加蓋中的樓層馬上完成'], price: GEMS.finish, path: 'shop/finish', done: '蓋好了！', off: !s?.buildUntil ? '沒有在加蓋' : left('finish') < 1 && '今天用完了' },
    { name: '破產保險', note: ['下次倒閉時，新公司保留一半的樓層與員工'], price: GEMS.insure, path: 'shop/insure', done: '投保成功', off: me.insured && '已投保' },
  ];
  return (
    <div className="shop">
      <div className="balance"><Gem /><strong>{int(me.gems)}</strong>{vip && <em>月卡剩 {span(me.passUntil - now)}</em>}</div>
      <Commerce balance={me.gems}>{stage => <>
      <ul>{items.filter(x => !stage || x.path !== 'shop/pass').map((x) => <li key={x.path}><span><b>{x.name}</b>{x.note.map((t) => <small key={t}>{t}</small>)}</span><button className="cta gem" disabled={busy || Boolean(x.off) || me.gems < x.price} aria-label={x.name + '，' + (x.off || x.price + ' 鑽')} onClick={() => setConfirm(x.path)}>{x.off || (me.gems < x.price ? '差 ' + (x.price-me.gems) + ' 鑽' : x.price + ' 鑽')}</button></li>)}</ul>
      {items.filter(x => x.path === confirm && (!stage || x.path !== 'shop/pass')).map(x =>
        <div className="c-market__box" key={x.path} ref={confirmBox} tabIndex={-1} aria-label="確認使用鑽石" aria-live="polite">
          <strong>{x.name} · 使用 {x.price} 鑽</strong>
          <span>{x.off || (me.gems >= x.price ? '購買後剩 ' + int(me.gems-x.price) + ' 鑽' : '餘額不足')}</span>
          <div className="c-market__row"><button onClick={()=>setConfirm('')}>取消</button>
            <button className="cta" disabled={busy || !!x.off || me.gems < x.price}
              onClick={()=>{ setConfirm(''); void run(x.path,x.done); }}>確認使用</button></div>
        </div>)}
      <Points list={['買新聞、捐政治獻金也能用鑽石付', '鑽石不能轉給別人', '鑽石不能換回現金']} />
      <form className="combo" onSubmit={(e) => { e.preventDefault(); void run('shop/redeem', '兌換成功！', { code }).then((r) => r && setCode('')); }}><input aria-label="兌換碼" placeholder="輸入兌換碼" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoComplete="off" /><button className="cta" disabled={busy || code.replace(/\W/g, '').length < 8}>兌換</button></form>
      </>}</Commerce>
      <Foot kind="one"><button className="cta big ghost" onClick={() => close(true)}>關閉</button></Foot>
    </div>
  );
}
export const openShop = () => void openModal({ title: '鑽石商店', tone: 'gold', wide: true, body: (close) => <Shop close={close} /> });
