// Keep old duplicated language links usable without adding indexable aliases.
export function normalizedPath(path) {
  const clean = path.replace(/^\/(es|pt-br|ko|zh)(?:\/\1)+(?=\/|$)/, '/$1');
  return localizedPath(clean) ?? clean;
}

const localized = /^\/(es|pt-br|ko|zh)(?:\/(?:(index|one-shot|replays|kill-cam|ai-tank-rankings)(?:\.html)?\/?)?)?$/;
function localizedPath(path) {
  const match = localized.exec(path);
  if (match) return '/'+match[1]+'/'+(match[2] && match[2]!=='index'?match[2]:'');
}

const pages = /^\/(one-shot|my-stats|replays|kill-cam|privacy|terms|contact|changelog|gpt-vs-claude-game|fun-ai-benchmark-games|ai-tank-rankings)(?:\.html|\/)?$/;

export function isPublicPagePath(path) {
  return path === '/' || localizedPath(path) === path || (path !== '/my-stats' && pages.exec(path)?.[1] === path.slice(1));
}

export function onRequest({ request, next }) {
  const url = new URL(request.url);
  const match = url.pathname.match(pages);
  if (url.hostname === 'www.aitankarena.com') url.hostname = 'aitankarena.com';
  if (url.hostname === 'aitankarena.com') url.protocol = 'https:';
  url.pathname = normalizedPath(url.pathname);
  if (match) url.pathname = '/' + match[1];
  if (url.pathname === '/index.html') url.pathname = '/';
  return url.href === request.url ? next() : Response.redirect(url, 308);
}
