// Extract per-string training examples with the browser feature code.
'use strict';
const {lab}=require('./lab_eval');
const {guitarSet,pitchTracks}=require('./pitch_samples');

const trainTracks=[...pitchTracks,...['BN2-131-B','Funk2-119-G','Jazz2-110-Bb','Rock3-148-C','SS1-68-E','SS2-88-F']];
const unseenTracks=['BN3-119-G','Funk3-98-A','Jazz3-137-Eb','Rock2-85-F','SS1-100-C#','BN2-166-Ab'];

function example(estimate,strings){
  if(!estimate)return null;
  const target=Array(6).fill(0);
  for(const [s,m] of strings){
    if(!Number.isInteger(s)||s<0||s>=6)throw Error('Invalid string annotation');
    const fret=m-lab.STANDARD_GUITAR[s];
    if(fret<0||fret>20||target[s])return null;
    target[s]=fret+1;
  }
  return {x:lab.tabRows(estimate),target};
}

if(require.main===module){
  const [audio,annotations]=process.argv.slice(2);
  for(const {rd,evidence,strings} of guitarSet(audio,annotations,'dev',trainTracks)){
    const row=example(lab.learnedPitch(rd,evidence),strings);
    if(row)console.log(JSON.stringify(row));
  }
}
module.exports={unseenTracks,trainTracks,example};
