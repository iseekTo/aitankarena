import { isPublicPagePath } from './_middleware.js';

// Conservative rollout of reduced, cookieless measurement. Unlisted and
// unknown locations stay opt-in. Only send the mode to the client.
const basicMarkets = new Set(['US', 'AU', 'NZ', 'JP']);

export function analyticsPolicy(request) {
  const blocked = request.headers.get('Sec-GPC') === '1' || request.headers.get('DNT') === '1';
  const basic = basicMarkets.has(request.cf?.country) && request.cf?.isEUCountry !== '1';
  return Response.json({ mode: blocked ? 'off' : basic ? 'basic' : 'ask' }, {
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

export function countPage(request, response, db, ctx) {
  if (!db || !ctx || request.method !== 'GET' || ![200, 304].includes(response.status)) return;
  const url = new URL(request.url);
  if (url.origin !== 'https://aitankarena.com' || !isPublicPagePath(url.pathname)) return;
  if (url.pathname.endsWith('/replays') || url.searchParams.has('revive')) return;
  const dest = request.headers.get('Sec-Fetch-Dest');
  if (dest && dest !== 'document') return;
  if (['Purpose', 'Sec-Purpose'].some(h => /prefetch|prerender/i.test(request.headers.get(h) || ''))) return;
  if (response.status === 200 && !response.headers.get('Content-Type')?.includes('text/html')) return;
  const day = new Date().toISOString().slice(0, 10);
  ctx.waitUntil(db.prepare(`
    INSERT INTO daily_page_requests(day,page,requests) VALUES (?, ?, 1)
    ON CONFLICT(day,page) DO UPDATE SET requests = requests + 1
  `).bind(day, url.pathname).run().catch(() => console.warn('Daily page total unavailable')));
}
