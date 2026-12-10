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
// v46: mains hum through a raw source (no noise suppression, as the app now captures). India's 50 Hz mains hums at
// 100 Hz, 35 cents from a G's sub-octave (98 Hz): v45 took a soft G with hum for the octave below and showed A.
for(const [cents,pk,beta,hum,ns] of [[40,-46,1/3,-56,7],[40,-46,1/3,-56,11],[40,-50,1/5,-56,11],[40,-46,1/5,-50,7]]){
  const x=PM.pcm16(PM.phone(PM.string(196*Math.pow(2,cents/1200),{beta,pk,seed:1,SR}),{fc:250,hum,noiseSeed:ns,nsOn:false,SR}));
  const T=TunerSpec.create({rate:SR}),shown={};
  for(let i=0;i+BLK<=x.length;i+=BLK)if(T.push(x.subarray(i,i+BLK),(i+BLK)/SR)){const q=T.str;if(q.det!=null&&q.hz!=null)shown[NM[q.det]]=(shown[NM[q.det]]||0)+1;}
  const ok=Object.keys(shown).length===1&&shown.G>0,label=`G +${cents} c at ${pk} dBFS with ${hum} dB hum, raw source`;
  if(ok)pass++;else{fail++;console.log('FAIL',label,JSON.stringify(shown));}}
// v46: samples lost between blocks (the Android bridge drops blocks when the page falls behind). With the gap flag no
// analysis window splices the audio before the gap onto the audio after it; spliced, the cents wander (rms over 6).
{let worst=0,wrong=0;
  for(let s=0;s<6;s++)for(const seed of [1,2,3]){const x=PM.pcm16(PM.string(440*Math.pow(2,(MIDI[s]-69)/12),{beta:.2,pk:-30,seed,SR}));
    const T=TunerSpec.create({rate:SR}),cs=[];let blk=0;
    for(let i=0;i+BLK<=x.length;i+=BLK){blk++;if(blk%9===0)continue;   // every 9th block lost
      if(T.push(x.subarray(i,i+BLK),(i+BLK)/SR,blk>9&&(blk-1)%9===0)){const q=T.str;if(q.det!=null&&q.hz!=null){if(q.det!==s)wrong++;if(q.live)cs.push(q.cents);}}}
    worst=Math.max(worst,cs.length?Math.sqrt(cs.reduce((a,c)=>a+c*c,0)/cs.length):99);}
  const ok=wrong===0&&worst<=6,label=`lost blocks (1 in 9) marked as gaps: right string, rms cents ${worst.toFixed(1)}`;
  if(ok)pass++;else{fail++;console.log('FAIL',label,'wrong',wrong);}}
console.log(`${pass} passed, ${fail} failed`);process.exit(fail?1:0);
