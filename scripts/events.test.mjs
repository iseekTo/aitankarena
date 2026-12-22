import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { build } from 'vite';

const [bundle] = await build({
  configFile: false, mode: 'worker', logLevel: 'silent',
  build: { write: false, lib: { entry: 'src/events.ts', name: 'Events', formats: ['iife'] } },
});

function fixture() {
  const storage = new Map();
  const store = { getItem: k => storage.get(k), removeItem: k => storage.delete(k), setItem: (k,v) => storage.set(k,v) };
  const window = {};
  window.top = window;
  const ctx = { window, navigator: {}, location: { origin: 'https://aitankarena.com' },
    localStorage: store, sessionStorage: store };
  const api = vm.runInNewContext(bundle.output[0].code + '\nEvents', ctx);
  return { ...ctx, api, storage };
}

test('only opted-in top-level production events pass through, and withdrawal stops delivery', () => {
  const { api, storage, location, navigator, window } = fixture();
  const hits = [];
  api.trackEvent('settings_open');
  assert.equal(storage.size, 0);
  storage.set(api.consentKey, 'yes');
  api.enableEvents(name => hits.push(name));
  for (const name of api.events) api.trackEvent(name);
  api.trackEvent('unknown');
  window.top = {};
  api.trackEvent('settings_open');
  window.top = window;
  location.origin = 'http://localhost';
  api.trackEvent('settings_open');
  location.origin = 'https://aitankarena.com';
  navigator.globalPrivacyControl = true;
  api.trackEvent('settings_open');
  navigator.globalPrivacyControl = false;
  storage.set(api.consentKey, 'no');
  api.trackEvent('settings_open');
  assert.deepEqual(hits, [...api.events]);
  assert.equal(storage.size, 1);
});

test('pending events are bounded, sanitized twice and drained once', () => {
  const { api, storage } = fixture();
  storage.set(api.consentKey, 'yes');
  for (let i = 0; i < 50; i++) api.trackEvent('shared_replay_view', { clip_type: 'wins', tank: 'secret', id: 'secret' });
  const key = 'ata.events.v1';
  assert.ok(!storage.get(key).includes('secret'));
  assert.equal(JSON.parse(storage.get(key)).length, 40);
  storage.set(key, JSON.stringify([['secret', {}], ['round_end', { kills: 2, url: 'secret', method: 'secret' }]]));
  const hits = [];
  const send = (...args) => hits.push(args);
  api.enableEvents(send);
  api.enableEvents(send);
  assert.deepEqual(JSON.parse(JSON.stringify(hits)), [['round_end', { kills: 2 }]]);
  api.stopEvents();
  api.trackEvent('settings_open');
  assert.ok(!storage.has(key));
  api.enableEvents(() => { throw Error('blocked'); });
  assert.doesNotThrow(() => api.trackEvent('settings_open'));
});

test('One Shot reports a bounded attempt and outcome without names, dates or IDs', () => {
  const { api, storage } = fixture();
  storage.set(api.consentKey, 'yes');
  const hits = [];
  api.enableEvents((name, params) => hits.push([name, params]));
  api.trackEvent('one_shot_complete', { outcome: 'win', attempt: 3, name: 'Player', day: '2026-01-01', id: 'secret' });
  api.trackEvent('one_shot_share', { method: 'copy', attempt: 6 });
  assert.deepEqual(JSON.parse(JSON.stringify(hits)), [
    ['one_shot_complete', { outcome: 'win', attempt: 3 }],
    ['one_shot_share', { method: 'copy' }],
  ]);
});
