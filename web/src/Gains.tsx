// 已實現損益：真的賺到或賠掉的錢，一行一筆；買賣點進去看細節，分紅直接寫金額。
import { useEffect, useState } from 'react';
import type { GainView } from '../../shared/api.ts';
import { dayIndex, tradeBill } from '../../shared/economy.ts';
import { openModal } from './Modal.tsx';
import { Facts2 } from './Table.tsx';
import { ago, get, int, load, useStore } from './store.ts';

const KIND: Record<GainView['kind'], string> = { sell: '賣出', buyout: '被收購', bust: '倒閉歸零', dividend: '分紅' }, PAGE = 6;
/** 不到 10 元的寫到小數，不然每小時的小額分紅會變成 0。 */
const cash = (n: number) => (Math.abs(n) < 10 ? Math.abs(n).toFixed(2) : int(Math.round(Math.abs(n))));
/** 金額都四捨五入到整數，賺賠用同樣的整數相減，畫面上的數字才加得起來。 */
const net = (x: GainView) => (x.cost === null || Math.abs(x.gain!) < 10 ? x.gain! : Math.round(x.amount) - Math.round(x.cost));
const Money = ({ n }: { n: number }) => <span className={`px ${n > 0 ? 'plus' : n < 0 ? 'minus' : ''}`}>{n > 0 ? '+' : n < 0 ? '−' : ''}{cash(n)}</span>;
const day = (t: number, now: number) => { const d = dayIndex(now) - dayIndex(t); return d < 1 ? '今天' : d === 1 ? '昨天' : `${d} 天前`; };

function open(x: GainView) {
  const sold = x.kind === 'sell', bill = tradeBill(x.quote ?? x.price, x.price, 'sell', x.qty), n = net(x); // 和下單前的明細同一套算法
  void openModal({
    title: `${KIND[x.kind]}　${x.company}`,
    body: (close) => <>
      <Facts2 rows={[
        ['股數', `${int(x.qty)} 股`],
        ['買進均價', x.cost === null ? '沒有紀錄' : (x.cost / x.qty).toFixed(2)],
        [sold ? '賣出價' : '收購價', x.kind !== 'bust' && (x.quote ?? x.price).toFixed(2)],
        ['股票金額', sold && int(bill.stock)],
        ['手續費', sold && bill.fee > 0 && `−${int(bill.fee)}`],
        ['大量交易費', sold && bill.big > 0 && `−${int(bill.big)}`],
        ['實收', cash(x.amount)],
        ['買進成本', x.cost !== null && cash(x.cost)],
        [n < 0 ? '賠' : '賺', x.gain !== null && <Money n={n} />],
      ]} />
      <div className="acts one"><button data-go className="cta big" onClick={() => close(true)}>知道了</button></div>
    </>,
  });
}

export function Gains() {
  const [rows, setRows] = useState<GainView[] | null>(null), [n, setN] = useState(PAGE), money = useStore((s) => s.me!.cash), realized = useStore((s) => s.me!.realized);
  useEffect(() => { void load<GainView[]>('gains').then(setRows, () => {}); }, [money, realized]);
  if (!rows?.length) return null;
  const now = get().now, line = (x: GainView, when: string) => <span>{x.company}<small>{KIND[x.kind]}・{when}</small></span>;
  return (
    <section className="card gains"><header><b>已實現損益</b></header>
      <ul className="rows logs">{rows.slice(0, n).map((x) => <li key={`${x.kind}${x.t}${x.company}${x.qty}`}>{x.kind === 'dividend' ? <>{line(x, day(x.t, now))}<Money n={x.amount} /></> : <button onClick={() => open(x)}>{line(x, ago(x.t, now))}{x.gain === null ? <small>沒有成本紀錄</small> : <Money n={net(x)} />}</button>}</li>)}</ul>
      {rows.length > n && <button className="more3" onClick={() => setN(n + 20)}>再看 {Math.min(20, rows.length - n)} 筆</button>}
    </section>
  );
}
