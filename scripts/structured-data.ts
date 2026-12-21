import type { Plugin } from 'vite';

const url = 'https://aitankarena.com/';
const name = 'AI Tank Arena';
const pages = new Map([
  ['ai-tank-rankings', 'AI Tank Arena Rankings'],
  ['changelog', 'Update Log'],
  ['contact', 'Contact'],
  ['fun-ai-benchmark-games', 'Fun AI Benchmark Games'],
  ['gpt-vs-claude-game', 'GPT vs Claude Game'],
  ['kill-cam', 'Kill Cam & Highlights'],
  ['privacy', 'Privacy Policy'],
  ['replays', 'My Highlights & Shared Replays'],
  ['terms', 'Terms of Use'],
]);

const home = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', '@id': url + '#website', name, url },
    {
      '@type': ['VideoGame', 'WebApplication'],
      '@id': url + '#game',
      name, url,
      isPartOf: { '@id': url + '#website' },
      description: 'Play a free online tank game against four AI bots in a ricochet maze. Play in your browser on desktop or mobile, with no download or account.',
      image: url + 'og/home.jpg',
      applicationCategory: 'GameApplication',
      operatingSystem: 'Any',
      gamePlatform: 'Web browser',
      genre: ['Action', 'Arcade', 'Tank Battle'],
      playMode: 'https://schema.org/SinglePlayer',
      isAccessibleForFree: true,
      inLanguage: 'en',
      offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
    },
  ],
};

export function structuredData(): Plugin {
  return {
    name: 'site-structured-data',
    transformIndexHtml(_html, ctx) {
      // Only use public page names, never query strings from shared links.
      const slug = ctx.filename.split('/').pop()!.replace(/\.html$/, '');
      const title = pages.get(slug);
      if (slug !== 'index' && !title) return [];
      const data = slug === 'index' ? home : {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name, item: url },
          { '@type': 'ListItem', position: 2, name: title, item: url + slug },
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
