import { BULLET_R, CELL, COLS, H, LOOP_RATIO, ROWS, W, WALL_T } from './config';
import { raycast, type Rect } from './physics';
import { mulberry32, shuffle, type RNG } from './rng';

export interface Spawn { x: number; y: number; angle: number }
export interface Maze { seed: number; walls: Rect[]; spawns: Spawn[] }

function carve(rng: RNG) {
  // v[r][c]: wall between (r,c) and (r,c+1); h[r][c]: wall between (r,c) and (r+1,c)
  const v = Array.from({ length: ROWS }, () => Array<boolean>(COLS - 1).fill(true));
  const h = Array.from({ length: ROWS - 1 }, () => Array<boolean>(COLS).fill(true));
  const seen = Array.from({ length: ROWS }, () => Array<boolean>(COLS).fill(false));
  const stack: [number, number][] = [[Math.floor(rng() * ROWS), Math.floor(rng() * COLS)]];
  seen[stack[0][0]][stack[0][1]] = true;
  while (stack.length) {
    const [r, c] = stack[stack.length - 1];
    const nb: [number, number][] = [];
    if (r > 0 && !seen[r - 1][c]) nb.push([r - 1, c]);
    if (r < ROWS - 1 && !seen[r + 1][c]) nb.push([r + 1, c]);
    if (c > 0 && !seen[r][c - 1]) nb.push([r, c - 1]);
    if (c < COLS - 1 && !seen[r][c + 1]) nb.push([r, c + 1]);
    if (!nb.length) { stack.pop(); continue; }
    const [nr, nc] = nb[Math.floor(rng() * nb.length)];
    if (nr !== r) h[Math.min(r, nr)][c] = false;
    else v[r][Math.min(c, nc)] = false;
    seen[nr][nc] = true;
    stack.push([nr, nc]);
  }
  // Open ~34% of the remaining inner walls to create loops & bank-shot lanes.
  const remaining: (() => void)[] = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS - 1; c++) if (v[r][c]) remaining.push(() => (v[r][c] = false));
  for (let r = 0; r < ROWS - 1; r++) for (let c = 0; c < COLS; c++) if (h[r][c]) remaining.push(() => (h[r][c] = false));
  shuffle(remaining, rng);
  const n = Math.round(remaining.length * LOOP_RATIO);
  for (let i = 0; i < n; i++) remaining[i]();
  return { v, h };
}

function toRects(v: boolean[][], h: boolean[][]): Rect[] {
  const T = WALL_T, ht = T / 2;
  const rects: Rect[] = [
    { x: 0, y: 0, w: W, h: T },
    { x: 0, y: H - T, w: W, h: T },
    { x: 0, y: 0, w: T, h: H },
    { x: W - T, y: 0, w: T, h: H },
  ];
  // vertical inner walls, merged along rows
  for (let c = 0; c < COLS - 1; c++) {
    let r = 0;
    while (r < ROWS) {
      if (!v[r][c]) { r++; continue; }
      const r0 = r;
      while (r < ROWS && v[r][c]) r++;
      const x = (c + 1) * CELL;
      rects.push({ x: x - ht, y: r0 * CELL - ht, w: T, h: (r - r0) * CELL + T });
    }
  }
  // horizontal inner walls, merged along columns
  for (let r = 0; r < ROWS - 1; r++) {
    let c = 0;
    while (c < COLS) {
      if (!h[r][c]) { c++; continue; }
      const c0 = c;
      while (c < COLS && h[r][c]) c++;
      const y = (r + 1) * CELL;
      rects.push({ x: c0 * CELL - ht, y: y - ht, w: (c - c0) * CELL + T, h: T });
    }
  }
  return rects;
}

function los(a: Spawn, b: Spawn, walls: Rect[]): boolean {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
  return raycast(a.x, a.y, dx / d, dy / d, BULLET_R, walls, d) === null;
}

// Spawn zones on the 7×5 grid: four corner quadrants + the middle row (5 tanks).
// The dead-centre cell is skipped so the countdown digits never hide a tank.
const zone = (c0: number, c1: number, r0: number, r1: number) => {
  const cells: [number, number][] = [];
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) cells.push([c, r]);
  return cells;
};
const ZONES: [number, number][][] = [
  zone(0, 2, 0, 1), zone(4, 6, 0, 1), zone(0, 2, 3, 4), zone(4, 6, 3, 4),
  [[1, 2], [2, 2], [4, 2], [5, 2]],
];
const MIN_SPAWN_DIST = 200;

function pickSpawns(rng: RNG, walls: Rect[]): { spawns: Spawn[]; bad: number } {
  let best: Spawn[] = [];
  let bestBad = Infinity;
  for (let attempt = 0; attempt < 60 && bestBad > 0; attempt++) {
    const s: Spawn[] = ZONES.map((cells) => {
      const [c, r] = cells[Math.floor(rng() * cells.length)];
      const x = c * CELL + CELL / 2, y = r * CELL + CELL / 2;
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

export function generateMaze(seed: number): Maze {
  let attemptSeed = seed;
  let fallback: Maze | null = null;
  for (let tries = 0; tries < 10; tries++) {
    const rng = mulberry32(attemptSeed);
    const { v, h } = carve(rng);
    const walls = toRects(v, h);
    const { spawns, bad } = pickSpawns(rng, walls);
    const maze = { seed, walls, spawns };
    if (bad === 0) return maze;
    fallback ??= maze;
    attemptSeed = (attemptSeed * 31 + 17) >>> 0;
  }
  return fallback!;
}
