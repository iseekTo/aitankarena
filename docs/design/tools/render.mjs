import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const files = process.argv.slice(2);
for (const f of files) {
  const svg = readFileSync(f, 'utf8');
  const m = svg.match(/width="([\d.]+)" height="([\d.]+)"/);
  const w = Math.ceil(+m[1]), h = Math.ceil(+m[2]);
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.setContent(`<!doctype html><html><head>
    <link href="https://fonts.googleapis.com/css2?family=Rajdhani:wght@500;600;700&family=Russo+One&display=swap" rel="stylesheet">
    <style>html,body{margin:0;background:#0b1020}svg{display:block}</style></head><body>${svg}</body></html>`,
    { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(200);
  const out = new URL(f.replace(/\.svg$/, '.png'), import.meta.url).pathname;
  await page.screenshot({ path: out });
  console.log(out, w, 'x', h);
  await ctx.close();
}
await b.close();
