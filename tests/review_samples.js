'use strict';
const {api,recordings,reserve,novel}=require('./transcription_samples');
const {trainTracks,unseenTracks}=require('./tab_samples');

// Only training players contribute performances from these song lists.
const accompaniment=trainTracks.concat(reserve,novel);
if(accompaniment.some(song=>unseenTracks.includes(song))){
  throw Error('A song reserved for evaluation is in the training set');
}
const [audio,jams,words]=process.argv.slice(2);
if(!words)throw Error('Provide the microphone, annotation and training word directories');
let take=0;
for(const kind of ['solo','comp']){
  const tracks=kind==='comp'?accompaniment:undefined;
  for(const {x,sr,notes,name} of recordings(audio,jams,['00','01','02'],tracks,[kind])){
    take++;
    const features=new Map(),events=[];
    const tracker=api.guitarTranscriber(sr,e=>events.push(e),0,(row,note)=>{
      features.set(note,row);
      return 0;
    });
    tracker.push(x);
    tracker.flush();
    // The estimator can backdate by at most one FFT half-window.
    // Assign each proposal and annotation at most once, closest first.
    const pairs=[];
    for(const n of notes){
      for(const e of events){
        const delta=e.start-n.start;
        if(Math.abs(e.midi-n.midi)<=.5&&delta>=-.05&&delta<=.085)pairs.push({e,n,delta});
      }
    }
    const matched=new Map(),used=new Set();
    pairs.sort((a,b)=>Math.abs(a.delta)-Math.abs(b.delta));
    for(const {e,n,delta} of pairs){
      if(used.has(n)||matched.has(e))continue;
      matched.set(e,delta);
      used.add(n);
    }
    for(const e of events){
      const row=features.get(e);
      console.log([Number(name.slice(0,2)),take,+matched.has(e),matched.get(e)||0,...row].map(v=>v.toFixed(6)).join(' '));
    }
  }
}

// Include speech proposals even if the stability gate later drops them.
for(const {x,sr} of require('./speech_samples').commands(words,'train')){
  const tracker=api.guitarTranscriber(sr,()=>{},0,row=>{
    console.log([-1,0,0,0,...row].map(v=>v.toFixed(6)).join(' '));
    return 0;
  });
  tracker.push(x);
  tracker.flush();
}
