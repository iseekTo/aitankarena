import { BULLET_MAX_BOUNCES, BULLET_R } from './config';

export interface Rect { x: number; y: number; w: number; h: number }
export interface RayHit { t: number; nx: number; ny: number }
export interface Seg {
  ax: number; ay: number; bx: number; by: number;
  dx: number; dy: number; t0: number; t1: number; speed: number;
}

const TAU = Math.PI * 2;

export function angDiff(a: number, b: number): number {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d < -Math.PI) d += TAU;
  return d;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Continuous ray cast of a circle of radius r against axis-aligned walls
 * (walls inflated by r). Returns the first entry distance along the unit
 * direction and the face normal. Rays that start inside / on a wall face
 * and move away are ignored, so reflected bullets never re-hit their wall.
 */
export function raycast(
  ox: number, oy: number, dx: number, dy: number, r: number, walls: Rect[], maxT: number,
): RayHit | null {
  let best = maxT;
  let bnx = 0, bny = 0;
  let found = false;
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    const x0 = w.x - r, x1 = w.x + w.w + r, y0 = w.y - r, y1 = w.y + w.h + r;
    let tmin = -Infinity, tmax = Infinity, nx = 0, ny = 0;
    if (dx > -1e-12 && dx < 1e-12) {
      if (ox <= x0 || ox >= x1) continue;
    } else {
      const inv = 1 / dx;
      let ta = (x0 - ox) * inv, tb = (x1 - ox) * inv;
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      tmin = ta; tmax = tb; nx = dx > 0 ? -1 : 1;
    }
    if (dy > -1e-12 && dy < 1e-12) {
      if (oy <= y0 || oy >= y1) continue;
    } else {
      const inv = 1 / dy;
      let ta = (y0 - oy) * inv, tb = (y1 - oy) * inv;
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      const nyv = dy > 0 ? -1 : 1;
      if (ta > tmin + 1e-9) { tmin = ta; nx = 0; ny = nyv; }
      else if (ta > tmin - 1e-9) { ny = nyv; } // exact corner: reflect both axes
      if (tb < tmax) tmax = tb;
    }
    if (tmin > tmax || tmin < 1e-7 || tmin >= best) continue;
    best = tmin; bnx = nx; bny = ny; found = true;
  }
  return found ? { t: best, nx: bnx, ny: bny } : null;
}

/** Bullet trajectory (same maths as the live simulation) as timed segments. */
export function tracePath(
  x: number, y: number, dx: number, dy: number, speed: number, bounces: number,
  maxTime: number, walls: Rect[], out: Seg[] = [],
): Seg[] {
  out.length = 0;
  let t = 0;
  for (let iter = 0; iter < 6; iter++) {
    const remain = (maxTime - t) * speed;
    if (remain <= 1e-6) break;
    const hit = raycast(x, y, dx, dy, BULLET_R, walls, remain);
    if (!hit) {
      out.push({ ax: x, ay: y, bx: x + dx * remain, by: y + dy * remain, dx, dy, t0: t, t1: maxTime, speed });
      break;
    }
    const hx = x + dx * hit.t, hy = y + dy * hit.t, t1 = t + hit.t / speed;
    out.push({ ax: x, ay: y, bx: hx, by: hy, dx, dy, t0: t, t1, speed });
    if (bounces >= BULLET_MAX_BOUNCES) break;
    if (hit.nx) dx = -dx;
    if (hit.ny) dy = -dy;
    bounces++;
    x = hx; y = hy; t = t1;
  }
  return out;
}

/** Sample a traced path at fixed time steps. Returns number of valid samples. */
export function samplePath(segs: Seg[], ts: number, k: number, xs: Float32Array, ys: Float32Array): number {
  let si = 0;
  for (let i = 0; i <= k; i++) {
    const t = i * ts;
    while (si < segs.length && t > segs[si].t1) si++;
    if (si >= segs.length) return i;
    const s = segs[si];
    const dt = t - s.t0;
    xs[i] = s.ax + s.dx * s.speed * dt;
    ys[i] = s.ay + s.dy * s.speed * dt;
  }
  return k + 1;
}

/** Earliest param s∈[0,1] where segment AB enters circle (C,R); -1 if never. */
export function segCircle(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, R: number): number {
  const fx = ax - cx, fy = ay - cy;
  const c = fx * fx + fy * fy - R * R;
  if (c <= 0) return 0;
  const dx = bx - ax, dy = by - ay;
  const a = dx * dx + dy * dy;
  if (a < 1e-12) return -1;
  const b = 2 * (fx * dx + fy * dy);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const s = (-b - Math.sqrt(disc)) / (2 * a);
  return s >= 0 && s <= 1 ? s : -1;
}

/** Relative motion R(t)=R0+V·t ; first t in [ta,tb] with |R|<=rad, else -1. */
export function firstContact(rx: number, ry: number, vx: number, vy: number, ta: number, tb: number, rad: number): number {
  const a = vx * vx + vy * vy;
  const b = 2 * (rx * vx + ry * vy);
  const c = rx * rx + ry * ry - rad * rad;
  if (a * ta * ta + b * ta + c <= 0) return ta;
  if (a < 1e-9) return -1;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= ta && t <= tb ? t : -1;
}

export function circleOverlaps(x: number, y: number, r: number, walls: Rect[]): boolean {
  const r2 = r * r;
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    const cx = clamp(x, w.x, w.x + w.w), cy = clamp(y, w.y, w.y + w.h);
    const dx = x - cx, dy = y - cy;
    if (dx * dx + dy * dy < r2) return true;
  }
  return false;
}

/** Push a circle out of all walls (iterative, gives natural wall sliding). */
export function pushOut(p: { x: number; y: number }, r: number, walls: Rect[]): void {
  const r2 = r * r;
  for (let it = 0; it < 3; it++) {
    let moved = false;
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      const cx = clamp(p.x, w.x, w.x + w.w), cy = clamp(p.y, w.y, w.y + w.h);
      const dx = p.x - cx, dy = p.y - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 >= r2) continue;
      if (d2 > 1e-10) {
        const d = Math.sqrt(d2);
        const k = (r - d) / d;
        p.x += dx * k; p.y += dy * k;
      } else {
        const l = p.x - w.x, rr = w.x + w.w - p.x, t = p.y - w.y, b = w.y + w.h - p.y;
        const m = Math.min(l, rr, t, b);
        if (m === l) p.x = w.x - r;
        else if (m === rr) p.x = w.x + w.w + r;
        else if (m === t) p.y = w.y - r;
        else p.y = w.y + w.h + r;
      }
      moved = true;
    }
    if (!moved) break;
  }
}

export function clearLine(ax: number, ay: number, bx: number, by: number, r: number, walls: Rect[]): boolean {
  const dx = bx - ax, dy = by - ay;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return true;
  return raycast(ax, ay, dx / d, dy / d, r, walls, d) === null;
}

export function wallsNear(x: number, y: number, rad: number, walls: Rect[], out: Rect[] = []): Rect[] {
  out.length = 0;
  for (const w of walls) {
    if (x + rad < w.x || x - rad > w.x + w.w || y + rad < w.y || y - rad > w.y + w.h) continue;
    out.push(w);
  }
  return out;
}
