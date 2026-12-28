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
// At a midpoint pluck, the new fundamental can arrive while the former
// string still dominates the total level. Keep both tails in the input.
for(const rate of [44100,48000])for(const first of [1,2])for(const gain of [1,.25]){
  const onset=Math.round(rate*.5),step=Math.round(rate*1.1),block=rate/100;
  const x=new Float32Array(onset+2*step),T=TunerSpec.create({rate});
  for(let i=0;i<2;i++){
    const f=440*2**((MIDI[first+i]-69)/12);
    const y=PM.string(f,{SR:rate,beta:.5,dur:2.2,seed:1}).subarray(Math.round(.4*rate));
    const start=onset+i*step;
    for(let j=0;j<x.length-start;j++)x[start+j]+=y[j]*(i===0?1:gain);
  }
  const shown=[[],[]];
  for(let j=0;j+block<=x.length;j+=block){
    if(!T.push(x.subarray(j,j+block),(j+block)/rate)||j<onset)continue;
    const i=Math.floor((j-onset)/step),age=(j-onset-i*step)/rate;
    if(age>=.2&&T.str.hz!=null)shown[i].push(T.str.det);
  }
  const ok=shown.every((a,i)=>a.length>=8&&a.every(s=>s===first+i));
  if(ok)pass++;else{fail++;console.log('FAIL',rate,NM[first]+' to '+NM[first+1],gain,shown);}
}
// Only one string is played. A steady low tone already present in
// the room can win the salience vote or veto the pluck as a harmonic.
for(const rate of [44100,48000])for(const [s,bg,beta,fc] of [
  [2,110,.5,240],[2,100,1/3,180],[3,146.83,1/3,240],[3,130,.2,240],[3,100,.5,75]
]){
  const f=440*2**((MIDI[s]-69)/12),block=rate/100;
  const pluck=PM.string(f,{SR:rate,dur:1.6,beta,pk:-37});
  const room=new Float32Array(rate+pluck.length);
  room.set(PM.phone(pluck,{SR:rate,hum:-65,fc,nsOn:false}),rate);
  for(let j=0;j<room.length;j++){
    const a=2*Math.PI*bg*j/rate;
    room[j]+=10**(-32/20)*(Math.sin(a)+.2*Math.sin(2*a)+.03*Math.sin(3*a));
  }
  const x=PM.pcm16(room),T=TunerSpec.create({rate}),shown=[];
  for(let j=0;j+block<=x.length;j+=block){
    const t=(j+block)/rate;
    if(t>2.75)break;
    if(T.push(x.subarray(j,j+block),t)&&t>1.8&&T.str.hz!=null)shown.push(T.str);
  }
  const ok=shown.length>=8&&shown.every(v=>v.det===s&&Math.abs(1200*Math.log2(v.hz/f))<30);
  if(ok)pass++;else{fail++;console.log('FAIL',rate,NM[s],bg,shown.map(v=>[v.det,v.hz]));}
}
// A brief fluctuation in loud mains hum must not start a new
// detection halfway through a very soft G. Silence is safer than D.
{
  const rate=48000,T=TunerSpec.create({rate});
  const y=PM.string(440*2**(-14/12),{SR:rate,dur:1.35,beta:.5,bodyDb:12,pk:-45});
  const x=PM.pcm16(PM.phone(y,{SR:rate,hum:-36,fc:260,nsOn:false}));
  let wrong=0;
  for(let j=0;j+480<=x.length;j+=480){
    const t=(j+480)/rate;
    if(t>1.75)break;
    if(T.push(x.subarray(j,j+480),t)&&t>.62&&T.str.hz!=null&&T.str.det!==3)wrong++;
  }
  if(!wrong)pass++;else{fail++;console.log('FAIL soft G under hum',wrong);}
}
// A steady reference with overtones is still a valid note on its own.
for(const s of [0,1,2,3,4,5]){
  const rate=48000,f=440*2**((MIDI[s]-69)/12),T=TunerSpec.create({rate});
  const x=new Float32Array(rate*2);
  for(let j=rate/2;j<x.length;j++)for(let h=1;h<=8;h++)x[j]+=.05*Math.sin(2*Math.PI*j*h*f/rate)/h;
  for(let i=0;i<x.length;i+=480)T.push(x.subarray(i,i+480),(i+480)/rate);
  if(T.str.live&&T.str.det===s)pass++;else{fail++;console.log('FAIL steady',NM[s],T.str.det);}
}
console.log(`${pass} passed, ${fail} failed`);process.exit(fail?1:0);
