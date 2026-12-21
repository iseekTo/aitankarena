import { publicPage } from './pages.mjs';
import { home } from './home-schema.mjs';

const url = 'https://aitankarena.com/';
const name = 'AI Tank Arena';

export function structuredData() {
  return {
    name: 'site-structured-data',
    transformIndexHtml(html, ctx) {
      // Only use public page names, never query strings from shared links.
      const page = publicPage(ctx.filename.split('/').pop(), html);
      if (!page) return [];
      const title = html.match(/<title>(.*?)<\/title>/i)?.[1].split(/ [—–|] /)[0].replaceAll('&amp;', '&');
      const data = !page.slug ? home : {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name, item: url },
          { '@type': 'ListItem', position: 2, name: title, item: page.url },
        ],
      };
      return [{
        tag: 'script',
        attrs: { type: 'application/ld+json' },
        children: JSON.stringify(data).replace(/</g, '\\u003c'),
        injectTo: 'head',
      }];
    },
  };
}
