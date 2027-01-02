// 3D 舞台：鏡頭、燈光、操作與更新迴圈。
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildCars, buildNeighbors, buildStreet, type Neighbor } from './city.ts';
import { disposeGroup, glowScale, time } from './kit.ts';
import { BASE, BD, BW, FH, buildOffice, roofY, type FloorLabel, type OfficeState } from './office.ts';

export interface Insets { left: number; top: number; right: number; bottom: number }
const FOV = 17, HALF = Math.tan((FOV * Math.PI) / 360), AZIMUTH = Math.atan2(0.5, 0.9), PITCH = 0.236;

export class Stage {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(FOV, 1, 5, 600);
  private moon = new THREE.DirectionalLight('#a9c0ff', 1.3);
  private office: THREE.Group | null = null;
  private city: ReturnType<typeof buildNeighbors> | null = null;
  private cars = buildCars();
  private floors = 1;
  private crest = 4.6; // 屋頂擺設的高度
  private insets: Insets = { left: 0, top: 0, right: 0, bottom: 0 };
  private turn = 0;
  private lift = 0;
  private zoom = 1;
  private smooth = { turn: 0, lift: 0, zoom: 1, look: 6, dist: 90 };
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
  onPick: (companyId: number) => void = () => {};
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
    if (this.city) { this.scene.remove(this.city.g); disposeGroup(this.city.g); }
    this.city = buildNeighbors(list);
    this.scene.add(this.city.g);
    this.renderer.shadowMap.needsUpdate = this.dirty = true;
  }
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
    const s = this.smooth, k = dt > 0.5 ? 1 : 1 - Math.exp(-dt * 7);
    s.turn += (this.turn - s.turn) * k;
    s.lift += (this.lift - s.lift) * k;
    s.zoom += (this.zoom - s.zoom) * k;
    s.look += ((this.floors * FH) / 2 + 2.1 + more / 2 - s.look) * k;
    s.dist += (dist - s.dist) * k;
    const d = s.dist / s.zoom, a = AZIMUTH + s.turn, y = s.look + s.lift, c = Math.cos(PITCH);
    this.cam.position.set(Math.sin(a) * c * d, y + Math.sin(PITCH) * d, Math.cos(a) * c * d);
    this.cam.lookAt(0, y, 0);
    this.cam.setViewOffset(w, h, (i.right - i.left) / 2, (i.bottom - i.top) / 2, w, h);
    const fog = this.scene.fog as THREE.Fog;
    fog.near = d;
    fog.far = d + 62;
    glowScale.value = (h * this.renderer.getPixelRatio()) / (2 * HALF);
    return Math.abs(this.turn - s.turn) + Math.abs(this.lift - s.lift) / 20 + Math.abs(this.zoom - s.zoom) + Math.abs(dist - s.dist) / 200 > 0.0005;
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
    let moved = 0, pinch = 0;
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', (e) => { touches.set(e.pointerId, e); moved = 0; pinch = 0; el.setPointerCapture(e.pointerId); }, on);
    el.addEventListener('pointermove', (e) => {
      const p = touches.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.clientX, dy = e.clientY - p.clientY;
      touches.set(e.pointerId, e);
      moved += Math.abs(dx) + Math.abs(dy);
      if (touches.size === 2) {
        const [a, b] = [...touches.values()] as [PointerEvent, PointerEvent], gap = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        if (pinch) this.setZoom(this.zoom * (gap / pinch));
        pinch = gap;
      } else {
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
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.setZoom(this.zoom * Math.exp(-e.deltaY * 0.001)); }, { ...on, passive: false });
  }
  private setZoom(z: number) { this.zoom = Math.max(0.75, Math.min(3, z)); this.dirty = true; }
  private click(e: PointerEvent) {
    if (!this.city) return;
    const r = this.host.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.cam);
    // 自己的大樓擋在前面時不要點到後面的公司
    const own = ray.ray.intersectBox(new THREE.Box3(new THREE.Vector3(-BW / 2, 0, -BD / 2), new THREE.Vector3(BW / 2, BASE + this.floors * FH, BD / 2)), new THREE.Vector3());
    const hit = own ? null : ray.intersectObjects(this.city.hits)[0];
    if (hit) this.onPick(hit.object.userData.company);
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
