// node tests/strum_test.js [Guitar_Only [directory of 44.1 kHz environmental WAVs]]
'use strict';
const assert=require('node:assert/strict');
const {lab}=require('./lab_eval');
const {examples}=require('./strum_samples');
const [dir,esc]=process.argv.slice(2);
const scores={};
assert.equal(lab.ccRecognize([],null,null,[]),null);
assert.equal(lab.ccRecognize(Array(4).fill({}), 'G',{error:'GAP'},[]),null);
assert.equal(lab.strumScore({fit:NaN}),0);
// Verify a positive decision even on machines without the recordings.
// The same pitches and attack fit must not bypass a failed signal check.
const peaks=new Float32Array(54),chroma=new Float32Array(12),r=new Float32Array(47);
for(const midi of [50,57,62,66])peaks[midi-35]=chroma[midi%12]=r[midi-38]=1;
const fit={r,direct:r,quality:.85};
const chord=[1,.9,.8,.7,.6].map(rms=>({rms,m0:35,act:peaks,peaks,c:chroma,pe:chroma}));
for(const gain of [1,.001]){
  const rd=chord.map(v=>({...v,rms:v.rms*gain}));
  assert.equal(lab.ccRecognize(rd,null,fit,[])?.heard,'D');
}
const invalid=chord.map(v=>({...v,rms:NaN}));
assert.equal(lab.ccJudge(invalid,null,fit,[]).heard,'D');
assert.equal(lab.ccRecognize(invalid,null,fit,[]),null);
for(const {group,label,sample} of examples(dir,'test',esc)){
  const {rd,evidence,before}=sample;
  const score=lab.strumScore(lab.strumFeatures(rd,evidence));
  assert.ok(score>=0&&score<=1);
  const result=lab.ccRecognize(rd,null,evidence,before);
  assert.equal(result!==null,score>=lab.STRUM_THRESHOLD);
  const baseline=lab.ccJudge(rd,null,evidence,before).heard;
  const s=scores[group]??={clips:0,passed:0,before:0,after:0,correct:0,wrong:0,
    phase2Correct:0,phase2Wrong:0,phase3Correct:0,phase3Wrong:0,phase4Correct:0,phase4Wrong:0,gained:0,lost:0,shapes:0,phase8Correct:0,phase8Wrong:0,recovered:0};
  if(result){
    const previous=lab.ccJudge(rd,null,evidence,before,5);
    const phase8=lab.ccJudge(rd,null,evidence,before,8);
    assert.equal(previous.heard,phase8.heard,'adding a shape must preserve the name');
    assert.equal(previous.sure,phase8.sure);
    if(phase8.heard){
      s[phase8.heard===label?'phase8Correct':'phase8Wrong']++;
      assert.equal(result.heard,phase8.heard,'never replace an accepted chord');
    }else if(result.heard){
      s.recovered++;
      assert.ok(!result.sure&&!result.fingering&&!result.polyphonic);
      assert.equal(lab.ccRecognize(rd,null,evidence,before,true),null);
    }
    assert.equal(result.sure,phase8.sure);
    if(result.fingering){
      assert.ok(result.heard&&result.sure);
      assert.ok(label,'no fingering for noise');
      const phase6=lab.ccJudge(rd,null,evidence,before,6);
      assert.deepEqual(result.fingering.midis,phase6.fingering.midis);
      s.shapes++;
    }
  }
  if(result)for(const phase of [2,3,4]){
    const name=lab.ccJudge(rd,null,evidence,before,phase).heard;
    if(name)s['phase'+phase+(name===label?'Correct':'Wrong')]++;
    if(phase===4&&label&&name!==result.heard){
      if(result.heard===label)s.gained++;
      if(name===label)s.lost++;
    }
  }
  s.clips++;
  if(result)s.passed++;
  if(baseline)s.before++;
  if(result?.heard){
    assert.equal(result.heard,baseline,'classifier must not rename chords');
    s.after++;
    if(label===result.heard)s.correct++;else s.wrong++;
  }
  if(!result)assert.equal(lab.ccRecognize(rd,'D',evidence,before),null);
}
console.table(scores);
for(const [group,s] of Object.entries(scores)){
  if(group==='quiet'||group==='noisy'){
    assert.ok(s.passed/s.clips>=.97,group+' strum recall');
    assert.ok(s.correct/s.clips>=.78,group+' chord recall');
    assert.ok(s.wrong/s.clips<=.04,group+' wrong names');
  }else if(group!=='environment'){
    assert.ok(s.passed/s.clips<=.10,group+' false strums');
    assert.equal(s.after,0,group+' false chord names');
  }
}
if(dir){
  const total=k=>scores.quiet[k]+scores.noisy[k];
  assert.ok(total('correct')>total('phase8Correct'),'recover real chords');
  assert.ok(total('wrong')<=total('phase8Wrong'),'avoid extra wrong names');
  assert.ok(total('shapes')>0,'no guitar shapes detected');
  assert.ok(total('correct')>total('phase2Correct'),'learned chroma should improve chord recall');
  assert.ok(total('wrong')<=total('phase2Wrong'),'avoid increasing wrong names');
  assert.ok(total('phase4Correct')>total('phase3Correct'),'hybrid should improve chord recall');
  assert.ok(total('phase4Wrong')<=total('phase3Wrong'),'hybrid should avoid extra wrong names');
  assert.ok(total('phase8Correct')>total('phase4Correct'),'temporal chord recall');
  assert.ok(total('phase8Wrong')<=total('phase4Wrong'),'temporal wrong names');
}
if(esc){
  assert.ok(scores.environment?.clips>0,'no environmental recordings found');
  assert.equal(scores.environment.after,0,'environmental false chord names');
}
