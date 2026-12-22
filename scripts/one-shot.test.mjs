import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { makeD1 } from './dev-api.mjs';
import worker from '../worker.js';

test('One Shot counts starts once and accepts only the current daily board', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(readFileSync('migrations/0009_one_shot.sql','utf8'));
  const env = {DB:makeD1(db)};
  const daily = 'daily-'+Math.floor(Date.now()/86400000);
  const a = crypto.randomUUID(), b = crypto.randomUUID();
  const submit = (board,participant,shots) => worker.fetch(new Request('https://aitankarena.com/api/one-shot',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({board,participant,shots}),
  }),env);
  const view = board => worker.fetch(new Request('https://aitankarena.com/api/one-shot?board='+board),env);
  assert.equal((await view('practice-9')).status,400);
  assert.deepEqual((await (await view(daily)).json()).bins,[0,0,0,0,0,0]);
  const counts = async (...args) => (await (await submit(...args)).json()).bins;
  assert.deepEqual(await counts(daily,a,0),[1,0,0,0,0,0]);
  assert.deepEqual(await counts(daily,a,2),[0,0,1,0,0,0]);
  assert.deepEqual(await counts(daily,a,1),[0,0,1,0,0,0]);
  assert.deepEqual(await counts(daily,b,2),[0,0,2,0,0,0]);
  assert.deepEqual((await (await view(daily)).json()).bins,[0,0,2,0,0,0]);
  for (const args of [[daily,a,6],['daily-1',a,2],['practice-0',a,1],[daily,'name',0]]) {
    assert.equal((await submit(...args)).status,400);
  }
});

test('first request on an unmigrated database creates exactly the One Shot schema', async t => {
  const expected = new DatabaseSync(':memory:');
  const actual = new DatabaseSync(':memory:');
  t.after(() => { expected.close(); actual.close(); });
  expected.exec(readFileSync('migrations/0009_one_shot.sql','utf8'));
  const schema = db => db.prepare("SELECT sql FROM sqlite_schema WHERE name LIKE 'one_shot_%' ORDER BY name")
    .all().map(row => row.sql.replace(/\s+/g,''));
  const env = {DB:makeD1(actual)};
  const board = 'daily-'+Math.floor(Date.now()/86400000);
  const post = () => worker.fetch(new Request('https://aitankarena.com/api/one-shot',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({board,participant:crypto.randomUUID(),shots:0}),
  }),env);
  const responses = await Promise.all([post(),post()]);
  assert.ok(responses.every(r=>r.ok));
  assert.deepEqual(schema(actual),schema(expected));
  assert.equal(actual.prepare('SELECT COUNT(*) AS n FROM one_shot_results').get().n,2);
});
