// Use microphone tracks for timed guitar labels. Separate ESC-10
// clips supply negative examples without using the environmental test set.
'use strict';
const {api,recordings}=require('./transcription_samples');
const {pitchTracks}=require('./pitch_samples');
const {trainTracks}=require('./tab_samples');
const {readWav}=require('./real_chords_eval');
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const [audio,jams,esc]=process.argv.slice(2);
const files=fs.readdirSync(esc).filter(f=>f.endsWith('.wav')).sort();
// Pin the sorted clip names from the published metadata.
const digest=require('node:crypto').createHash('sha256').update(files.join(' ')).digest('hex');
assert.equal(digest,'f7870f9092702f038dc883e945f78cb49096cc7fa8799018facf503408a38477',
  'Use only the ESC-10 files in folds 1 and 2. See tests/guitar_notes.md.');

function examples(x,sr,notes){
  const history=[];
  let index=0;
  api.guitarSpectrum(sr,(t,peaks)=>{
    api.trackScores(peaks);
    history.push(peaks);
    if(history.length>9)history.shift();
    const onset=t-3*Math.round(sr*.015)/sr;
    for(const p of history.at(-4)||[]){
      if(p.score<.10)continue;
      const row=api.onsetRow(history,p.midi);
      if(!row)continue;
      const start=notes.some(n=>Math.abs(n.midi-p.midi)<.55&&Math.abs(n.start-onset)<=.035);
      if(!notes.length||start||index++%3===0)console.log([+start,...row.map(x=>x.toFixed(5))].join(' '));
    }
  })(x);
}

const players=['00','01','02'];
for(const kind of ['solo','comp']){
  const tracks=kind==='comp'?trainTracks:pitchTracks;
  for(const {x,sr,notes} of recordings(audio,jams,players,tracks,[kind]))examples(x,sr,notes);
}
for(const file of files){
  const {x,sr}=readWav(path.join(esc,file));
  examples(x,sr,[]);
}
