// Self-contained DSP and scoring tests. No microphone, network, codec or model required.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'../src',name+'.js'),'utf8');
const min=read('min');
function section(a,b){const i=min.indexOf(a),j=min.indexOf(b,i+1);assert.ok(i>=0&&j>i);return min.slice(i,j);}
const init=new Function('ctx','Mic','S','$','now','clamp','click','buzz',
  "const CHORD_SHAPES={D:[-1,-1,0,2,3,2],E:[0,2,2,1,0,0]};"+read('engine')+read('voicing')+read('guitarfilter')+read('hear')+read('listen')+require('./lesson_dsp')+
  section('const FLAT_MAX','/* ================= orientation')+
  section('const Player={','function rr(')+section('Mic.read=function','function micWhy')+
  'return {Ear,Hear,Player,GuitarInput,SpeakerReference};');
const noop=()=>{},progress={parentNode:{classList:{contains:()=>false}},style:{}};
function app(){
  const ctx={currentTime:0},mic={gate:.012,hist:[]},settings={inst:'guitar'};
  return {ctx,mic,settings,...init(ctx,mic,settings,id=>id==='#plProg'?progress:null,()=>ctx.currentTime,
    (v,l,h)=>Math.max(l,Math.min(h,v)),noop,noop)};
}
function random(seed){return ()=>2*(seed=(seed*16807)%2147483647)/2147483647-1;}
const {GuitarInput,SpeakerReference}=app();
function rms(x){return Math.sqrt(x.reduce((s,v)=>s+v*v,0)/x.length);}
function error(x,y){return rms(x.map((v,i)=>v-y[i]));}
const tone=(f,t)=>Math.sin(2*Math.PI*f*t);
function room(sr,d,learn){
  const g=new GuitarInput(sr),out=new Float32Array(d.length);
  let w=0;
  const sink={feed(x,t){out.set(x,w);w+=x.length;assert.ok(Math.abs(t-w/sr)<1e-7);}};
  for(let i=0;i<d.length;i+=441){
    const b=d.subarray(i,i+441);g.push(b,(i+b.length)/sr,false,sink,learn);
  }
  return {g,out:out.subarray(0,w)};
}
function checkRoom(sr){
  const rng=random(9),hum=Float32Array.from({length:sr*2},(_,i)=>.018*tone(50,i/sr)+.008*tone(100,i/sr)+.0006*rng());
  const {g,out}=room(sr,hum,t=>t<.9);
  assert.ok(g.ready&&g.filtered);
  const db=20*Math.log10(rms(hum.subarray(sr,out.length))/rms(out.subarray(sr)));
  console.log(sr,'Hz stationary hum and hiss attenuation',db.toFixed(1),'dB');
  assert.ok(db>16);
  const quiet=Float32Array.from(hum, v=>v*.001);
  const bypass=room(sr,quiet,()=>true);
  assert.ok(bypass.g.bypass&&bypass.out.length===quiet.length);
  assert.ok(error(bypass.out,quiet)<1e-8);
  const raw=room(sr,hum,()=>false);
  assert.ok(!raw.g.ready&&error(raw.out,hum)<1e-6);
  const clipped=room(sr,Float32Array.from(hum,()=>1),()=>true);
  assert.ok(!clipped.g.ready);
  const saved=g.noise.slice();
  g.push(hum.subarray(0,4096),3,false,{feed:noop},()=>true);
  assert.deepEqual(g.noise,saved);
  g.push(new Float32Array(32),4,true,{feed:noop},()=>false);
  assert.ok(!g.ready&&!g.filtered&&g.noise.every(v=>v===0));
}
function checkEcho(sr,render=sr) {
  const rng=random(71),n=2048,lag=Math.round(.03*sr);
  const ref=Float32Array.from({length:32768},()=>.18*rng());
  const tap={fftSize:ref.length,getFloatTimeDomainData:x=>x.set(ref)};
  const node={context:{sampleRate:render}};
  const r=new SpeakerReference(sr,render,tap,node);
  const echo=Float32Array.from({length:n},(_,i)=>{
    const p=ref.length-1-(n-1-i+lag)*render/sr,k=Math.floor(p),f=p-k;
    return .28*(ref[k]*(1-f)+ref[k+1]*f);
  });
  const clean=echo.slice();assert.ok(r.clean(clean));
  assert.equal(r.lastLag,lag);assert.ok(rms(clean)<.00001);
  const guitar=Float32Array.from(echo,(_,i)=>.009*tone(329.63,i/sr));
  const mixed=Float32Array.from(echo,(v,i)=>v+guitar[i]);
  assert.ok(r.clean(mixed));assert.ok(error(mixed,guitar)<.1*rms(guitar));
  const alone=guitar.slice();assert.equal(r.clean(alone),false);assert.deepEqual(alone,guitar);
  for(let i=0;i<ref.length;i++)ref[i]=tone(330,i/render);
  assert.equal(r.clean(guitar.slice()),false);
  ref.fill(0);assert.equal(r.clean(guitar.slice()),false);
}
// Optional comparison with recorded notes. Set GUITAR_PCM_DIR to a directory of mono
// float32 LE files named E4.mp3.44100, E4.mp3.48000, etc. Decode sounds/guitar with
// SoundFile, average channels and use scipy.signal.resample_poly for each sample rate.
function mixSamples(pcm,sr,notes,db){
  notes.forEach(([name,shift=0],j)=>{
    const bytes=fs.readFileSync(path.join(process.env.GUITAR_PCM_DIR,name+'.mp3.'+sr));
    const x=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4);
    const ratio=2**(shift/12),start=Math.round((2.08+j*.02)*sr);
    let power=0,max=0;
    for(let i=0;i<sr;i++){
      power+=x[i]*x[i];
      if(i>=1024)power-=x[i-1024]*x[i-1024];
      max=Math.max(max,power/1024);
    }
    assert.ok(max>0);
    const gain=10**(db/20)/Math.sqrt(max);
    for(let i=0;start+i<pcm.length;i++){
      const k=i*ratio,a=k|0,frac=k-a;
      pcm[start+i]+=gain*(x[a]*(1-frac)+x[a+1]*frac);
    }
  });
}
function recorded(sr){
  const cases=[
    ['soft E4',null,[['E4']],-54,true],
    ['low E',null,[['E2']],-54,false],
    ['F4',null,[['F4']],-54,false],
    ['D','D',[['D3'],['A3'],['D4'],['F4',1]],-38,true],
    ['Dm for D','D',[['D3'],['A3'],['D4'],['F4']],-38,false],
    ['single E for E','E',[['E2']],-26,false],
    ['E','E',[['E2'],['B2'],['E3'],['G3',1],['B3'],['E4']],-40,true]
  ];
  for(const [label,target,samples,db,expected] of cases){
    const result=[];
    for(const wait of [false,true])for(const off of [true,false]){
      const score=play(sr,{target,samples,db,chord:target?[]:null,hum:true,wait,off});
      if(!off)assert.equal(score>=.75,expected,JSON.stringify({label,sr,wait,score}));
      result.push(score);
    }
    console.log(sr,label,'timed off/on, wait off/on',...result);
  }
}
function play(sr,options){
  const {ctx,Ear:e,Hear:h,Player:p}=app();
  const n=options.chord?{chord:options.target||'D',midis:options.target==='E'?[40,47,52,56,59,64]:[50,57,62,66],start:0,beats:4}:{midi:64,start:0,beats:4};
  Object.assign(p,{key:'guitar',kind:options.chord?'chords':'tab',mode:'mic',running:true,listen:false,wait:options.wait,
    lastAudio:0,notes:[n],bpm:120,speed:1,total:4,flushTime:noop,hud:noop,btn:noop,finish(){this.running=false;}});
  p.reset();e.setup();Object.assign(e,{active:true,sr,lat:0,want:{pitch:true,chroma:!!options.chord,voice:options.chord?'chords':'notes'}});
  h.start(sr,'guitar');
  if(!options.off)p.configureInput();
  const rng=random(19),pcm=Float32Array.from({length:sr*3},(_,i)=>{
    const t=i/sr,x=t-2.08;
    const hum=options.hum?(.012*tone(50,t)+.004*tone(100,t)+.0003*rng()):0;
    if(options.chord){
      let y=hum;
      options.chord.forEach((m,j)=>{
        const a=x-j*.02,f=440*2**((m-69)/12);
        if(a>=0)y+=.007*Math.exp(-2*a)*(tone(f,a)+.3*tone(f*2,a)+.14*tone(f*3,a));
      });
      return y;
    }
    const f=options.note;
    return hum+(f&&x>=0?.0035*Math.exp(-3*x)*(tone(f,x)+.25*tone(f*2,x)+.12*tone(f*3,x)):0);
  });
  if(options.samples)mixSamples(pcm,sr,options.samples,options.db);
  let next=1;
  for(let i=0;i<pcm.length;i+=480){
    const d=pcm.subarray(i,i+480);ctx.currentTime=(i+d.length)/sr;
    e.push(d,ctx.currentTime);
    if(ctx.currentTime>=next/60){p.frame();next++;}
  }
  return n.score;
}
async function checkRoutes(){
  for(const echoReal of [true,false,null]){
    const {Player:p,mic,settings,Ear:e,ctx}=app(),asked=[],volume=[],messages=[];
    const mix={context:{sampleRate:48000,createAnalyser:()=>({})},connect:noop,disconnect(){this.closed=true;}};
    ctx.guitarMix=mix;
    Object.assign(e,{active:true,sr:48000});
    Object.assign(p,{key:'guitar',kind:'tab',mode:'mic',t:-4,part:{yt:true,song:true,media:{vol:on=>volume.push(on)}},
      opts:noop,msg:s=>messages.push(s)});
    mic.setEcho=async wanted=>{asked.push(wanted);mic.echoReal=wanted?echoReal:false;return true;};
    assert.ok(await p.prepareInput());
    assert.deepEqual(asked,echoReal?[true]:[true,false]);
    assert.deepEqual(volume,echoReal?[]:[false]);
    assert.equal(messages.length,echoReal?0:1);
    assert.equal(e.want.backing,!!echoReal);
    assert.ok(!e.filter?.reference,'embedded playback has no reference stream');
    p.part={r:{src:'demo'},song:true};
    mic.setEcho=async wanted=>{mic.echoReal=wanted;return true;};
    assert.ok(await p.prepareInput());assert.ok(e.filter.reference);
    settings.out='phones';
    assert.ok(await p.prepareInput());assert.ok(mix.closed);
    assert.ok(!e.filter.reference&&!e.want.backing);
    p.part=null;p.guide=true;
    assert.equal(p.echoWanted(),false);
    settings.out='speaker';assert.equal(p.echoWanted(),true);
    p.guide=false;assert.equal(p.echoWanted(),false);
    e.endFilter();
  }
}
function checkStream(sr){
  const rng=random(33),lag=Math.round(sr*.03),n=sr,render=Float32Array.from({length:n+32768},()=>rng()*.15);
  let end=32768,delivered=0;
  const tap={fftSize:32768,getFloatTimeDomainData:x=>x.set(render.subarray(end-32768,end))};
  const ref=new SpeakerReference(sr,sr,tap,{context:{sampleRate:sr}});
  const g=new GuitarInput(sr,ref);
  const echo=Float32Array.from({length:n},(_,i)=>.31*render[32768+i-lag]);
  const sink={feed(x,t){
    delivered+=x.length;
    assert.ok(Math.abs(t-delivered/sr)<1e-7);
    if(delivered>2048)assert.ok(rms(x)<.0001,'speaker playback remaining in analysis');
  }};
  for(let i=0;i<n;i+=480){
    const b=echo.subarray(i,i+480);end+=b.length;
    g.push(b,(i+b.length)/sr,false,sink,()=>false);
  }
  assert.ok(delivered>sr*.9&&ref.removed>30&&!g.ready);
}
for(const sr of [44100,48000]){
  if(process.env.GUITAR_PCM_DIR)recorded(sr);
  checkStream(sr);checkRoom(sr);checkEcho(sr);checkEcho(sr,sr===44100?48000:44100);
  for(const wait of [false,true]){
    for(const chord of [[50,57,62,66],[50,57,62,65],[]]){
      const score=play(sr,{chord,wait,hum:true});
      assert.equal(score>=.75,chord[3]===66,JSON.stringify({sr,wait,chord,score}));
    }
    for(const note of [329.63,82.41,349.23,0]){
      const score=play(sr,{note,wait,hum:true});
      assert.equal(score>=.75,note===329.63,JSON.stringify({sr,wait,note,score}));
    }
  }
}
checkRoutes().then(()=>console.log('Guitar input and routing tests passed.')).catch(err=>{
  console.error(err);process.exitCode=1;
});
