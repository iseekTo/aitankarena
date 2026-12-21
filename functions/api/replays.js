const lifetime = 30 * 86400;
const clipLimit = 128 * 1024;
const roundLimit = 4 * 1024 * 1024;

// Keep the same TEXT column and support older uncompressed short clips.
async function packRound(json) {
  const stream = new Response(json).body.pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return 'gz:' + btoa(binary);
}

function replayResponse(payload) {
  const body = payload.startsWith('gz:')
    ? new Response(Uint8Array.from(atob(payload.slice(3)), (c) => c.charCodeAt(0))).body.pipeThrough(
        new DecompressionStream('gzip'),
      )
    : payload;
  return new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}
const reply = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const tank = (i) => Number.isInteger(i) && i >= 0 && i < 5;
const point = (p) => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(n) && n >= 0 && n <= 840);
const tuples = (rows, size, max) =>
  Array.isArray(rows) &&
  rows.length <= max &&
  rows.every(
    (row) =>
      Array.isArray(row) &&
      row.length === size &&
      row.every((n) => Number.isSafeInteger(n) && Math.abs(n) <= 0xffffffff),
  );

export function validReplay(c) {
  if (
    !c ||
    ![1, 2].includes(c.v) ||
    !Number.isInteger(c.seed) ||
    c.seed < 0 ||
    c.seed > 0xffffffff ||
    !tank(c.player) ||
    typeof c.portrait !== 'boolean' ||
    !Array.isArray(c.frames) ||
    !c.frames.length
  )
    return false;
  const round = c.v === 2;
  const keys = [
    'v',
    'seed',
    'portrait',
    'player',
    'frames',
    ...(round ? ['kills'] : ['killer', 'victim', 'bullet', 'from', 'via', 'hit', 'multi']),
  ];
  if (Object.keys(c).some((k) => !keys.includes(k))) return false;
  if (round) {
    if (
      !Number.isInteger(c.kills) ||
      c.kills < 0 ||
      c.kills > 4 ||
      c.frames.length > 3700 ||
      c.frames.length < 2 ||
      c.frames[0]?.t > 20
    )
      return false;
  } else if (
    c.frames.length > 185 ||
    !tank(c.killer) ||
    !tank(c.victim) ||
    c.killer === c.victim ||
    ![c.killer, c.victim].includes(c.player) ||
    !Number.isSafeInteger(c.bullet) ||
    typeof c.multi !== 'boolean' ||
    !point(c.from) ||
    !point(c.hit) ||
    (c.via !== undefined && !point(c.via))
  )
    return false;
  let previous = -1;
  for (const f of c.frames) {
    if (
      !f ||
      Object.keys(f).length !== 4 ||
      !Number.isInteger(f.t) ||
      f.t <= previous ||
      f.t > 180000 ||
      !tuples(f.tanks, 8, 5) ||
      f.tanks.length !== 5 ||
      !tuples(f.shots, 6, 100) ||
      !f.shots.every((b) => tank(b[1])) ||
      !tuples(f.items, 3, 10) ||
      !f.items.every((p) => p[0] >= 0 && p[0] < 3)
    )
      return false;
    previous = f.t;
  }
  if (round) {
    return previous <= 122000 && c.frames.at(-1).tanks.every((t, i) => t[3] === Number(i === c.player));
  }
  return previous - c.frames[0].t <= 3000 && !c.frames.at(-1).tanks[c.victim][3];
}

export async function onRequest({ request, env }) {
  const db = env.DB,
    url = new URL(request.url),
    now = Math.floor(Date.now() / 1000);
  if (!db) return reply({ error: 'Unavailable' }, 503);
  if (request.method === 'GET') {
    const id = url.searchParams.get('id');
    if (!id || !/^[a-f0-9]{32}$/.test(id)) return reply({ error: 'Invalid link' }, 400);
    const row = await db
      .prepare('SELECT payload FROM replays WHERE id=? AND created>?')
      .bind(id, now - lifetime)
      .first();
    return row ? replayResponse(row.payload) : reply({ error: 'Expired or missing' }, 404);
  }
  if (request.method !== 'POST') return reply({ error: 'Method' }, 405);
  if (request.headers.get('Origin') && request.headers.get('Origin') !== url.origin)
    return reply({ error: 'Origin' }, 403);
  if (request.headers.get('Content-Type') !== 'application/json' || !request.body)
    return reply({ error: 'Expected JSON' }, 415);
  const round = url.searchParams.get('kind') === 'win';
  const limit = round ? roundLimit : clipLimit;
  const reader = request.body.getReader();
  let size = 0,
    payload = '';
  const decoder = new TextDecoder();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      return reply({ error: 'Too large' }, 413);
    }
    payload += decoder.decode(value, { stream: true });
  }
  payload += decoder.decode();
  try {
    const clip = JSON.parse(payload);
    if (!validReplay(clip) || round !== (clip.v === 2)) return reply({ error: 'Invalid clip' }, 400);
  } catch {
    return reply({ error: 'Invalid JSON' }, 400);
  }
  if (round) {
    payload = await packRound(payload);
    if (payload.length > 1500000) return reply({ error: 'Too large' }, 413);
  }
  const id = crypto.randomUUID().replaceAll('-', '');
  const addr = request.headers.get('CF-Connecting-IP') || 'local';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(Math.floor(now / 86400) + '/' + addr));
  const bucket = btoa(String.fromCharCode(...new Uint8Array(digest)));
  const result = await db
    .prepare(
      `INSERT INTO replays(id,payload,created,bucket)
    SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM replays WHERE bucket=? AND created>?) < 20`,
    )
    .bind(id, payload, now, bucket, bucket, now - 3600)
    .run();
  if (!result.meta.changes) return reply({ error: 'Please try later' }, 429);
  await db
    .prepare('DELETE FROM replays WHERE id IN (SELECT id FROM replays WHERE created<=? LIMIT 50)')
    .bind(now - lifetime)
    .run();
  return reply({ id }, 201);
}
