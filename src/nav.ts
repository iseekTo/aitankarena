import { H, TANK_R, W } from './config';
import { circleOverlaps, type Rect } from './physics';

export const NAV = 15;
export const NC = W / NAV; // 56
export const NR = H / NAV; // 40

/** Fine walkability grid (tank clearance baked in) + BFS for AI navigation. */
export class NavGrid {
  readonly walk = new Uint8Array(NC * NR);
  private readonly queue = new Int32Array(NC * NR);

  constructor(walls: Rect[]) {
    for (let r = 0; r < NR; r++) {
      for (let c = 0; c < NC; c++) {
        const x = c * NAV + NAV / 2, y = r * NAV + NAV / 2;
        this.walk[r * NC + c] = circleOverlaps(x, y, TANK_R + 1.5, walls) ? 0 : 1;
      }
    }
  }

  cx(i: number) { return (i % NC) * NAV + NAV / 2; }
  cy(i: number) { return Math.floor(i / NC) * NAV + NAV / 2; }

  cellOf(x: number, y: number): number {
    const c = Math.max(0, Math.min(NC - 1, Math.floor(x / NAV)));
    const r = Math.max(0, Math.min(NR - 1, Math.floor(y / NAV)));
    const i = r * NC + c;
    if (this.walk[i]) return i;
    let best = i, bestD = Infinity;
    for (let rad = 1; rad <= 4; rad++) {
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          const rr = r + dr, cc = c + dc;
          if (rr < 0 || cc < 0 || rr >= NR || cc >= NC) continue;
          const j = rr * NC + cc;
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
