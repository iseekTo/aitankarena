import { LANDSCAPE, TANK_R, type World } from './config';
import { circleOverlaps, type Rect } from './physics';

export const NAV = 15;

/** Fine walkability grid (tank clearance baked in) + BFS for AI navigation. */
export class NavGrid {
  readonly nc: number;
  readonly nr: number;
  readonly walk: Uint8Array;
  private readonly queue: Int32Array;

  constructor(walls: Rect[], world: World = LANDSCAPE) {
    this.nc = Math.ceil(world.w / NAV);
    this.nr = Math.ceil(world.h / NAV);
    this.walk = new Uint8Array(this.nc * this.nr);
    this.queue = new Int32Array(this.nc * this.nr);
    for (let r = 0; r < this.nr; r++) {
      for (let c = 0; c < this.nc; c++) {
        const x = c * NAV + NAV / 2, y = r * NAV + NAV / 2;
        this.walk[r * this.nc + c] = circleOverlaps(x, y, TANK_R + 1.5, walls) ? 0 : 1;
      }
    }
  }

  cx(i: number) { return (i % this.nc) * NAV + NAV / 2; }
  cy(i: number) { return Math.floor(i / this.nc) * NAV + NAV / 2; }

  cellOf(x: number, y: number): number {
    const c = Math.max(0, Math.min(this.nc - 1, Math.floor(x / NAV)));
    const r = Math.max(0, Math.min(this.nr - 1, Math.floor(y / NAV)));
    const i = r * this.nc + c;
    if (this.walk[i]) return i;
    let best = i, bestD = Infinity;
    for (let rad = 1; rad <= 4; rad++) {
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          const rr = r + dr, cc = c + dc;
          if (rr < 0 || cc < 0 || rr >= this.nr || cc >= this.nc) continue;
          const j = rr * this.nc + cc;
          if (!this.walk[j]) continue;
          const d = (this.cx(j) - x) ** 2 + (this.cy(j) - y) ** 2;
          if (d < bestD) { bestD = d; best = j; }
        }
      }
      if (bestD < Infinity) break;
    }
    return best;
  }

  bfs(start: number, dist: Int32Array): void {
    const NC = this.nc, NR = this.nr;
    dist.fill(-1);
    const q = this.queue;
    let head = 0, tail = 0;
    dist[start] = 0;
    q[tail++] = start;
    while (head < tail) {
      const i = q[head++];
      const c = i % NC, d = dist[i] + 1;
      if (c > 0 && this.walk[i - 1] && dist[i - 1] < 0) { dist[i - 1] = d; q[tail++] = i - 1; }
      if (c < NC - 1 && this.walk[i + 1] && dist[i + 1] < 0) { dist[i + 1] = d; q[tail++] = i + 1; }
      if (i >= NC && this.walk[i - NC] && dist[i - NC] < 0) { dist[i - NC] = d; q[tail++] = i - NC; }
      if (i < NC * (NR - 1) && this.walk[i + NC] && dist[i + NC] < 0) { dist[i + NC] = d; q[tail++] = i + NC; }
    }
  }

  /** Cell indices from (excluding) BFS root to goal. */
  path(dist: Int32Array, goal: number): number[] {
    const NC = this.nc, NR = this.nr;
    if (dist[goal] < 0) return [];
    const out: number[] = [];
    let cur = goal;
    while (dist[cur] > 0) {
      out.push(cur);
      const d = dist[cur] - 1, c = cur % NC;
      if (c > 0 && dist[cur - 1] === d) cur = cur - 1;
      else if (c < NC - 1 && dist[cur + 1] === d) cur = cur + 1;
      else if (cur >= NC && dist[cur - NC] === d) cur = cur - NC;
      else if (cur < NC * (NR - 1) && dist[cur + NC] === d) cur = cur + NC;
      else break;
    }
    return out.reverse();
  }
}
