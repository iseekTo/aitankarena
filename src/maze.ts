import { BULLET_R, LANDSCAPE, LOOP_RATIO, WALL_T, type World } from './config';
import { raycast, type Rect } from './physics';
import { mulberry32, shuffle, type RNG } from './rng';

export interface Spawn { x: number; y: number; angle: number }
export interface Maze { seed: number; world: World; walls: Rect[]; spawns: Spawn[] }

function carve(rng: RNG, world: World) {
  const { cols, rows } = world;
  // v[r][c]: wall between (r,c) and (r,c+1); h[r][c]: wall between (r,c) and (r+1,c)
  const v = Array.from({ length: rows }, () => Array<boolean>(cols - 1).fill(true));
  const h = Array.from({ length: rows - 1 }, () => Array<boolean>(cols).fill(true));
  const seen = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
  const stack: [number, number][] = [[Math.floor(rng() * rows), Math.floor(rng() * cols)]];
  seen[stack[0][0]][stack[0][1]] = true;
  while (stack.length) {
    const [r, c] = stack[stack.length - 1];
    const nb: [number, number][] = [];
    if (r > 0 && !seen[r - 1][c]) nb.push([r - 1, c]);
    if (r < rows - 1 && !seen[r + 1][c]) nb.push([r + 1, c]);
    if (c > 0 && !seen[r][c - 1]) nb.push([r, c - 1]);
    if (c < cols - 1 && !seen[r][c + 1]) nb.push([r, c + 1]);
    if (!nb.length) { stack.pop(); continue; }
    const [nr, nc] = nb[Math.floor(rng() * nb.length)];
    if (nr !== r) h[Math.min(r, nr)][c] = false;
    else v[r][Math.min(c, nc)] = false;
    seen[nr][nc] = true;
    stack.push([nr, nc]);
  }
  // Open ~34% of the remaining inner walls to create loops & bank-shot lanes.
  const remaining: (() => void)[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols - 1; c++) if (v[r][c]) remaining.push(() => (v[r][c] = false));
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols; c++) if (h[r][c]) remaining.push(() => (h[r][c] = false));
  shuffle(remaining, rng);
  const n = Math.round(remaining.length * LOOP_RATIO);
  for (let i = 0; i < n; i++) remaining[i]();
  return { v, h };
}

function toRects(v: boolean[][], h: boolean[][], world: World): Rect[] {
  const { cols, rows, cell, w: W, h: H } = world;
  const T = WALL_T, ht = T / 2;
  const rects: Rect[] = [
    { x: 0, y: 0, w: W, h: T },
    { x: 0, y: H - T, w: W, h: T },
    { x: 0, y: 0, w: T, h: H },
    { x: W - T, y: 0, w: T, h: H },
  ];
  // vertical inner walls, merged along rows
  for (let c = 0; c < cols - 1; c++) {
    let r = 0;
    while (r < rows) {
      if (!v[r][c]) { r++; continue; }
      const r0 = r;
      while (r < rows && v[r][c]) r++;
      const x = (c + 1) * cell;
      rects.push({ x: x - ht, y: r0 * cell - ht, w: T, h: (r - r0) * cell + T });
    }
  }
  // horizontal inner walls, merged along columns
  for (let r = 0; r < rows - 1; r++) {
    let c = 0;
    while (c < cols) {
      if (!h[r][c]) { c++; continue; }
      const c0 = c;
      while (c < cols && h[r][c]) c++;
      const y = (r + 1) * cell;
      rects.push({ x: c0 * cell - ht, y: y - ht, w: (c - c0) * cell + T, h: T });
    }
  }
  return rects;
}

function los(a: Spawn, b: Spawn, walls: Rect[]): boolean {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
  return raycast(a.x, a.y, dx / d, dy / d, BULLET_R, walls, d) === null;
}

/**
 * Spawn zones: four corner quadrants + the middle line (5 tanks). The dead-centre
 * cell is skipped so the countdown digits never hide a tank.
 * Landscape 7×5 and portrait 5×7 both end up with exactly four cells there.
 */
const MIDDLE_COLS: Record<number, number[]> = { 7: [1, 2, 4, 5], 5: [0, 1, 3, 4] };

function spawnZones(world: World): [number, number][][] {
  const { cols, rows } = world;
  const hc = Math.floor(cols / 2), hr = Math.floor(rows / 2);
  const box = (c0: number, c1: number, r0: number, r1: number) => {
    const cells: [number, number][] = [];
    for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) cells.push([c, r]);
    return cells;
  };
  const L: [number, number] = [0, hc - 1], R: [number, number] = [cols - hc, cols - 1];
  const T: [number, number] = [0, hr - 1], B: [number, number] = [rows - hr, rows - 1];
  const mid = MIDDLE_COLS[cols] ?? [hc];
  return [box(L[0], L[1], T[0], T[1]), box(R[0], R[1], T[0], T[1]), box(L[0], L[1], B[0], B[1]), box(R[0], R[1], B[0], B[1]), mid.map((c) => [c, hr])];
}
const MIN_SPAWN_DIST = 200;

function pickSpawns(rng: RNG, walls: Rect[], world: World): { spawns: Spawn[]; bad: number } {
  const { cell, w: W, h: H } = world;
  const zones = spawnZones(world);
  let best: Spawn[] = [];
  let bestBad = Infinity;
  for (let attempt = 0; attempt < 60 && bestBad > 0; attempt++) {
    const s: Spawn[] = zones.map((cells) => {
      const [c, r] = cells[Math.floor(rng() * cells.length)];
      const x = c * cell + cell / 2, y = r * cell + cell / 2;
      return { x, y, angle: Math.atan2(H / 2 - y, W / 2 - x) + (rng() - 0.5) * 0.4 };
    });
    let bad = 0;
    for (let i = 0; i < s.length; i++) {
      for (let j = i + 1; j < s.length; j++) {
        if (los(s[i], s[j], walls)) bad++;
        if (Math.hypot(s[i].x - s[j].x, s[i].y - s[j].y) < MIN_SPAWN_DIST) bad += 2;
      }
    }
    if (bad < bestBad) { bestBad = bad; best = s; }
  }
  return { spawns: best, bad: bestBad };
}

export function generateMaze(seed: number, world: World = LANDSCAPE): Maze {
  let attemptSeed = seed;
  let fallback: Maze | null = null;
  for (let tries = 0; tries < 10; tries++) {
    const rng = mulberry32(attemptSeed);
    const { v, h } = carve(rng, world);
    const walls = toRects(v, h, world);
    const { spawns, bad } = pickSpawns(rng, walls, world);
    const maze = { seed, world, walls, spawns };
    if (bad === 0) return maze;
    fallback ??= maze;
    attemptSeed = (attemptSeed * 31 + 17) >>> 0;
  }
  return fallback!;
}
