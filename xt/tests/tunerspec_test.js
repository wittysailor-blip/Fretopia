// Unit checks for src/tunerspec.js (the v43 tuner engine), run with: node tests/tunerspec_test.js
const fs=require('fs'),path=require('path');
eval(fs.readFileSync(path.join(__dirname,'..','src','tunerspec.js'),'utf8').replace(/^const TunerSpec=/m,'global.TunerSpec='));
let pass=0,fail=0;const check=(ok,msg)=>{if(ok)pass++;else{fail++;console.log('FAIL',msg);}};
const cents=(a,b)=>1200*Math.log2(a/b);
// a plucked-string-like tone: partials 1..12 with stiffness, decaying, through a phone-like 150 Hz low cut, plus hiss
function pluck(f0,{rate=48000,dur=2.5,db=-30,B=1e-4,seed=1}={}){let s=seed;const rnd=()=>(s=(s*16807)%2147483647)/2147483647;const n=Math.floor(dur*rate),x=new Float32Array(n);
  for(let k=1;k<=12;k++){const fk=k*f0*Math.sqrt(1+B*k*k);const a=1/k*(fk<150?Math.pow(fk/150,4):1),tau=2/(1+.2*k),ph=rnd()*6.28;
    for(let i=0;i<n;i++){const t=i/rate;x[i]+=a*Math.exp(-t/tau)*Math.min(1,t/.003)*Math.sin(2*Math.PI*fk*t+ph);}}
  let m=0;for(let i=0;i<rate/5;i++)m+=x[i]*x[i];const g=Math.pow(10,db/20)/Math.sqrt(m/(rate/5));for(let i=0;i<n;i++)x[i]=x[i]*g+(rnd()*2-1)*1e-4;
  const pad=new Float32Array(Math.floor(.3*rate)+n);pad.set(x,Math.floor(.3*rate));return pad;}
function run(x,o={}){const T=TunerSpec.create(o);const B=480,rate=o.rate||48000,out=[];for(let i=0;i+B<=x.length;i+=B){if(T.push(x.subarray(i,i+B),(i+B)/rate))out.push({...T.str});}return {T,out};}

// grid and resampler
{const T=TunerSpec.create({});check(T.grid.cnt===675,'675 candidates');check(Math.abs(T.grid.f[0]-36.708)<.01&&Math.abs(T.grid.f[674]-491.985)<.01,'grid 36.708–491.985 Hz');}
{const R=TunerSpec.resampler(48000),n=480000,x=new Float32Array(n);for(let i=0;i<n;i++)x[i]=Math.sin(2*Math.PI*1000*i/48000);const y=R.push(x);
  const z=[];for(let i=1;i<y.length;i++)if(y[i-1]<0&&y[i]>=0)z.push(i-1+(-y[i-1])/(y[i]-y[i-1]));const f=44100*(z.length-11)/(z[z.length-1]-z[10]);
  check(y.length===441000,'48 kHz → 44.1 kHz: 147 out per 160 in');check(Math.abs(cents(f,1000))<.05,`1 kHz stays 1 kHz (${f.toFixed(3)})`);}
// each string, in tune and 30 cents flat: right string, cents within 2
const MIDI=[40,45,50,55,59,64],TOL=[12,7,10,7,7,7];
for(let s=0;s<6;s++)for(const d of [0,-30]){const f0=440*Math.pow(2,(MIDI[s]-69)/12)*Math.pow(2,d/1200);const {out}=run(pluck(f0,{seed:s+3}));
  const live=out.filter(q=>q.live);const last=live[live.length-1];
  check(live.length>10&&live.every(q=>q.det===s),`string ${s} at ${d} cents is string ${s} (${[...new Set(live.map(q=>q.det))]})`);
  check(last&&Math.abs(last.cents-d)<2,`string ${s} at ${d} cents reads ${last&&last.cents.toFixed(1)}`);
  check(last&&last.tol===TOL[s],`string ${s} tolerance ${TOL[s]} cents`);
  if(d===0)check(out.some(q=>q.ok),`string ${s} in tune reaches success (16 in a row)`);else check(!out.some(q=>q.ok),`string ${s} 30 cents flat never succeeds`);}
// calibration: a 440-tuned A reads about -7.9 cents against A4 = 442
{const {out}=run(pluck(110,{seed:9}),{a4:442});const live=out.filter(q=>q.live),c=live[live.length-1].cents;check(Math.abs(c-cents(440,442))<2,`A4 = 442: a 440 A reads ${c.toFixed(1)} cents`);}
// silence and hiss: nothing
{const n=48000*3,x=new Float32Array(n);let s=5;for(let i=0;i<n;i++)x[i]=((s=(s*16807)%2147483647)/2147483647*2-1)*3e-3;const {out}=run(x);check(!out.some(q=>q.det!=null),'hiss: no string');}
// cost per analysis window (it runs 21.5 times a second)
{const T=TunerSpec.create({rate:44100}),x=new Float32Array(44100*4);for(let i=0;i<x.length;i++)x[i]=Math.sin(2*Math.PI*110*i/44100)*.1;const t0=process.hrtime.bigint();T.push(x,4);
  const ms=Number(process.hrtime.bigint()-t0)/1e6/Math.floor((x.length-4096)/2048+1);console.log(`about ${ms.toFixed(2)} ms per window, ${(ms*21.5/10).toFixed(1)}% of one core`);}
console.log(`${pass} passed, ${fail} failed`);process.exit(fail?1:0);
