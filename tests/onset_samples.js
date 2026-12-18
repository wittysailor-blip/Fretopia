// The first five frames supply context before a proposed attack.
'use strict';
const {api,recordings}=require('./transcription_samples');
for(const {x,sr,notes} of recordings(...process.argv.slice(2,4),['00','01','02'])){
  const history=[];
  let index=0;
  api.guitarSpectrum(sr,(t,peaks)=>{
    api.trackScores(peaks);
    history.push(peaks);
    if(history.length>9)history.shift();
    const onset=t-3*Math.round(sr*.015)/sr;
    for(const p of history.at(-4)||[]){
      if(p.score<.15)continue;
      const row=api.onsetRow(history,p.midi);
      if(!row)continue;
      const start=notes.some(n=>Math.abs(n.midi-p.midi)<.55&&Math.abs(n.start-onset)<=.035);
      if(start||index++%3===0)console.log([+start,...row.map(x=>x.toFixed(5))].join(' '));
    }
  })(x);
}
