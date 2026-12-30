/* ================= listening engine =================
   Written for Fretopia from standard, published methods:
   - continuous capture through an AudioWorklet (ScriptProcessor fallback), so every hop is analysed with sample-accurate times
   - onsets: log-magnitude spectral flux with a max-filtered reference frame and adaptive peak picking
   - pitch: YIN difference function computed with FFT cross-correlation, parabolic refinement, cents
   - chords: semitone spectrum -> local whitening -> non-negative note activations against harmonic templates
     (multiplicative updates) -> chroma -> cosine match against chord templates
   - tabla: low-band vs mid-band energy right after each onset separates bayan, dayan and both
   - latency: measured automatically from the count-in clicks heard by the microphone                         */
function makeFFT(n){const lev=Math.round(Math.log2(n)),cs=new Float32Array(n/2),sn=new Float32Array(n/2),rev=new Uint32Array(n);
  for(let i=0;i<n/2;i++){cs[i]=Math.cos(2*Math.PI*i/n);sn[i]=Math.sin(2*Math.PI*i/n);}
  for(let i=0;i<n;i++){let r=0,x=i;for(let b=0;b<lev;b++){r=(r<<1)|(x&1);x>>=1;}rev[i]=r;}
  return function(re,im,inv){for(let i=0;i<n;i++){const j=rev[i];if(j>i){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t;}}
    for(let size=2;size<=n;size<<=1){const half=size>>1,step=n/size;for(let i=0;i<n;i+=size){for(let j=i,k=0;j<i+half;j++,k+=step){const c=cs[k],s=inv?sn[k]:-sn[k],l=j+half,tr=re[l]*c-im[l]*s,ti=re[l]*s+im[l]*c;re[l]=re[j]-tr;im[l]=im[j]-ti;re[j]+=tr;im[j]+=ti;}}}
    if(inv){for(let i=0;i<n;i++){re[i]/=n;im[i]/=n;}}};}
const hann=n=>{const w=new Float32Array(n);for(let i=0;i<n;i++)w[i]=.5-.5*Math.cos(2*Math.PI*i/(n-1));return w;};

/* chord vocabulary */
const CH_TYPES={'':[0,4,7],m:[0,3,7],'7':[0,4,7,10],maj7:[0,4,7,11],m7:[0,3,7,10],sus2:[0,2,7],sus4:[0,5,7],dim:[0,3,6],add9:[0,4,7,2]};
const PC_NAME=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'],PC_OF={C:0,'C#':1,Db:1,D:2,'D#':3,Eb:3,E:4,F:5,'F#':6,Gb:6,G:7,'G#':8,Ab:8,A:9,'A#':10,Bb:10,B:11};
function chordParse(name){if(name&&typeof name==='object')return Number.isInteger(name.root)&&Array.isArray(name.pcs)&&name.pcs.length>=3?name:null;
  const m=/^([A-G](?:#|♯|b|♭)?)(.*)$/.exec(name||'');if(!m)return null;const root=m[1].replace('♯','#').replace('♭','b'),ty=m[2];if(!(ty in CH_TYPES)||PC_OF[root]==null)return null;return{root:PC_OF[root],type:ty,pcs:CH_TYPES[ty].map(i=>(PC_OF[root]+i)%12)};}
function chordTemplate(c){const v=new Float32Array(12);c.pcs.forEach((p,i)=>v[p]=i===0?1:i===c.pcs.length-1&&c.pcs.length>3?.75:.9);return v;}
const CHORD_VOCAB=(()=>{const out=[];for(let r=0;r<12;r++)for(const t in CH_TYPES){const c={root:r,type:t,pcs:CH_TYPES[t].map(i=>(r+i)%12)};c.name=PC_NAME[r]+t;c.tpl=chordTemplate(c);out.push(c);}return out;})();
function cosSim(a,b){let d=0,na=0,nb=0;for(let i=0;i<12;i++){d+=a[i]*b[i];na+=a[i]*a[i];nb+=b[i]*b[i];}return na&&nb?d/Math.sqrt(na*nb):0;}
/* how well a chroma frame fits an expected chord, relative to every other chord */
function chordFit(chroma,name){const c=chordParse(name);if(!c||!chroma)return{ok:false,sim:0,best:null};const tpl=chordTemplate(c),sim=cosSim(chroma,tpl);let best=null,bs=-1;
  for(const v of CHORD_VOCAB){const s=cosSim(chroma,v.tpl)-(v.pcs.length>3?.02:0);if(s>bs){bs=s;best=v;}}
  /* the best match may be a richer chord that contains every note of the expected one (Cmaj7 for C): that counts */
  const sup=best&&best.root===c.root&&c.pcs.every(p=>best.pcs.includes(p))&&sim>.7;
  return{ok:sim>.62&&(sim>=bs-.06||sup),sim,best:best&&best.name};}
/* major or minor is decided by one note: the chord's own third must sound at least as strongly as the other third
   (pe: linear pitch-class energy). On real recordings this halved minor/major mix-ups. */
/* the strongest note outside the chord, against the chord's own notes. A strum with a note louder than the chord's own
   on average (open strings ringing, a wrong finger) is not that chord. On 2,000 real strums: wrong chords counted 2.7% → 2.1%,
   right chords 97.0% → 96.9%. A tighter 0.9 cut wrong ones further but missed more late strums. */
const OUTSIDER_MAX=1;
function outsiderRatio(c,name){const P=chordParse(name);if(!P)return 0;let inS=0;for(const p of P.pcs)inS+=c[p];const inM=inS/P.pcs.length;let o=0;for(let p=0;p<12;p++)if(!P.pcs.includes(p))o=Math.max(o,c[p]);return inM>0?o/inM:9;}
/* the third decides major or minor: weigh it over every reading in the note, louder readings (the strum, not its decay) counting more */
function thirdAcc(n,pe,name,dt,w){const c=chordParse(name);if(!c||!pe||!['','m','7','m7','maj7'].includes(c.type))return true;
  const k=dt*(w==null?1:w);n.M3=(n.M3||0)+pe[(c.root+4)%12]*k;n.m3=(n.m3||0)+pe[(c.root+3)%12]*k;const minor=c.type==='m'||c.type==='m7';return minor?n.m3>=n.M3:n.M3>=n.m3;}
function thirdOK(pe,name){const c=chordParse(name);if(!c||!pe)return true;if(!['','m','7','m7','maj7'].includes(c.type))return true;
  const M=pe[(c.root+4)%12],m=pe[(c.root+3)%12],minor=c.type==='m'||c.type==='m7';return minor?m>=M:M>=m;}
/* Use sounding MIDI pitches from the chart (including tuning and capo). The
   standalone checker and simple charts can also supply a standard shape. */
function chordPitches(n){
  if(typeof n==='string')n={chord:n};
  let ms=n.stringMidis??n.midis;
  if(ms==null){
    const sh=n.shape||(typeof CHORD_SHAPES!=='undefined'&&CHORD_SHAPES[n.chord]);
    if(!Array.isArray(sh)||sh.length!==6)return [];
    const open=[40,45,50,55,59,64];
    ms=sh.map((f,i)=>f==null||f<0?null:open[i]+f+(n.capo||0));
  }
  return Array.isArray(ms)?[...new Set(ms.filter(m=>m!=null))]:[];
}
/* Salience can explain a pitch through overtones alone. Also look for peaks
   at the chart pitches, especially the third, suspension and extensions.
   An omitted doubling is fine. A pitch an octave away cannot fill its slot. */
function voicingOK(ch,n,p){
  const ms=chordPitches(n),{act,peaks,m0}=ch;
  if(!act||!Number.isInteger(m0)||ms.length<3)return false;
  let matched=0,classes=0;
  for(const m of ms){
    const j=m-m0;
    if(!Number.isInteger(m)||j<0||j>=act.length)return false;
    if(peaks?peaks[j]>=.08:act[j]>=.12){matched++;classes|=1<<(m%12);}
  }
  // A named triad needs all three sounding tones, but not a fourth
  // string just because the suggested diagram doubles some pitches.
  if(!n.symbol&&matched*3<ms.length*2)return false;
  for(const pc of p.pcs){
    if(pc===(p.root+7)%12&&!ms.some(m=>m%12===pc))continue;
    if(!(classes&(1<<pc)))return false;
  }
  const outside=outsiderRatio(ch.c,p);
  if(outside<=OUTSIDER_MAX)return true;
  /* Harmonics can inflate an outside class. Override a marginal veto only
     with a complete voicing and a quiet background in the direct spectrum. */
  if(!peaks||matched!==ms.length||outside>1.15)return false;
  const direct=new Float32Array(12);
  for(let j=0;j<peaks.length;j++){const pc=(j+m0)%12;direct[pc]=Math.max(direct[pc],peaks[j]);}
  return outsiderRatio(direct,p)<=.5;
}
function chordFrameOK(ch,n,acc,dt,weight){const name=typeof n==='string'?n:n.target||n.snd||n.chord,fit=chordFit(ch&&ch.c,name);
  if(!ch||ch.mono||!fit.ok||!thirdOK(ch.pe,name))return false;
  const p=chordParse(name);if(!p||!voicingOK(ch,n,p))return false;
  return !acc||thirdAcc(acc,ch.pe,name,dt,weight);}

/* Cross-check the selected sounding pitches, including alternate shapes.
   The closest displayed chord is descriptive and never changes a grade. */
function guitarFrameOK(ch,verdict,acc){
  if(!ch||ch.mono||verdict?.status!=='PASS')return false;
  const midis=verdict.notes,pcs=[...new Set(midis.map(m=>m%12))];
  const type=CHORD_VOCAB.find(c=>c.pcs.length===pcs.length&&pcs.every(p=>c.pcs.includes(p)));
  if(type&&verdict.symbol){
    // Overtones can bias the template toward a same-root extension.
    // If it disagrees on the third, require an independent matching
    // name before checking the direct pitches.
    const best=chordParse(chordFit(ch.c,type).best);
    if(best?.root===type.root&&best.pcs.length>3&&(verdict.named||pcs.every(pc=>best.pcs.includes(pc)))){
      const direct=new Float32Array(12);
      for(let m=38,top=Math.max(...midis);m<=top;m++)direct[m%12]=Math.max(direct[m%12],ch.peaks[m-ch.m0]||0);
      if(chordFit(direct,type).sim>=.85&&chordFrameOK({...ch,c:direct},{midis,target:type,symbol:true},acc,1))return true;
    }
    // A broad cluster can tie several templates. The requested
    // tones must carry more energy than all other classes combined.
    if(!(ch.c.reduce((s,x,i)=>s+(pcs.includes(i)?1:-1)*x*x,0)>0))return false;
  }
  if(type)return chordFrameOK(ch,{midis,target:type,symbol:verdict.symbol},acc,1);
  const peaks=ch.peaks||ch.act;
  if(!peaks)return false;
  return verdict.matched.every(m=>peaks[m-ch.m0]>=(ch.peaks ? .08 : .12));
}

/* Keep quality flags before filtering. Polyphonic lessons also need a bounded
   in-memory ring to extract attack-aligned windows. Never persist the ring. */
class GuitarAttacks {
  constructor(rate,epoch,poly=false){
    this.rate=rate;this.epoch=epoch;
    this.flags=new Uint8Array(2*rate);
    if(poly){
      this.wave=new Float32Array(this.flags.length);
      this.room=new Float32Array(Math.ceil(22528*rate/44100)+34);
    }
    this.span=Math.round(7168*rate/44100);
    this.hold=this.span+Math.ceil(512*rate/44100);
    this.total=0;this.nextId=0;this.list=[];
    this.levels=new Float32Array(88);this.sorted=new Float32Array(88);
    this.samples=0;this.blocks=0;this.energy=0;this.floor=-90;this.quiet=0;
    this.boundary=Math.round(256*rate/44100);
  }
  raw(d,end){
    const flags=this.flags;
    let out=d;
    for(let i=0;i<d.length;i++){
      const x=d[i],bad=!Number.isFinite(x);
      flags[(this.total+i)%flags.length]=bad?2:Math.abs(x)>=.999?1:0;
      if(bad){if(out===d)out=d.slice();out[i]=0;}
      if(this.wave){
        const j=this.total+i;
        this.wave[j%flags.length]=out[i];
        if(this.room&&j<this.room.length){
          if(bad||flags[j])this.room=null;
          else this.room[j]=x;
        }
      }
    }
    this.total+=d.length;this.end=end;
    return out;
  }
  position(raw){return this.total+Math.round((raw-this.end)*this.rate);}
  evidence(a){
    if(!this.wave||this.epoch!==a.epoch)return {error:'GAP'};
    if(a.fit)return a.fit;
    /* The worker's fit should come back within a few tens of ms. If it hasn't after half a second (a browser where
       the worker's fit fails, or a busy one), fit the kept copy here instead; after three misses stop asking the
       worker. Without this every strum quietly had no fit, and the chord screen and play-along heard nothing. */
    if(a.fitting&&Hear.worker){
      if(!a.job||performance.now()-a.sentAt<500)return null;
      a.fitting=false;Hear.fitMisses=(Hear.fitMisses||0)+1;
      return a.fit=Hear.fitInline(a.job);
    }
    const pad=this.rate===44100?0:16,begin=a.start-pad;
    if(begin<Math.max(0,this.total-this.wave.length))return {error:'GAP'};
    const size=Math.ceil(7168*this.rate/44100)+2*pad+2;
    if(begin+size>this.total)return null;
    const audio=new Float32Array(size);
    let power=0;
    for(let i=0;i<size;i++){
      const x=audio[i]=this.wave[(begin+i)%this.wave.length];power+=x*x;
    }
    a.rms=Math.sqrt(power/size);
    const room=this.room&&a.start>=this.room.length?this.room:null;
    const job={t:'voicing',id:a.id,epoch:this.epoch,gen:Hear.gen,sr:this.rate,audio,room};
    if(Hear.worker&&!(Hear.fitMisses>=3)){
      a.job={...job,audio:audio.slice()};a.sentAt=performance.now();
      if(this.sent===Hear.worker)job.room=null;
      this.sent=Hear.worker;
      a.fitting=true;Hear.worker.postMessage(job,[audio.buffer]);
      return null;
    }
    return a.fit=Hear.fitInline(job);
  }
  quality(first){
    if(first<0||first<this.total-this.flags.length)return 'GAP';
    if(first+this.hold>this.total)return 'PENDING';
    let clips=0;
    for(let i=first;i<first+this.span;i++){
      const flag=this.flags[i%this.flags.length];
      if(flag===2)return 'INVALID';
      clips+=flag;
    }
    return clips*100>=this.span?'CLIPPED':'OK';
  }
  propose(raw,lat,source){
    const start=this.position(raw),last=this.list[this.list.length-1];
    if(start<0||last&&start-last.start<.1*this.rate)return;
    // A strum can trigger another rise as the pick reaches the
    // upper strings. Keep its first timestamp and one evidence window.
    if(last?.sweep&&!last.released&&start-last.start<last.sweep*this.rate&&
       (!last.quality||last.quality==='OK')&&!(last.fit?.quality<.55))return;
    if(last&&source==='flux'){
      if(start-last.start<this.span)return;
      // The nonlinear tail of an overloaded strum can look like another
      // onset as it falls below full scale. Require a new rise or a release.
      if(!last.released&&this.quality(last.start)!=='OK')return;
    }
    if(last){
      last.until=raw-lat;
      if(start-last.start<this.span)last.overlap=true;
    }
    this.list.push({id:++this.nextId,epoch:this.epoch,start,raw,t:raw-lat,source,until:Infinity});
    if(this.list.length>24)this.list.shift();
    this.quiet=0;
  }
  // Track 256/44100-second blocks across arbitrary capture packet boundaries.
  // Absolute boundaries avoid accumulating rounding error on 48 kHz devices.
  feed(d,end,lat){
    for(let i=0;i<d.length;i++){
      this.energy+=d[i]*d[i];
      if(++this.samples!==this.boundary)continue;
      const n=this.blocks++,left=Math.round(n*256*this.rate/44100);
      const db=10*Math.log10(this.energy/(this.samples-left)+1e-12);
      this.energy=0;this.boundary=Math.round((n+2)*256*this.rate/44100);
      const L=this.levels,S=this.sorted,raw=end-(d.length-i-1+this.samples-left)/this.rate;
      if(n>=8){
        if(n%8===0&&(!this.list.length||raw-this.list[this.list.length-1].raw>.6)){
          const count=Math.min(88,n);
          S.set(L.subarray(0,count));S.subarray(0,count).sort();
          this.floor=Math.max(-90,Math.min(-45,(S[(count-1)>>1]+S[count>>1])/2));
        }
        if(this.pending&&db>=this.pending.min)this.propose(this.pending.raw,lat,'rise');
        this.pending=null;
        for(let k=0;k<6;k++)S[k]=L[(n-1-k)%88];
        S.subarray(0,6).sort();
        const rise=db-(S[2]+S[3])/2,threshold=this.floor+8;
        const rearmed=!this.list.length||this.quiet>=3||rise>=8;
        if(rearmed&&db>=threshold&&rise>=5)this.pending={raw,min:threshold};
        this.quiet=db<this.floor+5?this.quiet+1:0;
        if(this.quiet>=3&&this.list.length)this.list[this.list.length-1].released=true;
      }
      L[n%88]=db;
    }
  }
}

const Ear={active:false,sr:48000,N:16384,ring:new Float32Array(16384),w:0,next:4096,hop:512,endT:0,endW:0,
  lat:(()=>{try{const v=parseFloat(localStorage.getItem('fretopia.lat'));return isFinite(v)?v:.03;}catch(e){return .03;}})(),
  want:{chroma:false,pitch:true,voice:null},onsets:[],vgl:[],vons:[],viv:[],pitch:null,pitchHistory:[],chroma:null,level:0,flux:[],fluxT:[],bands:[],hopN:0,lastOnset:-1,
  setup(){if(this.f2)return;this.f2=makeFFT(2048);this.f4=makeFFT(4096);this.f8=makeFFT(8192);this.h2=hann(2048);this.h8=hann(8192);
    this.re2=new Float32Array(2048);this.im2=new Float32Array(2048);this.re4=new Float32Array(4096);this.im4=new Float32Array(4096);this.ra=new Float32Array(4096);this.ia=new Float32Array(4096);
    this.re8=new Float32Array(8192);this.im8=new Float32Array(8192);this.prevL=new Float32Array(1025);this.L=new Float32Array(1025);this.buf=new Float32Array(8192);this.tpl=null;},
  async attach(stream){this.endFilter();this.setup();this.ring.fill(0);this.lastOnset=-1;this.rms=this.level=0;this.sr=ctx.sampleRate;this.w=0;this.next=4096;this.endW=0;this.flux=[];this.fluxT=[];this.bands=[];this.onsets=[];this.vons=[];this.viv=[];this.vgl=[];this.held=null;this.nfloor=0;this.tune=null;this.tuneF=null;this.tunerPitch=null;this.tuneRef=null;this.tFloor=0;this.tLv=null;this.tuneStr=null;this.tuneCents=null;this.tVotes=[];this.tFar=null;this.tQuietT=null;this.tPrev=null;this.tPluckRaw=null;this.tLock=null;this.tHist=[];this.tPend=null;this.tCandT=null;this.tsReset();this.pitch=null;this.pitchHistory=[];this.chroma=null;this.prevL.fill(0);this.hopN=0;
    this.src=ctx.createMediaStreamSource(stream);const sink=ctx.createGain();sink.gain.value=0;sink.connect(ctx.destination);this.sink=sink;
    try{if(!ctx.audioWorklet)throw 0;if(!Ear.mod){const code=`class F extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(256);this.n=0;}process(i){const x=i[0]&&i[0][0];if(x){for(let k=0;k<x.length;k++){this.b[this.n++]=x[k];if(this.n===256){this.port.postMessage({d:this.b,t:currentTime+(k+1)/sampleRate});this.b=new Float32Array(256);this.n=0;}}}return true;}}registerProcessor('fretopia-ear2',F);`;
        await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code],{type:'application/javascript'})));Ear.mod=true;}
      this.node=new AudioWorkletNode(ctx,'fretopia-ear2',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});this.node.port.onmessage=e=>this.push(e.data.d,e.data.t);}
    catch(e){this.node=ctx.createScriptProcessor(1024,1,1);this.node.onaudioprocess=e=>{this.push(new Float32Array(e.inputBuffer.getChannelData(0)),ctx.currentTime);};}
    this.src.connect(this.node);this.node.connect(sink);this.active=true;Hear.start(this.sr,S.inst);},
  detach(){if(typeof Practice!=='undefined')Practice.stop();this.endFilter();this.tabPitchMinRms=null;Hear.stop();try{this.src&&this.src.disconnect();this.node&&this.node.disconnect();this.sink&&this.sink.disconnect();}catch(e){}if(this.node&&this.node.port)this.node.port.onmessage=null;this.node=this.src=null;this.active=false;},
  timeOf(i){return this.endT-(this.endW-i)/this.sr;},
  resetAttacks(){
    if(this.attacks){
      this.pitchHistory=[];this.vons=[];this.vgl=[];this.viv=[];this.onsets=[];
      this.flux=[];this.fluxT=[];this.bands=[];this.lastOnset=-1;
    }
    this.attacks=this.glideAttack=null;this.attackEpoch=(this.attackEpoch||0)+1;
  },
  endFilter(){if(this.filter)this.filter.close();this.filter=null;this.learnRoom=null;this.resetAttacks();},
  configureFilter(mode,node=null){
    this.endFilter();
    if(!mode||!this.active||typeof GuitarInput==='undefined')return;
    const ref=mode==='speaker'?SpeakerReference.open(node,this.sr):null;
    if(mode==='speaker'&&!ref)return;
    this.filter=new GuitarInput(this.sr,ref);
    this.learnRoom=(end,duration)=>{
      if(mode==='checker')return this.lastOnset<0||end-this.lastOnset>.55;
      if(mode!=='room'||Player.t>=-.25)return null;
      const t=end-this.lat;
      return !Player.clicks.some(c=>t>=c-.02&&t-duration<c+.15);
    };
  },
  push(d,t,disc){
    if(!this.active)return;
    if(this.tap)this.tap(d,t,disc);
    if(!this.want.tuner&&this.want.voice&&typeof Practice!=='undefined'&&Practice.offer(Player,d,t,disc))return;
    if(!this.want.tuner&&this.want.voice&&this.voiceOn()){
      if(disc||this.attacks?.rate!==this.sr){
        this.resetAttacks();this.attacks=new GuitarAttacks(this.sr,this.attackEpoch,this.want.voice==='chords'||(typeof Player!=='undefined'&&Player.hasPoly));
      }
      const stream=this.attacks;
      d=stream.raw(d,t);
      if(this.want.lesson||(typeof Player!=='undefined'&&Player.running&&Player.guitarMic?.()&&!Player.previewReason())){
        if(stream.live==null)stream.live=new LiveGuitar(this.sr,stream.total-d.length);
        stream.live.push(d);
      }else stream.live=null;
    }
    if(this.filter&&!this.want.tuner){this.filter.push(d,t,disc,this,this.learnRoom);return;}
    this.feed(d,t,disc);
  },
  feed(d,t,disc){const lean=this.want.lean&&this.want.tuner&&this.tunerEngine==='spec';
    if(this.attacks&&!this.want.tuner)this.attacks.feed(d,t,this.lat);
    if(!lean)Hear.push(d,t-d.length/this.sr,disc);if(this.want.tuner&&this.tunerEngine==='spec')this.tsFeed(d,t,disc);const N=this.N;for(let k=0;k<d.length;k++)this.ring[(this.w+k)%N]=d[k];this.w+=d.length;this.endT=t;this.endW=this.w;
    if(lean){let e=0;for(let k=0;k<d.length;k++)e+=d[k]*d[k];const rms=Math.sqrt(e/Math.max(1,d.length));this.rms=rms;this.level=this.level*.7+rms*.3;this.next=this.w+this.hop;return;}
    let guard=0;while(this.next<=this.w&&guard++<16){this.analyse(this.next);this.next+=this.hop;}if(this.next<=this.w)this.next=this.w;},
  copy(end,n,out){const N=this.N;for(let k=0;k<n;k++)out[k]=this.ring[(end-n+k+N*4)%N];return out;},
  analyse(end){const sr=this.sr,b=this.copy(end,2048,this.buf);let rms=0;for(let k=1024;k<2048;k++)rms+=b[k]*b[k];rms=Math.sqrt(rms/1024);this.level=this.level*.7+rms*.3;this.rms=rms;
    /* the room's noise floor, followed all the time: falls at once to a quieter hop, creeps up 0.4 dB a second */
    this.nfloor=this.nfloor?Math.max(1e-4,Math.min(rms,this.nfloor*1.0005)):Math.max(1e-4,rms);
    /* spectral flux on a 2048 Hann frame */
    const re=this.re2,im=this.im2;for(let k=0;k<2048;k++){re[k]=b[k]*this.h2[k];im[k]=0;}this.f2(re,im,false);
    const L=this.L,P=this.prevL,kmax=Math.min(1024,Math.round(8000/sr*2048)),f0=Math.round(100/sr*2048),f1=Math.round(5000/sr*2048);let fl=0,lo=0,hi=0,gl=0,ga=0;
    for(let k=1;k<=kmax;k++){const mag=Math.hypot(re[k],im[k]),f=k*sr/2048;L[k]=Math.log1p(60*mag);const ref=Math.max(P[k-1]||0,P[k],P[k+1]||0),dv=L[k]-ref;if(dv>0)fl+=dv;const p=mag*mag;if(f>=45&&f<190)lo+=p;else if(f>=240&&f<2600)hi+=p;if(k>=f0&&k<=f1){gl+=Math.log(p+1e-12);ga+=p;}}const nb=f1-f0+1,flat=ga>0?Math.exp(gl/nb)/(ga/nb):1;
    this.prevL.set(L);const tc=this.timeOf(end-1024);this.flux.push(fl);this.fluxT.push(tc);this.bands.push([lo,hi,rms,flat]);if(this.flux.length>64){this.flux.shift();this.fluxT.shift();this.bands.shift();}
    this.voiceHop(rms);this.pick();
    /* pitch every other hop: for single notes and the tuner, and on guitar for the voice check (talking vs playing).
       Only tabla play-along, which needs neither, skips it */
    this.hopN++;if(this.hopN%2===0&&this.want.tuner&&this.tunerEngine!=='spec')this.tunerAt(end);if(this.hopN%2===0&&(this.want.pitch||this.voiceOn())){this.pitchAt(end);this.holdPitch();this.pitchHistory.push(this.pitch);if(this.pitchHistory.length>48)this.pitchHistory.shift();this.voicePitch(end);}
    if(this.want.chroma&&this.hopN%4===0&&!Hear.ok)this.chromaAt(end);},
  /* adaptive peak picking two hops back: local maximum, above a running median plus margin, above the level gate */
  pick(){const F=this.flux,n=F.length;if(n<8)return;const i=n-3,v=F[i];if(!(v>=F[i-1]&&v>=F[i-2]&&v>F[i+1]&&v>=F[i+2]))return;
    const win=F.slice(Math.max(0,i-14),i).sort((a,b)=>a-b),med=win[win.length>>1]||0,gate=(typeof Mic!=='undefined'&&Mic.gate)||.01;
    if(v<med*1.6+4)return;
    const B=this.bands,rmsMax=Math.max(B[i][2],B[i+1][2],B[i+2][2]),before=Math.min(B[i-1][2],B[i-2][2],B[i-3][2]);
    const quietChord=rmsMax<gate*1.2||(rmsMax<before*1.35&&rmsMax<before+gate*2);
    let lo=0,hi=0;for(let j=i;j<n;j++){lo=Math.max(lo,B[j][0]);hi=Math.max(hi,B[j][1]);}const flat=(B[i+1][3]+B[i+2][3])/2;
    // A new string can produce a clear spectral attack without much change
    // in total volume. Check it before the broadband level gate.
    if(this.attacks&&!this.attacks.wave&&this.want.voice==='notes'&&!this.want.backing&&flat<=.08)
      this.checkStringChange(this.fluxT[i]);
    if(quietChord){
      /* Hum can hide an attack in broadband RMS. Require a tonal burst at
         240–2600 Hz above the preceding band power, with the same flux peak. */
      if(this.want.voice!=='chords'||!this.voiceOn()||this.want.backing||flat>.08)return;
      let floor=0;for(let j=Math.max(0,i-10);j<i-2;j++)floor=Math.max(floor,B[j][1]);
      if(hi<Math.max(.08,4*floor))return;
    }
    const t=this.fluxT[i];if(t-this.lastOnset<.07)return;this.lastOnset=t;
    if(this.attacks&&flat<=.08)this.attacks.propose(t,this.lat,'flux');
    const o={raw:t,t:t-this.lat,str:v-med,lo,hi,flat,quietChord};this.onsets.push(o);if(this.onsets.length>32)this.onsets.shift();
    if(this.attacks){
      const a=this.attacks.list[this.attacks.list.length-1];
      if(a&&Math.abs(a.raw-t)<.1)o.attack=a;
    }
    if(this.voiceOn()&&this.want.voice==='chords'){o.vs='pending';this.vons.push({o,r:[B[i][2],B[i+1][2],B[i+2][2]],np:0,nc:0});}},
  /* ---------- talking is not playing ----------
     Speech and singing reach the mic too, and a spoken vowel has enough harmonics to pass for a chord. Two things tell
     them apart from a plucked string (measured through this listener: 117 spoken attacks from LibriSpeech against
     1,220 attacks from real strums of a chord dataset, played alone and in quick strumming sequences):
     · after an attack a string only dies away, while a voice swells again with every syllable (re-rise above 3.5× the
       dip before it), and a voice is clearly pitched much of the time (clarity over 0.85 on more than a fifth of reads).
       Both together over 0.45 s flag 65% of spoken attacks and 0.25% of strum attacks. Most strums show neither early on
       (no swell, hardly pitched after 0.15 s: 78% of strum attacks, 10% of spoken ones), so they're cleared after
       0.13 s and rated then; the rest wait for the full 0.45 s. Chords only: single notes are clearly pitched and
       follow each other quickly, which this rule mistakes for syllables (15% of plucked notes in a test phrase).
       Notes use the glide check alone, and for them a glide counts even right after an attack.
     · a voice glides: across six pitch reads (~128 ms) it wanders more than 80 cents in small continuous steps.
       A fretted melody jumps in one step and holds, so it doesn't count (21% of speech frames, 0.1% of strum frames,
       0.5% of a fast melody). A glide marks the next 0.6 s as voice.
     Guitar only: sitar meend, singing and flute are meant to glide. */
  /* a plucked string holds its pitch; speech wanders. A run of clear reads (clarity ≥ 0.85) within ±20 cents of its first
     read: 8 reads (~170 ms) never happened in 28 s of speech, while every guitar note made one, soft ones (-40 dBFS)
     included. held.n is the run's length in reads, held.f its median pitch */
  holdPitch(){const p=this.pitch,H=this.held,ok=!!(p&&p.f&&p.clar>=.85);
    if(ok&&H&&Math.abs(1200*Math.log2(p.f/H.f0))<=20){H.n++;H.miss=0;H.fs.push(p.f);if(H.fs.length>9)H.fs.shift();H.f=H.fs.slice().sort((a,b)=>a-b)[H.fs.length>>1];}
    /* a quiet note in a noisy room drops a read now and then: up to two unclear reads in a row don't end its run */
    else if(!ok&&H&&H.miss<2)H.miss++;
    else this.held=ok?{f0:p.f,f:p.f,n:1,miss:0,fs:[p.f],t0:p.t}:null;},
  voiceOn(){return typeof Hear==='undefined'||!Hear.profile||Hear.profile==='guitar';},
  voiceHop(rms){if(!this.vons.length)return;const need=Math.floor(.45*this.sr/this.hop),early=Math.floor(.13*this.sr/this.hop),
      riseOf=r=>{let pk=0;for(let k=1;k<Math.min(8,r.length);k++)if(r[k]>r[pk])pk=k;let mn=r[pk],x=0;for(let k=pk+1;k<r.length;k++){mn=Math.min(mn,r[k]);x=Math.max(x,r[k]/(mn+1e-9));}return x;},
      /* a string holds its pitch; a voice drifts. Three or more clear reads within 25 cents of each other (octaves folded) */
      steady=ps=>{if(!ps||ps.length<3)return false;const m=ps.slice().sort((a,b)=>a-b)[ps.length>>1];let lo=1e9,hi=-1e9;for(const f of ps){const d=1200*Math.log2(f/m),c=((d+600)%1200+1200)%1200-600;lo=Math.min(lo,c);hi=Math.max(hi,c);}return hi-lo<25;};
    for(const v of this.vons){if(v.o.vs!=='pending')continue;v.r.push(rms);if(v.r.length===early){const cf=v.nc/Math.max(1,v.np),st=steady(v.ps),ri=riseOf(v.r);if(ri<1.6&&(cf<.2||st)){v.o.vs='clear';continue;}
        /* not clearly a pluck yet: only a sound that is pitched and drifting, or swelling again, is held for the full look */
        v.o.hold=(cf>=.4&&!st)||(ri>=1.6&&cf>=.2);}if(v.r.length<need)continue;
      const rise=riseOf(v.r);v.rise=rise;v.clear=v.nc/Math.max(1,v.np);v.o.vs=rise>3.5&&v.clear>.2?'voice':'clear';}
    const t=this.timeOf(this.endW)-this.lat;while(this.vons.length&&(this.vons[0].o.vs!=='pending'&&t-this.vons[0].o.t>3))this.vons.shift();},
  voicePitch(end){const p=this.pitch,ok=!!(p&&p.f&&p.clar>.85);for(const v of this.vons)if(v.o.vs==='pending'){v.np++;if(ok){v.nc++;(v.ps||(v.ps=[])).push(p.f);}}
    const G=this.vgl,notes=this.want.voice==='notes';
    // A pitch jump between separate plucks is not a continuous glide.
    // Keep any confirmed voice interval, but start a fresh pitch window.
    if(notes&&this.attacks){
      const attack=this.attacks.list[this.attacks.list.length-1];
      if(attack!==this.glideAttack){G.length=0;this.glideAttack=attack;}
// The pitch window spans 1024 samples on either side of its timestamp.
      if(attack&&this.timeOf(end-2048)-this.lat<attack.t)return;
    }
    G.push(ok?p.f:null);if(G.length>6)G.shift();const f=G.filter(Boolean);if(f.length<4)return;
    const m=f.slice().sort((a,b)=>a-b)[f.length>>1],c=f.map(x=>{const d=1200*Math.log2(x/m);return((d+600)%1200+1200)%1200-600;});
    let lo=1e9,hi=-1e9,small=0,travel=0;for(let k=0;k<c.length;k++){lo=Math.min(lo,c[k]);hi=Math.max(hi,c[k]);if(k){const d=Math.abs(c[k]-c[k-1]);travel+=d;if(d>12&&d<150)small++;}}
    // A transient pitch estimate can wobble and return to the same string.
    // Require net movement of at least half the path for a single-note glide.
    if(notes&&Math.abs(c[c.length-1]-c[0])<travel*.5)return;
    if(hi-lo<=80||small<3||!this.voiceOn())return;const t=this.timeOf(end-1024)-this.lat,a=t-6*2*this.hop/this.sr,b=t+.6,I=this.viv,L=I[I.length-1];
    if(L&&a<=L[1])L[1]=Math.max(L[1],b);else I.push([a,b]);while(I.length&&I[0][1]<t-3)I.shift();},
  /* at time t (onset clock): 'voice' (drop it), 'pending' (an attack whose kind is still being decided: hold it) or 'clear'.
     Chords: a clean strum owns the next 1.2 s even if someone talks or sings over it; outside one, a glide marks voice. */
  voiceAt(t){if(!this.voiceOn())return'clear';if(this.want.voice!=='chords')return this.inGlide(t)?'voice':'clear';let last=null;for(const v of this.vons)if(v.o.t<=t+.03&&t-v.o.t<1.2)last=v.o;
    /* one strum sweeping six strings trips several attacks within a quarter second: they stand or fall together,
       and any one of them clearly plucked clears the strum */
    if(last){let pend=false,clear=false;for(const v of this.vons){if(Math.abs(v.o.t-last.t)>.25)continue;if(v.o.vs==='clear')clear=true;else if(v.o.vs==='pending'&&v.o.hold!==false)pend=true;else if(v.o.vs==='pending')clear=true;}
      return clear?'clear':pend?'pending':'voice';}
    for(const[a,b]of this.viv)if(t>=a&&t<=b)return'voice';return'clear';},
  inGlide(t){for(const[a,b]of this.viv)if(t>=a&&t<=b)return true;return false;},
  // Remember a steady, already sounding string. Only use measurements
  // whose entire analysis window precedes the candidate attack.
  checkStringChange(raw){
    const stream=this.attacks,t=raw-this.lat;
    if(stream.change&&raw-stream.change.raw<.15)return;
    let prior=null;
    for(let i=this.pitchHistory.length-1;i>=0;i--){
      const p=this.pitchHistory[i];
      if(p.t>t-.035)continue;
      if(p.t<t-.18)break;
      // A phone's bass cut can leave the second harmonic dominant for
      // the last few reads. Look back for the actual measured open pitch.
      if(!p.f||p.clar<.9){prior=null;continue;}
      if(prior&&Math.abs(1200*Math.log2(p.f/prior.f))<20){
        const f=(p.f+prior.f)/2;
        const period=this.sr/f,before=this.endW+Math.round((raw-this.endT-.015)*this.sr);
        const available=before-2048-Math.max(0,this.w-this.N,this.w-stream.samples);
        if(period>available)return;
        // A steady room tone needn't be tuned to an open string. Verify
        // that the same waveform was already present before this pluck.
        // Use a whole number of cycles so the reference frame still
        // precedes the attack when checking the first 160 ms of the note.
        let delay=period;
        const lag=Math.ceil(.18*f)*period;
        if(f>=70&&f<=350&&lag+period/2+2<=available&&p.clar>=.94&&prior.clar>=.94){
          const err=d=>{
            let sum=0;
            for(let k=before-2048;k<before;k+=8)
              sum+=(this.ring[k%this.N]-this.ring[(k-d)%this.N])**2;
            return sum;
          };
          let best=Math.round(lag),loss=err(best);
          for(let step=Math.round(period/4);step>=1;step=Math.floor(step/2)){
            const a=err(best-step),b=err(best+step);
            if(Math.min(a,b)<loss){best+=a<b?-step:step;loss=Math.min(a,b);}
          }
          // The same waveform must repeat almost as well over 180 ms
          // as over one cycle. A ringing guitar changes timbre and level.
          const short=err(Math.round(period)),opposite=err(Math.round(period/2));
          if(loss<.08*opposite&&loss<2*short+.0001*opposite)delay=best;
        }
        if(delay===period&&(this.tunerDist(p.f)>60||this.tunerDist(prior.f)>60)){prior=p;continue;}
        const step=delay===period?0:delay/Math.round(delay/period);
        const cycles=step?Math.min(6,1+Math.floor((available-delay)/step)):1;
        const floor=this.periodDifference(before,delay,step,cycles);
        stream.change={raw,old:this.tunerNearest(f),period,delay,floor,step,cycles};
        return;
      }
      prior=p;
    }
  },
  // For a ringing string subtract one cycle. For persistent interference
  // average up to six aligned pre-attack copies to avoid adding their hiss.
  // Interpolate fractional delays and leave the captured samples untouched.
  periodDifference(end,period,step=0,cycles=1){
    const x=this.copy(end,2048,this.buf);
    for(let n=0;n<cycles;n++){
      const lag=period+n*step,delay=Math.floor(lag),mix=lag-delay;
      for(let i=0;i<2048;i++){
        const k=(end-2048+i-delay+this.N*2)%this.N;
        x[i]-=((1-mix)*this.ring[k]+mix*this.ring[(k+this.N-1)%this.N])/cycles;
      }
    }
    let energy=0;
    for(let i=0;i<2048;i++)energy+=x[i]*x[i];
    return energy/2048;
  },
  // Require a rise over the pre-attack residual and two clear, agreeing
  // reads of a neighbour. This check never sees the requested note.
  changedPitch(end,normalMin){
    const stream=this.attacks,c=stream.change,age=this.timeOf(end)-c.raw;
    if(age<.06)return;
    const limit=c.confirmed==null ? .16 : .45;
    if(age>limit||stream.list[stream.list.length-1]?.raw>c.raw+.05){
      stream.change=null;return;
    }
    const power=age<=.16?this.periodDifference(end,c.delay,c.step,c.cycles):this.periodDifference(end,c.period);
    if(power<Math.max(4*c.floor,.0012**2,(this.nfloor*2.5)**2)){c.last=null;return;}
    if(c.delay!==c.period){
      const x=this.buf,span=Math.round(this.sr/3000);
      let sum=0;
      for(let i=0;i<2048;i++){
        sum+=x[i];
        if(i>=span-1){
          const j=i-span+1,v=x[j];
          x[j]=sum/span;sum-=v;
        }
      }
    }
    const p=this.yin(this.buf,end,power<normalMin**2,true,c.delay!==c.period);
    if(!p.f||p.clar<.85||this.inGlide(p.t)){c.last=null;return;}
    // A higher octave mixed with the old string can make the raw YIN
    // period twice as long. Keep the measured octave for scoring and UI.
    const midi=69+12*Math.log2(p.f/440);
    const adjacent=this.tuneStrings.some((m,s)=>Math.abs(s-c.old)===1&&
      (Math.abs(midi-m)<=.6||Math.abs(midi-m-12)<=.6));
    if(!adjacent){c.last=null;return;}
    // Don't show the steady background (or treat the jump from it as
    // a vocal glide) while waiting for the second independent reading.
    if(c.delay!==c.period&&c.confirmed==null&&this.pitch?.f){
      const drift=1200*Math.log2(this.pitch.f*c.period/this.sr);
      if(Math.min(Math.abs(drift),Math.abs(drift+1200))<60)this.pitch={f:null,t:p.t};
    }
    if(c.confirmed==null&&c.last&&p.t-c.last.t<.06&&Math.abs(1200*Math.log2(p.f/c.last.f))<=20){
      stream.propose(c.raw,this.lat,'flux');
      const a=stream.list[stream.list.length-1];
      if(!a||Math.abs(a.raw-c.raw)>.05){stream.change=null;return;}
      a.changeHz=p.f;c.confirmed=p.f;
    }
    c.last=p;
    if(c.confirmed&&Math.abs(1200*Math.log2(p.f/c.confirmed))<=60)this.pitch=p;
  },
  /* YIN with FFT cross-correlation: W=1024, tau up to ~1/60 s */
  pitchAt(end){const x=this.copy(end,2048,this.buf);
    /* the pitch gate: never stricter than before, but in a quiet room it opens to 8 dB over the noise floor so soft
       playing is heard (a -44 dBFS pluck was lost entirely under the old 0.012 gate). Loudness can't tell speech from
       guitar, so what passes is judged by how steady its pitch holds (see holdPitch) */
    const normalMin=Math.min(((typeof Mic!=='undefined'&&Mic.gate)||.008)*.6,Math.max(.0012,(this.nfloor||1)*2.5));
    const quietTab=this.want.voice==='notes'&&this.tabPitchMinRms!=null&&this.rms<normalMin;
    if(this.rms<(quietTab?this.tabPitchMinRms:normalMin)){this.pitch={f:null,t:this.timeOf(end-1024)};return;}
    // Smooth only the quiet YIN frame so broadband hiss contributes less to the period estimate.
    if(quietTab){
      let left=x[0];
      for(let i=0;i<2047;i++){
        const current=x[i];
        x[i]=(left+2*current+x[i+1])*.25;
        left=current;
      }
      x[2047]=(left+3*x[2047])*.25;
    }
    this.pitch=this.yin(x,end,quietTab);
    if(this.attacks?.change)this.changedPitch(end,normalMin);
  },
  yin(x,end,strict,residual=false,smoothed=false){
    const sr=this.sr,W=1024,maxT=Math.min(1000,Math.floor(sr/62)),minT=Math.floor(sr/1500);
    const A=this.re4,Ai=this.im4,Bm=this.ra,Bi=this.ia;for(let k=0;k<4096;k++){A[k]=k<2048?x[k]:0;Ai[k]=0;Bm[k]=k<W?x[k]:0;Bi[k]=0;}
    this.f4(A,Ai,false);this.f4(Bm,Bi,false);for(let k=0;k<4096;k++){const r=A[k]*Bm[k]+Ai[k]*Bi[k],i=Ai[k]*Bm[k]-A[k]*Bi[k];A[k]=r;Ai[k]=i;}this.f4(A,Ai,true);
    let e0=0;for(let k=0;k<W;k++)e0+=x[k]*x[k];const d=new Float32Array(maxT+2);let et=e0;d[0]=0;
    for(let t=1;t<=maxT+1;t++){et+=x[t+W-1]*x[t+W-1]-x[t-1]*x[t-1];d[t]=Math.max(0,e0+et-2*A[t]);}
    let run=0,tau=-1;const c=new Float32Array(maxT+2);c[0]=1;for(let t=1;t<=maxT+1;t++){run+=d[t];c[t]=run?d[t]*t/run:1;}
    for(let t=minT;t<=maxT;t++){if(c[t]<.15){while(t+1<=maxT&&c[t+1]<c[t])t++;tau=t;break;}}
    if(tau<2){let bm=.3,bt=-1;for(let t=minT;t<=maxT;t++)if(c[t]<bm){bm=c[t];bt=t;}if(bt>0){tau=bt;while(tau+1<=maxT&&c[tau+1]<c[tau])tau++;}}
    // A phone low cut and the period subtraction can both emphasise
    // the second harmonic. Only prefer the full period if its measured
    // mismatch is substantially smaller. A clean octave stays put.
    if(residual&&tau>1&&c[tau]>(smoothed ? .015 : .04)&&2*tau<=maxT){
      let full=2*tau;
      for(let k=Math.ceil(1.96*tau);k<=Math.min(maxT,2.04*tau);k++)
        if(c[k]<c[full])full=k;
      if(c[full]<.5*c[tau])tau=full;
    }
    // Below the normal gate require at least 0.90 YIN clarity.
    if(tau<2||(strict&&c[tau]>.1))return {f:null,t:this.timeOf(end-1024)};
    const a=c[tau-1],m=c[tau],z=c[tau+1],den=a+z-2*m,off=den?(a-z)/(2*den):0;
    return {f:sr/(tau+off),clar:1-m,t:this.timeOf(end-1024)-this.lat};},
  /* ---------- the tuner's own pitch tracker ----------
     Lessons read pitch from a 2,048 frame tuned for speed. The tuner needs more: an open string can be slack, quiet,
     and heard through a phone mic that drops most of a low string's fundamental. So:
       - a 4,096 frame (85 ms at 48 kHz), band-passed to 50-1,500 Hz first, so room hiss above the strings' range
         doesn't muddy a quiet note; its own gate on that band, tied to the band's noise floor
       - YIN down to 45 Hz (an E string 9 semitones flat still reads), an octave check
       - a steady-pitch test (tunerRun) whose window follows the pitch, so a string being tuned keeps reading
       - one string per pluck (tunerPluck): the string is decided from the first readings of a pluck and kept until a
         real new pluck, however the reading wobbles as the string dies away
     Outputs: tuneF (Hz), tuneStr (string index into tuneStrings), tuneCents (from that string), tunePluckN. */
  tuneStrings:[40,45,50,55,59,64],
  /* v43: the tuner runs on TunerSpec (src/tunerspec.js): spectral harmonic salience, note and string tracking after the
     six-string tuner reference, every 2,048 samples at 44.1 kHz. Its results are copied into the fields the tuner
     screen and Lab read. 'yin' keeps the v42 tracker (tunerAt below) for comparison. */
  tunerEngine:'spec',
  tsFeed(d,t,disc){if(!this.ts){if(!this.a4)this.a4=(typeof S!=='undefined'&&S&&+S.a4)||440;this.ts=tsClient(this.sr,this.a4,(m,s)=>this.tsApply(m,s));}this.ts.feed(d,t,disc,this.sr);},
  tsDrop(){if(this.ts)this.ts.close();this.ts=null;},
  tsApply(m,s){this.tuneStr=s.det;this.tuneCents=s.det!=null?s.cents:null;this.tuneF=s.det!=null?s.hz:null;this.tunePluckN=s.pluck;
    this.tuneProg=s.prog;this.tuneOk=s.ok;this.tuneTol=s.tol;this.tuneLive=s.live;this.tuneId=s.id;this.tPluckWhy=m.onset?'onset':'';
    this.tunerPitch={f:m.noteOn?m.hz:null,clar:m.noteOn?1:0,rms:m.mic/128,t:m.t,on:m.noteOn,q:m.q,grid:m.grid};},
  tsReset(){if(this.ts)this.ts.reset();this.tuneProg=0;this.tuneOk=false;this.tuneTol=null;this.tuneLive=false;this.tuneId=0;},
  tunerAt(end){const sr=this.sr,N=4096,W=2048,maxT=Math.min(W-2,Math.floor(sr/45)),minT=Math.floor(sr/1400),t=this.timeOf(end-N/2);
    if(!this.tx){this.tx=new Float32Array(N);this.ty=new Float32Array(N);this.tre=new Float32Array(8192);this.tim=new Float32Array(8192);this.tbr=new Float32Array(8192);this.tbi=new Float32Array(8192);
      this.thr=new Float32Array(8192);this.thi=new Float32Array(8192);this.thw=new Float32Array(N);for(let k=0;k<N;k++)this.thw[k]=.5-.5*Math.cos(2*Math.PI*k/(N-1));}
    if(this.tbpSr!==sr){this.tbpSr=sr;const bq=(type,fc)=>{const w=2*Math.PI*fc/sr,cs=Math.cos(w),al=Math.sin(w)/Math.SQRT2,a0=1+al,hp=type==='hp';
        return [(hp?(1+cs)/2:(1-cs)/2)/a0,(hp?-(1+cs):1-cs)/a0,(hp?(1+cs)/2:(1-cs)/2)/a0,-2*cs/a0,(1-al)/a0];};this.tbp=[bq('hp',50),bq('lp',1500)];}
    const x=this.copy(end,N,this.tx),y=this.ty;y.set(x);
    for(const[b0,b1,b2,a1,a2]of this.tbp){let x1=0,x2=0,y1=0,y2=0;for(let k=0;k<N;k++){const v=b0*y[k]+b1*x1+b2*x2-a1*y1-a2*y2;x2=x1;x1=y[k];y2=y1;y1=v;y[k]=v;}}
    let e=0;for(let k=N/2;k<N;k++)e+=y[k]*y[k];const rms=Math.sqrt(e/(N/2));   // the newer half: what is sounding now
    /* the band's noise floor: drops at once, rises about 0.2 dB a second */
    this.tFloor=this.tFloor?Math.max(1e-5,Math.min(rms,this.tFloor*1.0005)):Math.max(1e-5,rms);
    this.tLv=this.tLv||[];this.tLv.push(rms);if(this.tLv.length>8)this.tLv.shift();
    /* a real pluck: the level rises 2.5x within ~150 ms, well over the floor. A ringing string never rises that fast
       (beats and a hand near the strings move it far more slowly), so the string a pluck settled on stays put */
    const lo=Math.min(...this.tLv.slice(0,-1)),gapT=t-(this.tPluckT||-9);
    this.tunerSpec(y,rms);
    /* a quieter rise (1.4x) is a pluck only if the energy that just arrived belongs to another string: a soft A under
       a low E that still rings louder (the pitch read stays on the louder E, so the tuner kept showing E) */
    /* which note arrived is judged ~40 ms after the rise, once its partials fill the frame, against the spectrum
       from just before it */
    if(this.tLv.length>=3&&rms>lo*2.5&&rms>this.tFloor*4&&gapT>.15){this.tunerPluck(t,'attack');this.tPend={n:0,pv:this.tunerPre(),atk:1,ring:lo>this.tFloor*3};}
    else if(!this.tPend&&this.tLv.length>=3&&rms>lo*1.25&&rms>this.tFloor*4&&gapT>.15&&t-(this.tCandT||-9)>.15){this.tCandT=t;this.tPend={n:0,pv:this.tunerPre(),atk:0,rise:rms/lo};}
    if(this.tPend&&++this.tPend.n>=4){const Q=this.tPend;this.tPend=null;const nw=this.tunerNew(Q.pv);
      if(nw){if(Q.atk){const pv=this.tPrev;this.tLock={f:nw.f,ns:Q.ring&&pv&&t-pv.t<3&&this.tunerNearest(nw.f)!==pv.s?1:0};}else if(nw.frac>=.35&&this.tunerNotHarm(nw,Q)&&(this.tuneStr==null?!this.tLock||this.tunerNearest(nw.f)!==this.tunerNearest(this.tLock.f):this.tunerNearest(nw.f)!==this.tuneStr)){this.tunerPluck(t,'new string');this.tLock={f:nw.f,ns:1};}}}
    /* or the lesson attack detector (new frequencies arriving) with at least a 1.3x rise: a second string plucked
       under one that still rings */
    else{const o=this.onsets[this.onsets.length-1];if(o&&o.raw>(this.tPluckRaw||-9)&&this.endT-o.raw<.12&&gapT>.15&&this.tLv.length>=3&&rms>lo*1.3&&rms>this.tFloor*4){this.tPluckRaw=o.raw;this.tunerPluck(t,'onset');}}
    /* gate: 4 dB over the band's floor, never below -70 dBFS, never above -44 dBFS (the floor creeps up while a
       string keeps being re-plucked; a plucked string must always get through) */
    if(rms<Math.max(.0003,Math.min(.006,this.tFloor*1.6))){this.tunerPitch={f:null,rms,t};this.tunerRun(null);this.tunerSilence(t);return;}
    const A=this.tre,Ai=this.tim,B=this.tbr,Bi=this.tbi;for(let k=0;k<8192;k++){A[k]=k<N?y[k]:0;Ai[k]=0;B[k]=k<W?y[k]:0;Bi[k]=0;}
    this.f8(A,Ai,false);this.f8(B,Bi,false);
    /* keep the magnitude spectrum (to 3.5 kHz) for the harmonic checks below */
    const KM=Math.min(4095,Math.ceil(3500*8192/sr));if(!this.tM||this.tM.length<KM+1)this.tM=new Float32Array(KM+1);const M=this.tM;for(let k=0;k<=KM;k++)M[k]=Math.hypot(A[k],Ai[k]);
    for(let k=0;k<8192;k++){const r=A[k]*B[k]+Ai[k]*Bi[k],i=Ai[k]*B[k]-A[k]*Bi[k];A[k]=r;Ai[k]=i;}this.f8(A,Ai,true);
    let e0=0;for(let k=0;k<W;k++)e0+=y[k]*y[k];let et=e0;const c=new Float32Array(maxT+2);c[0]=1;let run=0;
    for(let k=1;k<=maxT+1;k++){et+=y[k+W-1]*y[k+W-1]-y[k-1]*y[k-1];const d=Math.max(0,e0+et-2*A[k]);run+=d;c[k]=run?d*k/run:1;}
    const bottom=k=>{while(k+1<=maxT&&c[k+1]<c[k])k++;return k;};
    let tau=-1;for(let k=minT;k<=maxT;k++)if(c[k]<.25){tau=bottom(k);break;}
    if(tau<0){let bm=.4;for(let k=minT;k<=maxT;k++)if(c[k]<bm){bm=c[k];tau=k;}if(tau>0)tau=bottom(tau);}
    if(tau<2){this.tunerPitch={f:null,rms,t};this.tunerRun(null);return;}
    /* octave check: a string read an octave (or a twelfth) too high has a much deeper dip at twice (three times) the
       lag, where its true period is. At the true period the next multiple is only about as deep, so a right read stays */
    /* ...but a reading that sits on a string only moves down if the spectrum shows the lower note's own harmonics
       (the ones between the higher note's). At low volume a high e can read an octave down (E3, nearest D) or a
       twelfth down (A2); its spectrum has 330, 660, 990 Hz but nothing at 495 or 825, so it stays e. A low E read
       an octave up does have 247 Hz (its 3rd harmonic) between E3's, so it still moves down */
    for(const m of [2,3]){const k0=tau*m;if(k0+2>maxT)continue;let kb=k0;for(let k=Math.max(minT,k0-3);k<=Math.min(maxT,k0+3);k++)if(c[k]<c[kb])kb=k;
      if(c[tau]>.05&&c[kb]<c[tau]*.5&&c[kb]<.1&&(!this.tunerOn(sr/tau)||this.tunerLowOK(sr/kb,m,sr))){tau=kb;break;}}
    const a=c[tau-1],m=c[tau],z=c[tau+1],den=a+z-2*m,off=den?(a-z)/(2*den):0;let f=sr/(tau+off),clar=1-m;
    /* the same test the other way: a reading off every string that is half of one (YIN's first dip landed on twice
       the period) goes back up unless its own harmonics are there */
    if(!this.tunerOn(f)&&this.tunerOn(2*f)&&!this.tunerLowOK(f,2,sr))f*=2;
    const own=this.tunerLowOK(f,2,sr);   // does the spectrum back f itself (its 3rd and 5th harmonics)?
    /* the fundamental, measured from the string's own lowest partials (below) instead of YIN's period, which leans
       on whichever upper partials stand above the noise. Those sit sharp of k x f (string stiffness) and drop out as
       the pluck gets quieter, so YIN read a tuned low E several cents apart loud and soft. A read whose own 1st and
       2nd partials are missing is the shared period of two ringing strings (B and e repeat together at 82 Hz, a
       third of B and a quarter of e), not a note: it is dropped */
    /* a pluck's own string (found from the energy that arrived with it) still rings under a louder one: when YIN
       reads the other string, measure the plucked one from its own partials instead */
    const L=this.tLock&&this.tLock.ns?this.tLock:null;let fr;
    const av=L&&this.tPrev&&t-this.tPrev.t<6?this.tPrev.f:0;   // the string that still rings under it
    if(L&&!this.tunerNear(f,L.f)){fr=this.tunerFine(y,L.f,sr,av);if(fr){f=fr;clar=Math.max(clar,.9);L.miss=0;}
      /* the plucked note can't be found while a clear, steady other pitch is: the lock was wrong, let it go */
      else if(clar>=.85&&!(av&&this.tunerNear(f,av))&&(L.miss=(L.miss||0)+1)>=12){this.tLock=null;}
      else{this.tunerPitch={f:null,rms,t};this.tunerRun(null);return;}}
    else{if(L){const r=this.tunerNearR(f,L.f);if(r!==1)f/=r;}   // an octave (or twelfth...) of the plucked string: back to it
      fr=this.tunerFine(y,f,sr,av);if(fr===0){this.tunerPitch={f:null,rms,t};this.tunerRun(null);return;}if(fr)f=fr;}
    if(L&&Math.abs(1200*Math.log2(f/L.f))<120)L.f=f;else if(this.tLock&&!L&&Math.abs(1200*Math.log2(f/this.tLock.f))<120)this.tLock.f=f;
    /* within a pluck, a read an octave, twelfth, two octaves (or a fraction) from the settled pitch is folded back:
       as a string dies away its fundamental fades first, and a ringing low E reads as E3, which is nearest D. Any
       other read far from it is a stray read, unless it holds steady by itself (a second string, see tunerFar) */
    const ref=this.tuneRef;
    if(ref){let k=null;for(const r of [2,3,4,5,.5,1/3,.25,.2])if(Math.abs(1200*Math.log2(f/(ref.f*r)))<60){k=r;break;}
      if(k)f/=k;
      if(Math.abs(1200*Math.log2(f/ref.f))>250){this.tunerFar(f,clar,t);clar=0;}}
    this.tunerPitch={f,clar,rms,t,own};this.tunerRun(this.tunerPitch);this.tunerId(t);},
  /* a new pluck: forget the pitch and the string */
  tunerPluck(t,why){if(this.tuneStr!=null&&this.tuneRef)this.tPrev={s:this.tuneStr,f:this.tuneRef.f,t};this.tPluckT=t;this.tLock=null;this.tuneRef=null;this.tuneStr=null;this.tuneCents=null;this.tVotes=[];this.tFar=null;this.tune=null;this.tuneF=null;
    this.tunePluckN=(this.tunePluckN||0)+1;this.tPluckWhy=why;},
  /* the string fell silent for half a second: whatever sounds next is a new pluck (a soft one may rise too gently to
     count as an attack) */
  tunerSilence(t){if(this.tQuietT==null)this.tQuietT=t;else if(t-this.tQuietT>.5&&this.tuneStr!=null)this.tunerPluck(t,'silence');},
  /* far reads that agree with each other for ~200 ms: a second string was plucked while the first still rings */
  tunerFar(f,clar,t){if(clar<.8)return;const F=this.tFar;
    if(F&&t-F.t0<.6&&Math.abs(1200*Math.log2(f/F.f))<=30){F.n++;if(F.n>=9)this.tunerPluck(t,"second string");}else this.tFar={f,n:1,t0:t};},
  /* the steady test: a run of clear reads, each within 25 cents of the median of the last five. It counts (tuneF)
     once it is at least tuneHold reads long and its last tuneHold reads span no more than 30 cents. Speech moves
     more than that in 170 ms; a string being turned by hand doesn't */
  tuneHold:8,
  tunerRun(p){if(p&&p.f)this.tQuietT=null;const R=this.tune;const ok=!!(p&&p.f&&p.clar>=.75),med=a=>{const s=a.slice().sort((x,y)=>x-y);return s[s.length>>1];};
    /* octave jumps inside a run: at the attack a string often reads an octave up, then its true fundamental appears.
       A read an octave above the run is folded down; a clear read an octave below it (60 Hz or more) moves the run
       down to it. So the jump doesn't restart the run, which a quiet, quickly fading note can't afford */
    if(ok&&R){let ref=med(R.fs.slice(-5));const oc=1200*Math.log2(p.f/ref);
      if(Math.abs(oc-1200)<60)p.f/=2;
      else if(Math.abs(oc+1200)<60&&p.clar>=.85&&p.f>=60){if(p.own===false)p.f*=2;else{R.fs=R.fs.map(v=>v/2);ref/=2;}}
      if(Math.abs(1200*Math.log2(p.f/ref))<=25){R.fs.push(p.f);if(R.fs.length>24)R.fs.shift();R.n++;R.miss=0;}else this.tune={fs:[p.f],n:1,miss:0,t0:p.t};}
    else if(ok)this.tune={fs:[p.f],n:1,miss:0,t0:p.t};
    else if(R&&R.miss<3)R.miss++;
    else this.tune=null;
    const T=this.tune;if(!T){this.tuneF=null;return;}
    const h=Math.max(1,this.tuneHold),w=T.fs.slice(-h),lo=Math.min(...w),hi=Math.max(...w);
    T.ok=T.n>=h&&1200*Math.log2(hi/lo)<=30;this.tuneF=T.ok?med(T.fs.slice(-7)):null;
    if(this.tuneF&&p)this.tuneRef={f:this.tuneF,t:p.t};},
  /* which string: the open string nearest the reading. The first four readings of a pluck vote (readings 1.5
     semitones or more from every string only count if nothing nearer came); the winner is kept for the whole pluck */
  tunerNearest(f){const S=this.tuneStrings,m=69+12*Math.log2(f/440);let s=0;for(let i=1;i<S.length;i++)if(Math.abs(m-S[i])<Math.abs(m-S[s]))s=i;return s;},
  tunerDist(f){const S=this.tuneStrings,m=69+12*Math.log2(f/440);let d=99;for(const x of S)d=Math.min(d,Math.abs(m-x));return d*100;},
  tunerOn(f){return this.tunerDist(f)<=60;},
  /* do the spectrum's peaks support the lower note f (YIN's period m times f's)? Its harmonics that the higher note
     (m x f) doesn't share: 3f and 5f for an octave, 2f, 4f and 5f for a twelfth, against the higher note's first two */
  tunerLowOK(f,m,sr){const M=this.tM;if(!M)return true;const df=sr/8192,top=M.length-1,
      pk=g=>{const k=Math.round(g/df);let v=0;for(let j=Math.max(1,k-2);j<=Math.min(top,k+2);j++)v=Math.max(v,M[j]);return v;},
      mn=g=>{const k=Math.round(g/df);let v=0,n=0;for(let j=Math.max(1,k-3);j<=Math.min(top,k+3);j++){v+=M[j];n++;}return n?v/n:0;},
      ex=g=>Math.max(0,pk(g)-1.5*(mn(g-f/2)+mn(g+f/2))/2);   // how far a partial stands above the noise beside it
    const ks=m===2?[3,5]:[2,4,5],own=ks.reduce((a,k)=>a+ex(k*f),0)/ks.length,high=(ex(m*f)+ex(2*m*f))/2;
    return high<=0||own>=.08*high;},
  /* f from the partials k = 1..3 of a Hann-windowed spectrum (frame zero-padded to 8192): each peak's frequency by
     a parabola through the log magnitudes of its three top bins, divided by k, weighted by k^2 x SNR^2 (how precisely
     it pins f). Up to the 3rd partial a stiff low E sits under 1 cent sharp; YIN's period also follows partials 8 to
     18, which sit 10 to 30 cents sharp. Returns the refined f, null when no partial is clear enough (keep YIN's), or
     0 when the 1st and 2nd partials are both missing while the 3rd or 4th is strong (two strings' shared period) */
  tunerSpec(y,rms){const N=y.length,L=8192,re=this.thr,im=this.thi,w=this.thw;for(let k=0;k<L;k++){re[k]=k<N?y[k]*w[k]:0;im[k]=0;}this.f8(re,im,false);
    const K=Math.min(L/2-2,Math.ceil(1500*L/this.sr)),M=new Float32Array(K);for(let k=0;k<K;k++)M[k]=Math.hypot(re[k],im[k]);
    (this.tHist=this.tHist||[]).push({M,rms});if(this.tHist.length>7)this.tHist.shift();},
  /* the note that just arrived: subtract the spectrum from before the rise (the quietest of the last few) and find
     the pitch (65 to 420 Hz, eighth-semitone grid) whose partials hold most of the new energy (harmonic sum, partial k
     weighted 1/sqrt k so an octave below can't win on every other partial). frac: the share of that note's partial
     energy that is new */
  /* a "new" note at the 2nd, 3rd or 4th partial of the string still ringing is more often that partial swelling as
     the string rings (beats) than a second string: it must be mostly new energy and come with a clear rise */
  tunerNotHarm(nw,Q){const g=(this.tuneRef&&this.tuneRef.f)||(this.tLock&&this.tLock.f);if(!g)return true;
    for(const k of [2,3,4])if(Math.abs(1200*Math.log2(nw.f/(k*g)))<40)return nw.frac>=.75&&Q.rise>=1.6;return true;},
  tunerPre(){const H=this.tHist;if(!H||H.length<3)return null;let pv=null;for(let i=0;i<H.length-1;i++)if(!pv||H[i].rms<pv.rms)pv=H[i];return pv.M;},
  tunerNew(pre){const H=this.tHist;if(!H||!pre)return null;const now=H[H.length-1].M;
    const df=this.sr/8192,K=now.length,D=new Float32Array(K);for(let k=0;k<K;k++)D[k]=Math.max(0,now[k]-1.2*pre[k]);
    const at=(A,g)=>{const k=Math.round(g/df);let v=0;for(let j=Math.max(1,k-1);j<=Math.min(K-1,k+1);j++)v=Math.max(v,A[j]);return v;};
    let best=null;for(let m=0;m<=Math.round(96*Math.log2(420/65));m++){const f=65*Math.pow(2,m/96);let sc=0,hit=0;
      for(let k=1;k<=8&&k*f<1400;k++){const d=at(D,k*f);sc+=d/Math.sqrt(k);if(d>0)hit++;}if(hit>=2&&(!best||sc>best.sc))best={f,sc};}
    if(!best)return null;
    /* half of it, if its odd partials also brought new energy (a weak fundamental through the phone's low cut makes
       A2's new partials look like A3's) */
    /* ...or when half of it sits on an open string and it doesn't (A3 at 220 Hz is two semitones from every string) */
    /* a third or a half of it, if the partials only the lower note has (k not a multiple of 3, or odd k) also brought
       new energy: a low E through a 200 Hz phone cut looks like B (its 3rd partial and up) */
    for(const m of [3,2]){const h=best.f/m;if(h<65)continue;let own=0,sh=0;for(let k=1;k<=8&&k*h<1400;k++)(k%m?(own+=at(D,k*h)):(sh+=at(D,k*h)));
      if(own>=(m===3?.5:.2)*sh||(m===2&&this.tunerDist(best.f)>100&&this.tunerDist(h)<this.tunerDist(best.f)-100)){best={f:h,sc:best.sc};break;}}
    let nwE=0,all=0;for(let k=1;k<=8&&k*best.f<1400;k++){nwE+=at(D,k*best.f);all+=at(now,k*best.f);}
    return all>0?{f:best.f,frac:nwE/all}:null;},
  /* f near g, or an octave, twelfth or two octaves (or a fraction) from it */
  tunerNearR(f,g){for(const r of [1,2,3,4,.5,1/3,.25])if(Math.abs(1200*Math.log2(f/(g*r)))<(r===1?250:60))return r;return 0;},
  tunerNear(f,g){return this.tunerNearR(f,g)!==0;},
  tunerFine(y,f,sr,av=0){const L=8192,re=this.thr,im=this.thi;
    const df=sr/L,mg=k=>Math.hypot(re[k],im[k]),top=Math.min(L/2-2,Math.floor(1400/df));
    const part=k=>{const c=k*f/df;if(c+3>top)return null;const r=Math.max(2,Math.round(c*.03));let b=-1,bv=0;
        for(let j=Math.max(2,Math.round(c)-r);j<=Math.min(top,Math.round(c)+r);j++){const v=mg(j);if(v>bv){bv=v;b=j;}}
        if(b<0||mg(b-1)>bv||mg(b+1)>bv)return null;
        /* the noise beside it: the quieter of the two sides (the other side may hold another ringing string's partial) */
        let nz=1e9;for(const g of [c-f/df/2,c+f/df/2]){let v=0,n=0;for(let j=Math.round(g)-2;j<=Math.round(g)+2;j++)if(j>1&&j<top){v+=mg(j);n++;}if(n)nz=Math.min(nz,v/n);}if(nz===1e9)nz=0;
        const a=Math.log(mg(b-1)+1e-12),m=Math.log(bv+1e-12),z=Math.log(mg(b+1)+1e-12),den=a+z-2*m,off=den?(a-z)/(2*den):0;
        return {f:(b+off)*df,snr:nz>0?bv/nz:99};};
    /* with another string still ringing (av): its partials are skipped (A's 3rd is low E's 4th), and a partial of
       the plucked string's own counts from a slightly lower SNR, since the pluck already says which note it is */
    const shared=k=>av>0&&Math.abs(k*f/av-Math.round(k*f/av))*av<2*df,thr=av>0?3:4;
    const P=[null,part(1),part(2),part(3),part(4)].map((p,k)=>p&&k&&shared(k)?null:p),clear=p=>p&&p.snr>=thr;
    if(!clear(P[1])&&!(P[2]&&P[2].snr>=2.5)&&(clear(P[3])||clear(P[4])))return av>0?null:0;
    let sw=0,sf=0;for(let k=1;k<=3;k++){const p=P[k];if(!clear(p))continue;const e=p.f/k;if(Math.abs(1200*Math.log2(e/f))>25)continue;const wt=k*k*Math.min(p.snr,60)**2;sw+=wt;sf+=wt*e;}
    return sw?sf/sw:null;},
  tunerId(t){const f=this.tuneF;if(!f){if(this.tuneStr!=null)this.tuneCents=null;return;}
    if(this.tuneStr==null){
      /* exactly an octave from the string that was just ringing: that string again (no two open strings in standard
         tuning are an octave apart), so a pluck that starts on an octave-high read can't turn a low E into a D */
      const P=this.tPrev;if(P&&t-P.t<1.5){const oc=1200*Math.log2(f/P.f);if(Math.abs(oc-1200)<60||Math.abs(oc+1200)<60){
        const g=Math.abs(oc-1200)<60?f/2:f*2;this.tuneStr=P.s;this.tuneRef={f:g,t};if(this.tune)this.tune.fs=this.tune.fs.map(v=>v*g/f);this.tuneF=g;}}
      if(this.tuneStr==null){(this.tVotes=this.tVotes||[]).push({s:this.tunerNearest(f),d:this.tunerDist(f)});if(this.tVotes.length<4)return;
        const near=this.tVotes.filter(v=>v.d<150),use=near.length?near:this.tVotes,n={};for(const v of use)n[v.s]=(n[v.s]||0)+1;
        this.tuneStr=+Object.keys(n).sort((a,b)=>n[b]-n[a])[0];}}
    const target=440*Math.pow(2,(this.tuneStrings[this.tuneStr]-69)/12);this.tuneCents=1200*Math.log2(this.tuneF/target);},
  /* note activations and chroma from an 8192 frame */
  chromaAt(end){const sr=this.sr,x=this.copy(end,8192,this.buf),re=this.re8,im=this.im8;for(let k=0;k<8192;k++){re[k]=x[k]*this.h8[k];im[k]=0;}this.f8(re,im,false);
    const M0=36,M1=96,S=new Float32Array(M1-M0+1);for(let k=2;k<4096;k++){const f=k*sr/8192;if(f<60||f>2100)continue;const m=69+12*Math.log2(f/440),j=Math.round(m),w=1-Math.abs(m-j)*1.4;if(j<M0||j>M1||w<=0)continue;S[j-M0]+=w*Math.hypot(re[k],im[k]);}
    let tot=0;for(let i=0;i<S.length;i++){S[i]=Math.sqrt(S[i]);tot+=S[i];}if(tot<1e-3){this.chroma=null;return;}
    const Wn=new Float32Array(S.length);for(let i=0;i<S.length;i++){let s=0,n=0;for(let j=Math.max(0,i-6);j<=Math.min(S.length-1,i+6);j++){s+=S[j];n++;}Wn[i]=Math.max(0,S[i]-.7*s/n);}
    if(!this.tpl){const T=[];for(let m=40;m<=79;m++){const v=new Float32Array(S.length);for(let h=1;h<=6;h++){const j=Math.round(m+12*Math.log2(h))-M0;if(j>=0&&j<v.length)v[j]+=Math.pow(.72,h-1);}T.push({m,v});}this.tpl=T;}
    const T=this.tpl,act=new Float32Array(T.length).fill(.1);
    for(let it=0;it<30;it++){const R=new Float32Array(S.length);for(let a=0;a<T.length;a++){const v=T[a].v;for(let i=0;i<v.length;i++)if(v[i])R[i]+=act[a]*v[i];}
      for(let a=0;a<T.length;a++){const v=T[a].v;let num=0,den=0;for(let i=0;i<v.length;i++)if(v[i]){num+=v[i]*Wn[i];den+=v[i]*R[i];}act[a]*=num/(den+1e-9);}}
    let mx=0;for(const a of act)mx=Math.max(mx,a);const ch=new Float32Array(12);let bass=null;
    for(let a=0;a<T.length;a++){const v=act[a]/(mx||1);if(v<.08)continue;ch[T[a].m%12]+=Math.sqrt(v);if(bass==null&&v>.3)bass=T[a].m;}
    const na=new Float32Array(T.length);for(let a=0;a<T.length;a++)na[a]=act[a]/(mx||1);
    this.chroma={c:ch,bass,act:na,m0:T[0].m,t:this.timeOf(end-4096)-this.lat};},
  takeOnsets(){const o=this.onsets;this.onsets=[];return o;}};
