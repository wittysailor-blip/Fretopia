// node tests/fingering_test.js [GuitarSet-mic-directory JAMS-directory]
'use strict';
const assert=require('node:assert/strict');
const {lab}=require('./lab_eval');
const {guitarSet}=require('./pitch_samples');
const asMidi=shape=>shape.flatMap((f,s)=>f<0?[]:[lab.STANDARD_GUITAR[s]+f]);
const scores=ms=>{
  const notes=new Float32Array(47);
  for(const m of ms)notes[m-38]=.95;
  return notes;
};
function check(result,name){
  const {shape,positions,midis}=result;
  assert.deepEqual(shape,positions[0]);
  assert.ok(positions.length<=3);
  assert.equal(new Set(positions.map(s=>s.join())).size,positions.length);
  assert.deepEqual(new Set(midis.map(m=>m%12)),new Set(lab.chordParse(name).pcs));
  for(const p of positions){
    assert.equal(p.length,6);
    assert.ok(p.every(f=>Number.isInteger(f)&&f>=-1&&f<=20));
    const frets=p.filter(f=>f>0);
    assert.ok(Math.max(...frets)-Math.min(...frets)<=3);
    assert.deepEqual(asMidi(p),midis,'alternate positions preserve exact pitches');
  }
}

for(const [name,shape] of [
  ['F',[1,3,3,2,1,1]],['F',[-1,-1,3,2,1,1]],['D',[-1,-1,0,2,3,2]],
  ['Am',[-1,0,2,2,1,0]],['Am',[5,7,7,5,5,5]],['E',[12,14,14,13,12,12]],
  ['C',[-1,3,2,0,1,0]],['C',[-1,3,5,5,5,3]]
]){
  const result=lab.ccFingering(name,scores(asMidi(shape)));
  check(result,name);
  assert.deepEqual(result.shape,shape);
}
const d=scores([50,57,62,66]);
assert.ok(lab.ccFingering('D',d).positions.length>1);
assert.equal(lab.ccFingering('D',scores([50,57,62])),null,'missing third');
assert.equal(lab.ccFingering('D',scores([50,57,62,66,67])),null,'conflicting note');
assert.equal(lab.ccFingering('E',scores([40,44,47])),null,'two pitches need low E');
assert.equal(lab.ccFingering('Em',scores([40,47,52,55,59,64,67])),null,'seven notes');
assert.equal(lab.ccFingering('D',d.map(x=>x*.49)),null,'weak evidence');
assert.equal(lab.ccFingering('D',new Float32Array(47).fill(NaN)),null);

function evaluate(audio,annotations){
  const stats={windows:0,named:0,estimated:0,exact:0,anyPosition:0,exactMidi:0,
    matchingNotes:0,predictedNotes:0,referenceNotes:0};
  for(const {strings,midi,rd,evidence,before} of guitarSet(audio,annotations,'test')){
    stats.windows++;
    const result=lab.ccRecognize(rd,null,evidence,before);
    if(result?.heard)stats.named++;
    if(!result?.fingering)continue;
    const f=result.fingering;
    check(f,result.heard);
    stats.estimated++;
    const matches=shape=>strings.filter(([s,m])=>shape[s]>=0&&lab.STANDARD_GUITAR[s]+shape[s]===m).length;
    const exact=shape=>matches(shape)===strings.length&&f.midis.length===strings.length;
    if(exact(f.shape))stats.exact++;
    if(f.positions.some(exact))stats.anyPosition++;
    if(f.midis.join()===midi.slice().sort((a,b)=>a-b).join())stats.exactMidi++;
    stats.matchingNotes+=matches(f.shape);
    stats.predictedNotes+=f.midis.length;
    stats.referenceNotes+=strings.length;
  }
  const f1=2*stats.matchingNotes/(stats.predictedNotes+stats.referenceNotes);
  console.log(stats,'sounding string/fret F1 on estimates',f1);
  assert.ok(stats.estimated>0&&stats.exact>0&&f1>.60);
}
if(process.argv[2])evaluate(...process.argv.slice(2));
console.log('Guitar fingering checks passed');
