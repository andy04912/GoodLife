// 街道與周圍的公司大樓。
import * as THREE from 'three';
import type { Logo } from '../../../shared/logos.ts';
import type { TowerId } from '../../../shared/perks.ts';
import { SKINS } from './skins.ts';
import { Baker, C, OUTFITS, canvasTexture, crowd, drawLogo, pick, reseed, rnd, type Person } from './kit.ts';

export function buildStreet() {
  reseed(77);
  const b = new Baker();
  b.box(120, 0.5, 100, C.walk, 3, 0.2, -20, 'matte', 0);
  b.box(120.1, 0.42, 5, C.road, 3, 0.275, 11, 'matte', 0);
  b.box(5, 0.42, 100.1, C.road, 13.4, 0.275, -20, 'matte', 0);
  for (let i = 0; i < 34; i++) b.box(1.5, 0.02, 0.13, C.mark, -48 + i * 3, 0.5, 11, 'matte', 0);
  for (let i = 0; i < 22; i++) if (Math.abs(-54 + i * 3 - 11) > 3) b.box(0.13, 0.02, 1.5, C.mark, 13.4, 0.5, -54 + i * 3, 'matte', 0);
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

const LOTS: [x: number, z: number, w: number, d: number, tall: number][] = [
  [-15, -10, 7, 7, 1], [20.5, -9, 7, 8, 1], [-9, -22, 7, 6, 1.35], [8, -23, 6.5, 6, 1.3], [-23, -13, 7, 7, 1.3], [21, 1, 7, 7, 0.6], [-19, 0, 6, 7, 0.6], [-1, -25, 7, 6, 1.2],
  [18, -24, 7, 7, 1.45], [30, -16, 8, 8, 1.3], [-31, -5, 7, 7, 0.9], [-32, -20, 8, 7, 1.3], [30, -3, 7, 7, 0.8], [-20, -30, 8, 7, 1.5], [5, -36, 8, 7, 1.6],
];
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

/** 周圍大樓：前幾棟掛上真實公司的招牌，點了可以看公司。 */
export function buildNeighbors(list: Neighbor[]) {
  const g = new THREE.Group(), hits: THREE.Mesh[] = [];
  LOTS.forEach(([x, z, w, d, tall], i) => {
    const n = list[i], h = Math.round((n ? 7 + n.size * 9 : 9) * tall), geo = new THREE.BoxGeometry(w, h, d), uv = geo.attributes.uv!, nor = geo.attributes.normal!, skin = SKINS[n?.tower ?? ''], tint = new THREE.Color(skin.far || TINT[i % 4]);
    const color = new Float32Array(uv.count * 3);
    for (let k = 0; k < uv.count; k++) {
      const side = Math.abs(nor.getY(k)) < 0.5, len = Math.abs(nor.getX(k)) > 0.5 ? d : w;
      uv.setXY(k, side ? (uv.getX(k) * Math.round(len)) / 16 + (i * 5) / 16 : 0.01, side ? (uv.getY(k) * h) / 32 + (i * 7) / 32 : 0.005);
      tint.toArray(color, k * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
    const m = new THREE.Mesh(geo, windowMaterial());
    m.position.set(x, h / 2 + 0.4, z);
    m.receiveShadow = m.castShadow = true;
    g.add(m);
    const top = new Baker();
    top.box(w + 0.3, 0.3, d + 0.3, skin.far ? skin.slab : TINT[(i + 1) % 4]!, x, h + 0.5, z, skin.far ? skin.metal : 'matte', 0);
    if (skin.far) { // 老闆換過外觀：每隔幾層一圈裝飾，四角立柱，屋頂和自己看到的一樣
      for (let y = h + 0.65, f = 1; y > 3; y -= 3.4, f++) top.at(x, y, z, 0, () => skin.edge?.(top, w + 0.3, d + 0.3, f));
      for (const [px, pz] of [[-1, 1], [1, 1], [1, -1]] as const) for (let y = 0.4; y < h - 1; y += 3.4) top.at(x + (px * w) / 2, y, z + (pz * d) / 2, 0, () => skin.pillar?.(top, Math.min(3.4, h + 0.4 - y)), 1);
      top.at(x, h + 0.65, z, 0, () => skin.roof?.(top, w + 0.3, d + 0.3));
    }
    g.add(top.build());
    if (!n) return;
    m.userData.company = n.id;
    hits.push(m);
    const map = canvasTexture(512, 128, (c, cw, ch) => {
      c.fillStyle = skin.far ? skin.sign[0] : '#0c1424';
      c.fillRect(0, 0, cw, ch);
      c.font = "700 74px 'Chiron GoRound TC Variable', sans-serif";
      c.textBaseline = 'middle';
      c.fillStyle = skin.far ? skin.sign[1] : ['#ffd9a0', '#bfe0ff', '#ffc2b0', '#c9f2d9'][i % 4]!;
      const mark = 92, gap = 14, text = Math.min(c.measureText(n.name).width, cw - 30 - mark - gap), left = (cw - text - mark - gap) / 2;
      c.fillText(n.name, left + mark + gap, ch / 2 + 5, text);
      drawLogo(c, n.logo, left, (ch - mark) / 2, mark);
    });
    const s = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.3), new THREE.MeshBasicMaterial({ map, toneMapped: false, fog: false }));
    s.position.set(x, h + (skin.far ? 2.05 : 1.4), z + d / 2 + (skin.far ? 0.62 : -0.1)); // 換過外觀的要高過欄杆
    s.userData.company = n.id;
    hits.push(s);
    g.add(s);
    if (!skin.far) return;
    const frame = new Baker();
    for (const k of [-1, 1]) { frame.box(5.5, 0.14, 0.12, skin.trim, x, s.position.y + k * 0.7, s.position.z, 'flow', 0); frame.box(0.14, 1.54, 0.12, skin.trim, x + k * 2.68, s.position.y, s.position.z, 'flow', 0); frame.box(0.14, 1.1, 0.14, skin.post, x + k * 2, h + 0.9, s.position.z - 0.15, 'gloss', 0); }
    g.add(frame.build(false));
  });
  return { g, hits };
}
