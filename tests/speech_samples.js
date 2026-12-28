'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {readWav}=require('./real_chords_eval');
const {api,recordings}=require('./transcription_samples');
const {trainTracks}=require('./tab_samples');

function* commands(dir,split){
  const files=fs.readdirSync(dir).filter(n=>n.endsWith('.wav')).sort();
  const hash=require('node:crypto').createHash('sha256').update(files.join(' ')).digest('hex');
  const reserve=split==='reserve';
  const expected=reserve?'6e53157e9c48ed0421addfe7f17bc1695b32a059ddca19d9d70822052bc088cb':
    '69faa8f9b456e08d397227691f1df4036db9fb307ac813cb00e8e63ef91b51d1';
  assert.equal(hash,expected,
    'Prepare the command subset with tools/prepare_speech.py');
  for(const name of files){
    const speaker=parseInt(name.split('_')[1],16);
    if(!reserve&&(speaker%4===0)!==(split==='test'))continue;
    const {x,sr}=readWav(path.join(dir,name));
    // Run the browser front end at the same rate as the guitar recordings.
    const pcm=Float32Array.from({length:Math.floor(x.length*44100/sr)},(_,i)=>{
      const t=i*sr/44100,j=Math.floor(t);
      return x[j]+(t-j)*((x[j+1]??x[j])-x[j]);
    });
    yield {name,x:pcm,sr:44100};
  }
}

function examples({x,sr},speech){
  const history=[];
  let i=0;
  api.guitarSpectrum(sr,(t,peaks,feature)=>{
    history.push(feature);
    if(history.length>12)history.shift();
    if(!feature||i++%(speech?1:4))return;
    const row=api.speechRow(history);
    if(row)console.log([+speech,...row.map(v=>v.toFixed(6))].join(' '));
  })(x);
}

if(require.main===module){
  const [audio,jams,dir]=process.argv.slice(2);
  for(const kind of ['solo','comp']){
    const tracks=kind==='comp'?trainTracks:undefined;
    for(const r of recordings(audio,jams,['00','01','02'],tracks,[kind]))examples(r,false);
  }
  for(const r of commands(dir,'train'))examples(r,true);
}
module.exports={commands};
