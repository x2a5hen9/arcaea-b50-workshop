// Run the production rules together in an isolated JS context without a DOM.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const rules = ['boards', 'matching', 'timeline'].map(name =>
  fs.readFileSync(path.join(__dirname, '..', 'src', 'core', name + '.js'), 'utf8')
);
const { boardFormat, matchByRank, planClips, joins, positioned } = vm.runInNewContext(
  rules.join('\n') + '\n;({boardFormat,matchByRank,planClips,joins,positioned})'
);

const format = boardFormat(1920, 1750);
assert.equal(format.id, 'yurisaki-b50');
assert.equal(boardFormat(1280, 1167), format);
assert.equal(boardFormat(1920, 1080), undefined);
assert.equal(boardFormat(480, 438), undefined);
assert.deepEqual([...format.sourceRect(0, 1920, 1750)], [37, 440, 340, 100]);
assert.deepEqual([...format.sourceRect(49, 1920, 1750)], [1543, 1565, 340, 100]);

const files = ['b50.mp4', 'B1-test.mov', 'B01.mp4', 'B51.mp4', 'b2.txt', 'no-rank.mp4'];
const {group, dupes, skipped} = matchByRank(files.map(name => ({name})));
assert.deepEqual([...group.keys()], [50]);
assert.deepEqual([...dupes], [1]);
assert.equal(skipped, 3);

const tracks = Array.from({length: 50}, () => ({pages: [{}], ratio: '4:3'}));
tracks[49].pages = [{start: 1.2, end: 2.3}, {start: 2.3, end: 3}];
tracks[0] = {pages: [{start: 0, end: 2}], ratio: '16:9'};
const clips = planClips(tracks, group);
assert.deepEqual(Array.from(clips, c => [c.r, c.n, c.h]), [[50,66,840],[50,42,840],[1,120,630]]);
assert.ok(joins(clips[0], clips[1]));
assert.ok(!joins(clips[1], clips[2]));
assert.ok(!positioned({start: 2, end: 1}));
assert.equal(planClips(tracks, group, {rank: 50, pg: 1})[0].j, 1);
console.log('OK: board crop, file matching, clip order, timing and page selection');
