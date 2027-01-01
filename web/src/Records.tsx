// 排行榜、快報與帳本。
import { useEffect, useState } from 'react';
import type { LedgerView, LogView, NewsView, RankingView } from '../../shared/api.ts';
import { weekStart } from '../../shared/economy.ts';
import { LEAGUES, groupTitle } from '../../shared/arena.ts';
import { LogoMark } from './Logo.tsx';
import { Effects, NewsText } from './News.tsx';
import { Facts2 } from './Table.tsx';
import { ago, big, int, load, manage, set, useStore, type Tab } from './store.ts';
import { BossFace } from './Emblem.tsx';
import { Delta } from './ui.tsx';

/** 長清單先列 20 筆，按一下再看 20 筆。 */
function useMore<T>(all: T[]) {
  const [n, setN] = useState(20);
  return [all.slice(0, n), all.length > n && <button className="more3" onClick={() => setN(n + 20)}>再看 {Math.min(20, all.length - n)} 筆</button>] as const;
}

/** 進入分頁時載入，之後每 15 秒更新。 */
function usePoll<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    let on = true;
    const pull = () => void load<T>(path).then((d) => { if (on) setData(d); }, () => {});
    pull();
    const timer = setInterval(pull, 15_000);
    return () => { on = false; clearInterval(timer); };
  }, [path]);
  return data;
}
const useMinute = () => useStore((s) => Math.floor(s.now / 60_000) * 60_000);
const day = (t: number) => new Date(t).toLocaleDateString('zh-TW', { month: 'numeric', day: 'numeric', timeZone: 'Asia/Taipei' });

export function Ranking() {
  const data = usePoll<RankingView>('ranking'), myId = useStore((s) => s.me!.id), now = useMinute(), [view, setView] = useState<'grow' | 'rich' | 'group'>('grow');
  if (!data) return <p className="hint">載入中…</p>;
  const ranked = data.now.filter((r) => r.eligible), fresh = data.now.filter((r) => !r.eligible), rich = [...data.now].sort((a, b) => b.networth - a.networth), groups = rich.filter((r) => r.group);
  const row = (r: RankingView['now'][number], i: number, side: React.ReactNode) => <li key={r.userId} className={r.userId === myId ? 'me' : ''}><i>{i + 1}</i><BossFace userId={r.userId} /><span><b>{r.name}</b><small className="bits"><span>{big(r.networth)}</span>{r.firms > 1 && <span>{r.firms} 間公司</span>}{r.dog > 0 && <span>黑馬 +{Math.round(r.dog * 100)}%</span>}{r.crowns > 0 && <span>金冠 {r.crowns} 次</span>}{r.busts > 0 && <span>脫褲 {r.busts} 次</span>}</small></span>{side}</li>;
  return (
    <div className="stack">
      {data.lord && <section className="lord"><BossFace userId={data.lord.userId} /><div><small>現任城主・在位 {Math.max(1, Math.ceil((now - data.lord.since) / 86_400_000))} 天</small><b>{data.lord.name}</b><p>把城主拉下來，就換你坐這個位子。</p></div></section>}
      <div className="seg"><button aria-pressed={view === 'grow'} onClick={() => setView('grow')}>本週成長</button><button aria-pressed={view === 'rich'} onClick={() => setView('rich')}>總資產</button><button aria-pressed={view === 'group'} onClick={() => setView('group')}>集團</button></div>
      <div key={view} className="stack">
        {view === 'grow' && <><Facts2 rows={[['分組', '照週一開始的身家分三組'], ['拿金冠', '每組成長最多的人'], ['結算', '週一 00:00']]} />
          {LEAGUES.map((l, k) => { const list = ranked.filter((r) => r.league === k); return list.length > 0 && <section key={l.name}><h3>{l.name}<small>{l.about}</small></h3><ol className="ranks">{list.map((r, i) => row(r, i, <Delta x={r.growth} />))}</ol></section>; })}
          {fresh.length > 0 && <p className="hint">下週開始排名：{fresh.map((r) => r.name).join('、')}</p>}
          {data.past.length > 0 && <><h3>歷屆金冠</h3><ul className="rows">{data.past.map((p) => <li key={`${p.week}-${p.rank}`}><span>{p.name}<small>{day(weekStart(p.week))} 起的一週・{LEAGUES[p.rank - 1]?.name}</small></span><Delta x={p.growth} /></li>)}</ul></>}</>}
        {view === 'rich' && <ol className="ranks">{rich.map((r, i) => row(r, i, <b className="px">{big(r.networth)}</b>))}</ol>}
        {view === 'group' && (groups.length ? <ol className="ranks">{groups.map((r, i) => <li key={r.userId} className={r.userId === myId ? 'me' : ''}><i>{i + 1}</i><LogoMark logo={r.group!.logo} size={42} /><span><b>{groupTitle(r.group!.name)}</b><small>{r.name}・{r.firms} 間公司</small></span><b className="px">{big(r.networth)}</b></li>)}</ol> : <p className="hint">還沒有人成立集團。有兩間公司就能成立，公司之間會互相加成。</p>)}
      </div>
    </div>
  );
}

export function Log() {
  const [view, setView] = useState<'news' | 'logs' | 'ledger'>('news');
  return (
    <div className="stack">
      <div className="seg"><button aria-pressed={view === 'news'} onClick={() => setView('news')}>城市快報</button><button aria-pressed={view === 'logs'} onClick={() => setView('logs')}>公司紀錄</button><button aria-pressed={view === 'ledger'} onClick={() => setView('ledger')}>個人帳本</button></div>
      <div key={view} className="stack">{view === 'news' ? <News /> : view === 'logs' ? <Logs /> : <Ledger />}</div>
    </div>
  );
}

const LABEL: Record<NewsView['kind'], string> = { industry: '產業', company: '公司', rumor: '傳聞', ipo: '上市', raise: '增資', retire: '下市', crown: '金冠', founded: '開張', floor: '擴建', leap: '股價', surge: '飆漲', swan: '黑天鵝', bull: '牛市', meme: '趣聞', gossip: '八卦', gamble: '豪賭', insider: '內線', crisis: '危機', bust: '倒閉', talent: '人才', ad: '新聞', expose: '抓包', gov: '政府', pact: '結盟', deal: '收購', battle: '大戰', group: '集團', mega: '大事件' };
function News() {
  const news = useStore((s) => s.news), now = useMinute(), [list, more] = useMore(news);
  return (
    <><ul className="feed">
      {news.length === 0 && <li className="hint">今天風平浪靜。</li>}
      {list.map((n) => { const inner = <><em className={n.kind}>{LABEL[n.kind]}</em><span><NewsText n={n} /><small>{ago(n.t, now)}<Effects of={n} /></small></span></>; return <li key={n.id}>{n.companyId ? <button onClick={() => set({ sheet: n.companyId })}>{inner}</button> : <div>{inner}</div>}</li>; })}
    </ul>{more}</>
  );
}

/** 公司現金的每一筆進出，加上突發事件的結果。 */
function Logs() {
  const rows = usePoll<LogView[]>('logs'), now = useMinute(), [list, more] = useMore(rows ?? []);
  if (!rows) return <p className="hint">載入中…</p>;
  if (!rows.length) return <p className="hint">還沒有紀錄。收成、請人、突發抉擇的結果都會記在這裡。</p>;
  return <><ul className="rows logs">{list.map((r, i) => { const x = <><span>{r.text}<small>{ago(r.t, now)}</small></span>{r.amount !== null ? <b className={`px ${r.amount >= 0 ? 'plus' : 'minus'}`}>{r.amount >= 0 ? '+' : '−'}{int(Math.abs(r.amount))}</b> : null}</>; return <li key={i}>{r.go ? <button onClick={() => { if (r.go!.firm) manage(r.go!.firm); set({ sheet: r.go!.sheet ?? null, ...(r.go!.tab && { tab: r.go!.tab as Tab }), tall: true, ...(r.go!.pro && { card: { pro: r.go!.pro } }) }); }}>{x}</button> : x}</li>; })}</ul>{more}</>;
}

const KIND: Record<LedgerView['kind'], string> = { buy: '買進', sell: '賣出', dividend: '分紅', collect: '公司收入', inject: '投進公司', buyback: '買回自家股票', buyout: '下市收購', expire: '掛單到期', bust: '倒閉歸零', comeback: '東山再起金', fee: '手續費', ad: '買新聞', trick: '小動作', fine: '罰款', donate: '政治獻金', battle: '大戰宣傳費', acquire: '買下公司', sold: '賣掉公司', bonus: '月卡分紅', short: '做空押金', cover: '做空結束', lever: '槓桿押金', unlever: '槓桿平倉', leak: '選前爆料' };
const LedgerList = ({ rows, now }: { rows: LedgerView[]; now: number }) => { const [list, more] = useMore(rows); return <><ul className="rows">{list.map((r, i) => <li key={i}><span>{KIND[r.kind]}　{r.company}<small>{r.qty > 0 && `${int(r.qty)} 股・`}{ago(r.t, now)}</small></span><span className={`px ${r.amount > 0 ? 'plus' : r.amount < 0 ? 'minus' : ''}`}>{r.amount > 0 ? '+' : r.amount < 0 ? '−' : ''}{Math.abs(r.amount) < 10 ? Math.abs(r.amount).toFixed(2) : int(Math.abs(r.amount))}</span></li>)}</ul>{more}</>; };
function Ledger() {
  const rows = usePoll<LedgerView[]>('ledger'), now = useMinute();
  if (!rows) return <p className="hint">載入中…</p>;
  if (!rows.length) return <p className="hint">還沒有紀錄。買一檔股票，或替公司收成看看。</p>;
  return <LedgerList rows={rows} now={now} />;
}
