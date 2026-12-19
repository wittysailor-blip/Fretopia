'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const {readWav}=require('./real_chords_eval');
const {pitchTracks}=require('./pitch_samples');
const src=name=>fs.readFileSync(path.join(__dirname,'../src',name+'.js'),'utf8');
const fft=src('listen').split('/* chord vocabulary */')[0];
const api=new Function([fft,src('pitch'),src('transcriptionweights'),src('onset'),src('onsetweights'),src('guitarspeech'),src('speechweights'),src('reviewweights'),src('overlapweights'),src('contextweights'),src('attackweights'),src('bandweights'),src('normalizedweights'),src('sustainweights'),src('notereview'),src('transcription')].join('\n')+'\nreturn {sustainFrame,normalizedAttack,harmonicBands,attackContext,partialEnvelope,intervalContext,harmonicRise,quietPeak,harmonicContrast,reviewNote,onsetRow,speechRow,hasCompanion,trackScores,guitarSpectrum,guitarTranscriber,SPEECH_NET};')();

const reserve=["BN1-147-Gb","Funk2-108-Eb","Jazz1-200-B","Jazz2-187-F#","Rock1-130-A","SS2-107-Ab"];
const novel=["BN3-154-E","Funk1-114-Ab","Funk3-112-C#","Jazz3-150-C","Rock3-117-Bb","SS3-98-C"];

function* recordings(audio,annotations,players,tracks=pitchTracks,kinds=['solo','comp']){
  for(const player of players)for(const kind of kinds)for(const track of tracks){
    const name=player+'_'+track+'_'+kind;
    const wav=readWav(path.join(audio,name+'_mic.wav'));
    const {annotations:anns}=JSON.parse(fs.readFileSync(path.join(annotations,name+'.jams'),'utf8'));
    const notes=anns.filter(a=>a.namespace==='note_midi').flatMap(a=>a.data.map(e=>({
      start:e.time,end:e.time+e.duration,midi:e.value,string:a.annotation_metadata.data_source
    }))).sort((a,b)=>a.start-b.start);
    const contours=[];
    for(const a of anns)if(a.namespace==='pitch_contour')contours[Number(a.annotation_metadata.data_source)]=a.data;
    assert.equal(contours.filter(Boolean).length,6);
    yield {name,kind,...wav,notes,contours};
  }
}

function train(audio,annotations){
  for(const {x,sr,contours} of recordings(audio,annotations,['00','01','02'])){
    const cursors=contours.map(()=>0);
    let index=0;
    api.guitarSpectrum(sr,(t,peaks)=>{
      if(index++%4)return;
      const truth=[];
      contours.forEach(({time,value},s)=>{
        while(cursors[s]<time.length&&time[cursors[s]]<t-.003)cursors[s]++;
        const i=cursors[s];
        if(time[i]<=t+.003&&value[i].voiced)truth.push(69+12*Math.log2(value[i].frequency/440));
      });
      for(const {midi,row} of peaks){
        const active=truth.some(m=>Math.abs(m-midi)<.45);
        console.log([+active,...row.map(x=>x.toFixed(5))].join(' '));
      }
    })(x);
  }
}
if(require.main===module)train(...process.argv.slice(2));
module.exports={api,recordings,reserve,novel};
