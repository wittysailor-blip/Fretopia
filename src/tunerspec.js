/* ===== Tuner engine (v43): spectral harmonic salience, after the six-string tuner reference specification =====
   Capture → resample to 44.1 kHz (streaming 33-tap windowed-sinc FIR) → 4,096-sample Hamming windows every 2,048,
   zero-padded 8,192-point FFT → 56-band ERB-style compression (whitening) → salience for 675 candidate fundamentals
   (36.7–492 Hz, 15 per semitone) summing up to 19 harmonics → recent peak + per-pitch masked background →
   note state machine (strong onset / pitch continuity / sustain) → 3-point parabolic refinement → string tracker
   (nearest target in Hz, confidence 0..17, Hz smoothing, median of 7, smoothed cents, per-string tolerance,
   in-tune counter per measurement).
   Pure computation: no DOM, no audio graph. Ear (listen.js) feeds it samples and copies its results out.
   Choices the reference leaves open are marked "open:". */
/* a module function, so a Web Worker can be built from its source (see Ear.tsFeed) */
function TunerSpecModule(){
  const FS=44100,N=4096,H=2048,L=8192,DT=H/FS,EPS=3.74e-23,B_W=52;
  /* ---------- real FFT (radix-2 complex, size L) ---------- */
  const rev=new Uint16Array(L),cs=new Float64Array(L/2),sn=new Float64Array(L/2);
  for(let i=0,j=0;i<L;i++){rev[i]=j;let b=L>>1;while(j&b){j^=b;b>>=1;}j|=b;}
  for(let i=0;i<L/2;i++){cs[i]=Math.cos(2*Math.PI*i/L);sn[i]=-Math.sin(2*Math.PI*i/L);}
  function fft(re,im){for(let i=0;i<L;i++){const j=rev[i];if(j>i){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t;}}
    for(let s=2;s<=L;s<<=1){const h=s>>1,st=L/s;for(let i=0;i<L;i+=s)for(let k=0;k<h;k++){const wr=cs[k*st],wi=sn[k*st],a=i+k,b=a+h,
      xr=re[b]*wr-im[b]*wi,xi=re[b]*wi+im[b]*wr;re[b]=re[a]-xr;im[b]=im[a]-xi;re[a]+=xr;im[a]+=xi;}}}
  /* ---------- fixed tables ---------- */
  const ham=new Float64Array(N);for(let n=0;n<N;n++)ham[n]=.54-.46*Math.cos(2*Math.PI*n/(N-1));
  const df=FS/L;
  const Eh=f=>21.36554*Math.log10(1+.004368*Math.max(f,0)),Fe=e=>228.93771*(Math.pow(10,.046804342*Math.max(e,0))-1);
  const NB=56,bands=[],e0=Eh(65);
  for(let b=0;b<NB;b++){const e=e0+b/2;bands.push({lo:Fe(e-1),c:Fe(e),hi:Fe(e+1)});}
  const K=Math.floor(bands[NB-1].hi/df)+1;                          // retained bins (1,136 at 44.1 kHz)
  const k0=Math.ceil(bands[0].lo/df);                                 // the lowest prefix is cleared
  const tri=bands.map(B=>{const ks=[],ws=[];for(let k=Math.max(k0,Math.ceil(B.lo/df));k<=Math.min(K-1,Math.floor(B.hi/df));k++){const f=k*df;
      const w=f<=B.c?(f-B.lo)/(B.c-B.lo):(B.hi-f)/(B.hi-B.c);if(w>0){ks.push(k);ws.push(w);}}return {ks,ws};});
  /* band gain at each bin: linear between band centres in Hz, held flat beyond the first and last centre */
  const gIdx=new Int16Array(K),gFr=new Float32Array(K);
  for(let k=0;k<K;k++){const f=k*df;let b=0;while(b<NB-1&&bands[b+1].c<f)b++;if(f<=bands[0].c){gIdx[k]=0;gFr[k]=0;}
    else if(b>=NB-1){gIdx[k]=NB-2;gFr[k]=1;}else{gIdx[k]=b;gFr[k]=(f-bands[b].c)/(bands[b+1].c-bands[b].c);}}
  /* candidate grid, harmonic intervals and weights, built per tuning range */
  function grid(minMidi,maxMidi){minMidi=Math.min(minMidi,40);maxMidi=Math.max(maxMidi,64);   // widened to the standard guitar notes
    const m37=Math.round(69+12*Math.log2(37/440)),base=Math.max(minMidi-14,Math.min(minMidi-6,m37)),cnt=15*(maxMidi-base+7);
    const f=new Float64Array(cnt);for(let i=0;i<cnt;i++)f[i]=440*Math.pow(2,(base+i/15-69)/12);
    const tab=[];for(let i=0;i<cnt;i++){const T=FS/f[i],nb=[];if(i>0)nb.push(FS/f[i-1]);if(i<cnt-1)nb.push(FS/f[i+1]);const d=Math.max(...nb.map(p=>Math.abs(T-p)));
      const lo=[],hi=[],w=[];for(let h=1;h<=19;h++){const up=h*L/Math.max(1,T-d/2);if(up>=K-1)break;const lw=h*L/(T+d/2);
        lo.push(Math.max(0,Math.min(K-1,Math.floor(lw))));hi.push(Math.max(0,Math.min(K-1,Math.floor(up))));w.push(.1*(f[i]+B_W)/(24.7*(1.4+4.37*h*f[i]/1000)));}
      tab.push({lo,hi,w,boost:Math.max(1,Math.min(1.1,1.1+(82.4-f[i])*.0012))});}
    return {f,tab,cnt,base};}
  /* ---------- resampler: streaming polyphase windowed sinc, rate → 44,100 (147 phases × 33 taps for 48 kHz) ---------- */
  function gcd(a,b){while(b){[a,b]=[b,a%b];}return a;}
  function resampler(rate){rate=Math.round(rate);if(rate===FS)return {push:x=>x,reset(){}};
    const g=gcd(FS,rate),P=FS/g,Q=rate/g,r=Math.min(1,P/Q),T=33,C=new Float64Array(P*T);
    for(let p=0;p<P;p++){let s=0;for(let j=0;j<T;j++){const u=r*(j+p/P-16),sc=Math.abs(u)<1e-9?1:Math.sin(Math.PI*u)/(Math.PI*u),v=r*sc*(.54-.46*Math.cos(2*Math.PI*j/32));C[p*T+j]=v;s+=v;}
      for(let j=0;j<T;j++)C[p*T+j]/=s;}
    let hist=new Float64Array(T),n=-1,m=0;            // n: index of the newest input sample; m: next output index
    const st={push(x){const out=[];for(let i=0;i<x.length;i++){hist.copyWithin(1,0,T-1);hist[0]=x[i];n++;
          while(true){const pos=Math.floor(Q*m/P);if(pos>n)break;if(pos===n){const p=(Q*m)%P;let a=0;for(let j=0;j<T;j++)a+=C[p*T+j]*hist[j];out.push(a);}m++;}}
        if(m>1e9){m-=P*1e6;n-=Q*1e6;}return Float32Array.from(out);},
      reset(){hist.fill(0);n=-1;m=0;}};return st;}
  /* ---------- the engine ---------- */
  function create(o={}){
    const S={a4:o.a4||440,midi:o.midi||[40,45,50,55,59,64],rate:o.rate||48000};
    let G=grid(Math.min(...S.midi),Math.max(...S.midi));
    const re=new Float64Array(L),im=new Float64Array(L),M=new Float64Array(K),W=new Float64Array(K),P_=new Float64Array(NB),gb=new Float64Array(NB);
    let sal,hist,flo,pref,rs,buf,fill,alpha,peak,valley,prevPitch,stable,below,locked,noteOn,lvRing,tIn,spH,beH,beFloor,forced,avoid,offT,offF,lastOnF,noteF,ringF;
    let bgN=0;
    const D_=new Float64Array(K),bgM=new Float64Array(K),lgBg=new Float64Array(K),k60=Math.ceil(60/df),k1500=Math.floor(1500/df);
    const arriving=new Float64Array(K);
    // A steady low tone can win the first salience vote before the peak
    // arbiter ever sees the pluck. Learn only persistent narrow peaks.
    // A ringing guitar decays or beats during this one-second interval.
    const lowEnd=Math.floor(600/df),lowMin=new Float64Array(lowEnd+1),
      lowMax=new Float64Array(lowEnd+1),runs=new Uint8Array(lowEnd+1),
      room=new Float64Array(lowEnd+5);
    let masking=false;
    function clearRoom(){runs.fill(0);room.fill(0);masking=false;}
    function removeDrone(){
      let floor=0;
      for(let k=k0;k<=lowEnd;k++){
        const v=M[k];
        if(!runs[k]||v<.94*lowMax[k]||v>1.06*lowMin[k]){
          lowMin[k]=lowMax[k]=v;runs[k]=1;
        }else{
          lowMin[k]=Math.min(lowMin[k],v);lowMax[k]=Math.max(lowMax[k],v);
          if(runs[k]<20)runs[k]++;
        }
        if(v<room[k]*.5)room[k]=0;
        if(!masking&&runs[k]===20&&v>1e-5&&v>M[k-1]&&v>=M[k+1]){
          for(let j=k-4;j<=k+4;j++)room[j]=Math.max(room[j],M[j]);
        }
        floor=Math.max(floor,room[k]);
      }
      if(!floor){masking=false;return;}
      // Keep the current analysis intact if it is already tracking a
      // clear note outside the stationary peaks.
      if(!masking&&tr.smoothHz&&!room[Math.round(tr.smoothHz/df)])return;
      // Preserve an isolated steady reference tone. Apply the mask only
      // while there is energy independently above the established floor.
      let fresh=false;
      for(let k=k0;k<=k1500;k++){
        if(M[k]>(room[k]||0)*1.3+.025*floor&&(masking||M[k]>5*bgM[k])){
          fresh=true;break;
        }
      }
      // A lock on the removed tone also carries a two-second veto on
      // its harmonics. Release it before judging the clean spectrum.
      if(fresh&&!masking&&room[Math.round(prevPitch/df)]>0){
        locked=noteOn=false;stable=null;prevPitch=noteF=ringF=0;
        offT=-9;offF=0;forced=null;avoid=0;peak=valley=0;
        tr.score=0;tr.sup=null;
      }
      masking=fresh;
      if(fresh)for(let k=k0;k<room.length;k++)if(room[k]>0)
        M[k]=Math.max(0,M[k]-1.3*room[k]);
    }
    let tr,softChange;
    function reset(){sal=new Float64Array(G.cnt);hist=new Float64Array(G.cnt);flo=new Float64Array(G.cnt);pref=new Float64Array(G.cnt+1);
      rs=resampler(S.rate);buf=new Float32Array(N);fill=0;alpha=0;peak=0;valley=0;prevPitch=0;stable=null;below=0;locked=false;noteOn=false;lvRing=[];tIn=0;
      spH=[];beH=[];beFloor=0;bgM.fill(0);lgBg.fill(0);bgN=0;forced=null;avoid=0;offT=-9;offF=0;lastOnF=0;noteF=0;ringF=0;
      tr={rec:[],miss:0,sup:null,supT:0,cand:null,det:null,prevDet:null,score:0,wasElig:false,smoothHz:null,med:[],held:null,smoothCents:null,cents:null,count:0,id:0,pluck:0,lastOn:false};
      clearRoom();softChange=null;api.last=null;api.str=null;}
    function targets(){return S.midi.map(m=>S.a4*Math.pow(2,(m-69)/12));}
    function tolFor(i){const m=S.midi[i];return m<=42?12:i===2?10:7;}
    /* one complete window → one measurement */
    function analyse(tEnd){
      for(let n=0;n<N;n++){re[n]=buf[n]*ham[n];im[n]=0;}for(let n=N;n<L;n++){re[n]=0;im[n]=0;}fft(re,im);
      let lv=0;for(let k=0;k<K;k++){M[k]=k<k0?0:Math.hypot(re[k],im[k])/L;lv+=M[k]*M[k];}
      removeDrone();
      lvRing.push(Math.sqrt(lv/K));if(lvRing.length>64)lvRing.shift();const micLevel=Math.max(...lvRing)*Math.sqrt(4*N);
      /* compression: each band's amplitude a → a^(1/3); the gain a^(1/3)/a is interpolated across bins */
      let mean=0;for(let b=0;b<NB;b++){const T=tri[b];let p=0;for(let j=0;j<T.ks.length;j++){const v=M[T.ks[j]];p+=T.ws[j]*v*v;}P_[b]=p;mean+=p;}mean/=NB;
      const p0=Math.max(1.0842022e-19,1e-4*mean);for(let b=0;b<NB;b++){const a=Math.sqrt(2/(N-1))*Math.sqrt(Math.max(P_[b],p0));gb[b]=Math.cbrt(a)/a;}
      for(let k=0;k<K;k++){const b=gIdx[k],fr=gFr[k];W[k]=M[k]*(gb[b]*(1-fr)+gb[Math.min(NB-1,b+1)]*fr);}
      /* salience */
      let g=0;for(let i=0;i<G.cnt;i++){const T=G.tab[i];let s=0;for(let h=0;h<T.w.length;h++){let mx=0;for(let k=T.lo[h];k<=T.hi[h];k++)if(W[k]>mx)mx=W[k];s+=T.w[h]*mx;}sal[i]=T.boost*s;if(sal[i]>sal[g])g=i;}
      /* Fretopia (v45): which relative of the winner is the note. Through a phone's low cut a low E keeps only its 3rd
         partial and up, and the salience can top out on a pitch whose partials overlap its own: E3 (shown as D, the
         nearest string), A, B or high e. The winner and its relatives (x1/4 .. x4, on or near a string) are scored by
         the share of the spectrum's clear peaks each one places on its partials (in the spirit of the two-way mismatch
         of Maher & Beauchamp, 1994, which counts unexplained peaks against a candidate): a low E's 247, 412 and 577 Hz
         rule out B; a real B explains everything a low E would, so it stays B. See arbitrate() */
      const REL=[1/4,1/3,1/2,2/3,3/4,4/3,3/2,2,3,4];g=arbitrate(g,REL,locked?prevPitch:0);   // never back onto the note still ringing (a B plucked over a low E)
      /* recent peak; masked background (open: alpha is moved toward its target after the history update) */
      peak=Math.max(sal[g],peak*Math.pow(2,-DT/10));
      const prot=new Uint8Array(G.cnt);for(const off of [-36,-24,-19,-12,-7,0,7,12,19,24,36]){const c=g+off*15;for(let i=Math.max(0,c-15);i<=Math.min(G.cnt-1,c+15);i++)prot[i]=1;}
      for(let i=0;i<G.cnt;i++)if(!prot[i])hist[i]=alpha*hist[i]+(1-alpha)*sal[i];alpha=.9*alpha+.1*Math.pow(2,-DT/5);
      pref[0]=0;for(let i=0;i<G.cnt;i++)pref[i+1]=pref[i]+hist[i];
      for(let i=0;i<G.cnt;i++){const a=Math.max(0,i-45),b=Math.min(G.cnt-1,i+45);flo[i]=(pref[b+1]-pref[a])/(b-a+1);}
      /* Fretopia addition: a second string plucked while another still rings louder. The reference releases a weak local
         note whenever a strong global one competes, so a soft A under a ringing low E stayed E. On a level rise (1.25x
         over the quietest of the last 3 windows, 4x over the floor) the energy that just arrived (this window minus 1.2x
         the quietest earlier one) is scored with the same harmonic tables; if that note is another string and brings at
         least 35% of its own partial energy new, the tracker locks to it ("forced") until it ends */
      let be=0;for(let k=k60;k<=k1500;k++)be+=M[k]*M[k];be=Math.sqrt(be);beFloor=beFloor?Math.max(1e-12,Math.min(be,beFloor*1.01)):be;
      const f=G.f,Tg=targets(),near=hz=>{let p=0;for(let s=1;s<Tg.length;s++)if(Math.abs(hz-Tg[s])<Math.abs(hz-Tg[p]))p=s;return p;};
      const offStr=hz=>{let d=1e9;for(const t of Tg)d=Math.min(d,Math.abs(1200*Math.log2(hz/t)));return d;};   // cents to the nearest string
      let nw=null,riseNow=1;
      if(beH.length>=3){let mi=0;for(let j=1;j<beH.length;j++)if(beH[j]<beH[mi])mi=j;const rise=be/Math.max(beH[mi],1e-12);riseNow=rise;
        if(rise>=1.25&&be>4*beFloor){const pre=spH[mi];for(let k=0;k<K;k++)D_[k]=Math.max(0,M[k]-1.2*pre[k]);
          let gn=-1,bs=0;for(let j=0;j<G.cnt;j++){const T=G.tab[j];let s2=0,hit=0;for(let h=0;h<T.w.length&&h<8;h++){let mx=0;for(let k=T.lo[h];k<=T.hi[h];k++)if(D_[k]>mx)mx=D_[k];s2+=T.w[h]*mx;if(mx>0)hit++;}
            s2*=T.boost;if(hit>=2&&s2>bs){bs=s2;gn=j;}}
          if(gn>=0){let fn=f[gn];const at=(A,hz)=>{const k=Math.round(hz/df);let v=0;for(let j=Math.max(1,k-1);j<=Math.min(K-1,k+1);j++)v=Math.max(v,A[j]);return v;};
            const dist=hz=>{let d=1e9;for(const t of Tg)d=Math.min(d,Math.abs(1200*Math.log2(hz/t)));return d;};
            for(const mm of [3,2]){const h2=fn/mm;if(h2<f[0])continue;let own=0,sh=0;for(let k=1;k<=8&&k*h2<1400;k++)(k%mm?(own+=at(D_,k*h2)):(sh+=at(D_,k*h2)));
              if(own>=(mm===3?1:.2)*sh||(mm===2&&dist(fn)>100&&dist(h2)<dist(fn)-100)){fn=h2;break;}}   // A2's weak fundamental makes it look like A3
            /* ...and the other way: if the new energy sits only on its even partials, the note is an octave up (a swelling
               partial of the ringing string, such as A's 3rd at 333 Hz, read as 167 Hz with partials 2 and 4) */
            if(locked&&prevPitch>0){const isH=hz=>[2,3,4].some(k=>Math.abs(1200*Math.log2(hz/(k*prevPitch)))<40);
              for(let u=0;u<2&&2*fn<=f[G.cnt-1];u++){let od=0,ev=0;for(let k=1;k<=8&&k*fn<1400;k++)(k%2?(od+=at(D_,k*fn)):(ev+=at(D_,k*fn)));
                if(od<.2*ev&&(isH(2*fn)||isH(4*fn)))fn*=2;else break;}}   // only onto a partial of the string still ringing
            let nE=0,aE=0;for(let k=1;k<=8&&k*fn<1400;k++){nE+=at(D_,k*fn);aE+=at(M,k*fn);}
            /* a pluck brings in several of its partials at once; one partial swelling (a beat) is not a new note */
            let parts=0,top=0;for(let k=1;k<=4&&k*fn<1400;k++)top=Math.max(top,at(M,k*fn));
            const rr=locked&&prevPitch>0?fn/prevPitch:0,intRel=rr>0&&Math.abs(rr-Math.round(rr))<.03&&Math.round(rr)>=1;
            const shared=hz=>locked&&prevPitch>0&&!intRel&&Math.abs(1200*Math.log2(hz/(Math.max(1,Math.round(hz/prevPitch))*prevPitch)))<40;   // v45: a partial of the ringing string swelling is not this note's
            const isPk=hz=>at(M,hz)>=3*at(bgM,hz);   // v45: and well over that bin's slow background: a steady hum (100, 150 Hz) the noise suppression lets through on and off is no partial
            for(let k=1;k<=4&&k*fn<1400;k++){const a=at(M,k*fn);if(a>.05*top&&at(D_,k*fn)>=.5*a&&!shared(k*fn)&&isPk(k*fn))parts++;}
            if(parts>=2)nw={f:fn,frac:aE>0?nE/aE:0,rise};}}}
      // A decaying loud string can mask the entire level rise. For a
      // softer neighbour require independent peaks in consecutive windows.
      let soft=null;
      const justReleased=!locked&&tEnd-offT<=DT*1.5&&tr.det!=null&&!forced;
      if((locked||justReleased)&&spH.length===3){
        const ringing=locked?prevPitch:offF,old=near(ringing),pre=spH[0];
        const next=riseNow>=1.03&&freshOpen(Tg,old,pre,ringing);
        if(next)nw={...next,rise:riseNow};
        else if(tr.det===old&&!nw){
          soft=freshOpen(Tg,old,pre,ringing,true);
          if(soft&&softChange&&Math.abs(1200*Math.log2(soft.f/softChange.f))<25)nw={...soft,rise:riseNow};
        }
      }
      softChange=soft;
      for(let k=0;k<K;k++)bgM[k]=bgM[k]>0?.95*bgM[k]+.05*M[k]:M[k];   // per-bin background: the level over about the last second
      /* v46: the steady background per bin: the log level averaged over about 4 s, learnt only while no note is on and
         not in the second after one ends, so it holds what the room keeps playing (mains hum, a fan's tone) and never a
         string. peaks() leaves out what doesn't stand 4x over it */
      if(stable==null&&tEnd-offT>1){const a=Math.max(1/(bgN+1),DT/4);for(let k=0;k<K;k++)lgBg[k]+=a*(Math.log(M[k]+1e-30)-lgBg[k]);bgN++;}
      spH.push(Float64Array.from(M));beH.push(be);if(spH.length>3){spH.shift();beH.shift();}
      const q=i=>sal[i]/Math.max(flo[i],EPS),r=i=>sal[i]/Math.max(peak,EPS),jump=i=>Math.abs(f[i]-prevPitch)/Math.max(f[i],EPS)>.04;
      const binOf=hz=>Math.max(0,Math.min(G.cnt-1,Math.round(15*12*Math.log2(hz/f[0]))));
      let i=g,onset=false,newStr=null;
      // Sometimes the first attack window already broke the old lock
      // before the new partials resolved. Keep the old string out of
      // the confirmation windows when the next analysis agrees.
      if(justReleased&&nw&&nw.frac>=.75&&
          Math.abs(near(nw.f)-tr.det)===1&&offStr(nw.f)<=60&&
          Math.abs(1200*Math.log2(prevPitch/nw.f))<60){
        avoid=offF;forced={f:nw.f};newStr=near(nw.f);
        i=binOf(nw.f);stable=2;below=0;valley=sal[i];onset=true;
      }
      if(nw&&nw.frac>=.35&&locked){const ps=near(prevPitch),ns=near(nw.f);let harm=false;for(const k of [2,3,4])if(Math.abs(1200*Math.log2(nw.f/(k*prevPitch)))<(offStr(nw.f)>100?80:40))harm=true;   // off-string and near a partial: wider (the grid pitch of new energy is coarse)
        const swell=offStr(nw.f)>60&&(()=>{const n=peaks();let mx=0;for(let j=0;j<n;j++){const c=Math.round(pkF[j]/df);let v=0;for(let k=Math.max(1,c-2);k<=Math.min(K-1,c+2);k++)v=Math.max(v,D_[k]);pkA[j]=v;mx=Math.max(mx,v);}   // the new energy at the spectrum's peaks
          return n>=2&&mx>0&&explained(prevPitch,n)>=.7;})();   // v45: the new energy is the ringing string's own partials swelling (a low E read as 158-166 Hz, shown as D)
        if(ns!==ps&&!swell&&(!harm||(nw.frac>=.75&&nw.rise>=1.6&&offStr(nw.f)<=100))){avoid=prevPitch;forced={f:nw.f};const c=binOf(nw.f);let l=c;for(let j=Math.max(0,c-8);j<=Math.min(G.cnt-1,c+8);j++)if(sal[j]>sal[l])l=j;
          i=l;stable=1;below=0;valley=sal[i];onset=true;newStr=ns;}}
      /* Fretopia: an attack must also raise the level (1.15x while a note is held). Otherwise, as a note fades, the
         onset valley follows it down and a string ringing along in sympathy (the A under a high e) passes as an attack */
      /* Fretopia: an attack at the 2nd, 3rd or 4th harmonic of the note still ringing is usually that note swelling
         (beating) with a weak fundamental (a low E through a phone's low cut is mostly its 3rd harmonic, B's pitch):
         it counts only if the energy that arrived is mostly new and at that pitch, as for a second string */
      const harmOf=(hz,base)=>{for(const k of [2,3,4])if(Math.abs(1200*Math.log2(hz/(k*base)))<40)return true;return false;};
      const tailOf=hz=>!locked&&offF>0&&tEnd-offT<2&&(harmOf(hz,offF)||harmOf(offF,hz))&&!(nw&&Math.abs(1200*Math.log2(nw.f/hz))<80);   // v45: a faded note's own partial coming back on a beat, unless several of its partials arrived at once (a pluck)
      const harmAtk=locked&&prevPitch>0&&harmOf(f[g],prevPitch)&&!(nw&&nw.frac>=.75&&nw.rise>=1.6&&Math.abs(1200*Math.log2(nw.f/f[g]))<60&&offStr(f[g])<=100);
      if(newStr!=null){/* taken above */}
      else if(q(g)>2&&r(g)>.4&&sal[g]>2*valley&&(!locked||riseNow>=1.15)&&!harmAtk&&!tailOf(f[g])&&!(forced&&near(f[g])===near(avoid))){i=g;stable=jump(i)&&!(stable!=null&&prevPitch>0&&harmOf(f[i],prevPitch))?1:(stable!=null?stable+1:2);   /* v45: a partial of the note being confirmed taking the lead isn't a new note */below=0;valley=sal[i];onset=true;if(forced&&near(f[g])!==near(forced.f)){forced=null;avoid=0;}}
      else{if(locked||forced){const span=forced?1.03:1.33;let l=-1;for(let j=0;j<G.cnt;j++)if(f[j]>=prevPitch/span&&f[j]<=prevPitch*span&&(l<0||sal[j]>sal[l]))l=j;
          if(l>=0){const different=l!==g,octave=Math.round(Math.abs(1200*Math.log2(f[g]/f[l]))/100)===12||harmOf(f[g],f[l]),weakLocal=sal[l]/Math.max(sal[g],EPS)<.8;   // Fretopia: the 3rd and 4th harmonic too
            if(!jump(l)&&(forced||!(different&&q(g)>2&&!octave&&weakLocal)))i=l;}}
        if(q(i)>=2&&r(i)>=.4)below=0;else below++;
        if((!jump(i)||!locked&&stable!=null&&prevPitch>0&&harmOf(f[i],prevPitch))&&q(i)>=1.3&&below<=86&&stable!=null)stable++;   // v45: same while confirming
        else if(q(i)>2&&r(i)>.4&&(tEnd-offT>1||riseNow>=1.25||Math.abs(1200*Math.log2(f[i]/Math.max(offF,1)))<60)&&!tailOf(f[i]))stable=jump(i)?1:2;   // v45: nor out of its own last partial (a low E's 3rd, B's pitch, after it fades)   // Fretopia: no new note out of a fading one without a rise
        else stable=null;
        valley=Math.min(valley,sal[i]);}
      /* Fretopia (v45): the note the state machine kept can still be a partial of the real note (a low E read as E3,
         shown as D, or as B): if a lower relative explains clearly more of the peaks, that is the note */
      /* Within a note that is already on, the pitch can't jump by an octave or a twelfth: a partial taking over (a low
         E's 2nd late in its ring, a G's sub-octave) goes back to the note's own pitch. A new note, before it is on, is
         arbitrated freely, except back onto the note that was ringing when it began */
      if(onset&&stable===1)ringF=locked?prevPitch:0;
      if(!forced&&stable!=null){
        if(noteOn&&noteF>0&&stable>5){const r=f[i]/noteF;for(const m of [2,3,4,1/2,1/3,1/4])if(Math.abs(1200*Math.log2(r/m))<40){const c=binOf(noteF);let l=c;for(let j=Math.max(0,c-7);j<=Math.min(G.cnt-1,c+7);j++)if(sal[j]>sal[l])l=j;i=l;break;}}
        else if(!noteOn||stable<=5){const j=arbitrate(i,[1/2,1/3,1/4,2,3,4],ringF);if(j!==i)i=j;}}
      prevPitch=f[i];const wasOn=noteOn;noteOn=locked=stable!=null&&stable>=5;if(stable==null){forced=null;avoid=0;}
      if(noteOn&&(!wasOn||stable===5))noteF=f[i];else if(!noteOn)noteF=0;
      if(wasOn&&!noteOn){offT=tEnd;offF=lastOnF;}if(noteOn)lastOnF=f[i];
      /* sub-bin pitch from the bin the state machine chose */
      let hz=f[i];if(i>0&&i<G.cnt-1&&sal[i]>sal[i-1]&&sal[i]>sal[i+1]){const a=sal[i-1],c=sal[i],b=sal[i+1],den=a-2*c+b,off=den?.5*(a-b)/den:0;
        if(Math.abs(off)<=.5)hz=f[i]+off*(f[i+1]-f[i-1])/2;}
      const fine=refine(hz);
      return {hz:fine||hz,grid:hz,fine:!!fine,forcedStr:forced?near(forced.f):null,newStr,oldStr:newStr!=null?near(avoid):null,rise:riseNow,noteOn,stable,onset:onset&&!wasOn||onset&&stable===1,rel:sal[i]/Math.max(flo[i],EPS),mic:micLevel,sal:sal[i],q:q(i),r:r(i),t:tEnd};}
    /* An earlier string can still dominate total level, particularly when
       adjacent open strings share a partial. Look for a new fundamental
       and an independently rising overtone away from the previous note. */
    function freshOpen(targets,old,pre,ringing,soft=false){
      // Keep a loud neighbour out of the local noise estimate used by peaks.
      // Leave the original spectrum untouched for cents and level checks.
      let top=0;
      if(soft){
        for(let k=k60;k<=k1500;k++){
          top=Math.max(top,M[k]);
          arriving[k]=Math.max(0,M[k]-1.2*pre[k]);
        }
      }
      const n=peaks(soft?arriving:M);
      const shared=hz=>{
        const h=Math.round(hz/ringing);
        return h>0&&Math.abs(1200*Math.log2(hz/(h*ringing)))<55;
      };
      const newFraction=j=>{
        const k=Math.round(pkF[j]/df);
        let past=0;
        for(let i=k-1;i<=k+1;i++)past=Math.max(past,pre[i],bgM[i]);
        return 1-past/Math.max(M[k],EPS);
      };
      for(let j=0;j<n&&pkA[j]>=.18;j++){
        const hz=pkF[j];
        const fraction=newFraction(j);
        if(shared(hz)||fraction<=.75)continue;
        const s=targets.findIndex(f=>Math.abs(1200*Math.log2(hz/f))<=(soft?60:90));
        if(s<0||s===old)continue;
        if(soft&&(Math.abs(s-old)!==1||M[Math.round(hz/df)]<.08*top))continue;
        for(let k=0;k<n&&pkA[k]>=.04;k++){
          const h=Math.round(pkF[k]/hz);
          if(h<2||h>8||shared(pkF[k])||Math.abs(1200*Math.log2(pkF[k]/(hz*h)))>30)continue;
          const frac=Math.min(fraction,newFraction(k));
          if(frac>.75)return {f:hz,frac};
        }
      }
      return null;
    }
    /* two-way mismatch arbiter (see analyse) */
    const pkF=new Float64Array(32),pkA=new Float64Array(32);
    function peaks(A=M){let n=0;const lo=Math.ceil(60/df),hi=Math.min(K-2,Math.floor(2500/df));let amax=0;for(let k=lo;k<=hi;k++)amax=Math.max(amax,A[k]);if(amax<=0)return 0;
      const cand=[];for(let k=lo;k<=hi;k++){if(!(A[k]>A[k-1]&&A[k]>=A[k+1]))continue;if(A[k]<amax*.01)continue;   // within 40 dB of the strongest
        let loc=0,c=0;for(let j=Math.max(1,k-24);j<=Math.min(K-1,k+24);j++){if(Math.abs(j-k)>3){loc+=A[j];c++;}}if(A[k]<3*loc/c)continue;   // 3x over its surroundings
        if(A===M&&bgN>5&&A[k]<4*Math.exp(lgBg[k]))continue;   // and over that bin's steady background (hum)
        const a=Math.log(A[k-1]+1e-30),m=Math.log(A[k]+1e-30),z=Math.log(A[k+1]+1e-30),den=a+z-2*m,off=den?(a-z)/(2*den):0;cand.push([(k+off)*df,A[k]]);}
      cand.sort((x,y)=>y[1]-x[1]);for(const [f_,a_] of cand.slice(0,24)){pkF[n]=f_;pkA[n]=a_/amax;n++;}return n;}
    /* explained amplitude: the share of the measured peaks (up to 1 kHz) lying within 30 cents of a partial of f0 */
    function explained(f0,n){let b=0;for(const c of [-20,-10,0,10,20])b=Math.max(b,explained1(f0*Math.pow(2,c/1200),n));return b;}   // the grid pitch can sit 20 cents off
    function explained1(f0,n){let ex=0,tot=0;for(let j=0;j<n;j++){if(pkF[j]>1000)continue;tot+=pkA[j];const h=Math.round(pkF[j]/f0);
        if(h>=1&&Math.abs(1200*Math.log2(pkF[j]/(h*f0*Math.sqrt(1+3e-5*h*h))))<30)ex+=pkA[j];}return tot>0?ex/tot:0;}
    /* up-check: is fL really m*fL? Its own partials (not multiples of m) inside the measured band are all but absent
       (at most one at 10% of the strongest, at least three under 3%): a G at its 1/2 pluck point has only odd partials,
       3, 5, 7 x 196 Hz, which are also 6, 10, 14 x 98 Hz; 98 Hz's own 294, 490, 686 Hz aren't there */
    const flBuf=new Float64Array(81);
    function localFloor(c){let n=0;for(let k=Math.max(1,c-40);k<=Math.min(K-1,c+40);k++)flBuf[n++]=M[k];const a=flBuf.subarray(0,n).sort();return a[n>>1];}
    function upCheck(fL,m,n){let lo=1e9,amax=0;for(let j=0;j<n;j++)lo=Math.min(lo,pkF[j]);for(let k=Math.ceil(60/df);k<=Math.min(K-2,Math.floor(2500/df));k++)amax=Math.max(amax,M[k]);
      let abs=0,pres=0;for(let h=1;h*fL<=1000;h++){if(h%m===0||h*fL<.95*lo)continue;const c=h*fL/df,r=Math.max(1,Math.round(c*.015));let v=0;
        for(let k=Math.max(1,Math.round(c)-r);k<=Math.min(K-1,Math.round(c)+r);k++)v=Math.max(v,M[k]);
        /* v46: "absent" also means no more than twice the local noise (the median level within +-40 bins): a soft note
           near the noise floor has no partial under 1.5% of its strongest, so the absent ones were never counted */
        const fl=localFloor(Math.round(c));if(v/amax<.015||v<2*fl)abs++;else if(v/amax>=.1&&v>=4*fl)pres++;}
      let up=0;for(let j=0;j<n;j++){const h=Math.round(pkF[j]/(m*fL));if(h>=1&&Math.abs(1200*Math.log2(pkF[j]/(h*m*fL)))<40&&pkA[j]>=.05)up++;}   // and the higher pitch's own partials are clearly there
      return abs>=3&&pres<=1&&up>=3;}
    /* ...or, up to 1.6 kHz, at least two clear peaks (5% of the strongest or more, 20% together) that the higher pitch
       can't place (60 cents from its partials) and the lower one places within 25 cents: a G at its 1/3 pluck point
       read as G4 leaves 980 and 1372 Hz (5 and 7 x 196) */
    function odd(fU,fL,n,weak){let c=0,a=0;const hz=(f,h)=>h*f*Math.sqrt(1+3e-5*h*h),top=weak?2000:1600,min=weak?.03:.05;
      for(let j=0;j<n;j++){if(pkF[j]>top||pkA[j]<min)continue;const hu=Math.max(1,Math.round(pkF[j]/fU)),hl=Math.max(1,Math.round(pkF[j]/fL));
        if(Math.abs(1200*Math.log2(pkF[j]/hz(fU,hu)))>=60&&Math.abs(1200*Math.log2(pkF[j]/hz(fL,hl)))<25){c++;a+=pkA[j];}}
      return c>=2&&a>=(weak?.08:.2);}   // weak: any measurable trace, enough to bring a far-off winner back onto a string
    function arbitrate(g,cands,excl=0){const f0=G.f[g],n=peaks();if(n<3)return g;const ex=hz=>excl>0&&Math.abs(1200*Math.log2(hz/excl))<60;
      for(const m of [2,3,4]){if(!cands.includes(m))continue;const f1=f0*m;if(f1>420)break;const T=targets();let d=1e9;for(const t of T)d=Math.min(d,Math.abs(1200*Math.log2(f1/t)));
        let d0=1e9;for(const t of T)d0=Math.min(d0,Math.abs(1200*Math.log2(f0/t)));
        if(d<=250&&d<=d0+50&&!ex(f1)&&upCheck(f0,m,n)){   /* never up off a string (A2 to A3) */const c=Math.max(0,Math.min(G.cnt-1,Math.round(15*12*Math.log2(f1/G.f[0]))));let l=c;for(let j=Math.max(0,c-7);j<=Math.min(G.cnt-1,c+7);j++)if(sal[j]>sal[l])l=j;arbLast={from:f0,to:G.f[l],up:m};return l;}}
      const T=targets(),dist=hz=>{let d=1e9;for(const t of T)d=Math.min(d,Math.abs(1200*Math.log2(hz/t)));return d;};
      const e0=explained(f0,n);let best=f0,be=e0;
      for(const r of cands){const f1=f0*r;if(f1<60||f1>420||dist(f1)>250||ex(f1))continue;const e=explained(f1,n);
        /* a lower pitch always explains at least as much, so it must explain clearly more (15% of the peak energy); a
           higher one must explain more too (5%), since a lower pitch whose odd partials are weak explains just as much */
        /* an open string is plucked near its pitch: a winner far from every string (over 150 cents: E3, A3, D4, G4) with
           an on-string relative (within 50 cents) is that string through a phone's low cut, if the relative explains as
           much (going up) or a little more (going down: a lower pitch places everything a higher one does) */
        const onStr=dist(best)>150&&dist(f1)<=50&&(f1>best?e>=be-.02:e>=be+.05||odd(best,f1,n,true));   // going down still needs a peak only the lower one places (a G tuned 300 cents flat is E3, not the low E)
        if(onStr||(f1<best?e>=be+.15||odd(best,f1,n):e>=be+.05)){be=e;best=f1;}}   // a tie stays with the salience (going up on missing partials is upCheck's job)
      if(best===f0)return g;
      const c=Math.max(0,Math.min(G.cnt-1,Math.round(15*12*Math.log2(best/G.f[0]))));let l=c;for(let j=Math.max(0,c-7);j<=Math.min(G.cnt-1,c+7);j++)if(sal[j]>sal[l])l=j;
      arbLast={from:f0,to:G.f[l],e0,be};return l;}
    let arbLast=null;
    /* Fretopia addition: the salience peak is flat-topped (neighbouring candidates pick the same FFT peaks), so on a low E
       it can sit anywhere within about ±20 cents. The cents come from the note's own partials 1..3 instead: each peak's
       frequency by a parabola through the log magnitudes of its three top bins (Hamming, 2x zero-padded), divided by k,
       weighted k^2 x SNR^2 (SNR against the quieter side half a partial away, at least 4). Partials 1..3 keep a stiff
       string's sharp upper partials out (under 1 cent on a low E). Returns null when no partial is clear. */
    function refine(f0,noAvoid,kMax=3){let sw=0,sf=0,best=0;
      for(let k=1;k<=kMax;k++){const c=k*f0/df;if(c+3>=K)break;const r=Math.max(2,Math.round(c*.03));let b=-1,bv=0;
        for(let j=Math.max(2,Math.round(c)-r);j<=Math.min(K-2,Math.round(c)+r);j++)if(M[j]>bv){bv=M[j];b=j;}
        if(b<0||M[b-1]>bv||M[b+1]>bv)continue;
        if(!noAvoid&&avoid>0&&Math.abs(k*f0/avoid-Math.round(k*f0/avoid))*avoid<2*df)continue;   // shared with the string still ringing
        let nz=1e9;for(const g of [c-f0/df/2,c+f0/df/2]){let v=0,n=0;for(let j=Math.round(g)-2;j<=Math.round(g)+2;j++)if(j>1&&j<K){v+=M[j];n++;}if(n)nz=Math.min(nz,v/n);}
        const snr=nz>0&&nz<1e9?bv/nz:99;if(snr<4)continue;
        const a=Math.log(M[b-1]+1e-30),m=Math.log(bv+1e-30),z=Math.log(M[b+1]+1e-30),den=a+z-2*m,off=den?(a-z)/(2*den):0,e=(b+off)*df/k/(k>3?Math.sqrt(1+1e-4*k*k):1);
        if(Math.abs(1200*Math.log2(e/f0))>30)continue;if(k<=3)best=Math.max(best,snr);const w=k*k*Math.min(snr,60)**2;sw+=w;sf+=w*e;}
      /* v45: a soft low E through a phone (its 1st and 2nd partials cut, the 3rd lost at a 1/3 pluck point) can leave
         nothing clear in 1..3: then partials 4..6 too, corrected for a typical wound string's stiffness (B = 1e-4) */
      if(kMax===3&&best<6&&4*f0/df+3<K){const r=refine(f0,noAvoid,6);if(r)return r;}
      return sw?sf/sw:avoid>0&&!noAvoid?refine(f0,true,kMax):null;}   // every partial shared (e over A, B over low E): use them
    /* ---------- string tracker: the last measurement of each input span ---------- */
    function track(m){const T=targets(),hz=Math.max(10,Math.min(1e4,m.hz)),cmax=Math.round(.74*FS/H);
      let p=0;for(let s=1;s<T.length;s++)if(Math.abs(hz-T[s])<Math.abs(hz-T[p]))p=s;     // nearest target in Hz; a tie keeps the first
      /* confidence: agreeing note-on +1 (a newly confirmed note credits its stable frames, open: up to 5), a conflicting
         note-on -2 when well over the background (rel > 2) else -1, note-off -1; 0..17; at 0 the detection clears */
      /* Fretopia: after a switch to a new string, the string that was ringing under it is set aside: once the new note
         fades, the old one (still ringing) doesn't take the tuner back unless it is plucked again (1.5x rise) or 4 s pass */
      if(m.newStr!=null){tr.sup=m.oldStr;tr.supT=m.t;}
      if(tr.sup!=null&&(m.t-tr.supT>4||(p===tr.sup&&m.rise>=1.5&&m.onset)))tr.sup=null;
      if(tr.sup!=null&&p===tr.sup&&p!==tr.det)m={...m,noteOn:false};
      if(m.forcedStr!=null&&p===m.forcedStr&&tr.cand!==p){tr.cand=p;tr.score=m.noteOn?4:0;if(m.noteOn)tr.det=p;}   // Fretopia: a new string under a ringing one
      if(m.noteOn&&m.fine&&m.stable>=5&&tr.det!=null&&p!==tr.det){
        tr.score=0;tr.cand=null;tr.rec=[];tr.miss=0;
      }
      if(m.noteOn){if(tr.cand==null||(tr.score===0&&tr.cand!==p)){tr.cand=p;tr.score=0;}
        if(p===tr.cand){tr.score+=(!tr.lastOn&&m.stable>=5)?Math.min(5,m.stable):1;if(tr.score>=1)tr.det=tr.cand;}
        else tr.score-=m.rel>2?2:1;}
      else tr.score-=1;
      tr.score=Math.max(0,Math.min(17,tr.score));if(tr.score===0){tr.det=null;tr.cand=null;}
      if(tr.det!==tr.prevDet&&tr.det!=null&&tr.prevDet!=null&&tr.sup==null){tr.sup=tr.prevDet;tr.supT=m.t;}   // any switch sets the previous string aside
      if(tr.det!==tr.prevDet){tr.smoothHz=null;tr.med=[];tr.held=null;tr.smoothCents=null;tr.cents=null;tr.count=0;tr.wasElig=false;if(tr.det!=null)tr.pluck++;}
      else if(m.onset&&m.noteOn&&tr.det===p&&tr.det!=null)tr.pluck++;                   // a re-pluck of the same string
      tr.prevDet=tr.det;
      /* Fretopia: only a precisely measured, steady reading moves the cents: the last 4 measurements (~0.19 s) within
         30 cents. A plucked string, or one being turned at a normal pace, holds that; a speaking voice glides far more
         (the reference has no gate against voices, which read about 1.7 times a second) */
      /* v45: a quiet pluck through a phone gives a precise reading only every other window or so; a window without one
         skips (two in a row are allowed) instead of restarting the count, or a soft string never shows at all */
      if(m.noteOn&&m.fine){tr.rec.push(m.hz);if(tr.rec.length>4)tr.rec.shift();tr.miss=0;}else if(m.noteOn&&++tr.miss<=2){}else{tr.rec=[];tr.miss=0;}
      const steady=tr.rec.length>=4&&1200*Math.log2(Math.max(...tr.rec)/Math.min(...tr.rec))<=30;
      const elig=m.noteOn&&m.fine&&steady&&tr.det!=null&&p===tr.det,skip=!elig&&tr.wasElig&&m.noteOn&&!m.fine&&tr.miss>0&&p===tr.det;   // skip: hold the live reading through a gap
      if(elig){const R4=tr.rec,dd=[];for(let j=1;j<R4.length;j++)dd.push(R4[j]-R4[j-1]);
        const turning=dd.length>=3&&(dd.every(v=>v>0)||dd.every(v=>v<0))&&Math.abs(1200*Math.log2(R4[R4.length-1]/R4[0]))>6;   // a peg being turned
        const r3=R4.slice(-3).sort((a,b)=>a-b),hm=turning?R4[R4.length-1]:r3[1];   // Fretopia: median of the last 3 steady readings, or the newest while turning
        const reset=!tr.wasElig||tr.smoothHz==null||Math.abs(1200*Math.log2(hm/tr.smoothHz))>70;const hz0=hz;{const hz=hm;
        if(reset){tr.smoothHz=hz;tr.med=[hz];}else{tr.smoothHz=turning?.4*tr.smoothHz+.6*hz:.75*tr.smoothHz+.25*hz;tr.med.push(hz);if(tr.med.length>7)tr.med.shift();}
        tr.held=null;const nc=1200*Math.log2(Math.max(tr.smoothHz,1)/Math.max(T[tr.det],1));
        tr.smoothCents=reset||tr.smoothCents==null||turning?nc:.5*tr.smoothCents+.5*nc;tr.cents=nc;
        tr.count=Math.max(0,Math.min(cmax,tr.count+(Math.abs(tr.smoothCents)<tolFor(tr.det)?1:-1)));}}
      else if(skip){}
      else if(tr.wasElig&&tr.det!=null&&tr.med.length){const s=[...tr.med].sort((a,b)=>a-b);tr.held=s[s.length>>1];tr.smoothCents=1200*Math.log2(tr.held/T[tr.det]);}
      tr.wasElig=elig||skip;tr.lastOn=m.noteOn;tr.id++;
      api.str={id:tr.id,det:tr.det,hz:elig||skip?tr.smoothHz:tr.held,cents:tr.det!=null?tr.smoothCents:null,live:elig||skip,tol:tr.det!=null?tolFor(tr.det):null,
        prog:tr.count/cmax,ok:tr.count/cmax>=.95,pluck:tr.pluck,noteOn:m.noteOn,cand:tr.cand,score:tr.score,raw:m};}
    /* feed samples at the capture rate; returns the span's last measurement (or null). gap: samples were lost just
       before x (the Android bridge drops blocks when the page falls behind): the half-filled window and the resampler's
       history are dropped, so no analysis window splices the audio before the gap onto the audio after it */
    function push(x,tEnd,gap){if(gap){fill=0;clearRoom();softChange=null;rs=resampler(S.rate);}const y=rs.push(x);let last=null;const t0=tEnd-x.length/S.rate;
      for(let k=0;k<y.length;k++){buf[fill++]=y[k];if(fill===N){last=analyse(t0+(k+1)/FS);buf.copyWithin(0,H);fill=N-H;}}
      if(last){api.last=last;track(last);}return last;}
    const api={push,reset,targets,tolFor,setA4(a){S.a4=a;},setRate(r){if(Math.round(r)!==S.rate){S.rate=Math.round(r);rs=resampler(S.rate);}},
      setTuning(midi){S.midi=midi;G=grid(Math.min(...midi),Math.max(...midi));reset();},get grid(){return G;},get sal(){return sal;},get W(){return W;},last:null,str:null};
    reset();return api;}
  return {create,resampler,FS,N,H};
}
const TunerSpec=TunerSpecModule();
/* The tuner engine off the page's main thread (v46). Inside the Android app every audio block reaches the page's main
   thread (the bridge can only deliver there), and that thread also draws the screen: an 8,192-point FFT and the
   675-candidate salience on it make animation and analysis wait on each other. tsClient runs the same engine in a Web
   Worker built from TunerSpecModule's source: the main thread copies each block across (transferred, not cloned) and
   gets the reading back. Where there is no Worker (or it fails to start), the same engine runs inline, as before.
   apply(m,str) gets each measurement and the tracker's state, in order; a reset drops results still in flight. */
function tsClient(rate,a4,apply){
  let ep=0,w=null,T=null;const c={str:null,worker:false};
  const inline=()=>{if(w){try{w.terminate();}catch(e){}w=null;}c.worker=false;T=TunerSpec.create({rate,a4});};
  const pick=m=>({noteOn:m.noteOn,hz:m.hz,mic:m.mic,t:m.t,q:m.q,grid:m.grid,onset:m.onset});
  try{
    if(typeof Worker!=='function'||typeof Blob!=='function'||typeof URL==='undefined'||!URL.createObjectURL)throw 0;
    if(!tsClient.url)tsClient.url=URL.createObjectURL(new Blob([`const TunerSpec=(${TunerSpecModule.toString()})();let T=null,ep=0;
      const pick=${pick.toString()};
      onmessage=e=>{const m=e.data;if(m.t==='init'){T=TunerSpec.create({rate:m.rate,a4:m.a4});ep=m.ep;return;}if(!T)return;
        if(m.t==='a4'){T.setA4(m.a4);return;}if(m.t==='reset'){T.reset();ep=m.ep;return;}
        if(m.t==='x'){T.setRate(m.rate);const r=T.push(m.x,m.tEnd,m.gap);if(r){const s=Object.assign({},T.str);delete s.raw;postMessage({ep,m:pick(r),s});}}};`],{type:'text/javascript'}));
    w=new Worker(tsClient.url);c.worker=true;
    w.onmessage=e=>{const d=e.data;if(d.ep!==ep)return;c.str=d.s;apply(d.m,d.s);};
    w.onerror=()=>inline();
    w.postMessage({t:'init',rate,a4,ep});
  }catch(e){inline();}
  c.feed=(d,t,gap,r)=>{rate=r||rate;
    if(w){const x=Float32Array.from(d);w.postMessage({t:'x',x,tEnd:t,gap:!!gap,rate},[x.buffer]);return;}
    T.setRate(rate);const m=T.push(d,t,gap);if(m){c.str=T.str;apply(pick(m),T.str);}};
  c.reset=()=>{ep++;c.str=null;if(w)w.postMessage({t:'reset',ep});else T.reset();};
  c.setA4=a=>{a4=a;if(w)w.postMessage({t:'a4',a4});else T.setA4(a);};
  c.close=()=>{ep++;if(w){try{w.terminate();}catch(e){}w=null;}};
  return c;}
