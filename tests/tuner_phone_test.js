// Phone-capture regressions for src/tunerspec.js, run with: node tests/tuner_phone_test.js
// Each case is a plucked open string through tests/phone_model.js (pluck point, beating, body resonance, steep low cut,
// noise, hum, noise suppression, PCM16 at 44.1 kHz in 1764-sample blocks, as the Android app reads it). Every one of
// them showed the wrong string in v44: a low E as D (its 2nd partial, E3), A or B; a D or G an octave up (read as e).
// Checked: every shown reading names the plucked string, and it is shown at all.
const fs=require('fs'),path=require('path');
eval(fs.readFileSync(path.join(__dirname,'..','src','tunerspec.js'),'utf8').replace(/^const TunerSpec=/m,'global.TunerSpec='));
const PM=require('./phone_model.js');
const SR=44100,BLK=1764,MIDI=[40,45,50,55,59,64],NM='EADGBe';
const CASES=[ // string, pluck point, body dB, low cut Hz, peak dBFS, noise seed — what v44 showed
  [0,1/4,0,180,-36,7],   // A
  [0,1/4,8,180,-36,7],   // D (+205 cents: E3)
  [0,1/4,0,250,-36,11],  // A
  [0,1/2,0,250,-46,11],  // G, soft
  [0,1/2,8,180,-36,7],   // B as the note fades
  [0,1/2,0,180,-36,11],  // G
  [0,1/3,0,250,-36,11],  // G
  [1,1/4,0,180,-36,11],  // D... (A's 4/3)
  [2,1/3,0,250,-36,7],   // e (D4)
  [2,1/2,0,250,-36,7],   // e
  [3,1/3,0,250,-36,7],   // e (G4)
  [3,1/2,0,180,-46,11],  // e
];
let pass=0,fail=0;
for(const [s,beta,bodyDb,fc,pk,ns] of CASES){
  const x=PM.pcm16(PM.phone(PM.string(440*Math.pow(2,(MIDI[s]-69)/12),{beta,pk,bodyDb,seed:1,SR}),{fc,noiseSeed:ns,SR}));
  const T=TunerSpec.create({rate:SR}),shown={};
  for(let i=0;i+BLK<=x.length;i+=BLK)if(T.push(x.subarray(i,i+BLK),(i+BLK)/SR)){const q=T.str;if(q.det!=null&&q.hz!=null)shown[NM[q.det]]=(shown[NM[q.det]]||0)+1;}
  const ok=Object.keys(shown).length===1&&shown[NM[s]]>0,label=`${NM[s]} pluck ${beta.toFixed(2)} body ${bodyDb} dB, cut ${fc} Hz, ${pk} dBFS`;
  if(ok)pass++;else{fail++;console.log('FAIL',label,JSON.stringify(shown));}}
console.log(`${pass} passed, ${fail} failed`);process.exit(fail?1:0);
