import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { renderSitemap } from './sitemap.mjs';

test('lastmod follows page commits, including in shallow production checkouts', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'arena-sitemap-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'site');
  mkdirSync(join(root, 'public'), { recursive: true });
  const git = (...args) => execFileSync('git', args, { cwd: root });
  git('init', '-q');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.org');
  const commit = (file, date, content = date) => {
    writeFileSync(join(root, file), content);
    git('add', '.');
    execFileSync('git', ['commit', '-qm', file, '--no-gpg-sign'], {
      cwd: root, env: { ...process.env, GIT_COMMITTER_DATE: date },
    });
  };
  const first = '2026-01-01T10:00:00+08:00';
  const second = '2026-01-02T12:00:01+08:00';
  const page = slug => `<link rel="canonical" href="https://aitankarena.com/${slug}">`;
  commit('index.html', first, page(''));
  commit('contact.html', first, page('contact'));
  commit('contact.html', second, page('contact') + 'Updated');
  commit('secret.html', second, page('secret') + '<meta content="noindex, follow" name="robots">');
  commit('old.html', second, page('old') + '<meta http-equiv="refresh" content="0;url=/">');
  commit('verification.html', second);
  const xml = renderSitemap(root, true);
  assert.deepEqual([...xml.matchAll(/<lastmod>(.*?)<\/lastmod>/g)].map(m => m[1]), [first, first, first, first, first, second]);
  assert.match(xml, /https:\/\/aitankarena.com\/pt-br\//);
  commit('README.md', '2026-01-03T12:00:00+08:00');
  assert.equal(renderSitemap(root, true), xml);
  commit('new.html', second, page('new'));
  assert.match(renderSitemap(root, true), /\/new<\/loc>/);
  git('rm', 'new.html');
  git('commit', '-qm', 'remove page', '--no-gpg-sign');
  assert.equal(renderSitemap(root, true), xml);
  const shallow = join(dir, 'shallow');
  git('clone', '-q', '--depth=1', pathToFileURL(root).href, shallow);
  assert.equal(renderSitemap(shallow, true), xml);
});
