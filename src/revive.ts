import { trackEvent } from './events';
import type { ModelId } from './config';

const CLIENT_ID_KEY = 'ata.revive.client.v1';
const ACTIVE_KEY = 'ata.revive.active.v1';
const MODELS: ModelId[] = ['gpt', 'claude', 'deepseek', 'gemini', 'grok'];

export interface ReviveInviteInput {
  clientId: string;
  seriesId: string | null;
  round: number;
  player: ModelId;
  defeatedBy: ModelId;
  seed: number;
}

export interface ReviveInvite {
  token: string;
}

export interface ReviveStatus {
  pending: number;
}

/** The bits of the invite the invited friend is allowed to see. */
export interface ReviveInviteMeta {
  killer: ModelId;
  player: ModelId;
  round: number;
}

export type ReviveClaimStatus = 'claimed' | 'already' | 'self' | 'invalid' | 'rate_limited' | 'offline';

export interface ReviveClaimResult {
  status: ReviveClaimStatus;
  meta?: ReviveInviteMeta;
}

function randomId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export function getReviveClientId(): string {
  try {
    const existing = localStorage.getItem(CLIENT_ID_KEY);
    if (existing) return existing;
    const created = randomId();
    localStorage.setItem(CLIENT_ID_KEY, created);
    return created;
  } catch {
    return randomId();
  }
}

export function markReviveActive() {
  try { localStorage.setItem(ACTIVE_KEY, '1'); } catch { /* storage disabled */ }
}

export function hasReviveActivity(): boolean {
  try { return localStorage.getItem(ACTIVE_KEY) === '1'; } catch { return false; }
}

export function readReviveToken(): string | null {
  const raw = new URLSearchParams(location.search).get('revive');
  return raw && /^[A-Za-z0-9_-]{24,128}$/.test(raw) ? raw : null;
}

/**
 * `roundSeed(base, round)` is a bijection for a fixed round, so for any maze
 * seed R there is exactly one base seed B with roundSeed(B, 1) === R. The
 * revive link needs that B: the friend receives `?challenge=B` and our normal
 * challenge flow derives their first round as roundSeed(B, 1) = R, the exact
 * maze that just killed their friend. (Math.imul is mod 2^32; 2654435761 is
 * odd and 244002641 is its multiplicative inverse.)
 */
function challengeBaseForMazeRound(seed: number): number {
  return (Math.imul(((seed - 0x9e3779b1) >>> 0), 244002641) ^ 0x5bd1e995) >>> 0;
}

/** `mazeSeed` is roundSeed(series.seed, series.round) — the maze the player just played. */
export function reviveUrl(mazeSeed: number, token: string): string {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('revive', token);
  url.searchParams.set('challenge', challengeBaseForMazeRound(mazeSeed).toString(36));
  return url.toString();
}

export async function createReviveInvite(input: ReviveInviteInput): Promise<ReviveInvite | null> {
  const response = await fetch('/api/revive', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  }).catch(() => null);
  if (!response || !response.ok) return null;
  const data = await response.json().catch(() => null) as { token?: unknown } | null;
  if (!data || typeof data.token !== 'string') return null;
  trackEvent('revive_invite', { tank: input.player, round_number: input.round });
  return { token: data.token };
}

export async function claimReviveLink(token: string, clientId: string): Promise<ReviveClaimResult> {
  const response = await fetch('/api/revive/claim', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, clientId }),
  }).catch(() => null);
  if (!response) return { status: 'offline' };
  if (response.status === 429) return { status: 'rate_limited' };
  const data = await response.json().catch(() => null) as
    { claimed?: unknown; reason?: unknown; killer?: unknown; player?: unknown; round?: unknown } | null;
  const meta = data && MODELS.includes(data.killer as ModelId) && MODELS.includes(data.player as ModelId) &&
    typeof data.round === 'number'
    ? { killer: data.killer as ModelId, player: data.player as ModelId, round: data.round }
    : undefined;
  if (response.status === 404) return { status: 'invalid' };
  if (response.status === 409 && data?.reason === 'self') return { status: 'self', meta };
  if (!response.ok) return { status: 'offline' };
  if (data?.claimed === true) trackEvent('revive_claim');
  return { status: data?.claimed === true ? 'claimed' : 'already', meta };
}

export async function getReviveStatus(clientId: string): Promise<ReviveStatus | null> {
  const url = new URL('/api/revive/status', location.origin);
  url.searchParams.set('clientId', clientId);
  const response = await fetch(url, { cache: 'no-store' }).catch(() => null);
  if (!response || !response.ok) return null;
  const data = await response.json().catch(() => null) as { pending?: unknown } | null;
  return data && typeof data.pending === 'number' ? { pending: Math.max(0, Math.floor(data.pending)) } : null;
}

/** Consume one claimed revive. Returns null when the request itself fails. */
export async function useReviveCredit(clientId: string): Promise<{ used: boolean; pending: number } | null> {
  const response = await fetch('/api/revive/use', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId }),
  }).catch(() => null);
  if (!response || !response.ok) return null;
  const data = await response.json().catch(() => null) as { used?: unknown; pending?: unknown } | null;
  return {
    used: data?.used === true,
    pending: typeof data?.pending === 'number' ? Math.max(0, Math.floor(data.pending)) : 0,
  };
}
