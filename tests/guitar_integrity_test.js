// End-to-end replay of the production guitar player, including the raw
// quality check, noise filter, inline spectral engine and WAIT scheduler.
// Run with node tests/guitar_integrity_test.js. No codecs or devices needed.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const model=require('./phone_model.js');
const read=n=>fs.readFileSync(path.join(__dirname,'../src',n+'.js'),'utf8');
const min=read('min');
function section(a,b){
  const i=min.indexOf(a),j=min.indexOf(b,i+1);
  assert.ok(i>=0&&j>i);return min.slice(i,j);
}
const create=new Function('ctx','Mic','S','$','now','clamp','click','buzz',
  'const CHORD_SHAPES={E:[0,2,2,1,0,0]};'+read('engine')+read('voicing')+read('guitarfilter')+
  read('hear')+read('listen')+require('./lesson_dsp')+section('const FLAT_MAX','/* ================= orientation')+
  section('const Player={','function rr(')+section('Mic.read=function','function micWhy')+
  'return {Ear,Hear,Player,GuitarAttacks};');
function setup(){
  const ctx={currentTime:0},mic={hist:[],gate:.012},settings={inst:'guitar'};
  const noop=()=>{},progress={parentNode:{classList:{contains:()=>false}},style:{}};
  return {ctx,mic,settings,noop,...create(ctx,mic,settings,id=>id==='#plProg'?progress:null,
    ()=>ctx.currentTime,(v,l,h)=>Math.max(l,Math.min(h,v)),noop,noop)};
}
function replay(rate,pcm,options={}){
  const {ctx,noop,Ear:e,Hear:h,Player:p}=setup();
  const {wait=false,repeat=false,target=40,packets=[480],fps=60,speaker=false,gap=0,stall=false}=options;
  const chord=typeof target==='string',n={...(chord?{chord:target}:{midi:target}),start:0,beats:repeat?1:4};
  const notes=Array.isArray(target)?target.map(([s,f])=>({s,f,midi:[40,45,50,55,59,64][s]+f,start:0,beats:4})):repeat?[n,{...n,start:1,beats:3}]:[n];
  if(options.previous!=null){
    // In Wait the first hit pauses the chart until it is confirmed.
    n.start=wait?1:1.5;n.beats=4-n.start;
    notes.unshift({midi:options.previous,start:0,beats:n.start});
  }
  Object.assign(p,{key:'guitar',kind:chord?'chords':'tab',mode:'mic',running:true,listen:false,wait,
    lastAudio:0,notes,bpm:120,speed:1,total:4,guide:speaker,flushTime:noop,hud:noop,btn:noop,
    finish(){this.running=false;},sound:noop});
  p.reset();e.setup();Object.assign(e,{active:true,sr:rate,lat:0,want:{pitch:true,chroma:chord,voice:chord?'chords':'notes'}});
  h.start(rate,'guitar');p.configureInput();
  let tick=1,k=0,lost=false;
  for(let i=0;i<pcm.length;){
    const d=pcm.subarray(i,i+packets[k++%packets.length]);i+=d.length;
    ctx.currentTime=i/rate;
    const disc=gap&&!lost&&ctx.currentTime>=gap;
    if(disc){lost=true;p.captureGap(ctx.currentTime-d.length/rate);}
    e.push(d,ctx.currentTime,disc);
    if(stall&&ctx.currentTime>2.09&&ctx.currentTime<2.33)continue;
    if(ctx.currentTime>=tick/fps){p.frame();tick=Math.floor(ctx.currentTime*fps)+1;}
  }
  return {notes,events:p.notes,scores:p.scores(),streak:p.streak,attempts:e.attacks.list,credits:p.credits,pops:p.pops};
}
function add(x,sr,time,midi,amp=.04,decay=1){
  const f=440*2**((midi-69)/12);
  for(let i=Math.round(time*sr);i<x.length;i++){
    const t=i/sr-time,phase=2*Math.PI*t*f;
    x[i]+=amp*Math.min(1,Math.max(0,t)*350)*Math.exp(-decay*t)*(Math.sin(phase)+.26*Math.sin(2*phase));
  }
  return x;
}
const fresh=rate=>new Float32Array(Math.round(rate*3.3));
// A short pitch-estimation wobble on a ringing string, or a step at a
// fresh pluck, must not trigger the 600 ms vocal glide exclusion.
function glide(cents,pluck){
  const {Ear:e}=setup();
  Object.assign(e,{sr:48000,endW:0,endT:0,lat:0,vons:[],vgl:[],viv:[],want:{voice:'notes'},attacks:{list:[]}});
  cents.forEach((x,i)=>{
    if(i===pluck)e.attacks.list.push({id:i,t:i*1024/e.sr});
    e.pitch={clar:.95,f:196*2**(x/1200)};
    e.voicePitch((i+1)*1024);
  });
  return e.viv.length>0;
}
assert.equal(glide([9,11,10,84,-4,13]),false);
assert.equal(glide([0,24,50,230,260,266],3),false);
assert.equal(glide([0,24,50,80,106,129]),true);
assert.equal(glide([0,-22,-49,-72,-97,-122]),true);
const states=r=>r.notes.map(n=>n.state||'pending');
for(const rate of [44100,48000]){
  const {GuitarAttacks,Player:p}=setup();
  Object.assign(p,{key:'guitar',kind:'tab'});
  for(const [s,midi] of [[2,50],[3,55]]){
    const open={s,midi,f:0};
    assert.equal(p.heardString(midi-.55,open),s);
    assert.equal(p.heardString(midi-5,open),s-1);
    assert.equal(p.heardString(midi-1,{...open,midi:midi-1,tuningMidi:[39,44,49,54,58,63]}),s);
    assert.equal(p.heardString(midi,{...open,s:s-1,f:5}),s-1);
    assert.equal(p.heardString(midi,{cues:[open,open]}),null);
  }
  assert.equal(p.heardString(null,null),null);
  // The second pluck is 12 dB softer. The previous note is still audible
  // and must never earn credit for the new attack, even in a repeated tab.
  for(const previous of [45,50]){
    const target=previous+5,pcm=new Float32Array(3.9*rate);
    for(const [midi,at,gain] of [[previous,2.08,1],[target,2.83,.25]]){
      const note=model.string(440*2**((midi-69)/12),{SR:rate,beta:.5,dur:2}).subarray(Math.round(.4*rate));
      const start=Math.round(at*rate);
      for(let j=0;j<pcm.length-start;j++)pcm[start+j]+=gain*note[j];
    }
    for(const wait of [false,true]){
      const options={previous,wait,packets:[128,480,256]};
      const r=replay(rate,pcm,{...options,target});
      assert.deepEqual(states(r),['hit','hit'],JSON.stringify([rate,previous,wait,r.attempts]));
      assert.notEqual(r.notes[0].attackId,r.notes[1].attackId);
      if(!wait)assert.ok(Math.abs(r.notes[1].off-.08)<.03);
      const wrong=replay(rate,pcm,{...options,target:previous});
      assert.deepEqual(states(wrong),['hit',wait?'pending':'miss']);
    }
    // A higher note is not the open string, even while a neighbour rings.
    const high=add(add(fresh(rate),rate,.98,previous),rate,2.08,target+12);
    assert.equal(replay(rate,high,{target}).credits.size,0);
  }
  // A low tone starts after room calibration. Play just D or G and
  // check the same recording against the intended and lower strings.
  for(const [target,bg] of [[50,100],[55,130]]){
    const pluck=model.string(440*2**((target-69)/12),{SR:rate,dur:1.35,beta:.2,pk:-37});
    const raw=fresh(rate),start=Math.round(1.68*rate);
    raw.set(model.phone(pluck,{SR:rate,hum:-65,fc:180,nsOn:false}).subarray(0,raw.length-start),start);
    for(let i=Math.floor(1.35*rate);i<raw.length;i++){
      const a=2*Math.PI*bg*i/rate;
      raw[i]+=10**(-32/20)*(Math.sin(a)+.2*Math.sin(2*a)+.03*Math.sin(3*a));
    }
    const pcm=model.pcm16(raw);
    for(const wait of [false,true]){
      assert.equal(replay(rate,pcm,{target,wait}).credits.size,1,JSON.stringify([rate,bg,target,wait]));
      assert.equal(replay(rate,pcm,{target:target-5,wait}).credits.size,0);
    }
  }
  const pair=[[4,0],[5,0]],trio=[[3,0],...pair];
  for(const wait of [false,true]){
    for(const [target,midis,expected] of [
      [pair,[59,64],true],[pair,[59],false],[pair,[64],false],
      [pair,[59,76],false],[pair,[59,64,55],false],
      [trio,[55,59,64],true],[trio,[59,64],false]
    ]){
      const audio=fresh(rate);
      for(const m of midis)add(audio,rate,2.08,m);
      const r=replay(rate,audio,{target,wait,packets:[128,480,256]});
      assert.equal(r.events.length,1);
      assert.deepEqual(r.events[0].cues.map(c=>[c.s,c.f]),target);
      assert.equal(r.credits.size,+expected,JSON.stringify([rate,wait,target,midis,r.events[0].verdict]));
      assert.equal(r.streak,+expected);
      assert.equal(r.scores.length,expected||!wait?1:0);
      if(expected){
        assert.ok(r.scores[0]>0);
        assert.ok(r.events[0].cues.every(c=>c.state==='hit'));
      }else assert.deepEqual(r.scores,wait?[]:[0]);
    }
  }
  const q=new GuitarAttacks(rate,1),size=Math.ceil(q.span*.01);
  const raw=new Float32Array(q.hold);
  raw.fill(-1,0,size-1);q.raw(raw,raw.length/rate);
  assert.equal(q.quality(0),'OK');
  raw[size-1]=.9999;q.raw(raw,2*raw.length/rate);
  assert.equal(q.quality(raw.length),'CLIPPED');
  raw.fill(0);raw[5]=NaN;
  const safe=q.raw(raw,3*raw.length/rate);
  assert.equal(q.quality(2*raw.length),'INVALID');assert.ok(Number.isNaN(raw[5]));assert.equal(safe[5],0);
  const strum=new GuitarAttacks(rate,2);
  strum.raw(new Float32Array(rate),1);
  strum.propose(.6,0,'rise');strum.propose(.68,0,'rise');assert.equal(strum.list.length,1);
  strum.propose(.73,0,'rise');assert.equal(strum.list.length,2);assert.ok(strum.list[0].overlap);
  // A later string in an uninterrupted strum must not truncate the
  // evidence or move the timestamp. A release reopens the detector.
  const sweep=new GuitarAttacks(rate,3);
  sweep.raw(new Float32Array(rate),1);
  sweep.propose(.2,0,'rise');sweep.list[0].sweep=.35;
  sweep.propose(.36,0,'rise');sweep.propose(.45,0,'flux');
  assert.equal(sweep.list.length,1);assert.equal(sweep.list[0].until,Infinity);
  sweep.list[0].released=true;sweep.propose(.5,0,'rise');
  assert.equal(sweep.list.length,2);assert.equal(sweep.list[0].until,.5);
  sweep.list[1].sweep=.15;sweep.propose(.66,0,'rise');
  assert.equal(sweep.list.length,3);
  Object.assign(p,{t:0,lastAudio:2,bpm:120,speed:1,wait:false,notes:[{start:0},{start:1}]});
  assert.equal(p.owner({t:2.25}),p.notes[0]);p.notes[0].judged=true;
  assert.equal(p.owner({t:2.25}),null);
  assert.equal(p.owner({t:2.26}),p.notes[1]);
  p.notes[0].judged=false;p.notes[0].toleranceMs=150;
  assert.equal(p.owner({t:2.15}),p.notes[0]);assert.equal(p.owner({t:2.151}),null);
  assert.equal(p.owner({t:2.150000001}),null);
  assert.equal(p.owner({t:1.85}),p.notes[0]);assert.equal(p.owner({t:1.849999999}),null);
  p.speed=.5;assert.equal(p.owner({t:2.30}),p.notes[0]);
  p.beginPass(true);
  const ledger=p.credits;
  p.clearAttempts();assert.equal(p.credits,ledger);
  p.beginPass();assert.notEqual(p.credits,ledger);assert.equal(p.passId,2);
  for(const target of [40,64]){
    const one=add(fresh(rate),rate,2.08,target);
    const two=add(add(fresh(rate),rate,2.08,target,.04,9),rate,2.78,target,.008);
    for(const wait of [false,true]){
      const opts={wait,target,repeat:true};
      const held=replay(rate,one,opts),twice=replay(rate,two,opts);
      assert.deepEqual(states(held),['hit',wait?'pending':'miss']);
      assert.deepEqual(states(twice),['hit','hit']);
      assert.equal(held.credits.size,1);assert.equal(twice.credits.size,2);
      assert.notEqual(twice.notes[0].attackId,twice.notes[1].attackId);
      const wrong=replay(rate,one,{target:target===40?64:40,wait});
      assert.equal(wrong.streak,0);assert.equal(wrong.notes[0].score,0);
      if(wait)assert.ok(wrong.pops.some(pop=>pop.txt==='Try again'),'wrong pluck gets feedback');
    }
  }
  const low=add(fresh(rate),rate,2.08,40,.002);
  const stalled=replay(rate,low,{stall:true});
  assert.deepEqual(states(stalled),['hit']);
  assert.ok(Math.abs(stalled.notes[0].off-.08)<.012);
  const strummed=fresh(rate);
  [40,47,52,56,59,64].forEach((m,i)=>add(strummed,rate,2.08+i*.012,m,.04,3));
  for(const wait of [true,false]){
    const held=replay(rate,strummed,{wait,target:'E',repeat:true});
    assert.deepEqual(states(held),['hit',wait?'pending':'miss']);
    const clipped=strummed.map(x=>Math.max(-1,Math.min(1,x*24)));
    const bad=replay(rate,clipped,{wait,target:'E'});
    assert.equal(bad.notes[0].reason,'CLIPPED');
    assert.equal(bad.credits.size,0);assert.deepEqual(bad.scores,[]);
  }
  const a=replay(rate,low),b=replay(rate,low,{packets:[1,96,192,17,511,480],fps:24});
  assert.deepEqual(states(a),['hit']);assert.deepEqual(states(b),['hit']);
  assert.ok(Math.abs(a.notes[0].off-b.notes[0].off)<1e-6);
  assert.ok(Math.abs(a.notes[0].off-.08)<.012);
  const invalid=low.slice();invalid[Math.round(rate*2.12)]=Infinity;
  for(const [input,opt,why] of [[invalid,{},'INVALID'],[low,{speaker:true},'PLAYBACK'],[low,{gap:2.14},null]]){
    const r=replay(rate,input,opt);
    assert.deepEqual(states(r),['demo']);assert.deepEqual(r.scores,[]);assert.equal(r.streak,0);
    if(why)assert.equal(r.notes[0].reason,why);
  }
  const loud=add(fresh(rate),rate,2.08,40,1.9,6).map(x=>Math.max(-1,Math.min(1,x)));
  const timed=replay(rate,loud);
  assert.equal(timed.notes[0].reason,'CLIPPED');assert.deepEqual(timed.scores,[]);
  assert.deepEqual(states(replay(rate,loud,{wait:true})),['pending']);
  const retry=add(loud.slice(),rate,2.94,40,.16);
  assert.deepEqual(states(replay(rate,retry,{wait:true})),['hit']);
  assert.deepEqual(states(replay(rate,add(fresh(rate),rate,2.35,40))),['miss']);
  assert.deepEqual(states(replay(rate,fresh(rate))),['miss']);
  console.log(rate,'Hz: fresh attacks, soft repeats, clipping, gaps, route, timing and octave checks passed');
}
// Same severe low-cut string model as the tuner suite, with room tone throughout
// the count-in. The first usable pitch can arrive after the timed window.
{
  const SR=44100;
  const x=model.string(440*2**((40-69)/12),{beta:.5,pk:-46,bodyDb:0,seed:1,SR});
  const padded=new Float32Array(x.length+Math.round(SR*1.68));
  padded.set(x,Math.round(SR*1.68));
  const room=model.pcm16(model.phone(padded,{fc:250,noiseSeed:11,SR})).subarray(0,3*SR);
  const noisyIntro=fresh(SR);
  noisyIntro.set(model.pcm16(model.phone(x,{fc:250,noiseSeed:11,SR})).subarray(0,Math.floor(1.6*SR)),Math.round(1.68*SR));
  assert.deepEqual(states(replay(SR,noisyIntro)),['hit']);
  for(const wait of [false,true]){
    const r=replay(SR,room,{wait});
    assert.deepEqual(states(r),['hit']);
    if(!wait)assert.ok(Math.abs(r.notes[0].off-.08)<.012);
  }
  console.log('Quiet low E through 250 Hz phone model passed in timed and WAIT modes');
}
