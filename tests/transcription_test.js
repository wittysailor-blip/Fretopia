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

// One harmonic series must not admit a quieter note on its own.
assert.equal(api.hasCompanion([peak(60,1),peak(72,.5),peak(79,.4)],60),false);
assert.equal(api.hasCompanion([peak(48,.3),peak(60,1)],60),false);
assert.equal(api.hasCompanion([peak(60,1),peak(64,.3)],60),true);
assert.equal(api.hasCompanion([{...peak(64,.1),score:.1}],60),false);
const weak={...peak(64,.2),score:.18};
assert.equal(api.quietPeak(weak,[weak]),false);
assert.equal(api.quietPeak(weak,[weak,peak(52,1)]),false);
assert.equal(api.quietPeak(weak,[weak,peak(60,1)]),true);
assert.equal(api.quietPeak({...weak,score:.02},[peak(60,1)]),false);
assert.deepEqual(api.harmonicContrast(110,1,()=>1),Array(6).fill(0));
const isolated=api.harmonicContrast(110,1,f=>f%110===0?1:.1);
assert.ok(isolated.every(v=>v>.7));
assert.deepEqual(isolated,api.harmonicContrast(110,.5,f=>f%110===0 ? .5 : .05));
// A nearer quiet peak supplies the tracked pitch. Compare each
// harmonic with its immediate neighbors even if no peak was picked.
const bins=new Float32Array(256);
bins[44]=.25;
bins[41]=bins[47]=.125;
const sustain=api.sustainFrame(69,[peak(69.4,1),peak(69,.25),peak(73,1)],{bins,step:10},.25);
assert.equal(sustain.length,16);
assert.equal(sustain[3],0);
assert.equal(sustain[5],1);
assert.ok(Math.abs(sustain[2]-.5)<1e-6);
assert.ok(Math.abs(sustain[6]-.5)<1e-6);
assert.ok(Math.abs(sustain[7]-1/3)<1e-6);
const missing=api.sustainFrame(69,[],null,0);
assert.equal(missing[0],0);
assert.equal(missing[3],.65);
assert.deepEqual(missing.slice(6),Array(10).fill(0));

// A drifting partial one bin away in the prior spectrum is not a
// new attack. A separate upper partial can still rise from silence.
const band=(k,a)=>{
  const bins=new Float32Array(90);
  bins[k]=a;
  return {bins,step:10};
};
const attackFrames=Array.from({length:4},()=>band(11,1));
for(const frame of attackFrames)frame.bins[22]=.5;
const flux=api.harmonicRise(45,[band(12,1),...attackFrames]);
assert.equal(flux.length,12);
assert.equal(flux[0],0);
assert.ok(flux[2]>.8);
assert.equal(flux[3],0);
assert.deepEqual(api.harmonicRise(45,[null,null]),Array(12).fill(0));
assert.ok(api.harmonicRise(45,attackFrames)[0]>.9);
// A soft harmonic can rise while the fundamental is decaying. The
// reference follows each band separately and resets after a pause.
const sustainFrames=Array.from({length:16},()=>band(11,2));
const envelope=api.partialEnvelope(45,[...sustainFrames,...attackFrames]);
assert.equal(envelope.length,18);
assert.equal(envelope[0],-.5);
assert.equal(envelope[3],1);
assert.equal(envelope[5],0);
const halfVolume=[...sustainFrames,...attackFrames].map(({step,bins})=>({step,bins:bins.map(v=>v*.5)}));
assert.deepEqual(api.partialEnvelope(45,halfVolume),envelope);
assert.deepEqual(api.partialEnvelope(45,Array(20).fill(null)),Array(18).fill(0));
assert.ok(api.partialEnvelope(45,[band(11,2),null,...attackFrames])[0]>envelope[0]);
// Nominal harmonic bands preserve the before/after order even when
// the measured pitch drifts. A subharmonic uses its own band.
const bands=api.harmonicBands(45.3,attackFrames);
assert.equal(bands.length,48);
assert.deepEqual(bands,api.harmonicBands(44.8,attackFrames));
assert.deepEqual(bands.slice(6,8),[0,0]);
assert.ok(bands[8]>.99&&bands[9]>.8);
assert.ok(bands[20]>.99&&bands[21]>.8&&bands[21]<bands[9]);
assert.equal(bands[3],0);
assert.ok(api.harmonicBands(45,[band(6,1)])[5]>.99);
assert.deepEqual(api.harmonicBands(45,[null]),Array(48).fill(0));
assert.ok(api.harmonicBands(45,[band(14,1)])[10]<0);
// Background normalization suppresses sustain but preserves a new
// harmonic even when the fundamental has been ringing for 16 frames.
const fresh=api.normalizedAttack(45,attackFrames);
const prior=api.normalizedAttack(45,[...sustainFrames,...attackFrames]);
assert.equal(fresh.length,30);
assert.ok(fresh[0]>prior[0]&&fresh[4]>prior[4]);
assert.deepEqual(fresh.slice(5,10),prior.slice(5,10));
assert.deepEqual(api.normalizedAttack(45,Array(20).fill(null)),Array(30).fill(0));
assert.ok(api.normalizedAttack(45,[...sustainFrames,null,...attackFrames])[0]>prior[0]);
assert.deepEqual(prior,api.normalizedAttack(45,[band(11,50),...sustainFrames,...attackFrames]));
// Nearby proposed attacks are separate from same-pitch repeats.
const previous=[{midi:55,t:.9,score:1},{midi:62,t:.96,score:.5}];
const spacing=api.attackContext(previous,55,1);
assert.ok(spacing[0]>0&&spacing[0]<spacing[3]);
assert.equal(spacing[7],spacing[3]*.5);
assert.equal(spacing[8],.2);
assert.deepEqual(api.attackContext(previous,55,1.5),Array(9).fill(0));
assert.deepEqual(api.attackContext([{midi:67,t:1,score:1}],55,1),[0,0,1,0,0,0,1,0,0]);
// A transposed voicing should supply the same relative evidence.
// Duplicate peaks in another octave must not inflate a pitch class.
const intervals=(m,others)=>api.intervalContext(m,[others.map(p=>peak(p,.2))]);
const triad=intervals(55,[55,59,62]);
assert.deepEqual(triad,intervals(57,[57,61,64]));
assert.deepEqual(triad,intervals(55,[59,62,71]));
assert.equal(triad[0],0);
assert.equal(triad[4],.8);
assert.equal(triad[7],.8);
assert.equal(intervals(59,[55])[8],.8);
assert.equal(intervals(55,[59.5])[5],0);
assert.deepEqual(api.intervalContext(55,[[],[]]),Array(12).fill(0));

const a=Array(16).fill(.2),b=Array(16).fill(.8);
assert.equal(api.speechRow([a,b,a]),null);
const separated=api.speechRow([a,a,null,b,b]);
assert.equal(separated.length,33);
assert.equal(separated[16],0,'no flux across missing frames');
assert.ok(api.speechRow([a,b,a,b])[16]>.5);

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

// Force the speech decision while exercising the real spectrum and onset
// tracker. A tentative note must not leak through the display or a flush.
{
  const output=api.SPEECH_NET.at(-1)[0],saved=output.slice();
  const x=new Float32Array(48000);
  pluck(x,48000,.10,.75,57);
  const ended=[],tr=api.guitarTranscriber(48000,n=>ended.push(n));
  const prefix=x.subarray(0,Math.round(.215*48000));
  try{
    output.fill(0);
    output[output.length-1]=10;
    tr.push(prefix);
    assert.deepEqual(tr.notes,[]);
    tr.flush();
    assert.deepEqual(ended,[]);
    tr.push(x);
    tr.flush();
    assert.equal(ended.length,1);
    assert.equal(ended[0].midi,57);
  }finally{
    output.splice(0,output.length,...saved);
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
  // A ringing G with a much quieter B plucked 80 ms later.
  const dyad=new Float32Array(sr*.65),soft=new Float32Array(dyad.length);
  pluck(dyad,sr,.05,.55,55);
  pluck(soft,sr,.13,.47,59);
  for(let i=0;i<dyad.length;i++)dyad[i]+=.12*soft[i];
  const pair=track(dyad,sr,256).sort((a,b)=>a.start-b.start);
  assert.deepEqual(pair.map(e=>e.midi),[55,59]);
  assert.ok(pair[0].end>pair[1].start&&Math.abs(pair[1].start-.13)<.05);
  assert.deepEqual(pair,track(dyad,sr,997).sort((a,b)=>a.start-b.start));

  // The first G can be displayed immediately. The B is still hidden
  // during confirmation. Flushing early must review it just once and
  // must not carry partial evidence over to the next segment.
  const rows=[],ended=[];
  const checked=api.guitarTranscriber(sr,n=>ended.push(n),0,(row,note)=>{
    if(note.midi===59)rows.push(row.slice(214,278));
    return 0;
  });
  const cut=Math.round(.222*sr);
  checked.push(dyad.subarray(0,cut));
  assert.deepEqual(checked.notes.map(n=>n.midi),[55]);
  assert.equal(rows.length,0);
  checked.flush();
  assert.equal(rows.length,1);
  assert.deepEqual(rows[0].slice(-16),Array(16).fill(0));
  checked.push(dyad);
  assert.equal(rows.length,2);
  assert.ok(rows[1].slice(-16).some(v=>v>0));
  checked.flush();
  assert.equal(ended.filter(n=>n.midi===59).length,2);
  assert.equal(rows.length,2);

  // Remove a single measured B peak, then two. The onset clock must
  // span one dropout but restart after two, without inventing a peak.
  if(sr===44100)for(const missing of [1,2]){
    const sparse=(rate,frame)=>api.guitarSpectrum(rate,(t,peaks,...rest)=>{
      if(t>=.15&&t<.15+missing*.015)peaks=peaks.filter(p=>Math.abs(p.midi-59)>.65);
      frame(t,peaks,...rest);
    });
    const starts=[];
    const stream=api.guitarTranscriber(sr,()=>{},0,(row,note,cautious)=>{
      if(note.midi===59){
        starts.push(note.start);
        assert.equal(row[44]===0,missing===1);
      }
      return api.reviewNote(row,note,cautious);
    },sparse);
    stream.push(dyad);
    stream.flush();
    assert.equal(starts.length,1);
    assert.ok(Math.abs(starts[0]-(missing===1?.135:.180))<.001);
  }

  const x=new Float32Array(sr*2);
  pluck(x,sr,.10,.60,57);
  pluck(x,sr,.70,.50,57);
  pluck(x,sr,1.35,.65,60);
  pluck(x,sr,1.50,.50,64);
  const events=track(x,sr).sort((a,b)=>a.start-b.start);
  console.log(sr,events.map(n=>[n.midi,n.start,n.end]));
  assert.deepEqual(events.map(e=>e.midi),[57,57,60,64]);
  assert.ok(events[1].start>=events[0].end,'correction cannot cross a re-pick');
  for(const note of events)assert.equal(note.points[0][0],note.start);

  // Review affects publication only. Rejecting a sustained peak must not
  // create new attacks, surface in live notes or escape during flush.
  const visible=[],proposals=[];
  const blocked=api.guitarTranscriber(sr,n=>visible.push(n),0,(row,note,cautious)=>{
    assert.equal(row.length,288);
    assert.ok(row.every(Number.isFinite));
    const lead=api.reviewNote(row,note,cautious);
    assert.ok(lead===null||(lead>=0&&lead<=.036));
    proposals.push(note.midi);
    return null;
  });
  for(let pos=0;pos<x.length;pos+=1024){
    blocked.push(x.subarray(pos,pos+1024));
    assert.deepEqual(blocked.notes,[]);
  }
  blocked.flush();
  assert.deepEqual(visible,[]);
  assert.deepEqual(proposals,[57,57,60,64]);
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

let speechEvents=0;
for(const [flag,split] of [['--commands','test'],['--reserve','reserve']]){
  const commandArg=process.argv.indexOf(flag);
  if(commandArg<0)continue;
  const {commands}=require('./speech_samples');
  let files=0,events=0,withNotes=0;
  for(const {x,sr} of commands(process.argv[commandArg+1],split)){
    const notes=track(x,sr);
    files++;
    events+=notes.length;
    withNotes+=notes.length>0;
  }
  speechEvents+=events;
  console.log('Spoken words',{split,files,withNotes,events});
  assert.equal(files,split==='test'?234:750);
  const [beforeEvents,beforeClips]=split==='test'?[20,19]:[56,50];
  assert.ok(events<=beforeEvents&&withNotes<=beforeClips,'preserve speech rejection on each split');
}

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
  speechEvents+=events;
  console.log('Spoken prompts',{files:clips.length,withNotes,events});
  assert.ok(clips.length===17&&events<=7&&withNotes<=5,'speech regression');
}

if(['--commands','--reserve','--speech'].every(flag=>process.argv.includes(flag))){
  assert.ok(speechEvents<=78,'preserve Phase 18 speech rejection overall');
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
    // Fixed 100-clip subset from strum.md, compared with Phase 17.
    assert.equal(counts.files,100);
    assert.ok(counts.withNotes<=6&&counts.events<=9&&counts.bends<=4);
  }
  if(process.argv.includes('--fold3')){
    assert.equal(counts.files,50);
    assert.ok(counts.withNotes<=4&&counts.events<=8,'independent environmental regression');
  }
}
