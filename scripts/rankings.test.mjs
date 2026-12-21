import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { makeD1 } from './dev-api.mjs';
import { onRequest as leaderboard } from '../functions/api/leaderboard.js';

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  const clock = new DatabaseSync(':memory:');
  t.after(() => { db.close(); clock.close(); });
  // Freeze "now" on a Sunday. Let SQLite handle all date modifiers.
  let now = '2026-12-20';
  db.function('date', { varargs: true }, (base, ...args) =>
    clock.prepare(`SELECT date(${[base, ...args].map(() => '?').join(',')}) AS day`)
      .get(base === 'now' ? now : base, ...args).day);
  for (const name of ['0003_leaderboard', '0004_leaderboard_name', '0005_daily_wins', '0008_player_renames']) {
    db.exec(readFileSync(new URL(`../migrations/${name}.sql`, import.meta.url), 'utf8'));
  }
  const env = { DB: makeD1(db) };
  const url = 'https://test.invalid/api/leaderboard';
  const id = '00000000-0000-0000-0000-000000000000';
  const get = (params = '', headers = {}) => leaderboard({ request: new Request(url + params, { headers }), env });
  const post = data => leaderboard({ request: new Request(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, name: 'York', wins: 21, streak: 0, ...data }),
  }), env });
  async function list(period, offset = 0) {
    return (await get(`?period=${period}&offset=${offset}`)).json();
  }
  return { db, get, post, list, advance: day => { now = day; } };
}

test('legacy totals, UTC boundaries, retries, rename and reset', async t => {
  const { get, list, post, advance } = fixture(t);
  assert.equal((await post({ wins: 14 })).status, 204);
  assert.equal((await (await get()).json()).rows[0].wins, 14);
  assert.deepEqual((await list('week')).rows, []);
  const winDays = { '2026-12-13': 1, '2026-12-14': 4, '2026-12-20': 2 };
  await post({ winDays });
  await post({ rename: true, name: 'Rex' });
  assert.equal((await list('today')).rows[0].wins, 2);
  assert.equal((await list('week')).rows[0].wins, 6);
  assert.equal((await list('week')).rows[0].name, 'Rex');
  assert.equal((await list('all')).rows[0].wins, 21);
  advance('2026-12-21');
  assert.deepEqual((await list('today')).rows, []);
  assert.deepEqual((await list('week')).rows, []);
  await post({ wins: 22, winDays: { '2026-12-21': 1 } });
  assert.equal((await list('week')).rows[0].wins, 1);
  await post({ wins: 0 });
  await post({ wins: 1 });
  assert.deepEqual((await list('week')).rows, []);
});

test('rank by period before pagination, reject invalid counts and periods', async t => {
  const { get, list, post } = fixture(t);
  for (let i = 1; i <= 12; i++) {
    await post({ id: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
      wins: 60 - i, winDays: { '2026-12-20': i, '2026-12-19': 25 - 2 * i } });
  }
  const first = await list('today');
  assert.equal(first.next, 10);
  assert.equal(first.rows[0].wins, 12);
  assert.deepEqual((await list('today', first.next)).rows.map(r => r.wins), [2, 1]);
  assert.equal((await list('week')).rows[0].wins, 24);
  assert.equal((await get('?period=month')).status, 400);
  assert.equal((await post({ winDays: { '2026-12-20': 22 } })).status, 400);
  assert.equal((await post({ winDays: { '2026-02-30': 1 } })).status, 400);
});

test('personal standing includes players beyond page one and respects ties and UTC periods', async t => {
  const { post, get } = fixture(t);
  const id = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
  for (let i = 0; i < 10; i++) {
    await post({ id: '00000000-0000-0000-0000-00000000000' + i, wins: 10 + i });
  }
  await post({ id, wins: 10, winDays: { '2026-12-14': 2 } });
  const standing = async period => {
    const res = await get('?period=' + period, { 'X-Player-Id': id });
    return (await res.json()).standing;
  };
  assert.deepEqual(await standing('all'), { place: 11, wins: 10, previous: 10 });
  assert.deepEqual(await standing('week'), { place: 1, wins: 2, previous: null });
  assert.equal(await standing('today'), null);
});

test('only explicit renames start a 14-day cooldown, independent of scores and resets', async t => {
  const { db, post, list } = fixture(t);
  const rename = name => post({ rename: true, name });
  await post({});
  assert.equal((await rename('York')).status, 200);
  assert.equal((await rename('Rex')).status, 200);
  await post({ wins: 25 });
  const locked = await rename('Max');
  assert.equal(locked.status, 409);
  const { availableAt, name } = await locked.json();
  assert.equal(name, 'Rex');
  assert.ok(Math.abs(availableAt - Date.now()/1000 - 14 * 86400) < 3);
  assert.equal((await list('all')).rows[0].wins, 25);
  await post({ wins: 0 });
  await post({ name: 'Rex', wins: 1 });
  assert.equal((await rename('Max')).status, 409);
  db.exec('UPDATE player_renames SET available_at = unixepoch()');
  assert.equal((await rename('Max')).status, 200);
  assert.equal((await rename('New')).status, 409);
  assert.equal((await list('all')).rows[0].name, 'Max');
});

test('refresh can fetch all 19 visible ranks together within a bounded page', async t => {
  const { get, post } = fixture(t);
  for (let i = 0; i < 19; i++) await post({ id: '00000000-0000-0000-0000-' + String(i).padStart(12, '0') });
  const page = await (await get('?limit=20')).json();
  assert.equal(page.rows.length, 19);
  assert.equal(page.next, null);
  assert.equal((await get('?limit=101')).status, 400);
});

test('rank pages only identify the requesting player', async t => {
  const { get, post } = fixture(t);
  const id = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
  await post({});
  await post({ id, wins: 3 });
  const { rows } = await (await get('?summary=0', { 'X-Player-Id': id })).json();
  assert.deepEqual(rows.map(row => row.id), ['', id]);
  assert.ok((await (await get()).json()).rows.every(row => !row.id));
});
