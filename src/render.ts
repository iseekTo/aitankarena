import { t as tr } from './i18n';
import { BULLET_R, COUNTDOWN, LANDSCAPE, MUZZLE_DIST, POWER_DURATION, POWERS, type PowerKind, type World } from './config';
import type { Bullet, Game, Particle, Pickup, Tank } from './game';

// Replays render a passive snapshot with no physics, AI or event queue.
export type Scene = Pick<Game, 'world' | 'walls' | 'maze' | 'shake' | 'decals' | 'tanks' |
  'phase' | 'pickups' | 'particles' | 'floaters' | 'countdownT' | 'elapsed'> & {
  bullets: Pick<Bullet, 'x' | 'y' | 'dx' | 'dy' | 'color' | 'dark' | 'phase'>[];
};

export interface View {
  playerId: number; // -1 when spectating
  time: number; // real seconds, for animation
}

const FLOOR = '#EEF1F6';
const WALL = '#283043';
const WALL_HI = '#46516B';

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private floor: HTMLCanvasElement | null = null;
  private floorKey = '';
  private k = 1;
  private dpr = 1;
  private world: World = LANDSCAPE;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  resize(cssW: number, world: World = LANDSCAPE) {
    this.world = world;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssH = (cssW * world.h) / world.w;
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);
    this.k = cssW / world.w;
    this.floorKey = '';
  }

  private buildFloor(g: Scene) {
    const W = this.world.w, H = this.world.h;
    const key = `${W}x${H}:${g.maze.seed}:${this.canvas.width}`;
    if (key === this.floorKey && this.floor) return;
    this.floorKey = key;
    const c = this.floor ?? document.createElement('canvas');
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const x = c.getContext('2d')!;
    const s = this.k * this.dpr;
    x.setTransform(s, 0, 0, s, 0, 0);
    x.fillStyle = FLOOR;
    x.fillRect(0, 0, W, H);
    // subtle tactical grid
    x.lineWidth = 1;
    for (let gx = 0; gx <= W; gx += 30) {
      x.strokeStyle = gx % 120 === 0 ? '#DCE2EC' : '#E5E9F0';
      x.beginPath(); x.moveTo(gx + 0.5, 0); x.lineTo(gx + 0.5, H); x.stroke();
    }
    for (let gy = 0; gy <= H; gy += 30) {
      x.strokeStyle = gy % 120 === 0 ? '#DCE2EC' : '#E5E9F0';
      x.beginPath(); x.moveTo(0, gy + 0.5); x.lineTo(W, gy + 0.5); x.stroke();
    }
    const vg = x.createRadialGradient(W / 2, H / 2, 200, W / 2, H / 2, 560);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(30,40,70,0.08)');
    x.fillStyle = vg;
    x.fillRect(0, 0, W, H);
    // wall shadows
    x.fillStyle = 'rgba(20,28,50,0.16)';
    for (const w of g.walls) roundRect(x, w.x + 3, w.y + 4, w.w, w.h, 2), x.fill();
    // walls
    for (const w of g.walls) {
      x.fillStyle = WALL;
      roundRect(x, w.x, w.y, w.w, w.h, 2);
      x.fill();
      x.fillStyle = WALL_HI;
      if (w.w > w.h) x.fillRect(w.x + 1.5, w.y + 1, w.w - 3, 1.2);
      else x.fillRect(w.x + 1, w.y + 1.5, 1.2, w.h - 3);
    }
    this.floor = c;
  }

  draw(g: Scene, v: View) {
    const W = g.world.w, H = g.world.h;
    const ctx = this.ctx;
    this.buildFloor(g);
    const s = this.k * this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    let sx = 0, sy = 0;
    if (g.shake > 0.1) {
      sx = Math.sin(v.time * 91) * g.shake * 0.5;
      sy = Math.cos(v.time * 77) * g.shake * 0.5;
    }
    ctx.setTransform(s, 0, 0, s, sx * s, sy * s);
    ctx.drawImage(this.floor!, 0, 0, W, H);

    // scorch decals
    for (const d of g.decals) {
      const gr = ctx.createRadialGradient(d.x, d.y, 2, d.x, d.y, d.r);
      gr.addColorStop(0, 'rgba(30,30,36,0.35)');
      gr.addColorStop(1, 'rgba(30,30,36,0)');
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2); ctx.fill();
    }
    // wrecks
    for (const t of g.tanks) if (!t.alive) drawTank(ctx, t, true);

    const preview = g.phase === 'preview' || g.phase === 'countdown';
    if (preview) this.drawSpawnMarkers(g, v);
    for (const pu of g.pickups) this.drawPickup(pu, v.time);

    // bullets
    for (const b of g.bullets) {
      if (b.phase) {
        ctx.fillStyle = 'rgba(163,230,53,0.35)';
        ctx.beginPath(); ctx.arc(b.x, b.y, BULLET_R + 3.5, 0, Math.PI * 2); ctx.fill();
      }
      for (let i = 3; i >= 1; i--) {
        ctx.globalAlpha = 0.16 / i;
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(b.x - b.dx * i * 5, b.y - b.dy * i * 5, BULLET_R * (1 - i * 0.12), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = b.color;
      ctx.strokeStyle = b.dark;
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.arc(b.x, b.y, BULLET_R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // enemies under STEALTH are invisible; your own stealthed tank is a faint ghost
    const hidden = (t: Tank) => t.stealth && t.id !== v.playerId;
    for (const t of g.tanks) {
      if (t.alive && t.id === v.playerId) this.drawYouRing(t, v.time);
      if (t.alive && t.berserk && !hidden(t)) this.drawBerserkAura(t, v.time);
    }
    for (const t of g.tanks) {
      if (!t.alive || hidden(t)) continue;
      if (t.stealth) {
        ctx.save();
        ctx.globalAlpha = 0.32 + Math.sin(v.time * 9) * 0.06;
        drawTank(ctx, t, false);
        ctx.restore();
      } else drawTank(ctx, t, false);
      if (t.phase) this.drawPhaseOrbit(t, v.time);
    }
    for (const t of g.tanks) if (t.alive) this.drawFx(t);

    this.drawParticles(g.particles);

    // labels on top
    for (const t of g.tanks) if (t.alive && !hidden(t)) this.drawLabel(t, t.id === v.playerId, preview);
    this.drawFloaters(g);
    const me = g.tanks[v.playerId];
    if (me && me.alive) this.drawEffectHud(me);

    if (g.phase === 'countdown') this.drawCountdown(g);
    else if (g.phase === 'playing' && g.elapsed < 0.6) this.drawBig(tr('GO!'), '#FFC93C', 1 - g.elapsed / 0.6, 1 + g.elapsed);
  }

  private drawYouRing(t: Tank, time: number) {
    const ctx = this.ctx;
    const pulse = (Math.sin(time * 5) + 1) / 2;
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.strokeStyle = `rgba(245,180,0,${0.55 + pulse * 0.45})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.lineDashOffset = -time * 18;
    ctx.beginPath(); ctx.arc(0, 0, 20 + pulse * 2.5, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = `rgba(255,201,60,${0.10 + pulse * 0.08})`;
    ctx.beginPath(); ctx.arc(0, 0, 19, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  private drawSpawnMarkers(g: Scene, v: View) {
    const ctx = this.ctx;
    for (const t of g.tanks) {
      const p = (v.time * 1.2 + t.id * 0.25) % 1;
      ctx.strokeStyle = t.model.color;
      ctx.globalAlpha = (1 - p) * 0.7;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(t.x, t.y, 16 + p * 26, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
      if (t.id === v.playerId) {
        const bob = Math.sin(v.time * 6) * 3;
        ctx.fillStyle = '#F5B400';
        ctx.strokeStyle = '#3A2A00';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        const ay = t.y - 27 < 20 ? t.y + 62 : t.y - 44; // stay clear of the name label
        const dir = t.y - 27 < 20 ? -1 : 1;
        ctx.moveTo(t.x, ay + bob);
        ctx.lineTo(t.x - 8, ay - 12 * dir + bob);
        ctx.lineTo(t.x + 8, ay - 12 * dir + bob);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    }
  }

  private drawFx(t: Tank) {
    const ctx = this.ctx;
    const mx = t.x + Math.cos(t.angle) * MUZZLE_DIST, my = t.y + Math.sin(t.angle) * MUZZLE_DIST;
    if (t.flash > 0) {
      const a = t.flash / 0.07;
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(t.angle);
      ctx.globalAlpha = a;
      ctx.fillStyle = '#FFE27A';
      ctx.beginPath();
      ctx.moveTo(0, -5); ctx.lineTo(9, 0); ctx.lineTo(0, 5); ctx.lineTo(3, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(1, 0, 3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    if (t.blockedFlash > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, t.blockedFlash / 0.15);
      ctx.strokeStyle = '#E5372A';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(mx - 4, my - 4); ctx.lineTo(mx + 4, my + 4);
      ctx.moveTo(mx + 4, my - 4); ctx.lineTo(mx - 4, my + 4);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawLabel(t: Tank, you: boolean, preview: boolean) {
    const ctx = this.ctx;
    const text = you ? `${t.model.name} ${tr('(YOU)')}` : t.model.name;
    ctx.font = `700 ${preview ? 14 : 12}px Rajdhani, "Arial Narrow", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const half = ctx.measureText(text).width / 2;
    const x = Math.max(half + 9, Math.min(this.world.w - half - 9, t.x));
    let y = t.y - (preview ? 27 : 23);
    if (y < 20) y = t.y + (preview ? 38 : 32); // flip below the tank near the top wall
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineJoin = 'round';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = you ? '#9A6A00' : t.model.dark;
    ctx.fillText(text, x, y);
  }

  private drawPickup(pu: Pickup, time: number) {
    const ctx = this.ctx, info = POWERS[pu.kind];
    const pop = Math.min(1, pu.age / 0.25);
    const scale = pop < 1 ? 0.4 + pop * 0.75 : 1 + Math.sin(time * 4 + pu.id) * 0.05;
    const y = pu.y + Math.sin(time * 3 + pu.id) * 2.5;
    // glow pulse
    const pulse = (time * 1.4 + pu.id * 0.37) % 1;
    ctx.strokeStyle = info.color;
    ctx.globalAlpha = (1 - pulse) * 0.6;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(pu.x, y, 13 + pulse * 14, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.translate(pu.x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = 'rgba(15,20,40,0.25)';
    roundRect(ctx, -10, -8, 22, 22, 5); ctx.fill();
    ctx.fillStyle = info.color;
    ctx.strokeStyle = info.dark;
    ctx.lineWidth = 2;
    roundRect(ctx, -11, -11, 22, 22, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    roundRect(ctx, -8, -8.5, 16, 5, 2); ctx.fill();
    drawPowerGlyph(ctx, pu.kind, info.dark);
    ctx.restore();
  }

  private drawBerserkAura(t: Tank, time: number) {
    const ctx = this.ctx, c = POWERS.berserk.color;
    const pulse = (Math.sin(time * 14) + 1) / 2;
    const gr = ctx.createRadialGradient(t.x, t.y, 6, t.x, t.y, 30);
    gr.addColorStop(0, 'rgba(244,63,94,0.35)');
    gr.addColorStop(1, 'rgba(244,63,94,0)');
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.arc(t.x, t.y, 30, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = c;
    ctx.lineWidth = 2.5;
    ctx.globalAlpha = 0.6 + pulse * 0.4;
    ctx.beginPath(); ctx.arc(t.x, t.y, 21 + pulse * 2, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private drawPhaseOrbit(t: Tank, time: number) {
    const ctx = this.ctx;
    ctx.fillStyle = POWERS.phase.color;
    for (let i = 0; i < 3; i++) {
      const a = time * 4 + (i * Math.PI * 2) / 3;
      ctx.beginPath(); ctx.arc(t.x + Math.cos(a) * 19, t.y + Math.sin(a) * 19, 2.4, 0, Math.PI * 2); ctx.fill();
    }
  }

  private drawFloaters(g: Scene) {
    const ctx = this.ctx;
    ctx.font = '16px "Russo One", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    for (const f of g.floaters) {
      ctx.globalAlpha = Math.min(1, (f.life / f.max) * 1.6);
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#141A2B';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(tr(f.text), f.x, f.y);
    }
    ctx.globalAlpha = 1;
  }

  /** Active power-up timers for the player, top-left of the arena. */
  private drawEffectHud(t: Tank) {
    const ctx = this.ctx;
    const list: [PowerKind, number][] = [];
    if (t.stealthT > 0) list.push(['stealth', t.stealthT]);
    if (t.phaseT > 0) list.push(['phase', t.phaseT]);
    if (t.berserkT > 0) list.push(['berserk', t.berserkT]);
    list.forEach(([kind, left], i) => {
      const info = POWERS[kind];
      const x = 16, y = 16 + i * 30, w = 132, h = 24;
      ctx.fillStyle = 'rgba(20,26,43,0.88)';
      roundRect(ctx, x, y, w, h, 7); ctx.fill();
      ctx.fillStyle = info.color;
      roundRect(ctx, x + 3, y + 3, (w - 6) * (left / POWER_DURATION), h - 6, 5); ctx.fill();
      ctx.save();
      ctx.translate(x + 15, y + 12);
      ctx.scale(0.75, 0.75);
      drawPowerGlyph(ctx, kind, '#141A2B');
      ctx.restore();
      ctx.font = '13px "Russo One", Impact, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#141A2B';
      ctx.fillText(`${tr(info.name)} ${left.toFixed(1)}`, x + 28, y + 12.5);
      ctx.textBaseline = 'alphabetic';
    });
  }

  private drawParticles(ps: Particle[]) {
    const ctx = this.ctx;
    for (const p of ps) {
      const a = Math.max(0, p.life / p.max);
      switch (p.kind) {
        case 'spark':
          ctx.globalAlpha = a;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.size;
          ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025); ctx.lineTo(p.x, p.y); ctx.stroke();
          break;
        case 'debris':
          ctx.globalAlpha = Math.min(1, a * 1.5);
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7);
          ctx.restore();
          break;
        case 'smoke':
          ctx.globalAlpha = a * 0.32;
          ctx.fillStyle = p.color;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1 + (1 - a) * 1.3), 0, Math.PI * 2); ctx.fill();
          break;
        case 'flash': {
          ctx.globalAlpha = a;
          const gr = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
          gr.addColorStop(0, '#FFFFFF');
          gr.addColorStop(0.35, p.color);
          gr.addColorStop(1, 'rgba(255,170,60,0)');
          ctx.fillStyle = gr;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
          break;
        }
        case 'ring':
          ctx.globalAlpha = a;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 3 * a + 0.5;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1 - a) + 4, 0, Math.PI * 2); ctx.stroke();
          break;
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawCountdown(g: Scene) {
    const seg = COUNTDOWN / 3;
    const n = Math.max(1, Math.ceil(g.countdownT / seg));
    const f = (g.countdownT % seg) / seg; // 1 → 0
    this.drawBig(String(n), '#FFFFFF', Math.min(1, f * 3), 1 + (1 - f) * 0.15 + Math.max(0, f - 0.85) * 2);
  }

  private drawBig(text: string, color: string, alpha: number, scale: number) {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(this.world.w / 2, this.world.h / 2);
    ctx.scale(scale, scale);
    ctx.font = '120px "Russo One", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#141A2B';
    ctx.strokeText(text, 0, 6);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawTank(ctx: CanvasRenderingContext2D, t: Tank, wreck: boolean) {
  const body = wreck ? '#4A4E58' : t.model.color;
  const dark = wreck ? '#2B2E35' : t.model.dark;
  const light = wreck ? '#666B76' : t.model.light;
  ctx.save();
  ctx.translate(t.x, t.y);
  if (wreck) ctx.globalAlpha = 0.6;
  else {
    ctx.fillStyle = 'rgba(15,20,40,0.2)';
    ctx.beginPath(); ctx.ellipse(2, 3, 14, 12, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.rotate(t.angle);
  // treads
  const off = ((t.tread % 4) + 4) % 4;
  for (const y0 of [-11, 5]) {
    ctx.fillStyle = '#1D2230';
    roundRect(ctx, -12, y0, 24, 6, 2);
    ctx.fill();
    ctx.strokeStyle = '#40485C';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = -12 + (wreck ? 0 : 4 - off); x < 12; x += 4) {
      ctx.moveTo(x, y0 + 1); ctx.lineTo(x, y0 + 5);
    }
    ctx.stroke();
  }
  // hull
  ctx.fillStyle = body;
  ctx.strokeStyle = dark;
  ctx.lineWidth = 1.5;
  roundRect(ctx, -10, -7.5, 20, 15, 3);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = light;
  ctx.globalAlpha *= 0.45;
  roundRect(ctx, -8, -5.8, 9, 3, 1.2);
  ctx.fill();
  ctx.globalAlpha = wreck ? 0.6 : 1;
  // barrel
  const r = wreck ? 0 : t.recoil;
  ctx.fillStyle = dark;
  roundRect(ctx, 2 - r, -2, 14, 4, 1);
  ctx.fill();
  ctx.fillRect(14.5 - r, -2.7, 3.5, 5.4);
  // turret
  ctx.fillStyle = body;
  ctx.strokeStyle = dark;
  ctx.beginPath(); ctx.arc(-1, 0, 5.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = light;
  ctx.beginPath(); ctx.arc(-2, -1.5, 1.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/** Small white-on-colour icons for the power-ups (drawn around the origin). */
export function drawPowerGlyph(ctx: CanvasRenderingContext2D, kind: PowerKind, dark: string) {
  ctx.save();
  ctx.strokeStyle = dark;
  ctx.fillStyle = dark;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (kind === 'stealth') {
    ctx.beginPath();
    ctx.ellipse(0, 0, 7, 4.2, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-6, 6); ctx.lineTo(6, -6); ctx.stroke();
  } else if (kind === 'phase') {
    ctx.setLineDash([2.5, 2]);
    ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(0, 7); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(6, 0); ctx.moveTo(3, -3); ctx.lineTo(6.5, 0); ctx.lineTo(3, 3); ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(1.5, -8); ctx.lineTo(-5, 1); ctx.lineTo(-0.5, 1); ctx.lineTo(-2, 8); ctx.lineTo(5, -1.5); ctx.lineTo(0.5, -1.5);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}
