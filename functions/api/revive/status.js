import { invalid, json, validClientId } from '../revive/_shared.js';

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: 'Revive service offline' }, 503);
  if (request.method !== 'GET') return new Response(null, { status: 405 });
  const clientId = new URL(request.url).searchParams.get('clientId');
  if (!validClientId(clientId)) return invalid();
  const row = await env.DB.prepare(`SELECT count(*) AS pending
    FROM revive_claims WHERE owner_id=? AND used_at IS NULL`).bind(clientId).first();
  return json({ pending: Number(row?.pending ?? 0) });
}
