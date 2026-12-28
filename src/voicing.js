/* Evaluate one physical attack independently of the score. The same function
   runs in the analysis worker and the synchronous fallback. All FFT and
   least-squares workspaces are reused. Only the compact result leaves it. */
function GuitarFit(PCE,RS){
  const {W,J,F,FS,WINDOW}=PCE,N=47,K=1+Math.floor(5000*F/FS);
  const vec=n=>new Float64Array(n),fft=PCE.makeFFT(F);
  const re=vec(F),im=vec(F),mag=vec(K),b=vec(N),z=vec(N);
  const median4=(a,b,c,d)=>(a+b+c+d-Math.max(a,b,c,d)-Math.min(a,b,c,d))/2;
  function bank(cents){
    const D=[],gram=vec(N*N);
    for(let j=0;j<N;j++){
      const f=440*2**((38+j-69+cents/100)/12),column=vec(K);
      for(let h=1;h<=8;h++){
        const centre=f*h,weight=h**-1.2;
        const lo=Math.max(0,Math.floor((centre-55)*F/FS)),hi=Math.min(K-1,Math.ceil((centre+55)*F/FS));
        for(let k=lo;k<=hi;k++)column[k]+=weight*Math.exp(-.5*((k*FS/F-centre)/6.55)**2);
      }
      let power=0;for(const x of column)power+=x*x;
      const norm=Math.sqrt(power);
      for(let k=0;k<K;k++)column[k]/=norm;
      D.push(column);
      for(let i=0;i<=j;i++){
        let g=0;for(let k=0;k<K;k++)g+=column[k]*D[i][k];
        gram[i*N+j]=gram[j*N+i]=g;
      }
    }
    const columns=D.map(d=>{
      const bins=[],weights=[];
      for(let k=0;k<K;k++)if(d[k]>1e-14){bins.push(k);weights.push(d[k]);}
      return {bins,weights};
    });
    return {columns,gram};
  }
  const banks=[0,-20,20].map(bank);
  function spectrum(x,offset){
    for(let k=0;k<W;k++){re[k]=x[offset+k]*WINDOW[k];im[k]=0;}
    re.fill(0,W);im.fill(0,W);fft(re,im);
    for(let k=0;k<K;k++)mag[k]=(re[k]*re[k]+im[k]*im[k])/(F*F);
  }
  function solve({columns,gram}){
    for(let i=0;i<N;i++){
      const {bins,weights}=columns[i];
      let s=0;for(let k=0;k<bins.length;k++)s+=weights[k]*mag[bins[k]];
      b[i]=s;
    }
    z.fill(0);
    for(let iter=0;iter<100;iter++){
      for(let i=0;i<N;i++){
        const row=i*N;
        let g=-b[i];for(let j=0;j<N;j++)g+=gram[row+j]*z[j];
// Mild over-relaxation speeds up convergence for adjacent bass notes.
        z[i]=Math.max(0,z[i]-1.32*g/gram[row+i]);
      }
      let residual=0,quality=0;
      for(let i=0;i<N;i++){
        let g=-b[i];for(let j=0;j<N;j++)g+=gram[i*N+j]*z[j];
        residual=Math.max(residual,z[i]>0?Math.abs(g):-g);
        quality+=z[i]*(b[i]-g);
      }
      if(residual<1e-5)return Math.max(0,Math.min(1,quality));
    }
    return null;
  }
  let epoch=null;
  const noise=vec(K),room=Array.from({length:19},()=>vec(K)),column=vec(19);
  function calibrate(x){
    noise.fill(0);
    if(!x)return;
    for(let i=0;i<19;i++){spectrum(x,i*J);room[i].set(mag);}
    for(let k=0;k<K;k++){
      for(let j=0;j<19;j++)column[j]=room[j][k];
      noise[k]=column.sort()[9];
    }
  }
  // For an isolated native-rate excerpt the sinc filter has 16 samples of
  // delay. Input includes 16 context samples on each side of the excerpt.
  function convert(x,sr){
    if(!x||sr===FS)return x;
    const [y]=RS(sr)(x,0,false);
    return y.subarray(Math.round(32*FS/sr));
  }
  const fits=Array.from({length:4},()=>vec(N)),q=vec(4);
  // Look for independent upper partials when a candidate fundamental is
  // also an overtone of a lower string. Work from the cleaned spectrum.
  const peaks=Array.from({length:4},()=>vec(N)),upper=Array.from({length:4},()=>vec(N));
  function inspect(i){
    const direct=peaks[i],support=upper[i];
    direct.fill(0);support.fill(0);
    let max=1e-12;
    for(let k=1;k<K;k++)max=Math.max(max,mag[k]);
    for(let k=2;k<K-1;k++){
      const a=mag[k-1],b=mag[k],c=mag[k+1];
      if(b<=a||b<c)continue;
      const bin=k+.5*(c-a)/(2*b-a-c),m=69+12*Math.log2(bin*FS/(F*440)),pitch=Math.round(m);
      if(pitch>=38&&pitch<=84&&Math.abs(pitch-m)<.42)direct[pitch-38]=Math.max(direct[pitch-38],b/max);
    }
    for(let j=0;j<N;j++){
      const bin=440*2**((j+38-69)/12)*F/FS;
      if(8*bin>=K-1)continue;
      let strength=Infinity;
      for(const h of [3,7,8]){
        const k=Math.round(bin*h);
        const peak=Math.max(mag[k-1],mag[k],mag[k+1]);
        strength=Math.min(strength,peak*h**1.2/max);
      }
      support[j]=strength;
    }
  }
  return function fit(m){
    const x=convert(m.audio,m.sr);
    if(!x||x.length<W+3*J)return {error:'GAP'};
    if(epoch!==m.epoch){calibrate(convert(m.room,m.sr));epoch=m.epoch;}
    for(let i=0;i<4;i++){
      spectrum(x,i*J);
      let size=0;
      for(let k=0;k<K;k++){
        const power=Math.max(0,mag[k]-2*noise[k]);
        size+=power;mag[k]=Math.sqrt(power);
      }
      fits[i].fill(0);q[i]=0;
      inspect(i);
      if(size<1e-20)continue;
      const norm=Math.sqrt(size);for(let k=0;k<K;k++)mag[k]/=norm;
      for(const dictionary of banks){
        const score=solve(dictionary);
        if(score==null)return {error:'SOLVER'};
        if(score>q[i]){q[i]=score;fits[i].set(z);}
      }
    }
    const r=new Float32Array(N);
    let max=1e-10;
    for(let j=0;j<N;j++){
      r[j]=median4(fits[0][j],fits[1][j],fits[2][j],fits[3][j]);max=Math.max(max,r[j]);
    }
    for(let j=0;j<N;j++)r[j]/=max;
    const late=new Float32Array(N),direct=new Float32Array(N),partial=new Float32Array(N);
    const tailMax=Math.max(1e-10,...fits[3]);
    for(let j=0;j<N;j++){
      late[j]=fits[3][j]/tailMax;
      direct[j]=Math.max(peaks[2][j],peaks[3][j]);
      partial[j]=Math.min(upper[2][j],upper[3][j]);
    }
    return {r,quality:median4(...q),late,direct,partial};
  };
}
/* Keep the score independent of the spelling used on the highway. Slots
   are low to high. null omits a string, -1 explicitly mutes it. */
const STANDARD_GUITAR=[40,45,50,55,59,64];
function guitarShape(shape,tuning=STANDARD_GUITAR,capo=0,mode='CHORD'){
  const six=x=>Array.isArray(x)&&x.length===6;
  if(!six(shape)||!six(tuning)||!Number.isInteger(capo)||capo<0||capo>12)return null;
  const slots=[],midis=[];
  for(let i=0;i<6;i++){
    const base=tuning[i],f=shape[i];
    if(!Number.isInteger(base)||base<0||base>127)return null;
    if(f===null||f===-1){slots.push(f===null?'OMIT':'MUTE');continue;}
    if(!Number.isInteger(f)||f<0||f+capo>24)return null;
    const m=base+capo+f;
    slots.push(m);midis.push(m);
  }
  return guitarSet(midis,slots,mode);
}
function guitarSet(ms,slots=[],mode='EXACT'){
  if(!Array.isArray(ms)||!ms.length||ms.length>6||ms.some(m=>!Number.isInteger(m)||m<38||m>84))return null;
  return {notes:[...new Set(ms)].sort((a,b)=>a-b),slots,mode};
}
function guitarChordPlans(n){
  if(typeof n==='string')n={chord:n};
  const tuning=n.tuningMidi||STANDARD_GUITAR,capo=n.capo??0,mode=n.grading==='EXACT'?'EXACT':'CHORD';
  const shape=n.shape||CHORD_SHAPES[n.chord];
  let main=guitarShape(shape,tuning,capo,mode);
  if(!shape&&n.midis)main=guitarSet(n.midis,[],mode);
  if(!main)return [];
  // In a chord-symbol chart the diagram suggests a way to play the
  // chord. Explicit voicings and alternate shapes retain their rules.
  if(n.grading==='SYMBOL'&&!n.alternatives&&new Set(main.notes.map(m=>m%12)).size===3)main.mode='SYMBOL';
  if(n.stringMidis&&(!Array.isArray(n.stringMidis)||n.stringMidis.length!==6||n.stringMidis.some((m,i)=>m!==(Number.isInteger(main.slots[i])?main.slots[i]:null))))return [];
  if(n.midis&&guitarSet(n.midis)?.notes.join()!==main.notes.join())return [];
// Both standard Cadd9 shapes occur in the existing lesson material.
  const variants=n.alternatives??(n.chord==='Cadd9'&&shape?.join()==='-1,3,2,0,3,0'&&mode==='CHORD'?[[-1,3,2,0,3,3]]:[]);
  if(!Array.isArray(variants))return [];
  const plans=[main];
  for(const alt of variants){
    const plan=guitarShape(alt,tuning,capo,n.alternatives==null?'EXACT':mode);
    if(!plan)return [];
    if(!plans.some(x=>x.notes.join()===plan.notes.join()))plans.push(plan);
  }
  return plans;
}
// Rounding at the boundary, including negative count-in times, must be
// symmetric. AudioContext seconds are converted once on entry.
function evenRound(x){
  const i=Math.floor(x),r=x-i;
  return r<.5||r===.5&&i%2===0?i:i+1;
}
class GuitarClock {
  constructor(t,beat,bpm,speed){
    this.segments=[{at:evenRound(t*1e9),song:evenRound(beat*60e9/bpm),speed}];
  }
  static at(segments,t){
    const ns=evenRound(t*1e9);
    let i=segments.length-1;
    while(i&&ns<segments[i].at)i--;
    const s=segments[i];
    return s.song+evenRound((ns-s.at)*s.speed);
  }
  // Follow an external song clock (a YouTube player) without restarting the ledger: a new segment
  // starts at the reported position. Only recent segments matter for attack times.
  rebase(t,beat,bpm){
    const at=evenRound(t*1e9),last=this.segments[this.segments.length-1];
    if(at<=last.at)return false;
    this.segments.push({at,song:evenRound(beat*60e9/bpm),speed:last.speed});
    if(this.segments.length>48)this.segments.splice(0,this.segments.length-48);
    return true;
  }
  change(t,speed){
    const at=evenRound(t*1e9),song=GuitarClock.at(this.segments,t);
    if(at===this.segments[this.segments.length-1].at)this.segments.pop();
    this.segments.push({at,song,speed});
  }
}
function guitarPoints(verdict,errorNs,windowNs,wait){
  const classes=ms=>new Set(ms.map(m=>m%12)).size;
  const coverage=!verdict?1:verdict.symbol?classes(verdict.matched)/classes(verdict.notes):
    verdict.matched.length/verdict.notes.length;
  if(wait)return evenRound(100*coverage);
  const error=Math.abs(errorNs);
  if(error>windowNs)return 0;
  const timing=windowNs===0?1:1-error/windowNs;
  return evenRound(75*coverage+25*timing);
}
function guitarEvents(notes,kind,bpm){
  const out=[];
  for(const n of [...notes].sort((a,b)=>a.start-b.start)){
    if(n.toleranceMs!=null&&(!Number.isFinite(n.toleranceMs)||n.toleranceMs<0||
      !Number.isSafeInteger(evenRound(n.toleranceMs*1e6)))){
      n.invalid=true;
      if(n.plans)n.plans=[];
    }
    if(n.rest||n.plans){out.push(n);continue;}
    const prev=out[out.length-1];
    const same=prev&&!prev.rest&&prev.start===n.start;
    if(!Number.isFinite(n.start)||!Number.isFinite(n.beats)||n.beats<=0||!Number.isFinite(bpm)||bpm<=0)n.invalid=true;
    if(kind==='chords'){
      if(same){prev.plans=[];continue;}
      n.plans=n.invalid?[]:guitarChordPlans(n);out.push(n);continue;
    }
    if(!same){
      n.cues=[{s:n.s,f:n.f,midi:n.midi,beats:n.beats}];
      out.push(n);
    }else{
      if(n.invalid||n.toleranceMs!=null&&prev.toleranceMs!=null&&n.toleranceMs!==prev.toleranceMs)prev.invalid=true;
      if(prev.toleranceMs==null&&n.toleranceMs!=null)prev.toleranceMs=n.toleranceMs;
      prev.cues.push(n);prev.beats=Math.max(prev.beats,n.beats);
    }
  }
  if(kind==='tab')for(const n of out){
    if(n.rest||n.plans)continue;
    const shape=Array(6).fill(null),ms=n.cues.map(c=>c.midi);
    let plan=null;
    if(n.cues.every(c=>c.s==null&&c.f==null))plan=guitarSet(ms);
    else{
      for(const c of n.cues){
        if(!Number.isInteger(c.s)||c.s<0||c.s>5||!Number.isInteger(c.f)||c.f<0||
          (shape[c.s]!=null&&shape[c.s]!==c.f)){n.invalid=true;break;}
        shape[c.s]=c.f;
      }
      plan=guitarShape(shape,n.tuningMidi,n.capo,'EXACT');
      if(plan&&n.cues.some(c=>plan.slots[c.s]!==c.midi))n.invalid=true;
    }
    n.plans=!plan||n.invalid?[]:[plan];
  }
  return out;
}

/* One set of measurements can be compared to several authorized shapes.
   The displayed chord name has no role in this comparison. */
function guitarHint(v){
  if(!v||v.status!=='RETRY')return 'Missed';
  const heard=v.recognition?.heard;
  if(heard&&v.recognition.sure&&chordParse(heard).pcs.some(pc=>!v.notes.some(m=>m%12===pc))){
    return 'Heard '+heard;
  }
  return {SINGLE:'Play the notes together',EXTRA:'Extra note',MISSING:'Missing note',OCTAVE:'Wrong octave'}[v.reason]||'Try again';
}
/* The median fit can miss the last string of a downstroke. Require
   independent spectral evidence before crediting a late arrival. */
function guitarStrengths(e){
  const {r,late,direct,partial}=e;
  if(!late||!direct||!partial)return r;
  const out=r.slice();
  for(let i=0;i<r.length;i++){
    if(late[i]>=.30&&direct[i]>=.20)out[i]=Math.max(out[i],late[i]);
    const adjacent=Math.max(r[i-1]||0,r[i+1]||0);
    if(direct[i]<.08&&late[i]<.30&&adjacent>=.48)out[i]=0;
    const lower=Math.max(r[i-12]||0,r[i-24]||0);
    if(lower<.30)continue;
    if(partial[i]>=.60&&direct[i]>=.12)out[i]=Math.max(.50,out[i]);
    else if(partial[i]<.50&&out[i]>=.48&&out[i]<.75&&out[i]<lower)out[i]-=.45*lower;
  }
  return out;
}
function guitarDecision(e,plans,{confirmed=[],partials=[]}={}){
  if(!plans?.length)return {status:'UNSCORABLE',reason:'TARGET'};
  if(!e||e.error)return {status:'UNSCORABLE',reason:e?.error||'GAP'};
  const {quality}=e;
  if(!Number.isFinite(quality)||quality<.55||e.r?.length!==47||!e.r.every(Number.isFinite))return {status:'UNSCORABLE',reason:'UNCLEAR'};
  const r=guitarStrengths(e);
  const heard=[],strong=[];
  for(let i=0;i<47;i++){
    if(partials.includes(38+i))continue;
    const verified=confirmed.includes(38+i);
    if(r[i]>=.30||verified)heard.push(38+i);
    if(r[i]>=.48||verified)strong.push(38+i);
  }
  function grade(p){
    const T=p.notes,matched=T.filter(m=>heard.includes(m)),missing=T.filter(m=>!heard.includes(m));
    const extra=strong.filter(m=>!T.includes(m));
    let reason=null;
    if(T.length===1&&missing.length&&strong.some(m=>(m-T[0])%12===0))reason='OCTAVE';
    else if(T.length>1&&strong.length<2)reason='SINGLE';
    else if(extra.length)reason='EXTRA';
    else if(p.mode==='EXACT'?missing.length:3*matched.length<2*T.length||missing.some(m=>!matched.some(t=>(m-t)%12===0)))reason='MISSING';
    let outside=0;
    for(let i=0;i<47;i++)if(!T.includes(38+i))outside=Math.max(outside,r[i]);
    const rank=T.reduce((s,m)=>s+r[m-38],0)/T.length-.5*outside;
    const hints=p.slots.map(m=>!Number.isInteger(m)?m:p.slots.indexOf(m)!==p.slots.lastIndexOf(m)?'SHARED_PITCH':matched.includes(m)?'SUPPORTED':'WEAK');
    return {status:reason?'RETRY':'PASS',reason,notes:T,heard,strong,matched,missing,extra,hints,quality,rank};
  }
  const unique=new Map(plans.map(p=>[p.notes.join(),p]));
  const all=[...unique.values()].map(grade).sort((a,b)=>b.rank-a.rank);
  const ok=all.filter(d=>d.status==='PASS');
  if(ok.length>=2&&ok[0].rank-ok[1].rank<.05)return {status:'UNSCORABLE',reason:'AMBIGUOUS'};
  return ok[0]||all[0];
}
