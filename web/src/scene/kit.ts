// 3D 積木：把大量小零件合併成少數幾個網格，並把室內燈光預先算進頂點，手機也跑得動。
import * as THREE from 'three';
import { LOGO_COLORS, LOGO_ICONS, LOGO_SHAPES, type Logo } from '../../../shared/logos.ts';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export type Surface = 'matte' | 'gloss' | 'metal' | 'glass' | 'glow' | 'screen' | 'flow' | 'water' | Moving;
/** 會動的表面：動作全在著色器裡做，不增加繪製次數。轉圈（spin、spinglow）、搖晃（swing）、探照燈（beam）。 */
type Moving = 'spin' | 'spinglow' | 'swing' | 'beam';
const MOVING = new Set<Surface>(['spin', 'spinglow', 'swing', 'beam']), UNLIT = new Set<Surface>(['glow', 'screen', 'flow', 'water', 'spinglow', 'swing', 'beam']);
export type Drift = 'petal' | 'gold' | 'bit' | 'sky';
export interface Lamp { x: number; y: number; z: number; color: THREE.Color; power: number; range: number; lo: number; hi: number }
export interface Glow { x: number; y: number; z: number; size: number; color: string }

let seed = 1;
export const reseed = (n: number) => { seed = ((n * 7919 + 13) % 2147483646) + 1; };
export const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
export const pick = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length)]!;

export const C = {
  slab: '#f1e9dd', trim: '#e0ab4e', wood: '#7b4d30', desk: '#f3ece1', dark: '#23272f', white: '#ffffff', steel: '#cfd6d9',
  leaf: '#3f7a5a', trunk: '#5b3d2a', sofa: '#2f6157', pane: '#16293f', walk: '#4b5468', road: '#1b2130', mark: '#d9d3c4', lamp: '#ffdca8', orange: '#d98a3a',
} as const;
export const OUTFITS = ['#f3efe6', '#b3563c', '#31596b', '#d9a441', '#6b7f5c', '#8a3f4f'] as const;
const SKIN = ['#f3c9a5', '#e9b48c', '#d79b72', '#f7d6ba'], HAIR = ['#2b1d18', '#4a2d1f', '#1d1b22', '#7a4a2a', '#a09b96'];

// ───────── 幾何快取 ─────────

const cache = new Map<string, THREE.BufferGeometry>();
export function geo(key: string, make: () => THREE.BufferGeometry) {
  let g = cache.get(key);
  if (!g) {
    g = make();
    if (!g.index) g = mergeVertices(g);
    cache.set(key, g);
  }
  return g;
}
const n2 = (n: number) => n.toFixed(2);

const colors = new Map<string, THREE.Color>();
const col = (c: string) => { let v = colors.get(c); if (!v) colors.set(c, (v = new THREE.Color(c))); return v; };

interface Part { geo: THREE.BufferGeometry; surface: Surface; color: THREE.Color; m: THREE.Matrix4; pivot?: number[] }

/** 收集零件，最後合併。座標系可用 at() 巢狀移動。 */
export class Baker {
  parts: Part[] = [];
  lamps: Lamp[] = [];
  glows: Glow[] = [];
  private m = new THREE.Matrix4();
  private motes: number[] = [];
  private move: { pivot: number[]; spin: boolean } | null = null;

  /** 裡面的零件繞著 (x, z) 轉圈；speed 是每秒幾弧度。 */
  turn(x: number, y: number, z: number, speed: number, fn: () => void) { this.moving(x, y, z, speed, true, fn); }
  /** 裡面的零件掛在 (x, y, z) 上搖晃；far 是擺動的弧度。 */
  hang(x: number, y: number, z: number, far: number, fn: () => void) { this.moving(x, y, z, far, false, fn); }
  private moving(x: number, y: number, z: number, w: number, spin: boolean, fn: () => void) {
    const old = this.move;
    this.move = { pivot: [...this.world(x, y, z).toArray(), w], spin };
    fn();
    this.move = old;
  }
  /** 在一個範圍裡飄的東西：花瓣、金光、光點、天燈。 */
  drift(kind: Drift, x: number, y: number, z: number, w: number, h: number, d: number, n: number) {
    const k = { petal: 0, gold: 1, bit: 2, sky: 3 }[kind], p = this.world(x, y, z), tints = { petal: ['#ffc2d6', '#ff9dbd', '#ffe3ec'], gold: ['#ffd36a', '#fff0b8'], bit: ['#2fe6ff', '#ff3fa4', '#a66bff'], sky: ['#ff9a3c', '#ffb85a'] }[kind];
    for (let i = 0; i < n; i++) this.motes.push(p.x + (rnd() - 0.5) * w, p.y, p.z + (rnd() - 0.5) * d, h, k, rnd(), ...col(pick(tints)).toArray());
  }

  /** 在移動並旋轉後的座標系裡擺東西。 */
  at(x: number, y: number, z: number, ry: number, fn: () => void, scale = 1) {
    const old = this.m.clone();
    this.m.multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(scale, scale, scale)));
    fn();
    this.m.copy(old);
  }
  world(x: number, y: number, z: number) { return new THREE.Vector3(x, y, z).applyMatrix4(this.m); }
  matrix(x: number, y: number, z: number, ry = 0) {
    return this.m.clone().multiply(new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z));
  }

  put(g: THREE.BufferGeometry, surface: Surface, color: string, x: number, y: number, z: number, rot?: [number, number, number], scale?: [number, number, number]) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rot ?? [0, 0, 0]))), new THREE.Vector3(...(scale ?? [1, 1, 1])));
    const v = this.move, to: Surface = !v || surface === 'beam' ? surface : v.spin ? (surface === 'glow' ? 'spinglow' : 'spin') : 'swing';
    this.parts.push({ geo: g, surface: to, color: col(color), m: this.m.clone().multiply(m), pivot: v?.pivot });
  }
  box(w: number, h: number, d: number, color: string, x: number, y: number, z: number, surface: Surface = 'matte', r = 0.05, rot?: [number, number, number]) {
    const rr = Math.min(r, w / 2.05, h / 2.05, d / 2.05);
    this.put(rr < 0.025 ? geo(`b${n2(w)},${n2(h)},${n2(d)}`, () => new THREE.BoxGeometry(w, h, d)) : geo(`r${n2(w)},${n2(h)},${n2(d)},${n2(rr)}`, () => new RoundedBoxGeometry(w, h, d, 2, rr)), surface, color, x, y, z, rot);
  }
  /** 大面積要切細，烘焙的燈光才會有漸層。 */
  wall(w: number, h: number, d: number, color: string, x: number, y: number, z: number, surface: Surface = 'matte') {
    const a = Math.max(1, Math.round(w / 0.8)), b = Math.max(1, Math.round(h / 0.8)), c = Math.max(1, Math.round(d / 0.8));
    this.put(geo(`w${n2(w)},${n2(h)},${n2(d)}`, () => new THREE.BoxGeometry(w, h, d, a, b, c)), surface, color, x, y, z);
  }
  cyl(top: number, bottom: number, h: number, color: string, x: number, y: number, z: number, surface: Surface = 'matte', n = 18, rot?: [number, number, number]) {
    this.put(geo(`c${n2(top)},${n2(bottom)},${n2(h)},${n}`, () => new THREE.CylinderGeometry(top, bottom, h, n)), surface, color, x, y, z, rot);
  }
  ball(r: number, color: string, x: number, y: number, z: number, surface: Surface = 'matte', scale?: [number, number, number], rot?: [number, number, number]) {
    this.put(geo(`s${n2(r)}`, () => r < 0.13 ? new THREE.SphereGeometry(r, 9, 6) : new THREE.SphereGeometry(r, 16, 11)), surface, color, x, y, z, rot, scale);
  }
  screen(w: number, h: number, k: number, x: number, y: number, z: number, rot?: [number, number, number]) {
    this.put(geo(`p${n2(w)},${n2(h)},${k % 3}`, () => {
      const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv!;
      for (let i = 0; i < uv.count; i++) uv.setY(i, (uv.getY(i) + (k % 3)) / 3);
      return g;
    }), 'screen', C.white, x, y, z, rot);
  }
  /** 往上照的探照燈光束。 */
  beam(r: number, h: number, color: string, x: number, y: number, z: number, tilt: [number, number, number], far: number) {
    this.hang(x, y, z, far, () => this.put(geo(`beam${n2(r)},${n2(h)}`, () => new THREE.CylinderGeometry(r, 0.12, h, 20, 1, true).translate(0, h / 2, 0)), 'beam', color, x, y, z, tilt));
  }
  glow(x: number, y: number, z: number, size: number, color = '#ffc27a') {
    const p = this.world(x, y, z);
    this.glows.push({ x: p.x, y: p.y, z: p.z, size, color });
  }
  lamp(x: number, y: number, z: number, power: number, range: number, lo: number, hi: number, color = '#ffb978') {
    const p = this.world(x, y, z), base = this.world(0, 0, 0).y;
    this.lamps.push({ x: p.x, y: p.y, z: p.z, color: col(color), power, range, lo: base + lo, hi: base + hi });
  }

  /** 合併成網格；每種表面一個。 */
  build(shadow = true): THREE.Group {
    const group = new THREE.Group(), by = new Map<Surface, Part[]>();
    for (const p of this.parts) by.has(p.surface) ? by.get(p.surface)!.push(p) : by.set(p.surface, [p]);
    const v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3(), light = [0, 0, 0] as [number, number, number];
    for (const [surface, parts] of by) {
      let nv = 0, ni = 0;
      for (const p of parts) { nv += p.geo.attributes.position!.count; ni += p.geo.index!.count; }
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), color = new Float32Array(nv * 3), lit = new Float32Array(nv * 3), uv = surface === 'screen' || surface === 'beam' ? new Float32Array(nv * 2) : null, pivot = MOVING.has(surface) ? new Float32Array(nv * 4) : null;
      const index = new Uint32Array(ni);
      let a = 0, b = 0;
      for (const p of parts) {
        const P = p.geo.attributes.position!, N = p.geo.attributes.normal!, I = p.geo.index!;
        nm.getNormalMatrix(p.m);
        for (let i = 0; i < I.count; i++) index[b + i] = I.getX(i) + a;
        b += I.count;
        for (let i = 0; i < P.count; i++, a++) {
          v.fromBufferAttribute(P, i).applyMatrix4(p.m);
          n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
          v.toArray(pos, a * 3);
          n.toArray(nor, a * 3);
          p.color.toArray(color, a * 3);
          if (pivot) pivot.set(p.pivot ?? [0, 0, 0, 0], a * 4);
          if (!UNLIT.has(surface)) { sample(this.lamps, v, n, light); lit.set(light, a * 3); }
          if (uv) { uv[a * 2] = p.geo.attributes.uv!.getX(i); uv[a * 2 + 1] = p.geo.attributes.uv!.getY(i); }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.BufferAttribute(color, 3));
      g.setAttribute('aLight', new THREE.BufferAttribute(lit, 3));
      if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      if (pivot) g.setAttribute('aPivot', new THREE.BufferAttribute(pivot, 4));
      g.setIndex(new THREE.BufferAttribute(index, 1));
      const mesh = new THREE.Mesh(g, material(surface));
      mesh.castShadow = shadow && !UNLIT.has(surface) && surface !== 'spin';
      mesh.receiveShadow = !UNLIT.has(surface);
      if (surface === 'beam') mesh.renderOrder = 4;
      group.add(mesh);
    }
    if (this.glows.length) group.add(glowPoints(this.glows));
    if (this.motes.length) group.add(driftPoints(this.motes));
    return group;
  }
}

/** 室內燈在某一點、某個朝向的亮度。 */
export function sample(lamps: Lamp[], v: THREE.Vector3, n: THREE.Vector3 | null, out: [number, number, number]) {
  out[0] = out[1] = out[2] = 0;
  for (const l of lamps) {
    if (v.y < l.lo || v.y > l.hi) continue;
    const dx = l.x - v.x, dy = l.y - v.y, dz = l.z - v.z, d2 = dx * dx + dy * dy + dz * dz, r2 = l.range * l.range;
    if (d2 > r2) continue;
    const facing = n ? Math.max(0, ((n.x * dx + n.y * dy + n.z * dz) / Math.sqrt(d2 + 1e-4)) * 0.75 + 0.25) : 0.62;
    const k = (l.power * facing * (1 - d2 / r2) ** 2) / (1 + d2 * 0.16);
    out[0] += l.color.r * k;
    out[1] += l.color.g * k;
    out[2] += l.color.b * k;
  }
}

// ───────── 材質 ─────────

const mats = new Map<Surface, THREE.Material>();
/** 把預先算好的燈光加進標準材質。 */
function lamped<T extends THREE.MeshStandardMaterial>(m: T): T {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aLight;\nvarying vec3 vLamp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLamp = aLight;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLamp;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vLamp;');
  };
  return m;
}
const SWING = 'float sw = sin(uTime * 1.25 + aPivot.x * 1.7 + aPivot.z * 1.3 + aPivot.y * .6) * aPivot.w; vec3 sp = transformed - aPivot.xyz; transformed = aPivot.xyz + vec3(sp.x * cos(sw) - sp.y * sin(sw), sp.x * sin(sw) + sp.y * cos(sw), sp.z + sp.y * sw * .6);';
/** 在內建材質裡加一小段著色器。key 不能重複，不然會共用到別人的程式。 */
export function inject<T extends THREE.Material>(m: T, key: string, vHead: string, vBody: string, fHead = '', fBody = ''): T {
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${vHead}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${vBody}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${fHead}`).replace('#include <color_fragment>', `#include <color_fragment>\n${fBody}`);
  };
  return m;
}
function spinning<T extends THREE.MeshStandardMaterial | THREE.MeshBasicMaterial>(m: T): T {
  const before = m.onBeforeCompile;
  m.customProgramCacheKey = () => `spin-${m.type}`;
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r);
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aPivot; uniform float uTime; vec2 whirl(vec2 p){ float a = uTime * aPivot.w, c = cos(a), d = sin(a); return vec2(c * p.x + d * p.y, c * p.y - d * p.x); }')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal.xz = whirl(objectNormal.xz);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.xz = whirl(transformed.xz - aPivot.xz) + aPivot.xz;');
  };
  return m;
}
const beamMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: time },
  vertexShader: `attribute vec4 aPivot; attribute vec3 color; uniform float uTime; varying vec3 vC; varying float vA; void main(){ vec3 transformed = position; ${SWING} vec4 p = modelViewMatrix * vec4(transformed, 1.); vC = pow(color, vec3(.4545)); vA = pow(1. - uv.y, 1.3) * pow(abs(dot(normalize(normalMatrix * normal), normalize(-p.xyz))), 1.6); gl_Position = projectionMatrix * p; }`,
  fragmentShader: 'varying vec3 vC; varying float vA; void main(){ gl_FragColor = vec4(vC, vA * .5); }',
});
export function material(s: Surface): THREE.Material {
  let m = mats.get(s);
  if (!m) {
    const v = { vertexColors: true };
    m = s === 'matte' ? lamped(new THREE.MeshStandardMaterial({ ...v, roughness: 0.68 }))
      : s === 'gloss' ? lamped(new THREE.MeshStandardMaterial({ ...v, roughness: 0.26 }))
      : s === 'metal' ? lamped(new THREE.MeshStandardMaterial({ ...v, roughness: 0.27, metalness: 0.85 }))
      : s === 'glass' ? lamped(new THREE.MeshStandardMaterial({ ...v, roughness: 0.08, metalness: 0.35 }))
      : s === 'glow' ? new THREE.MeshBasicMaterial({ ...v, toneMapped: false })
      : s === 'spin' ? spinning(lamped(new THREE.MeshStandardMaterial({ ...v, roughness: 0.3, metalness: 0.1, emissive: '#5a3200' })))
      : s === 'spinglow' ? spinning(new THREE.MeshBasicMaterial({ ...v, toneMapped: false }))
      : s === 'swing' ? inject(new THREE.MeshBasicMaterial({ ...v, toneMapped: false }), 'swing', 'attribute vec4 aPivot; uniform float uTime; varying float vShade;', `vShade = .78 + .22 * normal.y; ${SWING}`, 'varying float vShade;', 'diffuseColor.rgb *= vShade;')
      : s === 'flow' ? inject(new THREE.MeshBasicMaterial({ ...v, toneMapped: false }), 'flow', 'varying vec3 vAt;', 'vAt = position;', 'varying vec3 vAt; uniform float uTime;', 'float fl = .5 + .5 * sin((vAt.x - vAt.z) * 1.5 + vAt.y * 1.1 - uTime * 3.2); diffuseColor.rgb = diffuseColor.rgb * (.5 + .7 * fl) + .35 * fl * fl * fl * fl;')
      : s === 'water' ? inject(new THREE.MeshBasicMaterial({ ...v, toneMapped: false }), 'water', 'varying vec3 vAt; varying float vUp;', 'vAt = position; vUp = abs(normal.y);', 'varying vec3 vAt; varying float vUp; uniform float uTime;', 'float fall = sin((vAt.x + vAt.z) * 17. + sin(vAt.y * 2.3 + uTime * 5.) * 1.4) * sin(vAt.y * 2.6 + uTime * 7. + (vAt.x + vAt.z) * 5.), lie = sin(vAt.x * 3.1 + uTime * 1.3 + sin(vAt.z * 2.7)) * sin(vAt.z * 4.3 - uTime * 1.1); diffuseColor.rgb += smoothstep(.35, 1., mix(fall, lie, step(.5, vUp))) * .45;')
      : s === 'beam' ? beamMaterial()
      : new THREE.MeshBasicMaterial({ map: screenAtlas(), toneMapped: false });
    mats.set(s, m);
  }
  return m;
}

export function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
/** 三種螢幕畫面疊成一張圖。 */
function screenAtlas() {
  return canvasTexture(256, 480, (g, w) => {
    reseed(3);
    for (let k = 0; k < 3; k++) {
      const y0 = k * 160;
      g.fillStyle = ['#123545', '#20274f', '#16402f'][k]!;
      g.fillRect(0, y0, w, 160);
      g.fillStyle = 'rgba(255,255,255,.28)';
      for (let i = 0; i < 7; i++) { const h = 12 + rnd() * 40; g.fillRect(14 + i * 34, y0 + 154 - h, 18, h); }
      g.strokeStyle = ['#ffcf70', '#8fd6ff', '#ff9d88'][k]!;
      g.lineWidth = 8;
      g.beginPath();
      for (let x = 12, y = 108; x < w; x += 20) { y = Math.max(20, Math.min(128, y + (rnd() - 0.62) * 34)); x === 12 ? g.moveTo(x, y0 + y) : g.lineTo(x, y0 + y); }
      g.stroke();
    }
  });
}

let dot: THREE.Texture | null = null;
const dotTexture = () => (dot ??= canvasTexture(64, 64, (g) => {
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,.95)');
  r.addColorStop(0.16, 'rgba(255,255,255,.5)');
  r.addColorStop(0.45, 'rgba(255,255,255,.13)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
}));
/** 燈泡周圍的光暈；用一次點繪完成，取代昂貴的全螢幕泛光。 */
export const glowScale = { value: 1 };
function glowPoints(glows: Glow[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(glows.flatMap((p) => [p.x, p.y, p.z]), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(glows.flatMap((p) => col(p.color).toArray()), 3));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(glows.map((p) => p.size), 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { map: { value: dotTexture() }, uScale: glowScale },
    vertexShader: 'attribute float aSize; attribute vec3 color; uniform float uScale; varying vec3 vC; void main(){ vC = color; vec4 p = modelViewMatrix * vec4(position,1.); p.z += .35; gl_Position = projectionMatrix * p; gl_PointSize = aSize * uScale / -p.z; }',
    fragmentShader: 'uniform sampler2D map; varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.) * texture2D(map, gl_PointCoord).a; }',
  });
  const p = new THREE.Points(g, m);
  p.renderOrder = 5;
  return p;
}

/** 飄在空中的小東西：花瓣往下落，金光、光點、天燈往上升。一次繪製。 */
let driftMat: THREE.ShaderMaterial | null = null;
function driftPoints(a: number[]) {
  const n = a.length / 9, part = (from: number, size: number) => new THREE.Float32BufferAttribute(Array.from({ length: n * size }, (_, i) => a[Math.floor(i / size) * 9 + from + (i % size)]!), size);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', part(0, 3));
  g.setAttribute('aWay', part(3, 3)); // 高度、種類、起點
  g.setAttribute('color', part(6, 3));
  driftMat ??= new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uTime: time, uScale: glowScale },
    vertexShader: `attribute vec3 aWay, color; uniform float uTime, uScale; varying vec3 vC; varying float vK, vR, vA;
      void main(){ float k = aWay.y, sp = k < .5 ? .09 : k < 1.5 ? .13 : k < 2.5 ? .17 : .035, t = fract(aWay.z * 7.3 + uTime * sp * (.7 + aWay.z * .6)), s = aWay.z * 40.;
        vec3 p = position; p.y += (k < .5 ? 1. - t : t) * aWay.x; p.x += sin(uTime * .9 + s) * (k < .5 ? .7 : .2); p.z += cos(uTime * .7 + s * 2.) * (k < .5 ? .5 : .15);
        vC = pow(color, vec3(.4545)); vK = k; vR = uTime * 1.6 + s; vA = smoothstep(0., .1, t) * smoothstep(1., .8, t) * (k > .5 && k < 1.5 ? .55 + .45 * sin(uTime * 5. + s) : 1.);
        vec4 q = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * q; gl_PointSize = (k < .5 ? .26 : k < 1.5 ? .5 : k < 2.5 ? .42 : 1.05) * uScale / -q.z; }`,
    fragmentShader: `varying vec3 vC; varying float vK, vR, vA;
      void main(){ vec2 p = gl_PointCoord * 2. - 1.; float d = length(p);
        if (vK < .5) { float c = cos(vR), s = sin(vR); p = vec2(c * p.x + s * p.y, c * p.y - s * p.x); p.y *= 1.5 + .7 * sin(vR * .7); float a = (1. - smoothstep(.75, .95, length(p))) * vA; gl_FragColor = vec4(vC * a, a); }
        else if (vK > 2.5) { float a = (1. - smoothstep(.2, .3, max(abs(p.x) * 1.25, abs(p.y)))) * vA; gl_FragColor = vec4(mix(vC * .45 * max(0., 1. - d) * vA, vC * (1.05 + p.y * 1.6), a), a); }
        else { float a = (pow(max(0., 1. - d), 3.) + (1. - smoothstep(.08, .2, d))) * vA; gl_FragColor = vec4(vC * a, 0.); } }`,
  });
  const p = new THREE.Points(g, driftMat);
  p.renderOrder = 6;
  p.frustumCulled = false;
  return p;
}

// ───────── 人物：一個幾何、一次繪製，動作在著色器裡做 ─────────

export interface Person { m: THREE.Matrix4; sit: boolean; cloth: string; skin?: string; hair?: string; hat?: boolean; light?: [number, number, number] }
const SLOT = { skin: 0, cloth: 1, hair: 2, pants: 3, hat: 4, eye: 5 };

function personGeometry(sit: boolean) {
  const y = sit ? 0.55 : 0.78, parts: [THREE.BufferGeometry, number, number, THREE.Matrix4][] = [];
  const add = (g: THREE.BufferGeometry, slot: number, x: number, py: number, z: number, rot: [number, number, number] = [0, 0, 0], sc: [number, number, number] = [1, 1, 1], arm = 0) =>
    parts.push([g.index ? g : mergeVertices(g), slot, arm, new THREE.Matrix4().compose(new THREE.Vector3(x, py, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...sc))]);
  add(new THREE.CapsuleGeometry(0.21, 0.34, 4, 12), SLOT.cloth, 0, y + 0.24, 0);
  add(new THREE.SphereGeometry(0.235, 16, 12), SLOT.skin, 0, y + 0.82, 0.01);
  add(new THREE.SphereGeometry(0.262, 16, 9, 0, Math.PI * 2, 0, Math.PI * 0.54), SLOT.hair, 0, y + 0.85, -0.03, [-0.28, 0, 0]);
  add(new THREE.CylinderGeometry(0.2, 0.2, 0.2, 14), SLOT.hat, 0, y + 1.1, 0);
  add(new THREE.SphereGeometry(0.235, 14, 9), SLOT.hat, 0, y + 1.22, 0, [0, 0, 0], [1, 0.6, 1]);
  for (const s of [-1, 1]) {
    add(new THREE.SphereGeometry(0.03, 7, 5), SLOT.eye, s * 0.085, y + 0.83, 0.232);
    add(new THREE.CapsuleGeometry(0.066, 0.32, 3, 7), SLOT.cloth, s * 0.25, y + 0.24, 0.13, [-0.9, 0, s * 0.12], [1, 1, 1], 1);
    add(new THREE.SphereGeometry(0.075, 8, 6), SLOT.skin, s * 0.23, y + 0.12, 0.32, [0, 0, 0], [1, 1, 1], 1);
    if (sit) {
      add(new THREE.CapsuleGeometry(0.085, 0.3, 3, 7), SLOT.pants, s * 0.12, y - 0.04, 0.22, [Math.PI / 2, 0, 0]);
      add(new THREE.CapsuleGeometry(0.075, 0.28, 3, 7), SLOT.pants, s * 0.12, y - 0.28, 0.43);
    } else add(new THREE.CapsuleGeometry(0.09, 0.46, 3, 8), SLOT.pants, s * 0.11, 0.33, 0);
  }
  const pos: number[] = [], nor: number[] = [], slot: number[] = [], arm: number[] = [], index: number[] = [], v = new THREE.Vector3(), nm = new THREE.Matrix3();
  for (const [g, sl, ar, m] of parts) {
    const base = pos.length / 3, P = g.attributes.position!, N = g.attributes.normal!;
    nm.getNormalMatrix(m);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m); pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z);
      slot.push(sl); arm.push(ar);
    }
    for (let i = 0; i < g.index!.count; i++) index.push(g.index!.getX(i) + base);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('aSlot', new THREE.Float32BufferAttribute(slot, 1));
  out.setAttribute('aArm', new THREE.Float32BufferAttribute(arm, 1));
  out.setIndex(index);
  return out;
}
const bodies = new Map<boolean, THREE.BufferGeometry>();
export const time = { value: 0 };
let peopleMat: THREE.MeshStandardMaterial | null = null;
function peopleMaterial() {
  if (peopleMat) return peopleMat;
  peopleMat = new THREE.MeshStandardMaterial({ roughness: 0.78 });
  peopleMat.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSlot, aArm; attribute vec3 iSkin, iCloth, iHair, iLight; attribute vec3 iAnim; uniform float uTime; varying vec3 vCol, vLamp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLamp = iLight;
        vCol = aSlot < .5 ? iSkin : aSlot < 1.5 ? iCloth : aSlot < 2.5 ? iHair : aSlot < 3.5 ? vec3(.02,.024,.035) : aSlot < 4.5 ? vec3(.95) : vec3(.025,.012,.01);
        transformed.y += (sin(uTime * 1.7 + iAnim.x) * .5 + .5) * .022 * smoothstep(.3, .8, position.y);
        transformed.y += aArm * sin(uTime * 10. + iAnim.x * 5.) * .02 * step(.2, sin(uTime * .6 + iAnim.x * 2.));
        if (aSlot > 3.5 && aSlot < 4.5 && iAnim.y < .5) transformed = vec3(0., iAnim.z, 0.);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCol, vLamp;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vCol;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vCol * vLamp;');
  };
  return peopleMat;
}
/** 一群人；坐著與站著各一次繪製。 */
export function crowd(people: Person[], shadow = true) {
  const group = new THREE.Group();
  for (const sit of [true, false]) {
    const list = people.filter((p) => p.sit === sit);
    if (!list.length) continue;
    if (!bodies.has(sit)) bodies.set(sit, personGeometry(sit));
    const g = bodies.get(sit)!.clone(), mesh = new THREE.InstancedMesh(g, peopleMaterial(), list.length);
    const at = (f: (p: Person) => number[]) => new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(f)), 3);
    list.forEach((p, i) => mesh.setMatrixAt(i, p.m));
    g.setAttribute('iSkin', at((p) => col(p.skin ?? pick(SKIN)).toArray()));
    g.setAttribute('iHair', at((p) => col(p.hair ?? pick(HAIR)).toArray()));
    g.setAttribute('iCloth', at((p) => col(p.cloth).toArray()));
    g.setAttribute('iLight', at((p) => p.light ?? [0, 0, 0]));
    g.setAttribute('iAnim', at((p) => [rnd() * 6.28, p.hat ? 1 : 0, sit ? 1.3 : 1.55]));
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return group;
}

export function disposeGroup(g: THREE.Object3D) {
  g.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.Points) o.geometry.dispose();
    if (o instanceof THREE.InstancedMesh) o.dispose();
  });
}

/** 在招牌畫布上畫公司標誌；x、y 是左上角。 */
export function drawLogo(c: CanvasRenderingContext2D, logo: Logo, x: number, y: number, size: number) {
  const [a, b] = LOGO_COLORS[logo.c]!, fill = c.createLinearGradient(0, 0, 100, 100);
  fill.addColorStop(0, a);
  fill.addColorStop(1, b);
  c.save();
  c.translate(x, y);
  c.scale(size / 100, size / 100);
  c.fillStyle = fill;
  c.fill(new Path2D(LOGO_SHAPES[logo.s]![1]));
  c.translate(21, logo.s === 2 ? 18 : 21);
  c.scale(0.227, 0.227);
  c.fillStyle = '#fff';
  c.fill(new Path2D(LOGO_ICONS[logo.i]![1]));
  c.restore();
}
