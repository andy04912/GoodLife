// 已實現損益：真的賺到或賠掉的錢，一行一筆；買賣點進去看細節，分紅直接寫金額。
import { useEffect, useState } from 'react';
import type { GainView } from '../../shared/api.ts';
import { dayIndex, tradeBill } from '../../shared/economy.ts';
import { openModal } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { Facts2 } from './Table.tsx';
import { ago, get, int, load, useStore } from './store.ts';

const KIND: Record<GainView['kind'], string> = { sell: '賣出', buyout: '被收購', bust: '倒閉歸零', dividend: '分紅', cover: '做空', unlever: '槓桿' }, PAGE = 6;
const END: Record<NonNullable<GainView['short']>['end'], string> = { self: '做空回補', auto: '做空自動回補', bust: '做空，公司倒閉', delist: '做空，公司下市', retire: '做空，公司下市', boss: '做空，你當上老闆' };
const LEVER_END: Record<NonNullable<GainView['lever']>['end'], string> = { self: '平倉', auto: '強制平倉', broke: '身家不夠，強制平倉', mega: '大事件前平倉', ad: '股價大動前平倉', bust: '公司倒閉', retire: '公司下市' };
const label = (x: GainView) => (x.lever ? `${x.lever.dir > 0 ? '做多' : '做空'} ${x.lever.times} 倍，${LEVER_END[x.lever.end]}` : x.short ? END[x.short.end] : KIND[x.kind]);
/** 不到 10 元的寫到小數，不然每小時的小額分紅會變成 0。 */
const cash = (n: number) => (Math.abs(n) < 10 ? Math.abs(n).toFixed(2) : int(Math.round(Math.abs(n))));
const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '');
/** 金額都四捨五入到整數，賺賠用同樣的整數相減，畫面上的數字才加得起來。 */
const net = (x: GainView) => (x.cost === null || Math.abs(x.gain!) < 10 ? x.gain! : Math.round(x.amount) - Math.round(x.cost));
const Money = ({ n }: { n: number }) => <span className={`px ${n > 0 ? 'plus' : n < 0 ? 'minus' : ''}`}>{sign(n)}{cash(n)}</span>;
const day = (t: number, now: number) => { const d = dayIndex(now) - dayIndex(t); return d < 1 ? '今天' : d === 1 ? '昨天' : `${d} 天前`; };
const at = (t: number) => new Date(t).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** 賺賠佔買進成本的幾 %；不到 1% 的多寫一位小數，才不會變成 0。 */
const rate = (n: number, cost: number) => { const r = Math.abs(n / cost); return `${sign(n)}${(r * 100).toFixed(r < 0.01 ? 2 : 1)}%`; };

export const gainTitle = (x: GainView) => `${label(x)}　${x.company}`;
/** 一筆買賣的明細：賣出後跳出的結果和資產頁點進去的都是這一份。先列六項重點，再列錢怎麼算出來的。 */
export function GainFacts({ x }: { x: GainView }) {
  if (x.short) return <ShortFacts x={x} s={x.short} />;
  if (x.lever) return <LeverFacts x={x} l={x.lever} />;
  const sold = x.kind === 'sell', out = sold ? '賣出' : x.kind === 'bust' ? '倒閉' : '收購', bill = tradeBill(x.quote ?? x.price, x.price, 'sell', x.qty), n = net(x); // 和下單前的明細同一套算法
  const [first, last] = x.bought ? x.bought.map(at) : [], many = first !== last;
  return <div className="gainfacts">
    <Facts2 rows={[
      ['買入價格', x.cost === null ? '沒有紀錄' : (x.cost / x.qty).toFixed(2)],
      [`${out}價格`, x.kind !== 'bust' && (x.quote ?? x.price).toFixed(2)],
      [many ? '第一次買入' : '買入時間', first ?? '沒有紀錄'],
      ['最後一次買入', many && last],
      [`${out}時間`, at(x.t)],
      ['股數', `${int(x.qty)} 股`],
      ['已實現損益', x.cost === null ? '沒有紀錄' : `${sign(n)}${cash(n)}${x.cost > 0 ? ` (${rate(n, x.cost)})` : ''}`],
    ]} />
    <Facts2 rows={[
      ['股票金額', sold && int(bill.stock)],
      ['手續費', sold && bill.fee > 0 && `−${int(bill.fee)}`],
      ['大量交易費', sold && bill.big > 0 && `−${int(bill.big)}`],
      ['實收', cash(x.amount)],
      ['買入成本', x.cost !== null && cash(x.cost)],
    ]} />
  </div>;
}
/** 空單的明細：先賣後買，拿回的錢＝押金加上賺賠。 */
function ShortFacts({ x, s }: { x: GainView; s: NonNullable<GainView['short']> }) {
  const [first, last] = x.bought!.map(at), n = net(x), paid = Math.round(s.paid), end = s.end === 'bust' ? '倒閉' : s.end === 'delist' || s.end === 'retire' ? '下市' : '買回';
  return <div className="gainfacts">
    <Facts2 rows={[
      ['賣出價格', (s.open / x.qty).toFixed(2)],
      [`${end}價格`, x.price.toFixed(2)],
      [first !== last ? '第一次做空' : '做空時間', first],
      ['最後一次做空', first !== last && last],
      [`${end}時間`, at(x.t)],
      ['股數', `${int(x.qty)} 股`],
      ['已實現損益', `${sign(n)}${cash(n)} (${rate(n, x.cost!)})`],
    ]} />
    <Facts2 rows={[
      ['押金', int(Math.round(x.cost!))],
      ['買賣價差', `${sign(n + paid) || '+'}${int(Math.abs(n + paid))}`],
      ['借股票與分紅', paid > 0 && `−${int(paid)}`],
      ['拿回', cash(x.amount)],
    ]} />
  </div>;
}
/** 槓桿單的明細：拿回的錢＝押金，加上股價變動賺賠，扣掉費用。 */
function LeverFacts({ x, l }: { x: GainView; l: NonNullable<GainView['lever']> }) {
  const n = net(x), moved = Math.round(l.dir * x.qty * (x.price - l.entry)), paid = Math.round(l.paid), rest = Math.round(x.amount) - Math.round(x.cost!) - moved + paid; // 賠到上限以外的不用付
  return <div className="gainfacts">
    <Facts2 rows={[
      ['開倉價', l.entry.toFixed(2)],
      ['平倉價', x.price.toFixed(2)],
      ['開倉時間', at(x.bought![0])],
      ['平倉時間', at(x.t)],
      ['股票金額', int(x.qty * l.entry)],
      ['已實現損益', `${sign(n)}${cash(n)} (${rate(n, x.cost!)})`],
    ]} />
    <Facts2 rows={[
      ['押金', int(Math.round(x.cost!))],
      ['股價變動', `${sign(moved) || '+'}${int(Math.abs(moved))}`],
      ['手續費和利息', `−${int(paid)}`],
      ['超過上限，不用付', rest > 2 && int(rest)],
      [x.amount < 0 ? '再扣' : '拿回', cash(x.amount)],
      ['其中現金不夠，變成欠款', l.owed > 0 && int(Math.ceil(l.owed))],
    ]} />
  </div>;
}
const open = (x: GainView) => void openModal({
  title: gainTitle(x),
  body: (close) => <><GainFacts x={x} /><Foot kind="one"><button data-go className="cta big" onClick={() => close(true)}>知道了</button></Foot></>,
});

export function Gains() {
  const [rows, setRows] = useState<GainView[] | null>(null), [n, setN] = useState(PAGE), money = useStore((s) => s.me!.cash), realized = useStore((s) => s.me!.realized);
  useEffect(() => { void load<GainView[]>('gains').then(setRows, () => {}); }, [money, realized]);
  if (!rows?.length) return null;
  const now = get().now, line = (x: GainView, when: string) => <span>{x.company}<small>{label(x)}・{when}</small></span>;
  return (
    <section className="card gains"><header><b>已實現損益</b></header>
      <ul className="rows logs">{rows.slice(0, n).map((x) => <li key={`${x.kind}${x.t}${x.company}${x.qty}`}>{x.kind === 'dividend' ? <>{line(x, day(x.t, now))}<Money n={x.amount} /></> : <button onClick={() => open(x)}>{line(x, ago(x.t, now))}{x.gain === null ? <small>沒有成本紀錄</small> : <Money n={net(x)} />}</button>}</li>)}</ul>
      {rows.length > n && <button className="more3" onClick={() => setN(n + 20)}>再看 {Math.min(20, rows.length - n)} 筆</button>}
    </section>
  );
}
