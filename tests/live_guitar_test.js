// Verify that the live scorer consumes the continuous stream and only
// uses pitches belonging to this attack, including at nonzero offsets.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=n=>fs.readFileSync(path.join(__dirname,'../src',n+'.js'),'utf8');
const {Ear,LiveGuitar,guitarSet,guitarDecision,guitarHint}=new Function(
  read('voicing')+read('listen')+read('hear')+require('./lesson_dsp')+
  'return {Ear,LiveGuitar,guitarSet,guitarDecision,guitarHint};')();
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
console.log('Live overlap, direct peaks, stale evidence, grouped tabs and empty strum checks passed');
