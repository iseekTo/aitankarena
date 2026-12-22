import { execFileSync } from 'node:child_process';
import { languages, localizedSlugs } from './i18n.mjs';
import { pages } from './pages.mjs';

// Track page content, not analytics, CSS, build settings or live player data.
const replay = ['src/replay*.ts', 'src/config.ts'];
const sources = {
  index: ['scripts/home-schema.mjs', 'src/*.ts', ':(exclude)src/one-shot.ts', ':(exclude)src/puzzles.ts', ':(exclude)src/shot-stats.ts', ':(exclude)src/rankings.ts', ':(exclude)src/my-stats.ts', ':(exclude)src/replay-pages.ts', 'public/og/home.jpg'],
  'one-shot': ['src/i18n.ts', 'src/one-shot.ts', 'src/shot-stats.ts', 'src/puzzles.ts', 'src/physics.ts', 'src/config.ts', 'src/guide.ts'],
  'ai-tank-rankings': ['src/rankings.ts', 'src/config.ts', 'functions/api/rankings.js', 'src/leaderboard.ts', 'functions/api/leaderboard.js'],
  'kill-cam': [...replay, 'public/ricochet.json'],
  replays: replay,
};

export function renderSitemap(root, production = false) {
  const routes = pages(root).flatMap(page => {
    if (!localizedSlugs.includes(page.slug)) return [page];
    return languages.map(([, ,prefix])=>({...page,url:'https://aitankarena.com/'+prefix+page.slug,localized:'locales/'+(prefix.slice(0,-1)||'en')+'.json'}));
  });
  const xml = lastModified => {
    const rows = routes.map(({ slug, url, file, localized }) => {
      const date = lastModified(slug || 'index', file, localized);
      const stamp = date ? '\n    <lastmod>' + date + '</lastmod>' : '';
      return `  <url>\n    <loc>${url}</loc>${stamp}\n  </url>`;
    });
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
      + rows.join('\n') + '\n</urlset>\n';
  };
  const git = (...args) => execFileSync('git', args, {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000,
  }).trim();

  try {
    // Shallow boundaries look like commits that added every file.
    if (git('rev-parse', '--is-shallow-repository') === 'true') {
      if (!production) return xml(() => null);
      git('fetch', '--unshallow', '--no-tags', 'origin', git('rev-parse', 'HEAD'));
      if (git('rev-parse', '--is-shallow-repository') === 'true') throw new Error('Incomplete history');
    }
    return xml((page, file, localized) => git('log', '-1', '--format=%cI', '--', file,
      'scripts/pages.mjs', 'scripts/structured-data.mjs', 'scripts/i18n.mjs', ...(localized ? [localized] : []), ...(sources[page] ?? [])));
  } catch (error) {
    if (production) throw error;
    console.warn('Git history unavailable. Omitting sitemap dates.');
    return xml(() => null);
  }
}

export function sitemap(mode) {
  return {
    name: 'site-sitemap',
    configureServer(server) {
      server.middlewares.use('/sitemap.xml', (_req, res) => {
        res.setHeader('Content-Type', 'application/xml');
        res.end(renderSitemap(server.config.root));
      });
    },
    generateBundle() {
      if (this.environment.name !== 'client') return;
      const xml = renderSitemap(this.environment.config.root, mode === 'worker');
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: xml });
    },
  };
}
