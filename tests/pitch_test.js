// node tests/pitch_test.js [GuitarSet-mic-directory JAMS-directory]
'use strict';
const assert=require('node:assert/strict');
const {lab}=require('./lab_eval');
const {guitarSet}=require('./pitch_samples');

const peaks=new Float32Array(54),c=new Float32Array(12),r=new Float32Array(47);
const pitches=[50,57,62,66];
for(const m of pitches)peaks[m-35]=c[m%12]=r[m-38]=1;
const fit={r,direct:r,late:r,partial:new Float32Array(47),quality:.85};
const rd=Array(12).fill({rms:.2,m0:35,act:peaks.slice(),peaks,c,pe:c});
const estimate=lab.learnedPitch(rd,fit);
const selected=values=>values.flatMap((x,i)=>x>=.5?[i]:[]);
assert.deepEqual(selected(estimate.notes).map(i=>38+i),pitches);
assert.deepEqual(selected(estimate.chroma),[2,6,9]);
assert.equal(lab.learnedPitch(rd.slice(0,5),fit),null);
assert.equal(lab.learnedPitch(rd,{...fit,late:null}),null);
assert.equal(lab.ccRecognize(rd,null,{...fit,late:null},[]).heard,'D');
// A soft F# still has three successive peaks. Removing those peaks
// entirely must suppress the name even if the network predicts the third.
peaks[66-35]=.081;
r[66-38]=.2;
assert.equal(lab.ccJudge(rd,null,fit,[],false).heard,null);
assert.equal(lab.ccRecognize(rd,null,fit,[]).heard,'D');
peaks[66-35]=0;
assert.equal(lab.ccRecognize(rd,null,fit,[]).heard,null);
peaks[66-35]=NaN;
assert.equal(lab.learnedPitch(rd,fit),null);

function evaluate(audio,annotations){
  const scores={};
  function score(key,predicted,reference){
    const s=scores[key]??={windows:0,hits:0,predicted:0,expected:0};
    s.windows++;
    s.hits+=predicted.filter(m=>reference.has(m)).length;
    s.predicted+=predicted.length;
    s.expected+=reference.size;
  }
  for(const {player,midi,rd,evidence} of guitarSet(audio,annotations,'test')){
    // Include unusable views as misses. This measures the estimator in
    // isolation, before strum classification or chord template matching.
    const out=lab.learnedPitch(rd,evidence);
    for(const id of [player,'all']){
      score(id+' notes',selected(out?.notes??[]).map(i=>38+i),new Set(midi));
      score(id+' chroma',selected(out?.chroma??[]),new Set(midi.map(m=>m%12)));
    }
  }
  for(const s of Object.values(scores)){
    s.precision=s.hits/s.predicted;
    s.recall=s.hits/s.expected;
    s.f1=2*s.hits/(s.predicted+s.expected);
  }
  console.table(scores);
  assert.ok(scores['all notes'].f1>.65);
  assert.ok(scores['all chroma'].f1>.70);
}
if(process.argv[2])evaluate(...process.argv.slice(2));
