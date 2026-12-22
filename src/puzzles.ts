import { raycast, clearLine, clamp, type Rect } from './physics';
import { BULLET_R } from './config';

type Point = [number, number];
function puzzle(title: string, start: Point, targets: Point[], limit: number, blocks: number[][], answer: number) {
  const walls: Rect[] = [
    [-10,-10,620,10], [-10,400,620,10], [-10,0,10,400], [600,0,10,400], ...blocks
  ].map(([x,y,w,h]) => ({x,y,w,h}));
  return { title, start, targets, limit, walls, answer };
}

export const puzzles = [
  puzzle('The Blind Spot', [94,270], [[506,270]], 1, [[268,172,64,228]], 308),
  puzzle('Around the Corner', [90,80], [[300,330]], 1, [[190,0,42,220],[190,220,290,38]], 145),
  puzzle('Trust the Wall', [80,320], [[300,130]], 2, [[168,124,42,276],[350,0,44,208],[420,290,180,36]], 230),
  puzzle('Impossible Angle', [88,94], [[540,50]], 2, [[176,62,42,268],[380,74,42,268],[272,164,56,72]], 192.5),
  puzzle('Two Birds', [80,310], [[208,130],[476,254]], 2, [[260,108,58,292],[444,0,40,106]], 305.5),
  puzzle('The Long Way Home', [90,318], [[516,320]], 3, [[176,118,40,282],[352,0,44,232],[476,142,124,36]], 233),
  puzzle('Think Outside the Box', [300,200], [[60,290]], 3, [[192,100,216,36],[192,100,36,200],[372,100,36,200],[288,300,120,36],[472,170,40,158]], 138),
];
export type Puzzle = typeof puzzles[number];
export const dayNumber = () => Math.floor(Date.now()/86400000);
export const puzzleIndex = (day: number) => (day + 3) % puzzles.length; // Monday first

export function shoot(p: Puzzle, degrees: number) {
  const a = degrees * Math.PI / 180;
  let dx = Math.cos(a), dy = Math.sin(a);
  let [x,y] = p.start;
  const path: Point[] = [p.start];
  const hits = new Set<Point>();
  let closest = Infinity;
  for (let bounce = 0; bounce <= p.limit; bounce++) {
    const wall = raycast(x,y,dx,dy,BULLET_R,p.walls,1000);
    if (!wall) break;
    let end = 0;
    for (const target of p.targets) {
      if (hits.has(target)) continue;
      const [tx,ty] = target;
      const t = clamp((tx-x)*dx + (ty-y)*dy, 0, wall.t);
      const px = x+t*dx, py = y+t*dy;
      const d = Math.hypot(px-tx,py-ty);
      if (!clearLine(px,py,tx,ty,0,p.walls)) continue;
      if (d <= 23) {
        hits.add(target);
        end = Math.max(end,t);
      } else closest = Math.min(closest,d);
    }
    const won = hits.size === p.targets.length;
    const distance = won ? end : wall.t;
    x += dx*distance;
    y += dy*distance;
    path.push([x,y]);
    if (won) break;
    if (wall.nx) dx *= -1;
    if (wall.ny) dy *= -1;
  }
  const grade = hits.size === p.targets.length ? 3 : hits.size || closest < 40 ? 2 : closest < 84 ? 1 : 0;
  return {path, grade, hits};
}
