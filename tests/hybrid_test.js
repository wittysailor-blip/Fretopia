// Run with --speech to include all bundled spoken prompts (requires ffmpeg).
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {lab,analyse,sr}=require('./lab_eval');

function strum(midis){
  const peaks=new Float32Array(54),c=new Float32Array(12),r=new Float32Array(47);
  for(const m of midis)peaks[m-35]=c[m%12]=r[m-38]=1;
  const fit={r,direct:r,late:r,partial:new Float32Array(47),quality:.9};
  const rd=Array.from({length:12},()=>({rms:.2,m0:35,act:peaks.slice(),peaks:peaks.slice(),c,pe:c}));
  return {rd,fit};
}
const {rd,fit}=strum([50,57,62,66]);
const h=lab.ccHybrid(rd,lab.learnedPitch(rd,fit));
assert.equal(h.bass,2);
assert.equal(h.stable[2],1,'octave doubles vote once');
assert.equal(lab.ccConsensus(h,[2,6,9]),true);
assert.equal(lab.ccConsensus(h,[2,5,9]),false);
assert.equal(lab.ccPolyphonic(h,[2,6,9]),true);
assert.equal(lab.ccPolyphonic({...h,played:[50,57,62,66,67]},[2,6,9]),false);
assert.equal(lab.ccRecognize(rd,null,fit,[],true)?.heard,'D');
assert.equal(lab.ccRecognize(rd,null,{...fit,quality:.79},[],true),null);
assert.equal(lab.ccRecognize(rd,null,{...fit,late:null},[],true),null);
// A weaker fit can only recover a tentative name on an unbroken attack.
const soft={...fit,quality:.5};
assert.equal(lab.ccJudge(rd,null,soft,[],8).heard,null);
const recovered=lab.ccRecognize(rd,null,soft,[]);
assert.equal(recovered.heard,'D');
assert.equal(recovered.sure,false);
assert.equal(recovered.fingering,null);
assert.equal(recovered.polyphonic,false);
assert.equal(lab.ccRecognize(rd,null,soft,[],true),null);
assert.equal(lab.ccJudge(rd,null,{...fit,quality:.4}).heard,null);
assert.equal(lab.ccJudge(rd.map(v=>({...v,mono:true})),null,soft).heard,null);
assert.equal(lab.ccJudge(rd.slice(0,7),null,soft).heard,null);
const gap=rd.map((v,i)=>({...v,t:.015*i+(i>=6 ? .1 : 0)}));
assert.equal(lab.ccJudge(gap,null,soft).heard,null);
const noThird=strum([50,57,62]);
assert.equal(lab.ccJudge(noThird.rd,null,{...noThird.fit,quality:.5}).heard,null);
for(const [midis,name] of [[[50,57,60,66],'D7'],[[48,52,55,59,64],'Cmaj7'],[[40,47,52,55,59,64],'Em']]){
  const s=strum(midis);
  assert.equal(lab.ccRecognize(s.rd,null,s.fit,[])?.heard,name);
}
// A transient minor third wins the energy sum but cannot defeat agreement
// from the sustained notes and learned major third.
const conflict=rd.map(v=>({...v,pe:v.pe.slice()}));
conflict[0].pe[5]=13;
assert.equal(lab.ccJudge(conflict,null,fit,[],3).heard,null);
assert.equal(lab.ccJudge(conflict,null,fit,[]).heard,'D');
// The third must be present in consecutive views. A high neural score
// alone cannot turn disconnected peaks into a sustained chord.
for(let i=2;i<rd.length;i+=3)rd[i].peaks[66-35]=0;
assert.equal(lab.ccJudge(rd,null,fit,[]).heard,null);

// Additional seeded noise bursts vary level, roll-off, decay and background.
let seed=40123;
const rand=()=>(seed=seed*16807%2147483647)/2147483647;
for(let k=0;k<100;k++){
  const start=Math.round(.30*sr),gain=.01+.85*rand(),alpha=10**(-2*rand()),decay=30*rand();
  let lp=0;
  const pcm=Float32Array.from({length:sr},(_,i)=>{
    const white=2*rand()-1;
    lp+=alpha*(white-lp);
    return .002*white+(i>=start?gain*lp*Math.exp(-decay*(i-start)/sr):0);
  });
  const s=analyse(pcm,start);
  const result=lab.ccRecognize(s.rd,null,s.evidence,s.before);
  assert.ok(!result?.heard&&!result?.fingering,'noise burst '+k);
}
console.log('Hybrid fixtures and 100 noise bursts passed');

if(process.argv.includes('--speech')){
  const dir=path.join(__dirname,'../sounds/voice');
  const files=fs.readdirSync(dir).filter(f=>f.endsWith('.mp3'));
  let windows=0,passed=0,names=0,recovered=0;
  for(const file of files){
    const raw=execFileSync('ffmpeg',['-loglevel','error','-i',path.join(dir,file),
      '-ac','1','-ar',String(sr),'-f','f32le','pipe:1'],{maxBuffer:8e6});
    const pcm=new Float32Array(raw.buffer,raw.byteOffset,raw.length/4);
    for(let i=0;i<pcm.length;i+=Math.round(sr*.25)){
      const {rd,evidence,before}=analyse(pcm,i);
      const result=lab.ccRecognize(rd,null,evidence,before);
      windows++;
      if(result)passed++;
      assert.ok(!result?.fingering,'no fingering for speech');
      if(result?.heard)names++;
      if(lab.ccRecognize(rd,null,evidence,before,true))recovered++;
    }
  }
  console.log({files:files.length,windows,passed,names,recovered});
  assert.ok(windows>0);
  assert.equal(names,0,'named a spoken prompt');
  assert.equal(recovered,0,'voice exception admitted speech');
}

// Independent transfer check. Many comping windows have partial or altered
// voicings, so compare sounding pitch classes only for representable sets.
const arg=process.argv.indexOf('--guitarset');
if(arg!==-1){
  const {guitarSet}=require('./pitch_samples');
  const scores={};
  for(const phase of [3,4,5,9])scores[phase]={exact:0,wrong:0,unnamed:0};
  let total=0,eligible=0;
  for(const {midi,rd,before,evidence} of guitarSet(process.argv[arg+1],process.argv[arg+2],'test')){
    total++;
    const pcs=new Set(midi.map(m=>m%12));
    const matches=chord=>chord.pcs.length===pcs.size&&chord.pcs.every(pc=>pcs.has(pc));
    if(!lab.CHORD_VOCAB.some(matches))continue;
    eligible++;
    const result=lab.ccRecognize(rd,null,evidence,before);
    for(const phase of [3,4,5,9]){
      const name=phase===9?result?.heard:result&&lab.ccJudge(rd,null,evidence,before,phase).heard;
      if(!name)scores[phase].unnamed++;
      else if(matches(lab.chordParse(name)))scores[phase].exact++;
      else scores[phase].wrong++;
    }
  }
  assert.ok(eligible>0);
  console.log({total,eligible,scores});
}
