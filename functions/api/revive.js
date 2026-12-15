import {
  hashToken, invalid, json, randomToken, readJson, validClientId, validModel, validSeed, validSeriesId,
} from './revive/_shared.js';

/** At most this many revive links per player per minute. */
const CREATE_LIMIT = 30;
const CREATE_WINDOW_MS = 60_000;

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: 'Revive service offline' }, 503);
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  const data = await readJson(request);
  if (!data) return invalid();
  const { clientId, seriesId = null, round, player, defeatedBy, seed } = data;
  if (!validClientId(clientId) || !validSeriesId(seriesId) || !Number.isInteger(round) || round < 1 || round > 10 ||
      !validModel(player) || !validModel(defeatedBy) || player === defeatedBy || !validSeed(seed)) return invalid();

  const now = Date.now();
  const recent = await env.DB.prepare(
    'SELECT count(*) AS n FROM revive_invites WHERE owner_id = ? AND created_at > ?',
  ).bind(clientId, now - CREATE_WINDOW_MS).first();
  if (Number(recent?.n ?? 0) >= CREATE_LIMIT) {
    return json({ error: 'Too many revive links — try again in a minute.' }, 429, { 'Retry-After': '60' });
  }

  const token = randomToken();
  const tokenHash = await hashToken(token);
  await env.DB.prepare(`INSERT INTO revive_invites
    (token_hash, owner_id, series_id, round, player, defeated_by, seed, created_at)
    VALUES(?,?,?,?,?,?,?,?)`)
    .bind(tokenHash, clientId, seriesId, round, player, defeatedBy, seed, now).run();
  return json({ token });
}
