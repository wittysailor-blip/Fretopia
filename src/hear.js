/* ================= Hear: the PlayChord processing engine inside Fretopia =================
   Every microphone block (browser AudioWorklet or the Android engine) goes to a Web Worker running
   PCEngineModule (engine.js). The worker returns one compact note view per 1024-sample hop, stamped with the
   time of the frame's centre and end on the AudioContext clock. Fretopia's own recognition (Part 3) reads it:
   chords and notes are judged against the per-note salience and the adaptive noise floor.
   Without Worker support the same engine runs on the page.                                                 */
/* Fretopia's reading of one engine frame (Part 3): note levels above the adaptive floor (1.2 ×), the root's 5th
   harmonic removed (it lands on the major third and turns minor chords major), the top down-weighted, and on guitar
   nothing below drop-D. Tuned on 2,000 real guitar strums (4 guitars, quiet and noisy rooms); removing octave and
   twelfth "ghosts" helped on sampled audio but hurt on real guitars, so it isn't done. */
function noteView(n0,fl,m0,guitar){const D=n0.length,lev=new Float32Array(D),lo=guitar?38:0;let mx=0;
  for(let j=0;j<D;j++){if(m0+j<lo)continue;const x=n0[j]-1.2*fl[j];lev[j]=x>0?x:0;}
  /* a string's 3rd and 5th harmonics land on other notes (A's on E, D's on F#): take a share of them back out. Tuned on real strums */
  {const b=lev.slice();for(let j=19;j<D;j++)lev[j]=Math.max(0,lev[j]-.2*b[j-19]-(j>=28?.7*b[j-28]:0));}
  for(let j=0;j<D;j++){if(m0+j>76)lev[j]*=.5;if(lev[j]>mx)mx=lev[j];}
  const c=new Float32Array(12),pe=new Float32Array(12),act=new Float32Array(D);let bass=null;
  if(mx>0)for(let j=0;j<D;j++){const a=lev[j]/mx;act[j]=a;pe[(m0+j)%12]+=a;if(a<.12)continue;c[(m0+j)%12]+=Math.sqrt(a);if(bass==null&&a>.3)bass=m0+j;}
  return{lev,max:mx,c,pe,act,bass};}
const PROFILE_OF={guitar:'guitar',sitar:'chromatic',harmonium:'keys',tabla:'chromatic',bansuri:'chromatic',vocals:'voice'};
/* resampler to the engine's 44.1 kHz, shared by the worker and the inline fallback: a 33-tap Hamming-windowed sinc,
   polyphase (the tuner's own design; the cutoff sits at the lower of the two Nyquists), so a 48 kHz input folds no
   energy above 22 kHz back into the band. v46: it was two-point linear interpolation, which let faint aliases of high
   partials into the chord analysis. Returns [samples, time of the first one]; disc drops the history (samples lost) */
function Resampler(sr){sr=Math.round(sr);if(sr===44100)return(x,t0)=>[x,t0];
  const gcd=(a,b)=>b?gcd(b,a%b):a,g=gcd(44100,sr),P=44100/g,Q=sr/g,r=Math.min(1,P/Q),T=33,C=new Float32Array(P*T);
  for(let p=0;p<P;p++){let s=0;for(let j=0;j<T;j++){const u=r*(j+p/P-16),sc=Math.abs(u)<1e-9?1:Math.sin(Math.PI*u)/(Math.PI*u),v=r*sc*(.54-.46*Math.cos(2*Math.PI*j/32));C[p*T+j]=v;s+=v;}
    for(let j=0;j<T;j++)C[p*T+j]/=s;}
  const H=new Float32Array(64);let hw=0,n=-1,m=0;   // H: the last 33 inputs (H[(hw-1-j)&63] = input n-j); m: next output
  return(x,t0,disc)=>{if(disc){H.fill(0);n=-1;m=0;}const out=[],base=n+1;let tFirst=null;
    for(let i=0;i<x.length;i++){H[hw]=x[i];hw=(hw+1)&63;n++;
      for(;;){const pos=Math.floor(Q*m/P);if(pos>n)break;
        if(pos===n){const p=(Q*m)%P;let a=0;for(let j=0;j<T;j++)a+=C[p*T+j]*H[(hw-1-j)&63];if(tFirst==null)tFirst=t0+(Q*m/P-16-base)/sr;out.push(a);}m++;}}
    if(m>1e9){m-=P*1e6;n-=Q*1e6;}
    return[Float32Array.from(out),tFirst==null?t0:tFirst];};}
const Hear={worker:null,inline:null,gen:0,sent:0,frames:[],last:null,sr:44100,profile:'guitar',ok:false,res:null,
  /* the worker: engine + a linear resampler to 44.1 kHz for contexts that run at another rate (Part 1's job on Android) */
  glue(){return `const PCE=(${PCEngineModule.toString()})();let E=null,pos=0,gen=0,rs=null;const RS=(${Resampler.toString()});
    const createFit=(${GuitarFit.toString()});let fit=null;
    function view(fr){const D=fr.D,fl=new Float32Array(D);for(let j=0;j<D;j++){let m=0;for(let k=0;k<7;k++)m=Math.max(m,fr.noiseFloor[7*j+k]);fl[j]=m;}
      const v={seq:fr.frameSequence,gen:fr.generation,quality:fr.timingQuality,revision:fr.anchorRevision,tC:fr.timeCenterNs/1e9,tE:fr.timeEndExclusiveNs/1e9,m0:fr.midiMin,peaks:fr.peaks,n0:fr.note[0],n1:fr.note[1],fl,flux:fr.fluxScaled,nl:fr.normalizedLoudness,rms:fr.rawMicRms,
        up:fr.maxWindowDiff1[0],disc:fr.discontinuityBefore};const send=[v.n0.buffer,v.n1.buffer,v.fl.buffer,v.up.buffer];if(v.peaks)send.push(v.peaks.buffer);postMessage(v,send);}
    onmessage=e=>{const m=e.data;if(m.t==='start'){E=new PCE.Engine({profile:m.profile,onFrame:view});gen=m.gen;pos=0;rs=RS(m.sr);return;}
      if(m.t==='voicing'&&m.gen===gen){
        if(!fit)fit=createFit(PCE,RS);
        postMessage({t:m.t,gen,epoch:m.epoch,id:m.id,fit:fit(m)});return;
      }
      if(m.t==='block'&&E&&m.gen===gen){const[x,t0]=rs(m.x,m.t0,m.disc);
        if(!x.length)return;const first=pos;pos+=x.length;E.onBlock({samples:x,firstOutputFrame:first,generation:gen,firstFrameTimeNs:Math.round(t0*1e9),timingQuality:m.quality,anchorRevision:m.revision,discontinuityBefore:!!m.disc});}};`;},
  start(sr,inst){this.stop();this.gen++;this.sr=sr;this.profile=PROFILE_OF[inst]||'guitar';this.frames=[];this.last=null;this.ok=true;
    const msg={t:'start',profile:this.profile,gen:this.gen,sr};
    try{if(!this.url)this.url=URL.createObjectURL(new Blob([this.glue()],{type:'text/javascript'}));this.worker=new Worker(this.url);this.worker.onmessage=e=>this.onView(e.data);this.worker.onerror=()=>{if(this.ok&&msg.gen===this.gen)this.fallback(msg);};this.worker.postMessage(msg);}
    catch(e){this.fallback(msg);}},
  fallback(msg){try{this.worker&&this.worker.terminate();}catch(e){}this.worker=null;const PCE=PCEngineModule();const self=this;
    this.inline={E:new PCE.Engine({profile:msg.profile,onFrame:fr=>{const D=fr.D,fl=new Float32Array(D);for(let j=0;j<D;j++){let m=0;for(let k=0;k<7;k++)m=Math.max(m,fr.noiseFloor[7*j+k]);fl[j]=m;}
      self.onView({seq:fr.frameSequence,gen:fr.generation,quality:fr.timingQuality,revision:fr.anchorRevision,tC:fr.timeCenterNs/1e9,tE:fr.timeEndExclusiveNs/1e9,m0:fr.midiMin,peaks:fr.peaks,n0:fr.note[0],n1:fr.note[1],fl,flux:fr.fluxScaled,nl:fr.normalizedLoudness,rms:fr.rawMicRms,up:fr.maxWindowDiff1[0],disc:fr.discontinuityBefore});}}),pos:0,gen:msg.gen,rs:Resampler(msg.sr)};},
  stop(){try{this.worker&&this.worker.terminate();}catch(e){}this.worker=null;this.inline=null;this.ok=false;this.frames=[];this.last=null;},
  /* one block: samples x at the capture rate, t0 = AudioContext time of its first sample, disc = a gap before it */
  push(x,t0,disc){if(!this.ok)return;const quality=Ear.hardwareTiming?1:0,revision=Ear.captureRevision||0;if(this.worker){const c=new Float32Array(x);this.worker.postMessage({t:'block',gen:this.gen,x:c,t0,disc,quality,revision,sr:this.sr},[c.buffer]);}
    else if(this.inline){const I=this.inline,[y,t]=I.rs(x,t0,disc);if(!y.length)return;x=y;t0=t;const first=I.pos;I.pos+=x.length;I.E.onBlock({samples:x,firstOutputFrame:first,generation:I.gen,firstFrameTimeNs:Math.round(t0*1e9),timingQuality:quality,anchorRevision:revision,discontinuityBefore:!!disc});}},
  /* Part 3, Fretopia's side: chroma and note levels from one view */
  /* note levels above the adaptive floor (1.2 ×). Tuned on 2,000 real guitar strums (4 guitars, quiet and noisy rooms):
     only the root's 5th harmonic is removed (it lands on the major third and turns minor chords major); removing
     octave and twelfth "ghosts" helped on sampled audio but hurt on real guitars. On guitar nothing below drop-D counts. */
  fitInline(job){
    if(!this.fit)this.fit=GuitarFit(PCEngineModule(),Resampler);
    return this.fit(job);
  },
  onView(v){if(!this.ok||v.gen!==this.gen)return;
    if(v.t==='voicing'){
      const stream=Ear.attacks;
      if(stream&&stream.epoch===v.epoch){
        const a=stream.list.find(a=>a.id===v.id);
        if(a)a.fit=v.fit;
      }
      return;
    }
    if(Ear.captureRevision&&Ear.endT-v.tE>.2)return;
    const R=noteView(v.n0,v.fl,v.m0,this.profile==='guitar'),lev=R.lev,mx=R.max,c=R.c,pe=R.pe,act=R.act,bass=R.bass;
    const at=v.tC-Ear.lat,history=Ear.pitchHistory||[];let p=null;
    for(let i=history.length-1;i>=0;i--)if(Math.abs(history[i].t-at)<.035){p=history[i];break;}
    let mono=!!(p&&p.f&&p.clar>.98);
    if(mono&&Ear.filter?.filtered&&v.peaks){
      const bin=Math.round(69+12*Math.log2(p.f/440))-v.m0;
      if(bin>=0&&bin<v.peaks.length&&v.peaks[bin]<.08)mono=false;
    }
    v.lev=lev;v.max=mx;v.chroma={c,pe,bass,act,rms:v.rms,peaks:v.peaks,m0:v.m0,t:at,tE:v.tE,max:mx,mono};this.last=v;this.frames.push(v);if(this.frames.length>64)this.frames.shift();
    if(Ear.want.chroma)Ear.chroma=mx>0?v.chroma:null;},
  /* views that completed since the caller last asked */
  take(){const f=this.frames;this.frames=[];return Ear.captureRevision?f.filter(v=>Ear.endT-v.tE<=.2):f;},
  /* how clearly MIDI note m sounds in a view, 0..1 relative to the loudest note */
  level(v,m){if(!v||!v.max)return 0;const j=m-v.m0;return j>=0&&j<v.lev.length?v.lev[j]/v.max:0;}};
