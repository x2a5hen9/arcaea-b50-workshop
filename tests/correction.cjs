// The same classic scripts as the editor, with no browser or network.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const rules = ['patterns','recognition','metadata'].map(name =>
  fs.readFileSync(path.join(__dirname,'../src/core',name+'.js'),'utf8')).join('\n');
const {parseCorrection,emptyInfo} = vm.runInNewContext(rules+'\n;({parseCorrection,emptyInfo})');
const tracks = Array.from({length:50},()=>({meta:{...emptyInfo(),name:'keep'}}));
const initial = JSON.stringify(tracks);
const bad = [
  ['syntax position','[\n {"rank":1, "score": 12,}\n]',/第 2 行/],
  ['typo','[{"rank":1,"name":"A","scroe":90}]',/B1.*scroe/],
  ['duplicate rank','[{"rank":2,"name":"a"},{"rank":2,"name":"b"}]',/第 2 条.*B2.*第 1 条/],
  ['duplicate field',String.raw`[{"rank":3,"name":"a","n\u0061me":"b"}]`,/第 1 条.*name.*重复/],
  ['duplicate rank field','[{"rank":4,"rank":5,"name":"bad"}]',/rank.*重复/],
  ['invalid score grouping','[{"rank":1,"score":"9,8"}]',/B1.*成绩/],
  ['wrong row type','[{"rank":1,"name":"ok"},null]',/第 2 条.*对象/],
  ['rank type','[{"rank":"1","name":"bad"}]',/第 1 条.*排名/],
  ['field location','[{"rank":7,"ptt":false}]',/第 1 条.*B7.*PTT/],
  ['oversize',' '.repeat(131073)+'[{"rank":1,"name":"X"}]',/过长/],
  ['private fields','[{"rank":1,"name":"ok","player":"private"}]',/B1.*player/],
];
let failures=0;
for (const [label,text,pattern] of bad) {
  try { assert.throws(()=>parseCorrection(text,tracks),pattern); console.log('PASS',label); }
  catch(error) { console.log('FAIL',label,error.message.split('\n')[0]); failures++; }
}
const full = Array.from({length:50},(_,i)=>({rank:i+1,name:'名'.repeat(150),score:10010000,difficulty:'FTR'}));
const started = performance.now();
assert.equal(parseCorrection(JSON.stringify(full),tracks).size,50);
assert.throws(()=>parseCorrection('['+' '.repeat(130000)+']',tracks),/50/);
console.log('50 full rows and near-limit whitespace ms:',Math.round(performance.now()-started));
const valid = parseCorrection('```json\n'+
  JSON.stringify([{rank:50,name:'A "rank": {x}',difficulty:'Future',score:'09,800,000'},
                  {rank:1,name:null,score:0,constant:0,ptt:0}])+'\n```',tracks);
assert.equal(valid.get(1).name,'keep');
assert.equal(valid.get(1).ptt,0);
assert.equal(valid.get(50).score,9800000);
assert.equal(valid.get(50).difficulty,'FTR');
assert.equal(JSON.stringify(tracks),initial);
console.log('valid fenced array, literal quotes, null retention, zeroes and input immutability OK');
process.exitCode=failures?1:0;
