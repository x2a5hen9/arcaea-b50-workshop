// Run the production rules together in an isolated JS context without a DOM.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const rules = ['boards','patterns','recognition','metadata','matching','search','timeline','replay'].map(name =>
  fs.readFileSync(path.join(__dirname, '..', 'src', 'core', name + '.js'), 'utf8')
);
const { preferredFile, fileKey, chartKey, missingCharts, videoSearch, makeVideoPrompt, matchLibrary, parseCorrection, estimatePtt, boardFormat, matchByRank, planClips, joins, pageRuns, turnLength, positioned, splitPoint, clipFrames,cutWindows,pastVideoEnd, withLeads, movieFrames, chapterOf, songRange, cutBoundary, canCut, pairCharts, validDay, badgeUnits, replayFloor } = vm.runInNewContext(
  rules.join('\n') + '\n;({preferredFile, fileKey, chartKey, missingCharts,videoSearch,makeVideoPrompt,matchLibrary,parseCorrection,estimatePtt,boardFormat,matchByRank,planClips,joins,pageRuns,turnLength,positioned,splitPoint,clipFrames,cutWindows,pastVideoEnd,withLeads,movieFrames,chapterOf,songRange,cutBoundary,canCut,pairCharts,validDay,badgeUnits,replayFloor})'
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
const covers = matchByRank(['B01.png','b1B.jpg','b50-A.webp','B4.jpeg','B3.mp4','B51.jpg','A.png'].map(name=>({name})),/\.(png|jpe?g|webp)$/i);
assert.deepEqual([...covers.group.keys()], [50,4]);
assert.deepEqual([...covers.dupes], [1]);
assert.equal(covers.skipped, 3);

const tracks = Array.from({length: 50}, () => ({pages: [{}], ratio: '4:3'}));
tracks[49].pages = [{start: 1.2, end: 2.3}, {start: 2.3, end: 3}];
tracks[0] = {pages: [{start: 0, end: 2}], ratio: '16:9'};
const clips = planClips(tracks, group);
assert.deepEqual(Array.from(clips, c => [c.r, c.n, c.h]), [[50,66,840],[50,42,840],[1,120,630]]);
assert.ok(joins(clips[0], clips[1]));
assert.ok(!joins(clips[1], clips[2]));
const runs=pageRuns(clips)
assert.deepEqual(Array.from(runs,r=>r.n),[108,120])
assert.equal(runs[0].steps[1].offset,66)
assert.equal(turnLength(999),24)
assert.ok(turnLength(6)<6)
assert.equal(joins(clips[0],{...clips[1],r:49}),false)
assert.equal(joins(clips[0],{...clips[1],p:{start:2.301,end:3}}),false)
assert.equal(pageRuns([clips[0],{...clips[1],p:{start:2.299,end:3}}]).length,2)
assert.ok(!positioned({start: 2, end: 1}));
assert.equal(pastVideoEnd(9.03,9),false)
assert.equal(pastVideoEnd(9.031,9),true)
const review=(offsets,frames)=>Array.from(
  cutWindows(offsets.map(offset=>({offset})),frames),
  w=>[w.start,w.end],
)
assert.deepEqual(review([0],600),[])
assert.deepEqual(review([0,60,180,420,750],798),[[0,540],[630,798]])
assert.deepEqual(review([0,240,481],800),[[120,360],[361,601]])
assert.equal(review(Array.from({length:50},(_,i)=>i*600),30000).length,49)
const span={start:72.46,end:75.69}
for(const time of [NaN,72,72.53,75.68,77]) assert.equal(splitPoint(span,time),null)
assert.equal(splitPoint({start:1},1.3),null)
const cut=splitPoint(span,73.67891)
assert.equal(cut,73.679)
assert.equal(clipFrames(span.start,cut)+clipFrames(cut,span.end),clipFrames(span.start,span.end))
assert.equal(splitPoint({start:0,end:.2},.1),.1)
assert.equal(planClips(tracks, group, {rank: 50, pg: 1})[0].j, 1);
const chapters=[50,50,41,40,31,19,10,1].map(r=>({r,n:60}))
assert.deepEqual(chapters.map(x=>chapterOf(x.r)),[0,0,0,1,1,3,4,4])
const show=withLeads(chapters,{intro:true,chapters:true})
assert.deepEqual(Array.from(show,x=>x.lead.n),[384,0,0,144,0,144,144,0])
assert.equal(movieFrames(show),8*60+240+144*4)
assert.equal(movieFrames(withLeads(chapters,{})),480)
assert.equal(movieFrames(withLeads(chapters,{chapters:true})),480+144*4)
assert.equal(movieFrames(withLeads(chapters,{intro:true})),720)
assert.equal(movieFrames(withLeads([],{intro:true,chapters:true})),0)
assert.equal(pageRuns(withLeads(clips,{intro:true,chapters:true}))[0].n,108)
console.log('OK: board crop, file matching, clip order, timing and page selection');

// A previous B number is not an identity when the title is known.
const tags = [{name:'Testify',difficulty:'BYD'},{name:'ω4',difficulty:'FTR'},{name:'#1f1e33',difficulty:'FTR'}].map(meta=>({meta}))
const lookup=(...names)=>matchLibrary(tags,names.map(name=>({name})))
const named=lookup('【Arcaea谱面保管室】Testify [BYD 12] 谱面确认.mp4','B01w4.webm','#1f1e33 Future 11.mp4')
assert.equal(named[0].status,'已匹配')
assert.equal(named[1].status,'未标难度')
assert.equal(named[2].status,'已匹配')
assert.equal(lookup('Testify_FTR_10+.mp4')[0].status,'难度不符')
assert.equal(lookup('Testify [BYD 12].mp4','Testify (1).mp4')[0].status,'重复视频')
assert.equal(lookup('B1-other.mp4')[0].status,'曲名不符')
assert.equal(lookup('B1.mp4')[0].status,'按编号')
assert.equal(matchLibrary(tags,[{name:'B1.mp4'}],new Set())[0].file,null)
assert.equal(matchLibrary([tags[0],tags[0]],[{name:'Testify.mov'}])[0].file,null)
assert.equal(lookup('Testify [FTR 10].mp4','Testify [BYD 12].mp4')[0].file.name,'Testify [BYD 12].mp4')
assert.equal(estimatePtt(10,10000451),12.2)
assert.equal(estimatePtt(11,9800000),12.2)
assert.equal(estimatePtt(11,9500000),11.2)
const parsed=parseCorrection('[{"rank":2,"difficulty":"Future","name":null,"constant":11,"score":"09,800,000"}]',tags)
assert.equal(parsed.get(2).name,'ω4')
assert.equal(parsed.get(2).ptt,12.2)
assert.equal(tags[1].meta.score,undefined)
for(const bad of [[{rank:1,name:'a'},{rank:1,name:'b'}],[{rank:1,score:-1}],[{rank:1,constant:[12]}],[{rank:0,name:'a'}],[{rank:1,difficulty:'foo'}]])assert.throws(()=>parseCorrection(JSON.stringify(bad),tags))
console.log('OK: title, difficulty, conflict, reuse, metadata and AI validation')

const need = missingCharts(tags, lookup('Testify [FTR 10].mp4','ω4.mp4','#1f1e33.mp4','#1f1e33 (1).mp4'))
assert.deepEqual(Array.from(need,c=>c.action),['搜索','核对本地视频'])
const prompt=makeVideoPrompt(need,'A & B')
assert.ok(prompt.includes('Testify')&&prompt.includes('BYD')&&prompt.includes('A & B'))
assert.ok(!prompt.includes('.mp4')&&!prompt.includes('ω4')&&!prompt.includes('#1f1e33'))
assert.equal(makeVideoPrompt([]),'')
assert.equal(new URL(videoSearch({name:'#1f1e33',difficulty:'FTR'},'A & B')).searchParams.get('keyword'),'Arcaea #1f1e33 FTR 谱面确认 A & B')
console.log('OK: scoped search, URL encoding and privacy')

const input = [[32,0,6],[31,1,8],[31,8,9],[30,5,6.5],[30,6.5,12],[29,2,3]]
  .map(([r,start,end])=>({r, p:{start,end}, n:clipFrames(start,end)}))
const savedInput = JSON.stringify(input)
const settings = {intro:true, chapters:true}
const selected = songRange(input,31,30,settings)
assert.deepEqual(Array.from(selected, x=>x.lead.n), [0,0,144,0])
assert.equal(canCut(selected),true)
const boundary = cutBoundary(selected)
assert.deepEqual(Array.from(boundary,x=>[x.r,x.p.start,x.p.end]),[[31,6,8],[31,8,9],[30,5,6.5],[30,6.5,8]])
assert.equal(movieFrames(boundary),504)
assert.equal(pageRuns(boundary).length,2)
assert.equal(JSON.stringify(input),savedInput)
assert.equal(canCut(songRange(input,31,31,settings)),false)
assert.equal(canCut(songRange(input,32,30,settings)),false)
assert.equal(canCut([...selected,{r:30,p:{start:7},n:NaN}]),false)
assert.equal(songRange(input,15,12,settings).length,0)
assert.equal(movieFrames(cutBoundary(songRange(input,30,29,settings))),240)
const nearlyFull = [...selected]
nearlyFull[1] = {...selected[1],p:{start:8,end:10.99},n:179}
assert.deepEqual(Array.from(cutBoundary(nearlyFull),x=>x.n),[179,90,90])
console.log('OK: song range, chapter cuts, multi-page trimming and short clips')

const chart=(value,difficulty,score)=>({art:[value,value,value],difficulty,score})
const prev=[chart(10,'INS',95),chart(10,'FTR',97),chart(110,'BYD',93)]
const now=[chart(11,'FTR',98),chart(112,'BYD',null),chart(11,'INS',95),chart(195,'ETR',96)]
assert.deepEqual(Array.from(pairCharts(prev,now),m=>[m.from,m.kind]),[[1,'best'],[2,'same'],[0,'same'],[-1,'entry']])
assert.equal(pairCharts(prev,[chart(10,'',99)])[0].kind,'unknown')
assert.equal(pairCharts(prev,[chart(10,'BYD',97)])[0].kind,'entry')
assert.ok(pairCharts([prev[0]],[prev[0],prev[0]]).every(m=>m.kind==='unknown'))
assert.equal(validDay('2024-02-29T20:11'),true)
assert.equal(validDay('2025-02-29T20:11'),false)
assert.equal(validDay('2026-12-23T24:01'),false)
console.log('OK: replay dates, reused jackets, score changes and ambiguous matches')

assert.equal(badgeUnits('12.99993'),12999)
assert.equal(badgeUnits('13.00005'),13000)
assert.equal(badgeUnits('9.8'),9800)
assert.equal(badgeUnits(''),null)
const bottom={prints:Array(50).fill({score:9900000,floor:null}),stamp:{b50:'12.88000'}}
const last={board:bottom,floor:12.825}
assert.equal(replayFloor(bottom,last,49),12.825)
assert.equal(replayFloor(bottom,last,48),null)
assert.equal(replayFloor(bottom,{...last,floor:13},49),null)
console.log('OK: badge precision and B50 floor fallback')

// Exercise the real ZIP writer without allocating several GiB.
const {packer} = vm.runInNewContext(
  fs.readFileSync(path.join(__dirname,'..','src','export','images.js'),'utf8')+'\n;({packer})',
  {TextEncoder, Blob, $:()=>({})}
)
const small = packer(103)
small.add('a',new Uint8Array(3))
assert.equal(small.finish().size,103)
assert.throws(()=>small.add('b',new Uint8Array(1)),/ZIP/)
assert.equal(small.finish().size,103)
console.log('OK: ZIP length includes central directory and end record')

assert.equal(chartKey({name:'!!!',difficulty:'FTR'}),'')
assert.equal(chartKey({name:'α',difficulty:''}),'')
assert.equal(lookup('Testify [FTR] [BYD].mp4')[0].status,'难度不符')
assert.equal(lookup('Testify [BYD].mp4.exe')[0].file,null)
assert.equal(lookup('Ｂ０１－Ｔｅｓｔｉｆｙ [ＢＹＤ].MP4')[0].status,'已匹配')
const sameName=['left','right'].map(folder=>({name:'Testify.mp4',webkitRelativePath:folder+'/Testify.mp4',size:1,lastModified:2}))
assert.equal(matchLibrary(tags,sameName)[0].status,'重复视频')
assert.equal(matchLibrary(tags,sameName,new Set(),new Map([[1,sameName[1]]]))[0].file,sameName[1])
console.log('OK: ambiguous labels, Unicode, empty identities and duplicate folder names')

const flat={name:'Testify.mp4',size:1,lastModified:2}
const filesByKey=files=>new Map(files.map(file=>[fileKey(file),file]))
const individual=filesByKey([flat])
const folders=filesByKey(sameName)
assert.equal(preferredFile(folders,fileKey(sameName[1])),sameName[1])
assert.equal(preferredFile(folders,fileKey(flat)),undefined)
assert.equal(preferredFile(filesByKey([sameName[0]]),fileKey(flat)),sameName[0])
assert.equal(preferredFile(filesByKey([sameName[0]]),fileKey(sameName[1])),undefined)
assert.equal(preferredFile(individual,fileKey(sameName[1])),flat)
for (const changed of [{lastModified:3},{size:2},{webkitRelativePath:'left/other.mp4'}])
  assert.equal(preferredFile(individual,fileKey({...sameName[0],...changed})),undefined)
for (const key of ['{','null','{}','[1,2,3]','["Testify.mp4",1,2,3]',null])
  assert.equal(preferredFile(individual,key),undefined)
console.log('OK: remembered choices, ambiguous sources and malformed storage')
