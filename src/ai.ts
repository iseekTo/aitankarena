import {
  BULLET_R, MODELS, MUZZLE_DIST, TANK_HIT_R, TANK_R, TANK_REVERSE_SPEED,
  TANK_SPEED, TURN_RATE, type Difficulty, type ModelId,
} from './config';
import type { Game, Tank } from './game';
import { NAV } from './nav';
import {
  angDiff, clamp, clearLine, firstContact, pushOut, samplePath, tracePath, wallsNear, type Rect, type Seg,
} from './physics';
import { gauss, mulberry32, type RNG } from './rng';

export interface TankInput {
  mode: 'direct' | 'classic';
  throttle: number; // classic: -1..1
  turn: number; // classic: -1..1
  mx: number; // direct: move vector
  my: number;
  fire: boolean;
}

/** A sampled future bullet trajectory (real bullet, or a "virtual" enemy aim line). */
export interface Threat {
  id: number;
  owner: number;
  xs: Float32Array;
  ys: Float32Array;
  n: number; // valid samples
  bounceK: number; // samples after this are past the next ricochet
  sinceEvent: number; // s since fired / last ricochet
  startK: number; // first valid sample (virtual shots start after the enemy could fire)
  age: number;
  stepPx: number;
  virtual: boolean;
}

export const TS = 1 / 30; // prediction sample step
export const THREAT_K = 40; // samples (~1.33 s)

interface Personality {
  range: [number, number]; // preferred distance to target
  losWeight: number; // likes (or avoids) direct line of sight to target
  exposureWeight: number; // dislikes being visible to other enemies
  travelWeight: number;
  jitter: number;
  fireTol: number; // trigger hit-radius multiplier (wide = trigger happy)
  fireGap: number; // extra pause between shots
  virtualWeight: number; // fear of enemy aim lines
  goalInterval: number;
  engageCost: number; // max shot cost (s) worth stopping to aim for
  moveWhileAim: boolean;
  bankBias: number; // + avoids bank shots, - prefers them
  threatRadius: number; // when to start evasive planning
  clearW: number; // how much spare clearance is valued while dodging
  foresight: boolean; // reads ricochet paths before they happen
  reactionMul: number; // < 1 = faster reflexes
  aimMul: number; // < 1 = less aim error
  horizonBonus: number; // extra dodge look-ahead samples
}

// Every bot is tuned to hunt: short preferred ranges, likes line of sight, quick trigger.
const PERSONALITIES: Record<ModelId, Personality> = {
  gpt: {
    range: [110, 230], losWeight: 40, exposureWeight: 22, travelWeight: 0.14, jitter: 25,
    fireTol: 1.05, fireGap: 0.08, virtualWeight: 0.5, goalInterval: 0.9, engageCost: 1.35,
    moveWhileAim: false, bankBias: 0.1, threatRadius: 90, clearW: 2.3, foresight: false,
    reactionMul: 1, aimMul: 1, horizonBonus: 0,
  },
  claude: {
    // the elite: reads ricochets, faster reflexes, steadier aim, deeper dodge planning
    range: [130, 260], losWeight: 18, exposureWeight: 40, travelWeight: 0.16, jitter: 18,
    fireTol: 0.95, fireGap: 0.12, virtualWeight: 0.9, goalInterval: 1.0, engageCost: 1.5,
    moveWhileAim: false, bankBias: -0.2, threatRadius: 115, clearW: 3.2, foresight: true,
    reactionMul: 0.82, aimMul: 0.6, horizonBonus: 6,
  },
  deepseek: {
    range: [50, 140], losWeight: 55, exposureWeight: 10, travelWeight: 0.08, jitter: 30,
    fireTol: 1.4, fireGap: 0, virtualWeight: 0.35, goalInterval: 0.6, engageCost: 1.2,
    moveWhileAim: false, bankBias: 0.25, threatRadius: 90, clearW: 2.1, foresight: false,
    reactionMul: 1, aimMul: 1, horizonBonus: 0,
  },
  gemini: {
    range: [170, 300], losWeight: 35, exposureWeight: 26, travelWeight: 0.1, jitter: 45,
    fireTol: 1.1, fireGap: 0.1, virtualWeight: 0.7, goalInterval: 0.65, engageCost: 1.1,
    moveWhileAim: true, bankBias: 0.15, threatRadius: 95, clearW: 2.5, foresight: false,
    reactionMul: 1, aimMul: 1, horizonBonus: 0,
  },
  grok: {
    // maverick: erratic routes, loves risky bank shots, keeps moving while aiming
    range: [100, 230], losWeight: 30, exposureWeight: 18, travelWeight: 0.08, jitter: 70,
    fireTol: 1.15, fireGap: 0.05, virtualWeight: 0.6, goalInterval: 0.55, engageCost: 1.3,
    moveWhileAim: true, bankBias: -0.2, threatRadius: 100, clearW: 2.6, foresight: false,
    reactionMul: 1, aimMul: 1, horizonBonus: 0,
  },
};

interface DiffParams {
  reaction: number; // s before a new enemy bullet (or ricochet) is noticed
  lapse: number; // random extra attention delay per bullet
  horizon: number; // evasion look-ahead samples
  twoPhase: boolean; // plan two-step manoeuvres
  trigger: number; // s on target before pulling the trigger
  noise: number; // px of aim error on perceived target position
  shotEvery: number; // frames between full shot-angle scans
  virtualScale: number;
}

const DIFFICULTY: Record<Difficulty, DiffParams> = {
  easy: { reaction: 0.28, lapse: 0.42, horizon: 20, twoPhase: false, trigger: 0.2, noise: 12, shotEvery: 10, virtualScale: 0 },
  normal: { reaction: 0.17, lapse: 0.26, horizon: 30, twoPhase: true, trigger: 0.06, noise: 5, shotEvery: 5, virtualScale: 0.7 },
  hard: { reaction: 0.1, lapse: 0.15, horizon: 32, twoPhase: true, trigger: 0.02, noise: 2, shotEvery: 4, virtualScale: 1 },
};

// (throttle, turn)
const ACTIONS: [number, number][] = [
  [1, 0], [1, -1], [1, 1], [0, 0], [0, -1], [0, 1], [-1, 0], [-1, -1], [-1, 1],
];

const SHOT_N = 120;
const LEAD = 0.8;
const HIT_R = TANK_HIT_R + BULLET_R;

interface Shot { angle: number; target: number; cost: number }
interface ShotEval { target: number; t: number; safe: boolean; bounced: boolean }
interface Rollout { x: number; y: number; ang: number; minClear: number; virt: number; hitK: number }

/** Can this bot see and kill `e`? (stealth hides, berserk is immune) */
const targetable = (e: Tank) => e.alive && !e.stealth && !e.berserk;

export class Brain {
  private readonly p: Personality;
  private readonly d: DiffParams;
  private readonly rng: RNG;
  targetId = -1;
  private path: number[] = [];
  private pathIdx = 0;
  private goalTimer = 0;
  private shot: Shot | null = null;
  private readonly noiseX = new Float32Array(MODELS.length);
  private readonly noiseY = new Float32Array(MODELS.length);
  private noiseTimer = 0;
  private alignedT = 0;
  private fireGapT = 0;
  private lastAction = -1;
  private stuckT = 0;
  private stuckX = 0;
  private stuckY = 0;
  private intent = 0;
  private unstickT = 0;
  private unstickTurn = 1;
  private steerX = 0;
  private steerY = 0;
  private hasSteer = false;
  private tick: number;
  private seekingPickup = false;
  private lastPickups = 0;
  private readonly foresight: boolean;
  private readonly lims: number[] = [];
  private readonly dist: Int32Array;
  private readonly segs: Seg[] = [];
  private readonly near: Rect[] = [];
  private readonly vThreats: Threat[];
  private readonly hits = new Int8Array(SHOT_N);
  private readonly times = new Float32Array(SHOT_N);
  private readonly banks = new Uint8Array(SHOT_N);
  private readonly pos = { x: 0, y: 0 };
  private readonly ro: Rollout = { x: 0, y: 0, ang: 0, minClear: 0, virt: 0, hitK: -1 };

  constructor(private readonly g: Game, private readonly t: Tank, difficulty: Difficulty, seed: number) {
    this.p = PERSONALITIES[t.model.id];
    const base = DIFFICULTY[difficulty];
    // Scale bot responsiveness and precision without changing player controls or physics.
    const strength = t.model.id === 'gpt' ? 1.2 : t.model.id === 'claude' ? 0.8 : 1;
    this.d = {
      ...base,
      reaction: base.reaction * this.p.reactionMul / strength,
      lapse: base.lapse * this.p.reactionMul / strength,
      noise: base.noise * this.p.aimMul / strength,
      trigger: base.trigger * this.p.aimMul / strength,
      horizon: Math.min(THREAT_K, base.horizon + this.p.horizonBonus),
    };
    this.rng = mulberry32(seed);
    this.dist = new Int32Array(g.nav.nc * g.nav.nr);
    this.tick = Math.floor(this.rng() * 12);
    this.vThreats = MODELS.map(() => ({
      id: -1, owner: -1, xs: new Float32Array(THREAT_K + 1), ys: new Float32Array(THREAT_K + 1),
      n: 0, bounceK: THREAT_K + 1, sinceEvent: 99, startK: 0, age: 99, stepPx: 0, virtual: true,
    }));
    this.foresight = this.p.foresight;
  }

  update(dt: number): TankInput {
    const t = this.t;
    this.tick++;

    this.noiseTimer -= dt;
    if (this.noiseTimer <= 0) {
      for (let i = 0; i < MODELS.length; i++) {
        this.noiseX[i] = gauss(this.rng) * this.d.noise;
        this.noiseY[i] = gauss(this.rng) * this.d.noise;
      }
      this.noiseTimer = 0.3 + this.rng() * 0.3;
    }

    this.goalTimer -= dt;
    if (this.g.pickups.length !== this.lastPickups) { // a crate appeared or was taken → rethink now
      this.lastPickups = this.g.pickups.length;
      this.goalTimer = 0;
    }
    const target = this.g.tanks[this.targetId];
    if (this.goalTimer <= 0 || !target || !targetable(target)
      || (this.pathIdx >= this.path.length && this.goalTimer < this.p.goalInterval * 0.4)) {
      this.chooseGoal();
    }
    if (this.tick % this.d.shotEvery === 0) this.shot = this.planShot();
    if (this.tick % 3 === 0) this.updateSteer();

    let [th, tu] = this.navAction();
    if (this.unstickT > 0) {
      this.unstickT -= dt;
      th = -1; tu = this.unstickTurn;
    }

    const threats = this.gatherThreats();
    if (threats.danger) [th, tu] = this.evade(threats.list, th, tu);

    // stuck detection
    this.intent += Math.abs(th) * dt;
    this.stuckT += dt;
    if (this.stuckT > 0.9) {
      if (this.intent > 0.5 && Math.hypot(t.x - this.stuckX, t.y - this.stuckY) < 6 && this.unstickT <= 0) {
        this.unstickT = 0.35;
        this.unstickTurn = this.rng() < 0.5 ? -1 : 1;
        this.goalTimer = 0;
      }
      this.stuckT = 0; this.intent = 0; this.stuckX = t.x; this.stuckY = t.y;
    }

    const fire = this.wantFire(dt);
    return { mode: 'classic', throttle: th, turn: tu, mx: 0, my: 0, fire };
  }

  // ───────────────────────── Navigation ─────────────────────────
  private chooseGoal() {
    const g = this.g, t = this.t, nav = g.nav, p = this.p;
    this.goalTimer = p.goalInterval * (0.7 + 0.6 * this.rng());
    const start = nav.cellOf(t.x, t.y);
    nav.bfs(start, this.dist);
    const dist = this.dist;
    const enemies = g.tanks.filter((e) => e !== t && targetable(e));
    const visible = g.tanks.filter((e) => e !== t && e.alive && !e.stealth);
    if (!enemies.length) {
      // nobody to hunt right now: grab a power-up or keep moving unpredictably
      let best = -1, bestD = Infinity;
      for (const pu of g.pickups) {
        const c = nav.cellOf(pu.x, pu.y);
        if (dist[c] >= 0 && dist[c] < bestD) { bestD = dist[c]; best = c; }
      }
      if (best < 0) for (let i = 0; i < 6 && best < 0; i++) {
        const c = Math.floor(this.rng() * g.nav.nc * g.nav.nr);
        if (nav.walk[c] && dist[c] >= 0) best = c;
      }
      this.path = best >= 0 ? nav.path(dist, best) : [];
      this.pathIdx = 0;
      this.goalTimer = Math.min(this.goalTimer, 0.6);
      return;
    }

    // Target: nearest by path, sticky. No special treatment for the human player.
    let tgt = enemies[0], bestS = Infinity;
    for (const e of enemies) {
      const c = nav.cellOf(e.x, e.y);
      let s = dist[c] >= 0 ? dist[c] * NAV : 2000;
      if (e.id === this.targetId) s *= 0.75;
      s += this.rng() * 40;
      if (s < bestS) { bestS = s; tgt = e; }
    }
    this.targetId = tgt.id;

    // Late in the round everyone gets pushier so rounds resolve.
    const late = t.berserk ? 1 : clamp((g.elapsed - 25) / 35, 0, 1); // berserk = all-in
    const lo = p.range[0] * (1 - 0.55 * late), hi = p.range[1] * (1 - 0.5 * late);
    const losW = p.losWeight + 35 * late;
    const expW = t.berserk ? 0 : p.exposureWeight;
    const walls = g.walls;

    let bestC = start, bestScore = -Infinity;
    const consider = (c: number) => {
      if (dist[c] < 0) return;
      const cx = nav.cx(c), cy = nav.cy(c);
      const dT = Math.hypot(cx - tgt.x, cy - tgt.y);
      const rp = dT < lo ? (lo - dT) * 1.3 : dT > hi ? (dT - hi) * 0.8 : 0;
      const los = clearLine(cx, cy, tgt.x, tgt.y, BULLET_R, walls);
      let exp = 0;
      for (const e of visible) {
        if (e === tgt) continue;
        if (Math.hypot(cx - e.x, cy - e.y) < 480 && clearLine(cx, cy, e.x, e.y, BULLET_R, walls)) exp++;
      }
      let bonus = 0;
      // power-ups are top priority: big bonus that also cancels most of the travel cost
      for (const pu of g.pickups) if (Math.hypot(cx - pu.x, cy - pu.y) < 16) bonus += 420 + dist[c] * NAV * p.travelWeight * 0.8;
      const score = -rp + (los ? losW : 0) - exp * expW - dist[c] * NAV * p.travelWeight + this.rng() * p.jitter + bonus;
      if (score > bestScore) { bestScore = score; bestC = c; }
    };
    consider(start);
    consider(nav.cellOf(tgt.x, tgt.y));
    for (const pu of g.pickups) consider(nav.cellOf(pu.x, pu.y));
    for (let i = 0; i < 40; i++) {
      for (let tries = 0; tries < 5; tries++) {
        const c = Math.floor(this.rng() * g.nav.nc * g.nav.nr);
        if (nav.walk[c] && dist[c] >= 0) { consider(c); break; }
      }
    }
    this.path = nav.path(dist, bestC);
    this.pathIdx = 0;
    this.seekingPickup = g.pickups.some((pu) => Math.hypot(nav.cx(bestC) - pu.x, nav.cy(bestC) - pu.y) < 16);
    this.updateSteer();
  }

  private updateSteer() {
    const t = this.t, nav = this.g.nav, path = this.path;
    while (this.pathIdx < path.length && Math.hypot(nav.cx(path[this.pathIdx]) - t.x, nav.cy(path[this.pathIdx]) - t.y) < 16) this.pathIdx++;
    if (this.pathIdx >= path.length) { this.hasSteer = false; return; }
    let j = Math.min(path.length - 1, this.pathIdx + 10);
    for (; j > this.pathIdx; j--) {
      if (clearLine(t.x, t.y, nav.cx(path[j]), nav.cy(path[j]), TANK_R - 1, this.g.walls)) break;
    }
    this.steerX = nav.cx(path[j]);
    this.steerY = nav.cy(path[j]);
    this.hasSteer = true;
  }

  private steer(angle: number, allowReverse: boolean): [number, number] {
    let diff = angDiff(angle, this.t.angle), dir = 1;
    if (allowReverse && Math.abs(diff) > 2.2) { diff = angDiff(angle + Math.PI, this.t.angle); dir = -1; }
    const ad = Math.abs(diff);
    return [dir * (ad < 0.35 ? 1 : ad < 0.9 ? 0.45 : 0), clamp(diff * 4, -1, 1)];
  }

  private navAction(): [number, number] {
    const t = this.t, shot = this.shot;
    // while racing to a power-up, only stop for a near-certain quick shot
    const engage = this.seekingPickup && this.hasSteer ? Math.min(0.45, this.p.engageCost) : this.p.engageCost;
    if (shot && shot.cost < engage) {
      const tu = clamp(angDiff(shot.angle, t.angle) * 6, -1, 1);
      let th = 0;
      if (this.p.moveWhileAim && this.hasSteer) {
        const sa = Math.atan2(this.steerY - t.y, this.steerX - t.x);
        if (Math.abs(angDiff(sa, t.angle)) < 0.6) th = 0.7;
        else if (Math.abs(angDiff(sa + Math.PI, t.angle)) < 0.6) th = -0.6;
      }
      return [th, tu];
    }
    if (this.hasSteer) return this.steer(Math.atan2(this.steerY - t.y, this.steerX - t.x), true);
    const tgt = this.g.tanks[this.targetId];
    if (tgt && targetable(tgt)) return [0, clamp(angDiff(Math.atan2(tgt.y - t.y, tgt.x - t.x), t.angle) * 4, -1, 1)];
    return [0, 0];
  }

  // ───────────────────────── Shooting ─────────────────────────
  private evalShot(segs: Seg[], tol: number): ShotEval {
    const g = this.g, self = this.t;
    let bestT = Infinity, target = -1, bounced = false;
    for (let si = 0; si < segs.length; si++) {
      const s = segs[si];
      const sdx = s.dx * s.speed, sdy = s.dy * s.speed;
      for (const e of g.tanks) {
        if (e === self || !targetable(e)) continue; // own bullets can't hurt us
        const px = e.x + this.noiseX[e.id], py = e.y + this.noiseY[e.id];
        const vx = e.vx * LEAD, vy = e.vy * LEAD;
        const tc = firstContact(s.ax - sdx * s.t0 - px, s.ay - sdy * s.t0 - py, sdx - vx, sdy - vy, s.t0, s.t1, HIT_R * tol);
        if (tc >= 0 && tc < bestT) { bestT = tc; target = e.id; bounced = si > 0; }
      }
    }
    return { target, t: bestT, safe: true, bounced };
  }

  private planShot(): Shot | null {
    const g = this.g, t = this.t, p = this.p;
    const step = (Math.PI * 2) / SHOT_N;
    let any = false;
    for (let i = 0; i < SHOT_N; i++) {
      const a = i * step;
      if (g.muzzleBlocked(t, a)) { this.hits[i] = -1; continue; }
      const dx = Math.cos(a), dy = Math.sin(a);
      tracePath(t.x + dx * MUZZLE_DIST, t.y + dy * MUZZLE_DIST, dx, dy, g.bulletSpeedOf(t), 0, 2.4, g.bulletWalls(t), this.segs);
      const ev = this.evalShot(this.segs, 0.8);
      this.hits[i] = ev.safe && ev.target >= 0 ? ev.target : -1;
      this.times[i] = ev.t;
      this.banks[i] = ev.bounced ? 1 : 0;
      if (this.hits[i] >= 0) any = true;
    }
    if (!any) return null;
    // group consecutive angles hitting the same tank into windows; aim at window centres
    let s0 = 0;
    while (s0 < SHOT_N && this.hits[s0] === this.hits[(s0 - 1 + SHOT_N) % SHOT_N]) s0++;
    if (s0 >= SHOT_N) s0 = 0;
    let best: Shot | null = null;
    let i = 0;
    while (i < SHOT_N) {
      const start = (s0 + i) % SHOT_N, id = this.hits[start];
      let len = 0, tmin = Infinity, bank = 0;
      while (i < SHOT_N && this.hits[(s0 + i) % SHOT_N] === id) {
        const k = (s0 + i) % SHOT_N;
        tmin = Math.min(tmin, this.times[k]);
        bank += this.banks[k];
        len++; i++;
      }
      if (id < 0) continue;
      const angle = (start + (len - 1) / 2) * step;
      const cost = Math.abs(angDiff(angle, t.angle)) / TURN_RATE + tmin * 0.35
        + (bank * 2 > len ? p.bankBias : 0) + (id === this.targetId ? -0.12 : 0) - Math.min(len, 6) * 0.02;
      if (!best || cost < best.cost) best = { angle, target: id, cost };
    }
    return best;
  }

  private wantFire(dt: number): boolean {
    const g = this.g, t = this.t;
    this.fireGapT -= dt;
    if (!g.canFire(t) || this.fireGapT > 0 || g.muzzleBlocked(t)) { this.alignedT = 0; return false; }
    const dx = Math.cos(t.angle), dy = Math.sin(t.angle);
    tracePath(t.x + dx * MUZZLE_DIST, t.y + dy * MUZZLE_DIST, dx, dy, g.bulletSpeedOf(t), 0, 3, g.bulletWalls(t), this.segs);
    const ev = this.evalShot(this.segs, this.p.fireTol);
    if (ev.target >= 0) {
      this.alignedT += dt;
      if (this.alignedT >= this.d.trigger) {
        this.alignedT = 0;
        this.fireGapT = this.p.fireGap;
        return true;
      }
      return false;
    }
    this.alignedT = 0;
    return false;
  }

  // ───────────────────────── Evasion ─────────────────────────
  private minDist(th: Threat, x: number, y: number, lim: number): number {
    let m = Infinity;
    const k0 = th.startK;
    for (let k = k0; k < lim; k++) {
      const dx = th.xs[k] - x, dy = th.ys[k] - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < m) m = d2;
    }
    return Math.sqrt(m);
  }

  private gatherThreats(): { list: Threat[]; danger: boolean } {
    const g = this.g, t = this.t, p = this.p;
    const list: Threat[] = [];
    const lims = this.lims;
    lims.length = 0;
    let danger = false;
    if (t.berserk) return { list, danger: false }; // invincible: no need to dodge
    for (const th of g.threats) {
      if (th.owner === t.id) continue; // own bullets are harmless
      let lim = th.n;
      {
        // Perception: reaction + per-bullet attention lapse, slower for shots from behind.
        const h = Math.sin(th.id * 12.9898 + t.id * 78.233) * 43758.5453;
        let delay = this.d.reaction + (h - Math.floor(h)) * this.d.lapse;
        const bx = th.xs[0] - t.x, by = th.ys[0] - t.y;
        if (Math.abs(angDiff(Math.atan2(by, bx), t.angle)) > 1.9) delay += 0.12;
        if (th.sinceEvent < delay) continue; // not noticed yet
        if (!this.foresight) lim = th.bounceK; // can't read the ricochet before it happens
      }
      const m = this.minDist(th, t.x, t.y, lim);
      if (m < 170) {
        list.push(th);
        lims.push(lim);
        if (m < p.threatRadius) danger = true;
      }
    }
    if (p.virtualWeight * this.d.virtualScale > 0) {
      for (const e of g.tanks) {
        if (!e.alive || e === t || e.stealth || e.cooldown > 0.3) continue; // can't read an invisible tank's aim
        if (g.muzzleBlocked(e)) continue;
        const vt = this.vThreats[e.id];
        const dx = Math.cos(e.angle), dy = Math.sin(e.angle);
        tracePath(e.x + dx * MUZZLE_DIST, e.y + dy * MUZZLE_DIST, dx, dy, g.bulletSpeedOf(e), 0, THREAT_K * TS, g.bulletWalls(e), this.segs);
        const n = samplePath(this.segs, TS, THREAT_K, vt.xs, vt.ys);
        const delay = Math.ceil(e.cooldown / TS) + 2;
        for (let k = Math.min(THREAT_K, n - 1 + delay); k >= delay; k--) { vt.xs[k] = vt.xs[k - delay]; vt.ys[k] = vt.ys[k - delay]; }
        vt.n = Math.min(THREAT_K + 1, n + delay);
        vt.startK = delay;
        vt.owner = e.id;
        vt.stepPx = g.bulletSpeedOf(e) * TS;
        const m = this.minDist(vt, t.x, t.y, vt.n);
        if (m < 60) {
          list.push(vt);
          lims.push(vt.n);
          if (m < 24) danger = true;
        }
      }
    }
    return { list, danger };
  }

  private rollout(k0: number, k1: number, th: number, tu: number, list: Threat[], walls: Rect[]) {
    const ro = this.ro, pos = this.pos, selfId = this.t.id;
    const sp = th >= 0 ? th * TANK_SPEED : th * TANK_REVERSE_SPEED;
    for (let k = k0; k <= k1; k++) {
      ro.ang += tu * TURN_RATE * TS;
      pos.x = ro.x + Math.cos(ro.ang) * sp * TS;
      pos.y = ro.y + Math.sin(ro.ang) * sp * TS;
      pushOut(pos, TANK_R, walls);
      ro.x = pos.x; ro.y = pos.y;
      for (let j = 0; j < list.length; j++) {
        const thr = list[j];
        if (k >= this.lims[j] || k < thr.startK) continue;
        const dx = thr.xs[k] - ro.x, dy = thr.ys[k] - ro.y;
        const clear = Math.sqrt(dx * dx + dy * dy) - HIT_R;
        if (thr.virtual) {
          if (clear < 5) ro.virt += 1.5 / THREAT_K;
          continue;
        }
        if (clear < 2 + thr.stepPx * 0.5) { ro.hitK = k; return; }
        if (clear < ro.minClear) ro.minClear = clear;
      }
    }
  }

  private evade(list: Threat[], navTh: number, navTu: number): [number, number] {
    const t = this.t, p = this.p, d = this.d;
    const K = d.horizon, S = 6;
    const walls = wallsNear(t.x, t.y, 170, this.g.walls, this.near);
    const cands = [...ACTIONS, [navTh, navTu] as [number, number]];
    const ro = this.ro;
    let best = -Infinity, bestI = 9;
    for (let ai = 0; ai < cands.length; ai++) {
      ro.x = t.x; ro.y = t.y; ro.ang = t.angle; ro.minClear = 45; ro.virt = 0; ro.hitK = -1;
      this.rollout(1, S, cands[ai][0], cands[ai][1], list, walls);
      let aiBest: number;
      if (ro.hitK >= 0) {
        aiBest = -1e6 + ro.hitK * 1000;
      } else {
        const sx = ro.x, sy = ro.y, sa = ro.ang, sc = ro.minClear, sv = ro.virt;
        const seconds = d.twoPhase && ai < 9 ? ACTIONS.length : 1;
        aiBest = -Infinity;
        for (let bi = 0; bi < seconds; bi++) {
          const [th2, tu2] = seconds === 1 ? cands[ai] : ACTIONS[bi];
          ro.x = sx; ro.y = sy; ro.ang = sa; ro.minClear = sc; ro.virt = sv; ro.hitK = -1;
          this.rollout(S + 1, K, th2, tu2, list, walls);
          let score: number;
          if (ro.hitK >= 0) score = -1e6 + ro.hitK * 1000;
          else {
            score = Math.min(ro.minClear, 45) * p.clearW - ro.virt * 60 * p.virtualWeight * d.virtualScale;
            if (this.shot) score -= Math.abs(angDiff(ro.ang, this.shot.angle)) * 8;
            if (this.hasSteer) score -= Math.hypot(ro.x - this.steerX, ro.y - this.steerY) * 0.04;
          }
          if (score > aiBest) aiBest = score;
        }
      }
      if (ai === 9) aiBest += 6;
      if (ai === this.lastAction) aiBest += 3;
      if (aiBest > best) { best = aiBest; bestI = ai; }
    }
    this.lastAction = bestI;
    return cands[bestI];
  }
}
