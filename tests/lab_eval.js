// Offline Lab naming benchmark. Known attacks isolate the DSP from onset/voice detection.
// Usage: node tests/lab_eval.js [path/to/Guitar_Only] [dev|test|all]
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {readWav,frames,NAMES}=require('./real_chords_eval');
const read=n=>fs.readFileSync(path.join(__dirname,'../src',n+'.js'),'utf8');
const lab=new Function(
  ['engine','voicing','listen','hear','strum','pitchweights','pitch','temporal','tabweights','tablature','fingering','chordcheck'].map(read).join('\n')+
  '\nreturn {tabText,tabRows,tabProbabilities,ccFingering,STANDARD_GUITAR,ccTemporal,ccSegment,ccName,CHORD_VOCAB,ccHybrid,ccConsensus,ccPolyphonic,pitchRows,chromaRows,pitchNet,learnedPitch,chordParse,ccRecognize,STRUM_THRESHOLD,ccJudge,ccCancel,ccResidual,ccSpectrum,strumFeatures,strumScore,fit:GuitarFit(PCEngineModule(),Resampler)};')();
const {ccRecognize,ccCancel,ccResidual,ccSpectrum,fit}=lab;
const sr=44100;
function checkDSP(){
  const peaks=new Float32Array(47);
  peaks[2]=1;peaks[21]=.3;peaks[30]=.2;
  assert.equal(ccCancel(peaks),null,'third and fifth harmonics alone');
  peaks[7]=.6;
  const clean=ccCancel(peaks);
  assert.ok(clean[21]<.1&&clean[30]<.06);
  assert.equal(clean[7],peaks[7]);
  assert.ok(peaks[21]>.29,'source remains intact');
  const frame={m0:38,peaks,act:peaks,rms:.03};
  const room=Array(8).fill(frame);
  assert.equal(ccSpectrum(room,room),null,'steady background');
  assert.ok(ccSpectrum(room,room.map(v=>({...v,rms:.001}))));
  assert.ok(Math.abs(ccResidual(new Float64Array(12).fill(1/12),[0,4,7])-.75)<1e-6);
}
function analyse(x,start){
  // Supply up to 300 ms of local background before the attack and pad silence
  // on short files. The fit uses the same four windows as the live checker.
  const lead=Math.round(.30*sr),pcm=new Float32Array(lead+Math.round(.51*sr));
  pcm.set(x.subarray(Math.max(0,start-lead),start+pcm.length-lead),Math.max(0,lead-start));
  const views=frames(pcm,sr,'app'),t=lead/sr;
  const before=views.filter(v=>v.t<t-.06);
  const rd=views.filter(v=>v.t>=t+.035&&v.t<=t+.45&&v.max>0);
  const evidence=fit({audio:pcm.subarray(lead),sr,epoch:1});
  return {rd,before,evidence};
}
function noise(seed,kind){
  const rand=()=>2*(seed=seed*16807%2147483647)/2147483647-1;
  const f=440*2**((40+seed%24-69)/12);
  let lp=0,lp2=0;
  return Float32Array.from({length:sr},(_,i)=>{
    const t=i/sr-.35,w=rand();
    lp+=.06*(w-lp);lp2+=.06*(lp-lp2);
    if(kind==='steady')return .1*lp2;
    const phase=2*Math.PI*f*t;
    if(kind==='fan')return .2*lp+.05*(Math.sin(phase)+Math.sin(2*phase)+Math.sin(3*phase))*(t<0?.6:1);
    if(t<0)return .0001*w;
    if(kind==='harmonics')return .08*(Math.sin(phase)+.6*Math.sin(3*phase)+.5*Math.sin(5*phase))+.002*w;
    if(kind==='white')return .15*w;
    if(kind==='tap')return .5*lp*Math.exp(-24*t);
    if(kind==='hum')return .07*Math.sin(2*Math.PI*110*t)+.01*w;
    return .6*lp2;
  });
}
function* clips(dir,split){
  for(const [key,label] of Object.entries(NAMES)){
    const folder=path.join(dir,key);
    const files=fs.readdirSync(folder).filter(f=>/\.wav$/i.test(f)).sort((a,b)=>parseInt(a.replace(/\D/g,''))-parseInt(b.replace(/\D/g,'')));
    assert.equal(files.length,200,key);
    for(const [i,file] of files.entries()){
      // First 25 takes per room and chord for development. Hold the rest out.
      if(split!=='all'&&(i%100<25)!==(split==='dev'))continue;
      const wav=readWav(path.join(folder,file)),x=wav.x;
      assert.equal(wav.sr,sr);
      let peak=0;for(const v of x)peak=Math.max(peak,Math.abs(v));
      const start=x.findIndex(v=>Math.abs(v)>.25*peak);
      assert.ok(start>=0,file);
      yield {group:i<100?'quiet':'noisy',label,x,start};
    }
  }
}
function* recordings(dir,split){
  for(const {group,label,x,start} of clips(dir,split)){
    yield {group,label,sample:analyse(x,start)};
  }
}
function run(dir,split='test'){
  checkDSP();
  assert.ok(['dev','test','all'].includes(split));
  const scores={};
  function score(group,label,sample){
    const {rd,before,evidence}=sample;
    const name=ccRecognize(rd,null,evidence,before)?.heard;
    const s=scores[group]??={total:0,correct:0,wrong:0,abstained:0};
    s.total++;
    if(!name)s.abstained++;
    else if(name===label)s.correct++;
    else s.wrong++;
  }
  if(dir)for(const {group,label,sample} of recordings(dir,split))score(group,label,sample);
  for(const kind of ['white','filtered','steady','tap','hum','fan','harmonics']){
    for(let i=1;i<=40;i++){
      const x=noise(i+(split==='dev'?100:1000),kind);
      score(kind,null,analyse(x,Math.round(.35*sr)));
    }
  }
  console.table(scores);
  for(const [group,s] of Object.entries(scores)){
    if(group==='quiet'||group==='noisy'){
      assert.ok(s.correct/s.total>=.78,group+' recall');
      assert.ok(s.wrong/s.total<=.04,group+' wrong names');
    }
    else assert.equal(s.wrong,0,group);
  }
}
if(require.main===module)run(process.argv[2],process.argv[3]);
module.exports={lab,clips,recordings,analyse,noise,sr};
