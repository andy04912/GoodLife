// 大樓外觀：樓板、收邊、每層樓外緣的裝飾，和屋頂的擺設。自己的大樓和街上別人的大樓共用。
import type { TowerId } from '../../../shared/perks.ts';
import { C, pick, rnd, type Baker, type Surface } from './kit.ts';

interface Skin {
  slab: string; trim: string; metal: Surface; // metal：樓板的材質
  post: string; // 柱子
  far: string; // 街上看到的牆面顏色
  sign: [string, string]; // 招牌的底色和字色
  /** 一層樓外緣的裝飾；w、d 是樓板大小，y＝0 是這層樓的地板。f 是第幾層。 */
  edge?: (b: Baker, w: number, d: number, f: number) => void;
  /** 屋頂擺設，以 (0, 0, 0) 為中心，大約 4 寬、4 高。 */
  roof?: (b: Baker) => void;
}

const row = (len: number, step: number, fn: (x: number, i: number) => void) => { const n = Math.max(1, Math.round(len / step)); for (let i = 0; i < n; i++) fn(-len / 2 + ((i + 0.5) * len) / n, i); };
/** 前面和右面各做一次：看得到的就是這兩面。座標轉成「沿著牆 x、往外 z」。 */
const sides = (b: Baker, w: number, d: number, fn: (len: number) => void) => { b.at(0, 0, d / 2, 0, () => fn(w)); b.at(w / 2, 0, 0, Math.PI / 2, () => fn(d)); };

const plain: Skin = { slab: C.slab, trim: C.trim, metal: 'gloss', post: C.trim, far: '', sign: ['#1a1210', '#ffd596'] };

const gold: Skin = {
  slab: '#eeb63a', trim: '#fff0b8', metal: 'gloss', post: '#f0c24a', far: '#c08a24', sign: ['#3a2205', '#ffe08a'],
  edge(b, w, d) { sides(b, w, d, (len) => row(len, 1.1, (x) => { b.ball(0.075, '#fff0c0', x, -0.15, 0.04, 'glow'); b.glow(x, -0.15, 0.1, 0.75, '#ffc95a'); })); },
  roof(b) {
    b.box(2.6, 0.35, 1.3, '#b97f1c', 0, 0.18, 0, 'metal', 0.05);
    b.at(0, 2, 0, 0.5, () => { // 大金幣
      b.cyl(1.6, 1.6, 0.34, '#ffc93c', 0, 0, 0, 'gloss', 48, [Math.PI / 2, 0, 0]);
      for (const s of [-1, 1]) { b.cyl(1.3, 1.3, 0.05, '#e8a32a', 0, 0, s * 0.17, 'gloss', 48, [Math.PI / 2, 0, 0]); b.box(0.62, 0.62, 0.1, '#fff0b8', 0, 0, s * 0.2, 'metal', 0.02); for (const [x, y] of [[0, 0.72], [0, -0.72], [0.72, 0], [-0.72, 0]] as const) b.ball(0.12, '#fff0b8', x, y, s * 0.2, 'metal'); }
    });
    b.glow(0, 2, 0.6, 7, '#ffb93a');
    for (let i = 0; i < 6; i++) b.box(0.62, 0.2, 0.3, '#ffd25a', 1.75 + (i % 2) * 0.1, 0.12 + Math.floor(i / 2) * 0.21, 0.9 - (i % 2) * 0.36, 'metal', 0.03);
  },
};

const NEON = ['#ff3fa4', '#2fe6ff', '#a66bff'] as const;
const neon: Skin = {
  slab: '#1a1d33', trim: '#39406b', metal: 'gloss', post: '#2a2f52', far: '#2a2350', sign: ['#0b0a1e', '#7df3ff'],
  edge(b, w, d, f) {
    const c = NEON[f % 3]!;
    sides(b, w, d, (len) => { b.box(len, 0.09, 0.07, c, 0, -0.08, 0.05, 'glow', 0); b.box(len, 0.035, 0.05, NEON[(f + 1) % 3]!, 0, -0.27, 0.05, 'glow', 0); row(len, 1.5, (x) => b.glow(x, -0.1, 0.15, 1.9, c)); });
  },
  roof(b) {
    b.cyl(1.3, 1.5, 0.3, '#1a1d33', 0, 0.15, 0, 'gloss', 32);
    for (const [r, c, y] of [[1.55, '#ff3fa4', 2.1], [1.15, '#2fe6ff', 2.1], [0.75, '#a66bff', 2.1]] as const) for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2; b.box(0.11, (r * Math.PI * 2) / 38, 0.11, c, Math.cos(a) * r, y + Math.sin(a) * r, 0, 'glow', 0, [0, 0, a]); }
    b.ball(0.34, '#ffffff', 0, 2.1, 0, 'glow'); b.glow(0, 2.1, 0.2, 8, '#ff5ab8'); b.glow(0, 2.1, 0.3, 4, '#5ce8ff');
    b.cyl(0.08, 0.12, 0.5, '#39406b', 0, 0.45, 0, 'metal', 10);
  },
};

const PINK = ['#ffb7cf', '#ff9dbd', '#ffd3e0'] as const;
const garden: Skin = {
  slab: '#f6f1e8', trim: '#a9c08a', metal: 'gloss', post: '#b98d5e', far: '#8fae95', sign: ['#2f4a34', '#ffe3ec'],
  edge(b, w, d) {
    sides(b, w, d, (len) => {
      b.box(len, 0.24, 0.34, '#b98d5e', 0, -0.13, 0.2, 'matte', 0.03);
      row(len, 0.42, (x, i) => { b.ball(0.2, i % 3 ? '#5f9a63' : '#7fb872', x, 0.05, 0.22, 'matte', [1, 0.75, 0.9]); b.ball(0.095, pick(PINK), x + 0.08, 0.2, 0.28 + rnd() * 0.1); if (i % 2) b.ball(0.12, '#5f9a63', x, -0.32 - rnd() * 0.14, 0.36, 'matte', [0.8, 1.5, 0.6]); });
    });
  },
  roof(b) {
    b.cyl(1.5, 1.35, 0.42, '#b98d5e', 0, 0.2, 0, 'matte', 32); b.cyl(1.38, 1.38, 0.06, '#6fa564', 0, 0.42, 0, 'matte', 32);
    b.cyl(0.13, 0.26, 1.7, '#6b4632', 0, 1.2, 0, 'matte', 10, [0, 0, 0.1]); for (const s of [-1, 1]) b.cyl(0.07, 0.12, 1.2, '#6b4632', s * 0.45, 2.15, 0, 'matte', 8, [0, 0, s * -0.85]);
    for (const [x, y, z, r] of [[0, 3.2, 0, 1.05], [-1, 2.75, 0.1, 0.8], [1, 2.8, 0, 0.82], [0.2, 2.75, 0.75, 0.75], [-0.3, 2.9, -0.75, 0.75], [0.6, 3.45, -0.2, 0.65], [-0.65, 3.4, 0.2, 0.62]] as const) b.ball(r, pick(PINK), x, y, z);
    for (let i = 0; i < 26; i++) { const a = rnd() * 6.3, r = 0.5 + rnd() * 1.7; b.ball(0.06, pick(PINK), Math.cos(a) * r, r < 1.3 ? 0.47 : 0.05, Math.sin(a) * r, 'matte', [1, 0.4, 1]); }
    b.glow(0, 2.9, 0.4, 5.5, '#ff9dbd');
  },
};

const TILE = '#2f8f74';
const lantern = (b: Baker, x: number, y: number, z: number, s = 1) => b.at(x, y, z, 0, () => { b.cyl(0.02, 0.02, 0.3, C.trim, 0, 0.3, 0, 'metal', 5); b.ball(0.2, '#ff4b3a', 0, 0, 0, 'glow', [1, 0.85, 1]); for (const k of [-1, 1]) b.cyl(0.1, 0.1, 0.06, '#f0c64a', 0, k * 0.17, 0, 'metal', 10); b.glow(0, 0, 0.1, 1.9, '#ff6a3a'); }, s);
/** 四面斜的瓦片屋頂，屋角往上翹。 */
function hip(b: Baker, half: number, y: number, h: number) {
  b.at(0, y, 0, Math.PI / 4, () => { b.cyl(half * 0.25, half * 1.42, h, TILE, 0, h / 2, 0, 'gloss', 4); });
  b.box(half * 2.1, 0.1, half * 2.1, '#f0c64a', 0, y, 0, 'metal', 0.02);
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.ball(half * 0.07 + 0.04, '#f0c64a', x * half * 1.04, y + 0.16, z * half * 1.04, 'metal', [1, 1.6, 1]);
}
const palace: Skin = {
  slab: '#a3282c', trim: '#f0c64a', metal: 'gloss', post: '#b52f30', far: '#9a3336', sign: ['#3a0d10', '#ffd76a'],
  edge(b, w, d) {
    sides(b, w, d, (len) => { b.box(len + 0.5, 0.07, 0.8, TILE, 0, -0.28, 0.32, 'gloss', 0.02, [0.42, 0, 0]); row(len + 0.3, 0.42, (x) => b.cyl(0.055, 0.055, 0.8, '#3fae8d', x, -0.23, 0.34, 'gloss', 6, [Math.PI / 2 + 0.42, 0, 0])); b.box(len + 0.55, 0.07, 0.07, '#f0c64a', 0, -0.44, 0.68, 'metal', 0); });
    for (const [x, z] of [[-w / 2 + 0.4, d / 2 + 0.6], [w / 2 + 0.55, d / 2 + 0.55], [w / 2 + 0.6, -d / 2 + 0.4]] as const) lantern(b, x, -0.95, z);
  },
  roof(b) { // 涼亭
    b.box(3.3, 0.3, 3.3, '#efe3cf', 0, 0.15, 0, 'gloss', 0.04);
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.cyl(0.12, 0.12, 1.7, '#b52f30', x * 1.2, 1.15, z * 1.2, 'gloss', 12);
    hip(b, 1.75, 2, 0.85); b.cyl(0.55, 0.55, 0.35, '#b52f30', 0, 2.95, 0, 'gloss', 4); hip(b, 0.95, 3.1, 0.7); b.ball(0.2, '#f0c64a', 0, 3.95, 0, 'metal', [1, 1.3, 1]);
    lantern(b, 0, 1.45, 1.35, 1.25); lantern(b, 1.35, 1.45, 0, 1.25); b.box(0.9, 0.5, 0.9, '#7b4d30', 0, 0.55, 0, 'gloss', 0.04);
  },
};

export const SKINS: Record<TowerId, Skin> = { '': plain, gold, neon, garden, palace };
