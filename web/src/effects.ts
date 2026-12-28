// 金幣與煙火效果。使用者要求減少動態、或用記事本外觀時全部停用。
export const calm = () => document.documentElement.dataset.skin === 'note' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 金幣從一個元素飛到另一個元素。 */
export function coins(from: Element, to: Element | null, count = 16) {
  if (calm() || !to) return;
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
  const x0 = a.left + a.width / 2, y0 = a.top + a.height / 2, x1 = b.left + b.width / 2, y1 = b.top + b.height / 2;
  for (let i = 0; i < count; i++) {
    const el = document.createElement('i');
    el.className = 'coin';
    document.body.append(el);
    const ang = Math.random() * Math.PI * 2, r = 40 + Math.random() * 70;
    const mx = x0 + Math.cos(ang) * r, my = y0 + Math.sin(ang) * r - 30, spin = 360 + Math.random() * 720;
    el.animate(
      [
        { transform: `translate(${x0}px,${y0}px) scale(.3)`, opacity: 0 },
        { transform: `translate(${mx}px,${my}px) scale(1) rotateY(${spin / 2}deg)`, opacity: 1, offset: 0.35, easing: 'cubic-bezier(.5,0,.8,.5)' },
        { transform: `translate(${x1}px,${y1}px) scale(.5) rotateY(${spin}deg)`, opacity: 0.9 },
      ],
      { duration: 850 + Math.random() * 350, delay: i * 26, easing: 'cubic-bezier(.2,.8,.4,1)', fill: 'both' },
    ).finished.finally(() => el.remove());
  }
}

const PALETTE = ['#ffe3a0', '#f0b94f', '#ff8a6b', '#7fe0c8', '#fff6dd'];
let running = false;

/** 上市與金冠揭曉時，在天空放幾秒煙火。 */
export function fireworks(canvas: HTMLCanvasElement, seconds = 5) {
  if (calm() || running) return;
  const g = canvas.getContext('2d');
  if (!g) return;
  running = true;
  const dpr = Math.min(2, devicePixelRatio), W = canvas.clientWidth, H = canvas.clientHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  g.scale(dpr, dpr);
  type P = { x: number; y: number; vx: number; vy: number; life: number; color: string };
  let parts: P[] = [], last = performance.now(), next = 0;
  const begin = last;
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000), age = (now - begin) / 1000;
    last = now;
    if (age < seconds && now > next) {
      next = now + 260 + Math.random() * 320;
      const x = W * (0.12 + Math.random() * 0.76), y = H * (0.1 + Math.random() * 0.34), color = PALETTE[Math.floor(Math.random() * PALETTE.length)]!;
      // 扇形放射的火花，呼應裝飾藝術的線條
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * Math.PI * 2, v = i % 2 ? 130 : 86;
        parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, color });
      }
    }
    g.clearRect(0, 0, W, H);
    g.lineWidth = 1.8;
    g.lineCap = 'round';
    for (const p of parts) {
      p.vx *= 1 - 1.5 * dt;
      p.vy = p.vy * (1 - 1.5 * dt) + 42 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt * 0.7;
      g.globalAlpha = Math.max(0, p.life);
      g.strokeStyle = p.color;
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(p.x - p.vx * 0.09, p.y - p.vy * 0.09);
      g.stroke();
    }
    g.globalAlpha = 1;
    parts = parts.filter((p) => p.life > 0);
    if (age < seconds || parts.length) requestAnimationFrame(frame);
    else {
      g.clearRect(0, 0, W, H);
      running = false;
    }
  };
  requestAnimationFrame(frame);
}
