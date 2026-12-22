import { onRequest as oneShot } from './functions/api/one-shot.js';
import { analyticsPolicy, countPage } from './functions/traffic.js';
import { onRequest as replays } from './functions/api/replays.js';
import { onRequest as canonical } from './functions/_middleware.js';
import { onRequest as rankings } from './functions/api/rankings.js';
import { onRequest as leaderboard } from './functions/api/leaderboard.js';
import { onRequest as invite } from './functions/api/revive.js';
import { onRequest as claim } from './functions/api/revive/claim.js';
import { onRequest as status } from './functions/api/revive/status.js';
import { onRequest as use } from './functions/api/revive/use.js';
import { hashToken, reviveCopy, validToken } from './functions/api/revive/_shared.js';

const routes = new Map([
  ['/api/one-shot', oneShot],
  ['/api/replays', replays],
  ['/api/rankings', rankings],
  ['/api/leaderboard', leaderboard],
  ['/api/revive', invite],
  ['/api/revive/claim', claim],
  ['/api/revive/status', status],
  ['/api/revive/use', use],
]);

/**
 * A revive link opened by a friend gets killer-specific link-preview metadata.
 * Crawlers never run our JS, so the card has to be rewritten on the server.
 * Looking the token up here is read-only: the actual revive is claimed by the
 * page after it knows the visitor's client id (so preview bots and the owner
 * can't consume the link).
 */
async function revivePreview(request, env) {
  if (request.method !== 'GET' || !env.DB) return null;
  const url = new URL(request.url);
  if (url.pathname !== '/' && url.pathname !== '/index.html') return null;
  const token = url.searchParams.get('revive');
  if (!token || !validToken(token)) return null;
  const invite = await env.DB.prepare('SELECT defeated_by FROM revive_invites WHERE token_hash = ?')
    .bind(await hashToken(token)).first().catch(() => null);
  return invite || null;
}

async function revivePage(request, env, invite) {
  const asset = await env.ASSETS.fetch(request);
  if (!asset.ok) return asset;
  const type = asset.headers.get('content-type') || '';
  if (!type.includes('text/html')) return asset;

  const copy = reviveCopy(invite.defeated_by);
  const origin = new URL(request.url).origin;
  const image = `${origin}/og/revive-${invite.defeated_by}.jpg`;
  const pageUrl = new URL(request.url).href;
  const setMeta = (attr) => ({
    element(el) { el.setAttribute('content', attr); },
  });
  const transformed = new HTMLRewriter()
    .on('title', { element(el) { el.setInnerContent(copy.title); } })
    .on('meta[name="description"]', setMeta(copy.description))
    .on('meta[property="og:title"]', setMeta(copy.title))
    .on('meta[property="og:description"]', setMeta(copy.description))
    .on('meta[property="og:image"]', setMeta(image))
    .on('meta[property="og:image:alt"]', setMeta(copy.imageAlt))
    .on('meta[property="og:url"]', setMeta(pageUrl))
    .on('meta[name="twitter:title"]', setMeta(copy.title))
    .on('meta[name="twitter:description"]', setMeta(copy.description))
    .on('meta[name="twitter:image"]', setMeta(image))
    .on('meta[name="twitter:image:alt"]', setMeta(copy.imageAlt))
    .on('link[rel="canonical"]', { element(el) { el.setAttribute('href', pageUrl); } })
    .transform(asset);

  const headers = new Headers(transformed.headers);
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Robots-Tag', 'noindex');
  headers.set('Referrer-Policy', 'no-referrer');
  return new Response(transformed.body, { status: transformed.status, statusText: transformed.statusText, headers });
}

async function serveAsset(request, env, url) {
  const asset = await env.ASSETS.fetch(request);
  if (request.method !== 'GET' && request.method !== 'HEAD') return asset;
  if (asset.status === 404 && !url.pathname.startsWith('/api/') && !url.pathname.startsWith('/assets/')) {
    const page = await env.ASSETS.fetch(new Request(new URL('/404', url), { method: request.method }));
    if (page.ok) return new Response(page.body, {
      status: 404,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
    });
  }
  const headers = new Headers(asset.headers);
  if (asset.ok && /^\/assets\/[^/]+-[\w-]{8}\.(js|css|woff2|png|jpg|webp|svg)$/.test(url.pathname)) {
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (headers.get('Content-Type')?.includes('text/html')) {
    headers.set('Referrer-Policy', 'origin');
    if (url.searchParams.has('revive') || (url.pathname.endsWith('/replays') && url.searchParams.has('id'))) {
      headers.set('X-Robots-Tag', 'noindex');
      headers.set('Cache-Control', 'no-store');
    }
  } else return asset;
  return new Response(asset.body, { status: asset.status, headers });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const route = routes.get(url.pathname);
    const invite = route ? null : await revivePreview(request, env).catch(() => null);
    return canonical({ request, async next() {
      if (url.pathname === '/api/analytics-policy') return analyticsPolicy(request);
      if (route) return route({ request, env });
      // Fetch the clean URL internally so Naver receives the file without a 307.
      if (url.pathname === '/naver2687373f4597cab1a15d26c90ff3f688.html') {
        url.pathname = url.pathname.slice(0, -5);
        return env.ASSETS.fetch(new Request(url, request));
      }
      if (invite) return revivePage(request, env, invite);
      const response = await serveAsset(request, env, url);
      countPage(request, response, env.DB, ctx);
      return response;
    } });
  },
};
