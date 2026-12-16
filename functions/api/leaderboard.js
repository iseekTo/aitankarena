import { invalid, json, readJson } from './revive/_shared.js';

const PAGE = 10;
const MAX_OFFSET = 5000;
const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const NAME = /^[A-Za-z]{1,5}$/;

function pageQuery(request) {
  const offset = Number(new URL(request.url).searchParams.get('offset') ?? '0');
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_OFFSET) return null;
  return offset;
}

async function list(request, db) {
  const offset = pageQuery(request);
  if (offset === null) return invalid();
  const loaded = await db.prepare(
    'SELECT id, name, wins, streak FROM players ORDER BY wins DESC, id ASC LIMIT ? OFFSET ?',
  ).bind(PAGE + 1, offset).all();
  const rows = loaded.results.slice(0, PAGE);
  const next = loaded.results.length > PAGE ? offset + PAGE : null;
  return json({ rows, next });
}

async function save(request, db) {
  const data = await readJson(request, 400);
  if (!data) return invalid();
  const { id, name, wins, streak } = data;
  if (!UUID.test(id ?? '') || !NAME.test(name ?? '') ||
      !Number.isInteger(wins) || wins < 0 || wins > 1000000 ||
      !Number.isInteger(streak) || streak < 0 || streak > wins) return invalid();
  if (wins === 0) {
    await db.prepare('DELETE FROM players WHERE id = ?').bind(id).run();
    return new Response(null, { status: 204 });
  }
  const now = Date.now();
  await db.prepare(`INSERT INTO players(id, name, wins, streak, updated_at) VALUES(?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name, wins=excluded.wins, streak=excluded.streak, updated_at=excluded.updated_at`)
    .bind(id, name, wins, streak, now).run();
  return new Response(null, { status: 204 });
}

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: 'Leaderboard offline' }, 503);
  if (request.method === 'GET') return list(request, env.DB);
  if (request.method === 'POST') return save(request, env.DB);
  return new Response(null, { status: 405 });
}
