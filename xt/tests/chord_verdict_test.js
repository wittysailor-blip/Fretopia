// Replay guitar samples through the capture, engine and player. Requires ffmpeg.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),read=n=>fs.readFileSync(path.join(root,'src',n+'.js'),'utf8');
function cut(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);}
const min=read('min'),lib=read('lib'),parts=read('parts');
// In the XT build these replays test the app's own recognition with the XT engine off (its WebAssembly worker
// can't run here); the XT engine has its own tests (xt_wasm, xt_gate, xt_integration).
const src=(fs.existsSync(path.join(root,'src','xtapp.js'))?'var XT={build:false,red:null,hi:null,on(){return false},frontOn(){return false},roundTrip(){return 0},startTap(){},stopTap(){},playbackJump(){},configureFor(){},set(){}};':'')+cut(lib,'const CHORD_SHAPES','const CHORD_SONGS')+
  cut(parts,'Object.assign(CHORD_SHAPES','const PATTERNS')+
  read('engine')+read('hear')+read('listen')+read('chordcheck')+
  cut(min,'const FLAT_MAX','/* ================= orientation')+
  cut(min,'const Player={','function rr(')+cut(min,'Mic.read=function','function micWhy');
const make=new Function('ctx','Mic','$','now','clamp','click','buzz',src+
  'return {Ear,Hear,Player,ccJudge,chordParse,CHORD_SHAPES};');
const sr=44100,cache=new Map();
function pluck(m){if(cache.has(m))return cache.get(m);
  const names=fs.readdirSync(path.join(root,'sounds/guitar')),
    midi=f=>12*(Number(f[1])+1)+({C:0,D:2,E:4,F:5,G:7,A:9,B:11})[f[0]],
    file=names.sort((a,b)=>Math.abs(midi(a)-m)-Math.abs(midi(b)-m))[0],k=midi(file);
  const raw=execFileSync('ffmpeg',['-loglevel','error','-i',path.join(root,'sounds/guitar',file),'-ac','1','-ar',String(sr),'-f','f32le','pipe:1'],{maxBuffer:1e7});
  const x=new Float32Array(raw.buffer,raw.byteOffset,raw.byteLength/4),ratio=2**((m-k)/12),y=new Float32Array(Math.min(sr,Math.floor((x.length-1)/ratio)));
  for(let i=0;i<y.length;i++){const p=i*ratio,j=Math.floor(p);y[i]=x[j]+(p-j)*(x[j+1]-x[j]);}cache.set(m,y);return y;}
function level(x,db){let max=0,sum=0;for(let i=0;i<x.length;i++){sum+=x[i]*x[i];if(i>=1024)sum-=x[i-1024]*x[i-1024];if(i>=1023)max=Math.max(max,sum/1024);}if(max)for(let i=0;i<x.length;i++)x[i]*=10**(db/20)/Math.sqrt(max);}
function signal(notes,db,hum=false){const x=new Float32Array(5*sr),noise=new Float32Array(x.length);
  notes.forEach((m,j)=>{const y=pluck(m),at=Math.round((2.08+j*.02)*sr);for(let i=0;i<y.length;i++)x[at+i]+=y[i];});level(x,db);
  if(hum){for(let i=0;i<x.length;i++)noise[i]=Math.sin(i*2*Math.PI*50/sr)+.4*Math.sin(i*2*Math.PI*100/sr)+.2*Math.sin(i*2*Math.PI*150/sr);
    level(noise,-40);for(let i=0;i<x.length;i++)x[i]+=noise[i];}return x;}
function replay(x,target,wait=false,second=false){const ctx={currentTime:0},mic={gate:.012,hist:[]},noop=()=>{},progress={parentNode:{classList:{contains:()=>false}},style:{}};
  const {Ear:e,Hear:h,Player:p,ccJudge}=make(ctx,mic,id=>id==='#plProg'?progress:null,()=>ctx.currentTime,(v,a,b)=>Math.min(b,Math.max(a,v)),noop,noop);
  const n={chord:target,start:0,beats:second?2:4},notes=second?[n,{chord:target,start:2,beats:2}]:[n],rd=[];
  Object.assign(p,{kind:'chords',notes,total:4,bpm:120,speed:1,mode:'mic',wait,running:true,listen:false,lastAudio:0,flushTime:noop,hud:noop,btn:noop,finish(){this.running=false;}});
  p.reset();e.setup();Object.assign(e,{sr,active:true,lat:0,want:{chroma:true,pitch:true,voice:'chords'}});h.start(sr,'guitar');
  const view=h.onView.bind(h);h.onView=v=>{view(v);if(v.chroma&&v.tC>=2.1&&v.tC<=2.5)rd.push(v.chroma);};
  let tick=1;for(let i=0;i<x.length;i+=256){const b=x.subarray(i,i+256);ctx.currentTime=(i+b.length)/sr;e.push(b,ctx.currentTime);if(ctx.currentTime>=tick/60){p.frame();tick++;}}
  return{state:n.state||'waiting',score:n.score,checker:ccJudge(rd,target).counts,states:notes.map(v=>v.state)};}

const c=make({currentTime:0},{gate:.012,hist:[]},()=>null,()=>0,(v,a,b)=>Math.min(b,Math.max(a,v)),()=>{},()=>{});
assert.deepEqual(c.chordParse('Cadd9').pcs,[0,4,7,2]);
assert.equal(c.chordParse('E♭').root,3);
assert.equal(c.chordParse('C♯m').type,'m');
assert.equal(c.chordParse('Cwhatever'),null);
const partFactory=new Function(cut(lib,'const CHORD_SHAPES','const CHORD_SONGS')+
  cut(parts,'Object.assign(CHORD_SHAPES','const PATTERNS')+read('listen')+
  'const Parts={};'+cut(parts,'const transposeChord=','/* beats <->')+
  cut(parts,'Parts.notes=function','/* set up the player')+'return Parts;');
const partNotes=partFactory().notes,a=tuning=>partNotes({a:{mode:'chords',tuning,capo:0,bars:1,meter:4,ev:[{b:0,c:'E',d:4}]}}).notes[0];
assert.equal(a('half').snd,'D#');
assert.deepEqual(a('half').stringMidis,[39,46,51,55,58,63]);
assert.ok(a('dropd').target.pcs.includes(2));
assert.equal(a('dropd').stringMidis[0],38);
const resetCtx={currentTime:0},reset=make(resetCtx,{gate:.012,hist:[]},()=>null,()=>0,(v,a,b)=>Math.min(b,Math.max(a,v)),()=>{},()=>{});
const reused={chord:'E',start:0,beats:4,M3:9,m3:3,uniq:[true],strSum:[7],heardN:12};
Object.assign(reset.Player,{notes:[reused],flushTime(){},hud(){},btn(){}});reset.Player.reset();
assert.equal(reused.M3,0);assert.equal(reused.m3,0);assert.equal(reused.uniq,null);assert.equal(reused.heardN,0);
const cases=[
  ['full E','E',[40,47,52,56,59,64],-26,false,true],
  ['lone low E','E',[40],-26,false,false],
  ['E minor','E',[40,47,52,55,59,64],-26,false,false],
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
    assert.equal(r.checker,expected,`${label} checker ${JSON.stringify(r)}`);}}
const full=signal([40,47,52,56,59,64],-26),one=replay(full,'E',false,true);
assert.equal(one.states[0],'hit');assert.notEqual(one.states[1],'hit','a held E must not score the second E');
const twice=new Float32Array(full);for(let i=Math.round(2.08*sr);i<full.length-sr;i++)twice[i+sr]+=full[i];
const two=replay(twice,'E',false,true);assert.deepEqual(two.states,['hit','hit'],'two distinct E strums should both score');
console.log('Chord player and selected checker agree on full, incomplete, wrong and extended chords.');
