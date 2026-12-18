'use strict';
const assert=require('node:assert/strict');
const {api}=require('./transcription_samples');

// The loudest nearby partial wins, even if a quieter one is closer.
// A loud peak one semitone away must not mask the attack.
const peak=(midi,a)=>({midi,a,score:.8,row:Array(29).fill(.2)});
const attack=[peak(60,1),peak(61,8)];
const history=[[peak(60,.1),peak(59.5,.5)],[],[],[],[],attack,attack,attack,attack];
const row=api.onsetRow(history,60);
assert.equal(row.length,70);
assert.equal(row[29],1/3);
assert.equal(row[34],.5);
assert.equal(api.onsetRow([attack,attack],60),null);
assert.ok(row.every(Number.isFinite));
// A new octave has more onset evidence than an equally loud ringing one.
const withOctave=[...attack,peak(72,.4)];
const before=[[],[],[],[],[]];
const rising=api.onsetRow([...before,...Array(4).fill(withOctave)],60);
const ringing=api.onsetRow(Array(9).fill(withOctave),60);
assert.ok(rising[56]>.7);
assert.equal(ringing[56],0);
assert.equal(rising[61],0,'silence has zero background');
assert.ok(ringing[61]>0);
const scaled=withOctave.map(p=>({...p,a:p.a*.5}));
assert.deepEqual(api.onsetRow(Array(9).fill(scaled),60),ringing);

function track(x,sr,block=x.length){
  const notes=[],tracker=api.guitarTranscriber(sr,n=>notes.push(n));
  for(let i=0;i<x.length;i+=block)tracker.push(x.subarray(i,i+block));
  tracker.flush();
  assert.equal(tracker.time,x.length/sr);
  assert.deepEqual(tracker.notes,[]);
  return notes;
}

function pluck(x,sr,start,duration,midi,bend=0){
  let phase=0;
  for(let i=0;i<duration*sr;i++){
    const t=i/sr,pitch=midi+bend*Math.min(1,Math.max(0,(t-.15)*3));
    phase+=2*Math.PI*440/sr*2**((pitch-69)/12);
    x[Math.round(start*sr)+i]+=.2*Math.exp(-2.7*t)*(Math.sin(phase)+
      .45*Math.sin(phase*2)+.2*Math.sin(phase*3)+.12*Math.sin(phase*4));
  }
}

for(const sr of [44100,48000]){
  for(const [m,bend] of [[45,0],[60,2],[69,-2],[76,1]]){
    const x=new Float32Array(sr);
    pluck(x,sr,.10,.75,m,bend);
    const notes=track(x,sr,256);
    assert.deepEqual(notes,track(x,sr,997));
    assert.equal(notes.length,1,'one uninterrupted note at '+m);
    const n=notes[0];
    assert.equal(n.midi,m);
    assert.ok(Math.abs(n.start-.10)<.05&&Math.abs(n.end-.85)<.05);
    assert.ok(Math.abs(n.bend-bend*100)<12,'bend in cents '+n.bend);
  }
  const x=new Float32Array(sr*2);
  pluck(x,sr,.10,.60,57);
  pluck(x,sr,.70,.50,57);
  pluck(x,sr,1.35,.65,60);
  pluck(x,sr,1.50,.50,64);
  const events=track(x,sr).sort((a,b)=>a.start-b.start);
  console.log(sr,events.map(n=>[n.midi,n.start,n.end]));
  assert.deepEqual(events.map(e=>e.midi),[57,57,60,64]);
  assert.ok(events[2].end>events[3].start);
  assert.equal(track(new Float32Array(sr),sr).length,0);

  let seed=805;
  const random=()=>2*(seed=seed*16807%2147483647)/2147483647-1;
  for(const alpha of [1,.25,.08,.03,.01,.003]){
    let lp=0,lp2=0;
    const noise=Float32Array.from({length:sr*10},(_,i)=>{
      lp+=alpha*(random()-lp);
      lp2+=alpha*(lp-lp2);
      const gain=i<sr*5?1:Math.exp(-18*((i/sr)%.25));
      return .65*lp2*gain;
    });
    const falseNotes=track(noise,sr,1024);
    console.log('noise',sr,alpha,falseNotes.length);
    assert.equal(falseNotes.length,0);
  }
}

// A gap must close the old track, even when the same pitch returns.
const segment=new Float32Array(24000);
pluck(segment,48000,0,.5,60);
const resumed=[],stream=api.guitarTranscriber(48000,n=>resumed.push(n),3);
stream.push(segment);
stream.flush();
stream.push(segment);
stream.flush();
assert.equal(resumed.length,2);
assert.ok(resumed[0].end<=3.5&&resumed[1].start>=3.5);
assert.equal(stream.time,4);

let seed=88113;
const rand=()=>(seed=seed*16807%2147483647)/2147483647;
for(let k=0;k<300;k++){
  let lp=0,lp2=0;
  const sr=k%2?48000:44100,alpha=10**(-2.6*rand()),gain=.03+.9*rand(),decay=25*rand();
  const x=Float32Array.from({length:sr},(_,i)=>{
    const w=2*rand()-1;
    lp+=alpha*(w-lp);
    lp2+=alpha*(lp-lp2);
    return .001*w+(i<.2*sr?0:gain*lp2*Math.exp(-decay*(i/sr-.2)));
  });
  assert.equal(track(x,sr).length,0,'random burst '+k);
}
console.log('Transcription fixtures and 300 additional random bursts passed');

if(process.argv.includes('--speech')){
  const {execFileSync}=require('node:child_process');
  const fs=require('node:fs'),path=require('node:path');
  const dir=path.join(__dirname,'../sounds/voice');
  const clips=fs.readdirSync(dir).filter(f=>f.endsWith('.mp3'));
  let events=0,withNotes=0;
  for(const name of clips){
    const raw=execFileSync('ffmpeg',['-loglevel','error','-i',path.join(dir,name),
      '-ac','1','-ar','44100','-f','f32le','pipe:1'],{maxBuffer:8e6});
    const notes=track(new Float32Array(raw.buffer,raw.byteOffset,raw.length/4),44100);
    events+=notes.length;
    withNotes+=notes.length>0;
  }
  console.log('Spoken prompts',{files:clips.length,withNotes,events});
  assert.ok(clips.length>0&&events<=70,'speech regression');
}

if(process.argv[2]&&!process.argv[2].startsWith('--')){
  const fs=require('node:fs'),path=require('node:path');
  const {readWav}=require('./real_chords_eval');
  const counts={files:0,seconds:0,withNotes:0,events:0,bends:0};
  for(const file of fs.readdirSync(process.argv[2]).filter(f=>f.endsWith('.wav'))){
    const {x,sr}=readWav(path.join(process.argv[2],file));
    const notes=track(x,sr);
    counts.files++;
    counts.seconds+=x.length/sr;
    counts.withNotes+=notes.length>0;
    counts.events+=notes.length;
    counts.bends+=notes.filter(n=>Math.abs(n.bend)>=50).length;
  }
  console.log('Environmental clips',counts);
  if(process.argv.includes('--esc-regression')){
    // Fixed 100-clip subset from strum.md, compared with Phase 9.
    assert.equal(counts.files,100);
    assert.ok(counts.withNotes<37&&counts.events<120&&counts.bends<=41);
  }
  if(process.argv.includes('--fold3')){
    assert.equal(counts.files,50);
    assert.ok(counts.withNotes<20&&counts.events<72,'independent environmental regression');
  }
}
