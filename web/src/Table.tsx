// 共用表格：標題點一下就排序，整列可以點開看詳細。
import { useState, type ReactNode } from 'react';
import { tint } from './jsx/paint.ts';

export interface Col<T> { key: string; name: string; cell: (x: T) => ReactNode; by?: (x: T) => number; wide?: boolean }
/** first：預設的排序；page：一次先顯示幾列。 */
export function Table<T>({ cols, rows, id, label, onRow, page = 12, guide }: { cols: Col<T>[]; rows: T[]; id: (x: T) => number | string; label: (x: T) => string; onRow: (x: T) => void; page?: number; guide?: (x: T, i: number) => string | undefined }) {
  const [sort, setSort] = useState<{ key: string; up: boolean } | null>(null), [n, setN] = useState(page), by = cols.find((c) => c.key === sort?.key)?.by, list = by ? [...rows].sort((a, b) => (by(a) - by(b)) * (sort!.up ? 1 : -1)) : rows;
  const turn = (key: string) => setSort(sort?.key !== key ? { key, up: false } : sort.up ? null : { key, up: true });
  return (
    <div className="grid2">
      <table><thead><tr>{cols.map((c) => <th key={c.key} className={c.wide ? 'wide' : ''} aria-sort={sort?.key === c.key ? (sort.up ? 'ascending' : 'descending') : undefined}>{c.by ? <button onClick={() => turn(c.key)}>{c.name}<i aria-hidden="true">{sort?.key === c.key ? (sort.up ? '▲' : '▼') : '↕'}</i></button> : c.name}</th>)}<th className="go" aria-hidden="true" /></tr></thead>
        <tbody>{list.slice(0, n).map((x, i) => <tr key={id(x)} data-guide={guide?.(x, i)} onClick={() => onRow(x)}>{cols.map((c, k) => <td key={c.key} className={c.wide ? 'wide' : ''}>{k === 0 ? <button className="open" aria-label={label(x)}>{c.cell(x)}</button> : c.cell(x)}</td>)}<td className="go" aria-hidden="true">›</td></tr>)}</tbody></table>
      {list.length > n && <button className="more3" onClick={() => setN(n + page)}>再看 {Math.min(page, list.length - n)} 位</button>}
    </div>
  );
}
// 畫面上只要一次講兩件事以上，就用下面兩種條列，不要用逗號串成一段文字。
/** 沒有數字的短句，一行一句；空的就不列。 */
export const Points = ({ list }: { list: ReactNode[] }) => <ul className="facts3">{list.filter((x) => x !== null && x !== undefined && x !== false && x !== '').map((x, i) => <li key={i}>{x}</li>)}</ul>;
/** 名稱與內容一行一項的對照表；內容是空的就不列。 */
export const Facts2 = ({ rows, two }: { rows: [string, ReactNode][]; two?: boolean }) => <dl className={two ? 'kv two' : 'kv'}>{rows.filter(([, v]) => v !== null && v !== undefined && v !== false && v !== '').map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{tint(v, { label: k })}</dd></div>)}</dl>;
