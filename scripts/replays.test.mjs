import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { register } from 'tsx/esm/api';
import { makeD1 } from './dev-api.mjs';
import { onRequest, validReplay } from '../functions/api/replays.js';

register();
const { Game, Bullet, EMPTY_INPUT } = await import('../src/game.ts');
const { Recorder, death, keep, library, category } = await import('../src/replay.ts');
const { PORTRAIT } = await import('../src/config.ts');
const sample = JSON.parse(readFileSync(new URL('../public/ricochet.json', import.meta.url)));

test('live physics records every kill but only final-duel deaths in both orientations', () => {
  for (const world of [undefined, PORTRAIT]) {
    const g = new Game({ seed: 95, playerModel: null, bulletSpeed: 185, difficulty: 'normal', world, headless: true });
    g.beginImmediately();
    const recorders = g.tanks.map(() => new Recorder());
    const clips = [];
    const expected = [];
    while (g.phase !== 'over') {
      let remaining = g.tanks.filter((t) => t.alive).length;
      g.step(1 / 60, EMPTY_INPUT);
      for (const event of g.events) {
        if (event.type !== 'explode') continue;
        expected.push([event.killer, event.bullet.id]);
        if (remaining === 2) expected.push([event.tank, event.bullet.id]);
        remaining--;
      }
      recorders.forEach((rec, i) => rec.step(g, i, (c) => clips.push(c)));
      g.events.length = 0;
    }
    const wins = clips.filter((c) => c.v === 2);
    assert.equal(wins.length, g.winner === -1 ? 0 : 1);
    for (const win of wins) {
      assert.equal(win.player, g.winner);
      assert.equal(win.kills, g.tanks[g.winner].kills);
      assert.equal(category(win), 'wins');
      assert.ok(validReplay(win));
      assert.ok(win.frames[0].t <= 17);
      assert.equal(win.frames.at(-1).t, Math.round(g.elapsed * 1000));
      for (let i = 1; i < win.frames.length; i++) assert.ok(win.frames[i].t - win.frames[i - 1].t <= 34);
    }
    const highlights = clips.filter((c) => c.v === 1);
    assert.ok(highlights.length >= 2);
    assert.deepEqual(highlights.map((c) => [c.player, c.bullet]).sort(), expected.sort());
    for (const c of highlights) {
      assert.equal(category(c), death(c) ? 'deaths' : 'kills');
      assert.equal(c.portrait, !!world);
      assert.ok(validReplay(c));
      assert.ok(Buffer.byteLength(JSON.stringify(c)) <= 128 * 1024);
      if (death(c)) {
        const kill = highlights.find((x) => !death(x) && x.bullet === c.bullet);
        assert.deepEqual(kill.frames, c.frames);
      }
      assert.equal(c.frames.at(-1).tanks[c.victim][3], 0);
    }
  }
});

test('only the second of three successive hits from three tanks to zero qualifies in a single tick', () => {
  const g = new Game({ seed: 95, playerModel: null, bulletSpeed: 185, difficulty: 'normal', headless: true });
  g.beginImmediately();
  g.tanks[3].alive = g.tanks[4].alive = false;
  for (const id of [0, 1, 2]) {
    const { x, y } = g.tanks[id];
    g.bullets.push(new Bullet((id + 1) % 3, x, y, 1, 0, 185, '', '', false));
  }
  g.step(1 / 60, EMPTY_INPUT);
  const clips = [];
  for (const player of [0, 1, 2]) new Recorder().step(g, player, (c) => clips.push(c));
  assert.deepEqual(
    clips.filter(death).map((c) => c.player),
    [1],
  );
  assert.equal(clips.filter((c) => !death(c)).length, 3);
});

test('library evicts only the oldest clips', (t) => {
  const data = { other: 'untouched' };
  Object.defineProperties(data, {
    setItem: { value: (k, v) => (data[k] = v) },
    removeItem: { value: (k) => delete data[k] },
  });
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: data });
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, 'localStorage', saved);
    else delete globalThis.localStorage;
  });
  let now = 1700000000000;
  t.mock.method(Date, 'now', () => ++now);
  for (let i = 0; i < 26; i++) assert.ok(keep({ ...sample, bullet: i }));
  assert.equal(library().length, 24);
  assert.equal(JSON.parse(data[library().at(-1)]).bullet, 2);
  assert.equal(data.other, 'untouched');
});

test('sharing validates, round-trips, rate limits, expires and cleans up', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(readFileSync(new URL('../migrations/0006_replays.sql', import.meta.url), 'utf8'));
  const env = { DB: makeD1(db) };
  const request = (body, id = '') =>
    onRequest({
      env,
      request: new Request(
        'https://example.org/api/replays?id=' + id,
        body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {},
      ),
    });
  for (const invalid of [{ v: 2 }, { player: 9 }, { frames: [] }, { extra: 'x' }, { hit: [0, null] }]) {
    assert.equal((await request({ ...sample, ...invalid })).status, 400);
  }
  assert.equal((await request('a'.repeat(140000))).status, 413);
  const response = await request(sample);
  assert.equal(response.status, 201);
  const { id } = await response.json();
  assert.deepEqual(await (await request(null, id)).json(), sample);
  for (let i = 1; i < 20; i++) assert.equal((await request(sample)).status, 201);
  assert.equal((await request(sample)).status, 429);
  db.exec('UPDATE replays SET created=0');
  assert.equal((await request(null, id)).status, 404);
  assert.equal((await request(sample)).status, 201);
  assert.equal(db.prepare('SELECT count(*) AS n FROM replays').get().n, 1);
});

test('a full victory without player kills is saved once and shared compressed', async (t) => {
  const g = new Game({ seed: 95, playerModel: 'claude', bulletSpeed: 185, difficulty: 'normal', headless: true });
  const recorder = new Recorder();
  const clips = [];
  const player = g.player.id;
  g.begin();
  const step = () => {
    g.step(1 / 60, EMPTY_INPUT);
    recorder.step(g, player, (c) => clips.push(c));
    g.events.length = 0;
  };
  while (g.phase === 'countdown') step();
  for (const tank of g.tanks) if (tank.id !== player) tank.alive = false;
  while (g.phase !== 'over') step();
  step();
  assert.equal(clips.length, 1);
  const c = clips[0];
  assert.equal(c.v, 2);
  assert.equal(c.kills, 0);
  assert.equal(c.frames[0].t, 0);
  assert.equal(c.frames.at(-1).t, Math.round(g.elapsed * 1000));
  // Expand to two minutes to exercise requests above the short clip limit.
  const round = {
    ...c,
    frames: Array.from({ length: 3601 }, (_, i) => ({ ...c.frames[i === 0 ? 0 : 1], t: Math.round((i * 1000) / 30) })),
  };
  assert.ok(validReplay(round));
  assert.ok(!validReplay({ ...round, player: 0 }));
  assert.ok(!validReplay({ ...round, frames: round.frames.slice(100) }));
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(readFileSync(new URL('../migrations/0006_replays.sql', import.meta.url), 'utf8'));
  const env = { DB: makeD1(db) };
  const url = 'https://example.org/api/replays';
  const post = (suffix) =>
    onRequest({
      env,
      request: new Request(url + suffix, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(round),
      }),
    });
  assert.equal((await post('')).status, 413);
  const response = await post('?kind=win');
  assert.equal(response.status, 201);
  const { id } = await response.json();
  assert.ok(db.prepare('SELECT payload FROM replays').get().payload.startsWith('gz:'));
  const read = await onRequest({ env, request: new Request(url + '?id=' + id) });
  assert.deepEqual(await read.json(), round);
});
