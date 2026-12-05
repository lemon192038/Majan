import { Quality } from './types';

/** 演出用パーティクル（Canvas 2D）。品質と実フレーム時間に応じて粒子数を自動調整する。 */
export type FxKind = 'petals' | 'snow' | 'sparks' | 'embers' | 'bubbles' | 'leaves' | 'feathers' | 'stars' | 'binary' | 'gears'
  | 'notes' | 'rose' | 'light' | 'shadow' | 'rainbow' | 'wind' | 'clock' | 'cards' | 'confetti' | 'moon';

interface P { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; rot: number; vr: number; shape: number; glyph?: string; tx?: number; ty?: number }

const RAINBOW = ['#ff5a7a', '#ffb347', '#ffe66b', '#6bff9a', '#5ad1ff', '#8a7bff', '#ff7ad9'];

export class Particles {
  private ctx: CanvasRenderingContext2D | null;
  private ps: P[] = [];
  private stars: { x: number; y: number; z: number; tw: number }[] = [];
  private raf = 0;
  private w = 0; private h = 0; private dpr = 1;
  private last = 0;
  private slow = 0;
  /** 実行時の負荷係数（重いと自動で下げる） */
  private load = 1;
  private ambientKind: FxKind | null = null;
  private ambientColor = '#fff';
  private ambientAcc = 0;
  starsOn = false;
  warp = 0;
  private conv: { color: string; rainbow: boolean; until: number } | null = null;

  constructor(private canvas: HTMLCanvasElement, private quality: Quality) {
    let c: CanvasRenderingContext2D | null = null;
    try { c = canvas.getContext('2d'); } catch { c = null; }
    this.ctx = c;
    this.resize();
    const n = Math.round((quality === 'high' ? 220 : quality === 'mid' ? 140 : 60));
    for (let i = 0; i < n; i++) this.stars.push({ x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: Math.random(), tw: Math.random() * 6 });
    this.loop = this.loop.bind(this);
    if (this.ctx) this.raf = requestAnimationFrame(this.loop);
  }

  get ok() { return !!this.ctx; }
  private get mult() { return (this.quality === 'high' ? 1 : this.quality === 'mid' ? 0.6 : 0.3) * this.load; }

  resize() {
    const cap = this.quality === 'high' ? 2 : this.quality === 'mid' ? 1.5 : 1;
    this.dpr = Math.min(cap, window.devicePixelRatio || 1);
    const r = this.canvas.getBoundingClientRect();
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr);
  }

  private add(p: Partial<P> & { x: number; y: number }) {
    if (this.ps.length > 900) return;
    this.ps.push({ vx: 0, vy: 0, life: 0, max: 1, size: 3, color: '#fff', rot: 0, vr: 0, shape: 0, ...p });
  }

  /** 周囲から中心へ渦を巻いて収束 */
  converge(color: string, n: number, rainbow = false, ms = 1800) {
    const cx = this.w / 2, cy = this.h * 0.5;
    const cnt = Math.round(n * this.mult);
    this.conv = { color, rainbow, until: performance.now() + ms };
    for (let i = 0; i < cnt; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.max(this.w, this.h) * (0.45 + Math.random() * 0.4);
      this.add({ x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, tx: cx, ty: cy, life: -Math.random() * 0.8, max: 1.2 + Math.random() * 0.6, size: 1.5 + Math.random() * 3, color: rainbow ? RAINBOW[i % RAINBOW.length] : color, shape: 1, rot: a });
    }
  }

  /** 中心から放射状に爆発 */
  burst(color: string, n: number, rainbow = false, x = this.w / 2, y = this.h * 0.5, power = 1) {
    const cnt = Math.round(n * this.mult);
    for (let i = 0; i < cnt; i++) {
      const a = Math.random() * Math.PI * 2, s = (2 + Math.random() * 9) * power;
      this.add({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, max: 0.8 + Math.random() * 1.2, size: 1.5 + Math.random() * 3.5, color: rainbow ? RAINBOW[i % RAINBOW.length] : color, shape: Math.random() < 0.3 ? 2 : 0 });
    }
  }

  /** 流星（召喚光） */
  meteor(x: number, y: number, tx: number, ty: number, color: string) {
    for (let i = 0; i < Math.round(26 * this.mult) + 4; i++) {
      const k = i / 30;
      this.add({ x: x + (tx - x) * k * 0.2, y: y + (ty - y) * k * 0.2, vx: (tx - x) / 50, vy: (ty - y) / 50, max: 0.4 + k * 0.6, size: 4 - k * 3, color, shape: 0 });
    }
  }

  /** キャラクター専用の環境エフェクト */
  ambient(kind: FxKind | null, color = '#fff') { this.ambientKind = kind; this.ambientColor = color; }

  clear() { this.ps = []; this.conv = null; this.ambientKind = null; }

  private spawnAmbient(dt: number) {
    const k = this.ambientKind;
    if (!k) return;
    this.ambientAcc += dt * 40 * this.mult;
    while (this.ambientAcc > 1) {
      this.ambientAcc -= 1;
      const x = Math.random() * this.w, c = this.ambientColor;
      const fromTop = { x, y: -10, vy: 0.6 + Math.random() * 1.2, vx: (Math.random() - 0.5) * 0.8 };
      const fromBottom = { x, y: this.h + 10, vy: -(0.6 + Math.random() * 1.4), vx: (Math.random() - 0.5) * 0.6 };
      const base = { max: 4 + Math.random() * 3, size: 3 + Math.random() * 5, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.08 };
      switch (k) {
        case 'petals': case 'leaves': case 'rose': case 'feathers':
          this.add({ ...fromTop, ...base, color: k === 'leaves' ? '#7fd36b' : k === 'rose' ? '#ff4d6d' : k === 'feathers' ? '#fffaf0' : '#ffc0d9', shape: k === 'feathers' ? 5 : 3, vx: fromTop.vx + 0.8 }); break;
        case 'snow': this.add({ ...fromTop, ...base, color: '#fff', shape: 0, size: 1.5 + Math.random() * 3 }); break;
        case 'embers': case 'sparks': this.add({ ...fromBottom, ...base, color: k === 'embers' ? '#ff8a3d' : c, shape: 0, size: 1 + Math.random() * 2.5, vy: fromBottom.vy * 1.6 }); break;
        case 'bubbles': this.add({ ...fromBottom, ...base, color: '#bfefff', shape: 4 }); break;
        case 'stars': case 'light': case 'moon': this.add({ x, y: Math.random() * this.h, ...base, max: 1.5 + Math.random() * 2, color: k === 'moon' ? '#dfe8ff' : c, shape: 2 }); break;
        case 'binary': this.add({ ...fromTop, ...base, vy: 2 + Math.random() * 2, vx: 0, vr: 0, rot: 0, color: '#5affc8', shape: 6, glyph: Math.random() < 0.5 ? '0' : '1', size: 12 }); break;
        case 'gears': case 'clock': this.add({ ...fromTop, ...base, color: k === 'clock' ? '#e8d6a0' : '#c9a066', shape: 7, size: 6 + Math.random() * 8, vr: 0.03 }); break;
        case 'notes': this.add({ ...fromBottom, ...base, vr: 0, rot: 0, color: c, shape: 6, glyph: Math.random() < 0.5 ? '♪' : '♫', size: 16 }); break;
        case 'shadow': this.add({ ...fromBottom, ...base, color: '#3a1050', shape: 0, size: 8 + Math.random() * 14 }); break;
        case 'rainbow': case 'confetti': this.add({ ...fromTop, ...base, color: RAINBOW[Math.floor(Math.random() * RAINBOW.length)], shape: 8 }); break;
        case 'wind': this.add({ x: -20, y: Math.random() * this.h, vx: 8 + Math.random() * 6, vy: (Math.random() - 0.5), max: 1.4, size: 30 + Math.random() * 40, color: c, shape: 9 }); break;
        case 'cards': this.add({ ...fromTop, ...base, color: '#fff', shape: 10, size: 8 + Math.random() * 6 }); break;
      }
    }
  }

  private loop(t: number) {
    this.raf = requestAnimationFrame(this.loop);
    const c = this.ctx!;
    const dt = Math.min(0.05, this.last ? (t - this.last) / 1000 : 0.016);
    // 重いフレームが続いたら粒子を減らす（iPad 対策）
    if (this.last && t - this.last > 34) { if (++this.slow > 20 && this.load > 0.35) { this.load *= 0.8; this.slow = 0; } } else this.slow = Math.max(0, this.slow - 1);
    this.last = t;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    if (this.starsOn) {
      const cx = this.w / 2, cy = this.h / 2;
      c.fillStyle = '#fff';
      for (const s of this.stars) {
        s.z -= dt * (0.02 + this.warp * 0.9);
        if (s.z <= 0.02) { s.z = 1; s.x = Math.random() * 2 - 1; s.y = Math.random() * 2 - 1; }
        const px = cx + (s.x / s.z) * cx * 0.6, py = cy + (s.y / s.z) * cy * 0.6;
        const a = Math.min(1, (1 - s.z) * 1.4) * (0.6 + 0.4 * Math.sin(t / 400 + s.tw));
        c.globalAlpha = Math.max(0, a);
        if (this.warp > 0.2) {
          c.strokeStyle = '#cfe0ff'; c.lineWidth = (1 - s.z) * 2;
          c.beginPath(); c.moveTo(px, py); c.lineTo(cx + (s.x / (s.z + this.warp * 0.08)) * cx * 0.6, cy + (s.y / (s.z + this.warp * 0.08)) * cy * 0.6); c.stroke();
        } else c.fillRect(px, py, (1 - s.z) * 2.2, (1 - s.z) * 2.2);
      }
    }
    if (this.conv && performance.now() < this.conv.until && Math.random() < 0.9) {
      const a = Math.random() * Math.PI * 2, d = Math.max(this.w, this.h) * 0.55;
      for (let i = 0; i < Math.max(1, Math.round(3 * this.mult)); i++) this.add({ x: this.w / 2 + Math.cos(a + i) * d, y: this.h / 2 + Math.sin(a + i) * d, tx: this.w / 2, ty: this.h * 0.5, max: 1.1, size: 1.5 + Math.random() * 2.5, color: this.conv.rainbow ? RAINBOW[Math.floor(Math.random() * 7)] : this.conv.color, shape: 1, rot: a });
    }
    this.spawnAmbient(dt);
    c.globalCompositeOperation = 'lighter';
    const keep: P[] = [];
    for (const p of this.ps) {
      p.life += dt;
      if (p.life < 0) { keep.push(p); continue; }
      if (p.life > p.max) continue;
      const k = p.life / p.max;
      if (p.tx !== undefined && p.ty !== undefined) {
        // 渦を巻きながら中心へ
        const dx = p.tx - p.x, dy = p.ty - p.y;
        p.x += dx * dt * 2.6 - dy * dt * 1.3; p.y += dy * dt * 2.6 + dx * dt * 1.3;
        if (Math.abs(dx) + Math.abs(dy) < 6) continue;
      } else {
        p.x += p.vx * dt * 60; p.y += p.vy * dt * 60;
        if (p.shape === 0 && p.tx === undefined && p.vy === 0) p.vy += 0;
        p.vx *= 0.985; p.vy *= 0.985;
      }
      p.rot += p.vr;
      c.globalAlpha = Math.max(0, Math.min(1, k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85));
      c.fillStyle = p.color; c.strokeStyle = p.color;
      this.draw(c, p);
      keep.push(p);
    }
    this.ps = keep;
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
  }

  private draw(c: CanvasRenderingContext2D, p: P) {
    const s = p.size;
    switch (p.shape) {
      case 0: case 4:
        c.beginPath(); c.arc(p.x, p.y, s, 0, Math.PI * 2);
        if (p.shape === 4) { c.lineWidth = 1; c.stroke(); } else c.fill();
        break;
      case 1: { // 収束光（尾を引く）
        c.lineWidth = s; c.lineCap = 'round';
        c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - Math.cos(p.rot) * s * 5, p.y - Math.sin(p.rot) * s * 5); c.stroke(); break;
      }
      case 2: { // 星形のきらめき
        c.save(); c.translate(p.x, p.y); c.rotate(p.rot);
        c.fillRect(-s * 2, -0.6, s * 4, 1.2); c.fillRect(-0.6, -s * 2, 1.2, s * 4); c.restore(); break;
      }
      case 3: case 5: { // 花びら・羽根
        c.save(); c.translate(p.x, p.y); c.rotate(p.rot);
        c.beginPath(); c.ellipse(0, 0, s * (p.shape === 5 ? 0.6 : 1), s * (p.shape === 5 ? 2.2 : 0.55), 0, 0, Math.PI * 2); c.fill(); c.restore(); break;
      }
      case 6: c.font = `${s}px sans-serif`; c.fillText(p.glyph ?? '*', p.x, p.y); break;
      case 7: { // 歯車
        c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.lineWidth = 2;
        c.beginPath(); c.arc(0, 0, s, 0, Math.PI * 2); c.stroke();
        for (let i = 0; i < 8; i++) { c.rotate(Math.PI / 4); c.fillRect(s - 1, -1.5, 4, 3); }
        c.restore(); break;
      }
      case 8: c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.fillRect(-s / 2, -s / 4, s, s / 2); c.restore(); break;
      case 9: c.lineWidth = 1.2; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - s, p.y); c.stroke(); break;
      case 10: c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.lineWidth = 1.5; c.strokeRect(-s / 2, -s * 0.7, s, s * 1.4); c.restore(); break;
    }
  }

  destroy() { cancelAnimationFrame(this.raf); this.ps = []; }
}
