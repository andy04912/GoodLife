// 自己的大樓：依樓層、部門人數與產業擺出室內。員工人數與遊戲裡的真實人數一致。
import * as THREE from 'three';
import type { Logo } from '../../../shared/logos.ts';
import { CFG, DEPT_IDS, type DeptId, type IndustryId } from '../../../shared/economy.ts';
import type { AideId, TowerId } from '../../../shared/perks.ts';
import { SKINS } from './skins.ts';
import { Baker, C, OUTFITS, canvasTexture, crowd, drawLogo, pick, reseed, rnd, sample, type Person } from './kit.ts';

export interface OfficeState {
  id: number;
  name: string;
  logo: Logo;
  industry: IndustryId;
  floors: number;
  building: boolean;
  tower?: TowerId; // 大樓外觀
  aide?: AideId | null; // 月卡的秘書，站在老闆旁邊
  crown: boolean;
  staff: Record<DeptId, number>;
  team: { d: DeptId; cloth: string }[]; // 派駐的人才
}
export interface FloorLabel { y: number; dept: DeptId | null; n: number }

export const FH = 3.7, BW = 13, BD = 8.4, BASE = 0.5;
export const roofY = (floors: number) => BASE + floors * FH;

const STYLE: Record<DeptId | 'empty', { wall: string; floor: string; cloth: string }> = {
  mkt: { wall: '#7a4b32', floor: '#a87a52', cloth: '#d9803f' },
  sales: { wall: '#41575c', floor: '#85583a', cloth: '#3d6f96' },
  rd: { wall: '#cfd6d5', floor: '#b3ada1', cloth: '#f4f4f0' },
  fin: { wall: '#5a2f2c', floor: '#5e3823', cloth: '#3f7a58' },
  hr: { wall: '#566349', floor: '#8a6a4a', cloth: '#93506a' },
  empty: { wall: '#4a4f5a', floor: '#6d6459', cloth: C.white },
};
const ORDER: DeptId[] = ['mkt', 'sales', 'rd', 'hr', 'fin'];

export function buildOffice(o: OfficeState) {
  reseed(o.id * 31 + 5);
  const b = new Baker(), people: Person[] = [], labels: FloorLabel[] = [], skin = SKINS[o.tower ?? ''];
  // 每個座位：部門與人才的衣服顏色；人才排在同部門前面
  const roster = ORDER.flatMap((d) => [...o.team.filter((m) => m.d === d).map((m) => ({ d, vip: m.cloth as string | null })), ...Array.from({ length: o.staff[d] }, () => ({ d, vip: null as string | null }))]);
  const person = (x: number, z: number, ry: number, sit: boolean, cloth: string, extra: Partial<Person> & { y?: number } = {}) => {
    const { y = 0, ...rest } = extra;
    people.push({ m: b.matrix(x, y, z, ry), sit, cloth, ...rest });
  };

  for (let f = 0; f < o.floors; f++) {
    const crew = roster.slice(f * CFG.seatsPerFloor, (f + 1) * CFG.seatsPerFloor);
    const main = DEPT_IDS.map((d) => ({ d, n: crew.filter((x) => x.d === d).length })).sort((a, z) => z.n - a.n)[0]!;
    const dept = main.n ? main.d : null, style = STYLE[dept ?? 'empty'];
    labels.push({ y: BASE + f * FH, dept, n: main.n });
    b.at(0, BASE + f * FH, 0, 0, () => {
      shell(b, skin.room?.wall ?? style.wall, skin.room?.floor ?? style.floor, skin);
      skin.inside?.(b, BW, BD, FH - 0.3);
      skin.edge?.(b, BW + 0.5, BD + 0.5, f);
      [-3.9, 0.6, 4.6].forEach((x, i) => b.lamp(x, 2.75, 0.2, 3, 8.5, -0.35, FH + 0.1, skin.room?.lamp(f, i)));
      if (!skin.inside) for (const x of [-4.8, -2.5, -0.2]) pendant(b, x, -0.4, 0.5, 0.19);
      for (let s = 0; s < CFG.seatsPerFloor; s++) {
        const x = [-4.8, -2.5, -0.2][s % 3]!, z = s < 3 ? -2.2 : 1.5, seat = crew[s], d = seat?.d;
        if (d === 'rd') bench(b, x, z, o.industry);
        else desk(b, x, z, s + f);
        if (d) person(x, z + (d === 'rd' ? 1.05 : 0.78), Math.PI, d !== 'rd', seat!.vip ?? STYLE[d].cloth, { hat: d === 'rd' && o.industry === 'food' && !seat!.vip });
        if (seat?.vip) { b.cyl(0.62, 0.62, 0.03, '#ffcf7a', x, 0.045, z + 0.9, 'glow', 28); b.glow(x, 0.5, z + 0.9, 2.6, '#ffb84a'); }
      }
      plant(b, -5.85, 3.4, 1.15);
      if (o.aide && f === o.floors - 1) aide(b, person, o.aide, f ? 2.35 : 2.5, f ? -1.2 : 3.2);
      if (f === o.floors - 1 && f > 0) bossOffice(b, person);
      else if (f === 0) {
        SHOW[o.industry](b, person);
        if (o.floors === 1) person(1.5, 3.1, 0.5, false, '#e0ab4e'); // 剛開張還沒有辦公室，老闆自己站門口招呼
      }
      else corner(b, dept, person);
    });
  }

  b.at(0, roofY(o.floors), 0, 0, () => {
    b.box(BW + 0.5, 0.3, BD + 0.5, skin.slab, 0, -0.15, 0, skin.metal, 0.1);
    b.box(BW + 0.56, 0.07, BD + 0.56, skin.trim, 0, -0.27, 0, 'metal', 0.02);
    skin.edge?.(b, BW + 0.5, BD + 0.5, o.floors);
    const grand = !!skin.roof && !o.building; // 整片屋頂換成外觀的擺設；加蓋中先看鷹架
    if (!grand) b.box(6, 0.04, BD - 1, C.leaf, -3, 0.02, 0, 'matte', 0);
    if (!grand) for (const [x, z] of [[-5.4, -3], [-4, 2.5], [-1.2, 2.4], [-5.5, 1.8], [-0.8, -0.4]] as const) plant(b, x, z, 1.15);
    for (const x of [-5.2, -3.1, -1]) { b.ball(0.12, C.lamp, x, 0.32, BD / 2 - 0.05, 'glow'); b.glow(x, 0.5, BD / 2 + 0.1, 1.5); }
    if (o.building) scaffold(b, person);
    else if (grand) skin.roof!(b, BW + 0.5, BD + 0.5);
    else { b.box(1.6, 1.1, 1.6, C.steel, 4.2, 0.55, -2.2, 'metal', 0.06); b.cyl(0.55, 0.55, 0.1, C.dark, 4.2, 1.14, -2.2, 'metal'); b.cyl(0.05, 0.05, 2.4, C.steel, 5.6, 1.2, -3.2, 'metal', 8); b.ball(0.1, '#ff6b5a', 5.6, 2.45, -3.2, 'glow'); b.glow(5.6, 2.45, -3.2, 1.6, '#ff5a4a'); }
    if (o.crown) { if (grand) b.at(-1.1, 0.8, 3.7, 0, () => crown(b), 0.65); else crown(b); } // 屋頂擺滿時浮在招牌上面
    b.lamp(-3.1, 1.6, BD / 2 + 0.9, 1.4, 6, -0.4, 5);
  });

  if (skin.plaza) b.at(0, 0, 0, 0, () => skin.plaza!(b, roofY(o.floors) - BASE));

  const light: [number, number, number] = [0, 0, 0], v = new THREE.Vector3();
  for (const p of people) { v.setFromMatrixPosition(p.m).setY(v.y + 1.1); sample(b.lamps, v, null, light); p.light = [...light]; }
  const group = b.build();
  group.add(crowd(people), sign(o));
  return { group, labels, crest: o.building ? 4.6 : skin.crest };
}

type PersonFn = (x: number, z: number, ry: number, sit: boolean, cloth: string, extra?: Partial<Person> & { y?: number }) => void;

function shell(b: Baker, wall: string, floor: string, skin: (typeof SKINS)['']) {
  b.box(BW + 0.5, 0.3, BD + 0.5, skin.slab, 0, -0.15, 0, skin.metal, 0.1);
  b.box(BW + 0.56, 0.07, BD + 0.56, skin.trim, 0, -0.27, 0, 'metal', 0.02);
  b.wall(BW, 0.03, BD, floor, 0, 0.012, 0, 'gloss');
  for (const [len, back] of [[BW, true], [BD, false]] as const)
    b.at(back ? 0 : -BW / 2 + 0.1, 0, back ? -BD / 2 + 0.1 : 0, back ? 0 : Math.PI / 2, () => {
      b.wall(len, 0.75, 0.2, wall, 0, 0.375, 0);
      b.wall(len, 0.36, 0.2, wall, 0, FH - 0.48, 0);
      const n = back ? 5 : 3, step = len / n;
      for (let k = 0; k <= n; k++) b.wall(k % n ? 0.34 : 0.5, FH - 0.3, 0.24, wall, -len / 2 + k * step + (k === 0 ? 0.25 : k === n ? -0.25 : 0), (FH - 0.3) / 2, 0);
      b.wall(len - 0.3, 2.3, 0.04, C.pane, 0, 1.95, -0.06, 'glass');
      b.box(len, 0.05, 0.3, C.trim, 0, 0.77, 0.03, 'metal', 0);
    });
  for (const [x, z] of [[BW / 2 - 0.2, BD / 2 - 0.2], [BW / 2 - 0.25, -BD / 2 + 0.25], [-BW / 2 + 0.25, BD / 2 - 0.25]] as const) if (skin.pillar) b.at(x, 0, z, 0, () => skin.pillar!(b, FH - 0.3)); else b.cyl(x > 0 && z > 0 ? 0.06 : 0.12, x > 0 && z > 0 ? 0.06 : 0.12, FH - 0.3, skin.post, x, (FH - 0.3) / 2, z, 'metal', 14);
}
/** 秘書：人是一般的小人，貓和機器人另外拼。 */
function aide(b: Baker, person: PersonFn, id: AideId, x: number, z: number) {
  const who = AIDE_BODY[id];
  if (who) return person(x, z, 0.5, false, who.cloth, who);
  b.at(x, 0, z, 0.5, () => {
    if (id === 'mimi') {
      b.ball(0.3, '#4a3566', 0, 0.42, 0, 'matte', [1, 1.3, 0.9]); b.ball(0.31, '#9aa3b5', 0, 1, 0.02, 'matte', [1.1, 0.95, 1]);
      for (const s of [-1, 1]) { b.cyl(0, 0.12, 0.24, '#9aa3b5', s * 0.19, 1.31, 0, 'matte', 6); b.ball(0.035, '#23272f', s * 0.12, 1.02, 0.31); b.ball(0.1, '#f6f7fb', s * 0.13, 0.08, 0.12); b.ball(0.08, '#f6f7fb', s * 0.28, 0.5, 0.16); }
      b.ball(0.09, '#f6f7fb', 0, 0.91, 0.3, 'matte', [1.4, 0.8, 0.7]); b.box(0.13, 0.13, 0.05, '#f0c64a', 0, 0.7, 0.28, 'metal', 0); b.cyl(0.05, 0.07, 0.62, '#9aa3b5', 0.1, 0.55, -0.36, 'matte', 8, [-0.5, 0, 0.2]);
    } else {
      b.cyl(0.24, 0.3, 0.14, '#5b6a80', 0, 0.1, 0, 'metal', 18); b.cyl(0.24, 0.2, 0.62, '#f4f7fb', 0, 0.52, 0, 'gloss', 18); b.cyl(0.25, 0.25, 0.05, '#38d6ff', 0, 0.84, 0, 'glow', 18);
      b.box(0.62, 0.5, 0.5, '#f4f7fb', 0, 1.18, 0, 'gloss', 0.16); b.box(0.5, 0.3, 0.05, '#0d1b30', 0, 1.18, 0.25, 'gloss', 0.02); for (const s of [-1, 1]) { b.ball(0.05, '#38d6ff', s * 0.12, 1.2, 0.28, 'glow'); b.ball(0.09, '#5b6a80', s * 0.34, 0.66, 0.06, 'metal', [0.8, 2, 0.8]); }
      b.cyl(0.015, 0.015, 0.2, '#5b6a80', 0, 1.52, 0, 'metal', 5); b.ball(0.05, '#38d6ff', 0, 1.64, 0, 'glow'); b.glow(0, 1.2, 0.35, 1.5, '#38d6ff');
    }
  });
}
const AIDE_BODY: Partial<Record<AideId, { cloth: string; hair: string; skin: string }>> = {
  lin: { cloth: '#22345f', hair: '#2a1d1c', skin: '#f6d6bf' }, an: { cloth: '#2f8f83', hair: '#6b3f24', skin: '#f0c4a0' }, zhou: { cloth: '#1b1b22', hair: '#dcd9d4', skin: '#eec3a0' },
};
function pendant(b: Baker, x: number, z: number, drop = 0.6, r = 0.17) {
  const y = FH - 0.3 - drop;
  b.cyl(0.014, 0.014, drop, C.trim, x, FH - 0.3 - drop / 2, z, 'metal', 5);
  b.ball(r, C.lamp, x, y, z, 'glow');
  b.glow(x, y, z, r * 9);
}
function desk(b: Baker, x: number, z: number, k: number) {
  b.at(x, 0, z, 0, () => {
    b.box(1.7, 0.08, 0.84, C.desk, 0, 0.78, 0, 'gloss', 0.03);
    for (const s of [-1, 1]) b.box(0.07, 0.74, 0.7, C.trim, s * 0.76, 0.38, 0, 'metal', 0);
    b.box(0.92, 0.56, 0.05, C.dark, 0, 1.22, -0.2, 'gloss', 0);
    b.screen(0.86, 0.5, k, 0, 1.22, -0.168);
    b.box(0.07, 0.2, 0.05, C.dark, 0, 0.9, -0.21, 'matte', 0);
    b.box(0.5, 0.025, 0.17, C.white, 0, 0.835, 0.14, 'matte', 0);
    b.cyl(0.05, 0.045, 0.11, OUTFITS[k % 6]!, 0.6, 0.88, 0.12, 'gloss', 9);
    b.box(0.24, 0.05, 0.32, OUTFITS[(k + 2) % 6]!, -0.62, 0.845, 0.08, 'matte', 0);
    b.box(0.52, 0.09, 0.5, C.sofa, 0, 0.5, 0.82, 'matte', 0.03);
    b.box(0.5, 0.56, 0.08, C.sofa, 0, 0.86, 1.07, 'matte', 0.03);
    b.cyl(0.035, 0.035, 0.4, C.trim, 0, 0.28, 0.82, 'metal', 6);
    b.cyl(0.26, 0.28, 0.04, C.trim, 0, 0.05, 0.82, 'metal', 12);
  });
}
/** 研發工作台：餐飲是爐台，其他產業是實驗桌。 */
function bench(b: Baker, x: number, z: number, industry: IndustryId) {
  b.box(1.9, 0.95, 0.95, C.desk, x, 0.475, z, 'gloss', 0.04);
  b.box(2, 0.07, 1.05, C.steel, x, 0.98, z, 'metal', 0.02);
  if (industry === 'food') {
    b.cyl(0.3, 0.28, 0.38, C.steel, x - 0.4, 1.2, z, 'metal');
    b.cyl(0.26, 0.26, 0.02, '#ffb65c', x - 0.4, 1.385, z, 'glow');
    b.glow(x - 0.4, 1.5, z, 1.1, '#ff9d4a');
    for (const [dx, dz] of [[0.35, 0.2], [0.68, -0.12]] as const) b.cyl(0.18, 0.12, 0.14, pick(OUTFITS), x + dx, 1.08, z + dz, 'gloss', 14);
  } else {
    const tint = { tech: '#7fd4ff', bio: '#7dffb8', show: '#ff9ed2', ship: '#8fc4ff', energy: '#ffd45e', farm: '#ffb24d', sport: '#a5f07a' }[industry];
    for (const [dx, h] of [[-0.6, 0.34], [-0.28, 0.24], [0.02, 0.42]] as const) { b.cyl(0.1, 0.13, h, tint, x + dx, 1.02 + h / 2, z + 0.1, 'glow', 12); b.glow(x + dx, 1.1 + h / 2, z + 0.1, 0.9, tint); }
    b.box(0.6, 0.42, 0.05, C.dark, x + 0.6, 1.25, z - 0.22, 'gloss', 0);
    b.screen(0.54, 0.36, 2, x + 0.6, 1.25, z - 0.19);
  }
}
export function plant(b: Baker, x: number, z: number, s = 1) {
  b.at(x, 0, z, rnd() * 6, () => {
    b.cyl(0.24, 0.18, 0.4, C.trim, 0, 0.2, 0, 'metal', 12);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      b.ball(0.17, i % 3 ? C.leaf : '#549470', Math.cos(a) * 0.2, 0.62 + (i % 5) * 0.15, Math.sin(a) * 0.2, 'matte', [0.75, 1.7, 0.36], [Math.sin(a) * 0.7, a, Math.cos(a) * 0.7]);
    }
  }, s);
}
function shelf(b: Baker, x: number, z: number, w = 2.4, rows = 4) {
  b.at(x, 0, z, 0, () => {
    b.wall(w, 2.3, 0.08, C.wood, 0, 1.15, -0.2);
    for (let r = 0; r <= rows; r++) {
      const y = 0.08 + (r * 2.15) / rows;
      b.box(w, 0.05, 0.42, C.wood, 0, y, 0, 'matte', 0);
      if (r < rows) for (let i = 0; i < w * 4.2; i++) if (rnd() > 0.22) { const h = 0.2 + rnd() * 0.16; b.box(0.13, h, 0.2, pick(OUTFITS), -w / 2 + 0.16 + i * 0.225, y + 0.03 + h / 2, 0.02, 'matte', 0); }
    }
  });
}
function sofa(b: Baker, x: number, z: number, ry: number) {
  b.at(x, 0, z, ry, () => {
    b.box(2.3, 0.42, 0.95, C.sofa, 0, 0.3, 0, 'matte', 0.1);
    b.box(2.3, 0.6, 0.28, C.sofa, 0, 0.72, -0.4, 'matte', 0.1);
    for (const d of [-1, 1]) b.box(0.28, 0.62, 0.95, C.sofa, d * 1.15, 0.42, 0, 'matte', 0.1);
  });
}
const rug = (b: Baker, x: number, z: number, r: number, color: string) => b.cyl(r, r, 0.03, color, x, 0.035, z, 'matte', 40);

/** 頂樓右側是老闆的辦公室。 */
function bossOffice(b: Baker, person: PersonFn) {
  rug(b, 4.2, 0.4, 2, '#7a3038');
  b.at(4.2, 0, -1.5, 0, () => {
    b.box(2.6, 0.12, 1.1, C.wood, 0, 0.84, 0, 'gloss', 0.04);
    b.box(2.3, 0.76, 0.75, C.wood, 0, 0.4, 0, 'gloss', 0.04);
    b.box(2.32, 0.05, 0.77, C.trim, 0, 0.12, 0, 'metal', 0);
    b.box(0.6, 0.4, 0.04, C.dark, 0.6, 1.14, 0.1, 'gloss', 0);
    b.cyl(0.1, 0.16, 0.34, C.trim, -0.95, 1.07, 0.1, 'metal', 12);
    b.ball(0.13, C.lamp, -0.95, 1.33, 0.1, 'glow');
    b.glow(-0.95, 1.33, 0.1, 1.6);
    b.box(0.74, 1.2, 0.12, '#7a3038', -0.1, 0.98, -1.02, 'matte', 0.05);
    person(-0.1, -0.74, 0, true, '#e0ab4e');
  });
  sofa(b, 4.2, 2.7, Math.PI);
  b.box(1.1, 1.3, 0.95, C.dark, 1.9, 0.65, -3.3, 'metal', 0.07);
  b.cyl(0.24, 0.24, 0.06, C.trim, 1.9, 0.75, -2.8, 'metal', 20, [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 9; i++) b.box(0.34, 0.12, 0.17, C.trim, 2.75 + (i % 3) * 0.4 + (i > 5 ? 0.2 : 0), 0.08 + (i > 5 ? 0.13 : 0), -3.2 + (i > 2 && i < 6 ? 0.24 : 0), 'metal', 0.02);
  shelf(b, 5.1, -3.75, 2);
  pendant(b, 4.2, 0.4, 0.55, 0.28);
}

/** 一般樓層右側依部門佈置。 */
function corner(b: Baker, dept: DeptId | null, person: PersonFn) {
  if (dept === 'hr') {
    rug(b, 4.2, 0.6, 1.9, '#93506a'); sofa(b, 4.2, -0.9, 0); sofa(b, 4.2, 2.3, Math.PI);
    b.cyl(0.6, 0.6, 0.07, C.slab, 4.2, 0.46, 0.7, 'gloss', 28); b.cyl(0.05, 0.28, 0.44, C.trim, 4.2, 0.22, 0.7, 'metal', 12); shelf(b, 4.4, -3.75, 3);
  } else if (dept === 'rd') {
    shelf(b, 3.2, -3.75, 2.6, 5); b.box(1.5, 2.35, 0.9, C.steel, 5.4, 1.18, -3.4, 'metal', 0.06);
    b.box(3, 0.95, 1.2, C.desk, 4.1, 0.475, 0.6, 'gloss', 0.04); b.box(3.1, 0.07, 1.3, C.steel, 4.1, 0.98, 0.6, 'metal', 0.02);
    for (let i = 0; i < 5; i++) b.cyl(0.13, 0.16, 0.26, pick(OUTFITS), 3 + i * 0.55, 1.14, 0.5 + (i % 2) * 0.2, 'gloss', 14);
  } else if (dept === 'fin') {
    shelf(b, 4.4, -3.75, 3.2); b.box(1.5, 1.7, 1.2, C.dark, 5, 0.85, 0.2, 'metal', 0.08); b.cyl(0.36, 0.36, 0.07, C.trim, 5, 0.95, 0.83, 'metal', 24, [Math.PI / 2, 0, 0]);
    for (let i = 0; i < 15; i++) b.box(0.4, 0.14, 0.2, C.trim, 2.7 + (i % 3) * 0.46, 0.09 + Math.floor(i / 6) * 0.15, 0.9 + (Math.floor(i / 3) % 2) * 0.28, 'metal', 0.02);
  } else if (dept === 'mkt') {
    b.wall(3.4, 2.3, 0.1, '#f0e2c8', 4.2, 1.3, -3.5); b.box(1.3, 1.7, 0.05, '#c8553d', 3.4, 1.4, -3.42, 'matte', 0); b.box(1.3, 1.7, 0.05, '#2f6157', 5, 1.4, -3.42, 'matte', 0);
    rug(b, 4.2, 0.3, 1.5, '#e8d9b8'); b.cyl(0.03, 0.03, 1.4, C.dark, 5.4, 0.7, 1.8, 'metal', 6); b.box(0.42, 0.3, 0.34, C.dark, 5.4, 1.5, 1.8, 'gloss', 0.03); b.cyl(0.05, 0.3, 0.3, C.lamp, 3, 2.3, 1.4, 'glow', 14); b.cyl(0.03, 0.03, 2.2, C.dark, 3, 1.1, 1.4, 'metal', 6); b.glow(3, 2.2, 1.4, 2.4);
    person(4.2, 0.2, 0.5, false, '#d9803f');
  } else if (dept === 'sales') {
    b.box(3, 1.7, 0.08, C.white, 4.2, 1.75, -3.5, 'gloss', 0.02); b.screen(2.8, 1.5, 0, 4.2, 1.75, -3.45);
    b.box(2.8, 0.09, 1.2, C.wood, 4.2, 0.8, 0.9, 'gloss', 0.04); for (const s of [-1, 1]) b.box(0.1, 0.76, 0.9, C.trim, 4.2 + s * 1.1, 0.38, 0.9, 'metal', 0);
    for (const x of [3.4, 4.9]) for (const z of [-0.1, 1.9]) b.cyl(0.24, 0.24, 0.44, C.sofa, x, 0.24, z, 'matte', 16);
  } else for (const [x, y, z, s] of [[3, 0.4, -2.8, 0.8], [3.9, 0.35, -3, 0.7], [3.3, 1.12, -2.9, 0.62], [5.2, 0.45, 1.6, 0.9]] as const) b.box(s, s, s, '#b08a5c', x, y, z, 'matte', 0.02);
  if (dept) pendant(b, 4.2, 0.6, 0.6, 0.24);
}

const guest = (person: PersonFn, x: number, z: number, ry: number, sit = false, y = 0) => person(x, z, ry, sit, pick(OUTFITS), { y });

/** 一樓門市，每個產業不同。 */
const SHOW: Record<IndustryId, (b: Baker, person: PersonFn) => void> = {
  food(b, person) {
    b.box(4, 1.02, 0.95, C.wood, 4.1, 0.51, -1.5, 'gloss', 0.06); b.box(4.3, 0.1, 1.2, C.slab, 4.1, 1.08, -1.45, 'gloss', 0.04); b.box(4, 0.06, 0.03, C.trim, 4.1, 0.3, -1, 'metal', 0);
    for (let i = 0; i < 4; i++) { const x = 2.6 + i; b.cyl(0.22, 0.22, 0.08, C.sofa, x, 0.72, -0.4); b.cyl(0.03, 0.03, 0.68, C.trim, x, 0.35, -0.4, 'metal', 6); b.cyl(0.19, 0.12, 0.13, C.white, x, 1.2, -1.2, 'gloss', 16); if (i !== 2) guest(person, x, -0.4, Math.PI, true, 0.22); pendant(b, x, -1.3, 0.9, 0.14); }
    person(4, -2.5, 0, false, C.white, { hat: true }); shelf(b, 4.1, -3.75, 3.6);
    b.cyl(0.7, 0.7, 0.07, C.slab, 4.6, 0.8, 2.2, 'gloss', 32); b.cyl(0.05, 0.36, 0.8, C.trim, 4.6, 0.4, 2.2, 'metal', 12);
    for (const a of [0.6, 2.7]) { const x = 4.6 + Math.cos(a) * 1.05, z = 2.2 + Math.sin(a) * 1.05; b.cyl(0.24, 0.24, 0.42, C.sofa, x, 0.27, z); guest(person, x, z, Math.atan2(4.6 - x, 2.2 - z), true); }
  },
  tech(b, person) {
    for (let i = 0; i < 4; i++) { const x = 2.4 + i * 1.15; b.box(0.95, 2.5, 0.9, C.dark, x, 1.25, -3.3, 'gloss', 0.04); for (let k = 0; k < 9; k++) for (let j = 0; j < 4; j++) if (rnd() > 0.35) b.box(0.1, 0.05, 0.02, pick(['#6be3ff', '#8dffb5', '#ffcf70']), x - 0.3 + j * 0.2, 0.4 + k * 0.23, -2.84, 'glow', 0); b.glow(x, 1.4, -2.7, 3.2, '#3aa8d8'); }
    rug(b, 4.2, 0.8, 1.7, '#2b4a63'); b.cyl(0.75, 0.9, 0.5, C.slab, 4.2, 0.25, 0.8, 'gloss', 32); b.box(1, 1, 1, '#6be3ff', 4.2, 1.35, 0.8, 'glow', 0.1, [0.6, 0.7, 0]); b.glow(4.2, 1.35, 0.8, 7, '#4cc4ff');
    guest(person, 2.7, 1.6, 1.8); guest(person, 5.6, 1.9, -2.3);
  },
  bio(b, person) {
    for (let i = 0; i < 3; i++) { const x = 2.7 + i * 1.5; b.cyl(0.55, 0.62, 0.35, C.steel, x, 0.18, -2.9, 'metal'); b.cyl(0.46, 0.46, 1.7, ['#54d6a0', '#6fc4ff', '#c79bff'][i]!, x, 1.2, -2.9, 'glow', 24); b.cyl(0.55, 0.55, 0.22, C.steel, x, 2.15, -2.9, 'metal'); b.glow(x, 1.2, -2.6, 5, ['#2fbf85', '#3d9fe8', '#9a62e8'][i]!); }
    b.box(3, 0.95, 1.1, C.white, 4.2, 0.475, 0.7, 'gloss', 0.05); b.cyl(0.05, 0.16, 0.5, C.dark, 3.6, 1.2, 0.7, 'metal', 10); for (let i = 0; i < 4; i++) b.cyl(0.09, 0.12, 0.26, pick(['#7dffb8', '#8fd0ff', '#ffb1d4']), 4.2 + i * 0.32, 1.08, 0.6, 'glow', 10);
    person(4.4, 1.7, Math.PI, false, C.white); guest(person, 2.6, 2.6, 1.2);
  },
  show(b, person) {
    b.cyl(2.1, 2.2, 0.4, C.wood, 4.2, 0.2, -1.9, 'gloss', 40); for (let i = 0; i < 13; i++) b.cyl(0.2, 0.24, 2.9, '#8e2438', 2.1 + i * 0.35, 1.7, -3.75, 'matte', 8); b.box(4.6, 0.3, 0.4, C.trim, 4.2, 3.05, -3.6, 'metal', 0.05);
    for (let i = 0; i < 10; i++) { const x = 2.2 + i * 0.45; b.ball(0.07, C.lamp, x, 3.05, -3.36, 'glow'); b.glow(x, 3.05, -3.3, 0.8); }
    b.cyl(0.02, 0.02, 1.3, C.dark, 4.2, 1.05, -1.2, 'metal', 6); b.ball(0.07, C.dark, 4.2, 1.72, -1.2, 'metal'); person(4.2, -1.6, 0, false, '#c2334f', { y: 0.4 }); b.glow(4.2, 1.6, -1.6, 7, '#ff9a6a');
    for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) { const x = 2.6 + i * 1.05, z = 1.2 + r * 1.3; b.box(0.7, 0.45, 0.6, '#8e2438', x, 0.25, z, 'matte', 0.05); b.box(0.7, 0.6, 0.14, '#8e2438', x, 0.7, z + 0.28, 'matte', 0.04); if (rnd() > 0.3) guest(person, x, z, Math.PI, true); }
  },
  ship(b, person) {
    b.box(3.6, 0.5, 1.4, C.wood, 4.2, 0.25, -1, 'gloss', 0.05); b.box(2.9, 0.55, 0.75, '#a5352c', 4.2, 0.95, -1, 'gloss', 0.2); b.box(2.5, 0.28, 0.6, C.white, 4.2, 1.33, -1, 'gloss', 0.06); b.box(1.2, 0.35, 0.45, C.white, 4, 1.62, -1, 'gloss', 0.05); for (const x of [3.7, 4.25]) b.cyl(0.13, 0.15, 0.55, C.trim, x, 2.05, -1, 'metal', 14);
    for (let i = 0; i < 12; i++) b.box(0.07, 0.07, 0.02, C.lamp, 3.1 + i * 0.2, 1.33, -0.69, 'glow', 0); b.glow(4.2, 1.5, -0.5, 4);
    for (const [x, y, z, c] of [[2.6, 0.45, -3.2, '#c8803d'], [3.6, 0.45, -3.2, '#3f7a8a'], [3.1, 1.33, -3.2, '#8e3b34'], [5.6, 0.45, 2.4, '#c8803d']] as const) b.box(0.88, 0.86, 0.88, c, x, y, z, 'matte', 0.03);
    b.ball(0.55, '#3d7ea6', 5.5, 1.45, -3.1, 'gloss'); b.cyl(0.05, 0.3, 0.9, C.trim, 5.5, 0.45, -3.1, 'metal', 12); guest(person, 3, 1.2, 2.6); guest(person, 5, 1.4, -2.7);
  },
  farm(b, person) {
    for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) { // 一層層往上的水果攤
      const x = 2.7 + i * 1, z = -1.2 - r * 0.75, y = 0.55 + r * 0.38, color = ['#ff9a2e', '#e8483a', '#9fd04a', '#ffd23d'][(i + r) % 4]!;
      b.box(0.92, 0.3, 0.7, C.wood, x, y, z, 'matte', 0.02);
      for (let k = 0; k < 7; k++) b.ball(0.13, color, x - 0.3 + (k % 4) * 0.2, y + 0.2 + (k > 3 ? 0.13 : 0), z - 0.15 + (k % 2) * 0.28, 'gloss');
    }
    b.box(4.4, 0.4, 2.4, C.wood, 4.2, 0.2, -1.9, 'matte', 0.03);
    for (let i = 0; i < 9; i++) b.box(0.5, 0.05, 1.5, i % 2 ? '#c8443a' : '#f5ead2', 2.2 + i * 0.5, 2.75, -1.6, 'matte', 0, [0.22, 0, 0]);
    for (const x of [2.1, 6.2]) b.cyl(0.04, 0.04, 2.7, C.trim, x, 1.35, -0.9, 'metal', 8);
    for (const x of [3, 4.2, 5.4]) pendant(b, x, -0.6, 1.1, 0.13);
    // 捏橘子的阿公，與滾落一地的橘子
    person(3.9, 0.6, 0.4, false, '#f3efe6');
    for (const [x, z] of [[3.3, 1.5], [4.6, 1.8], [5.1, 1.1], [4.1, 2.3], [2.8, 2.1]] as const) b.ball(0.14, '#ff9a2e', x, 0.16, z, 'gloss');
    guest(person, 5.5, 2.6, -2.5); guest(person, 2.6, 3, 2.3);
  },
  sport(b, person) {
    b.box(4.6, 0.04, 5.6, '#b9693a', 4.1, 0.04, 0.2, 'gloss', 0); b.box(0.06, 0.02, 5.4, C.white, 4.1, 0.07, 0.2, 'matte', 0); b.cyl(0.9, 0.9, 0.02, C.white, 4.1, 0.065, 0.2, 'matte', 32); b.cyl(0.84, 0.84, 0.03, '#b9693a', 4.1, 0.065, 0.2, 'gloss', 32);
    b.cyl(0.07, 0.07, 2.6, C.dark, 4.1, 1.3, -3.4, 'metal', 10); b.box(1.7, 1.05, 0.07, C.white, 4.1, 2.45, -3.2, 'gloss', 0.02); b.box(0.6, 0.42, 0.02, '#e8604f', 4.1, 2.35, -3.15, 'matte', 0);
    for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; b.ball(0.035, '#ff6a2e', 4.1 + Math.cos(a) * 0.25, 2.12, -2.85 + Math.sin(a) * 0.25, 'glow'); }
    b.ball(0.2, '#f08a35', 4.3, 1.9, -1.6, 'matte'); person(4.3, -1.1, Math.PI, false, '#e8604f'); person(5.3, 0.3, -2.4, false, '#3c6fd0'); person(2.9, 0.6, 2.4, false, '#e8604f');
    for (let i = 0; i < 3; i++) { const y = 0.35 + i * 0.32; b.box(2, 0.3, 0.55, i % 2 ? '#3c5a8f' : '#5d7fb8', 4.1, y - 0.2, 2.9 + i * 0.4, 'matte', 0.03); }
    guest(person, 3.6, 3, Math.PI, true, 0.02); guest(person, 4.7, 3.4, Math.PI, true, 0.3);
    b.cyl(0.2, 0.09, 0.3, C.trim, 6, 1.3, -3, 'metal', 16); b.cyl(0.1, 0.16, 0.14, C.trim, 6, 1.08, -3, 'metal', 12); b.box(0.5, 1, 0.5, C.wood, 6, 0.5, -3, 'gloss', 0.03); b.glow(6, 1.4, -2.8, 2, '#ffcf70');
  },
  energy(b, person) {
    b.cyl(1.05, 1.05, 2.4, C.steel, 4.2, 1.25, -1.8, 'metal', 32, [0, 0, Math.PI / 2]); for (const x of [3.2, 3.8, 4.6, 5.2]) b.cyl(1.13, 1.13, 0.12, C.trim, x, 1.25, -1.8, 'metal', 32, [0, 0, Math.PI / 2]); b.cyl(0.62, 0.62, 2.5, '#ffb23d', 4.2, 1.25, -1.8, 'glow', 24, [0, 0, Math.PI / 2]); b.glow(5.6, 1.25, -1.6, 5, '#ff9a2e');
    b.box(3, 0.2, 2, C.dark, 4.2, 0.1, -1.8, 'metal', 0.04); for (const z of [-3.6, -3.3]) b.cyl(0.1, 0.1, 4.4, '#b8653a', 4.2, 2.8, z, 'metal', 12, [0, 0, Math.PI / 2]);
    b.box(1.6, 1.05, 0.6, C.dark, 3.4, 0.52, 1.5, 'gloss', 0.06); for (let i = 0; i < 8; i++) b.ball(0.05, pick(['#8dffb5', '#ffcf70', '#ff7a6a']), 2.8 + (i % 4) * 0.36, 1.06, 1.4 + Math.floor(i / 4) * 0.2, 'glow'); person(3.4, 2.4, Math.PI, false, C.orange); guest(person, 5.4, 1.8, -2.4);
  },
};

/** 加蓋中：屋頂的鋼架與工人。 */
function scaffold(b: Baker, person: PersonFn) {
  for (const x of [0.6, 3.4, 6]) for (const z of [-3.7, 0, 3.7]) b.box(0.16, 2.7, 0.16, C.orange, x, 1.35, z, 'matte', 0);
  for (const z of [-3.7, 0, 3.7]) b.box(5.6, 0.16, 0.16, C.orange, 3.3, 2.7, z, 'matte', 0);
  for (const x of [0.6, 3.4, 6]) b.box(0.16, 0.16, 7.5, C.orange, x, 2.7, 0, 'matte', 0);
  for (let i = 0; i < 4; i++) b.box(1.5, 0.12, 0.5, C.wood, 4.5, 0.08 + i * 0.13, -1.6, 'matte', 0);
  for (const [x, z] of [[0.6, 3.7], [6, 3.7]] as const) { b.ball(0.13, C.lamp, x, 2.95, z, 'glow'); b.glow(x, 2.95, z, 2.4); }
  person(2, 2.2, 0.8, false, C.orange);
  person(4.6, 1, -1, false, C.orange);
}
/** 每週冠軍的金冠。 */
function crown(b: Baker) {
  b.at(-3.1, 3.3, 0, 0.3, () => {
    b.cyl(1.05, 0.95, 0.5, C.trim, 0, 0, 0, 'metal', 32);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; b.cyl(0, 0.3, i % 2 ? 0.7 : 1, C.trim, Math.cos(a) * 0.95, 0.6, Math.sin(a) * 0.95, 'metal', 8); b.ball(0.11, '#fff0c4', Math.cos(a) * 0.98, i % 2 ? 0.98 : 1.13, Math.sin(a) * 0.98, 'glow'); }
    b.glow(0, 0.5, 0, 9, '#ffbe55');
  });
}

function sign(o: OfficeState) {
  const g = new THREE.Group(), map = canvasTexture(1024, 170, (c, w, h) => {
    c.fillStyle = SKINS[o.tower ?? ''].sign[0];
    c.fillRect(0, 0, w, h);
    c.font = "800 108px 'Chiron GoRound TC Variable', sans-serif";
    c.textBaseline = 'middle';
    c.fillStyle = SKINS[o.tower ?? ''].sign[1];
    // 標誌加店名一起置中
    const mark = 128, gap = 26, text = Math.min(c.measureText(o.name).width, w - 60 - mark - gap), left = (w - text - mark - gap) / 2;
    c.fillText(o.name, left + mark + gap, h / 2 + 6, text);
    drawLogo(c, o.logo, left, (h - mark) / 2, mark);
  });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(6.3, 1.035), new THREE.MeshBasicMaterial({ map, toneMapped: false }));
  const frame = new Baker();
  const skin = SKINS[o.tower ?? ''];
  skin.frame?.(frame);
  frame.box(6.5, 1.22, 0.16, SKINS[o.tower ?? ''].trim, 0, 0, 0, 'metal', 0.04);
  for (const x of [-2.4, 2.4]) frame.box(0.1, 0.6, 0.1, C.trim, x, -0.85, 0, 'metal', 0);
  face.position.z = 0.09;
  g.add(frame.build(), face);
  g.position.set(-3.1, roofY(o.floors) + 1.15, BD / 2 - 0.3);
  return g;
}
