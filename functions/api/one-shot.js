const reply = (data, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store' },
});

export async function onRequest({ request, env }) {
  const readOnly = request.method === 'GET';
  if (!readOnly && request.method !== 'POST') return reply({error:'Method not allowed'},405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return reply({error:'Invalid origin'},403);
  if (!readOnly && (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json' ||
      Number(request.headers.get('Content-Length')) > 512)) return reply({error:'Invalid request'},400);
  const {board, participant, shots} = readOnly
    ? {board:new URL(request.url).searchParams.get('board')}
    : await request.json().catch(() => null) ?? {};
  const daily = board === 'daily-' + Math.floor(Date.now()/86400000);
  if (!daily ||
      (!readOnly && (typeof participant !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(participant) ||
      !Number.isInteger(shots) || shots < 0 || shots > 5))) return reply({error:'Invalid result'},400);
  try {
    // Zero means started. A delayed start cannot overwrite a solve.
    const db = env.DB;
    const counts = await results(db, board, readOnly, participant, shots);
    const bins = Array(6).fill(0);
    for (const row of counts.results) bins[row.shots] = row.n;
    return reply({bins});
  } catch {
    return reply({error:'Results unavailable'},503);
  }
}

// Workers Builds does not apply D1 migrations. Bootstrap only a missing results
// table, then retry the same idempotent operation once, even on concurrent starts.
async function results(db, board, readOnly, participant, shots) {
  try {
    return await queryResults(db, board, readOnly, participant, shots);
  } catch (error) {
    if (!/no such table: (?:main\.)?one_shot_results\b/i.test(error.message)) throw error;
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS one_shot_results (
        board TEXT NOT NULL,
        participant TEXT NOT NULL,
        shots INTEGER NOT NULL CHECK(shots BETWEEN 0 AND 5),
        PRIMARY KEY (board, participant)
      ) WITHOUT ROWID`),
      db.prepare('CREATE INDEX IF NOT EXISTS one_shot_distribution ON one_shot_results(board, shots)'),
    ]);
    return queryResults(db, board, readOnly, participant, shots);
  }
}

async function queryResults(db, board, readOnly, participant, shots) {
  const query = db.prepare('SELECT shots,COUNT(*) AS n FROM one_shot_results WHERE board=? GROUP BY shots').bind(board);
  return readOnly ? await query.all() : (await db.batch([
    db.prepare(`INSERT INTO one_shot_results(board,participant,shots) VALUES(?,?,?)
        ON CONFLICT(board,participant) DO UPDATE SET shots=excluded.shots
        WHERE excluded.shots > 0 AND shots=0`)
        .bind(board,participant,shots),
    query,
  ]))[1];
}
