import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'tsx/esm/api';
register();
const { puzzles, shoot, puzzleIndex } = await import('../src/puzzles.ts');

test('seven distinct boards rotate every UTC week', () => {
  assert.equal(puzzles.length, 7);
  assert.equal(new Set(puzzles.map(p=>p.title)).size,7);
  const monday = Date.UTC(2026,11,21)/86400000;
  for(let i=0;i<14;i++) assert.equal(puzzleIndex(monday+i),i%7);
});
for (const [i,p] of puzzles.entries()) {
  test(p.title+' has a forgiving solution and no unintended shortcut', () => {
    for (const offset of [-.5,0,.5]) assert.equal(shoot(p,p.answer+offset).grade,3);
    for(let a=0;a<3600;a++) {
      const shot = shoot(p,a/10);
      assert.ok(shot.path.every(([x,y])=>x>=0 && x<=600 && y>=0 && y<=400));
      if (shot.grade===3) {
        assert.equal(shot.hits.size,p.targets.length);
        assert.ok(shot.path.length-2 >= [1,1,2,2,1,3,3][i]);
      }
    }
  });
}
