import { invalid, json, readJson, validClientId } from '../revive/_shared.js';

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: 'Revive service offline' }, 503);
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  const data = await readJson(request);
  if (!data || !validClientId(data.clientId)) return invalid();

  // Pick and consume the oldest unclaimed credit in a single statement. If two
  // tabs race, only one UPDATE can flip used_at from NULL. An empty / failed
  // revive never consumes the credit, so a refresh cannot lose it.
  const now = Date.now();
  const result = await env.DB.prepare(`UPDATE revive_claims SET used_at = ?
    WHERE invite_hash = (
      SELECT invite_hash FROM revive_claims
      WHERE owner_id = ? AND used_at IS NULL
      ORDER BY claimed_at LIMIT 1
    ) AND used_at IS NULL`).bind(now, data.clientId).run();

  const row = await env.DB.prepare(
    'SELECT count(*) AS pending FROM revive_claims WHERE owner_id = ? AND used_at IS NULL',
  ).bind(data.clientId).first();
  return json({ used: result.meta.changes === 1, pending: Number(row?.pending ?? 0) });
}
