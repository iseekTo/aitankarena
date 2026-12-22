import { defineConfig, type Plugin } from 'vite';
import { cloudflare } from '@cloudflare/vite-plugin';
import pkg from './package.json' with { type: 'json' };
import { MODELS } from './src/config.ts';
import { tankIcon } from './src/icons.ts';
import { devApi } from './scripts/dev-api.mjs';
import { entries, pageMetadata } from './scripts/pages.mjs';
import { internationalPages } from './scripts/i18n.mjs';
import { sitemap } from './scripts/sitemap.mjs';
import { structuredData } from './scripts/structured-data.mjs';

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

// Relative base so the build works on aitankarena.com and inside portal iframes (CrazyGames etc.)
export default defineConfig(({ mode }) => {
  const input = entries(process.cwd()).filter(file => mode !== 'crazygames' || !['one-shot.html', 'my-stats.html', 'replays.html', 'kill-cam.html', 'ai-tank-rankings.html'].includes(file));
  return {
    base: './',
    define: { __ARENA_VERSION__: JSON.stringify(pkg.version) },
    plugins: [
      tankPicker(),
      mode !== 'crazygames' && [structuredData(), sitemap(mode), pageMetadata(mode === 'worker'), internationalPages()],
      mode === 'worker' ? cloudflare() : devApi(),
    ],
    environments: { client: { build: {
      target: 'es2020',
      assetsInlineLimit: 0,
      rollupOptions: { input },
    } } },
  };
});
