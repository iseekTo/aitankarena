export const models = ['gpt', 'claude', 'deepseek', 'gemini', 'grok'];

export const MODEL_NAMES = {
  gpt: 'GPT', claude: 'Claude', deepseek: 'DeepSeek', gemini: 'Gemini', grok: 'Grok',
};

export const json = (body, status = 200, extraHeaders = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders },
});

export const invalid = () => json({ error: 'Invalid request' }, 400);

export function allowedOrigin(request) {
  const origin = request.headers.get('origin');
  return !origin || origin === new URL(request.url).origin;
}

export function validClientId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9._:-]{16,100}$/.test(value);
}

export function validToken(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{24,128}$/.test(value);
}

export function validModel(value) {
  return models.includes(value);
}

export function validSeriesId(value) {
  return value === null || (typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value));
}

export function validSeed(value) {
  return Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
}

export async function hashToken(token) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Read a small JSON body. We read the text ourselves instead of trusting
 * Content-Length: chunked requests have no such header and could otherwise
 * make `request.json()` buffer an unbounded payload.
 */
export async function readJson(request, maxBytes = 1600) {
  if (!allowedOrigin(request) || !request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return null;
  const text = await request.text().catch(() => null);
  if (text === null) return null;
  if (new TextEncoder().encode(text).byteLength > maxBytes) return null;
  try { return JSON.parse(text); } catch { return null; }
}

/** Copy used for the link preview (social crawlers) and the shared text. */
export function reviveCopy(defeatedBy) {
  const killer = MODEL_NAMES[defeatedBy] ?? 'An AI tank';
  return {
    title: `${killer} got me again! Only 1 of 5 tanks survives this maze.`,
    description: 'I got defeated again — these AI tanks are too strong. Click to revive me, then try the same maze. One hit kills, one tank survives.',
    imageAlt: `${killer} got me again in AI Tank Arena — click to revive me`,
  };
}
