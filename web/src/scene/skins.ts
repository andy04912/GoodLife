// 大樓外觀：樓板、柱子、室內、每層樓外緣、招牌、屋頂和門口廣場。自己的大樓和街上別人的大樓共用。
import * as THREE from 'three';
import type { TowerId } from '../../../shared/perks.ts';
import { C, geo, pick, rnd, type Baker, type Surface } from './kit.ts';

interface Skin {
  slab: string; trim: string; metal: Surface; // metal：樓板的材質
  post: string; // 柱子
  far: string; // 街上看到的牆面顏色
  sign: [string, string]; // 招牌的底色和字色
  room?: { wall: string; floor: string; lamp: (f: number, i: number) => string }; // 室內；沒寫就照部門
  crest: number; // 屋頂擺設多高，鏡頭要讓出來
  /** 一根柱子，從地板 y＝0 到天花板 h。 */
  pillar?: (b: Baker, h: number) => void;
  /** 一層樓的室內：地板花樣和吊燈；w、d 是室內大小。 */
  inside?: (b: Baker, w: number, d: number, h: number) => void;
  /** 一層樓外緣的裝飾；w、d 是樓板大小，y＝0 是這層樓的地板。f 是第幾層。 */
  edge?: (b: Baker, w: number, d: number, f: number) => void;
  /** 整片屋頂，以 (0, 0, 0) 為中心；前緣要留給招牌。 */
  roof?: (b: Baker, w: number, d: number) => void;
  /** 離鏡頭遠的時候用的簡單版屋頂，零件少。 */
  mini?: (b: Baker, w: number, d: number) => void;
  /** 招牌外框，以招牌中心為原點，招牌 6.5 × 1.22。 */
  frame?: (b: Baker) => void;
  /** 門口廣場和大樓四周；h 是大樓高度。 */
  plaza?: (b: Baker, h: number) => void;
}

const row = (len: number, step: number, fn: (x: number, i: number) => void) => { const n = Math.max(1, Math.round(len / step)); for (let i = 0; i < n; i++) fn(-len / 2 + ((i + 0.5) * len) / n, i); };
const ring = (n: number, r: number, fn: (x: number, z: number, a: number, i: number) => void) => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; fn(Math.cos(a) * r, Math.sin(a) * r, a, i); } };
/** 前面和右面各做一次：看得到的就是這兩面。座標轉成「沿著牆 x、往外 z」。 */
const sides = (b: Baker, w: number, d: number, fn: (len: number) => void) => { b.at(0, 0, d / 2, 0, () => fn(w)); b.at(w / 2, 0, 0, Math.PI / 2, () => fn(d)); };
const corners = (w: number, d: number, fn: (x: number, z: number) => void) => { for (const x of [-1, 1]) for (const z of [-1, 1]) fn((x * w) / 2, (z * d) / 2); };

/** 比 ball 省面數的球，花和葉子很多的時候用。 */
function puff(b: Baker, r: number, color: string, x: number, y: number, z: number, surface: Surface = 'matte', sc: [number, number, number] = [1, 1, 1]) {
  const fine = r > 0.5 ? 3 : r > 0.28 ? 2 : r > 0.13 ? 1 : 0;
  b.put(geo(`puff${fine}`, () => (fine ? new THREE.IcosahedronGeometry(1, fine) : new THREE.SphereGeometry(1, 6, 4))), surface, color, x, y, z, undefined, [r * sc[0], r * sc[1], r * sc[2]]);
}
/** 大樓四周的地面，中間留給一樓。 */
function yard(b: Baker, color: string, surface: Surface, h: number, l = -8.8, t = 7.7) {
  const y = 0.45 + h / 2, x0 = -6.76, x1 = 6.76, z0 = -4.46, z1 = 4.46, back = -5.7;
  b.wall(-l * 2, h, t - z1, color, 0, y, (t + z1) / 2, surface); b.wall(-l * 2, h, z0 - back, color, 0, y, (z0 + back) / 2, surface);
  for (const [a, c] of [[l, x0], [x1, -l]] as const) b.wall(c - a, h, z1 - z0, color, (a + c) / 2, y, 0, surface);
}

const plain: Skin = { slab: C.slab, trim: C.trim, metal: 'gloss', post: C.trim, far: '', sign: ['#1a1210', '#ffd596'], crest: 4.6 };

// ───────── 黃金：大理石、水晶燈、金圓頂和轉動的大金幣 ─────────

const GOLD = '#e59a17', PALE = '#ffe9a8', CREAM = '#fbf1dc';
function coin(b: Baker, r: number) { // 立著的金幣，中間是方孔
  b.cyl(r, r, r * 0.2, '#ffc22e', 0, 0, 0, 'gloss', 40, [Math.PI / 2, 0, 0]);
  for (const s of [-1, 1]) {
    b.cyl(r * 0.84, r * 0.84, 0.05, '#e39a1c', 0, 0, s * r * 0.1, 'gloss', 40, [Math.PI / 2, 0, 0]);
    b.box(r * 0.42, r * 0.42, 0.1, '#fff3c4', 0, 0, s * r * 0.12, 'glow', 0);
    for (const [x, y] of [[0, 0.52], [0, -0.52], [0.52, 0], [-0.52, 0]] as const) b.box(x ? r * 0.28 : r * 0.1, x ? r * 0.1 : r * 0.28, 0.08, '#fff0b8', x * r, y * r, s * r * 0.11, 'gloss', 0);
  }
}
function column(b: Baker, h: number, r: number, color: string = CREAM) { // 希臘柱
  b.box(r * 3, 0.16, r * 3, GOLD, 0, 0.08, 0, 'gloss', 0.02); b.cyl(r * 0.88, r, h - 0.4, color, 0, h / 2, 0, 'gloss', 14);
  b.cyl(r * 1.35, r * 0.95, 0.18, GOLD, 0, h - 0.24, 0, 'gloss', 14); b.box(r * 3, 0.14, r * 3, GOLD, 0, h - 0.07, 0, 'gloss', 0.02);
}
function chandelier(b: Baker, x: number, y: number, z: number, s = 1) {
  b.at(x, y, z, 0, () => {
    b.cyl(0.02, 0.02, 0.5, GOLD, 0, 0.35, 0, 'metal', 5);
    for (const [r, h, n] of [[0.52, 0.1, 12], [0.32, -0.1, 8], [0.13, -0.28, 4]] as const) { b.cyl(r, r * 0.86, 0.05, GOLD, 0, h, 0, 'metal', 18); ring(n, r, (a, c) => b.ball(0.065, '#fff6da', a, h - 0.08, c, 'glow')); }
    b.glow(0, 0, 0, 3.4, '#ffd27a');
  }, s);
}
function bull(b: Baker) { // 金牛：多頭
  const m: Surface = 'gloss', g = '#ffbf2f';
  b.box(2.3, 0.5, 1.3, CREAM, 0, 0.25, 0, 'gloss', 0.05); b.box(2.34, 0.08, 1.34, GOLD, 0, 0.47, 0, 'metal', 0.02);
  b.ball(0.5, g, -0.1, 1.45, 0, m, [1.6, 0.95, 0.9]); b.ball(0.45, g, 0.45, 1.65, 0, m, [1, 1.05, 0.95]); b.ball(0.3, g, 1.02, 1.5, 0, m, [1.15, 0.95, 0.85]); b.ball(0.17, '#ffd97a', 1.32, 1.38, 0, m);
  for (const s of [-1, 1]) { b.cyl(0, 0.08, 0.46, CREAM, 1.05, 1.9, s * 0.32, m, 8, [s * 0.65, 0, -0.3]); b.cyl(0.1, 0.14, 0.75, g, 0.5, 0.88, s * 0.24, m, 8, [0, 0, 0.15]); b.cyl(0.1, 0.15, 0.75, g, -0.6, 0.88, s * 0.24, m, 8, [0, 0, -0.12]); }
  b.cyl(0.03, 0.06, 0.75, g, -1, 1.65, 0, m, 6, [0, 0, 0.8]); b.glow(0.4, 1.7, 0.6, 4, '#ffb93a');
}
const coins = (b: Baker, x: number, z: number, n: number, r = 0.3) => { for (let i = 0; i < n; i++) { const a = rnd() * 6.3, k = rnd() * 0.9, up = (1 - k) * n * 0.022; b.cyl(r, r, 0.09, i % 3 ? '#ffc93c' : '#ffe08a', x + Math.cos(a) * k, 0.06 + rnd() * up, z + Math.sin(a) * k, 'gloss', 14, [rnd() * 0.5 - 0.25, 0, rnd() * 0.5 - 0.25]); } };

const gold: Skin = {
  slab: '#e0930f', trim: PALE, metal: 'gloss', post: GOLD, far: '#d9a032', sign: ['#4a0f1a', '#ffe08a'], crest: 8.6,
  room: { wall: '#7d2233', floor: '#2b2027', lamp: () => '#ffc578' },
  pillar: (b, h) => column(b, h, 0.19, '#eda31a'),
  inside(b, w, d, h) {
    for (let x = -w / 2 + 1.1; x < w / 2; x += 2.17) b.box(0.05, 0.02, d - 0.3, '#d9a032', x, 0.035, 0, 'gloss', 0);
    for (let z = -d / 2 + 1; z < d / 2; z += 2.13) b.box(w - 0.3, 0.02, 0.05, '#d9a032', 0, 0.035, z, 'gloss', 0);
    for (const x of [-3.7, 0.5, 4.3]) chandelier(b, x, h - 0.72, 0.7, 1.1);
  },
  edge(b, w, d) {
    b.box(w + 0.5, 0.16, d + 0.5, GOLD, 0, -0.1, 0, 'gloss', 0.02); b.box(w + 0.9, 0.1, d + 0.9, '#efa51c', 0, -0.05, 0, 'gloss', 0.02);
    sides(b, w, d, (len) => {
      row(len + 0.4, 0.5, (x) => b.box(0.2, 0.2, 0.2, GOLD, x, -0.3, 0.12, 'gloss', 0));
      b.box(len + 0.7, 0.07, 0.07, '#ffdc7a', 0, -0.08, 0.44, 'flow', 0); row(len, 2.1, (x) => b.glow(x, -0.08, 0.5, 2.1, '#ffb93a'));
      row(len + 0.6, 0.45, (x) => b.cyl(0.05, 0.08, 0.36, '#f3ae26', x, 0.22, 0.34, 'gloss', 6)); b.box(len + 0.8, 0.1, 0.15, '#eda31a', 0, 0.43, 0.34, 'gloss', 0.02); // 欄杆
    });
  },
  roof(b, w, d) {
    const r = Math.min(w, d) * 0.235, z = -d * 0.06;
    sides(b, w, d, (len) => { row(len, 0.5, (x) => b.cyl(0.06, 0.1, 0.5, '#f3ae26', x, 0.27, -0.25, 'gloss', 6)); b.box(len, 0.1, 0.18, GOLD, 0, 0.55, -0.25, 'gloss', 0.02); });
    for (const [k, y] of [[0.8, 0.2], [0.68, 0.6], [0.57, 1]] as const) { b.box(w * k, 0.4, d * k, y > 0.5 && y < 0.9 ? CREAM : '#eda31a', 0, y, z, 'gloss', 0.04); b.at(0, y + 0.17, z, 0, () => sides(b, w * k, d * k, (len) => b.box(len, 0.06, 0.06, '#ffdc7a', 0, 0, 0.02, 'flow', 0))); }
    b.at(0, 1.2, z, 0, () => {
      b.cyl(r * 0.8, r * 0.8, 1.5, '#8a2436', 0, 0.75, 0, 'gloss', 28); ring(12, r, (x, k) => b.at(x, 0, k, 0, () => column(b, 1.5, 0.12)));
      b.cyl(r * 1.16, r * 1.12, 0.24, GOLD, 0, 1.6, 0, 'gloss', 36); ring(22, r * 1.17, (x, k) => b.ball(0.07, '#fff3c4', x, 1.62, k, 'glow'));
      b.put(geo('dome', () => new THREE.SphereGeometry(1, 36, 12, 0, Math.PI * 2, 0, Math.PI / 2)), 'gloss', '#f0a516', 0, 1.7, 0, undefined, [r * 1.06, r * 1.05, r * 1.06]);
      for (let i = 0; i < 6; i++) b.put(geo('rib', () => new THREE.TorusGeometry(1, 0.03, 5, 26, Math.PI)), 'gloss', '#fff0b8', 0, 1.7, 0, [0, (i * Math.PI) / 6, 0], [r * 1.07, r * 1.06, r * 1.07]);
      const top = 1.7 + r * 1.05; b.cyl(0.34, 0.42, 0.42, CREAM, 0, top + 0.15, 0, 'gloss', 14); b.cyl(0.5, 0.5, 0.1, GOLD, 0, top + 0.4, 0, 'gloss', 18);
      b.turn(0, top, 0, 0.9, () => b.at(0, top + 1.62, 0, 0, () => coin(b, 1.15))); b.glow(0, top + 1.6, 0, 8, '#ffb93a'); b.glow(0, 2.6, r, 6, '#ff9d2a');
      for (let i = 0; i < 4; i++) b.lamp(Math.cos(i * 1.57 + 0.6) * r * 2, 0.9, Math.sin(i * 1.57 + 0.6) * r * 2, 2.6, r * 3, -0.6, 9, '#ffb04a');
    });
    corners(w * 0.86, d * 0.84, (x, k) => { if (k > 0 && x < 0) return; b.at(x, 0, k, 0, () => { b.box(0.7, 0.6, 0.7, CREAM, 0, 0.3, 0, 'gloss', 0.03); b.cyl(0.05, 0.26, 2, GOLD, 0, 1.6, 0, 'gloss', 4); b.ball(0.16, '#fff3c4', 0, 2.7, 0, 'glow'); b.glow(0, 2.7, 0, 2.6, '#ffc14a'); }); });
    b.drift('gold', 0, 0.5, 0, w, 8.5, d, 26);
  },
  mini(b, w, d) {
    b.box(w * 0.78, 0.5, d * 0.78, '#eda31a', 0, 0.25, 0, 'gloss', 0); b.box(w * 0.62, 0.5, d * 0.62, CREAM, 0, 0.75, 0, 'gloss', 0); b.cyl(w * 0.2, w * 0.2, 1.5, '#8a2436', 0, 1.7, 0, 'gloss', 12);
    b.put(geo('domeLo', () => new THREE.SphereGeometry(1, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2)), 'gloss', '#f0a516', 0, 2.45, 0, undefined, [w * 0.25, w * 0.25, w * 0.25]);
    b.turn(0, 0, 0, 0.9, () => { b.cyl(1.1, 1.1, 0.22, '#ffc22e', 0, 2.9 + w * 0.25 + 0.7, 0, 'gloss', 18, [Math.PI / 2, 0, 0]); b.box(0.45, 0.45, 0.26, '#fff3c4', 0, 2.9 + w * 0.25 + 0.7, 0, 'glow', 0); }); b.glow(0, 5.4, 0.2, 8, '#ffb93a');
  },
  frame(b) {
    b.box(7, 1.7, 0.14, GOLD, 0, 0, -0.04, 'gloss', 0.05); for (const s of [-1, 1]) { b.box(6.8, 0.09, 0.09, '#ffdc7a', 0, s * 0.72, 0.09, 'flow', 0); b.box(0.09, 1.5, 0.09, '#ffdc7a', s * 3.37, 0, 0.09, 'flow', 0); b.ball(0.2, '#ffbf2f', s * 3.45, 0.85, 0, 'gloss'); }
    row(6.6, 0.6, (x) => b.glow(x, 0.74, 0.16, 0.9, '#ffc95a')); b.at(0, 1.1, 0, 0, () => coin(b, 0.42));
  },
  plaza(b) {
    yard(b, CREAM, 'gloss', 0.1);
    for (let x = -8; x <= 8; x += 1.6) for (let z = 4.9; z < 7.7; z += 1.35) if ((Math.round((x + 8) / 1.6) + Math.round((z - 4.9) / 1.35)) % 2) b.box(1.58, 0.02, 1.33, '#c98f2b', x, 0.56, z, 'gloss', 0);
    b.box(17.7, 0.14, 0.16, GOLD, 0, 0.53, 7.7, 'gloss', 0); b.box(0.16, 0.14, 13.4, GOLD, 8.8, 0.53, 1, 'gloss', 0);
    b.box(2.6, 0.03, 3.3, '#b3162c', 1.2, 0.585, 6.1, 'matte', 0); for (const s of [-1, 1]) { b.box(0.08, 0.035, 3.3, '#ffd25a', 1.2 + s * 1.2, 0.59, 6.1, 'gloss', 0); // 紅毯
      for (const z of [5, 6.2, 7.4]) { b.cyl(0.05, 0.14, 0.85, GOLD, 1.2 + s * 1.6, 0.95, z, 'metal', 8); b.ball(0.1, PALE, 1.2 + s * 1.6, 1.42, z, 'gloss'); if (z < 7) b.cyl(0.04, 0.04, 1.2, '#b3162c', 1.2 + s * 1.6, 1.2, z + 0.6, 'matte', 6, [Math.PI / 2, 0, 0]); } }
    b.at(-8, 0.5, 2.6, -0.5, () => bull(b), 1.25);
    b.at(-4.6, 0.55, 6.2, 0, () => { b.cyl(1.1, 0.95, 0.42, CREAM, 0, 0.21, 0, 'gloss', 24); b.cyl(0.95, 0.95, 0.04, '#58b9e0', 0, 0.4, 0, 'water', 24); b.cyl(0.14, 0.2, 0.7, GOLD, 0, 0.7, 0, 'gloss', 10); b.cyl(0.5, 0.2, 0.16, GOLD, 0, 1.05, 0, 'gloss', 18); b.cyl(0.12, 0.5, 0.62, '#9fe0ff', 0, 0.76, 0, 'water', 18); b.turn(0, 0, 0, -1.3, () => b.at(0, 1.55, 0, 0, () => coin(b, 0.36))); b.glow(0, 1.2, 0, 3.4, '#ffc35a'); });
    b.at(8, 0.5, -2.6, 0, () => coins(b, 0, 0, 46)); b.at(6.4, 0.5, 6.6, 0, () => coins(b, 0, 0, 24, 0.24));
    for (const [x, z] of [[-6.5, 6.5], [1.2, 6.4], [7.4, 5.6], [8, 0]] as const) b.lamp(x, 2, z, 2.4, 6, -2.5, 4, '#ffbe62');
  },
};

// ───────── 霓虹：發光地板、流動燈管、全像投影和探照燈 ─────────

const NEON = ['#ff3fa4', '#2fe6ff', '#a66bff'] as const, INK = '#14162e';
const hoop = (b: Baker, r: number, c: string, rot: [number, number, number], t = 0.07) => b.put(geo(`hoop${t}`, () => new THREE.TorusGeometry(1, t, 6, 48)), 'glow', c, 0, 0, 0, rot, [r, r, r]);
const bars = (b: Baker, n: number, gap: number) => { for (let i = 0; i < n; i++) { const h = 0.5 + Math.abs(Math.sin(i * 1.9) + Math.sin(i * 0.7)) * 0.8; b.box(gap * 0.62, h, 0.16, NEON[i % 3]!, (i - (n - 1) / 2) * gap, h / 2, 0, 'flow', 0); } };
const neon: Skin = {
  slab: INK, trim: '#2fe6ff', metal: 'gloss', post: INK, far: '#221a4a', sign: ['#0b0a1e', '#8ff6ff'], crest: 8.4,
  room: { wall: '#2b2260', floor: '#171a3a', lamp: (f, i) => NEON[(f + i) % 3]! },
  pillar(b, h) { b.box(0.26, h, 0.26, INK, 0, h / 2, 0, 'gloss', 0.02); for (const [x, z, c] of [[0.14, 0.14, 0], [-0.14, 0.14, 1], [0.14, -0.14, 1]] as const) b.box(0.07, h, 0.07, NEON[c]!, x, h / 2, z, 'flow', 0); },
  inside(b, w, d, h) {
    for (let x = -w / 2 + 0.7; x < w / 2; x += 1.45) b.box(0.045, 0.02, d - 0.3, '#3d7bff', x, 0.035, 0, 'flow', 0);
    for (let z = -d / 2 + 0.6; z < d / 2; z += 1.45) b.box(w - 0.3, 0.02, 0.045, '#b03dff', 0, 0.035, z, 'flow', 0);
    b.box(w - 0.4, 0.07, 0.05, NEON[1], 0, h - 0.16, -d / 2 + 0.24, 'flow', 0); b.box(0.05, 0.07, d - 0.4, NEON[0], -w / 2 + 0.24, h - 0.16, 0, 'flow', 0);
    for (const [x, c] of [[-3.7, 0], [0.5, 1], [4.3, 2]] as const) { b.at(x, h - 0.5, 0.7, 0, () => { hoop(b, 0.62, NEON[c], [Math.PI / 2, 0, 0]); hoop(b, 0.36, '#ffffff', [Math.PI / 2, 0, 0]); }); b.glow(x, h - 0.5, 0.7, 3.6, NEON[c]); }
  },
  edge(b, w, d, f) {
    const c = NEON[f % 3]!, c2 = NEON[(f + 1) % 3]!;
    b.box(w + 0.5, 0.1, d + 0.5, INK, 0, -0.14, 0, 'gloss', 0);
    sides(b, w, d, (len) => { b.box(len + 0.56, 0.16, 0.12, c, 0, -0.06, 0.27, 'flow', 0); b.box(len + 0.1, 0.07, 0.07, c2, 0, -0.32, 0.04, 'flow', 0); b.box(len + 0.5, 0.3, 0.03, c, 0, 0.24, 0.22, 'glow', 0); b.box(len + 0.48, 0.24, 0.04, '#1c1b44', 0, 0.23, 0.22, 'gloss', 0); row(len, 1.7, (x) => b.glow(x, -0.08, 0.4, 2.7, c)); });
  },
  roof(b, w, d) {
    const r = Math.min(w, d) * 0.3, z = -d * 0.07;
    for (const [k, y, c] of [[0.84, 0.25, 0], [0.66, 0.75, 1], [0.48, 1.25, 2]] as const) { b.box(w * k, 0.5, d * k, INK, 0, y, z, 'gloss', 0.03); b.at(0, y + 0.2, z, 0, () => sides(b, w * k, d * k, (len) => { b.box(len + 0.06, 0.09, 0.08, NEON[c], 0, 0, 0.03, 'flow', 0); row(len, 1.9, (x) => b.glow(x, 0, 0.1, 2.2, NEON[c])); })); }
    b.at(0, 1.5, z + d * 0.26, 0, () => bars(b, Math.floor(w / 0.85), 0.5));
    b.at(0, 1.6 + r * 1.35, z, 0, () => { // 全像地球和光環
      b.turn(0, 0, 0, 0.5, () => { b.ball(r * 0.42, '#2b6dff', 0, 0, 0, 'glow'); for (let i = 0; i < 3; i++) hoop(b, r * 0.56, '#7df3ff', [0, (i * Math.PI) / 3, 0], 0.025); for (const y of [-0.3, 0, 0.3]) b.at(0, y * r, 0, 0, () => hoop(b, r * Math.sqrt(0.3136 - y * y), '#7df3ff', [Math.PI / 2, 0, 0], 0.025)); });
      b.turn(0, 0, 0, 1.1, () => { hoop(b, r, NEON[0], [0.35, 0, 0]); b.ball(0.2, '#ffffff', r, 0, 0, 'glow'); }); b.turn(0, 0, 0, -0.8, () => hoop(b, r * 1.22, NEON[1], [1.15, 0.3, 0], 0.05)); b.turn(0, 0, 0, 0.6, () => hoop(b, r * 0.8, NEON[2], [0.9, 1.2, 0]));
      b.glow(0, 0, 0.3, r * 5, '#4c7dff'); b.glow(0, 0, 0.3, r * 2.6, '#ff5ab8');
    });
    b.beam(1.3, 15, NEON[0], -w * 0.36, 0.5, -d * 0.3, [-0.15, 0, 0.3], 0.3); b.beam(1.3, 15, NEON[1], w * 0.38, 0.5, -d * 0.3, [-0.15, 0, -0.3], 0.3); b.beam(1, 13, NEON[2], w * 0.38, 0.5, d * 0.25, [0.1, 0, -0.45], 0.25);
    b.drift('bit', 0, 0.5, 0, w, 8, d, 26);
  },
  mini(b, w, d) {
    for (const [k, y, c] of [[0.8, 0.3, 0], [0.55, 0.9, 1]] as const) { b.box(w * k, 0.6, d * k, INK, 0, y, 0, 'gloss', 0); b.box(w * k + 0.1, 0.14, d * k + 0.1, NEON[c], 0, y + 0.24, 0, 'flow', 0); }
    const lo = (r: number, c: string, rot: [number, number, number]) => b.put(geo('hoopLo', () => new THREE.TorusGeometry(1, 0.08, 4, 22)), 'glow', c, 0, 3.6, 0, rot, [r, r, r]);
    b.turn(0, 0, 0, 1, () => { puff(b, 0.85, '#2b6dff', 0, 3.6, 0, 'glow'); lo(2, NEON[0], [0.35, 0, 0]); lo(2.4, NEON[1], [1.2, 0.3, 0]); }); b.glow(0, 3.6, 0.3, 9, '#7c6dff');
  },
  frame(b) { b.box(7, 1.7, 0.12, INK, 0, 0, -0.04, 'gloss', 0.03); for (const s of [-1, 1]) { b.box(6.9, 0.1, 0.1, NEON[0], 0, s * 0.76, 0.06, 'flow', 0); b.box(0.1, 1.6, 0.1, NEON[1], s * 3.42, 0, 0.06, 'flow', 0); b.box(7.5, 0.05, 0.06, NEON[2], 0, s * 0.96, 0, 'flow', 0); } row(6.8, 1.5, (x) => { b.glow(x, 0.76, 0.2, 2.2, NEON[0]); b.glow(x, -0.76, 0.2, 2.2, NEON[0]); }); },
  plaza(b, h) {
    yard(b, '#15173a', 'gloss', 0.1);
    for (let x = -8; x <= 8.1; x += 1.6) b.box(0.07, 0.02, 3.2, NEON[0], x, 0.56, 6.15, 'flow', 0); for (const z of [4.7, 5.7, 6.7, 7.65]) b.box(17.5, 0.02, 0.07, NEON[1], 0, 0.56, z, 'flow', 0);
    for (const z of [-4.5, -2.5, -0.5, 1.5, 3.5]) b.box(1.9, 0.02, 0.07, NEON[1], 7.8, 0.56, z, 'flow', 0); b.box(0.09, 0.03, 13.3, NEON[0], 8.75, 0.56, 1, 'flow', 0);
    b.box(0.5, h * 0.82, 1.6, INK, -7.5, 0.5 + h * 0.41, 3.2, 'gloss', 0.04); for (const z of [2.36, 4.04]) b.box(0.56, h * 0.82, 0.09, NEON[0], -7.5, 0.5 + h * 0.41, z, 'flow', 0); // 直立的燈箱
    row(h * 0.8, 1.35, (y, i) => { b.screen(1.35, 1.05, i, -7.23, 0.5 + h * 0.41 + y, 3.2, [0, Math.PI / 2, 0]); b.screen(0.44, 0.9, i + 1, -7.5, 0.5 + h * 0.41 + y, 4.01, [0, 0, 0]); b.glow(-7.2, 0.5 + h * 0.41 + y, 4.1, 2.8, NEON[i % 3]!); });
    for (const [x, c] of [[-5.5, 1], [5.9, 0]] as const) b.at(x, 0.55, 6.4, 0, () => { b.cyl(0.7, 0.8, 0.3, INK, 0, 0.15, 0, 'gloss', 24); b.at(0, 0.32, 0, 0, () => hoop(b, 0.7, NEON[c], [Math.PI / 2, 0, 0])); b.turn(0, 0, 0, 1.4, () => { b.put(geo('gem', () => new THREE.OctahedronGeometry(0.5)), 'glow', c ? '#8ff6ff' : '#ff8fd0', 0, 1.25, 0, undefined, [0.8, 1.3, 0.8]); b.at(0, 1.25, 0, 0, () => hoop(b, 0.75, NEON[2], [1.2, 0, 0], 0.04)); }); b.glow(0, 1.2, 0, 4.5, NEON[c]); });
    for (const [x, z, c] of [[-6, 6.5, 0], [0, 6.5, 1], [6, 6.5, 2], [8, 0, 0], [-8, 0, 1]] as const) b.lamp(x, 1.8, z, 5, 6, -2.5, 4, NEON[c]);
  },
};

// ───────── 櫻花：整片櫻花樹、瀑布、搖晃的紫藤和飄落的花瓣 ─────────

const PINK = ['#ffb7cf', '#ff9dbd', '#ffd3e0', '#ffc4d8'] as const, BARK = '#6b4632', WOOD = '#b98d5e';
/** 櫻花樹；s＝1 大約 5 高。 */
function sakura(b: Baker, x: number, y: number, z: number, s: number, full = true) {
  b.at(x, y, z, 0.3, () => {
    b.cyl(0.2, 0.38, 1.6, BARK, 0, 0.8, 0, 'matte', 10, [0, 0, 0.12]); for (const [dx, dz, t] of [[0.7, 0.2, -0.75], [-0.75, 0.1, 0.8], [0.05, -0.5, 0.1]] as const) b.cyl(0.09, 0.19, 1.5, BARK, dx, 2, dz, 'matte', 8, [dz * -0.9, 0, t]);
    for (const [px, py, pz, r] of [[0, 3.5, 0, 1.25], [-1.35, 2.85, 0.2, 1], [1.4, 2.9, 0.1, 1.05], [0.3, 2.75, 1.1, 0.95], [-0.3, 2.9, -1.1, 0.95], [0.85, 3.9, -0.3, 0.8], [-0.85, 3.8, 0.35, 0.8], [-2.1, 2.5, -0.1, 0.62], [2.15, 2.55, 0.3, 0.66]] as const) { puff(b, r, pick(PINK), px, py, pz, 'matte', [1, 0.8, 1]); if (full) for (let i = 0; i < 9; i++) { const a = rnd() * 6.3, k = rnd() * 1.5 - 0.35; puff(b, 0.3, pick(PINK), px + Math.cos(a) * r * Math.cos(k), py + Math.sin(k) * r * 0.8, pz + Math.sin(a) * r * Math.cos(k)); } }
    b.glow(0, 3.1, 1, 6.5, '#ff7fab'); b.lamp(0, 1.5, 1.6, 2.2, 4.5, 0, 6, '#ff9dbd');
  }, s);
}
function wisteria(b: Baker, x: number, y: number, z: number, n: number, colors: readonly string[] = ['#b58cf0', '#cfa8ff', '#9a72e0']) {
  b.hang(x, y, z, 0.13, () => { for (let i = 0; i < n; i++) puff(b, 0.12 - i * 0.012, colors[i % 3]!, x + (rnd() - 0.5) * 0.07, y - 0.08 - i * 0.14, z, 'glow'); });
}
function stoneLamp(b: Baker, x: number, y: number, z: number, s = 1) { b.at(x, y, z, 0, () => { b.cyl(0.3, 0.36, 0.14, '#b9b6ac', 0, 0.07, 0, 'matte', 6); b.cyl(0.11, 0.14, 0.6, '#c9c6bb', 0, 0.42, 0, 'matte', 8); b.box(0.42, 0.34, 0.42, '#ffd9a0', 0, 0.88, 0, 'glow', 0); for (const [a, c] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) b.box(0.1, 0.36, 0.1, '#c9c6bb', a * 0.19, 0.88, c * 0.19, 'matte', 0); b.cyl(0.08, 0.5, 0.26, '#a9a69c', 0, 1.17, 0, 'matte', 6); puff(b, 0.09, '#c9c6bb', 0, 1.34, 0); b.glow(0, 0.9, 0.2, 2.6, '#ffc27a'); b.lamp(0, 1.1, 0.3, 1.6, 3.2, -1.5, 3, '#ffbe7a'); }, s); }
const garden: Skin = {
  slab: '#f6f1e8', trim: '#8fb07a', metal: 'gloss', post: WOOD, far: '#e0aebb', sign: ['#2f4a34', '#ffe3ec'], crest: 7.6,
  room: { wall: '#e9dcc6', floor: '#c99f72', lamp: (_f, i) => (i === 1 ? '#ffb0c8' : '#ffc890') },
  pillar(b, h) { b.cyl(0.15, 0.18, h, WOOD, 0, h / 2, 0, 'gloss', 10); for (let i = 0; i < 15; i++) { const a = i * 0.9; puff(b, 0.13, i % 3 ? '#5f9a63' : pick(PINK), Math.cos(a) * 0.17, 0.15 + (i * (h - 0.3)) / 15, Math.sin(a) * 0.17, 'matte', [1, 0.8, 1]); } },
  inside(b, w, d, h) {
    for (let z = -d / 2 + 0.5; z < d / 2; z += 0.85) b.box(w - 0.2, 0.015, 0.03, '#a27a50', 0, 0.033, z, 'matte', 0);
    for (const x of [-3.7, 0.5, 4.3]) { b.cyl(0.015, 0.015, 0.34, WOOD, x, h - 0.17, 0.7, 'matte', 5); b.hang(x, h - 0.1, 0.7, 0.07, () => { puff(b, 0.34, '#fff0dc', x, h - 0.56, 0.7, 'glow', [1, 0.85, 1]); b.cyl(0.14, 0.14, 0.05, WOOD, x, h - 0.28, 0.7, 'matte', 10); }); b.glow(x, h - 0.55, 0.7, 3, '#ffc9a0'); }
    row(w - 1, 1.1, (x) => { for (let k = 0; k < 4; k++) puff(b, 0.16, k % 2 ? '#6fa868' : pick(PINK), x + k * 0.22 - 0.3, h - 0.12 - rnd() * 0.12, -d / 2 + 0.35); }); // 牆頂的花
  },
  edge(b, w, d) {
    sides(b, w, d, (len) => {
      b.box(len + 0.9, 0.34, 0.5, WOOD, 0, -0.12, 0.25, 'matte', 0.04); b.box(len + 0.94, 0.06, 0.54, '#d9b483', 0, 0.06, 0.25, 'matte', 0.02);
      row(len + 0.7, 0.44, (x, i) => { puff(b, 0.24, i % 3 ? '#5f9a63' : '#7fb872', x, 0.12, 0.26, 'matte', [1, 0.8, 0.95]); for (let k = 0; k < 2; k++) puff(b, 0.12, pick(PINK), x + rnd() * 0.3 - 0.15, 0.24 + rnd() * 0.1, 0.24 + rnd() * 0.22); });
      row(len + 0.5, 0.62, (x, i) => wisteria(b, x, -0.26, 0.42, 3 + ((i * 7) % 5), i % 4 ? undefined : PINK)); row(len, 2.6, (x) => b.glow(x, -0.3, 0.6, 2.4, '#d98cff'));
    });
  },
  roof(b, w, d) {
    const k = Math.min(w, d) / 8.9;
    b.box(w - 0.3, 0.3, d - 0.3, '#6fa564', 0, 0.12, 0, 'matte', 0.08); for (let i = 0; i < 46; i++) puff(b, 0.09, pick(PINK), (rnd() - 0.5) * (w - 0.8), 0.29, (rnd() - 0.5) * (d - 0.8), 'matte', [1.3, 0.4, 1.3]);
    sakura(b, w * 0.16, 0.25, -d * 0.1, 1.5 * k); if (w > 10) { sakura(b, -w * 0.3, 0.25, -d * 0.18, 1.15 * k); sakura(b, w * 0.38, 0.25, d * 0.28, 0.55, false); stoneLamp(b, w * 0.2, 0.25, d * 0.36); }
    b.box(w * 0.22, 0.1, 0.9, '#7fd0ea', w * 0.38, 0.28, -d * 0.4, 'water', 0);
    for (let i = 0; i < 7; i++) puff(b, 0.26, '#a9a69c', w * 0.28 + i * 0.28, 0.32, -d * 0.4 + 0.55, 'matte', [1, 0.7, 1]);
    b.drift('petal', 0, -7, 1, w + 6, 13, d + 6, 64);
  },
  mini(b, w, d) {
    b.box(w - 0.2, 0.3, d - 0.2, '#6fa564', 0, 0.15, 0, 'matte', 0); b.cyl(0.25, 0.45, 2.4, BARK, 0, 1.3, 0, 'matte', 6);
    for (const [x, y, z, r] of [[0, 4.3, 0, 1.6], [-1.6, 3.4, 0.2, 1.25], [1.6, 3.5, 0, 1.3], [0.3, 3.3, 1.3, 1.15], [-0.3, 3.5, -1.3, 1.15]] as const) b.put(geo('puff2', () => new THREE.IcosahedronGeometry(1, 2)), 'matte', pick(PINK), x, y, z, undefined, [r, r * 0.8, r]);
    b.glow(0, 3.6, 1, 8, '#ff7fab');
  },
  frame(b) { b.box(6.9, 1.6, 0.14, WOOD, 0, 0, -0.04, 'gloss', 0.05); row(7, 0.34, (x, i) => { for (const s of [-1, 1]) { puff(b, 0.19, i % 2 ? '#6fa868' : '#5f9a63', x, s * 0.8, 0.04); puff(b, 0.14, pick(PINK), x + 0.1, s * 0.82 + 0.06, 0.18); } }); for (const s of [-1, 1]) for (let i = 0; i < 5; i++) puff(b, 0.19, i % 2 ? pick(PINK) : '#6fa868', s * 3.45, -0.6 + i * 0.3, 0.06); },
  plaza(b, h) {
    yard(b, '#79a867', 'matte', 0.11);
    for (let i = 0; i < 9; i++) b.cyl(0.52, 0.52, 0.06, '#ddd6c6', 1.2 + Math.sin(i * 1.4) * 0.25, 0.58, 4.9 + i * 0.34, 'matte', 10);
    b.cyl(1.6, 1.6, 0.05, '#4fb0d6', -4.6, 0.58, 6.1, 'water', 28); ring(16, 1.65, (x, z) => puff(b, 0.24, '#b9b6ac', -4.6 + x, 0.6, 6.1 + z, 'matte', [1.1, 0.7, 1])); for (const [x, z] of [[-5.2, 6.4], [-4, 5.6], [-4.3, 6.8]] as const) { b.cyl(0.26, 0.26, 0.03, '#5f9a63', x, 0.63, z, 'matte', 12); puff(b, 0.12, pick(PINK), x, 0.7, z); }
    b.at(-4.6, 0.62, 6.1, 0.5, () => { for (let i = 0; i < 9; i++) { const a = (i - 4) / 4; b.box(0.5, 0.08, 0.95, '#c4452f', a * 1.9, 0.62 * (1 - a * a), 0, 'gloss', 0.02, [0, 0, -a * 0.6]); for (const s of [-1, 1]) if (i % 2 === 0) b.cyl(0.045, 0.045, 0.5, '#c4452f', a * 1.9, 0.62 * (1 - a * a) + 0.28, s * 0.45, 'gloss', 6); } for (const s of [-1, 1]) for (let i = 0; i < 8; i++) { const a = (i - 3.5) / 4; b.box(0.52, 0.06, 0.07, '#e05a3c', a * 1.9, 0.62 * (1 - a * a) + 0.54, s * 0.45, 'gloss', 0, [0, 0, -a * 0.6]); } }); // 紅橋
    sakura(b, -8.1, 0.5, 3.6, 0.95); sakura(b, 8, 0.5, 5.9, 0.55); sakura(b, -7.9, 0.5, -3.4, 0.9, false);
    for (const [x, z] of [[-0.6, 6.9], [3, 6.9], [7.9, 1.6]] as const) stoneLamp(b, x, 0.55, z, 1.05);
    b.box(0.1, h, 1.5, '#8fdcf5', 7.05, 0.5 + h / 2, -3.55, 'water', 0); b.cyl(1.35, 1.35, 0.08, '#4fb0d6', 7.6, 0.6, -3.5, 'water', 24); ring(12, 1.4, (x, z) => puff(b, 0.3, '#a9a69c', 7.6 + x, 0.62, -3.5 + z, 'matte', [1, 0.8, 1])); for (let i = 0; i < 8; i++) puff(b, 0.24, '#e8fbff', 7.25 + rnd() * 0.5, 0.68 + rnd() * 0.2, -4.2 + i * 0.2, 'glow', [1, 0.6, 1]); b.glow(7.3, 1, -3.4, 4, '#8fdcff'); // 瀑布
    for (let i = 0; i < 70; i++) puff(b, 0.09, pick(PINK), (rnd() - 0.5) * 17, 0.57, 4.7 + rnd() * 2.9, 'matte', [1.4, 0.3, 1.4]);
  },
};

// ───────── 宮殿：翹角大屋頂、金龍柱、石獅和滿街燈籠 ─────────

const JADE = '#14705a', RED = '#b3262b', GILT = '#f3c445';
/** 往上翹的瓦片屋簷：外圍 w×d，往上收到 tw×td，高 h。 */
function eave(b: Baker, w: number, d: number, tw: number, td: number, y: number, h: number, lift = 0.5) {
  const g = geo(`eave${[w, d, tw, td, h, lift].map((n) => n.toFixed(2))}`, () => {
    const pos: number[] = [], index: number[] = [], T = 6;
    for (const [len, top, out, outTop, turn] of [[w, tw, d, td, 0], [d, td, w, tw, 1], [w, tw, d, td, 2], [d, td, w, tw, 3]] as const) {
      const n = Math.max(8, Math.round(len / 0.19)), base = pos.length / 3, c = [1, 0, -1, 0][turn]!, s = [0, 1, 0, -1][turn]!;
      for (let j = 0; j <= T; j++) for (let i = 0; i <= n; i++) {
        const t = j / T, u = (i / n) * 2 - 1, x = (u * (len + (top - len) * t)) / 2, z = (out + (outTop - out) * t) / 2, py = h * t ** 1.5 + lift * (1 - t) ** 2 * u ** 6 + (i % 2 ? 0.1 : 0);
        pos.push(x * c + z * s, py, z * c - x * s);
      }
      for (let j = 0; j < T; j++) for (let i = 0; i < n; i++) { const a = base + j * (n + 1) + i, k = a + n + 1; index.push(a, a + 1, k, a + 1, k + 1, k); }
    }
    const e = new THREE.BufferGeometry(); e.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); e.setIndex(index); e.computeVertexNormals(); return e;
  });
  b.put(g, 'gloss', JADE, 0, y, 0);
  corners(1, 1, (x, z) => { // 屋脊和翹角
    const at = (t: number) => [x * (w + (tw - w) * t), y + h * t ** 1.5 + lift * (1 - t) ** 2 + 0.1, z * (d + (td - d) * t)] as const;
    for (let i = 0; i < 5; i++) { const [ax, ay, az] = at(i / 5), [bx, by, bz] = at((i + 1) / 5), len = Math.hypot(bx - ax, by - ay, bz - az), e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(bx - ax, by - ay, bz - az).divideScalar(len))); b.cyl(0.09, 0.09, len + 0.06, GILT, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, 'gloss', 6, [e.x, e.y, e.z]); }
    const [ex, ey, ez] = at(0); b.ball(0.17, '#ffdc7a', ex, ey + 0.16, ez, 'gloss', [1, 1.7, 1]);
  });
  b.at(0, y - 0.02, 0, 0, () => sides(b, w, d, (len) => row(len - 0.9, 0.38, (x) => b.cyl(0.09, 0.09, 0.1, GILT, x, 0.02, 0, 'gloss', 8, [Math.PI / 2, 0, 0]))));
}
/** 會搖的燈籠，掛點在 (x, y, z)。 */
const lantern = (b: Baker, x: number, y: number, z: number, s = 1) => {
  b.hang(x, y, z, 0.16, () => b.at(x, y, z, 0, () => { b.cyl(0.02, 0.02, 0.26, GILT, 0, -0.12, 0, 'metal', 5); puff(b, 0.24, '#ff3d2a', 0, -0.44, 0, 'glow', [1, 0.86, 1]); puff(b, 0.17, '#ffb04a', 0, -0.44, 0.1, 'glow', [0.8, 0.8, 0.9]); for (const k of [-0.25, -0.64]) b.cyl(0.12, 0.12, 0.07, GILT, 0, k, 0, 'metal', 7); b.cyl(0.03, 0.06, 0.26, '#ffcf4a', 0, -0.8, 0, 'metal', 6); }, s));
  b.glow(x, y - 0.44 * s, z + 0.1, 2.3 * s, '#ff5a2a');
};
function lion(b: Baker) {
  const m: Surface = 'gloss', g = '#e8dcc0';
  b.box(1.2, 0.6, 1.3, RED, 0, 0.3, 0, 'gloss', 0.04); b.box(1.28, 0.1, 1.38, GILT, 0, 0.6, 0, 'gloss', 0.02);
  b.ball(0.42, g, 0, 1.1, -0.12, m, [0.95, 1.15, 1.1]); b.ball(0.38, g, 0, 1.72, 0.16, m); ring(11, 0.36, (x, y) => b.ball(0.15, GILT, x, 1.74 + y, 0.02, m)); b.ball(0.2, g, 0, 1.62, 0.45, m, [1.1, 0.8, 0.8]);
  for (const s of [-1, 1]) { b.cyl(0.1, 0.13, 0.7, g, s * 0.24, 0.98, 0.34, m, 8); b.ball(0.14, g, s * 0.24, 0.72, 0.44, m); b.ball(0.05, '#23272f', s * 0.14, 1.82, 0.49, m); }
  b.ball(0.18, GILT, 0.24, 0.84, 0.56, m);
}
const palace: Skin = {
  slab: '#a3282c', trim: GILT, metal: 'gloss', post: RED, far: '#a5343a', sign: ['#3a0d10', '#ffd76a'], crest: 8.2,
  room: { wall: '#8f2528', floor: '#7a3226', lamp: () => '#ffae62' },
  pillar(b, h) { b.cyl(0.26, 0.3, 0.2, '#e8dcc0', 0, 0.1, 0, 'gloss', 14); b.cyl(0.17, 0.17, h, RED, 0, h / 2, 0, 'gloss', 14); for (let i = 0; i < 26; i++) { const a = i * 0.62; b.ball(0.085, GILT, Math.cos(a) * 0.19, 0.35 + (i * (h - 0.75)) / 26, Math.sin(a) * 0.19, 'gloss'); } b.cyl(0.3, 0.2, 0.22, GILT, 0, h - 0.11, 0, 'gloss', 14); },
  inside(b, w, d, h) {
    b.box(w - 1.2, 0.02, 0.07, GILT, 0, 0.035, d / 2 - 0.5, 'gloss', 0); b.box(w - 1.2, 0.02, 0.07, GILT, 0, 0.035, -d / 2 + 0.7, 'gloss', 0); for (const s of [-1, 1]) b.box(0.07, 0.02, d - 1.2, GILT, s * (w / 2 - 0.6), 0.035, 0.1, 'gloss', 0);
    const lattice = (len: number) => { for (let x = -len / 2 + 0.5; x < len / 2 - 0.2; x += 0.52) b.box(0.05, 2.2, 0.05, GILT, x, 1.95, 0, 'gloss', 0); for (const y of [1.2, 1.95, 2.7]) b.box(len - 0.6, 0.05, 0.05, GILT, 0, y, 0, 'gloss', 0); }; // 窗花
    b.at(0, 0, -d / 2 + 0.14, 0, () => lattice(w)); b.at(-w / 2 + 0.14, 0, 0, Math.PI / 2, () => lattice(d));
    for (const x of [-4.4, -2.1, 0.2, 2.5, 4.8]) lantern(b, x, h, 1, 1.15);
  },
  edge(b, w, d, f) {
    if (!f) { b.box(w + 0.7, 0.1, d + 0.7, GILT, 0, -0.06, 0, 'gloss', 0.02); return; }
    eave(b, w + 1.9, d + 1.9, w - 0.1, d - 0.1, -0.72, 0.62, 0.42);
    sides(b, w, d, (len) => { row(len + 0.2, 0.55, (x, i) => b.box(0.3, 0.2, 0.3, i % 2 ? GILT : '#2f6fb0', x, -0.62, 0.3, 'gloss', 0)); row(len + 1.2, 1.55, (x) => lantern(b, x, -0.7, 0.8, 0.9)); row(len, 0.5, (x) => b.box(0.07, 0.4, 0.07, RED, x, 0.2, 0.02, 'gloss', 0)); b.box(len, 0.09, 0.12, GILT, 0, 0.42, 0.02, 'gloss', 0); });
  },
  roof(b, w, d) {
    const W = w * 0.7, D = d * 0.56, z = -d * 0.1;
    b.at(0, 0, z, 0, () => {
      b.box(W + 1, 0.3, D + 1.1, '#efe3cf', 0, 0.15, 0, 'gloss', 0.04); b.box(W - 0.9, 1.9, D - 0.9, '#8f2528', 0, 1.2, 0, 'gloss', 0.02); b.at(0, 1.25, 0, 0, () => sides(b, W - 0.9, D - 0.9, (len) => row(len - 0.3, 0.95, (x) => { b.box(0.7, 1.25, 0.05, '#ffcf7a', x, 0, 0.02, 'glow', 0); for (const k of [-0.18, 0.18]) b.box(0.05, 1.25, 0.05, RED, x + k, 0, 0.05, 'gloss', 0); for (const k of [-0.3, 0.3]) b.box(0.7, 0.05, 0.05, RED, x, k, 0.05, 'gloss', 0); b.glow(x, 0, 0.3, 1.9, '#ff9d3a'); })));
      b.at(0, 0, 0, 0, () => sides(b, W, D, (len) => row(len, 1.7, (x) => b.cyl(0.13, 0.13, 2, RED, x, 1.2, 0, 'gloss', 10))));
      eave(b, W + 2.6, D + 2.4, W - 0.8, D - 0.8, 2, 1.05, 0.7); sides(b, W + 1.8, D + 1.6, (len) => row(len, 1.5, (x) => lantern(b, x, 2, 0, 1.1)));
      b.box(W - 1, 0.9, D - 1, RED, 0, 3.3, 0, 'gloss', 0.02); b.at(0, 3.35, 0, 0, () => sides(b, W - 1, D - 1, (len) => { row(len, 0.5, (x) => b.box(0.28, 0.3, 0.12, GILT, x, 0, 0.03, 'gloss', 0)); }));
      eave(b, W + 1.2, D + 1.1, W * 0.5, 0.3, 3.65, 1.75, 0.75);
      b.box(W * 0.54, 0.34, 0.34, GILT, 0, 5.5, 0, 'gloss', 0.04); for (const s of [-1, 1]) { b.ball(0.32, GILT, s * W * 0.28, 5.75, 0, 'gloss', [0.9, 1.3, 0.7]); b.cyl(0, 0.15, 0.7, GILT, s * W * 0.3, 6.3, 0, 'gloss', 6, [0, 0, s * 0.5]); }
      b.turn(0, 0, 0, 1, () => b.ball(0.38, '#ffdf7a', 0, 6.3, 0, 'glow')); b.glow(0, 6.3, 0.2, 5, '#ffb03a'); b.cyl(0.1, 0.24, 0.4, GILT, 0, 5.8, 0, 'gloss', 10); // 寶珠
      for (const [x, k] of [[-W / 2, D], [0, D], [W / 2, D], [W, 0]] as const) b.lamp(x, 1.2, k, 2.2, 6.5, -1, 8, '#ff9a4a');
    });
    b.drift('sky', 0, 1, -2, w + 7, 12, d + 2, 9);
  },
  mini(b, w, d) {
    b.box(w * 0.66, 1.9, d * 0.66, RED, 0, 0.95, 0, 'gloss', 0); b.box(w * 0.67, 0.9, d * 0.67, '#ffcf7a', 0, 0.95, 0, 'glow', 0); b.box(w * 0.42, 0.9, d * 0.42, RED, 0, 3.1, 0, 'gloss', 0);
    b.at(0, 0, 0, Math.PI / 4, () => { for (const [r, y, h] of [[0.66, 1.9, 1], [0.5, 3.4, 1.9]] as const) { b.cyl(y > 3 ? 0.15 : w * 0.3, w * r, h, JADE, 0, y + h / 2, 0, 'gloss', 4); b.cyl(w * r + 0.05, w * r + 0.05, 0.12, GILT, 0, y, 0, 'gloss', 4); } });
    puff(b, 0.36, '#ffdf7a', 0, 5.5, 0, 'glow'); corners(w * 0.9, d * 0.9, (x, z) => { puff(b, 0.3, '#ff3d2a', x, 1.5, z, 'glow'); b.glow(x, 1.5, z, 2.6, '#ff5a2a'); }); b.glow(0, 5.5, 0.2, 5, '#ffb03a');
  },
  frame(b) { b.box(6.95, 1.66, 0.14, RED, 0, 0, -0.04, 'gloss', 0.04); for (const s of [-1, 1]) { b.box(6.95, 0.14, 0.14, GILT, 0, s * 0.76, 0.05, 'gloss', 0.02); b.box(0.14, 1.6, 0.14, GILT, s * 3.42, 0, 0.05, 'gloss', 0.02); lantern(b, s * 3.75, 0.5, 0.15, 1.15); } b.at(0, 0, 0, 0, () => eave(b, 8, 1.2, 7, 0.1, 0.86, 0.4, 0.3)); },
  plaza(b) {
    yard(b, '#cdbb9c', 'gloss', 0.1); yard(b, '#efe3cf', 'gloss', 0.18, -7.9, 6.9); b.box(0.12, 0.1, 13.4, RED, 8.75, 0.55, 1, 'gloss', 0); b.box(17.6, 0.1, 0.12, RED, 0, 0.55, 7.65, 'gloss', 0);
    b.box(3, 0.04, 3.2, '#a3182a', 1.2, 0.65, 6, 'matte', 0); for (const s of [-1, 1]) { b.box(0.14, 0.05, 3.2, GILT, 1.2 + s * 1.35, 0.655, 6, 'gloss', 0); b.at(1.2 + s * 2.45, 0.55, 6.6, 0.25, () => lion(b), 1.05); }
    for (const [x, z] of [[-3.5, 7.2], [-5.5, 7.2], [-7.5, 7.2], [6.4, 7.2], [8.2, 6], [8.2, 3], [8.2, 0], [8.2, -3], [-7.8, 4.6], [-7.8, 1.2]] as const) { b.cyl(0.07, 0.1, 2.5, RED, x, 1.7, z, 'gloss', 8); b.box(0.9, 0.09, 0.09, GILT, x, 2.95, z, 'gloss', 0); for (const s of [-1, 1]) lantern(b, x + s * 0.4, 2.92, z, 1); } // 沿街的燈籠架
    for (const [x, z] of [[-6, 6.3], [1.2, 6.6], [7, 6.3], [8, 0], [-8, 2]] as const) b.lamp(x, 2, z, 2.6, 6.5, -2.5, 4, '#ff8a4a');
  },
};

export const SKINS: Record<TowerId, Skin> = { '': plain, gold, neon, garden, palace };
