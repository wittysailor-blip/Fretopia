// Load the same learned models for standalone inline Player fixtures.
const fs=require('node:fs'),path=require('node:path');
module.exports=['strum','pitchweights','pitch','temporal','tabweights','tablature','fingering',
  'transcriptionweights','onsetweights','onset','guitarspeech','speechweights',
  'reviewweights','overlapweights','contextweights','attackweights','bandweights',
  'normalizedweights','sustainweights','notereview','transcription','liveguitar','chordcheck']
  .map(name=>fs.readFileSync(path.join(__dirname,'../src',name+'.js'),'utf8')).join('\n');
