import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const origin = 'https://aitankarena.com/';

// Entry points live at the project root. Verification files and redirects have no
// self-canonical URL. Keep them in the build but out of discovery and analytics.
export function entries(root) {
  return readdirSync(root).filter(file => file.endsWith('.html'));
}

export function publicPage(file, html) {
  const slug = file === 'index.html' ? '' : file.slice(0, -5);
  if (slug && !/^[a-z0-9][a-z0-9_-]*$/i.test(slug)) return;
  const url = origin + slug;
  const tags = html.replace(/<!--[\s\S]*?-->/g, '').match(/<(?:link|meta)\b[^>]*>/gi) || [];
  const attr = (tag, key) => tag.match(new RegExp('\\s' + key + '=["\']([^"\']*)["\']', 'i'))?.[1];
  if (!tags.some(t => attr(t, 'rel') === 'canonical' && attr(t, 'href') === url)) return;
  if (tags.some(t => /^(robots|googlebot)$/i.test(attr(t, 'name')) && /\b(noindex|none)\b/i.test(attr(t, 'content')))) return;
  if (tags.some(t => /^refresh$/i.test(attr(t, 'http-equiv')))) return;
  return { slug, url, file };
}

export function pages(root) {
  return entries(root).map(file => publicPage(file, readFileSync(join(root, file), 'utf8')))
    .filter(Boolean).sort((a, b) => a.slug.localeCompare(b.slug));
}

export function pageMetadata(analytics) {
  return {
    name: 'page-metadata',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const page = publicPage(ctx.filename.split('/').pop(), html);
        if (!page) return;
        const tags = [];
        if (page.slug !== 'replays' && analytics) {
          tags.push({ tag: 'script', attrs: { type: 'module', src: '/src/analytics.js' }, injectTo: 'head-prepend' });
        }
        const title = html.match(/<title>(.*?)<\/title>/i)?.[1];
        const description = html.match(/<meta name="description" content="([^"]+)"/i)?.[1];
        if (!title || !description) throw new Error('Missing title or description for ' + page.file);
        const image = origin + 'og/home.jpg';
        const values = {
          'og:type': 'website', 'og:url': page.url, 'og:site_name': 'AI Tank Arena',
          'og:title': title, 'og:description': description,
          'og:image': image, 'og:image:width': '1200', 'og:image:height': '630',
          'og:image:alt': 'AI Tank Arena — five AI tanks, one arena, one hit kills',
          'twitter:card': 'summary_large_image', 'twitter:title': title,
          'twitter:description': description, 'twitter:image': image,
          'twitter:image:alt': 'AI Tank Arena — five AI tanks, one arena, one hit kills',
        };
        for (const [key, value] of Object.entries(values)) {
          const attr = key.startsWith('og:') ? 'property' : 'name';
          if (html.includes(attr + '="' + key + '"')) continue;
          tags.push({ tag: 'meta', injectTo: 'head', attrs: { [attr]: key, content: value } });
        }
        return tags;
      },
    },
  };
}
