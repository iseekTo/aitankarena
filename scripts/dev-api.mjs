// Vite dev/preview middleware for the Cloudflare Functions API.
//
// `npm run dev` serves the Vite app but not the Worker entry point, so the
// /api/* routes used to 404 locally. This plugin mounts the SAME handlers that
// worker.js uses and gives them a small D1-shaped adapter over Node's built-in
// SQLite, seeded from the real migrations. It is development-only: production
// requests keep going through worker.js + Cloudflare D1.
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB_FILE = resolve(ROOT, '.cloudflare', 'dev-d1.sqlite');
const MIGRATIONS = ['0001_rankings.sql', '0002_revives.sql', '0003_leaderboard.sql', '0004_leaderboard_name.sql', '0005_daily_wins.sql', '0006_replays.sql', '0007_daily_page_requests.sql', '0008_player_renames.sql', '0009_one_shot.sql'];

/** Minimal D1 facade: prepare().bind().first/all/run plus batch/exec. */
export function makeD1(sqlite) {
  const statement = (sql) => {
    let params = [];
    const api = {
      bind(...values) { params = values; return api; },
      async first() { return sqlite.prepare(sql).get(...params) ?? null; },
      async all() { return { results: sqlite.prepare(sql).all(...params), success: true }; },
      async run() {
        const result = sqlite.prepare(sql).run(...params);
        return { meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) }, success: true };
      },
    };
    return api;
  };
  return {
    prepare: statement,
    async batch(statements) { return Promise.all(statements.map((item) => item.all())); },
    async exec(sql) { sqlite.exec(sql); return { count: 0, duration: 0 }; },
  };
}

async function createDevApi() {
  const { DatabaseSync } = await import('node:sqlite');
  mkdirSync(dirname(DB_FILE), { recursive: true });
  const sqlite = new DatabaseSync(DB_FILE);
  sqlite.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  for (const file of MIGRATIONS) sqlite.exec(readFileSync(resolve(ROOT, 'migrations', file), 'utf8'));

  const env = { DB: makeD1(sqlite) };
  const handlers = new Map([
    ['/api/one-shot', (await import('../functions/api/one-shot.js')).onRequest],
    ['/api/replays', (await import('../functions/api/replays.js')).onRequest],
    ['/api/rankings', (await import('../functions/api/rankings.js')).onRequest],
    ['/api/leaderboard', (await import('../functions/api/leaderboard.js')).onRequest],
    ['/api/revive', (await import('../functions/api/revive.js')).onRequest],
    ['/api/revive/claim', (await import('../functions/api/revive/claim.js')).onRequest],
    ['/api/revive/status', (await import('../functions/api/revive/status.js')).onRequest],
    ['/api/revive/use', (await import('../functions/api/revive/use.js')).onRequest],
  ]);

  return async function apiMiddleware(req, res, next) {
    let pathname;
    try { pathname = new URL(req.url ?? '/', 'http://localhost').pathname; } catch { return next(); }
    if (!pathname.startsWith('/api/')) return next();

    const handler = handlers.get(pathname);
    if (!handler) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    try {
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value === undefined || key === 'host') continue;
        if (Array.isArray(value)) for (const part of value) headers.append(key, part);
        else headers.set(key, value);
      }
      let body;
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const buffer = Buffer.concat(chunks);
        if (buffer.length) body = buffer;
      }
      const url = `http://${req.headers.host ?? 'localhost:5173'}${req.url}`;
      const request = new Request(url, { method: req.method, headers, body });
      const response = await handler({ request, env });
      res.statusCode = response.status;
      response.headers.forEach((value, key) => {
        try { res.setHeader(key, value); } catch { /* hop-by-hop headers */ }
      });
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.error('[dev-api]', error);
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Dev API error', message: String(error?.message ?? error) }));
    }
  };
}

/** Vite plugin; hooks only run for dev and preview servers, never for builds. */
export function devApi() {
  return {
    name: 'aitankarena-dev-api',
    async configureServer(server) {
      server.middlewares.use(await createDevApi());
    },
    async configurePreviewServer(server) {
      server.middlewares.use(await createDevApi());
    },
  };
}
