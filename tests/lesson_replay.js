// Replay complete practice worker packets with the chart on the audio clock.
// node tests/lesson_replay.js /path/to/Guitar_Only [speech-directory] [index.html]
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {readWav,NAMES,CHORD_SHAPES}=require('./real_chords_eval');
const [directory,speech,build]=process.argv.slice(2);
const page=fs.readFileSync(build||path.join(__dirname,'../index.html'),'utf8');
function section(start,end){
  const i=page.indexOf(start),j=page.indexOf(end,i+1);
  assert(i>=0&&j>i,start);
  return page.slice(i,j);
}
const source=new Function(
  (page.includes('function createGuitarDSP()')?
    section('function createNoteTracker(','function openTranscription(')+
    section('function createGuitarDSP()','const guitarDSP='):'')+
  section('function createPracticeAudio()','const Practice={')+
  section('const Practice={','\n};')+'\n};\n'+section('\nconst Player={','function rr(')+
  'return Practice.source();')();
const run=new Function('self','postMessage',source);
const sr=44100,step=1.25;
// Exercise both the original shape rules and the named-chart path.
const mode=process.env.SYMBOLS?'SYMBOL':'CHORD';
const shape=name=>CHORD_SHAPES[name].map((f,i)=>f<0?'MUTE':[40,45,50,55,59,64][i]+f);
function replay(clips,targets){
  const worker={},results=[],notes=targets.map((chord,eventId)=>{
    const slots=shape(chord),notes=slots.filter(Number.isInteger);
    return {start:step*eventId,eventId,chord,plans:[{mode,notes,slots}],toleranceMs:300};
  });
  run(worker,m=>results.push(...m.results));
  const send=data=>worker.onmessage({data:{epoch:1,...data}});
  send({init:{bpm:60,kind:'chords',hasPoly:true,notes,t:-1,runId:1,passId:1},sr,gate:.008});
  const x=new Float32Array(sr*(1+step*clips.length));
  for(const [i,clip] of clips.entries()){
    x.set(clip.subarray(0,sr),Math.round(sr*(1.05+i*step)));
  }
  const clock={segments:[{at:1e9,song:0,speed:1}]};
  for(let i=0;i<x.length;i+=480){
    const pcm=x.subarray(i,i+480);
    send({pcm,seq:i/480,clock,speed:1,end:(i+pcm.length)/sr,lat:0,clicks:[]});
  }
  assert.equal(results.length,notes.length);
  for(const r of results)if(r.state==='hit'){
    assert.equal(r.credit.eventId,r.eventId);
    assert.ok(Math.abs(r.credit.signedErrorNs)<=300000000);
    if(!build)assert.ok(r.verdict.recognition,'missing live strum decision');
  }
  assert.equal(new Set(results.map(r=>r.eventId)).size,notes.length);
  return results.sort((a,b)=>a.eventId-b.eventId);
}
const tones=[],names=[],wrong=[];
const indices=process.env.SECOND_SET?[8,27,56,78,115,133,166,183]:[41,91,141,191];
for(const index of indices){
  for(const [key,name] of Object.entries(NAMES)){
    const folder=path.join(directory,key);
    const files=fs.readdirSync(folder).filter(f=>f.endsWith('.wav')).sort((a,b)=>parseInt(a.replace(/\D/g,''))-parseInt(b.replace(/\D/g,'')));
    const {x,sr:rate}=readWav(path.join(folder,files[index]));
    assert.equal(rate,sr);
    const peak=x.reduce((m,v)=>Math.max(m,Math.abs(v)),0);
    const start=x.findIndex(v=>Math.abs(v)>.25*peak);
    tones.push(x.subarray(Math.max(0,start-2205)).map(v=>.45*v/peak));
    names.push(name);
    wrong.push(({G:'Em',F:'C',Bm:'Am',C:'G'})[name]||(name.endsWith('m')?name[0]:name+'m'));
  }
}
function score(label,clips,targets){
  const results=replay(clips,targets);
  const hits=results.filter(r=>r.state==='hit').length;
  const named=results.filter(r=>r.verdict?.recognition?.heard===names[r.eventId]).length;
  if(!build&&label==='correct')assert.ok(named>0,'expected hybrid recognition');
  const shapes=results.filter(r=>r.verdict?.recognition?.shape).length;
  const score=results.reduce((sum,r)=>sum+(r.points||0),0)/clips.length;
  console.log(mode,label,{clips:clips.length,hits,named,shapes,score});
  if(!build&&label==='correct')assert.ok(shapes>0,'expected fingering estimates');
  if(process.env.DETAIL)for(const {state,verdict:v,eventId:i,reason} of results)
    console.log(i,names[i],targets[i],state,v?.reason||reason,v?.recognition?.heard,v?.recognition?.sure,v?.matched?.join(),v?.extra?.join(),v?.recognition?.shape?.join());
  return hits;
}
const correct=score('correct',tones,names);
assert.equal(score('wrong',tones,wrong),0);
if(!build)assert.ok(correct>(process.env.SECOND_SET?12:4),'improve on Phase 19');
if(!build&&mode==='SYMBOL')assert.ok(correct>=.80*tones.length,'named chord hit rate');
let seed=719;
const bursts=names.map((_,i)=>{
  let lp=0;
  return Float32Array.from({length:sr},(_,j)=>{
    const noise=2*(seed=seed*16807%2147483647)/2147483647-1;
    lp+=[1,.1,.03,.005][i%4]*(noise-lp);
    return .35*lp*(i%3===0?Math.exp(-20*j/sr):1);
  });
});
assert.equal(score('noise',bursts,names),0);
if(speech){
  const words=[];
  for(const {x} of require('./speech_samples').commands(speech,'test')){
    words.push(x);
    if(words.length===names.length)break;
  }
  assert.equal(score('speech',words,names),0);
}
