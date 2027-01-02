// 街道與周圍的公司大樓。
import * as THREE from 'three';
import type { Logo } from '../../../shared/logos.ts';
import type { TowerId } from '../../../shared/perks.ts';
import { SKINS } from './skins.ts';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Baker, C, OUTFITS, canvasTexture, crowd, disposeGroup, drawLogo, inject, pick, reseed, rnd, type Person } from './kit.ts';

export function buildStreet() {
  reseed(77);
  const b = new Baker();
  b.box(117, 0.5, 100, C.walk, 3, 0.2, -20, 'matte', 0);
  const tree = (x: number, z: number, s: number) => b.at(x, 0.45, z, rnd() * 6, () => {
    b.cyl(0.12, 0.17, 1.5, C.trunk, 0, 0.75, 0, 'matte', 8);
    for (const [a, c, d, r] of [[0, 2.1, 0, 0.85], [0.5, 1.75, 0.2, 0.6], [-0.45, 1.8, 0.25, 0.6], [0.05, 1.75, -0.5, 0.6], [0.1, 2.7, 0.05, 0.55]] as const) b.ball(r, C.leaf, a, c, d);
  }, s);
  for (const [x, z, s] of [[-9.4, 6.4, 1.1], [-11.4, 4.2, 1.25], [9.8, 7.4, 1.05], [10, -3.4, 1], [9.8, -7.5, 1.15], [-11.8, 8, 0.95], [18.5, 8, 1.2], [19, 13.6, 1.1], [-9, 15.4, 1.1], [-2, 15.6, 1], [6, 15.4, 1.15], [-18, 7.6, 1.1], [-24, 7.2, 1.2], [25, 7.8, 1]] as const) tree(x, z, s);
  for (const [x, z] of [[-8, 8], [8.4, 8], [10, 1.4], [-16, 8], [17.2, 8], [10, -10]] as const) {
    b.cyl(0.06, 0.09, 3.1, C.dark, x, 2, z, 'matte', 8);
    b.ball(0.24, C.lamp, x, 3.65, z, 'glow');
    b.glow(x, 3.65, z, 4.6);
    b.lamp(x, 3.4, z, 2.2, 7.5, -4, 6);
  }
  const g = b.build();
  const folk: Person[] = [[-6.4, 6, 1], [7.6, 6.4, 2.6], [-9.6, 9, 1.2], [16.6, 9, 0.2]].map(([x, z, r]) => ({ m: b.matrix(x!, 0.45, z!, r), sit: false, cloth: pick(OUTFITS) }));
  g.add(crowd(folk));
  return g;
}

/** 會開動的車。 */
export function buildCars() {
  return [['#c9473a', 11.9, 1, 3.2], ['#d9a441', 10.1, -1, 2.6], ['#31596b', 11.9, 1, 4.1]].map(([color, z, dir, speed], i) => {
    const b = new Baker();
    b.box(2.7, 0.55, 1.25, color as string, 0, 0.5, 0, 'gloss', 0.2);
    b.box(1.6, 0.5, 1.1, C.dark, -0.1, 0.96, 0, 'gloss', 0.18);
    for (const a of [-0.85, 0.85]) for (const c of [-0.56, 0.56]) b.cyl(0.27, 0.27, 0.2, '#15161b', a, 0.27, c, 'matte', 14, [Math.PI / 2, 0, 0]);
    for (const c of [-0.4, 0.4]) { b.box(0.05, 0.13, 0.26, '#fff0c8', 1.34, 0.55, c, 'glow', 0); b.glow(1.45, 0.55, c, 1.7, '#ffe2ae'); b.box(0.04, 0.1, 0.22, '#ff4a3a', -1.34, 0.55, c, 'glow', 0); }
    const g = b.build(false);
    g.position.set(-30 + i * 23, 0.5, z as number);
    g.rotation.y = dir === 1 ? 0 : Math.PI;
    return { g, v: (speed as number) * (dir as number) };
  });
}

export interface Neighbor { id: number; name: string; logo: Logo; size: number; tower?: TowerId } // size：0–1，越大越高

type Lot = [x: number, z: number, w: number, d: number, tall: number];
// 自己大樓那個街區是手動排的；其他街區照棋盤自動長：每個街區 4×4 塊地，中間隔馬路
const HOME: Lot[] = [[-15, -10, 7, 7, 1], [-9, -22, 7, 6, 1.35], [7, -23, 6.5, 6, 1.3], [-23.5, -13, 7, 7, 1.3], [-19, 0, 6, 7, 0.6], [-1, -25, 7, 6, 1.2], [-20, -27, 8, 7, 1.5]];
const GRID = 46, ROAD_X = 13.4, ROAD_Z = 11, NEAR = 15;
function lots(n: number) {
  reseed(41);
  const more: Lot[] = [], k = Math.ceil(Math.sqrt(n / 16) / 2) + 2;
  for (let a = -k; a <= k; a++) for (let c = -k; c <= k; c++) if (a || c) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++)
    more.push([ROAD_X - 38 + a * GRID + i * 10, ROAD_Z - 38 + c * GRID + j * 10, 6.6 + rnd(), 6.6 + rnd(), 0.75 + rnd() * 0.6]);
  const far = ([x, z]: Lot) => Math.hypot(x, z) + (z > 8 ? 12 : 0); // 前面的平常看不到，晚一點才排
  more.sort((a, b) => far(a) - far(b));
  for (const l of more.slice(0, 20)) if (l[1] > -12 && l[1] < 8) l[4] = 0.6; // 兩旁的矮一點，不搶自己大樓的風采
  return [...HOME, ...more].slice(0, Math.max(n, NEAR));
}
/** 平常的鏡頭看得到的地；其他的打開全城地圖才升起來。 */
const inView = ([x, z]: Lot) => z < 8 && z > -50 && Math.abs(x) < 48;
const TINT = ['#2a3a5c', '#24304d', '#30405f', '#2d3552'];

let windows: THREE.MeshStandardMaterial | null = null;
function windowMaterial() {
  if (windows) return windows;
  reseed(9);
  const lit: boolean[] = Array.from({ length: 16 * 32 }, () => rnd() > 0.55), warm = lit.map(() => pick(['#ffd08a', '#ffe3b3', '#a9c8ff']));
  const paint = (emissive: boolean) => canvasTexture(512, 1024, (g, w, h) => {
    g.fillStyle = emissive ? '#000' : '#fff';
    g.fillRect(0, 0, w, h);
    lit.forEach((on, i) => {
      g.fillStyle = emissive ? (on ? warm[i]! : '#000') : '#5b6680';
      g.fillRect((i % 16) * 32 + 8, Math.floor(i / 16) * 32 + 8, 17, 18);
    });
  });
  const map = paint(false), emissiveMap = paint(true);
  for (const t of [map, emissiveMap]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return (windows = new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: '#ffffff', emissiveIntensity: 0.42, roughness: 0.7, vertexColors: true }));
}

/** 招牌合成一張大圖，整條街只畫一次；拉遠時放大並轉向鏡頭。 */
export const signView = { scale: { value: 1 }, turn: { value: 0 } };
function signs(list: { n: Neighbor; i: number; at: THREE.Vector3 }[], cw: number, cols: number) {
  const ch = cw / 4, rows = Math.ceil(list.length / cols), W = cw * cols, H = 2 ** Math.ceil(Math.log2(rows * ch)), pos: number[] = [], at: number[] = [], uv: number[] = [], index: number[] = [];
  const map = canvasTexture(W, H, (c) => list.forEach(({ n, i }, k) => {
    const skin = SKINS[n.tower ?? ''], own = !!skin.far;
    c.save(); c.translate((k % cols) * cw, Math.floor(k / cols) * ch); c.scale(cw / 512, cw / 512);
    c.fillStyle = own ? skin.sign[0] : '#0c1424'; c.fillRect(0, 0, 512, 128);
    c.font = "700 74px 'Chiron GoRound TC Variable', sans-serif"; c.textBaseline = 'middle';
    c.fillStyle = own ? skin.sign[1] : ['#ffd9a0', '#bfe0ff', '#ffc2b0', '#c9f2d9'][i % 4]!;
    const mark = 92, gap = 14, text = Math.min(c.measureText(n.name).width, 482 - mark - gap), left = (512 - text - mark - gap) / 2;
    c.fillText(n.name, left + mark + gap, 69, text); drawLogo(c, n.logo, left, 18, mark);
    c.restore();
  }));
  list.forEach(({ at: p }, k) => {
    const u = ((k % cols) * cw) / W, v = 1 - (Math.floor(k / cols) * ch) / H;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) { pos.push(p.x + x * 2.6, p.y + y * 0.65, p.z); at.push(p.x, p.y, p.z); uv.push(u + ((x + 1) / 2) * (cw / W), v - ((1 - y) / 2) * (ch / H)); }
    index.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aAt', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index);
  const m = inject(new THREE.MeshBasicMaterial({ map, toneMapped: false, fog: false }), 'signs', 'attribute vec3 aAt; uniform float uScale, uTurn;',
    `vec3 o = (position - aAt) * uScale; vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
     transformed = aAt + normalize(mix(vec3(1., 0., 0.), right, uTurn)) * o.x + normalize(mix(vec3(0., 1., 0.), up, uTurn)) * o.y; transformed.y += (uScale - 1.) * .9;`);
  const add = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => { add.call(m, s, r); s.uniforms.uScale = signView.scale; s.uniforms.uTurn = signView.turn; };
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.userData.own = m; // 換掉這條街時連材質和圖一起丟
  return mesh;
}

interface Vip { x: number; z: number; w: number; d: number; h: number; tower: TowerId; seed: number; low: THREE.Group; high: THREE.Group | null }
const FULL = 8; // 最多幾棟同時用完整版，其餘用簡單版

/** 整座城市：全部公司都有一棟，前面的排在自己大樓附近。點了可以看公司。 */
export class City {
  g = new THREE.Group();
  private outer = new THREE.Group(); // 打開全城地圖才看得到的部分
  private vips: Vip[] = [];
  private boxes: { id: number; box: THREE.Box3; outer: boolean }[] = [];
  /** 城市的範圍，讓鏡頭知道要拉多遠。 */
  box = new THREE.Box3(new THREE.Vector3(-20, 0, -20), new THREE.Vector3(20, 0, 20));

  center = new THREE.Vector3();
  radius = 0;

  constructor(list: Neighbor[]) {
    const all = lots(list.length), names: Parameters<typeof signs>[0][] = [[], [], []], walls: [THREE.BufferGeometry[], THREE.BufferGeometry[]] = [[], []], tops = [new Baker(), new Baker()] as const;
    this.g.add(this.outer);
    all.forEach((lot, i) => {
      const [x, z, w, d, tall] = lot, n = list[i], outer = inView(lot) ? 0 : 1, skin = SKINS[n?.tower ?? ''], h = Math.round((n ? 7 + n.size * 9 : 9) * tall), y = h + 0.65;
      this.box.expandByPoint(new THREE.Vector3(x, 0, z));
      walls[outer].push(wall(x, z, w, d, h, i, skin.far || TINT[i % 4]!));
      tops[outer].box(w + 0.3, 0.3, d + 0.3, skin.far ? skin.slab : TINT[(i + 1) % 4]!, x, h + 0.5, z, skin.far ? skin.metal : 'matte', 0);
      if (!n) return;
      this.boxes.push({ id: n.id, outer: !!outer, box: new THREE.Box3(new THREE.Vector3(x - w / 2, 0, z - d / 2), new THREE.Vector3(x + w / 2, h + (skin.far ? 6 : 2.1), z + d / 2)) });
      names[outer ? 2 : i < 16 ? 0 : 1]!.push({ n, i, at: new THREE.Vector3(x, h + (skin.far ? 2.05 : 1.4), z + d / 2 + (skin.far ? 0.62 : -0.1)) });
      if (!skin.far) return;
      const b = new Baker(), v: Vip = { x, z, w, d, h, tower: n.tower!, seed: n.id, low: new THREE.Group(), high: null };
      b.at(x, 0, z, 0, () => {
        for (let q = y; q > 3; q -= 3.4) { b.box(w + 0.7, 0.3, d + 0.7, skin.trim, 0, q - 0.15, 0, n.tower === 'neon' ? 'flow' : 'gloss', 0); }
        for (const [px, pz] of [[-1, 1], [1, 1], [1, -1]] as const) b.box(0.4, h, 0.4, skin.post, (px * w) / 2, h / 2 + 0.4, (pz * d) / 2, 'gloss', 0);
        b.at(0, y, 0, 0, () => skin.mini!(b, w, d));
      });
      v.low = b.build();
      (outer ? this.outer : this.g).add(v.low);
      this.vips.push(v);
    });
    for (const k of [0, 1] as const) {
      const to = k ? this.outer : this.g;
      if (walls[k].length) { const m = new THREE.Mesh(mergeGeometries(walls[k]), windowMaterial()); m.castShadow = m.receiveShadow = !k; to.add(m); walls[k].forEach((w) => w.dispose()); }
      to.add(tops[k].build(!k));
    }
    if (names[0]!.length) this.g.add(signs(names[0]!, 512, 4));
    if (names[1]!.length) this.g.add(signs(names[1]!, 256, 8));
    if (names[2]!.length) this.outer.add(signs(names[2]!, 256, 8));
    this.box.getCenter(this.center).setY(0);
    this.radius = Math.max(...all.map(([x, z]) => Math.hypot(x - this.center.x, z - this.center.z))) + 7;
    this.box.expandByScalar(9);
    this.box.min.y = 0;
    this.roads();
    this.show(0);
    while (this.detail(0, 0)); // 自己附近的先做好
  }

  private roads() {
    const near = new Baker(), b = new Baker(), { min, max } = this.box, w = max.x - min.x + 60, d = max.z - min.z + 60, cx = (min.x + max.x) / 2, cz = (min.z + max.z) / 2;
    near.box(120.1, 0.42, 5, C.road, 3, 0.275, ROAD_Z, 'matte', 0); near.box(5, 0.42, 100.1, C.road, ROAD_X, 0.275, -20, 'matte', 0); near.box(5, 0.42, 78, C.road, ROAD_X - GRID, 0.275, -31, 'matte', 0); near.box(120.1, 0.415, 5, C.road, 3, 0.275, ROAD_Z - GRID, 'matte', 0);
    b.box(w + 3000, 0.3, d + 3000, '#2b3550', cx, 0.2, cz, 'matte', 0);
    const blocks = new Set([-1, 0, 1].flatMap((q) => [-1, 0, 1].map((r) => `${q},${r}`))); // 有大樓的街區鋪上人行道
    for (const [x, z] of lots(this.boxes.length)) blocks.add(`${Math.ceil((x - ROAD_X) / GRID)},${Math.ceil((z - ROAD_Z) / GRID)}`);
    for (const q of blocks) { const [u, v] = q.split(',').map(Number) as [number, number]; b.box(GRID - 4, 0.38, GRID - 4, C.walk, ROAD_X + (u - 0.5) * GRID, 0.25, ROAD_Z + (v - 0.5) * GRID, 'matte', 0); }
    const dash = (at: Baker, along: 'x' | 'z', line: number, from: number, to: number, skip: (v: number) => boolean) => { for (let v = from; v < to; v += 3) if (!skip(v)) at.box(along === 'x' ? 1.5 : 0.13, 0.02, along === 'x' ? 0.13 : 1.5, C.mark, along === 'x' ? v : line, 0.5, along === 'x' ? line : v, 'matte', 0); };
    const cross = (v: number, base: number) => Math.abs(((v - base + GRID * 50) % GRID) - 0) < 3.4 || Math.abs(((v - base + GRID * 50) % GRID) - GRID) < 3.4;
    const ks = (base: number, lo: number, hi: number) => { const out: number[] = []; for (let k = Math.ceil((lo - base - 4) / GRID); base + k * GRID <= hi + 4; k++) out.push(base + k * GRID); return out; };
    for (const z of ks(ROAD_Z, min.z, max.z)) { b.box(w + 900, 0.4, 5, C.road, cx, 0.265, z, 'matte', 0); dash(near, 'x', z, -56, 62, (v) => cross(v, ROAD_X) || z < -60 || z > 30); dash(b, 'x', z, cx - w / 2, cx + w / 2, (v) => cross(v, ROAD_X) || (v > -57 && v < 63 && z > -60 && z < 30)); }
    for (const x of ks(ROAD_X, min.x, max.x)) { b.box(5, 0.4, d + 900, C.road, x, 0.262, cz, 'matte', 0); dash(near, 'z', x, -68, 29, (v) => cross(v, ROAD_Z) || x < -50 || x > 60); dash(b, 'z', x, cz - d / 2, cz + d / 2, (v) => cross(v, ROAD_Z) || (v > -70 && v < 30 && x > -50 && x < 60)); }
    for (const z of ks(ROAD_Z, min.z, max.z)) for (const x of ks(ROAD_X, min.x, max.x)) for (const o of [-15, 0, 15]) for (const s of [-1, 1]) { b.glow(x + o + 4, 3.6, z + s * 3.4, 4.2, '#ffc27a'); b.glow(x + s * 3.4, 3.6, z + o + 4, 4.2, '#ffc27a'); } // 路燈
    for (const [x, z] of lots(this.boxes.length + 60).slice(Math.max(this.boxes.length, NEAR))) { if (inView([x, z, 0, 0, 0])) continue; b.cyl(0.2, 0.3, 1.6, C.trunk, x, 1.2, z, 'matte', 5); b.cyl(0, 1.7, 3.4, C.leaf, x, 3.4, z, 'matte', 7); } // 還沒有公司的地種樹
    this.g.add(near.build(false)); this.outer.add(b.build(false));
  }

  /** open：全城地圖打開多少，0～1；外圍的大樓跟著升起來。 */
  show(open: number) {
    this.outer.visible = open > 0.02;
    this.outer.scale.y = Math.max(0.02, open);
  }
  /** 離 (x, z) 最近的幾棟換成完整版；一次只做一棟，回傳還有沒有沒做完的。 */
  detail(x: number, z: number, most = FULL) {
    const near = [...this.vips].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)), want = near.slice(0, most), todo = want.find((v) => !v.high);
    if (todo) {
      const { w, d, h } = todo, b = new Baker(), skin = SKINS[todo.tower];
      reseed(todo.seed);
      for (let q = h + 0.65, f = 1; q > 3; q -= 3.4, f++) b.at(todo.x, q, todo.z, 0, () => skin.edge?.(b, w + 0.3, d + 0.3, f));
      for (const [px, pz] of [[-1, 1], [1, 1], [1, -1]] as const) for (let q = 0.4; q < h - 1; q += 3.4) b.at(todo.x + (px * w) / 2, q, todo.z + (pz * d) / 2, 0, () => skin.pillar?.(b, Math.min(3.4, h + 0.4 - q)));
      b.at(todo.x, h + 0.65, todo.z, 0, () => skin.roof?.(b, w + 0.3, d + 0.3));
      for (const k of [-1, 1]) { const sy = h + 2.05, sz = todo.z + d / 2 + 0.62; b.box(5.5, 0.14, 0.12, skin.trim, todo.x, sy + k * 0.7, sz, 'flow', 0); b.box(0.14, 1.54, 0.12, skin.trim, todo.x + k * 2.68, sy, sz, 'flow', 0); b.box(0.14, 1.1, 0.14, skin.post, todo.x + k * 2, h + 0.9, sz - 0.15, 'gloss', 0); }
      todo.high = b.build();
      todo.low.parent!.add(todo.high);
    }
    near.forEach((v, i) => { const full = i < most && !!v.high; v.low.visible = !full; if (v.high) { v.high.visible = full; if (i >= most + 4) { v.high.removeFromParent(); disposeGroup(v.high); v.high = null; } } });
    return want.some((v) => !v.high);
  }
  /** 這道光線碰到哪一間公司。 */
  hit(ray: THREE.Ray, open: boolean) {
    let id: number | null = null, best = Infinity;
    const at = new THREE.Vector3();
    for (const b of this.boxes) if ((open || !b.outer) && ray.intersectBox(b.box, at)) { const far = at.distanceTo(ray.origin); if (far < best) { best = far; id = b.id; } }
    return id;
  }
  dispose() {
    this.g.traverse((o) => { const m = o.userData.own as THREE.MeshBasicMaterial | undefined; if (m) { m.map?.dispose(); m.dispose(); } });
    disposeGroup(this.g);
  }
}

/** 一棟普通大樓的外牆，窗戶大小一致。 */
function wall(x: number, z: number, w: number, d: number, h: number, i: number, color: string) {
  const geo = new THREE.BoxGeometry(w, h, d), uv = geo.attributes.uv!, nor = geo.attributes.normal!, tint = new THREE.Color(color), c = new Float32Array(uv.count * 3);
  for (let k = 0; k < uv.count; k++) {
    const side = Math.abs(nor.getY(k)) < 0.5, len = Math.abs(nor.getX(k)) > 0.5 ? d : w;
    uv.setXY(k, side ? (uv.getX(k) * Math.round(len)) / 16 + (i * 5) / 16 : 0.01, side ? (uv.getY(k) * h) / 32 + (i * 7) / 32 : 0.005);
    tint.toArray(c, k * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo.translate(x, h / 2 + 0.4, z);
}
