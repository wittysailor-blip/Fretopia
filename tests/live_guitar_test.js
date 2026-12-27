// Verify that the live scorer consumes the continuous stream and only
// uses pitches belonging to this attack, including at nonzero offsets.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=n=>fs.readFileSync(path.join(__dirname,'../src',n+'.js'),'utf8');
const {Ear,LiveGuitar,guitarSet,guitarDecision,guitarHint,guitarChordPlans,guitarFrameOK}=new Function(
  read('voicing')+read('listen')+read('hear')+require('./lesson_dsp')+
  'return {Ear,LiveGuitar,guitarSet,guitarDecision,guitarHint,guitarChordPlans,guitarFrameOK};')();
Ear.want={voice:'notes'};
Ear.viv=[];
const sr=44100;
const live=new LiveGuitar(sr,2*sr);
const pcm=new Float32Array(sr);
for(const [m,start] of [[55,.1],[59,.4]]){
  const hz=440*2**((m-69)/12);
  for(let j=Math.round(start*sr);j<pcm.length;j++){
    const t=j/sr-start,p=2*Math.PI*hz*t;
    pcm[j]+=.2*Math.exp(-2.7*t)*(Math.sin(p)+.45*Math.sin(2*p)+.2*Math.sin(3*p)+.12*Math.sin(4*p));
  }
}
for(let i=0;i<pcm.length;i+=477)live.push(pcm.subarray(i,i+477));
const a={start:2.4*sr,t:11.4,until:Infinity};
const views=[.05,.073].map(dt=>{
  const peaks=new Float32Array(47);
  peaks[59-38]=.4;
  return {chroma:{t:a.t+dt,m0:38,peaks}};
});
assert.ok(live.overlap(a,59,views));
assert.ok(!live.overlap(a,55,views),'ringing tail');
assert.ok(!live.overlap(a,59,views.slice(1)),'one reading');
assert.ok(!live.overlap({...a,until:a.t+.08},59,views),'next attack');
assert.ok(!new LiveGuitar(sr,0).overlap(a,59,views),'capture reset');

const plans=[guitarSet([50,55,59])];
const r=new Float32Array(47);
r[50-38]=r[55-38]=1;
r[59-38]=.17;
const fit={quality:.9,r,direct:r.slice()};
const base=guitarDecision(fit,plans);
assert.equal(base.reason,'MISSING');
assert.equal(live.review({...a,fit},base,plans,'tab',[],.18),null);
const verdict=live.review({...a,fit},base,plans,'tab',[],.28);
assert.equal(verdict.status,'PASS');
assert.deepEqual(verdict.confirmed,[59]);
assert.deepEqual(guitarDecision(fit,plans),base);
assert.equal(live.review({...a,fit,start:2.7*sr},base,plans,'tab',[],.28).status,'RETRY');
assert.equal(live.review({...a,fit},verdict,plans,'chords',[],.55).reason,'UNCLEAR');
assert.equal(guitarHint({...base,recognition:{heard:'Em',sure:true}}),'Heard Em');
// The same D fit can contain either an octave harmonic or a
// separately ringing upper note. Keep the veto on the latter.
const chord=[guitarSet([50,57,62,66],[],'CHORD')];
const pitches=new Float32Array(47);
for(const m of chord[0].notes)pitches[m-38]=1;
const extra=78-38;
const source=pitches.slice();
source[extra]=.9;
const chordFit={r:source,quality:.95,direct:source,partial:new Float32Array(47)};
const initial=guitarDecision(chordFit,chord);
assert.equal(initial.reason,'EXTRA');
const result={heard:'D',sure:true,pitches};
const frames=Array(7).fill({peaks:pitches,m0:38});
const check=()=>live.recover({...a,fit:chordFit},initial,chord,result,frames);
assert.equal(check().status,'PASS');
chordFit.partial[extra]=.7;
assert.equal(check().reason,'EXTRA');
chordFit.partial[extra]=0;
result.sure=false;
assert.equal(check().reason,'EXTRA');
result.sure=true;
chord[0].mode='EXACT';
assert.equal(check().reason,'EXTRA');
// A named triad may omit doubles, but a suggestion from the
// recognizer cannot supply a missing third or a different bass class.
const chart={shape:[-1,-1,0,2,3,2],grading:'SYMBOL'};
const [triad]=guitarChordPlans(chart);
assert.equal(triad.mode,'SYMBOL');
assert.equal(guitarChordPlans({...chart,grading:'EXACT'})[0].mode,'EXACT');
assert.equal(guitarChordPlans({...chart,grading:undefined})[0].mode,'CHORD');
assert.equal(guitarChordPlans({...chart,alternatives:[]})[0].mode,'CHORD');
assert.equal(guitarChordPlans({...chart,shape:[-1,-1,0,2,1,2]})[0].mode,'CHORD');
const reject=guitarDecision({...chordFit,r:new Float32Array(47)},[triad]);
const makeFrame=(i,ms)=>{
  const c=new Float32Array(12),peaks=new Float32Array(47);
  for(const m of ms){c[m%12]=1;peaks[m-38]=1;}
  return {c,pe:c.slice(),act:peaks,peaks,m0:38,t:i*.023};
};
const seq=ms=>Array.from({length:7},(_,i)=>makeFrame(i,ms));
const d={heard:'D',sure:true};
const earlyFrames=seq([50,57,66]).slice(0,4);
const supported={...reject,matched:[50,57],reason:'EXTRA'};
assert.equal(live.symbol(supported,d,earlyFrames)?.status,'PASS');
assert.equal(live.symbol(reject,d,earlyFrames),null);
assert.equal(live.symbol(supported,{...d,sure:false},earlyFrames),null);
assert.equal(live.symbol(supported,d,seq([50,57,65]).slice(0,4)),null);
assert.equal(live.symbol(supported,d,seq([50,57]).slice(0,4)),null);
const ok=live.symbol(reject,d,seq([50,57,66]));
assert.equal(ok.status,'PASS');
assert.deepEqual(ok.matched,[50,57,66]);
// Upper partials favor Dadd9 in chroma. Only a clear direct D
// voicing may resolve that extension to the requested triad.
const extension=seq([50,57,62,66]);
for(const v of extension){v.c[4]=1.2;v.c[0]=.9;v.c[7]=.9;}
assert.equal(live.symbol(reject,d,extension)?.status,'PASS');
for(const v of extension)v.peaks[66-v.m0]=0;
assert.equal(live.symbol(reject,d,extension),null);
const highFifth=seq([50,62,66,69]);
assert.deepEqual(live.symbol(reject,d,highFifth).matched.slice().sort(),[50,62,66,69]);
assert.equal(live.symbol(reject,{...d,sure:false},highFifth),null);
assert.equal(live.symbol(reject,d,seq([50,57,62])),null);
assert.equal(live.symbol(reject,d,seq([50,57,65])),null);
assert.equal(live.symbol(reject,d,seq([50,57,54])),null);
const disputed=seq([50,57,66]);
for(const v of disputed){v.pe[5]=.9;v.peaks[65-v.m0]=.6;}
assert.equal(live.symbol(reject,d,disputed),null,'ambiguous third energy');
for(const v of disputed){v.pe[5]=.99;v.peaks[65-v.m0]=.1;}
assert.equal(live.symbol(reject,d,disputed),null,'a direct peak cannot break a near tie');
for(const v of disputed){v.pe[5]=.1;v.peaks[65-v.m0]=.8;}
assert.equal(live.symbol(reject,d,disputed),null,'ambiguous direct third');
assert.equal(live.symbol(reject,d,seq([50,57,66,60,63,68])),null,'outside tones');
assert.equal(live.symbol(reject,{heard:'Dm',sure:true},seq([50,57,66])),null);
// With a five- or six-string diagram, the three tones still suffice
// for a named triad. An explicit shape keeps its own coverage rule.
for(const [notes,tones,name] of [
  [[40,47,52,55,59,64],[55,59,64],'Em'],
  [[45,52,57,60,64],[57,60,64],'Am']
]){
  const base={...reject,notes},result={heard:name,sure:true};
  const frames=seq(tones);
  assert.deepEqual(live.symbol(base,result,frames)?.matched,tones);
  assert.equal(guitarFrameOK(frames[0],{...base,status:'PASS'},{}),false);
  assert.equal(live.symbol(base,result,seq(tones.slice(1))),null);
}
// A transient harmonic in the sweep should not outweigh a sustained
// third. A steady competing third at the attack must still veto it.
const sweep=[makeFrame(-2,[50,57]),makeFrame(-1,[50,57]),...seq([50,57,66])];
for(const v of sweep.slice(0,2))v.pe[5]=4;
assert.equal(live.symbol(reject,d,sweep)?.status,'PASS');
assert.equal(live.symbol(reject,{...d,sure:false},sweep),null);
for(const v of sweep.slice(0,2))v.peaks[65-v.m0]=.5;
assert.equal(live.symbol(reject,d,sweep),null);
const interrupted=seq([]);
interrupted[1]=makeFrame(1,triad.notes);
interrupted[3]=makeFrame(3,triad.notes);
assert.equal(live.symbol(reject,d,interrupted).status,'PASS');
interrupted[3].t+=.04;
assert.equal(live.symbol(reject,d,interrupted),null);
console.log('Live overlap, direct peaks, stale evidence, grouped tabs and empty strum checks passed');
