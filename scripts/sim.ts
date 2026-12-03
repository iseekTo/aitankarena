// Headless AI-vs-AI batch: `npm run sim -- [rounds] [difficulty] [speed]`
import { BULLET_SPEEDS, DT, ROUND_TIME, type BulletSpeedKey, type Difficulty } from '../src/config';
import { EMPTY_INPUT, Game } from '../src/game';

declare const process: { argv: string[] };
const rounds = Number(process.argv[2] ?? 40);
const difficulty = (process.argv[3] ?? 'normal') as Difficulty;
const speed = (process.argv[4] ?? 'slow') as BulletSpeedKey;

const wins: Record<string, number> = {};
let draws = 0, suicides = 0, kills = 0, totalTime = 0, shots = 0, pickups = 0, absorbs = 0;
const t0 = performance.now();
let worstStep = 0;

for (let r = 0; r < rounds; r++) {
  const g = new Game({ seed: 1000 + r * 7919, playerModel: null, bulletSpeed: BULLET_SPEEDS[speed], difficulty, headless: true });
  g.beginImmediately();
  let steps = 0;
  while (g.phase !== 'over' && steps < (ROUND_TIME + 5) / DT) {
    const s = performance.now();
    g.step(DT, EMPTY_INPUT);
    worstStep = Math.max(worstStep, performance.now() - s);
    for (const e of g.events) {
      if (e.type === 'explode') { if (e.killer === e.tank) suicides++; else kills++; }
      if (e.type === 'fire') shots++;
      if (e.type === 'powerup') pickups++;
      if (e.type === 'absorb') absorbs++;
    }
    g.events.length = 0;
    steps++;
  }
  totalTime += g.elapsed;
  if (g.winner < 0) draws++;
  else { const n = g.tanks[g.winner].model.name; wins[n] = (wins[n] ?? 0) + 1; }
}

const ms = performance.now() - t0;
console.log(`difficulty=${difficulty} bullets=${speed} rounds=${rounds}`);
console.log('wins', wins, 'draws', draws);
console.log(`avg round ${(totalTime / rounds).toFixed(1)}s  kills ${kills}  suicides ${suicides}  shots ${shots}  powerups ${pickups}  absorbed ${absorbs}`);
console.log(`sim cost: ${(ms / (totalTime / DT) * 1000).toFixed(1)}µs/step avg, worst step ${worstStep.toFixed(2)}ms`);
