import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.js';
import { pages, pageMetadata } from './pages.mjs';
import { readFileSync } from 'node:fs';

const fetchPage = path => worker.fetch(new Request('https://aitankarena.com' + path), {
  ASSETS: {
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === '/404') return new Response(readFileSync('public/404.html'));
      if (url.pathname === '/missing' || url.pathname.startsWith('/api/')) return new Response(null, { status: 404 });
      return new Response('test', { headers: { 'Content-Type': path.endsWith('.js') ? 'text/javascript' : 'text/html' } });
    },
  },
});

test('404 body provides recovery links and leaves API errors alone', async () => {
  const missing = await fetchPage('/missing');
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('X-Robots-Tag'), 'noindex');
  assert.match(await missing.text(), /href="\/ai-tank-rankings"/);
  assert.equal(await (await fetchPage('/api/missing')).text(), '');
});

test('only hashed assets receive long caching, private pages cannot be indexed', async () => {
  const hashed = await fetchPage('/assets/app-ab1de_78.js');
  assert.match(hashed.headers.get('Cache-Control'), /immutable/);
  for (const path of ['/assets/app.js', '/', '/privacy']) {
    assert.doesNotMatch((await fetchPage(path)).headers.get('Cache-Control') || '', /immutable/);
  }
  for (const path of ['/?revive=test', '/replays?id=test', '/zh/replays?id=test']) {
    const res = await fetchPage(path);
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
    assert.equal(res.headers.get('X-Robots-Tag'), 'noindex');
  }
});

test('public pages have complete cards and the replay library skips analytics', () => {
  const routes = pages('.');
  assert.ok(routes.some(p => p.slug === 'replays'));
  for (const { file, slug } of routes) {
    const html = readFileSync(file, 'utf8');
    const render = production => pageMetadata(production).transformIndexHtml.handler(html, { filename: file });
    const tags = render(true);
    for (const key of ['og:title','og:image','og:description','og:url','twitter:title','twitter:card','twitter:image','twitter:description']) {
      const count = tags.filter(t => (t.attrs.name || t.attrs.property) === key).length;
      assert.equal(count + html.split('="' + key + '"').length - 1, 1, file + ' ' + key);
    }
    assert.equal(tags.some(t => t.tag === 'script'), slug !== 'replays');
    assert.ok(!render(false).some(t => t.tag === 'script'));
  }
});

test('One Shot is a public page with a stable canonical path', async () => {
  assert.ok(pages('.').some(page => page.slug === 'one-shot'));
  assert.match(readFileSync('index.html', 'utf8'), /href="\.\/one-shot"/);
  for (const path of ['/one-shot.html', '/one-shot/']) {
    const response = await fetchPage(path);
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('Location'), 'https://aitankarena.com/one-shot');
  }
});
