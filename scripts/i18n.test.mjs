import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'vite';
import { languages, localizedSlugs, dictionary, footer, internationalPages } from './i18n.mjs';
import { onRequest, isPublicPagePath } from '../functions/_middleware.js';

test('published game pages have localized markup, crawlable alternates and matching canonical routes', async () => {
  const result = await build({build:{write:false},logLevel:'silent'});
  const assets = Object.fromEntries(result.output.filter(f=>f.type==='asset').map(f=>[f.fileName,f.source]));
  for (const [column,[lang,,prefix]] of languages.entries()) {
    const strings = column ? dictionary(column) : {};
    for (const slug of localizedSlugs) {
      const path = '/'+prefix+slug;
      const url = 'https://aitankarena.com'+path;
      const html = assets[prefix+(slug || 'index')+'.html'];
      assert.ok(isPublicPagePath(path));
      assert.ok(assets['sitemap.xml'].includes('<loc>'+url+'</loc>'));
      assert.ok(html.includes('lang="'+lang+'"'));
      assert.ok(html.includes('rel="canonical" href="'+url+'"'));
      assert.ok(!html.includes('undefined'));
      const tags = html.match(/<link rel="alternate"[^>]+>/g);
      assert.equal(tags.length,6);
      for (const [code,,p] of languages) assert.ok(tags.some(tag=>tag.includes('hreflang="'+code+'" href="https://aitankarena.com/'+p+slug+'"')));
      if (slug && slug!=='one-shot') {
        assert.ok(html.includes('<title>'+dictionary(column)[slug+'Title']+'</title>'));
        const d = dictionary(column);
        const body = html.split('<body>')[1];
        const key = {'replays':'My highlights','kill-cam':'From arena to replay','ai-tank-rankings':'Tank performance'}[slug];
        assert.ok(body.includes('>'+d[key]+'<'));
        const runtime = JSON.parse(html.match(/id="translations">(.+?)<\/script>/)[1]);
        const state = slug==='ai-tank-rankings'?'Your rank':'No clips yet.';
        assert.equal(runtime[state],d[state]);
        assert.doesNotMatch(html,/noindex/);
        continue;
      }
      assert.ok(html.includes('<summary>'+dictionary(column).accessQ+'</summary>'));
      if (!slug) assert.match(html,/<h2 class="howto-title" id="howto">[^<]+<\/h2>\s*<section class="panel howto"/);
      if (slug) {
        const faq = dictionary(column,['faq']);
        assert.ok(html.includes('<summary>'+faq.colorsQ+'</summary><p>'+faq.colorsA+'</p>'));
        for (const symbol of ['🟥','🟧','🟨','🟩','⬛','X/5']) assert.ok(faq.colorsA.includes(symbol));
        assert.doesNotMatch(html,/连续通关|day streak|keep your streak/i);
        const theme = html.match(/<select id="shotTheme"[\s\S]*?<\/select>/)[0];
        const options = [...theme.matchAll(/<option value="(\w+)">([^<]+)<\/option>/g)];
        assert.deepEqual(options.map(([,value])=>value), ['system','light','dark']);
        assert.deepEqual(options.map(([, ,label])=>label),
          ['Use system setting','Light','Dark'].map(key=>column ? strings[key] : key));
        const level = html.match(/<section class="os-level">[\s\S]*?<\/section>/)[0];
        assert.doesNotMatch(level, /<select/);
        assert.doesNotMatch(level, /<button/);
        assert.doesNotMatch(html, /practice|Change map|练习|换一关/i);
        const rules = [...html.matchAll(/data-level="([^"]+)" hidden><h2>([^<]+)<\/h2><p>([^<]+)<\/p>/g)];
        assert.equal(new Set(rules.map(rule => rule[1])).size,7);
        assert.equal(new Set(rules.map(rule => rule[3])).size,7);
        if (column) for (const [,level,title,goal] of rules) {
          const original = assets['one-shot.html'].split('data-level="'+level+'"')[1];
          assert.equal(title,strings[original.match(/<h2>(.*?)<\/h2>/)[1]]);
          assert.equal(goal,strings[original.match(/<p>(.*?)<\/p>/)[1]]);
        }
      }
      if (column) {
        assert.ok(html.includes('<title>'+strings[slug?'puzzleTitle':'arenaTitle']+'</title>'));
        if (!slug) assert.ok(html.split('<body>')[1].includes(strings.arenaTip));
        assert.ok(!/(?:href|src)="\.\//.test(html));
        const data=JSON.parse(html.match(/id="translations">(.+?)<\/script>/)[1]);
        if (!slug) for(let i=0;i<6;i++) assert.equal(data['arena'+i].split('~').length,3);
        const alias = onRequest({request:new Request(url+(slug?'.html':'index.html')),next:()=>null});
        assert.equal(alias.headers.get('location'),url);
      }
      if (slug) assert.match(html.split('</head>')[0],/rel="stylesheet"[^>]+one-shot[^>]+\.css/);
    }
  }
  for (const [name,html] of Object.entries(assets)) {
    if (name.endsWith('.html') && name.includes('/')) {
      const prefix = '/'+name.split('/')[0]+'/';
      if (!/(index|one-shot|replays|kill-cam|ai-tank-rankings)\.html$/.test(name)) assert.match(html,/name="robots" content="noindex"/);
      for (const [tag,href] of html.matchAll(/<a\b[^>]*? href="(\/[^"]*)"/g)) {
        if (tag.includes('hreflang=')) continue;
        assert.ok(href.startsWith(prefix),name+' '+href);
        const target = href.split(/[?#]/)[0].slice(1);
        assert.ok(assets[target+(target.endsWith('/')?'index.html':'.html')],href);
      }
    }
    if (name.endsWith('.html') && !name.startsWith('yandex')) {
      assert.equal(html.split('id="shotTheme"').length,2,name);
      assert.ok(html.includes('src="/theme.js"'),name);
      if (name.endsWith('one-shot.html')) {
        assert.doesNotMatch(html, /id="footLinks"|class="disclaimer"/);
        assert.match(html, /<p class="copyright">© 2026 AI Tank Arena · aitankarena.com<\/p>/);
        assert.equal(html.split('class="benefit-grid"')[1].match(/<h3>/g).length,6);
      } else {
        assert.equal(html.split('id="footLinks"').length,2,name);
        assert.match(html, /<p class="disclaimer">[^<]+<\/p>\s*<\/footer>/);
      }
      const foot = html.match(/<footer class="site-foot[^>]*>[\s\S]*?<\/footer>/)[0];
      assert.ok(foot.includes('id="shotTheme"'));
      assert.equal(foot.split('class="languages"').length,2);
      assert.equal(foot.match(/hreflang=/g).length,5);
      const route = name.split('/').pop().replace(/^(index)?\.html$|\.html$/,'');
      for (const [lang,,prefix] of languages) {
        assert.ok(foot.includes('hreflang="'+lang+'" href="/'+prefix+route+'"'), name);
      }
      if (name.endsWith('index.html')) {
        const about = html.split(/<section class="arena-guide(?: website-only)?">/)[1].split('</section>')[0];
        const label = dictionary(languages.findIndex(([, ,prefix])=>name===prefix+'index.html')).arenaPuzzleLink;
        assert.ok(about.includes('<p>') && about.includes('one-shot">'+label+'</a>'));
        assert.doesNotMatch(about, /One Shot →/);
        assert.doesNotMatch(html,/friendsAnswer|Can friends play the same challenge/);
        assert.match(html,/class="product-highlights website-only"/);
      }
    }
  }
  assert.ok(readFileSync('public/404.html','utf8').includes(footer()));
});

test('development and production resolve localized games before supporting pages', async () => {
  const plugin = internationalPages();
  const stack = [];
  plugin.configureServer({
    config:{root:process.cwd()},
    watcher:{add() {}},
    middlewares:{use(fn) { stack.push(fn); }},
    transformIndexHtml:(filename,html)=>plugin.transformIndexHtml(html,{filename}),
  });
  async function get(url) {
    const response = {
      setHeader() {},
      writeHead(status,headers) { this.status=status; this.headers=headers; return this; },
      end(body) { this.body=body; },
    };
    for (const handler of stack) {
      let pass = false;
      await handler({url},response,err=>{ if (err) throw err; pass=true; });
      if (!pass) return response;
    }
    assert.fail('No route for '+url);
  }
  for (const [col,[lang,,prefix]] of languages.entries()) {
    const d = dictionary(col);
    assert.deepEqual(Object.keys(d).sort(),Object.keys(dictionary(0)).sort());
    for (const slug of localizedSlugs) {
      const path = '/'+prefix+slug;
      const {body} = await get(path+'?src=test');
      assert.ok(body.includes('<html lang="'+lang+'">'));
      assert.ok(body.includes('<title>'+d[!slug?'arenaTitle':slug==='one-shot'?'puzzleTitle':slug+'Title']+'</title>'));
      if (!slug || slug==='one-shot') assert.ok(body.includes('id="howPlay">'+d['How to play']+'</button>'));
      assert.ok(body.includes('rel="canonical" href="https://aitankarena.com'+path+'"'));
      assert.doesNotMatch(body,/noindex/);
      if (!prefix) continue;
      const duplicate = '/'+prefix+prefix+slug+'?src=test';
      const redirect = await get(duplicate);
      assert.equal(redirect.status,308);
      assert.equal(redirect.headers.Location,path+'?src=test');
      const production = onRequest({request:new Request('https://aitankarena.com'+duplicate),next:()=>null});
      assert.equal(production.headers.get('location'),'https://aitankarena.com'+path+'?src=test');
    }
  }
});
