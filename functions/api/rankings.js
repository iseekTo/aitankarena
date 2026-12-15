const models = ['gpt', 'claude', 'deepseek', 'gemini', 'grok'];
const levels = ['easy', 'normal', 'hard'];
const speeds = [185, 275, 390];
const validNumber = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
const invalid = () => Response.json({ error: 'Invalid request' }, { status: 400 });

async function record(request, db) {
  if (request.headers.get('origin') !== new URL(request.url).origin ||
      request.headers.get('content-type') !== 'application/json' ||
      !validNumber(Number(request.headers.get('content-length') ?? -1), 1500)) return invalid();
  const data = await request.json().catch(() => null);
  if (!data) return invalid();
  const { series, round, player, winner, difficulty, speed, version, tanks } = data;
  if (typeof series !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(series) ||
      !validNumber(round, 10) || !round || !models.includes(player) || (winner !== null && !models.includes(winner)) ||
      !levels.includes(difficulty) || !speeds.includes(speed) || typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version) ||
      !Array.isArray(tanks) || tanks.length !== models.length || !tanks.every((tank, index) =>
        Array.isArray(tank) && tank.length === 3 && tank[0] === models[index] && validNumber(tank[1], 4) && validNumber(tank[2], 120050))) return invalid();
  const kills = tanks.reduce((sum, tank) => sum + tank[1], 0);
  if (winner ? kills !== 4 : kills > 5) return invalid();
  await db.prepare(`INSERT INTO rounds(series,turn,player,winner,difficulty,speed,version,tanks)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(series,turn) DO NOTHING`)
    .bind(series, round, player, winner, difficulty, speed, version, JSON.stringify(tanks)).run();
  return new Response(null, { status: 204 });
}

async function pickHighlight(env, day, rows) {
  const slot = Math.floor(Date.now() / 1800000);
  const claim = await env.DB.prepare(`INSERT INTO highlights(day,slot) VALUES(?,?)
    ON CONFLICT(day) DO UPDATE SET slot=excluded.slot, choice=NULL WHERE highlights.slot < excluded.slot`)
    .bind(day, slot).run();
  if (!claim.meta.changes) {
    return (await env.DB.prepare('SELECT choice FROM highlights WHERE day=?').bind(day).first())?.choice;
  }
  const result = await env.AI.run(env.SUMMARY_MODEL, {
    messages: [{ role: 'user', content: `Select the most interesting daily tank game statistic for readers. Return only 0 for human versus bot wins, 1 for human picks or 2 for bot wins. ${JSON.stringify(rows)}` }],
    max_tokens: 5,
  });
  const answer = result.response?.trim();
  if (!/^[012]$/.test(answer)) return null;
  await env.DB.prepare('UPDATE highlights SET choice=? WHERE day=? AND slot=?').bind(Number(answer), day, slot).run();
  return Number(answer);
}

export async function onRequest({ request, env }) {
  if (!env.DB) return Response.json({ error: 'Reporting offline' }, { status: 503 });
  if (request.method === 'POST') return record(request, env.DB);
  if (request.method !== 'GET') return new Response(null, { status: 405 });
  const query = new URL(request.url).searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const day = query.get('day') ?? today;
  const level = query.get('level') || '';
  const speed = query.get('speed') || '';
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day || day > today ||
      (level && !levels.includes(level)) || (speed && !speeds.includes(Number(speed)))) return invalid();
  const filter = `day=?1 AND (?2='' OR difficulty=?2) AND (?3='' OR speed=?3)`;
  const prepare = sql => env.DB.prepare(sql).bind(day, level, speed);
  const [totals, stats, versions] = await env.DB.batch([
    prepare(`SELECT count(*) rounds, count(*) FILTER(WHERE turn=10) completed,
      count(*) FILTER(WHERE winner=player) humans, count(*) FILTER(WHERE winner IS NULL) draws
      FROM rounds WHERE ${filter}`),
    prepare(`WITH entries AS (SELECT player, winner, json_extract(item.value,'$[0]') model,
      json_extract(item.value,'$[1]') kills, json_extract(item.value,'$[2]') survival
      FROM rounds,json_each(tanks) item WHERE ${filter})
      SELECT model, sum(player=model) picks, count(*) FILTER(WHERE player=model AND winner=model) humanWins,
      sum(player<>model) appearances, count(*) FILTER(WHERE player<>model AND winner=model) botWins,
      round(avg(kills) FILTER(WHERE player<>model),2) avgKills,
      round(avg(survival) FILTER(WHERE player<>model)/1000,1) avgSeconds FROM entries GROUP BY model`),
    prepare(`SELECT version, count(*) rounds, count(*) FILTER(WHERE winner=player) humans FROM rounds WHERE ${filter} GROUP BY version`),
  ]);
  const summary = totals.results[0];
  const rows = stats.results;
  let choice = null;
  if (env.AI && env.SUMMARY_MODEL && day === today && !level && !speed && summary.rounds >= 10) {
    choice = await pickHighlight(env, day, { summary, rows }).catch(() => null);
  }
  return Response.json({ day, summary, rows, versions: versions.results, choice }, {
    headers: { 'Cache-Control': 'public, max-age=15', 'X-Robots-Tag': 'noindex' },
  });
}
