import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Track page content, not analytics, CSS, build settings or live player data.
const replay = ['src/replay*.ts', 'src/config.ts'];
const sources = {
  index: ['src/*.ts', ':(exclude)src/rankings.ts', ':(exclude)src/replay-pages.ts', 'public/og/home.jpg'],
  'ai-tank-rankings': ['src/rankings.ts', 'src/config.ts', 'functions/api/rankings.js'],
  'kill-cam': [...replay, 'public/ricochet.json'],
  replays: replay,
};

export function renderSitemap(root, production = false) {
  const template = readFileSync(join(root, 'public/sitemap.xml'), 'utf8');
  const git = (...args) => execFileSync('git', args, {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000,
  }).trim();

  try {
    // Shallow boundaries look like commits that added every file.
    if (git('rev-parse', '--is-shallow-repository') === 'true') {
      if (!production) return template;
      git('fetch', '--unshallow', '--no-tags', 'origin', git('rev-parse', 'HEAD'));
      if (git('rev-parse', '--is-shallow-repository') === 'true') throw new Error('Incomplete history');
    }
    return template.replace(/<loc>https:\/\/aitankarena\.com\/([a-z0-9-]*)<\/loc>/g, (loc, slug) => {
      const page = slug || 'index';
      const date = git('log', '-1', '--format=%cI', '--', page + '.html',
        'scripts/structured-data.ts', ...(sources[page] ?? []));
      return date ? loc + '\n    <lastmod>' + date + '</lastmod>' : loc;
    });
  } catch (error) {
    if (production) throw error;
    console.warn('Git history unavailable. Omitting sitemap dates.');
    return template;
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
    writeBundle({ dir }) {
      if (this.environment.name !== 'client') return;
      const xml = renderSitemap(this.environment.config.root, mode === 'worker');
      writeFileSync(join(dir, 'sitemap.xml'), xml);
    },
  };
}
