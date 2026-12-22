import {normalizedPath} from '../functions/_middleware.js';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

export const languages = [
  ['en','English',''], ['es','Español','es/'], ['pt-BR','Português (Brasil)','pt-br/'],
  ['ko','한국어','ko/'], ['zh-Hans','简体中文','zh/'],
];
const origin = 'https://aitankarena.com/';
export const localizedSlugs = ['', 'one-shot', 'ai-tank-rankings', 'replays', 'kill-cam'];
const pages = localizedSlugs.map(slug => (slug || 'index')+'.html');
export function dictionary(column, files) {
  const name = languages[column][2].replace('/','') || 'en';
  const catalog = JSON.parse(readFileSync(new URL('../locales/'+name+'.json',import.meta.url),'utf8'));
  const data = {};
  for (const file of files ?? Object.keys(catalog)) {
    for (const [key,value] of Object.entries(catalog[file])) {
      if (typeof value !== 'string' || !value.trim() || Object.hasOwn(data,key)) throw Error('Invalid translation: '+name+'/'+key);
      data[key] = value;
    }
  }
  return data;
}

const links = [['','Arena'],['one-shot','One Shot'],['ai-tank-rankings','Ranks'],['replays','Highlights'],
  ['kill-cam','How replays work'],['changelog','Changelog'],['contact','Contact'],['privacy','Privacy'],['terms','Terms']];
const footerPattern = /<footer class="site-foot[^"]*"[^>]*>[\s\S]*?<\/footer>/;
const theme = readFileSync(new URL('./theme.html',import.meta.url),'utf8').trim();

export function footer(column=0,slug='') {
  const [lang,label,path] = languages[column];
  const d = dictionary(column,['ui','footer']);
  const compact = slug==='one-shot';
  const menu = switcher(lang,slug,label,d.Language);
  const nav = links.map(([url,label])=>`<a href="/${path}${url}">${d[label] ?? label}</a>`).join('');
  return `<footer class="site-foot website-only" lang="${lang}">
    <div class="foot-head">
      <h2>${compact?'One Shot':'AI Tank Arena'}</h2>
      <div class="foot-settings">${menu}${localizeTheme(theme,d)}</div>
    </div>
    ${compact?'':`<p class="foot-intro">${d.siteIntro}</p>
    <nav class="foot-links" id="footLinks">${nav}</nav>`}
    <p class="copyright">© 2026 AI Tank Arena · aitankarena.com</p>
    ${compact?'':`<p class="disclaimer">${d.Disclaimer}</p>`}
  </footer>`;
}

function highlights(column) {
  const d = dictionary(column,['footer']);
  const items = [['one-shot','daily'],['kill-cam','replay'],['ai-tank-rankings#ai','rank']];
  return `<section class="product-highlights website-only">
    <h2>${d.featureTitle}</h2>
    <div>${items.map(([url,key])=>`<a href="/${url}"><strong>${d[key+'Name']} <span aria-hidden="true">→</span></strong>${d[key+'Text']}</a>`).join('')}</div>
  </section>`;
}

function switcher(lang,slug,current,languageLabel) {
  return `<details class="languages"><summary aria-label="${languageLabel}"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4" ry="10"/><path d="M2 12h20"/></svg>${current}</summary>
    <div>${languages.map(([code,label,path])=>`<a lang="${code}" hreflang="${code}" href="/${path}${slug}"${lang===code?' aria-current="page"':''}>${label}</a>`).join('')}</div></details>`;
}
function alternatives(slug) {
  return [...languages,['x-default','','']].map(([code,,path])=>`<link rel="alternate" hreflang="${code}" href="${origin}${path}${slug}">`).join('\n');
}

function instructions(d) {
  const lesson = (mode,i) => d[mode+i].split('~');
  const block = (title,text) => `<h2>${title}</h2><p>${text}</p>`;
  const puzzleLink = `<a href="/one-shot">${d.arenaPuzzleLink}</a>`;
  const panels = Array.from({length:6},(_,i)=>{
    const [,title,text] = lesson('arena',i);
    return `<div><h3>${title}</h3><p>${text}</p></div>`;
  });
  return `<h2 class="howto-title" id="howto">${d['How to play']}</h2><section class="panel howto" aria-labelledby="howto">
    <div class="howto-grid">${panels.join('')}</div></section>
    <section class="arena-guide"><div>${block(d.Strategy,d.arenaTip)}</div>
    <div>${block('AI Tank Arena',d.arenaAbout.replace('{0}',puzzleLink))}</div></section>
    <section class="arena-guide questions-guide"><div><h2>${d['Game questions']}</h2><!-- extra-faq -->
      <details open><summary>${d['Are these real AI models?']}</summary><p>${d.botsAnswer}</p></details>
    </div></section>`;
}

// Only document links inherit the route language. Keep assets and API URLs at the root.
function prefixLinks(html,path) {
  return html.replace(/(<a\b[^>]*? href=")\.?\/(?!\/)([^"]*)"/g,(_,start,route)=>{
    if (!/^(?:es|pt-br|ko|zh)(?:\/|$)/.test(route)) route = path+route;
    return start+'/'+route+'"';
  });
}

// Supporting pages still have English content. Keep their existing canonical URL
// and exclude the navigation-only copies from search and the sitemap.
const support = ['my-stats','gpt-vs-claude-game','fun-ai-benchmark-games',...links.map(([slug])=>slug).filter(slug=>!localizedSlugs.includes(slug))];
function supportPage(html,column,file) {
  const path = languages[column][2];
  return prefixLinks(html,path).replace(footerPattern,footer(column,file.slice(0,-5)))
    .replace(/(href|src)="\.\//g,'$1="/')
    .replace(/<head>(?![\s\S]*?<meta name="robots")/,'<head><meta name="robots" content="noindex">');
}

function localizeTheme(html,d) {
  return html.replace(/<label class="shot-theme">[\s\S]*?<\/label>/, label =>
    label.replaceAll('"Theme"', '"'+d.Theme+'"').replace(/>([^<>]+)<\/option>/g, (_,key)=>'>'+d[key]+'</option>'));
}

function renderPage(html,file,column) {
  if (!pages.includes(file)) return supportPage(html,column,file);
  return translatePage(html,file,column);
}

export function translatePage(html,file,column) {
  const [lang,,path] = languages[column];
  const arena = file==='index.html';
  const slug = arena?'':file.slice(0,-5);
  const puzzle = slug==='one-shot';
  const community = !arena && !puzzle;
  const extras = puzzle ? dictionary(column,['one-shot']) : {};
  const d = dictionary(column,community ? ['ui','dialogs','community','reports'] : ['pages','ui','lessons','dialogs']);
  const url = origin+path+slug;
  const name = puzzle?'One Shot':'AI Tank Arena';
  const title = community?d[slug+'Title']:puzzle?d.puzzleTitle:d.arenaTitle;
  const description = community?d[slug+'Description']:puzzle?d.puzzleDescription:d.arenaDescription;
  const schema = community ? {'@context':'https://schema.org','@type':'WebPage',name:title,url,description,inLanguage:lang} : {'@context':'https://schema.org','@type':['VideoGame','WebApplication'],name,url,description,
    inLanguage:lang,applicationCategory:'GameApplication',operatingSystem:'Any',isAccessibleForFree:true};
  const lookup = s => Object.hasOwn(d,s)?d[s]:Object.hasOwn(extras,s)?extras[s]:s;
  const [head,rest] = html.split('<body>');
  let body = rest.replace(footerPattern,'<!-- site-footer -->')
    .replace(/>([^<>]+)</g,(_,s)=>'>'+s.replace(/^(\s*)(.*?)(\s*)$/s,(_,a,key,b)=>a+lookup(key)+b)+'<')
    .replace(/(aria-label|title|placeholder)="([^"]+)"/g,(_,attr,key)=>attr+'="'+lookup(key)+'"')
    .replace('ROUND 1 / 10',d.ROUND+' 1 / 10');
  if (arena && column) body = body.replace(/<h2 class="howto-title"[\s\S]*?(?=<section class="panel comments")/,instructions(d));
  if (arena) body = body.replace('<section class="panel comments"',highlights(column)+'<section class="panel comments"');
  if (arena || puzzle) {
    const faq = dictionary(column,['faq']);
    const items = (arena ? ['access','mobile','clips','bot'] : ['colors','access','reset','progress'])
      .map(k=>`<details><summary>${faq[k+'Q']}</summary><p>${faq[k+'A']}</p></details>`).join('');
    body = body.replace('<!-- extra-faq -->',items);
  }
  body = prefixLinks(body,path).replace('<!-- site-footer -->',footer(column,slug));
  // English singular/plural forms for these counters are handled at the call site.
  const excluded = new Set(['arenaDescription','puzzleDescription','arenaTip','arenaAbout','arenaPuzzleLink']);
  if (!column) { excluded.add('shots'); excluded.add('eliminations'); }
  const runtime = Object.fromEntries(Object.entries(community ? dictionary(column,['ui','dialogs','reports']) : d).filter(([k])=>
    !k.startsWith(puzzle?'arena':'puzzle') && !excluded.has(k)));
  const messages = `<script type="application/json" id="translations">${JSON.stringify(runtime).replaceAll('<','\\u003c')}</script>`;
  // Keep the richer original English schema and editorial sections.
  if (!column) {
    const enHead = head.replace(/<title>.*?<\/title>/,`<title>${title}</title>`)
      .replace(/(<meta name="description" content=")[^"]+/,(_,prefix)=>prefix+description);
    return enHead.replace('</head>',messages+'</head>')+'<body>'+body;
  }
  const result = head.replace('lang="en"',`lang="${lang}"`).replace(/<title>.*?<\/title>/,`<title>${title}</title>`)
    .replace(/<link rel="canonical"[^>]*>/,`<link rel="canonical" href="${url}">`)
    .replace(/(<meta (?:property|name)="(description|og:description|twitter:description|og:title|twitter:title|og:url|og:image:alt|twitter:image:alt)" content=")[^"]+/g,
      (_,prefix,k)=>prefix+(k.endsWith('description')?description:k==='og:url'?url:title))
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g,'')
    .replace('</head>',`<script type="application/ld+json">${JSON.stringify(schema)}</script>
    ${messages}</head>`);
  return (result+'<body>'+body).replace(/(href|src)="\.\//g,'$1="/');
}

function redirectAliases(req,res,next) {
  const {pathname,search} = new URL(req.url,'http://localhost');
  const path = normalizedPath(pathname);
  if (path === pathname) return next();
  res.writeHead(308,{Location:path+search}).end();
}

export function internationalPages() {
  return {
    name:'localized-game-pages',
    enforce:'post',
    transformIndexHtml(html,ctx) {
      const file = ctx.filename.split('/').pop();
      if (!html.includes('rel="canonical"') && file!=='my-stats.html') return;
      html = html.replace('<!-- site-footer -->',footer(0,file==='index.html'?'':file.slice(0,-5)))
        .replace('</head>', '<link rel="stylesheet" href="/theme.css"></head>')
        .replace(/<meta charset=[^>]+>/i, '$&<script src="/theme.js"></script>');
      if (!pages.includes(file)) return html;
      const slug = file==='index.html'?'':file.slice(0,-5);
      return html.replace('</head>',alternatives(slug)+'\n</head>');
    },
    configurePreviewServer(server) {
      server.middlewares.use(redirectAliases);
    },
    configureServer(server) {
      server.middlewares.use(redirectAliases);
      server.watcher.add(join(server.config.root,'locales'));
      server.middlewares.use(async (req,res,next)=>{
        const pathname = new URL(req.url,'http://localhost').pathname;
        const match = /^\/(?:(es|pt-br|ko|zh)\/)?([a-z-]*)$/.exec(pathname);
        if (!match) return next();
        const column = languages.findIndex(([, ,prefix])=>prefix===(match[1] ? match[1]+'/' : ''));
        const file = (match[2] || 'index')+'.html';
        if (!pages.includes(file) && (!column || !support.includes(match[2]))) return next();
        try {
          const html = await server.transformIndexHtml('/'+file,readFileSync(join(server.config.root,file),'utf8'));
          res.setHeader('Content-Type','text/html; charset=utf-8');
          res.end(renderPage(html,file,column));
        } catch (err) { next(err); }
      });
    },
    generateBundle: {order:'post',handler(_,bundle) {
      if (this.environment.name!=='client') return;
      for (const file of [...pages,...support.map(slug=>slug+".html")]) {
        const html = bundle[file].source;
        languages.forEach(([, ,prefix],col)=>{
          if (col) this.emitFile({type:'asset',fileName:prefix+file,source:renderPage(html,file,col)});
        });
        if (pages.includes(file)) bundle[file].source = renderPage(html,file,0);
      }
    }},
  };
}
