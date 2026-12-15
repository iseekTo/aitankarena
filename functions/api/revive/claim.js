import { hashToken, invalid, json, readJson, validClientId, validToken } from '../revive/_shared.js';

/** A claimant can unlock at most this many links per minute. */
const CLAIM_LIMIT = 30;
const CLAIM_WINDOW_MS = 60_000;

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: 'Revive service offline' }, 503);
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  const data = await readJson(request);
  if (!data || !validToken(data.token) || !validClientId(data.clientId)) return invalid();

  const tokenHash = await hashToken(data.token);
  const invite = await env.DB.prepare(
    'SELECT token_hash, owner_id, player, defeated_by, round FROM revive_invites WHERE token_hash = ?',
  ).bind(tokenHash).first();
  if (!invite) return json({ error: 'Invite unavailable' }, 404);
  const meta = { killer: invite.defeated_by, player: invite.player, round: invite.round };
  if (invite.owner_id === data.clientId) {
    return json({ ...meta, reason: 'self', error: 'That is your own revive link — send it to a friend.' }, 409);
  }

  const now = Date.now();
  const recent = await env.DB.prepare(
    'SELECT count(*) AS n FROM revive_claims WHERE claimant_id = ? AND claimed_at > ?',
  ).bind(data.clientId, now - CLAIM_WINDOW_MS).first();
  if (Number(recent?.n ?? 0) >= CLAIM_LIMIT) {
    return json({ error: 'Too many revive links opened — try again in a minute.' }, 429, { 'Retry-After': '60' });
  }

  // invite_hash is the primary key, so only the first visitor can claim a link.
  // The insert is the linearization point: two simultaneous clicks still yield
  // exactly one credit.
  const claim = await env.DB.prepare(`INSERT INTO revive_claims
    (invite_hash, owner_id, claimant_id, claimed_at)
    VALUES(?,?,?,?) ON CONFLICT(invite_hash) DO NOTHING`)
    .bind(tokenHash, invite.owner_id, data.clientId, now).run();
  if (!claim.meta.changes) return json({ claimed: false, ...meta });
  await env.DB.prepare('UPDATE revive_invites SET claimed_at = ? WHERE token_hash = ? AND claimed_at IS NULL')
    .bind(now, tokenHash).run();
  return json({ claimed: true, ...meta });
}
