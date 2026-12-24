// 排行榜、快報、帳本與設定。
import { useEffect, useState } from 'react';
import type { LedgerView, LogView, NewsView, RankingView } from '../../shared/api.ts';
import { INDUSTRIES, weekStart, type IndustryId } from '../../shared/economy.ts';
import { ago, big, int, load, logout, set, setLow, useStore } from './store.ts';
import { BossFace } from './Emblem.tsx';
import { Delta } from './ui.tsx';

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
  const data = usePoll<RankingView>('ranking'), myId = useStore((s) => s.me!.id);
  if (!data) return <p className="hint">載入中…</p>;
  const ranked = data.now.filter((r) => r.eligible), fresh = data.now.filter((r) => !r.eligible);
  return (
    <div className="stack">
      <div><h2>本週成長榜</h2><p className="hint">比淨資產成長幅度，不是誰錢多。週一 00:00 結算，冠軍的屋頂會放上金冠一週。</p></div>
      <ol className="ranks">{ranked.map((r, i) => <li key={r.userId} className={r.userId === myId ? 'me' : ''}><i>{i + 1}</i><BossFace userId={r.userId} /><span><b>{r.name}</b><small>{big(r.networth)}{r.crowns > 0 && `・金冠 ${r.crowns} 次`}{r.busts > 0 && `・脫褲 ${r.busts} 次`}</small></span><Delta x={r.growth} /></li>)}</ol>
      {fresh.length > 0 && <p className="hint">下週開始排名：{fresh.map((r) => r.name).join('、')}</p>}
      {data.past.length > 0 && <><h3>歷屆金冠</h3><ul className="rows">{data.past.map((p) => <li key={p.week}><span>{p.name}<small>{day(weekStart(p.week))} 起的一週</small></span><Delta x={p.growth} /></li>)}</ul></>}
    </div>
  );
}

export function Log() {
  const [view, setView] = useState<'news' | 'logs' | 'ledger'>('news'), low = useStore((s) => s.low), name = useStore((s) => s.me!.name);
  return (
    <div className="stack">
      <div className="seg"><button aria-pressed={view === 'news'} onClick={() => setView('news')}>城市快報</button><button aria-pressed={view === 'logs'} onClick={() => setView('logs')}>公司紀錄</button><button aria-pressed={view === 'ledger'} onClick={() => setView('ledger')}>個人帳本</button></div>
      <div key={view} className="stack">{view === 'news' ? <News /> : view === 'logs' ? <Logs /> : <Ledger />}</div>
      <div className="card"><header><b>{name}</b><button className="link" onClick={() => void logout()}>登出</button></header>
        <label className="toggle"><input type="checkbox" checked={low} onChange={(e) => setLow(e.target.checked)} />省電模式<small>停止動畫並降低畫質，手機發燙時可以開</small></label></div>
    </div>
  );
}

const LABEL: Record<NewsView['kind'], string> = { industry: '產業', company: '公司', rumor: '傳聞', ipo: '上市', raise: '增資', retire: '下市', crown: '金冠', founded: '開張', floor: '擴建', surge: '飆漲', swan: '黑天鵝', meme: '趣聞', gossip: '八卦', gamble: '豪賭', crisis: '危機', bust: '倒閉', talent: '人才' };
const Effects = ({ of }: { of: NewsView }) => <>{Object.entries(of.effects ?? {}).map(([i, t]) => <b key={i} className={`fxtag ${t}`}>{INDUSTRIES[i as IndustryId].name} {t === 'up' ? '▲' : '▼'}</b>)}</>;
function News() {
  const news = useStore((s) => s.news), now = useMinute();
  return (
    <ul className="feed">
      {news.length === 0 && <li className="hint">今天風平浪靜。</li>}
      {news.map((n) => { const inner = <><em className={n.kind}>{LABEL[n.kind]}</em><span>{n.text}<small>{ago(n.t, now)}<Effects of={n} /></small></span></>; return <li key={n.id}>{n.companyId ? <button onClick={() => set({ sheet: n.companyId })}>{inner}</button> : <div>{inner}</div>}</li>; })}
    </ul>
  );
}

/** 公司資金的每一筆進出，加上突發事件的結果。 */
function Logs() {
  const rows = usePoll<LogView[]>('logs'), now = useMinute();
  if (!rows) return <p className="hint">載入中…</p>;
  if (!rows.length) return <p className="hint">還沒有紀錄。收成、請人、突發抉擇的結果都會記在這裡。</p>;
  return <ul className="rows logs">{rows.map((r, i) => { const x = <><span>{r.text}<small>{ago(r.t, now)}</small></span>{r.amount !== null ? <b className={`px ${r.tone}`}>{r.amount >= 0 ? '+' : '−'}{int(Math.abs(r.amount))}</b> : r.tone && <b className={`px ${r.tone}`}>{r.tone === 'up' ? '▲' : '▼'}</b>}</>; return <li key={i}>{x}</li>; })}</ul>;
}

const KIND: Record<LedgerView['kind'], string> = { buy: '買進', sell: '賣出', dividend: '分紅', collect: '公司收入', inject: '投進公司', buyout: '下市收購', expire: '掛單到期', bust: '倒閉歸零', comeback: '東山再起金' };
export const LedgerList = ({ rows, now }: { rows: LedgerView[]; now: number }) => <ul className="rows">{rows.map((r, i) => <li key={i}><span>{KIND[r.kind]}　{r.company}<small>{r.qty > 0 && `${int(r.qty)} 股・`}{ago(r.t, now)}</small></span><span className="px">{r.amount > 0 ? '+' : r.amount < 0 ? '−' : ''}{Math.abs(r.amount) < 10 ? Math.abs(r.amount).toFixed(2) : int(Math.abs(r.amount))}</span></li>)}</ul>;
function Ledger() {
  const rows = usePoll<LedgerView[]>('ledger'), now = useMinute();
  if (!rows) return <p className="hint">載入中…</p>;
  if (!rows.length) return <p className="hint">還沒有紀錄。買一檔股票，或替公司收成看看。</p>;
  return <LedgerList rows={rows} now={now} />;
}
