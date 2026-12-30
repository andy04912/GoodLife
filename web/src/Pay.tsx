// 用真錢買鑽石：付款在綠界的網頁上進行，鑽石由伺服器收到綠界通知後入帳，這裡只顯示結果。
import { useEffect, useState } from 'react';
import type { PayView } from '../../shared/api.ts';
import { extraOf } from '../../shared/sale.ts';
import { openModal, report } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { Facts2, Points } from './Table.tsx';
import { int, load, post, refreshMe, useStore } from './store.ts';

type Order = PayView['orders'][number];
const STATE: Record<Order['status'], string> = { pending: '還沒付款', paid: '已入帳', failed: '沒有付成', refund: '退款中', refunded: '已退款' };
const nt = (n: number) => `NT$${int(n)}`, day = (t: number) => new Date(t).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

/** 把付款資料用表單送到綠界；要整頁過去，綠界不能放在內嵌視窗裡。 */
function go({ url, fields }: { url: string; fields: Record<string, string> }) {
  const f = document.createElement('form');
  f.method = 'POST'; f.action = url;
  for (const [name, value] of Object.entries(fields)) f.append(Object.assign(document.createElement('input'), { type: 'hidden', name, value }));
  document.body.append(f);
  f.submit();
}

/** 商店裡的包裝：按價錢就直接去付款。沒有開放時整塊不出現。 */
export function Packs() {
  const [v, setV] = useState<PayView | null>(null), [busy, setBusy] = useState(false), gems = useStore((s) => s.me!.gems);
  useEffect(() => { void load<PayView>('pay').then(setV, () => {}); }, [gems]); // 入帳後訂單狀態也要跟著變
  useEffect(() => { const back = (e: PageTransitionEvent) => { if (e.persisted) setBusy(false); }; addEventListener('pageshow', back); return () => removeEventListener('pageshow', back); }, []); // 從綠界按上一頁回來，按鈕要能再按
  if (!v || (!v.packs.length && !v.orders.length)) return null;
  const buy = async (pack: string) => { setBusy(true); try { go(await post('pay/start', { pack })); } catch (e) { void report((e as Error).message, true); setBusy(false); } };
  return (
    <section className="packs">
      {v.packs.length > 0 && <>
        <ul>{v.packs.map((p) => <li key={p.id}><span><b>{int(p.gems)} 鑽</b>{extraOf(p) > 0 && <small>多送 {extraOf(p)}%</small>}</span><button className="cta" aria-label={`用 ${nt(p.twd)} 買 ${p.gems} 鑽`} disabled={busy} onClick={() => void buy(p.id)}>{nt(p.twd)}</button></li>)}</ul>
        <Points list={[v.stage && '測試商店，不會真的扣款', '付款在綠界的網頁上進行', '未滿 18 歲，要先得到家長同意']} />
      </>}
      <div className="paylinks">{v.packs.length > 0 && <button className="link" onClick={() => rules(v.contact)}>購買須知</button>}{v.orders.length > 0 && <button className="link" onClick={() => history(v.orders)}>購買紀錄</button>}</div>
    </section>
  );
}
/** 正式收款前要請會計師或律師看過，見 docs/大亂鬥設計.md 第 9 節。 */
const rules = (contact: string) => void openModal({
  title: '購買須知',
  body: (close) => <>
    <Points list={['鑽石只能在這個遊戲裡用', '鑽石不能轉給別人', '鑽石不能換回現金', '信用卡付款後，通常馬上入帳', 'ATM 和超商，繳費後才入帳', '未滿 18 歲，要先得到家長同意', '鑽石沒入帳，或想退費，請附上訂單編號聯絡客服']} />
    <Facts2 rows={[['客服', contact]]} />
    <Foot kind="one"><button data-go className="cta big" onClick={() => close(true)}>知道了</button></Foot>
  </>,
});
const history = (list: Order[]) => void openModal({
  title: '購買紀錄',
  body: (close) => <>
    <ul className="payrows">{list.map((o) => <li key={o.no}><span><b>{int(o.gems)} 鑽</b><small>{day(o.t)}</small></span><span><b>{nt(o.twd)}</b><small>{STATE[o.status]}</small></span><small className="no">訂單 {o.no}</small></li>)}</ul>
    <Foot kind="one"><button data-go className="cta big" onClick={() => close(true)}>關閉</button></Foot>
  </>,
});

/** 從綠界回來時網址帶著 ?pay=訂單編號：等到入帳，或告訴玩家還沒收到。 */
export function PayBack() {
  useEffect(() => {
    const q = new URLSearchParams(location.search), no = q.get('pay');
    if (!no) return;
    q.delete('pay');
    window.history.replaceState(null, '', location.pathname + (q.size ? `?${q}` : '') + location.hash);
    void openModal({ title: '付款結果', tone: 'gold', body: (close) => <Result no={no} close={close} /> });
  }, []);
  return null;
}
function Result({ no, close }: { no: string; close: (ok: boolean) => void }) {
  const [o, setO] = useState<Order | null>(null), [wait, setWait] = useState(true), paid = o?.status === 'paid';
  useEffect(() => {
    let n = 0, timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      const x = (await load<PayView>('pay').catch(() => null))?.orders.find((k) => k.no === no);
      if (x) setO(x);
      if (x && x.status !== 'pending') { setWait(false); void refreshMe(); } else if (++n < 10) timer = setTimeout(look, 2000); else setWait(false);
    };
    void look();
    return () => clearTimeout(timer);
  }, [no]);
  return (
    <div className="payback" role="status">
      <strong>{paid ? `買到 ${int(o.gems)} 鑽` : wait ? '確認付款中…' : o && o.status !== 'pending' ? STATE[o.status] : '還沒收到付款'}</strong>
      {!paid && !wait && <Points list={['信用卡已經付款，最慢十幾分鐘會入帳', 'ATM 和超商，繳費後會自動入帳', '沒有付款就不會扣錢']} />}
      <Facts2 rows={[['金額', o && nt(o.twd)], ['訂單', no]]} />
      <Foot kind="one"><button data-go className="cta big" onClick={() => close(true)}>好</button></Foot>
    </div>
  );
}
