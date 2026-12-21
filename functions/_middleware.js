const pages = /^\/(my-stats|replays|kill-cam|privacy|terms|contact|changelog|gpt-vs-claude-game|fun-ai-benchmark-games|ai-tank-rankings)(?:\.html|\/)?$/;

export function isPublicPagePath(path) {
  return path === '/' || (path !== '/my-stats' && pages.exec(path)?.[1] === path.slice(1));
}

export function onRequest({ request, next }) {
  const url = new URL(request.url);
  const match = url.pathname.match(pages);
  if (url.hostname === 'www.aitankarena.com') url.hostname = 'aitankarena.com';
  if (url.hostname === 'aitankarena.com') url.protocol = 'https:';
  if (match) url.pathname = '/' + match[1];
  if (url.pathname === '/index.html') url.pathname = '/';
  return url.href === request.url ? next() : Response.redirect(url, 308);
}
