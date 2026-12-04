// Replay the bundled high E through the tab player in Node. Requires ffmpeg.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const source = name => fs.readFileSync(path.join(root, 'src', name + '.js'), 'utf8');
const playerSource = source('min');
function section(start, stop) {
  const first = playerSource.indexOf(start);
  const last = playerSource.indexOf(stop, first);
  assert.ok(first >= 0 && last > first);
  return playerSource.slice(first, last);
}

// In the XT build these replays test the app's own recognition with the XT engine off (its WebAssembly worker
// can't run here); the XT engine has its own tests (xt_wasm, xt_gate, xt_integration).
const create = new Function('ctx', 'Mic', '$', 'now', 'clamp', 'click', 'buzz',
  (fs.existsSync(path.join(root, 'src', 'xtapp.js'))?'var XT={build:false,red:null,hi:null,on(){return false},frontOn(){return false},roundTrip(){return 0},startTap(){},stopTap(){},playbackJump(){},configureFor(){},set(){}};':'') + source('engine') + source('hear') + source('listen') +
  section('const FLAT_MAX', '/* ================= orientation') +
  section('const Player={', 'function rr(') +
  section('Mic.read=function', 'function micWhy') + 'return {Ear,Hear,Player};');

function sample(name, sr) {
  const file = path.join(root, 'sounds/guitar', name + '.mp3');
  const raw = execFileSync('ffmpeg', ['-loglevel','error','-i',file,'-ac','1','-ar',String(sr),'-t','1','-f','f32le','pipe:1']);
  const x = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
  let power = 0, peak = 0;
  for (let i = 0; i < x.length; i++) {
    power += x[i] ** 2;
    if (i >= 1024) power -= x[i-1024] ** 2;
    if (i >= 1023) peak = Math.max(peak, power / 1024);
  }
  const gain = 10 ** (-54 / 20) / Math.sqrt(peak);
  return x.map(value => value * gain);
}

function replay(x, sr, wait) {
  const ctx = {currentTime:0}, mic = {gate:.012,hist:[]};
  const progress = {parentNode:{classList:{contains:()=>false}},style:{}};
  const noop = () => {};
  const {Ear,Hear,Player} = create(ctx, mic, id => id === '#plProg' ? progress : null,
    () => ctx.currentTime, (n,lo,hi) => Math.min(hi, Math.max(lo,n)), noop, noop);
  const note = {midi:64, start:0, beats:4};
  Object.assign(Player, {key:'guitar', kind:'tab', mode:'mic', running:true, listen:false,
    wait, lastAudio:0, notes:[note], bpm:120, speed:1, total:4,
    flushTime:noop, hud:noop, btn:noop, finish(){this.running=false;}});
  Player.reset();
  Ear.setup();
  Object.assign(Ear, {active:true, sr, lat:0, want:{pitch:true,chroma:false,voice:'notes'}});
  Hear.start(sr, 'guitar');
  const pcm = new Float32Array(4*sr);
  pcm.set(x, Math.round(2.08*sr));
  let nextTick = 1;
  for (let i=0; i<pcm.length; i+=256) {
    const block = pcm.subarray(i,i+256);
    ctx.currentTime = (i+block.length)/sr;
    Ear.push(block,ctx.currentTime);
    if (ctx.currentTime >= nextTick/60) { Player.frame(); nextTick++; }
  }
  return note.score;
}

for (const sr of [44100,48000]) {
  for (const input of ['E4','E2','F4','silence']) {
    const audio = input === 'silence' ? new Float32Array(sr) : sample(input,sr);
    for (const wait of [false,true]) {
      const score = replay(audio,sr,wait);
      const label = sr + ' Hz ' + input + (wait ? ' wait' : ' timed');
      if (input === 'E4') assert.ok(score >= .75,label);
      else assert.equal(score,0,label);
    }
  }
}
console.log('Soft E4, wrong octave, adjacent note and silence passed in both tab modes at 44.1 and 48 kHz.');
