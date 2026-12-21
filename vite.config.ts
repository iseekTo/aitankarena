import { defineConfig, loadEnv, type Plugin } from 'vite';
import { cloudflare } from '@cloudflare/vite-plugin';
import pkg from './package.json' with { type: 'json' };
import { MODELS } from './src/config.ts';
import { tankIcon } from './src/icons.ts';
import { devApi } from './scripts/dev-api.mjs';
import { sitemap } from './scripts/sitemap.mjs';
import { structuredData } from './scripts/structured-data.ts';

// Render the picker before the game bundle loads, using the same models as the game.
function tankPicker(): Plugin {
  const cards = MODELS.map((m, i) => `
    <button class="card" style="--c:${m.color}" data-i="${i}">
      <span class="card-top">${tankIcon(m, 56)}</span><span class="card-ribbon">SELECTED</span>
      <span class="card-name">${m.name}</span><span class="card-tag">${m.tag}</span>
      <span class="card-desc">${m.desc}</span>
      <span class="card-wins">All-time wins <b>0</b></span>
    </button>`).join('');
  return {
    name: 'tank-picker',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html.replace('<!-- tank-cards -->', cards);
      },
    },
  };
}

/**
 * Injects site analytics into every HTML page of the self-hosted build.
 * Skipped for the CrazyGames build (`--mode crazygames`) — portals don't allow third-party trackers.
 *
 *  - pvuv.ai     : always on for the website build
 *  - Google Analytics 4 : set VITE_GA_ID=G-XXXXXXXXXX in `.env` (or the host's env vars) to enable
 */
function analytics(mode: string, env: Record<string, string>): Plugin {
  return {
    name: 'site-analytics',
    apply: 'build', // not in `npm run dev`, so local testing doesn't pollute the stats
    transformIndexHtml(_html, ctx) {
      // Keep private replay identifiers out of third-party pageview URLs.
      if (mode === 'crazygames' || ctx.filename.endsWith('replays.html')) return [];
      const tags = [
        // pvuv.ai — page views / unique visitors
        {
          tag: 'script',
          attrs: { defer: true, src: 'https://www.pvuv.ai/f.js', 'data-site': 'KeH3zZ5H', 'data-api': 'https://in.pvuv.ai' },
          injectTo: 'head' as const,
        },
      ];
      const ga = env.VITE_GA_ID?.trim();
      if (ga && /^G-[A-Z0-9]+$/i.test(ga)) {
        // Google Analytics 4 (gtag.js)
        tags.push(
          { tag: 'script', attrs: { async: true, src: `https://www.googletagmanager.com/gtag/js?id=${ga}` } as never, injectTo: 'head' },
          {
            tag: 'script',
            children: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${ga}');`,
            injectTo: 'head',
          } as never,
        );
      }
      return tags;
    },
  };
}

// Relative base so the build works on aitankarena.com and inside portal iframes (CrazyGames etc.)
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    base: './',
    define: { __ARENA_VERSION__: JSON.stringify(pkg.version) },
    plugins: [tankPicker(), mode !== 'crazygames' && [structuredData(), sitemap(mode)], analytics(mode, env), mode === 'worker' && cloudflare(), mode !== 'worker' && devApi()],
    environments: { client: { build: {
      target: 'es2020',
      assetsInlineLimit: 0,
      rollupOptions: {
        input: {
          main: 'index.html',
          ...(mode === 'crazygames' ? {} : { replays: 'replays.html', 'kill-cam': 'kill-cam.html', 'ai-tank-rankings': 'ai-tank-rankings.html' }),
          privacy: 'privacy.html',
          terms: 'terms.html',
          contact: 'contact.html',
          changelog: 'changelog.html',
          'fun-ai-benchmark-games': 'fun-ai-benchmark-games.html',
          'gpt-vs-claude-game': 'gpt-vs-claude-game.html',
          'yandex_f3a7ee68df4d35a4': 'yandex_f3a7ee68df4d35a4.html',
        },
      },
    } } },
  };
});
