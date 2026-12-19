import { invalid, json, readJson } from './revive/_shared.js';

const PAGE = 10;
const MAX_OFFSET = 5000;
const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const NAME = /^[A-Za-z]{1,5}$/;

async function list(request, db) {
  const query = new URL(request.url).searchParams;
  const offset = Number(query.get('offset') ?? 0);
  const period = query.get('period') ?? 'all';
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_OFFSET ||
      !['today', 'week', 'all'].includes(period)) return invalid();
  // SQLite's weekday 1 advances to Monday. Back up six days first to include Sunday.
  const loaded = period === 'all'
    ? await db.prepare('SELECT id, name, wins, streak FROM players ORDER BY wins DESC, id ASC LIMIT ? OFFSET ?')
      .bind(PAGE + 1, offset).all()
    : await db.prepare(`SELECT p.id, p.name, SUM(d.wins) AS wins, p.streak
        FROM player_daily_wins d JOIN players p ON p.id=d.player_id
        WHERE d.day BETWEEN CASE WHEN ?='today' THEN date('now')
          ELSE date('now','-6 days','weekday 1') END AND date('now')
        GROUP BY p.id ORDER BY SUM(d.wins) DESC, p.id ASC LIMIT ? OFFSET ?`)
      .bind(period, PAGE + 1, offset).all();
  const rows = loaded.results.slice(0, PAGE);
  const next = loaded.results.length > PAGE ? offset + PAGE : null;
  return json({ rows, next });
}

async function save(request, db) {
  const data = await readJson(request, 400);
  if (!data) return invalid();
  const { id, name, wins, streak, winDays = {} } = data;
  if (!UUID.test(id ?? '') || !NAME.test(name ?? '') ||
      !Number.isInteger(wins) || wins < 0 || wins > 1000000 ||
      !Number.isInteger(streak) || streak < 0 || streak > wins ||
      !winDays || typeof winDays !== 'object' || Array.isArray(winDays)) return invalid();
  const days = Object.entries(winDays);
  if (days.length > 7 || days.some(([day, count]) =>
    !/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day)) ||
    new Date(day).toISOString().slice(0, 10) !== day || !Number.isInteger(count) || count < 1) ||
    days.reduce((sum, [, count]) => sum + count, 0) > wins) return invalid();
  if (wins === 0) {
    await db.batch([
      db.prepare('DELETE FROM player_daily_wins WHERE player_id = ?').bind(id),
      db.prepare('DELETE FROM players WHERE id = ?').bind(id),
    ]);
    return new Response(null, { status: 204 });
  }
  const updates = [db.prepare(`INSERT INTO players(id, name, wins, streak, updated_at) VALUES(?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name, wins=max(players.wins,excluded.wins),
      streak=max(players.streak,excluded.streak), updated_at=excluded.updated_at`)
    .bind(id, name, wins, streak, Date.now())];
  // Use snapshots so a retry, page reload or rename cannot add the same wins twice.
  if (days.length) updates.push(db.prepare(`INSERT INTO player_daily_wins(player_id, day, wins)
    SELECT ?, key, value FROM json_each(?)
    WHERE key BETWEEN date('now','-6 days','weekday 1') AND date('now')
    ON CONFLICT(player_id, day) DO UPDATE SET wins=excluded.wins
    WHERE excluded.wins > player_daily_wins.wins`).bind(id, JSON.stringify(winDays)));
  await db.batch(updates);
  return new Response(null, { status: 204 });
}

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: 'Leaderboard offline' }, 503);
  if (request.method === 'GET') return list(request, env.DB);
  if (request.method === 'POST') return save(request, env.DB);
  return new Response(null, { status: 405 });
}
