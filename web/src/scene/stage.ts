// 3D 舞台：鏡頭、燈光、操作與更新迴圈。
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { City, buildCars, buildStreet, signView, type Neighbor } from './city.ts';
import { disposeGroup, glowScale, time } from './kit.ts';
import { BASE, BD, BW, FH, buildOffice, roofY, type FloorLabel, type OfficeState } from './office.ts';

export interface Insets { left: number; top: number; right: number; bottom: number }
const FOV = 17, HALF = Math.tan((FOV * Math.PI) / 360), AZIMUTH = Math.atan2(0.5, 0.9), PITCH = 0.236;
const CLOSE = 110; // 全城地圖最近可以拉到多近
const mix = (a: number, b: number, k: number) => a + (b - a) * k, clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export class Stage {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(FOV, 1, 5, 600);
  private moon = new THREE.DirectionalLight('#a9c0ff', 1.3);
  private office: THREE.Group | null = null;
  private city: City | null = null;
  private cars = buildCars();
  private floors = 1;
  private crest = 4.6; // 屋頂擺設的高度
  private insets: Insets = { left: 0, top: 0, right: 0, bottom: 0 };
  private turn = 0;
  private lift = 0;
  private zoom = 1;
  private smooth = { turn: 0, lift: 0, zoom: 1, look: 6, dist: 90, open: 0, x: 0, z: 0, far: 300 };
  private map: { x: number; z: number; dist: number } | null = null; // 全城地圖：看著哪裡、離多遠
  private last = 0;
  private slow = 0;
  private low = false;
  private dirty = true;
  private crisis = false;
  private flash = 0;
  private dead = false;
  private raf = 0;
  private stop = new AbortController();
  private ro: ResizeObserver;
  private host: HTMLElement;
  labels: FloorLabel[] = [];
  /** 自己大樓屋頂擺設的最高點。 */
  get top() { return roofY(this.floors) + this.crest; }
  onPick: (companyId: number) => void = () => {};
  /** 縮放縮到底會打開全城地圖；在地圖上點自己的大樓會關掉。 */
  onMap: (open: boolean) => void = () => {};
  /** 每次重畫後呼叫，讓畫面上的樓層標籤跟著移動。 */
  onFrame: (project: (x: number, y: number, z: number) => [number, number]) => void = () => {};

  constructor(host: HTMLElement) {
    this.host = host;
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false; // 只有大樓改變時才重算影子
    host.append(r.domElement);

    const env = new THREE.PMREMGenerator(r);
    this.scene.environment = env.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;
    env.dispose();
    this.scene.background = skyTexture();
    this.scene.fog = new THREE.Fog('#1b2a47', 80, 140);
    this.scene.add(this.moon, this.moon.target, new THREE.HemisphereLight('#6d8bd0', '#4a3030', 0.8), buildStreet(), ...this.cars.map((c) => c.g));
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(2048, 2048);
    this.moon.shadow.normalBias = 0.07;
    this.moon.shadow.bias = -0.0004;

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.controls();
    this.resize();
    this.raf = requestAnimationFrame(this.loop);
  }

  setOffice(o: OfficeState) {
    if (this.office) { this.scene.remove(this.office); disposeGroup(this.office); }
    const { group, labels, crest } = buildOffice(o);
    this.crest = crest;
    this.office = group;
    this.labels = labels;
    this.floors = o.floors;
    this.scene.add(group);
    const h = roofY(o.floors) + Math.max(0, crest - 4.6), s = this.moon.shadow.camera;
    this.moon.target.position.set(0, h / 2, 0);
    this.moon.position.set(32, h / 2 + 50, 40);
    Object.assign(s, { left: -24 - h * 0.3, right: 24 + h * 0.3, top: 18 + h * 0.6, bottom: -18 - h * 0.6, near: 1, far: 160 });
    s.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = this.dirty = true;
  }
  setNeighbors(list: Neighbor[]) {
    if (this.city) { this.scene.remove(this.city.g); this.city.dispose(); }
    this.city = new City(list);
    this.scene.add(this.city.g);
    this.renderer.shadowMap.needsUpdate = this.dirty = true;
  }
  /** 打開或關掉全城地圖；打開時先看得到整座城市。 */
  setMap(open: boolean) {
    if (open === !!this.map) return;
    this.map = open ? { ...this.middle(), dist: this.fit() } : null;
    if (this.map) Object.assign(this.smooth, { x: this.map.x, z: this.map.z, far: this.map.dist });
    else { this.zoom = 1; this.turn = this.lift = 0; }
    this.dirty = true;
  }
  /** 城市的中心，鏡頭看這裡。 */
  private middle() { const c = this.city?.center; return { x: c?.x ?? 0, z: c?.z ?? 0 }; }
  /** 整座城市剛好放進畫面的距離。 */
  private fit() {
    const b = this.city?.box, w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
    if (!b) return CLOSE;
    const r = this.city!.radius;
    return Math.max(CLOSE * 1.3, ((r + 4) * h) / (w * HALF), (r * 0.86 + 16) / HALF);
  }
  /** 拖曳：地面跟著手指走。 */
  private pan(dx: number, dy: number) {
    const m = this.map!, per = (2 * HALF * m.dist) / this.host.clientHeight, a = AZIMUTH, side = -dx * per, deep = (-dy * per) / Math.sin(this.tilt(m.dist));
    this.look(m.x + side * Math.cos(a) + deep * Math.sin(a), m.z - side * Math.sin(a) + deep * Math.cos(a));
  }
  private look(x: number, z: number) {
    const b = this.city?.box;
    if (b) { this.map!.x = clamp(x, b.min.x, b.max.x); this.map!.z = clamp(z, b.min.z, b.max.z); }
    this.dirty = true;
  }
  /** 地圖縮放，游標或兩指中間的地方留在原位。 */
  private mapZoom(k: number, x: number, y: number) {
    const m = this.map!, dist = clamp(m.dist / k, CLOSE, this.fit() * 1.05), part = 1 - dist / m.dist, dx = x - this.host.clientWidth / 2, dy = y - this.host.clientHeight / 2;
    this.pan(-dx * part, -dy * part);
    m.dist = dist;
  }
  /** 地圖的俯角：拉近時低一點看得到大樓，拉遠時高一點看得到全城。 */
  private tilt = (dist: number) => mix(0.5, 1, clamp(Math.log(dist / CLOSE) / Math.log(8), 0, 1));

  setInsets(i: Insets) { this.insets = i; this.dirty = true; }
  /** 黑天鵝：天色轉紅並打雷。 */
  setCrisis(on: boolean) {
    this.crisis = on;
    this.scene.background = on ? skyTexture('#14060c', '#4a1420', '#a3442f') : skyTexture();
    (this.scene.fog as THREE.Fog).color.set(on ? '#3a1420' : '#1b2a47');
    this.moon.color.set(on ? '#ff9a8a' : '#a9c0ff');
    this.moon.intensity = 1.3;
    this.dirty = true;
  }
  /** 省電：降低解析度並停止動畫，只在畫面有變時重畫。 */
  setLow(low: boolean) { this.low = low; this.resize(); }

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.stop.abort();
    this.ro.disconnect();
    this.city?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private resize() {
    const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.low ? 1 : this.slow > 2 ? 1.25 : 2));
    this.renderer.setSize(w, h);
    this.cam.aspect = w / h;
    this.dirty = true;
  }

  private frameCamera(dt: number) {
    const w = this.host.clientWidth, h = this.host.clientHeight, tip = this.crest > 4.6 && w <= 960 ? 62 : 0, i = { ...this.insets, top: this.insets.top + tip }; // 手機：屋頂有擺設時讓出數字卡
    const freeW = Math.max(120, w - i.left - i.right), freeH = Math.max(120, h - i.top - i.bottom);
    const more = Math.max(0, this.crest - 4.6), tall = this.floors * FH + 8 + more, wide = 20.5;
    const dist = Math.max((tall * h) / (2 * HALF * freeH), (wide * h) / (2 * HALF * freeW));
    const s = this.smooth, k = dt > 0.5 || this.low ? 1 : 1 - Math.exp(-dt * 7), m = this.map;
    s.turn += (this.turn - s.turn) * k;
    s.lift += (this.lift - s.lift) * k;
    s.zoom += (this.zoom - s.zoom) * k;
    s.look += ((this.floors * FH) / 2 + 2.1 + more / 2 - s.look) * k;
    s.dist += (dist - s.dist) * k;
    s.open += ((m ? 1 : 0) - s.open) * k;
    if (Math.abs(s.open - (m ? 1 : 0)) < 0.002) s.open = m ? 1 : 0;
    if (m) { s.x += (m.x - s.x) * k; s.z += (m.z - s.z) * k; s.far += (m.dist - s.far) * k; }
    const o = s.open, d = Math.exp(mix(Math.log(s.dist / s.zoom), Math.log(s.far), o)), a = AZIMUTH + s.turn * (1 - o), pitch = mix(PITCH, this.tilt(s.far), o), x = s.x * o, z = s.z * o, y = mix(s.look + s.lift, 3, o), c = Math.cos(pitch);
    this.cam.position.set(x + Math.sin(a) * c * d, y + Math.sin(pitch) * d, z + Math.cos(a) * c * d);
    this.cam.lookAt(x, y, z);
    this.cam.near = Math.max(5, d * 0.25 * o);
    this.cam.far = 600 + d * 3 * o;
    this.cam.setViewOffset(w, h, ((i.right - i.left) / 2) * (1 - o), ((i.bottom - i.top) / 2) * (1 - o), w, h);
    const fog = this.scene.fog as THREE.Fog;
    fog.near = d * (1 + 0.15 * o);
    fog.far = d * (1 + 1.1 * o) + 62;
    signView.scale.value = 1 + o * clamp(s.far / 420, 0.15, 1);
    signView.turn.value = o;
    this.city?.show(o);
    glowScale.value = (h * this.renderer.getPixelRatio()) / (2 * HALF);
    const gone = m ? (Math.abs(m.x - s.x) + Math.abs(m.z - s.z)) / d + Math.abs(m.dist - s.far) / d : 0;
    const moving = Math.abs(this.turn - s.turn) + Math.abs(this.lift - s.lift) / 20 + Math.abs(this.zoom - s.zoom) + Math.abs(dist - s.dist) / 200 + Math.abs(o - (m ? 1 : 0)) + gone > 0.0005;
    if (!moving && this.city && (m ? m.dist < 330 : true) && this.city.detail(m?.x ?? 0, m?.z ?? 0)) return true; // 停下來之後，把眼前換了外觀的大樓做細
    return moving;
  }

  private loop = (now: number) => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = (now - this.last) / 1000;
    if (document.hidden || (dt < 0.03 && this.last)) return; // 最高約 30 fps
    const still = this.low || matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still && !this.dirty) { this.last = now; return; }
    // 連續太慢就自動降解析度
    if (!still && dt > 0.09 && dt < 1 && this.slow <= 2 && (this.slow += 0.05) > 2) this.resize();
    this.last = now;
    const moving = this.frameCamera(Math.min(dt, 0.6));
    if (!still) {
      time.value = now / 1000;
      if (this.crisis || this.flash > 0.01) {
        if (this.crisis && Math.random() < dt * 0.22) this.flash = 1;
        this.flash *= Math.exp(-dt * 5);
        this.moon.intensity = 1.3 + this.flash * 5;
      }
      for (const c of this.cars) {
        c.g.position.x += c.v * Math.min(dt, 0.1);
        if (Math.abs(c.g.position.x) > 48) c.g.position.x *= -0.99;
      }
    }
    this.dirty = moving;
    this.renderer.render(this.scene, this.cam);
    this.onFrame(this.project);
  };

  private v = new THREE.Vector3();
  private project = (x: number, y: number, z: number): [number, number] => {
    this.v.set(x, y, z).project(this.cam);
    return [((this.v.x + 1) / 2) * this.host.clientWidth, ((1 - this.v.y) / 2) * this.host.clientHeight];
  };

  /** 拖曳轉動、滾輪或雙指縮放、點大樓看公司。 */
  private controls() {
    const el = this.renderer.domElement, on = { signal: this.stop.signal }, touches = new Map<number, PointerEvent>();
    let moved = 0, pinch = 0, mid = [0, 0] as [number, number];
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', (e) => { touches.set(e.pointerId, e); moved = 0; pinch = 0; el.setPointerCapture(e.pointerId); }, on);
    el.addEventListener('pointermove', (e) => {
      const p = touches.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.clientX, dy = e.clientY - p.clientY;
      touches.set(e.pointerId, e);
      moved += Math.abs(dx) + Math.abs(dy);
      if (touches.size === 2) {
        const [a, b] = [...touches.values()] as [PointerEvent, PointerEvent], gap = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), at = [(a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2] as [number, number];
        if (pinch) { this.setZoom(gap / pinch, ...at); if (this.map) this.pan(at[0] - mid[0], at[1] - mid[1]); }
        pinch = gap;
        mid = at;
      } else if (this.map) this.pan(dx, dy);
      else {
        const reach = this.floors * FH * 0.55;
        this.turn = Math.max(-0.95, Math.min(0.75, this.turn - dx * 0.004));
        this.lift = Math.max(-reach, Math.min(reach, this.lift + dy * 0.03));
      }
      this.dirty = true;
    }, on);
    const end = (e: PointerEvent) => {
      if (touches.delete(e.pointerId) && e.type === 'pointerup' && moved < 8) this.click(e);
      pinch = 0;
    };
    el.addEventListener('pointerup', end, on);
    el.addEventListener('pointercancel', end, on);
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.setZoom(Math.exp(-e.deltaY * 0.0014), e.clientX, e.clientY); }, { ...on, passive: false });
  }
  private setZoom(k: number, x: number, y: number) {
    if (this.map) this.mapZoom(k, x, y);
    else {
      const z = this.zoom * k;
      this.zoom = clamp(z, 0.62, 3);
      if (z < 0.62 && this.city) this.onMap(true); // 已經縮到底還再縮：打開全城地圖
    }
    this.dirty = true;
  }
  private click(e: PointerEvent) {
    if (!this.city) return;
    const r = this.host.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.cam);
    // 自己的大樓擋在前面時不要點到後面的公司
    const own = ray.ray.intersectBox(new THREE.Box3(new THREE.Vector3(-BW / 2, 0, -BD / 2), new THREE.Vector3(BW / 2, BASE + this.floors * FH, BD / 2)), new THREE.Vector3());
    if (own) { if (this.map) this.onMap(false); return; }
    const hit = this.city.hit(ray.ray, !!this.map);
    if (hit !== null) this.onPick(hit);
  }
}

function skyTexture(top = '#0b1428', mid = '#22375c', low = '#7a6076') {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 512;
  const g = c.getContext('2d')!, k = g.createLinearGradient(0, 0, 0, 512);
  k.addColorStop(0, top);
  k.addColorStop(0.5, mid);
  k.addColorStop(1, low);
  g.fillStyle = k;
  g.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
