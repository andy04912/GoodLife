import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const THEMES = {
  night: {
    slab: '#f1e9dd', walls: ['#7a4b32', '#dfe5e4', '#41575c', '#5a2f2c'], floors: ['#a87a52', '#b9b3a6', '#85583a', '#5e3823'], trim: '#e0ab4e', trimMetal: 1,
    pane: '#1c3350', paneGlow: 0.35, plinth: '#2a3244', road: '#1b2130', walk: '#4b5468', leaf: '#3f7a5a', trunk: '#5b3d2a', wood: '#7b4d30', desk: '#f3ece1', dark: '#23272f',
    key: ['#a9c0ff', 1.3], hemi: ['#6d8bd0', '#4a3030', 0.8], env: 0.35, lamp: ['#ffbd80', 25], exposure: 1.0, bloom: [0.3, 0.6, 0.97], sky: ['#0b1428', '#22375c', '#7a6076'], fog: ['#1b2a47', 78, 135], tone: 'aces', city: ['#26324a', '#1f2a40', '#2e3a55'], cityLit: 0.9,
    outfits: ['#f3efe6', '#b3563c', '#31596b', '#d9a441', '#6b7f5c', '#8a3f4f'], sofa: '#2f6157', car: '#c9473a',
  },
  day: {
    slab: '#ffffff', walls: ['#ffb03a', '#3fc9a8', '#5a9cff', '#ff7d95'], floors: ['#ffd38f', '#bdeedd', '#c3dcff', '#ffc9d1'], trim: '#ff8a3c', trimMetal: 0,
    pane: '#c9f0ff', paneGlow: 0.25, plinth: '#8fdc78', road: '#7f8cb5', walk: '#f1dcb4', leaf: '#35b957', trunk: '#a9713f', wood: '#e2a463', desk: '#fffaf0', dark: '#3d4670',
    key: ['#ffedc9', 2.7], hemi: ['#bfe2ff', '#ffd3a1', 0.95], env: 0.32, lamp: ['#ffd79a', 5], exposure: 0.92, bloom: [0.05, 0.3, 1], sky: ['#3fb0ff', '#9adcff', '#fff0cf'], fog: ['#bfe8ff', 90, 170], tone: 'neutral', city: ['#ffd07a', '#8fd0ff', '#ffa9b8'], cityLit: 0,
    outfits: ['#ff6b5e', '#ffcb3d', '#3f8cff', '#38c98a', '#a071f0', '#ffffff'], sofa: '#ff7f6e', car: '#ff5d5d',
  },
};

let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

export async function mount(el, name, opts = {}) {
  const T = THEMES[name], W = el.clientWidth, H = el.clientHeight;
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(devicePixelRatio); renderer.setSize(W, H);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = T.tone === 'aces' ? THREE.ACESFilmicToneMapping : THREE.NeutralToneMapping; renderer.toneMappingExposure = T.exposure;
  el.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = T.env;
  { const c = document.createElement('canvas'); c.width = 4; c.height = 512; const g = c.getContext('2d'), k = g.createLinearGradient(0, 0, 0, 512); T.sky.forEach((x, i) => k.addColorStop(i / 2, x)); g.fillStyle = k; g.fillRect(0, 0, 4, 512); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; scene.background = t; scene.fog = new THREE.Fog(T.fog[0], T.fog[1] - 78 + (opts.dist ?? 78), T.fog[2] - 78 + (opts.dist ?? 78)); }

  const mats = new Map();
  const M = (color, o = {}) => { const k = color + JSON.stringify(o); if (!mats.has(k)) mats.set(k, new THREE.MeshPhysicalMaterial({ color, roughness: 0.62, ...o })); return mats.get(k); };
  const trim = M(T.trim, T.trimMetal ? { metalness: 1, roughness: 0.24 } : { roughness: 0.35, clearcoat: 0.6 });
  const glow = (c, i) => M(c, { emissive: c, emissiveIntensity: i });
  const add = (geo, mat, x, y, z, p = scene, cast = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; p.add(m); return m; };
  const box = (w, h, d, mat, x, y, z, p, r = 0.05) => add(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), mat, x, y, z, p);
  const cyl = (a, b, h, mat, x, y, z, p, n = 28) => add(new THREE.CylinderGeometry(a, b, h, n), mat, x, y, z, p);
  const ball = (r, mat, x, y, z, p) => add(new THREE.SphereGeometry(r, 26, 18), mat, x, y, z, p);
  const group = (x, y, z, ry = 0, p = scene) => { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; p.add(g); return g; };
  const canvasTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };

  const SKIN = ['#f3c9a5', '#e9b48c', '#d79b72', '#f7d6ba'], HAIR = ['#2b1d18', '#4a2d1f', '#1d1b22', '#7a4a2a', '#8d8a88'];
  const screens = [0, 1, 2].map((k) => canvasTex(256, 160, (g, w, h) => {
    g.fillStyle = ['#0f2b3a', '#1d2347', '#123329'][k]; g.fillRect(0, 0, w, h);
    g.strokeStyle = ['#ffcf70', '#7fd0ff', '#ff8f7a'][k]; g.lineWidth = 7; g.beginPath(); let y = h * 0.7;
    for (let x = 12; x < w; x += 20) { y += (rnd() - 0.6) * 34; y = Math.max(20, Math.min(h - 26, y)); x === 12 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke();
    g.fillStyle = 'rgba(255,255,255,.3)'; for (let i = 0; i < 7; i++) g.fillRect(14 + i * 34, h - 8 - rnd() * 32, 18, 40);
  }));
  const screenMat = screens.map((map) => new THREE.MeshStandardMaterial({ map, emissive: '#fff', emissiveMap: map, emissiveIntensity: name === 'night' ? 1.5 : 0.75 }));

  function person(p, x, z, ry, { sit = false, hat = 0, coat, arms = 0.9 } = {}) {
    const g = group(x, 0, z, ry, p), y = sit ? 0.55 : 0.78, c = M(coat ?? T.outfits[Math.floor(rnd() * T.outfits.length)], { roughness: 0.8 }), skin = M(SKIN[Math.floor(rnd() * 4)], { roughness: 0.7 }), pants = M(T.dark, { roughness: 0.85 });
    add(new THREE.CapsuleGeometry(0.21, 0.34, 6, 18), c, 0, y + 0.24, 0, g);
    ball(0.235, skin, 0, y + 0.82, 0.01, g);
    for (const e of [-1, 1]) ball(0.03, M('#2a1c1a', { roughness: 0.3 }), e * 0.085, y + 0.83, 0.232, g);
    if (hat) { cyl(0.2, 0.2, 0.2, M('#ffffff'), 0, y + 1.07, 0, g); ball(0.235, M('#ffffff'), 0, y + 1.2, 0, g).scale.y = 0.6; }
    else { const h = add(new THREE.SphereGeometry(0.262, 26, 16, 0, Math.PI * 2, 0, Math.PI * 0.54), M(HAIR[Math.floor(rnd() * 5)], { roughness: 0.9 }), 0, y + 0.85, -0.03, g); h.rotation.x = -0.28; }
    for (const s of [-1, 1]) {
      const a = add(new THREE.CapsuleGeometry(0.066, 0.32, 4, 10), c, s * 0.25, y + 0.24, 0.13, g); a.rotation.x = -arms; a.rotation.z = s * 0.12;
      ball(0.075, skin, s * 0.23, y + 0.24 - Math.cos(arms) * 0.2, 0.13 + Math.sin(arms) * 0.24, g);
      if (sit) { const l = add(new THREE.CapsuleGeometry(0.085, 0.3, 4, 10), pants, s * 0.12, y - 0.04, 0.22, g); l.rotation.x = Math.PI / 2; add(new THREE.CapsuleGeometry(0.075, 0.28, 4, 10), pants, s * 0.12, y - 0.28, 0.43, g); }
      else add(new THREE.CapsuleGeometry(0.09, 0.46, 4, 10), pants, s * 0.11, 0.33, 0, g);
    }
    return g;
  }
  function desk(p, x, z, ry, who = true, k = 0) {
    const g = group(x, 0, z, ry, p);
    box(1.7, 0.08, 0.84, M(T.desk, { roughness: 0.3, clearcoat: 0.5 }), 0, 0.78, 0, g, 0.04);
    for (const s of [-1, 1]) box(0.07, 0.74, 0.7, trim, s * 0.76, 0.38, 0, g, 0.02);
    box(0.92, 0.56, 0.05, M(T.dark, { roughness: 0.3 }), 0, 1.22, -0.2, g, 0.03); const s = add(new THREE.PlaneGeometry(0.85, 0.49), screenMat[k % 3], 0, 1.22, -0.17, g, false); s.receiveShadow = false;
    box(0.07, 0.2, 0.05, M(T.dark), 0, 0.9, -0.21, g); box(0.5, 0.025, 0.17, M('#ffffff'), 0, 0.835, 0.14, g, 0.01);
    cyl(0.05, 0.045, 0.11, M(T.outfits[k % 6]), 0.6, 0.88, 0.12, g); box(0.24, 0.05, 0.32, M(T.outfits[(k + 2) % 6]), -0.62, 0.845, 0.08, g, 0.01);
    const c = group(0, 0, 0.82, Math.PI, g);
    box(0.52, 0.09, 0.5, M(T.sofa, { roughness: 0.85 }), 0, 0.5, 0, c, 0.04); box(0.5, 0.56, 0.08, M(T.sofa, { roughness: 0.85 }), 0, 0.86, -0.25, c, 0.04); cyl(0.035, 0.035, 0.4, trim, 0, 0.28, 0, c); cyl(0.26, 0.28, 0.04, trim, 0, 0.05, 0, c);
    if (who) person(g, 0, 0.78, Math.PI, { sit: true });
  }
  function plant(p, x, z, s = 1) {
    const g = group(x, 0, z, rnd() * 6, p); g.scale.setScalar(s);
    cyl(0.24, 0.18, 0.4, trim, 0, 0.2, 0, g);
    for (let i = 0; i < 11; i++) { const a = i * 2.4, l = add(new THREE.SphereGeometry(0.17, 12, 8), M(T.leaf, { roughness: 0.75 }), Math.cos(a) * 0.2, 0.62 + (i % 5) * 0.15, Math.sin(a) * 0.2, g); l.scale.set(0.75, 1.7, 0.36); l.rotation.set(Math.sin(a) * 0.7, a, Math.cos(a) * 0.7); }
  }
  function pendant(p, x, z, drop = 0.75, r = 0.17) { cyl(0.012, 0.012, drop, trim, x, FH - 0.3 - drop / 2, z, p, 8); const b = ball(r, glow('#ffd9a0', name === 'night' ? 2.4 : 1.1), x, FH - 0.3 - drop, z, p); b.castShadow = false; }
  function shelf(p, x, z, ry, w = 2.2, rows = 4) {
    const g = group(x, 0, z, ry, p); box(w, 2.3, 0.08, M(T.wood), 0, 1.15, -0.2, g);
    for (let r = 0; r <= rows; r++) { box(w, 0.05, 0.42, M(T.wood), 0, 0.08 + (r * 2.15) / rows, 0, g, 0.01); if (r < rows) for (let i = 0; i < w * 4.4; i++) if (rnd() > 0.2) { const h = 0.2 + rnd() * 0.16; (rnd() > 0.5 ? box(0.13, h, 0.2, M(T.outfits[Math.floor(rnd() * 6)]), -w / 2 + 0.16 + i * 0.22, 0.12 + (r * 2.15) / rows + h / 2, 0.02, g, 0.02) : cyl(0.075, 0.075, h, M(T.outfits[Math.floor(rnd() * 6)], { roughness: 0.25, clearcoat: 1 }), -w / 2 + 0.16 + i * 0.22, 0.12 + (r * 2.15) / rows + h / 2, 0.02, g, 14)); } }
  }

  // ── 建築 ──
  const BW = 13, BD = 8.4, FH = 3.7, N = 4, base = 0.5;
  const bld = group(0, base, 0);
  const floor = [];
  for (let i = 0; i < N; i++) {
    const f = group(0, i * FH, 0, 0, bld); floor.push(f);
    box(BW + 0.5, 0.3, BD + 0.5, M(T.slab, { roughness: 0.25, clearcoat: 0.6 }), 0, -0.15, 0, f, 0.12);
    box(BW + 0.56, 0.07, BD + 0.56, trim, 0, -0.27, 0, f, 0.03);
    box(BW, 0.03, BD, M(T.floors[i], { roughness: 0.32, clearcoat: 0.35 }), 0, 0.012, 0, f, 0.01);
    const wall = M(T.walls[i], { roughness: 0.75 });
    // 後牆與左牆：矮牆＋窗
    for (const [len, along] of [[BW, 'x'], [BD, 'z']]) {
      const g = group(along === 'x' ? 0 : -BW / 2 + 0.1, 0, along === 'x' ? -BD / 2 + 0.1 : 0, along === 'x' ? 0 : Math.PI / 2, f);
      box(len, 0.75, 0.2, wall, 0, 0.375, 0, g, 0.02); box(len, 0.36, 0.2, wall, 0, FH - 0.48, 0, g, 0.02);
      const n = along === 'x' ? 5 : 3, step = len / n;
      for (let k = 0; k <= n; k++) box(k % n ? 0.34 : 0.5, FH - 0.3, 0.24, wall, -len / 2 + k * step + (k === 0 ? 0.25 : k === n ? -0.25 : 0), (FH - 0.3) / 2, 0, g, 0.02);
      const pane = add(new THREE.PlaneGeometry(len - 0.3, 2), M(T.pane, { roughness: 0.08, metalness: 0.1, emissive: T.pane, emissiveIntensity: T.paneGlow, clearcoat: 1 }), 0, 1.7, along === 'x' ? -0.04 : -0.04, g, false); pane.receiveShadow = false;
      box(len, 0.05, 0.3, trim, 0, 0.77, 0.03, g, 0.01);
    }
    for (const [x, z] of [[BW / 2 - 0.25, BD / 2 - 0.25], [BW / 2 - 0.25, -BD / 2 + 0.25], [-BW / 2 + 0.25, BD / 2 - 0.25]]) cyl(0.13, 0.13, FH - 0.3, trim, x, (FH - 0.3) / 2, z, f);
    for (const x of [-3.6, 2.2]) { const l = new THREE.PointLight(T.lamp[0], T.lamp[1], 9.5, 1.7); l.position.set(x, 2.45, 0.7); f.add(l); }
  }
  // 1F 門市
  { const f = floor[0]; box(5.6, 1.02, 0.95, M(T.wood, { roughness: 0.4, clearcoat: 0.5 }), -2.6, 0.51, -1.3, f, 0.08); box(5.9, 0.1, 1.2, M(T.slab, { roughness: 0.15, clearcoat: 1 }), -2.6, 1.08, -1.25, f, 0.05); box(5.6, 0.06, 0.03, trim, -2.6, 0.3, -0.81, f);
    for (let i = 0; i < 5; i++) { const x = -4.9 + i * 1.12; cyl(0.22, 0.22, 0.08, M(T.sofa), x, 0.72, -0.2, f); cyl(0.03, 0.03, 0.68, trim, x, 0.35, -0.2, f); cyl(0.19, 0.12, 0.13, M('#ffffff', { roughness: 0.2, clearcoat: 1 }), x, 1.2, -1, f); if (i !== 3) person(f, x, -0.2, Math.PI, { sit: true }).position.y = 0.22; pendant(f, x, -1.1, 0.9, 0.15); }
    person(f, -3.8, -2.3, 0, { hat: 1, coat: '#ffffff' }); person(f, -1.6, -2.3, 0.3, { hat: 1, coat: '#ffffff' }); shelf(f, -4.4, -3.75, 0, 3); shelf(f, -0.7, -3.75, 0, 3);
    for (const [x, z] of [[2.7, 1.7], [4.7, -0.6]]) { cyl(0.72, 0.72, 0.07, M(T.slab, { roughness: 0.15, clearcoat: 1 }), x, 0.8, z, f, 40); cyl(0.05, 0.05, 0.8, trim, x, 0.4, z, f); cyl(0.36, 0.4, 0.05, trim, x, 0.04, z, f); for (const a of [0.6, 2.7, 4.6]) { const px = x + Math.cos(a) * 1.05, pz = z + Math.sin(a) * 1.05; cyl(0.24, 0.24, 0.42, M(T.sofa), px, 0.27, pz, f); if (a !== 4.6) person(f, px, pz, Math.atan2(x - px, z - pz), { sit: true }); } cyl(0.17, 0.11, 0.12, M('#ffffff', { clearcoat: 1 }), x - 0.25, 0.9, z, f); cyl(0.17, 0.11, 0.12, M(T.outfits[1], { clearcoat: 1 }), x + 0.28, 0.9, z + 0.1, f); pendant(f, x, z, 0.8, 0.22); }
    plant(f, 5.9, 3.4, 1.3); plant(f, -5.8, 3.3, 1.25); person(f, 0.9, 2.7, 2.4); person(f, 1.55, 3, -2.2); }
  // 2F 研發廚房
  { const f = floor[1]; const steel = M('#d7dde0', { metalness: 0.9, roughness: 0.28 });
    for (const [x, z, w] of [[-3.2, 0.5, 4], [2.6, 0.5, 4.2]]) { box(w, 0.95, 1.25, M(T.desk, { roughness: 0.35 }), x, 0.475, z, f, 0.05); box(w + 0.2, 0.08, 1.42, steel, x, 0.98, z, f, 0.03); for (let i = 0; i < 3; i++) { const px = x - w / 3 + (i * w) / 3; i === 1 ? (cyl(0.34, 0.32, 0.42, steel, px, 1.24, z, f), cyl(0.3, 0.3, 0.02, glow('#ffb65c', name === 'night' ? 1.4 : 0.4), px, 1.45, z, f)) : (cyl(0.2, 0.14, 0.15, M(T.outfits[i], { clearcoat: 1 }), px, 1.1, z + 0.3, f), cyl(0.2, 0.14, 0.15, M('#fff', { clearcoat: 1 }), px + 0.1, 1.1, z - 0.25, f)); pendant(f, px, z, 0.6, 0.13); } }
    person(f, -4.3, 1.75, Math.PI, { hat: 1, coat: '#ffffff', arms: 1.3 }); person(f, -2.4, 1.75, Math.PI, { hat: 1, coat: '#ffffff', arms: 1.1 }); person(f, 1.7, 1.75, Math.PI, { hat: 1, coat: '#ffffff' }); person(f, 3.7, -0.8, 0, { coat: '#ffffff' }); person(f, -3.2, -0.8, 0.1, { coat: '#ffffff' });
    shelf(f, -4.3, -3.75, 0, 3.4, 5); shelf(f, -0.4, -3.75, 0, 3.4, 5); box(1.7, 2.35, 0.9, steel, 4.7, 1.18, -3.4, f, 0.08); box(0.04, 1.6, 0.06, trim, 4.5, 1.3, -2.93, f); plant(f, 5.8, 3.2, 1.1); }
  // 3F 業務部
  { const f = floor[2]; let k = 0; for (const z of [-2.2, 1.5]) for (const x of [-4.6, -2.3, 0, 2.3, 4.6]) desk(f, x, z, 0, !(z > 0 && x === 4.6), k++); for (const x of [-4.6, -1.5, 1.6, 4.7]) pendant(f, x, 0, 0.5, 0.2);
    plant(f, -5.9, -0.3, 1.15); person(f, 5.5, -0.1, -1.2); }
  // 4F 董事長室與財務
  { const f = floor[3]; add(new THREE.CylinderGeometry(2.5, 2.5, 0.03, 60), M(T.sofa, { roughness: 1 }), -2.9, 0.035, 0.6, f, false); desk(f, 2.2, -0.9, 0, true, 1); desk(f, 4.7, -0.9, 0, true, 2); 
    const g = group(-3.2, 0, -2.3, 0, f); box(2.7, 0.12, 1.1, M(T.wood, { roughness: 0.25, clearcoat: 1 }), 0, 0.84, 0, g, 0.05); box(2.4, 0.76, 0.75, M(T.wood, { roughness: 0.3, clearcoat: 1 }), 0, 0.4, 0, g, 0.05); box(2.42, 0.05, 0.77, trim, 0, 0.12, 0, g); box(0.62, 0.42, 0.04, M(T.dark), 0.5, 1.15, 0.1, g, 0.03); person(g, -0.2, -0.75, 0, { sit: true, coat: T.outfits[1] }); box(0.7, 1.15, 0.12, M(T.sofa), -0.2, 0.95, -1.06, g, 0.06);
    const s = M(T.sofa, { roughness: 0.9 }); box(2.5, 0.42, 0.95, s, -2.9, 0.3, 2.6, f, 0.12); box(2.5, 0.6, 0.28, s, -2.9, 0.72, 3.02, f, 0.12); for (const d of [-1, 1]) box(0.28, 0.62, 0.95, s, -2.9 + d * 1.25, 0.42, 2.6, f, 0.12); person(f, -3.4, 2.5, Math.PI, { sit: true }); person(f, -2.4, 2.5, Math.PI, { sit: true });
    cyl(0.62, 0.62, 0.07, M(T.slab, { clearcoat: 1, roughness: 0.1 }), -2.9, 0.48, 1.1, f, 40); cyl(0.05, 0.3, 0.45, trim, -2.9, 0.23, 1.1, f);
    shelf(f, 3.2, -3.75, 0, 3.6, 4); box(1.2, 1.4, 1, M(T.dark, { metalness: 0.6, roughness: 0.3 }), 5.4, 0.7, 2.6, f, 0.08); cyl(0.26, 0.26, 0.06, trim, 5.4, 0.8, 3.12, f).rotation.x = Math.PI / 2; for (let i = 0; i < 9; i++) box(0.34, 0.12, 0.17, trim, 3.7 + (i % 3) * 0.4 + (i > 5 ? 0.2 : 0), 0.08 + (i > 5 ? 0.13 : 0), 2.6 + (i > 2 && i < 6 ? 0.24 : 0), f, 0.03);
    plant(f, -5.8, 3.3, 1.3); plant(f, 0.3, -3.3, 1.2); for (const x of [-2.9, 2.2, 4.7]) pendant(f, x, 0, 0.6, x < 0 ? 0.3 : 0.18); }
  // 屋頂：花園、招牌、加蓋中的鋼架
  const roof = group(0, N * FH, 0, 0, bld);
  box(BW + 0.5, 0.3, BD + 0.5, M(T.slab, { roughness: 0.3 }), 0, -0.15, 0, roof, 0.12); box(BW + 0.56, 0.07, BD + 0.56, trim, 0, -0.27, 0, roof, 0.03);
  box(6, 0.03, BD - 1, M(T.leaf, { roughness: 1 }), -3, 0.02, 0, roof, 0.01); for (const [x, z] of [[-5.4, -3], [-4, 2.9], [-1.2, 3], [-5.5, 2.4], [-0.8, -0.4]]) plant(roof, x, z, 1.15);
  { const beam = M(name === 'night' ? '#d98a3a' : '#ff9d2e', { roughness: 0.5 }); for (const x of [0.6, 3.4, 6]) for (const z of [-3.7, 0, 3.7]) box(0.16, 2.7, 0.16, beam, x, 1.35, z, roof, 0.02); for (const y of [2.7]) { for (const z of [-3.7, 0, 3.7]) box(5.6, 0.16, 0.16, beam, 3.3, y, z, roof, 0.02); for (const x of [0.6, 3.4, 6]) box(0.16, 0.16, 7.5, beam, x, y, 0, roof, 0.02); } person(roof, 2, 2.2, 0.8, { coat: '#ff9d2e' }); person(roof, 4.6, 1, -1, { coat: '#ff9d2e' }); for (let i = 0; i < 4; i++) box(1.5, 0.12, 0.5, M(T.wood), 4.5, 0.08 + i * 0.13, -1.6, roof, 0.02); }
  if (opts.sign) {
    await document.fonts.load(`900 120px ${opts.font}`, opts.sign);
    const tex = canvasTex(1400, 230, (g, w, h) => { g.fillStyle = name === 'night' ? '#1a1210' : '#ff6b4a'; g.fillRect(0, 0, w, h); g.font = `900 150px ${opts.font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = name === 'night' ? '#ffd596' : '#ffffff'; g.fillText(opts.sign, w / 2, h / 2 + 8, w - 70); });
    const s = group(-3.1, 0, BD / 2 - 0.3, 0, roof); box(6.5, 1.22, 0.16, trim, 0, 1.15, 0, s, 0.05); add(new THREE.PlaneGeometry(6.3, 1.035), new THREE.MeshStandardMaterial({ map: tex, emissive: '#fff', emissiveMap: tex, emissiveIntensity: name === 'night' ? 1.05 : 0.35 }), 0, 1.15, 0.085, s, false); for (const x of [-2.4, 2.4]) box(0.1, 0.6, 0.1, trim, x, 0.3, 0, s);
  }
  // ── 街道與鄰居 ──
  box(90, 0.5, 70, M(T.walk, { roughness: 0.8 }), 3, 0.2, -8, scene, 0.2); box(90.04, 0.42, 5, M(T.road, { roughness: 0.7 }), 3, 0.275, 11, scene, 0.02); box(5, 0.42, 70.04, M(T.road, { roughness: 0.7 }), 13.4, 0.275, -8, scene, 0.02);
  for (let i = 0; i < 26; i++) box(1.5, 0.02, 0.13, M('#f7efe0'), -36 + i * 3, 0.5, 11, scene, 0.005); for (let i = 0; i < 12; i++) box(0.13, 0.02, 1.5, M('#f7efe0'), 13.4, 0.5, -27 + i * 3, scene, 0.005);
  const tree = (x, z, s) => { const g = group(x, 0.45, z, rnd() * 6); g.scale.setScalar(s); cyl(0.12, 0.17, 1.5, M(T.trunk), 0, 0.75, 0, g); for (const [a, b, c, r] of [[0, 2.1, 0, 0.85], [0.5, 1.75, 0.2, 0.6], [-0.45, 1.8, 0.25, 0.62], [0.05, 1.75, -0.5, 0.6], [0.1, 2.7, 0.05, 0.55]]) add(new THREE.IcosahedronGeometry(r, 3), M(T.leaf, { roughness: 0.95 }), a, b, c, g); };
  for (const [x, z, s] of [[-9.4, 6.4, 1.1], [-11.4, 4.2, 1.25], [9.8, 7.4, 1.05], [10, -3.4, 1], [9.8, -7.5, 1.15], [-11.8, 8, 0.95], [18.5, 8, 1.2], [19, 13.6, 1.1], [-9, 15.4, 1.1], [-2, 15.6, 1], [6, 15.4, 1.15]]) tree(x, z, s);
  const post = (x, z) => { cyl(0.06, 0.09, 3.1, M(T.dark), x, 2, z); const b = ball(0.24, glow('#ffd79a', name === 'night' ? 2.6 : 0.8), x, 3.65, z); b.castShadow = false; if (name === 'night') { const l = new THREE.PointLight('#ffc27a', 12, 8, 1.8); l.position.set(x, 3.4, z); scene.add(l); } };
  for (const [x, z] of [[-8, 8], [8.4, 8], [10, 1.4]]) post(x, z);
  const car = (x, z, ry, c) => { const g = group(x, 0.5, z, ry); box(2.7, 0.55, 1.25, M(c, { roughness: 0.2, clearcoat: 1 }), 0, 0.5, 0, g, 0.22); box(1.6, 0.5, 1.1, M(T.dark, { roughness: 0.1, clearcoat: 1 }), -0.1, 0.96, 0, g, 0.2); for (const a of [-0.85, 0.85]) for (const b of [-0.56, 0.56]) cyl(0.27, 0.27, 0.2, M('#1b1c22'), a, 0.27, b, g).rotation.x = Math.PI / 2; for (const b of [-0.4, 0.4]) box(0.05, 0.13, 0.26, glow('#fff0c8', name === 'night' ? 5 : 0.8), 1.34, 0.55, b, g); };
  car(-1.2, 12, 0, T.car); car(7, 10, Math.PI, T.outfits[3]); car(14.4, 3.5, Math.PI / 2, T.outfits[2]);
  for (const [x, z, r] of [[-6.4, 6, 1], [2.9, 6.2, -1.4], [7.6, 6, 2.6], [10, 9, 0.2], [-9, 8, 1.2]]) person(scene, x, z, r).position.y = 0.45;
  const city = T.city.map((c) => canvasTex(128, 256, (g, w, h) => { g.fillStyle = c; g.fillRect(0, 0, w, h); for (let y = 10; y < h - 8; y += 22) for (let x = 10; x < w - 10; x += 22) { g.fillStyle = T.cityLit ? (rnd() > 0.52 ? ['#ffd08a', '#ffe3b3', '#9fc4ff'][Math.floor(rnd() * 3)] : '#141d2e') : '#ffffff'; g.globalAlpha = T.cityLit ? 0.9 : 0.6; g.fillRect(x, y, 13, 13); } g.globalAlpha = 1; }));
  for (const [x, z, w, d, h] of [[-15, -10, 7, 7, 12], [-23, -13, 7, 7, 18], [-9, -22, 7, 6, 20], [-1, -24, 7, 6, 13], [8, -23, 6, 6, 18], [-19, 0, 6, 7, 7], [20.5, -9, 7, 8, 13], [21, 1, 7, 7, 7], [18, -24, 7, 7, 22], [-31, -5, 7, 7, 10], [30, -16, 8, 8, 17], [30, -3, 7, 7, 10], [-32, -20, 8, 7, 14]]) { const map = city[Math.floor(rnd() * 3)].clone(); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(Math.round(w / 4), Math.round(h / 8) || 1); map.needsUpdate = true; const mt = new THREE.MeshStandardMaterial({ map, roughness: 0.6, ...(T.cityLit ? { emissive: '#fff', emissiveMap: map, emissiveIntensity: 0.3 } : {}) }); add(new THREE.BoxGeometry(w, h, d), mt, x, h / 2 + 0.4, z); box(w + 0.3, 0.3, d + 0.3, M(T.city[0]), x, h + 0.5, z); }

  // ── 光 ──
  const key = new THREE.DirectionalLight(...T.key); key.position.set(16, 26, 20); key.castShadow = true; key.shadow.mapSize.set(4096, 4096); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.07; key.shadow.radius = 5; Object.assign(key.shadow.camera, { left: -26, right: 26, top: 26, bottom: -22, far: 90 }); scene.add(key);
  scene.add(new THREE.HemisphereLight(...T.hemi));

  // ── 鏡頭：長焦等角 ──
  const cam = new THREE.PerspectiveCamera(17, W / H, 1, 300), look = new THREE.Vector3(...(opts.look ?? [0, 8.2, 0])), dist = opts.dist ?? 78;
  cam.position.copy(look).add(new THREE.Vector3(...(opts.dir ?? [0.5, 0.25, 0.9])).normalize().multiplyScalar(dist)); cam.lookAt(look);
  if (opts.shift) cam.setViewOffset(W, H, opts.shift[0] * W, opts.shift[1] * H, W, H);
  cam.updateMatrixWorld();
  const gl = renderer.getContext(), px = new Uint8Array(4), done = (what) => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); console.info(what, Math.round(performance.now() / 1000) + 's'); };
  const place = (x, i, z) => { const v = new THREE.Vector3(x, base + i * FH + 1.6, z).project(cam); return [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H]; };
  console.info('場景完成', Math.round(performance.now() / 1000) + 's');
  if (opts.plain) { renderer.render(scene, cam); done('直接算圖'); return place; }
  const target = new THREE.WebGLRenderTarget(W * devicePixelRatio, H * devicePixelRatio, { type: THREE.HalfFloatType, samples: opts.samples ?? 0 });
  const fx = new EffectComposer(renderer, target);
  fx.addPass(new RenderPass(scene, cam));
  const ao = new GTAOPass(scene, cam, W, H); ao.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.4, thickness: 1.2, scale: 1.15, samples: 16 }); if (opts.ao !== false) fx.addPass(ao);
  fx.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), ...T.bloom)); fx.addPass(new OutputPass());
  fx.render(); done('後製完成');
  return place;
}
