// Replay guitar samples through the capture, engine and player. Requires ffmpeg.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),read=n=>fs.readFileSync(path.join(root,'src',n+'.js'),'utf8');
function cut(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);}
const min=read('min'),lib=read('lib'),parts=read('parts');
const src=cut(lib,'const CHORD_SHAPES','const CHORD_SONGS')+
  cut(parts,'Object.assign(CHORD_SHAPES','const PATTERNS')+
  read('engine')+read('voicing')+read('hear')+read('listen')+require('./lesson_dsp')+
  cut(min,'const FLAT_MAX','/* ================= orientation')+
  cut(min,'const Player={','function rr(')+cut(min,'Mic.read=function','function micWhy');
const make=new Function('ctx','Mic','$','now','clamp','click','buzz',src+
  'return {Ear,Hear,Player,ccJudge,chordParse,chordFrameOK,chordPitches,CHORD_SHAPES};');
const sr=Number(process.env.CHORD_TEST_RATE||44100),cache=new Map();
function pluck(m){if(cache.has(m))return cache.get(m);
  const names=fs.readdirSync(path.join(root,'sounds/guitar')),
    midi=f=>12*(Number(f[1])+1)+({C:0,D:2,E:4,F:5,G:7,A:9,B:11})[f[0]],
    file=names.sort((a,b)=>Math.abs(midi(a)-m)-Math.abs(midi(b)-m))[0],k=midi(file);
  const raw=execFileSync('ffmpeg',['-loglevel','error','-i',path.join(root,'sounds/guitar',file),'-ac','1','-ar',String(sr),'-f','f32le','pipe:1'],{maxBuffer:1e7});
  const x=new Float32Array(raw.buffer,raw.byteOffset,raw.byteLength/4),ratio=2**((m-k)/12),y=new Float32Array(Math.min(sr,Math.floor((x.length-1)/ratio)));
  for(let i=0;i<y.length;i++){const p=i*ratio,j=Math.floor(p);y[i]=x[j]+(p-j)*(x[j+1]-x[j]);}cache.set(m,y);return y;}
function level(x,db){let max=0,sum=0;for(let i=0;i<x.length;i++){sum+=x[i]*x[i];if(i>=1024)sum-=x[i-1024]*x[i-1024];if(i>=1023)max=Math.max(max,sum/1024);}if(max)for(let i=0;i<x.length;i++)x[i]*=10**(db/20)/Math.sqrt(max);}
function signal(notes,db,hum=false,spacing=.02){const x=new Float32Array(5*sr),noise=new Float32Array(x.length);
  notes.forEach((m,j)=>{const y=pluck(m),at=Math.round((2.08+j*spacing)*sr);for(let i=0;i<y.length;i++)x[at+i]+=y[i];});level(x,db);
  if(hum){for(let i=0;i<x.length;i++)noise[i]=Math.sin(i*2*Math.PI*50/sr)+.4*Math.sin(i*2*Math.PI*100/sr)+.2*Math.sin(i*2*Math.PI*150/sr);
    level(noise,-40);for(let i=0;i<x.length;i++)x[i]+=noise[i];}return x;}
function replay(x,target,wait=false,second=false,grading){const ctx={currentTime:0},mic={gate:.012,hist:[]},noop=()=>{},progress={parentNode:{classList:{contains:()=>false}},style:{}};
  const {Ear:e,Hear:h,Player:p,ccJudge}=make(ctx,mic,id=>id==='#plProg'?progress:null,()=>ctx.currentTime,(v,a,b)=>Math.min(b,Math.max(a,v)),noop,noop);
  const n={chord:target,grading,start:0,beats:second?2:4},notes=second?[n,{chord:target,grading,start:2,beats:2}]:[n],rd=[];
  Object.assign(p,{kind:'chords',notes,total:4,bpm:120,speed:1,mode:'mic',wait,running:true,listen:false,lastAudio:0,flushTime:noop,hud:noop,btn:noop,finish(){this.running=false;}});
  p.reset();e.setup();Object.assign(e,{sr,active:true,lat:0,want:{chroma:true,pitch:true,voice:'chords'}});h.start(sr,'guitar');
  const view=h.onView.bind(h);h.onView=v=>{view(v);if(v.chroma&&v.tC>=2.1&&v.tC<=2.5)rd.push(v.chroma);};
  let tick=1;for(let i=0;i<x.length;i+=256){const b=x.subarray(i,i+256);ctx.currentTime=(i+b.length)/sr;e.push(b,ctx.currentTime);if(ctx.currentTime>=tick/60){p.frame();tick++;}}
  return{attack:e.lastOnset,streak:p.streak,state:n.state||'waiting',score:n.score,checker:ccJudge(rd,target,e.attacks.list.find(a=>a.fit)?.fit).counts,states:notes.map(v=>v.state)};}

const c=make({currentTime:0},{gate:.012,hist:[]},()=>null,()=>0,(v,a,b)=>Math.min(b,Math.max(a,v)),()=>{},()=>{});
// Optional diagnostic: play every stock shape and ask the checker about every
// target. Off-diagonal matches include deliberately accepted richer chords.
if(process.env.CHORD_MATRIX==='1'){
  const names=Object.keys(c.CHORD_SHAPES),missed=[],other=[];
  for(const name of names){
    const ms=c.CHORD_SHAPES[name].flatMap((f,i)=>f<0?[]:[[40,45,50,55,59,64][i]+f]);
    const x=signal(ms,-26),ctx={currentTime:0},noop=()=>{};
    const {Ear:e,Hear:h,ccJudge}=make(ctx,{gate:.004,hist:[]},noop,()=>ctx.currentTime,(v,a,b)=>Math.min(b,Math.max(a,v)),noop,noop);
    e.setup();Object.assign(e,{sr,active:true,lat:0,want:{chroma:true,pitch:true,voice:'chords'}});h.start(sr,'guitar');
    for(let i=0;i<2.6*sr;i+=256){ctx.currentTime=(i+256)/sr;e.push(x.subarray(i,i+256),ctx.currentTime);}
    const rd=h.frames.filter(v=>v.tC>=2.115&&v.tC<=2.53).map(v=>v.chroma);
    for(const target of names){
      const a=e.attacks.list.find(a=>a.t>=2);const ok=ccJudge(rd,target,a&&e.attacks.evidence(a)).counts;
      if(target===name){if(!ok)missed.push(name);}
      else if(ok)other.push(name+'>'+target);
    }
  }
  console.log(JSON.stringify({sr,total:names.length,missed,otherCount:other.length,other}));
  process.exit(0);
}
assert.deepEqual(c.chordParse('Cadd9').pcs,[0,4,7,2]);
assert.equal(c.chordParse('E♭').root,3);
assert.equal(c.chordParse('C♯m').type,'m');
assert.equal(c.chordParse('Cwhatever'),null);
const partFactory=new Function(read('voicing')+cut(lib,'const CHORD_SHAPES','const CHORD_SONGS')+
  cut(parts,'Object.assign(CHORD_SHAPES','const PATTERNS')+read('listen')+
  'const Parts={};'+cut(parts,'const transposeChord=','/* beats <->')+
  cut(parts,'Parts.notes=function','/* set up the player')+'return Parts;');
const partNotes=partFactory().notes,a=tuning=>partNotes({a:{mode:'chords',tuning,capo:0,bars:1,meter:4,ev:[{b:0,c:'E',d:4}]}}).notes[0];
const mixed={bars:1,meter:4,bpm:90,ev:[{b:0,c:'G',d:2},{b:2,c:'D',d:2},{b:0,s:4,f:0},{b:0,s:5,f:0}]};
const chords=partNotes({a:{...mixed,mode:'chords'}}).notes;
assert.deepEqual(chords.map(n=>n.chord),['G','D']);
assert.ok(chords.every(n=>n.plans.length));
assert.ok(chords.every(n=>n.plans[0].mode==='SYMBOL'));
const partChord=opts=>partNotes({a:{...mixed,mode:'chords',ev:[{b:0,c:'E',...opts}]}}).notes[0];
assert.equal(partChord({grading:'EXACT'}).plans[0].mode,'EXACT');
assert.equal(partChord({grading:'CHORD'}).plans[0].mode,'CHORD');
assert.equal(partChord({alternatives:[]}).plans[0].mode,'CHORD');
assert.equal(partChord({toleranceMs:0}).toleranceMs,0);
assert.equal(a('dropd').plans[0].mode,'CHORD');
assert.equal(a('half').plans[0].mode,'SYMBOL');
assert.equal(partNotes({a:{...mixed,mode:'tab',ev:[{s:2,b:1,f:0,toleranceMs:60}]}}).notes[0].toleranceMs,60);
const tabs=partNotes({a:{...mixed,mode:'tab'}}).notes;
assert.equal(tabs.length,1);
assert.deepEqual(tabs[0].plans[0].notes,[59,64]);
assert.equal(mixed.ev.length,4);
assert.equal(a('half').snd,'D#');
assert.deepEqual(a('half').stringMidis,[39,46,51,55,58,63]);
assert.ok(a('dropd').target.pcs.includes(2));
assert.equal(a('dropd').stringMidis[0],38);
// Keep octave identity when a pitch-class match is perfect. A separate
// case covers the legacy view, which supplies salience but no peak map.
function frame(ms){
  const act=new Float32Array(54),c=new Float32Array(12);
  for(const m of ms){act[m-35]=1;c[m%12]=1;}
  return {c,act,pe:c,m0:35,peaks:act.slice()};
}
const D=frame([50,57,62,66]),wrongOctave=frame([50,57,62,54]);
// Even a perfect normalised D vector needs independent pitch evidence.
const attack=new Float32Array(47);
for(const m of [50,57,62,66])attack[m-38]=1;
const fit={quality:.85,r:attack,direct:attack},mono={...D,mono:true};
const any=(frames,evidence)=>c.ccJudge(frames,null,evidence);
assert.equal(any([D,D,D,D],fit).heard,'D');
for(const evidence of [null,{error:'GAP'},{...fit,quality:.2},{...fit,direct:new Float32Array(47)}]){
  const result=any([D,D,D,D],evidence);
  assert.equal(result.heard,null);
  assert.deepEqual(result.rank,[]);
}
assert.equal(any([D,D,mono,D,D],fit).heard,null);
assert.equal(any(Array(5).fill(frame([50,57,62])),fit).heard,null);
assert.ok(c.chordFrameOK(D,'D'));
assert.ok(!c.chordFrameOK(wrongOctave,'D'));
assert.ok(!c.chordFrameOK({...D,peaks:wrongOctave.peaks},'D'));
assert.ok(!c.chordFrameOK({...wrongOctave,peaks:null},'D'));
assert.ok(!c.chordFrameOK({...D,mono:true},'D'));
assert.ok(!c.chordFrameOK(D,{chord:'D',midis:[]}));
assert.ok(!c.chordFrameOK(D,{chord:'D',midis:[50,57,62,66,90]}));
assert.deepEqual(c.chordPitches({chord:'D',capo:2}),[52,59,64,68]);
assert.ok(c.chordFrameOK(frame([52,59,64,68]),{chord:'D',snd:'E',capo:2}));
assert.ok(c.chordFrameOK(frame(a('half').midis),a('half')));
assert.ok(c.chordFrameOK(frame(a('dropd').midis),a('dropd')));
assert.ok(!c.chordFrameOK(frame([40,47,52,56,59,64]),a('dropd')));
const resetCtx={currentTime:0},reset=make(resetCtx,{gate:.012,hist:[]},()=>null,()=>0,(v,a,b)=>Math.min(b,Math.max(a,v)),()=>{},()=>{});
const reused={chord:'E',start:0,beats:4,M3:9,m3:3,uniq:[true],strSum:[7],heardN:12};
Object.assign(reset.Player,{notes:[reused],flushTime(){},hud(){},btn(){}});reset.Player.reset();
assert.equal(reused.M3,0);assert.equal(reused.m3,0);assert.equal(reused.uniq,null);assert.equal(reused.heardN,0);
// Keep individual string levels comparable, as in the recorded replay set.
function strum(ms){
  const x=new Float32Array(5*sr);
  ms.forEach((m,j)=>{
    const y=pluck(m).slice(),start=Math.round(sr*(2.08+.012*j));
    level(y,-32);
    for(let k=0;k<y.length;k++)x[start+k]+=y[k];
  });
  return x;
}
for(const wait of [false,true]){
  for(const bass of [false,true]){
    const r=replay(strum([...(bass?[40]:[]),45,52,57,60,64]),'Am',wait);
    assert.equal(r.state==='hit',!bass,'Am extra low E '+JSON.stringify(r));
    assert.equal(r.checker,!bass,'checker Am extra low E');
  }
}
const cases=[
  ['full E','E',[40,47,52,56,59,64],-26,false,true],
  ['lone low E','E',[40],-26,false,false],
  ['E minor','E',[40,47,52,55,59,64],-26,false,false],
  ['E without third','E',[40,47,52,59,64],-26,false,false],
  ['G without third','G',[43,50,55,67],-26,false,false],
  ['full D','D',[50,57,62,66],-26,false,true],
  ['D without third','D',[50,57,62],-26,false,false],
  ['very soft D','D',[57,62,66],-55,false,true],
  ['D7','D7',[50,57,60,66],-26,false,true],
  ['B7','B7',[47,51,57,59,66],-26,false,true],
  ['Bm7','Bm7',[47,50,57,59,66],-26,false,true],
  ['B7 versus minor','Bm7',[47,51,57,59,66],-26,false,false],
  ['D without seventh','D7',[50,57,62,66],-26,false,false],
  ['treble D','D',[57,62,66],-40,false,true],
  ['quiet D','D',[57,62,66],-48,false,true],
  ['D over hum','D',[57,62,66],-34,true,true],
  ['quiet D over louder hum','D',[57,62,66],-48,true,true],
  ['hum only','D',[],-34,true,false],
  ['plain C','Cadd9',[48,52,55,60,64],-26,false,false],
  ['charted Cadd9','Cadd9',[48,52,55,62,64],-26,false,true],
  ['alternate Cadd9','Cadd9',[48,52,55,62,67],-26,false,true],
];
for(const [label,target,notes,db,hum,expected] of cases){const pcm=signal(notes,db,hum);
  for(const wait of [false,true]){const r=replay(pcm,target,wait);assert.equal(r.state==='hit',expected,`${label} ${wait?'wait':'timed'} ${JSON.stringify(r)}`);
    if(!expected){assert.equal(r.score,0,label+' must score zero');assert.equal(r.streak,0,label+' cannot extend a streak');}
    if(expected)assert.ok(r.attack>2&&r.attack<2.5,label+' needs a detected strum');
    if(label==='hum only')assert.equal(r.attack,-1,'hum must not trigger an attack');
    assert.equal(r.checker,expected,`${label} checker ${JSON.stringify(r)}`);}}
// Slow downstroke and upstroke. Both have a strong major-seventh
// template during the sweep despite an unambiguous minor third later.
for(const [name,notes] of [['Em',[40,47,52,55,59,64]],['Am',[64,60,57,52,45]]]){
  const pcm=signal(notes,-26,false,.042);
  for(const wait of [false,true]){
    const correct=replay(pcm,name,wait,false,'SYMBOL');
    assert.equal(correct.state,'hit',name+' sweep '+JSON.stringify(correct));
    const wrong=replay(pcm,name[0],wait,false,'SYMBOL');
    assert.notEqual(wrong.state,'hit',name+' awarded as major');
  }
}
const full=signal([40,47,52,56,59,64],-26),one=replay(full,'E',false,true);
assert.equal(one.states[0],'hit');assert.notEqual(one.states[1],'hit','a held E must not score the second E');
const twice=new Float32Array(full);for(let i=Math.round(2.08*sr);i<full.length-sr;i++)twice[i+sr]+=full[i];
const two=replay(twice,'E',false,true);assert.deepEqual(two.states,['hit','hit'],'two distinct E strums should both score');
// Add the second strum to the same continuous hum. In wait mode the next
// note starts later because the playhead stops for the first confirmation.
for(const wait of [false,true]){
  const ms=[57,62,66],pcm=signal(ms,-48,true),strum=signal(ms,-48);
  const held=replay(pcm,'D',wait,true);
  assert.equal(held.states[0],'hit');assert.notEqual(held.states[1],'hit');
  const delay=Math.round(sr*(wait?1.5:1));
  for(let i=2*sr;i<pcm.length-delay;i++)pcm[i+delay]+=strum[i];
  const pair=replay(pcm,'D',wait,true);
  assert.deepEqual(pair.states,['hit','hit'],'quiet D repeats over hum '+JSON.stringify(pair));
  assert.ok(pair.attack>3);
}
console.log(sr+' Hz: '+cases.length+' chord cases in both modes, checker, tuning, octave, streak and repeat checks passed.');
