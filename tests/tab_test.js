// No recordings needed. End-to-end player splits are in fingering_test.js.
'use strict';
const assert=require('node:assert/strict');
const {lab}=require('./lab_eval');
const {trainTracks,unseenTracks,example}=require('./tab_samples');
assert.ok(unseenTracks.every(t=>!trainTracks.includes(t)));

const notes=Array.from({length:47},(_,i)=>[50,57,62,66].includes(38+i)?.95:.01);
const rows=notes.map(p=>Array(28).fill(p));
const out=lab.tabProbabilities({notes,rows});
assert.equal(out.length,6);
for(const string of out){
  assert.equal(string.length,22);
  assert.ok(string.every(p=>p>=0&&p<=1));
  assert.ok(Math.abs(1-string.reduce((a,b)=>a+b))<1e-10);
}
assert.ok(out[2][1]>out[2][0],'open D beats silence');
assert.ok(out[0][0]>out[0][1],'low E is silent');
assert.equal(lab.tabProbabilities(null),null);
assert.equal(lab.tabProbabilities({notes:notes.map(()=>NaN),rows}),null);

// Labels use the actual string, with zero reserved for silence.
const strings=[[2,50],[3,57],[4,62],[5,66]];
assert.deepEqual(example({notes,rows},strings).target,[0,0,1,3,4,3]);
assert.equal(example({notes,rows},[...strings,[5,67]]),null);
assert.equal(example({notes,rows},[[1,44]]),null);

// Override the network with strong evidence for an equivalent D barre.
// This can reorder the shortlist but cannot change the notes or add frets.
const first=lab.ccFingering('D',notes);
const barre=[-1,5,7,7,7,-1];
const probs=barre.map(f=>Array.from({length:22},(_,i)=>i===f+1?1:0));
const other=lab.ccFingering('D',notes,probs);
assert.deepEqual(other.shape,barre);
assert.deepEqual(other.midis,first.midis);
assert.equal(lab.ccFingering('D',notes.map(()=>0),probs),null);

const log=[{heard:'Am',fingering:{shape:[-1,0,2,2,1,0]}},{heard:'D',fingering:first}];
assert.equal(lab.tabText(log),[
  '   D    Am',
  'e|-2----0---|',
  'B|-3----1---|',
  'G|-2----2---|',
  'D|-0----2---|',
  'A|------0---|',
  'E|----------|'
].join('\n'));
assert.equal(log[0].heard,'Am');
const unknown=lab.tabText([{target:'C'},{heard:'Amaj7',fingering:{shape:[-1,12,14,13,14,12]}}]);
assert.ok(unknown.startsWith('   Amaj7  ?'));
assert.ok(!unknown.includes('C'));
assert.ok(unknown.includes('e|-12-----?---|'));
console.log('Neural string scoring, constrained decoding and tab checks passed');
