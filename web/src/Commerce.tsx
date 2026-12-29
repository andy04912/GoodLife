import { useEffect, useRef, useState, type ReactNode } from 'react';
import { tiers, type Overview, type Offer } from '../../shared/commerce.ts';
import { int } from './store.ts';
import './commerce.css';

const pages = ['經營道具','鑽石儲值','董事會員','外觀商城','限時活動'] as const;
const dates = new Intl.DateTimeFormat('zh-TW',{ timeZone:'Asia/Taipei', month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit' });
async function request<T>(path: string, body?: object): Promise<T> {
  const response = await fetch('/api/ecpay/' + path, body ? {
    method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body)
  } : { cache:'no-store' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '請稍後再試');
  return data;
}
function submit(fields: Record<string,string>) {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = 'https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5';
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.append(input);
  }
  document.body.append(form);
  form.submit();
  form.remove();
}

export function Commerce({ balance, children }: { balance:number; children:(stage:boolean) => ReactNode }) {
  const checkoutBox = useRef<HTMLDivElement>(null);
  const [data,setData] = useState<Overview | null>();
  const [page,setPage] = useState<typeof pages[number]>('經營道具');
  const [selected,select] = useState<Offer>();
  useEffect(() => { if (selected) checkoutBox.current?.focus(); },[selected]);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [reload,refresh] = useState(0);
  useEffect(() => {
    let alive = true;
    const retry = () => { setBusy(false); select(undefined); refresh(n => n+1); };
    window.addEventListener('pageshow',retry);
    void request<Overview | null>('history').then(info => {
      if (!alive) return;
      setData(info);
      if (info && sessionStorage.getItem('gl-stage-return')) {
        setPage('鑽石儲值');
        sessionStorage.removeItem('gl-stage-return');
      }
    }).catch(() => { if (alive) setError('訂單暫時無法更新，請重新整理'); });
    return () => { alive = false; window.removeEventListener('pageshow',retry); };
  },[balance,reload]);
  async function pay(offer?: Offer) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      if (offer) {
        const result = await request<{ fields:Record<string,string> }>('checkout',offer);
        sessionStorage.setItem('gl-stage-return','1');
        submit(result.fields);
      } else await request('claim',{});
    } catch (e) {
      setError(e instanceof Error ? e.message : '請稍後重試');
    } finally {
      select(undefined); setBusy(false); refresh(n => n+1);
    }
  }
  if (data === undefined && !error) return <p role="status">正在讀取商店…</p>;
  if (!data) return <>{children(false)}{error && <button onClick={() => { setError(''); refresh(n=>n+1); }}>{error}</button>}</>;
  const pending = data.orders.some(o => o.state === 'pending');
  const member = data.member;
  const bundles = data.offers.filter(o => o.gems);
  const button = (o:Offer) => <button key={o.sku} className="c-market__card" disabled={busy || pending}
    aria-pressed={selected?.sku === o.sku} onClick={() => select(o)}>
    <strong>{o.gems ? int(o.gems) + ' 鑽' : o.name}</strong>
    <small>{o.action}{o.gems ? ' · 含贈 ' + int(o.gems - o.price*2) + ' 鑽' : ' · 30 天'}</small>
    <b>NT$ {o.price}</b>
  </button>;
  return <div className="c-market">
    <div className="c-market__row"><span>免費 {int(Math.max(0,balance-data.paid))} · 付費 {int(data.paid)}</span><strong>測試服</strong></div>
    <nav aria-label="商城分類" className="c-market__nav">{pages.map(label =>
      <button key={label} aria-pressed={page===label} onClick={() => { setPage(label); select(undefined); }}>
        {label}{label==='董事會員' && member && !data.claimed && <span aria-label="可領取"> ●</span>}
      </button>)}</nav>
    {error && <p role="alert">{error}</p>}
    {page==='經營道具' && children(true)}
    {page==='鑽石儲值' && <>
      <p>1 元換 2 鑽，每個面額首次雙倍。下方為實際入帳總量。</p>
      <div className="c-market__grid">{bundles.map(button)}</div>
    </>}
    {page==='董事會員' && <>
      {member && <div className="c-market__box">
        <strong>{tiers[member.tier].name} · 至 {dates.format(member.until)}</strong>
        {member.queuedGold && <p>到期後接續黃金董事 30 天</p>}
        <button className="cta" disabled={busy || data.claimed} onClick={() => void pay()}>
          {data.claimed ? '今日已領取' : '領取今日 ' + tiers[member.tier].daily + ' 鑽'}</button>
      </div>}
      <p>手動續費，每日 00:00 重置，逾期不補領。</p>
      <div className="c-market__grid">{(['gold','platinum'] as const).map(tier => {
        const o = data.offers.find(x=>x.sku===tier), t = tiers[tier];
        return <div key={tier}><p>每天 {t.daily} 鑽<br/>離線收益 +{t.bonus}%</p>
          {o ? button(o) : <small>{t.name}暫不可購買</small>}</div>;
      })}</div>
      <p>測試版僅開放上述權益。舊月卡有效或已有降級排程時暫停購買。</p>
    </>}
    {selected && <div className="c-market__box" ref={checkoutBox} tabIndex={-1} aria-label="確認測試付款" aria-live="polite">
      <strong>{selected.name} · NT$ {selected.price}</strong>
      {selected.action === '立即升級' && <span>原價 NT$199，折抵 NT$ {199-selected.price}</span>}
      <span>{selected.gems ? '入帳 ' + int(selected.gems) + ' 鑽' : selected.action + ' 30 天，不自動扣款'}</span>
      <small>僅用綠界測試卡。付款後請回遊戲開啟商店查詢。</small>
      <div className="c-market__row"><button onClick={()=>select(undefined)}>取消</button>
      <button className="cta" disabled={busy || pending} onClick={()=>void pay(selected)}>前往測試付款</button></div>
    </div>}
    {page==='外觀商城' && <p>創始股東大樓 · {data.founder ? '已取得資格' : '首次儲值任一鑽石包即可取得資格'}。造型預覽與裝備尚未開放。</p>}
    {page==='限時活動' && <><strong>首儲雙倍</strong><p>剩餘 {bundles.filter(o=>o.first).length} 個面額可享雙倍，尚無限時重置活動。</p>
      <button className="cta" onClick={()=>setPage('鑽石儲值')}>查看各面額</button></>}
    {(page==='鑽石儲值' || page==='董事會員' || error) && <section>
      <div className="c-market__row"><strong>最近訂單</strong><button disabled={busy} onClick={()=>{ setError(''); select(undefined); refresh(n=>n+1); }}>重新整理</button></div>
      {pending && <p role="status">付款確認中。未完成的測試訂單於建立後 15 分鐘失效，請勿重複付款。</p>}
      {!data.orders.length && <p>目前沒有測試訂單</p>}
      {data.orders.map(o=><div className="c-market__order" key={o.id}>
        <div className="c-market__row"><span>{o.gems ? int(o.gems)+' 鑽' : o.name} · NT$ {o.price}</span>
        <strong>{{ paid:'已入帳', pending:'確認中', expired:'已逾時' }[o.state]}</strong></div><small>{o.id}</small></div>)}
    </section>}
  </div>;
}
