// GuitarSet note annotations and microphone WAVs, plus JIM2012 chord labels.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {readWav}=require('./real_chords_eval');
const {analyse,sr,lab,recordings}=require('./lab_eval');

const pitchTracks=['BN1-129-Eb','Funk1-97-C','Jazz1-130-D','Rock1-90-C#','SS3-84-Bb','Rock2-142-D'];
function* guitarSet(audio,annotations,split,tracks=pitchTracks){
  assert.ok(['dev','test'].includes(split));
  for(const player of split==='dev'?['00','01','02','03']:['04','05']){
    for(const track of tracks){
      const name=player+'_'+track+'_comp';
      const wav=readWav(path.join(audio,name+'_mic.wav'));
      assert.equal(wav.sr,sr);
      const jams=JSON.parse(fs.readFileSync(path.join(annotations,name+'.jams'),'utf8'));
      const events=jams.annotations.filter(a=>a.namespace==='note_midi')
        .flatMap(a=>a.data.map(e=>({...e,string:Number(a.annotation_metadata.data_source)}))).sort((a,b)=>a.time-b.time);
      // Group staggered strings. Require at least two simultaneous notes
      // 100 ms into the strum, and space the analysis starts 450 ms apart.
      let next=0;
      for(const event of events){
        const t=event.time;
        if(t<next||t+.45>wav.x.length/sr)continue;
        const active=events.filter(e=>e.time<=t+.10&&e.time+e.duration>t+.10);
        if(active.filter(e=>e.time>=t).length<2)continue;
        const midi=[...new Set(active.map(e=>Math.round(e.value)))];
        if(midi.length<2||midi.some(m=>m<38||m>84))continue;
        next=t+.45;
        const {rd,evidence,before}=analyse(wav.x,Math.round(t*sr));
        const strings=active.map(e=>[e.string,Math.round(e.value)]);
        yield {player,midi,strings,rd,evidence,before};
      }
    }
  }
}

function training(audio,annotations,dir){
  for(const {midi,rd,evidence} of guitarSet(audio,annotations,'dev')){
    const features=lab.pitchRows(rd,evidence);
    if(features)console.log(JSON.stringify({features,midi,pcs:midi.map(m=>m%12)}));
  }
  for(const {label,sample} of recordings(dir,'dev')){
    const features=lab.pitchRows(sample.rd,sample.evidence);
    if(features)console.log(JSON.stringify({features,pcs:lab.chordParse(label).pcs}));
  }
}
if(require.main===module){
  if(process.argv[2]==='--pool'){
    // Feed the rounded first-stage weights back through the browser code.
    const {net,samples}=JSON.parse(fs.readFileSync(0,'utf8'));
    for(const f of samples){
      const notes=f.rows.map(x=>lab.pitchNet(x,net));
      console.log(JSON.stringify(lab.chromaRows(f,notes)));
    }
  }else training(...process.argv.slice(2));
}
module.exports={guitarSet,pitchTracks};
