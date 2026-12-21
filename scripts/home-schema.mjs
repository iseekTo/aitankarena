const url = 'https://aitankarena.com/';
const name = 'AI Tank Arena';

export const home = {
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
