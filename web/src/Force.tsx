// 多空力道：最近做多、做空各有多少錢，現在把股價推高或壓低多少。不寫是誰。規則在 server/force.ts。
import type { CompanyView } from '../../shared/api.ts';
import { pushOf } from '../../shared/economy.ts';
import { big, signed1, useStore } from './store.ts';

export function Force({ c, price }: { c: CompanyView; price: number }) {
  const up = useStore((s) => s.forces[c.id]?.[0] ?? 0), down = useStore((s) => s.forces[c.id]?.[1] ?? 0), move = Math.expm1(pushOf(up - down)), money = (x: number) => big(x * c.float * price), some = up + down > 1e-4;
  return (
    <section className="card force"><header><b>多空力道</b><small>{!some ? '最近沒什麼人買賣' : Math.abs(move) < 0.0005 ? '兩邊抵銷' : <>現在推動股價 <b className={move > 0 ? 'up' : 'down'}>{signed1(move)}</b></>}</small></header>
      {some && <><div className="forcebar" aria-hidden="true"><i className="up" style={{ flexGrow: up * 1e6 }} /><i className="down" style={{ flexGrow: down * 1e6 }} /></div>
        <div className="line"><span>做多 <b>{money(up)}</b></span><span>做空 <b>{money(down)}</b></span></div></>}</section>
  );
}
