import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { makeD1 } from './dev-api.mjs';
import worker from '../worker.js';

const request = (path, headers) => new Request('https://aitankarena.com' + path, { headers });

test('regional policy stays private, fails closed and respects browser signals', async () => {
  for (const [country, headers, mode] of [
    ['US', {}, 'basic'], ['AU', {}, 'basic'], ['NZ', {}, 'basic'], ['JP', {}, 'basic'],
    ['US', { 'Sec-GPC': '1' }, 'off'], ['AU', { DNT: '1' }, 'off'],
    ['DE', {}, 'ask'], ['GB', {}, 'ask'], ['CH', {}, 'ask'], ['XX', {}, 'ask'], [undefined, {}, 'ask'],
  ]) {
    const req = request('/api/analytics-policy', headers);
    if (country) req.cf = { country };
    const response = await worker.fetch(req, {});
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.deepEqual(await response.json(), { mode });
  }
});

test('daily totals count eligible requests without storing identifiers or query values', async t => {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec(readFileSync(new URL('../migrations/0007_daily_page_requests.sql', import.meta.url), 'utf8'));
  const env = { DB: makeD1(sql), ASSETS: { fetch: () => new Response('ok', { headers: { 'Content-Type': 'text/html' } }) } };
  const pending = [];
  const ctx = { waitUntil: p => pending.push(p) };
  for (const path of ['/', '/?utm_source=test', '/privacy', '/one-shot', '/?revive=short', '/replays?id=test', '/replays', '/zh/replays', '/pt-br/replays?id=test', '/private', '/assets/example.js']) {
    await worker.fetch(request(path, { Cookie: 'private=123', 'Sec-GPC': '1' }), env, ctx);
  }
  await worker.fetch(request('/', { 'Sec-Purpose': 'prefetch' }), env, ctx);
  await Promise.all(pending);
  const rows = sql.prepare('SELECT * FROM daily_page_requests ORDER BY page').all();
  assert.deepEqual(Object.keys(rows[0]), ['day','page','requests']);
  assert.deepEqual(rows.map(row => [row.page, row.requests]), [['/',2], ['/one-shot',1], ['/privacy',1]]);
});

test('the permanent introduction precedes the latest release and its date matches', () => {
  const html = readFileSync(new URL('../changelog.html', import.meta.url), 'utf8');
  const intro = 'AI Tank Arena has been online';
  assert.equal(html.split(intro).length, 2);
  assert.ok(html.indexOf('Last updated:') < html.indexOf(intro));
  assert.ok(html.indexOf(intro) < html.indexOf('<section class="log-entry'));
  assert.equal(html.match(/Last updated: ([^<]+)/)[1], html.match(/<time datetime="[^"]+">([^<]+)/)[1]);
});
