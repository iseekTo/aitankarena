import { MODELS, POWER_KINDS } from './config';
import type { Game } from './game';

type Point = [number, number];
// Compact wire format. Coordinates are pixels, angles are milliradians, times are ms.
interface Frame {
  t: number;
  tanks: [
    x: number,
    y: number,
    angle: number,
    alive: number,
    stealth: number,
    phase: number,
    berserk: number,
    shield: number,
  ][];
  // Lowest flag bit means phase, the remaining bits count bounces.
  shots: [id: number, owner: number, x: number, y: number, angle: number, flags: number][];
  items: [kind: number, x: number, y: number][];
}
interface Recording {
  seed: number;
  portrait: boolean;
  player: number;
  frames: Frame[];
}
export interface Highlight extends Recording {
  v: 1;
  killer: number;
  victim: number;
  bullet: number;
  from: Point;
  via?: Point;
  hit: Point;
  multi: boolean;
}
export interface Victory extends Recording {
  v: 2;
  kills: number;
}
export type Replay = Highlight | Victory;
export const death = (c: Replay) => c.v === 1 && c.player === c.victim;
export const category = (c: Replay) => (c.v === 2 ? 'wins' : death(c) ? 'deaths' : 'kills');
export function clock(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
export const title = (c: Replay) =>
  c.v === 2
    ? 'Full victory'
    : death(c)
      ? 'Kill cam'
      : c.multi
        ? 'Multi-kill'
        : !c.frames.at(-1)!.tanks[c.killer][3]
          ? 'From the grave'
          : c.via
            ? 'Ricochet kill'
            : 'Direct hit';
export const matchup = (c: Replay) =>
  c.v === 2
    ? MODELS[c.player].name + ' · ' + c.kills + (c.kills === 1 ? ' kill' : ' kills')
    : MODELS[c.killer].name + ' → ' + MODELS[c.victim].name;
export function distance(c: Highlight) {
  const length = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  return Math.round(c.via ? length(c.from, c.via) + length(c.via, c.hit) : length(c.from, c.hit));
}
const r = Math.round;
function snapshot(g: Game): Frame {
  return {
    t: r(g.elapsed * 1000),
    tanks: g.tanks.map((a) => [
      r(a.x),
      r(a.y),
      r(a.angle * 1000),
      +a.alive,
      r(a.stealthT * 1000),
      r(a.phaseT * 1000),
      r(a.berserkT * 1000),
      r(a.reviveT * 1000),
    ]),
    shots: g.bullets.map((b) => [
      b.id,
      b.owner,
      r(b.x),
      r(b.y),
      r(Math.atan2(b.dy, b.dx) * 1000),
      +b.phase + 2 * b.bounces,
    ]),
    items: g.pickups.map((p) => [POWER_KINDS.indexOf(p.kind), r(p.x), r(p.y)]),
  };
}

export class Recorder {
  private frames: Frame[] = [];
  private lastKill = -Infinity;
  // Called after each physics step, before events are drained. Also sample off-cycle hits.
  step(g: Game, player: number, save: (c: Replay) => void) {
    const ended = g.events.some((e) => e.type === 'roundEnd');
    if (!ended && g.phase !== 'playing' && g.phase !== 'ending') return;
    const hits = g.events.filter((e) => e.type === 'explode');
    if (!ended && !hits.length && this.frames.length && g.frame % 2) return;
    const f = snapshot(g);
    this.frames.push(f);
    const base = { seed: g.opts.seed, portrait: g.world.h > g.world.w, player };
    for (const e of hits) {
      if (player !== e.killer && !(player === e.tank && e.aliveBefore === 2)) continue;
      let start = this.frames.length - 1;
      while (start > 0 && this.frames[start - 1].t >= f.t - 3000) start--;
      const b = e.bullet;
      save({
        v: 1,
        ...base,
        killer: e.killer,
        victim: e.tank,
        bullet: b.id,
        from: b.origin,
        via: b.bounce,
        hit: [b.x, b.y],
        multi: e.killer === player && f.t - this.lastKill <= 3000,
        frames: this.frames.slice(start),
      });
      if (e.killer === player) this.lastKill = f.t;
    }
    if (ended) {
      if (g.winner === player) save({ v: 2, ...base, kills: g.tanks[player].kills, frames: this.frames });
      this.frames = [];
    }
  }
}

const prefix = 'ata:clip:1:';
// The storage key is local metadata and never part of the uploaded replay.
export const replayKeys = new WeakMap<Replay, string>();
export function library() {
  return Object.keys(localStorage)
    .filter((k) => k.startsWith(prefix))
    .sort()
    .reverse();
}
export function keep(c: Highlight) {
  try {
    const key = prefix + Date.now() + '-' + c.bullet;
    indexClip(key, c);
    replayKeys.set(c, key);
    return true;
  } catch {
    return false;
  }
}

// Keep the existing 24-slot index. Only a thumbnail frame and metadata for
// each win live there, so opening the gallery never decodes 24 full rounds.
function indexClip(key: string, c: Replay) {
  localStorage.setItem(key, JSON.stringify(c));
  for (const old of library().slice(24)) removeClip(old);
}

function roundStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('ata-replays', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('rounds');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction('rounds', mode);
        const request = run(tx.objectStore('rounds'));
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      } catch (err) {
        reject(err);
      } finally {
        db.close();
      }
    };
  });
}

export function removeClip(key: string) {
  localStorage.removeItem(key);
  localStorage.removeItem('link:' + key);
  if (key.endsWith('-win')) void roundStore('readwrite', (store) => store.delete(key)).catch(() => {});
}

export async function keepVictory(c: Victory) {
  const key = prefix + Date.now() + '-' + c.seed + '-win';
  replayKeys.set(c, key);
  const json = new Blob([JSON.stringify(c)], { type: 'application/json' });
  const data =
    typeof CompressionStream === 'function' && typeof DecompressionStream === 'function'
      ? await new Response(json.stream().pipeThrough(new CompressionStream('gzip'))).blob()
      : json;
  await roundStore('readwrite', (store) => store.put(data, key));
  try {
    const preview = c.frames[Math.floor(c.frames.length / 2)];
    indexClip(key, { ...c, frames: [c.frames[0], preview, c.frames.at(-1)!] });
  } catch (err) {
    removeClip(key);
    throw err;
  }
}

export async function readVictory(key: string): Promise<Victory> {
  const data: Blob = await roundStore('readonly', (store) => store.get(key));
  const stream =
    data.type === 'application/json' ? data.stream() : data.stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).json();
}
