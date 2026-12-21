import {
  BERSERK_BULLET_MUL, BULLET_LIFE, BULLET_MAX_BOUNCES, BULLET_R, COUNTDOWN, DIRECT_TURN_RATE, END_DELAY,
  FIRE_COOLDOWN, MODELS, MUZZLE_DIST, PICKUP_R, POWER_DURATION, POWER_KINDS, POWER_SCHEDULE,
  POWER_MAX_ON_MAP, POWERS, ROUND_TIME, TANK_HIT_R, TANK_R, TANK_REVERSE_SPEED, TANK_SPEED, TURN_RATE,
  LANDSCAPE, type Difficulty, type ModelDef, type ModelId, type PowerKind, type World,
} from './config';
import { Brain, THREAT_K, TS, type TankInput, type Threat } from './ai';
import { generateMaze, type Maze } from './maze';
import { NavGrid } from './nav';
import { angDiff, circleOverlaps, pushOut, raycast, samplePath, segCircle, tracePath, type Rect, type Seg } from './physics';
import { mulberry32, shuffle, type RNG } from './rng';

export type Phase = 'preview' | 'countdown' | 'playing' | 'ending' | 'over';

export type GameEvent =
  | { type: 'fire'; x: number; tank: number }
  | { type: 'bounce'; x: number }
  | { type: 'fizzle'; x: number }
  | { type: 'blocked'; tank: number }
  | { type: 'explode'; x: number; tank: number; killer: number; bullet: Bullet; aliveBefore: number }
  | { type: 'absorb'; x: number; tank: number }
  | { type: 'pickupSpawn'; x: number }
  | { type: 'powerup'; x: number; tank: number; kind: PowerKind }
  | { type: 'roundEnd'; winner: number };

export interface Pickup { id: number; kind: PowerKind; x: number; y: number; age: number }
export interface Floater { text: string; color: string; x: number; y: number; life: number; max: number }

export interface Particle {
  kind: 'spark' | 'debris' | 'smoke' | 'flash' | 'ring';
  x: number; y: number; vx: number; vy: number;
  life: number; max: number; size: number; color: string;
  rot: number; vr: number; drag: number;
}

export interface Decal { x: number; y: number; r: number; rot: number }

export const EMPTY_INPUT: TankInput = { mode: 'classic', throttle: 0, turn: 0, mx: 0, my: 0, fire: false };

export class Tank {
  x = 0; y = 0; angle = 0; vx = 0; vy = 0;
  alive = true;
  isPlayer = false;
  brain: Brain | null = null;
  cooldown = 0;
  kills = 0;
  // power-up timers (seconds remaining)
  stealthT = 0;
  phaseT = 0;
  berserkT = 0;
  killedBy = -1;
  deathTime = 0;
  reviveT = 0;
  recoil = 0;
  flash = 0;
  tread = 0;
  blockedFlash = 0;
  spawnX = 0; spawnY = 0;
  constructor(public id: number, public model: ModelDef) {}
  get stealth() { return this.stealthT > 0; }
  get phase() { return this.phaseT > 0; }
  get berserk() { return this.berserkT > 0; }
}

let bulletSeq = 0;

export class Bullet {
  readonly id = ++bulletSeq;
  readonly origin: [number, number];
  bounce?: [number, number];
  age = 0;
  bounces = 0;
  bounceAge = 0; // age at last bounce (AI must re-notice a ricochet)
  alive = true;
  readonly xs = new Float32Array(THREAT_K + 1);
  readonly ys = new Float32Array(THREAT_K + 1);
  constructor(
    public owner: number, public x: number, public y: number,
    public dx: number, public dy: number, public speed: number,
    public color: string, public dark: string, public phase: boolean,
  ) { this.origin = [x, y]; }
}

export interface GameOptions {
  seed: number;
  playerModel: ModelId | null;
  bulletSpeed: number;
  difficulty: Difficulty;
  /** Arena shape: 840×600 landscape (default) or 600×840 portrait. */
  world?: World;
  headless?: boolean;
}

export class Game {
  readonly rng: RNG;
  readonly maze: Maze;
  readonly nav: NavGrid;
  readonly tanks: Tank[];
  bullets: Bullet[] = [];
  particles: Particle[] = [];
  decals: Decal[] = [];
  events: GameEvent[] = [];
  threats: Threat[] = [];
  pickups: Pickup[] = [];
  floaters: Floater[] = [];
  private pickupIdx = 0;
  private pickupSeq = 0;
  phase: Phase = 'preview';
  elapsed = 0;
  countdownT = 0;
  endT = 0;
  overT = 0;
  realTime = 0;
  winner = -1;
  shake = 0;
  frame = 0;
  readonly bulletSpeed: number;
  readonly headless: boolean;
  readonly border: Rect[];
  private segScratch: Seg[] = [];

  constructor(readonly opts: GameOptions) {
    this.rng = mulberry32(opts.seed);
    this.maze = generateMaze(opts.seed, opts.world ?? LANDSCAPE);
    this.nav = new NavGrid(this.maze.walls, this.maze.world);
    this.bulletSpeed = opts.bulletSpeed;
    this.headless = !!opts.headless;
    this.border = this.maze.walls.slice(0, 4); // outer walls come first
    const order = shuffle(MODELS.map((_, i) => i), this.rng);
    this.tanks = MODELS.map((m, i) => {
      const t = new Tank(i, m);
      const s = this.maze.spawns[order[i]];
      t.x = t.spawnX = s.x;
      t.y = t.spawnY = s.y;
      t.angle = s.angle;
      t.isPlayer = m.id === opts.playerModel;
      t.brain = new Brain(this, t, opts.difficulty, (opts.seed ^ (i * 0x9e3779b1)) >>> 0);
      return t;
    });
  }

  get world(): World { return this.maze.world; }
  get timeLeft() { return Math.max(0, ROUND_TIME - this.elapsed); }
  get player(): Tank | undefined { return this.tanks.find((t) => t.isPlayer); }
  get walls() { return this.maze.walls; }
  /** Walls a bullet from this tank collides with (PHASE shots ignore inner walls). */
  bulletWalls(t: Tank): Rect[] { return t.phase ? this.border : this.maze.walls; }
  bulletSpeedOf(t: Tank) { return this.bulletSpeed * (t.berserk ? BERSERK_BULLET_MUL : 1); }

  begin() { if (this.phase === 'preview') { this.phase = 'countdown'; this.countdownT = COUNTDOWN; } }
  beginImmediately() { this.phase = 'playing'; }

  muzzleBlocked(t: Tank, angle = t.angle): boolean {
    const walls = this.bulletWalls(t);
    const dx = Math.cos(angle), dy = Math.sin(angle);
    if (raycast(t.x, t.y, dx, dy, BULLET_R, walls, MUZZLE_DIST)) return true;
    return circleOverlaps(t.x + dx * MUZZLE_DIST, t.y + dy * MUZZLE_DIST, BULLET_R + 0.5, walls);
  }

  step(dt: number, playerInput: TankInput) {
    this.realTime += dt;
    this.frame++;
    if (!this.headless) this.updateParticles(dt);
    for (const p of this.pickups) p.age += dt;
    this.shake = Math.max(0, this.shake - dt * 30);
    for (const t of this.tanks) {
      t.recoil = Math.max(0, t.recoil - dt * 40);
      t.flash = Math.max(0, t.flash - dt);
      t.blockedFlash = Math.max(0, t.blockedFlash - dt);
    }

    if (this.phase === 'preview') return;
    if (this.phase === 'countdown') {
      this.countdownT -= dt;
      if (this.countdownT <= 0) this.phase = 'playing';
      return;
    }
    if (this.phase === 'over') { this.overT += dt; return; }

    this.elapsed += dt;
    for (const t of this.tanks) {
      t.stealthT = Math.max(0, t.stealthT - dt);
      t.phaseT = Math.max(0, t.phaseT - dt);
      t.berserkT = Math.max(0, t.berserkT - dt);
      t.reviveT = Math.max(0, t.reviveT - dt);
    }
    if (this.pickupIdx < POWER_SCHEDULE.length && this.elapsed >= POWER_SCHEDULE[this.pickupIdx]) {
      this.pickupIdx++;
      this.spawnPickup();
    }
    this.computeThreats();

    const inputs: TankInput[] = this.tanks.map((t) => {
      if (!t.alive) return EMPTY_INPUT;
      if (t.isPlayer) return playerInput;
      return t.brain!.update(dt);
    });

    for (let i = 0; i < this.tanks.length; i++) {
      const t = this.tanks[i];
      if (t.alive) this.moveTank(t, inputs[i], dt);
    }
    this.separateTanks();
    this.collectPickups();
    for (let i = 0; i < this.tanks.length; i++) {
      const t = this.tanks[i];
      t.cooldown = Math.max(0, t.cooldown - dt);
      if (t.alive && inputs[i].fire) this.tryFire(t);
    }

    for (const b of this.bullets) if (b.alive) this.updateBullet(b, dt);
    if (this.bullets.some((b) => !b.alive)) this.bullets = this.bullets.filter((b) => b.alive);

    this.checkEnd(dt);
  }

  private moveTank(t: Tank, inp: TankInput, dt: number) {
    const ox = t.x, oy = t.y;
    let moving = 0;
    if (inp.mode === 'direct') {
      const m = Math.hypot(inp.mx, inp.my);
      if (m > 0.15) {
        const target = Math.atan2(inp.my, inp.mx);
        const d = angDiff(target, t.angle);
        const step = DIRECT_TURN_RATE * dt;
        t.angle += Math.abs(d) <= step ? d : Math.sign(d) * step;
        const k = Math.min(1, m);
        t.x += (inp.mx / m) * TANK_SPEED * k * dt;
        t.y += (inp.my / m) * TANK_SPEED * k * dt;
        moving = 1;
      }
    } else {
      t.angle += Math.max(-1, Math.min(1, inp.turn)) * TURN_RATE * dt;
      const th = Math.max(-1, Math.min(1, inp.throttle));
      const sp = th >= 0 ? th * TANK_SPEED : th * TANK_REVERSE_SPEED;
      t.x += Math.cos(t.angle) * sp * dt;
      t.y += Math.sin(t.angle) * sp * dt;
      moving = Math.abs(th) > 0.05 || Math.abs(inp.turn) > 0.05 ? Math.sign(th || 1) : 0;
    }
    pushOut(t, TANK_R, this.walls);
    t.vx = (t.x - ox) / dt;
    t.vy = (t.y - oy) / dt;
    if (moving) t.tread += (Math.hypot(t.vx, t.vy) * dt + 0.6) * moving;
  }

  private separateTanks() {
    const ts = this.tanks;
    for (let i = 0; i < ts.length; i++) {
      for (let j = i + 1; j < ts.length; j++) {
        const a = ts[i], b = ts[j];
        if (!a.alive || !b.alive) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy), min = TANK_R * 2;
        if (d >= min || d < 1e-6) continue;
        const k = (min - d) / d / 2;
        a.x -= dx * k; a.y -= dy * k;
        b.x += dx * k; b.y += dy * k;
        pushOut(a, TANK_R, this.walls);
        pushOut(b, TANK_R, this.walls);
      }
    }
  }

  canFire(t: Tank) { return t.alive && t.cooldown <= 0; }

  revivePlayer(id = this.player?.id ?? -1): boolean {
    if (id < 0 || this.phase === 'preview' || this.phase === 'countdown' || this.phase === 'over') return false;
    const tank = this.tanks[id];
    if (!tank || tank.alive) return false;
    const candidates = this.maze.spawns
      .map((spawn) => ({ spawn, distance: Math.min(...this.tanks.filter((other) => other.alive).map((other) => Math.hypot(other.x - spawn.x, other.y - spawn.y))) }))
      .sort((a, b) => b.distance - a.distance);
    const spawn = candidates[0]?.spawn ?? { x: tank.spawnX, y: tank.spawnY, angle: tank.angle };
    tank.x = tank.spawnX = spawn.x;
    tank.y = tank.spawnY = spawn.y;
    tank.angle = spawn.angle;
    tank.alive = true;
    tank.killedBy = -1;
    tank.deathTime = 0;
    tank.vx = tank.vy = 0;
    tank.cooldown = 0.6;
    tank.stealthT = tank.phaseT = tank.berserkT = 0;
    tank.reviveT = 2.5;
    this.bullets = this.bullets.filter((bullet) => Math.hypot(bullet.x - tank.x, bullet.y - tank.y) > 72);
    this.phase = 'playing';
    this.endT = 0;
    this.winner = -1;
    if (!this.headless) {
      this.particles.push({ kind: 'ring', x: tank.x, y: tank.y, vx: 0, vy: 0, life: 0.7, max: 0.7, size: 64, color: '#ffd34d', rot: 0, vr: 0, drag: 1 });
    }
    return true;
  }

  private tryFire(t: Tank) {
    if (!this.canFire(t)) return;
    if (this.muzzleBlocked(t)) {
      if (t.blockedFlash <= 0) {
        t.blockedFlash = 0.3;
        this.events.push({ type: 'blocked', tank: t.id });
      }
      return;
    }
    const dx = Math.cos(t.angle), dy = Math.sin(t.angle);
    const b = new Bullet(t.id, t.x + dx * MUZZLE_DIST, t.y + dy * MUZZLE_DIST, dx, dy, this.bulletSpeedOf(t), t.model.color, t.model.dark, t.phase);
    this.bullets.push(b);
    t.cooldown = FIRE_COOLDOWN;
    t.recoil = 4;
    t.flash = 0.07;
    this.events.push({ type: 'fire', x: t.x, tank: t.id });
  }

  private killBullet(b: Bullet, fizzle: boolean) {
    if (!b.alive) return;
    b.alive = false;
    if (fizzle) {
      this.events.push({ type: 'fizzle', x: b.x });
      if (!this.headless) this.spawnSparks(b.x, b.y, b.color, 7);
    }
  }

  private updateBullet(b: Bullet, dt: number) {
    b.age += dt;
    if (b.age >= BULLET_LIFE) { this.killBullet(b, true); return; }
    let remain = b.speed * dt;
    const walls = b.phase ? this.border : this.walls;
    for (let iter = 0; iter < 6 && remain > 1e-6; iter++) {
      const hit = raycast(b.x, b.y, b.dx, b.dy, BULLET_R, walls, remain);
      const travel = hit ? hit.t : remain;
      const ex = b.x + b.dx * travel, ey = b.y + b.dy * travel;
      // tank hits along this sub-segment (continuous, no tunnelling)
      let victim: Tank | null = null, bestS = 2;
      for (const t of this.tanks) {
        if (!t.alive || t.id === b.owner || t.reviveT > 0) continue; // own bullets never hurt you; revived tanks get a brief shield
        const s = segCircle(b.x, b.y, ex, ey, t.x, t.y, TANK_HIT_R + BULLET_R);
        if (s >= 0 && s < bestS) { bestS = s; victim = t; }
      }
      if (victim) {
        b.x += (ex - b.x) * bestS; b.y += (ey - b.y) * bestS;
        this.killBullet(b, false);
        if (victim.berserk) {
          this.events.push({ type: 'absorb', x: b.x, tank: victim.id });
          if (!this.headless) this.spawnSparks(b.x, b.y, POWERS.berserk.color, 9);
        } else this.killTank(victim, b);
        return;
      }
      b.x = ex; b.y = ey; remain -= travel;
      if (hit) {
        if (b.bounces >= BULLET_MAX_BOUNCES) { this.killBullet(b, true); return; }
        if (hit.nx) b.dx = -b.dx;
        if (hit.ny) b.dy = -b.dy;
        b.bounces++;
        b.bounce = [b.x, b.y];
        b.bounceAge = b.age;
        this.events.push({ type: 'bounce', x: b.x });
        if (!this.headless) this.spawnSparks(b.x, b.y, '#ffffff', 3);
      }
    }
  }

  private killTank(t: Tank, bullet: Bullet) {
    const killer = bullet.owner;
    if (!t.alive) return;
    // Another shell may hit in this same step, before checkEnd runs.
    const aliveBefore = this.tanks.filter((tank) => tank.alive).length;
    t.alive = false;
    t.killedBy = killer;
    t.deathTime = this.elapsed;
    t.vx = t.vy = 0;
    if (killer !== t.id) this.tanks[killer].kills++;
    this.events.push({ type: 'explode', x: t.x, tank: t.id, killer, bullet, aliveBefore });
    this.shake = Math.min(14, this.shake + 9);
    if (!this.headless) this.spawnExplosion(t);
  }

  private checkEnd(dt: number) {
    const alive = this.tanks.filter((t) => t.alive);
    if (this.phase === 'playing') {
      if (alive.length <= 1) { this.phase = 'ending'; this.endT = END_DELAY; }
      else if (this.timeLeft <= 0) this.finish(-1);
    }
    if (this.phase === 'ending') {
      this.endT -= dt;
      if (alive.length === 0) this.finish(-1);
      else if (this.endT <= 0 || this.timeLeft <= 0) this.finish(alive.length === 1 ? alive[0].id : -1);
    }
  }

  private finish(winner: number) {
    this.phase = 'over';
    this.winner = winner;
    this.overT = 0;
    this.events.push({ type: 'roundEnd', winner });
  }

  // ───────────── AI support: predicted bullet paths, computed once per step ─────────────
  private computeThreats() {
    this.threats.length = 0;
    for (const b of this.bullets) {
      if (!b.alive) continue;
      const segs = tracePath(b.x, b.y, b.dx, b.dy, b.speed, b.bounces,
        Math.min(BULLET_LIFE - b.age, THREAT_K * TS), b.phase ? this.border : this.walls, this.segScratch);
      const n = samplePath(segs, TS, THREAT_K, b.xs, b.ys);
      const bounceK = segs.length > 1 ? Math.min(n, Math.floor(segs[0].t1 / TS) + 1) : n;
      this.threats.push({
        id: b.id, owner: b.owner, xs: b.xs, ys: b.ys, n, bounceK, startK: 0, sinceEvent: b.age - b.bounceAge,
        age: b.age, stepPx: b.speed * TS, virtual: false,
      });
    }
  }

  // ───────────── Power-ups ─────────────
  private spawnPickup() {
    if (this.pickups.length >= POWER_MAX_ON_MAP) return;
    const nav = this.nav;
    for (let tries = 0; tries < 60; tries++) {
      const c = Math.floor(this.rng() * nav.walk.length);
      if (!nav.walk[c]) continue;
      const x = nav.cx(c), y = nav.cy(c);
      if (this.tanks.some((t) => t.alive && Math.hypot(t.x - x, t.y - y) < 110)) continue;
      if (this.pickups.some((p) => Math.hypot(p.x - x, p.y - y) < 120)) continue;
      const kind = POWER_KINDS[Math.floor(this.rng() * POWER_KINDS.length)];
      this.pickups.push({ id: ++this.pickupSeq, kind, x, y, age: 0 });
      this.events.push({ type: 'pickupSpawn', x });
      return;
    }
  }

  private collectPickups() {
    if (!this.pickups.length) return;
    for (const t of this.tanks) {
      if (!t.alive) continue;
      for (let i = 0; i < this.pickups.length; i++) {
        const p = this.pickups[i];
        if (Math.hypot(t.x - p.x, t.y - p.y) > TANK_R + PICKUP_R) continue;
        this.pickups.splice(i, 1);
        if (p.kind === 'stealth') t.stealthT = POWER_DURATION;
        else if (p.kind === 'phase') t.phaseT = POWER_DURATION;
        else t.berserkT = POWER_DURATION;
        this.events.push({ type: 'powerup', x: p.x, tank: t.id, kind: p.kind });
        if (!this.headless) {
          const info = POWERS[p.kind];
          this.floaters.push({ text: info.name, color: info.color, x: p.x, y: p.y - 16, life: 1.1, max: 1.1 });
          this.particle({ kind: 'ring', x: p.x, y: p.y, life: 0.4, color: info.color, size: 34 });
          this.spawnSparks(p.x, p.y, info.color, 10);
        }
        break;
      }
    }
  }

  // ───────────── Visual effects (skipped when headless) ─────────────
  private updateParticles(dt: number) {
    const ps = this.particles;
    for (const p of ps) {
      p.life -= dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const f = Math.pow(p.drag, dt * 60);
      p.vx *= f; p.vy *= f;
      p.rot += p.vr * dt;
    }
    if (ps.some((p) => p.life <= 0)) this.particles = ps.filter((p) => p.life > 0);
    for (const f of this.floaters) { f.life -= dt; f.y -= 28 * dt; }
    if (this.floaters.some((f) => f.life <= 0)) this.floaters = this.floaters.filter((f) => f.life > 0);
  }

  private particle(p: Partial<Particle> & Pick<Particle, 'kind' | 'x' | 'y' | 'life' | 'color'>) {
    this.particles.push({ vx: 0, vy: 0, size: 3, rot: 0, vr: 0, drag: 0.9, max: p.life, ...p });
  }

  spawnSparks(x: number, y: number, color: string, n: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 40 + Math.random() * 110;
      this.particle({ kind: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.18 + Math.random() * 0.18, color, size: 1.5 + Math.random() * 1.5, drag: 0.86 });
    }
  }

  private spawnExplosion(t: Tank) {
    const { x, y } = t;
    this.particle({ kind: 'flash', x, y, life: 0.18, color: '#fff6c8', size: 34 });
    this.particle({ kind: 'ring', x, y, life: 0.45, color: t.model.color, size: 46 });
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2, s = 60 + Math.random() * 200;
      this.particle({
        kind: 'debris', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5 + Math.random() * 0.6,
        color: i % 3 === 0 ? t.model.dark : i % 3 === 1 ? t.model.color : '#2a2f3a',
        size: 2.5 + Math.random() * 3.5, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 20, drag: 0.9,
      });
    }
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2, s = 120 + Math.random() * 220;
      this.particle({ kind: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.25 + Math.random() * 0.3, color: i % 2 ? '#ffd34d' : '#ff8a3d', size: 2, drag: 0.88 });
    }
    for (let i = 0; i < 9; i++) {
      const a = Math.random() * Math.PI * 2, s = 15 + Math.random() * 45;
      this.particle({ kind: 'smoke', x: x + Math.cos(a) * 6, y: y + Math.sin(a) * 6, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 10, life: 0.9 + Math.random() * 0.8, color: '#5b6070', size: 8 + Math.random() * 8, drag: 0.94 });
    }
    this.decals.push({ x, y, r: 20 + Math.random() * 6, rot: Math.random() * 6 });
  }
}
