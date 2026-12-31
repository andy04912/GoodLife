// 選舉說明：政府區的問號打開的視窗。數字全部從 GOV、PARTIES 帶出，改規則時這裡會跟著變。
import type { ArenaView } from '../../shared/api.ts';
import { ARENA, DECREE, GOV, STRIKES, STRIKE_IDS, PARTIES, type PartyId } from '../../shared/arena.ts';
import { DAY, HOUR } from '../../shared/economy.ts';
import { openModal } from './Modal.tsx';
import { Foot } from './Sheet.tsx';
import { int } from './store.ts';
import { Facts2 } from './Table.tsx';

export const PARTY_IDS = ['chill', 'grind'] as const satisfies readonly PartyId[];

const points = (x: number) => `${Number((x * 100).toFixed(1))} 個百分點`;
const day = (t: number) => new Date(t).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** cost：這位玩家實際要花的人情（黑馬、部長會少）。 */
export const openVote = (g: ArenaView['gov'], cost: (n: number) => number) => void openModal({
  title: '選舉怎麼選',
  body: (close) => (
    <>
      <div className="vote">
        <section><h3>什麼時候</h3><Facts2 rows={[['多久一次', `每 ${GOV.everyMs / DAY} 天，晚上 8 點`], ['下次選舉', day(g.term)]]} /></section>
        <section><h3>執政的好處，全城都有</h3>{PARTY_IDS.map((p) => <div key={p} className={`side ${p}`}><b>{PARTIES[p].name}</b><Facts2 rows={PARTIES[p].perks} /></div>)}</section>
        <section><h3>誰會贏</h3><Facts2 rows={[['怎麼拉票', '捐錢給那個黨'], ['民調起點', '兩黨各 50%'], ['一個人最多影響', points(GOV.sway)], [`捐 ${int(GOV.swayHalf)}`, `影響約 ${points(GOV.sway / 2)}`], ['兩黨都捐', '只算差額'], ['選前爆料', `那一黨少 ${points(DECREE.leak)}`], [`爆料有 ${Math.round(DECREE.leakFail * 100)}% 被打臉`, `反而多 ${points(DECREE.leak)}`], ['執政黨每連任一次', `民調少 ${points(GOV.tired)}`], ['連任最多少', points(GOV.tiredMax)], ['贏的機會', '跟民調一樣'], ['民調最高', `${GOV.most * 100}%`]]} /></section>
        <section><h3>捐錢換人情</h3><Facts2 rows={[['捐給哪一黨', '都馬上拿到'], [`選前 ${GOV.lateMs / HOUR} 小時以前捐在野黨`, '選贏再多拿一份'], ['能捐多少', '沒有上限'], ['用什麼錢', '個人現金'], ['誰能捐', `有公司上市滿 ${ARENA.listedMs / HOUR} 小時`]]} /></section>
        <section><h3>每天送人情</h3><Facts2 rows={[['每天第一次操作', `+${GOV.daily} 點`], ['誰有', `有公司上市滿 ${ARENA.listedMs / HOUR} 小時`]]} /></section>
        <section><h3>人情可以用來</h3><Facts2 rows={[['檢舉對手逃稅', `${cost(GOV.audit)} 點`], ...STRIKE_IDS.map((k): [string, string] => [STRIKES[k].name, `${cost(STRIKES[k].cost)} 點`]), ['推法案', `${cost(DECREE.law)} 點`], ['找靠山擋政府的招', `${cost(GOV.shield)} 點`], ['拿政府標案', `${cost(GOV.contract)} 點`], ['請政府紓困，延後還款', `${cost(GOV.bailout)} 點`]]} /></section>
        <section><h3>入閣當部長</h3><Facts2 rows={[['誰當', '選贏的黨裡，捐款占總資產最多的人'], ['好處', `用人情每次少 ${DECREE.minister} 點`], ['當多久', '到下次選舉']]} /></section>
        <section><h3>每次選完</h3><Facts2 rows={[['捐款紀錄', '歸零'], ['沒用完的人情', `剩 ${GOV.keep * 100}%`]]} /></section>
      </div>
      <Foot kind="one"><button data-go className="cta big" onClick={() => close(true)}>知道了</button></Foot>
    </>
  ),
});
