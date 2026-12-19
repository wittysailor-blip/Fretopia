// Deterministic replay through the Android protocol, player and inline audio engine.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '../src', name + '.js'), 'utf8');
const min = read('min');
const source = read('engine')+read('voicing') + read('hear') + read('listen')+require('./lesson_dsp') +
  min.slice(min.indexOf('const Player={'), min.indexOf('function rr(')) +
  min.slice(min.indexOf('Mic.read=function'), min.indexOf('function micWhy')) +
  read('native').split('function nativeBack')[0];
const make = new Function('window', 'document', 'performance', 'ctx', 'Mic', 'S', 'now', 'clamp', 'Worker',
  source + 'return {N:NATIVE,Ear,Hear,Player};');
function session(rate) {
  let time = 1000, listener;
  const commands = [], Mic = {native:true,hist:[]};
  const bridge = {postMessage: s => commands.push(JSON.parse(s)), addEventListener: (k,fn) => listener = fn};
  const ctx = {currentTime:10, baseLatency:.01, outputLatency:.03,
    getOutputTimestamp: () => ({performanceTime:time,contextTime:ctx.currentTime-.04})};
  const document = {documentElement:{classList:{add(){}}},addEventListener(){}};
  const {N,Ear,Hear,Player:P} = make({FretopiaNative:bridge}, document, {now:()=>time}, ctx, Mic,
    {inst:'guitar'}, () => ctx.currentTime, (v,a,b)=>Math.max(a,Math.min(v,b)), undefined);
  const n = {start:0,beats:1,score:0};
  Object.assign(P,{notes:[n],running:true,listen:false,mode:'mic',kind:'tab',bpm:60,speed:1,
    t:0,lastAudio:10,pops:[],vq:[],calib:[],wait:false});
  function advance(ms) { time += ms; ctx.currentTime += ms / 1000; }
  function start(gen, timing=2) { N.control({t:'mic-state',state:'STARTING',gen,rate,timing}); }
  function sync(rtt=4) {
    const id=commands.at(-1).id, ms=time + 9000 + rtt/2;
    advance(rtt);
    N.control({t:'clock',id,ms});
  }
  function packet(first, options={}) {
    const size = rate / 100, hdr = N.timed ? 64 : 32;
    const buf = new ArrayBuffer(hdr+size*4), h = new Float64Array(buf,0,hdr/8);
    h.set([options.gen??N.gen,first,size,options.disc??0]);
    if (N.timed) h.set([options.ms??9980,options.q??1,options.rev??2,options.sent??10000],4);
    new Float32Array(buf,hdr).fill(.025);
    return buf;
  }
  function deliver(buf,base64=false) {
    listener({data:base64?'A:'+Buffer.from(buf).toString('base64'):buf});
  }
  return {N,Ear,Hear,Mic,P,n,ctx,commands,advance,start,sync,packet,deliver};
}
function near(x,y) { assert.ok(Math.abs(x-y)<1e-7, x+' != '+y); }

for (const rate of [44100,48000]) {
  const size=rate/100;
  const {N,Ear,Hear,Mic,P,n,ctx,commands,advance,start,sync,packet,deliver}=session(rate);
  assert.equal(commands[0].timing,2);
  start(1);
  assert.equal(commands.at(-1).t,'clock');
  sync();
  const legacyLat=Ear.lat;
  advance(30);
  deliver(packet(0),true);
  near(Ear.endT,9.95); // capture ended at 990 ms, audible output is 40 ms behind the render head
  assert.equal(Ear.lat,0);
  assert.equal(Hear.inline.E.anchor.q,1);
  assert.equal(Hear.inline.E.anchor.rev,2);
  P.calib=[.1,.1,.1]; P.calibrate(); assert.equal(Ear.lat,0);
  advance(90);
  ctx.getOutputTimestamp=()=>({contextTime:0,performanceTime:0});
  deliver(packet(size,{ms:9990}));
  near(Ear.endT,9.96); // JS was late by 90 ms, only 10 ms of PCM passed
  deliver(packet(size));
  deliver(packet(2*size,{gen:0}));
  deliver(packet(2*size,{rev:1}));
  deliver(packet(2*size,{ms:NaN}));
  deliver(packet(2*size).slice(0,-4));
  deliver(packet(2*size+.5));
  assert.equal(N.blocks,2);
  const old=Hear.gen;
  Object.assign(n,{hits2:1,onsetOff:0,waitQueue:[{}],waitHits:1,good:.12});
  P.vq=[{}]; Ear.lastOnset=9.95;
  deliver(packet(2*size,{disc:1,ms:10000}));
  assert.equal(N.gaps,1);
  assert.equal(n.hits2,0);assert.equal(n.onsetOff,null);assert.equal(n.waitQueue,null);
  assert.equal(P.vq.length,0);assert.equal(Ear.lastOnset,-1);
  assert.equal(Ear.w,size);assert.equal(Ear.ring[size],0);
  Hear.onView({gen:old}); assert.equal(Hear.last,null);
  assert.equal(n.captureGap,true);
  P.missMic(n); assert.equal(n.state,'demo');assert.deepEqual(P.scores(),[]);
  advance(150);
  deliver(packet(3*size,{ms:10010,sent:10020}));
  assert.equal(N.stale,1);assert.equal(Mic.read(),null);
  const afterStall=N.gaps;
  deliver(packet(4*size,{ms:10020,sent:10030}));
  assert.equal(N.gaps,afterStall);
  deliver(packet(5*size,{ms:10250,sent:10270}));
  assert.equal(Ear.w,size); assert.ok(N.fresh());
  advance(20);
  deliver(packet(7*size,{ms:10270,sent:10280}));
  assert.equal(N.gaps,afterStall+1);
  deliver(packet(8*size,{ms:10280,q:0,rev:3,sent:10290}));
  near(Ear.lat,legacyLat);assert.equal(Hear.inline.E.anchor.q,0);
  const gen=Hear.gen;
  start(2,1);
  deliver(packet(0));
  assert.ok(Hear.gen>gen);assert.equal(Ear.w,size);
  assert.equal(N.blocks,1);assert.equal(N.timed,false);
  N.control({t:'mic-state',gen:1,state:'STOPPED'});
  assert.equal(N.attached,true);
  P.wait=true;n.judged=false;n.captureGap=false;n.waitHits=2;n.waitQueue=[{}];
  deliver(packet(2*size));
  assert.equal(n.waitHits,0);assert.equal(n.captureGap,false);
  advance(201);
  assert.equal(Mic.read(),null);assert.equal(Hear.ok,false);
  Mic.release();near(Ear.lat,legacyLat);
}
{
  const {N,Ear,advance,start,sync,packet,deliver,commands}=session(48000);
  start(1);sync(40);assert.equal(N.sync,null);
  deliver(packet(0));
  assert.ok(!Ear.hardwareTiming);
  advance(211);
  deliver(packet(480,{sent:10010}));
  assert.equal(N.stale,1);
  const probe=commands.at(-1).id;
  start(2);
  N.control({t:'clock',id:probe,ms:10000});assert.equal(N.sync,null);
  sync();deliver(packet(0,{ms:10230,sent:10250}));assert.equal(Ear.hardwareTiming,true);
  advance(5100);deliver(packet(480,{ms:15330,sent:15340}));
  assert.equal(Ear.hardwareTiming,false);
}
console.log('Capture clocks, dropped/stale PCM, scoring resets, fallback and legacy framing passed.');
