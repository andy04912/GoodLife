// 總資產為什麼變多或變少：現金、股票、公司各變多少，每一項再列原因。
import type { WhyGroup } from '../../shared/api.ts';
import { openModal, report } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { int, load, set } from './store.ts';
import { Facts2 } from './Table.tsx';

export const signed = (n: number) => (Math.round(n) === 0 ? '0' : `${n > 0 ? '+' : '−'}${int(Math.abs(n))}`);
export function Why({ list, onStock }: { list: WhyGroup[]; onStock?: () => void }) {
  return (
    <div className="why">{list.map((g) => (
      <section key={g.key}><header><b>{g.name}</b><strong>{signed(g.amount)}</strong></header>
        {g.note && <p>{g.note}</p>}
        {g.lines.length > 0 ? <ul>{g.lines.map((x, i) => <li key={i}><span>{x.companyId && onStock ? <button className="link" onClick={() => { onStock(); set({ sheet: x.companyId!, tab: 'market', tall: true }); }}>{x.text}</button> : x.text}{x.note && <small>{x.note}</small>}</span><b>{signed(x.amount)}</b></li>)}</ul> : <p>沒有變動</p>}
      </section>
    ))}</div>
  );
}
/** 今天總資產為什麼變動。 */
export async function openToday() {
  const r = await load<{ from: number; to: number; why: WhyGroup[] }>('today').catch(() => null);
  if (!r) return void report('現在查不到，等一下再試', true);
  void openModal({
    title: `今天總資產 ${signed(r.to - r.from)}`,
    body: (close) => <>{r.why.length ? <><Facts2 rows={[['0 點總資產', int(r.from)], ['現在總資產', int(r.to)]]} /><Why list={r.why} onStock={() => close(false)} /></> : <p className="says">明天 0 點開始記錄，明天就看得到。</p>}<Foot kind="one"><button data-go className="cta big" onClick={() => close(true)}>知道了</button></Foot></>,
  });
}
