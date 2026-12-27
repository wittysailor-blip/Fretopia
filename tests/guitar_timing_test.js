// Replay the actual worker source from the packaged page in a separate
// global scope. Buffer all replies to simulate a stalled drawing thread.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const page=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
function section(from,to){
  const i=page.indexOf(from),j=page.indexOf(to,i);
  assert(i>=0&&j>i,from);
  return page.slice(i,j);
}
const load=new Function('ctx','Mic','S','now','buzz','Worker','URL','Blob','NATIVE',
  section('function createNoteTracker(', 'function openTranscription(')+
  section('function createGuitarDSP()', 'const guitarDSP=')+
  section('function createPracticeAudio()', 'const Practice={')+
  section('const Practice={','\n};')+'\n};\n'+section('\nconst Player={','function rr(')+
  'return {GuitarClock,guitarPoints,evenRound,Player,Practice,Ear};');
function fixture(native){
  const ctx={currentTime:0},mic={gate:.008},noop=()=>{};
  class Inline {
    constructor(source){
      this.replies=[];
      new Function('self','postMessage',source)(this,m=>this.replies.push(structuredClone(m)));
      this.process=this.onmessage;
    }
    postMessage(m){this.process({data:structuredClone(m)});}
    flush(){for(const m of this.replies.splice(0))this.onmessage({data:m});}
    terminate(){}
  }
  const api=load(ctx,mic,{inst:'guitar'},noop,noop,Inline,{createObjectURL:b=>b.js},class{constructor(parts){this.js=parts.join('');}},native);
  const p=api.Player;
  Object.assign(p,{kind:'tab',key:'guitar',running:true,mode:'mic',bpm:120,speed:1,
    notes:[{start:0,beats:.1,midi:50}],t:-2,lastAudio:0,wait:false,clicks:[],pops:[],
    hud:noop,btn:noop,streak:0,best:0,guide:false,listen:false});
  p.beginPass(true);p.armClock();
  return {...api,p,ctx,mic};
}
{
  const {p,ctx,mic,evenRound,guitarPoints,Practice}=fixture();
  assert.deepEqual([-2.5,-1.5,.5,1.5,2.5].map(evenRound),[-2,-2,0,2,2]);
  const four={notes:[1,2,3,4,5],matched:[1,2,3,4]};
  assert.equal(guitarPoints(four,-2086000,150000000,false),85);
  assert.equal(guitarPoints(four,null,0,true),80);
  const triad={notes:[50,57,62,66],matched:[50,57,66],symbol:true};
  assert.equal(guitarPoints(triad,0,150000000,false),100);
  assert.equal(guitarPoints(triad,75000000,150000000,false),88);
  assert.equal(guitarPoints(triad,150000001,150000000,false),0);
  assert.equal(guitarPoints({...triad,symbol:false},0,150000000,false),81);
  assert.equal(guitarPoints(null,0,0,false),100);
  assert.equal(guitarPoints(null,1,0,false),0);
  assert.equal(guitarPoints(null,50000000,100000000,false),88);
  const n=p.notes[0];
  for(const [level,ms] of [[1,300],[2,200],[3,150]]){
    p.song={lvl:level};
    for(const sign of [-1,1]){
      const edge=1+sign*ms/1000;
      assert.equal(p.owner({t:edge}),n);
      assert.equal(p.owner({t:edge+sign*1e-9}),null);
    }
  }
  n.toleranceMs=0;
  assert.equal(p.owner({t:1}),n);assert.equal(p.owner({t:1.000000001}),null);
  n.toleranceMs=300;
  ctx.currentTime=1.05;p.setSpeed(.5);
  ctx.currentTime=1.25;p.setSpeed(.75);
  for(const [t,ns] of [[.9,-100000000],[1.05,50000000],[1.15,100000000],[1.35,225000000]]){
    const a={t};assert.equal(p.owner(a),n);assert.equal(a.errorNs,ns);
  }
  const frozen=p.beatAt(ctx.currentTime),ledger=p.credits;
  p.pause();assert.equal(p.t,frozen);assert.equal(p.credits,ledger);
  p.running=true;p.lastAudio=10;p.armClock();
  assert.equal(p.beatAt(10),frozen);
  mic.native=true;assert.equal(p.previewReason(),'CLOCK');
  p.wait=true;assert.equal(p.previewReason(),null);
  p.wait=false;mic.native=false;p.part={yt:true,song:false};
  // A YouTube part is scored on the video's own clock (v81). Only the app's own
  // guide sound stays unscored on the speaker: it plays the target itself.
  assert.equal(p.previewReason(),null);
  p.part=null;p.guide=true;assert.equal(p.previewReason(),'PLAYBACK');
  p.guide=false;
  assert.equal(Practice.worker,null);
}
{
  const {p}=fixture();
  p.wait=true;p.outLag=()=>.07;
  let shown;
  p.draw2=()=>{shown=p.t;};
  for(const beat of [0,.02,1]){
    p.t=beat;p.draw();
    assert.equal(shown,beat,'WAIT cursor stays on the target, including just after a hit');
    assert.equal(p.t,beat);
  }
  p.wait=false;p.draw();
  assert.equal(shown,.86,'timed playback still compensates output latency');
  assert.equal(p.t,1);
}
{
  const {p,ctx,Practice,Ear}=fixture();
  const Parts={recordPass(){}};
  new Function('Parts','toast',section('Parts.loop=function(P)','function scoreOf(P)'))(Parts,()=>{});
  p.part={loop:true,passes:0,song:false};
  const n=p.notes[0],old=p.credits;
  n.state='hit';n.points=91;n.score=.91;n.judged=true;
  old.set(0,{points:91});
  assert(Parts.loop(p));
  assert.equal(p.passId,2);assert.equal(p.credits.size,0);assert.equal(old.get(0).points,91);
  assert.equal(n.points,null);assert.equal(n.judged,false);
  Object.assign(Ear,{sr:44100,active:true,lat:0,want:{voice:'notes'}});
  const pack=()=>{
    ctx.currentTime+=512/Ear.sr;
    Ear.push(new Float32Array(512),ctx.currentTime,false);
  };
  for(let i=0;i<45;i++){
    pack();Practice.worker.flush();
    if(i<43)assert.equal(Practice.warming,true);
  }
  assert.equal(Practice.warming,false);
  assert.equal(p.beatAt(44*512/Ear.sr),0);
  const pass=p.credits,stale=Practice.worker;
  // Stall beyond the queue bound. Old audio may not award a point or
  // turn missing evidence into a failed performance.
  for(let i=0;i<46;i++)pack();
  assert.notEqual(Practice.worker,stale);
  assert.equal(n.captureGap,true);
  stale.flush();assert.equal(p.credits,pass);assert.equal(p.passId,2);
  assert.deepEqual(p.scores(),[]);
}
function replay(sr,midi,packets,delay,options={}){
  const {p,Ear,Practice,ctx,mic}=fixture(options.native);
  mic.native=!!options.native;
  Ear.hardwareTiming=!!options.hardware;
  const n=p.notes[0];n.midi=midi;n.plans[0].notes=[midi];
  if(options.wait){p.wait=true;p.armClock();}
  if(options.chord){
    p.kind='chords';n.chord='E';n.plans=[{mode:'CHORD',notes:[40,47,52,56,59,64],slots:[40,47,52,56,59,64]}];
  }
  Object.assign(Ear,{sr,active:true,lat:options.lat||0,want:{voice:'notes'}});
  const tones=options.tones||[midi];
  const buf=new Float32Array(sr*2);
  for(const pitch of tones){
    const f=440*2**((pitch-69)/12);
    for(let i=0;i<buf.length;i++){
      const t=i/sr-(options.onset??1.06);
      if(t<=0)continue;
      const a=t*2*Math.PI*f;
      buf[i]+=.04*Math.min(1,t*350)*Math.exp(-t)*(Math.sin(a)+.26*Math.sin(2*a));
    }
  }
  let k=0,worker,held=false;
  for(let i=0;i<buf.length;){
    const d=buf.subarray(i,i+packets[k++%packets.length]);
    i+=d.length;ctx.currentTime=i/sr;
    // The UI publishes the target after the frame that crosses the line.
    // Its opening time is the crossing itself, even if audio arrived first.
    if(p.wait&&!p.waitTarget&&ctx.currentTime>=1+(options.frameDelay||0)){
      p.t=0;p.waitTarget=n;n.waitSince=1;
    }
    if(options.speed&&ctx.currentTime>1.12&&p.speed===1)p.setSpeed(.5);
    Ear.push(d,ctx.currentTime,false);
    if(!worker)worker=Practice.worker;
    assert.ok(worker&&!Practice.failed);
    assert.equal(Practice.worker,worker);
    if(delay&&ctx.currentTime>1.08&&ctx.currentTime<1.35){held=true;continue;}
    if(held&&options.cancel){
      const reply=worker.replies.find(m=>m.results.some(r=>r.state==='hit'));
      assert.ok(reply);
      p.pause();p.running=true;
      worker.flush();assert.equal(n.judged,undefined);
      p.beginPass();p.armClock();
      Practice.start(p,ctx.currentTime);
      Practice.receive(reply);assert.equal(p.credits.size,0);assert.equal(n.judged,undefined);
      return;
    }
    worker.flush();
  }
  const credit=p.credits.get(0);
  if(n.state==='hit'){
    assert.equal(p.streak,1);assert.equal(credit.points,n.score*100);
    p.captureGap(2);assert.equal(p.credits.get(0),credit);
  }
  if(options.chord&&n.state==='hit'){
    assert.ok(n.verdict.recognition,'live strum check must reach the score ledger');
    assert.equal(n.verdict.status,'PASS');
  }
  return {state:n.state,points:credit?.points,ns:credit?.signedErrorNs};
}
for(const sr of [44100,48000]){
  const onBeat={wait:true,onset:1,frameDelay:1/30};
  const native={attached:true,lastEnd:0,interrupted:false};
  const fallback={native,onset:1.09};
  assert.deepEqual(replay(sr,50,[480],false,fallback),{state:'hit',points:100,ns:null});
  assert.equal(replay(sr,50,[480],false,{...fallback,tones:[55]}).state,'miss');
  assert.equal(replay(sr,50,[480],false,{...fallback,onset:1.36}).state,'miss');
  assert.ok(replay(sr,50,[480],false,{...fallback,hardware:true}).ns>0);
  assert.equal(replay(sr,50,[256],false,onBeat).state,'hit');
  assert.equal(replay(sr,40,[480],false,{...onBeat,chord:true,tones:[40,47,52,56,59,64]}).state,'hit');
  // A note already ringing from the count-in must not unlock the target.
  assert.equal(replay(sr,50,[256],false,{...onBeat,onset:.85}).state,undefined);
  for(const midi of [50,55]){
    const result=replay(sr,midi,[480],false);
    assert.equal(result.state,'hit');assert(result.ns>0&&result.ns<80000000);
    const compensated=replay(sr,midi,[480],false,{lat:.025});
    assert.equal(compensated.ns,result.ns-25000000);
    assert.deepEqual(replay(sr,midi,[512,1024,777],true,{speed:true}),result);
    assert.deepEqual(replay(sr,midi,[1024],true,{wait:true}),{state:'hit',points:100,ns:null});
    assert.equal(replay(sr,midi,[480],false,{tones:[midi-5]}).state,'miss');
  }
  const edge=replay(sr,55,[512],true,{onset:1.298});
  assert.equal(edge.state,'hit');assert(edge.ns<=300000000);
  assert.equal(replay(sr,50,[512],false,{tones:[]}).state,'miss');
  replay(sr,50,[512],true,{cancel:true});
  const chord=replay(sr,40,[480],false,{chord:true,tones:[40,47,52,56,59,64]});
  assert.equal(chord.state,'hit');
  const repeat=replay(sr,40,[1024,381,512],true,{chord:true,tones:[40,47,52,56,59,64]});
  assert.deepEqual(repeat,chord);
  const minor=replay(sr,40,[480],false,{chord:true,tones:[40,47,52,55,59,64]});
  assert.notEqual(minor.state,'hit');
  console.log(sr+' Hz packaged worker, D/G, chords, delayed replies, tail, WAIT and cancellation passed');
}
