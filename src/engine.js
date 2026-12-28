/* ================= PlayChord audio processing engine (Part 2) =================
   Implements 02_AUDIO_PROCESSING_ENGINE.md for Fretopia: 44.1 kHz mono blocks → 4096-sample frames every
   1024 samples → normalized 8192-point spectrum → ERB whitening → harmonic salience on a 1/7-semitone grid →
   per-note values, noise floor, history, loudness, flux, RMS and the onset tensor (one FeatureFrame per hop).
   §5 crosstalk cancellation and §6 latency estimation are here too; they only run when a trusted playback
   reference with HARDWARE timing is supplied, so with ARRIVAL_ESTIMATE capture (browser and the current Android
   engine) they bypass, as the spec requires.
   Binary32 steps are emulated with Math.fround after every operation the spec separates.
   The whole module is one function so it can run in a Web Worker and in Node tests unchanged.            */
function PCEngineModule(){'use strict';
const f=Math.fround;
const FS=44100,W=4096,J=1024,F=8192,NB=56,HALF=F/2,NBIN=HALF+1;
const roundAway=x=>x<0?-Math.floor(-x+0.5):Math.floor(x+0.5);
const ARRIVAL_ESTIMATE=0,HARDWARE=1;
const PROFILES={guitar:{m0:35,m1:88,g:[1.24,0.0024,1.28]},bass:{m0:23,m1:67,g:[1.24,0.0024,1.28]},ukulele:{m0:55,m1:88,g:[1.24,0.0024,1.28]},
  keys:{m0:21,m1:108,g:[1,0,1]},voice:{m0:36,m1:84,g:[1,0,1]},chromatic:{m0:21,m1:108,g:[1.10,0.0012,1.10]}};

/* ---------- §4.1 window and FFT (float64 radix-2, components rounded to binary32) ---------- */
const WINDOW=(()=>{const w=new Float32Array(W);for(let n=0;n<W;n++)w[n]=f(0.54-0.46*Math.cos((n*6.283185307179586)/(W-1)));return w;})();
function makeFFT(n){const lev=Math.round(Math.log2(n)),cs=new Float64Array(n/2),sn=new Float64Array(n/2),rev=new Uint32Array(n);
  for(let i=0;i<n/2;i++){cs[i]=Math.cos(2*Math.PI*i/n);sn[i]=Math.sin(2*Math.PI*i/n);}
  for(let i=0;i<n;i++){let r=0,x=i;for(let b=0;b<lev;b++){r=(r<<1)|(x&1);x>>=1;}rev[i]=r;}
  return function(re,im){for(let i=0;i<n;i++){const j=rev[i];if(j>i){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t;}}
    for(let size=2;size<=n;size<<=1){const half=size>>1,step=n/size;for(let i=0;i<n;i+=size){for(let j=i,k=0;j<i+half;j++,k+=step){const c=cs[k],s=-sn[k],l=j+half,tr=re[l]*c-im[l]*s,ti=re[l]*s+im[l]*c;re[l]=re[j]-tr;im[l]=im[j]-ti;re[j]+=tr;im[j]+=ti;}}}};}
/* normalized magnitude spectrum of x[0..len-1]*win, zero padded to n: out[0..n/2] */
function magSpectrum(fft,n,x,win,len,re,im,out){for(let i=0;i<len;i++){re[i]=f(x[i]*win[i]);im[i]=0;}for(let i=len;i<n;i++){re[i]=0;im[i]=0;}fft(re,im);
  const h=n/2;out[0]=f(Math.abs(f(re[0]/n)));out[h]=f(Math.abs(f(re[h]/n)));for(let k=1;k<h;k++)out[k]=f(Math.hypot(f(re[k]/n),f(im[k]/n)));return out;}

/* ---------- §4.2 whitening bands ---------- */
const E32=hz=>f(f(Math.log10(f(f(Math.max(hz,0)*f(0.0043680001981556416))+1)))*f(21.36553955078125));
const H32=e=>f(f(f(Math.pow(10,f(Math.max(e,0)*f(0.04680434241890907))))-1)*f(228.93771362304688));
const BANDS=(()=>{const lower=new Float32Array(NB),center=new Float32Array(NB),upper=new Float32Array(NB);let e=E32(65);
  for(let j=0;j<NB;j++){lower[j]=H32(f(e-1));center[j]=H32(e);upper[j]=H32(f(e+1));e=f(e+0.5);}
  const fs=f(FS),lowCount=Math.floor(f(f(lower[0]/fs)*f(F)))+1,L=Math.min(HALF,Math.floor(f(f(upper[NB-1]/fs)*f(F)))+1);
  const binsPerHz=f(f(F)/fs),hzPerBin=f(fs/f(F)),lo=new Int32Array(NB),mid=new Int32Array(NB),hi=new Int32Array(NB),cb=new Int32Array(NB);
  for(let j=0;j<NB;j++){lo[j]=Math.floor(f(binsPerHz*lower[j]));mid[j]=Math.trunc(f(binsPerHz*center[j]));hi[j]=Math.floor(f(binsPerHz*upper[j]));cb[j]=roundAway(f(binsPerHz*center[j]));
    if(lo[j]<0||hi[j]>=L)throw new Error('band '+j+' outside the spectrum');}
  let prev=lowCount;for(let j=0;j<NB;j++){if(cb[j]<prev||cb[j]>L)throw new Error('band centres out of order');prev=cb[j];}
  return{lower,center,upper,lowCount,L,binsPerHz,hzPerBin,lo,mid,hi,cb,invWindow:f(1/f(W-1))};})();

/* ---------- §4.3 whitening: work (L copy, modified) → whitened, compressed bands ---------- */
function whiten(spec,work,resp,whitened,erbOut,energy){const B=BANDS,L=B.L;
  for(let k=0;k<L;k++)work[k]=spec[k];for(let k=0;k<B.lowCount-1;k++)work[k]=0;
  for(let j=0;j<NB;j++){const lo=B.lo[j],mid=B.mid[j],hi=B.hi[j],c=B.center[j];let en=0,hz=f(B.hzPerBin*f(lo+1));const rise=f(1/f(c-B.lower[j]));
    for(let k=lo+1;k<=mid;k++){const w=f(1-f(rise*f(c-hz))),sq=f(work[k]*work[k]);en=f(en+f(w*sq));hz=f(B.hzPerBin+hz);}
    hz=f(B.hzPerBin*f(mid+1));const fall=f(1/f(B.upper[j]-c));
    for(let k=mid+1;k<=hi;k++){const w=f(1-f(fall*f(hz-c))),sq=f(work[k]*work[k]);en=f(en+f(w*sq));hz=f(B.hzPerBin+hz);}
    energy[j]=en;}
  let total=0;for(let j=0;j<NB;j++)total=f(total+energy[j]);const floorE=Math.max(f(f(total/56)*f(0.0001)),Math.pow(2,-63));
  const gain=whiten.gain||(whiten.gain=new Float32Array(NB));
  for(let j=0;j<NB;j++){const amp=f(f(Math.sqrt(f(B.invWindow*Math.max(energy[j],floorE))))*f(1.4142135381698608)),cmp=f(Math.pow(amp,f(0.3333333432674408)));erbOut[j]=cmp;gain[j]=f(cmp/amp);}
  for(let k=0;k<B.lowCount;k++)resp[k]=0;
  let a=B.lowCount,ga=0;const seg=(b,gb)=>{if(b>a){const step=f(f(gb-ga)/f(b-a));let v=ga;for(let k=a;k<b;k++){resp[k]=v;v=f(v+step);}}a=b;ga=gb;};
  for(let j=0;j<NB;j++)seg(B.cb[j],gain[j]);seg(L,0);
  for(let k=0;k<L;k++)whitened[k]=f(work[k]*resp[k]);
  work[0]=work[1]=work[2]=0;}

/* ---------- §3 grid and §4.4 harmonic tables, cached per (profile, A4) ---------- */
const TABLES={};
function tables(profile,A4){const key=profile+'|'+A4;if(TABLES[key])return TABLES[key];const P=PROFILES[profile];if(!P)throw new Error('unknown profile '+profile);
  if(!(isFinite(A4)&&A4>=415&&A4<=466))throw new Error('tuning out of range');
  const m0=P.m0,m1=P.m1,D=m1-m0+1,G=7*D,freq=new Float32Array(G),period=new Float32Array(G),gain=new Float32Array(G),edges=new Float64Array(G-1);
  for(let i=0;i<G;i++){const m=m0+(i-3)/7;freq[i]=f(A4*Math.pow(2,(m-69)/12));}
  for(let i=0;i<G-1;i++)edges[i]=A4*Math.pow(2,(m0+(i-3+0.5)/7-69)/12);
  const fs=f(FS);for(let i=0;i<G;i++)period[i]=f(fs/freq[i]);
  const[bg,sl,mx]=P.g.map(f);for(let i=0;i<G;i++){const v=f(bg+f(f(f(82.4)-freq[i])*sl));gain[i]=Math.min(Math.max(v,1),mx);}
  const durMs=f(f(W*1000|0)/fs),beta=durMs>60?f(52):f(29),scale=durMs>60?f(0.3333333432674408):f(0.6666666865348816),L=BANDS.L;
  const lows=[],highs=[],wts=[],start=new Int32Array(G+1);
  for(let i=0;i<G;i++){start[i]=lows.length;const T=period[i],dL=i>0?Math.abs(f(period[i-1]-T)):0,dR=i+1<G?Math.abs(f(T-period[i+1])):0,delta=f(Math.max(dL,dR)*f(0.5));
    for(let h=1;h<=19;h++){const num=f(F*h|0),highReal=f(num/f(T-delta));if(highReal>=f(L-1))break;const low=roundAway(f(num/f(T+delta))),high=roundAway(highReal),
      hHz=f(f(fs*f(h))/T),bw=f(f(f(1.4)+f(f(hHz*f(4.37))/f(1000)))*f(24.7)),wt=f(f(f(0.1)*f(f(fs/T)+beta))*f(f(1)/bw));lows.push(low);highs.push(high);wts.push(wt);}}
  start[G]=lows.length;
  const t={profile,A4,m0,m1,D,G,freq,period,gain,edges,start,low:Int32Array.from(lows),high:Int32Array.from(highs),w:Float32Array.from(wts),scale,beta,durMs};
  TABLES[key]=t;return t;}
/* nearest grid index for a frequency: lower index on an exact midpoint, saturating at the ends */
function gridIndex(t,hz){if(!(hz>0&&isFinite(hz)))return -1;let lo=0,hi=t.edges.length;while(lo<hi){const m=(lo+hi)>>1;if(t.edges[m]<hz)lo=m+1;else hi=m;}return lo;}
function salience(t,wh,out){const{start,low,high,w,G,scale}=t;for(let i=0;i<G;i++){let v=0;for(let e=start[i];e<start[i+1];e++){let pk=wh[low[e]];for(let k=low[e]+1;k<=high[e];k++)if(wh[k]>pk)pk=wh[k];v=f(v+f(w[e]*pk));}out[i]=f(v*scale);}}

/* ---------- §5 crosstalk: sorted fixed windows ---------- */
function Win(cap){this.cap=cap;this.q=[];this.s=[];this.seq=0;}
Win.prototype={push(v){const it=[v,this.seq++];if(this.q.length===this.cap){const old=this.q.shift(),i=this.s.findIndex(x=>x[0]===old[0]&&x[1]===old[1]);this.s.splice(i,1);}this.q.push(it);
    let i=this.s.length;while(i>0&&(this.s[i-1][0]>v||(this.s[i-1][0]===v&&this.s[i-1][1]>it[1])))i--;this.s.splice(i,0,it);},
  get n(){return this.s.length;},Q(q){const N=this.s.length;if(!N)return null;const a=q*(N-1),i=Math.floor(a),z=a-i;return(1-z)*this.s[i][0]+z*this.s[Math.min(i+1,N-1)][0];},clear(){this.q=[];this.s=[];this.seq=0;}};
function Crosstalk(){const B=Math.ceil((FS/2)/150);this.B=B;this.reset();}
Crosstalk.prototype={reset(){const B=this.B;this.E=new Float64Array(B);this.g=new Float64Array(B);this.ready=new Uint8Array(B);this.bg=[];this.tr=[];for(let b=0;b<B;b++){this.bg.push(new Win(96));this.tr.push(new Win(64));}this.session=null;},
  newSession(){for(let b=0;b<this.B;b++){this.tr[b].clear();this.g[b]=0;this.ready[b]=0;}},
  band(k){return Math.min(this.B-1,Math.floor(k*FS/(150*F)));},
  center(b){return(150*b+Math.min(150*(b+1),FS/2))/2;},
  /* M, P: full spectra; calibrating: span labelled playback-only calibration */
  cancel(M,P,calibrating,sessionId,out){const B=this.B,a=tau=>Math.exp(-J/(FS*tau));if(calibrating&&sessionId!==this.session){if(this.session==null||sessionId>this.session){this.session=sessionId;this.newSession();}}
    const m=new Float64Array(B),p=new Float64Array(B),z=new Float64Array(B),cnt=new Float64Array(B),pk=new Float64Array(B).fill(-1),upd=new Uint8Array(B);
    for(let k=0;k<NBIN;k++){const b=this.band(k);m[b]+=M[k]*M[k];p[b]+=P[k]*P[k];cnt[b]++;if(P[k]>pk[b]){pk[b]=P[k];z[b]=P[k]*P[k];}}
    for(let b=0;b<B;b++){m[b]/=cnt[b];p[b]/=cnt[b];const al=z[b]>this.E[b]?a(0.030):a(0.400);this.E[b]=al*this.E[b]+(1-al)*z[b];
      if(z[b]<1e-10)this.bg[b].push(m[b]);const n=this.bg[b].n>=8?this.bg[b].Q(0.20):0;
      if(calibrating&&z[b]>=1e-10&&p[b]>=1e-12&&z[b]>=0.10*this.E[b]){const r=Math.max(0,m[b]-n)/p[b];if(r>=0&&r<16){this.tr[b].push(r);upd[b]=1;}}}
    const q=new Float64Array(B),wt=new Float64Array(B),rdy=new Uint8Array(B);for(let b=0;b<B;b++)if(this.tr[b].n>=8){rdy[b]=1;q[b]=this.tr[b].Q(0.25);wt[b]=this.tr[b].n;}
    for(let b=0;b<B;b++){if(!rdy[b]||!upd[b])continue;const nb=[];for(let x=Math.max(0,b-2);x<=Math.min(B-1,b+2);x++)if(rdy[x])nb.push([q[x],x,wt[x]]);nb.sort((u,v)=>u[0]-v[0]||u[1]-v[1]);
      const tot=nb.reduce((s,v)=>s+v[2],0);let acc=0,med=nb[0][0];for(const v of nb){acc+=v[2];if(acc>=tot/2){med=v[0];break;}}const goal=Math.min(16,Math.max(0,0.75*q[b]+0.25*med));
      if(!this.ready[b]){this.g[b]=goal;this.ready[b]=1;}else{const al=a(0.200);this.g[b]=al*this.g[b]+(1-al)*goal;}}
    let any=false;for(let b=0;b<B;b++)if(this.ready[b])any=true;if(!any){out.set(M);return false;}
    out[0]=M[0];let applied=false;const c0=this.center(0),cL=this.center(B-1);
    for(let k=1;k<NBIN;k++){const fr=k*FS/F;let h2;if(fr<=c0)h2=this.ready[0]?this.g[0]:0;else if(fr>=cL)h2=this.ready[B-1]?this.g[B-1]:0;else{let b=Math.min(B-2,Math.floor((fr-75)/150));while(b>0&&this.center(b)>fr)b--;while(b<B-2&&this.center(b+1)<fr)b++;
        const ga=this.ready[b]?this.g[b]:0,gb=this.ready[b+1]?this.g[b+1]:0,zz=(fr-this.center(b))/(this.center(b+1)-this.center(b));h2=ga+(gb-ga)*zz;}
      const pw=M[k]*M[k],pp=P[k]*P[k],sub=pp>=1e-12?Math.min(0.80*h2*pp,0.75*pw):0;out[k]=f(Math.sqrt(Math.max(0,pw-sub)));if(out[k]!==M[k])applied=true;}
    return applied;}};

/* ---------- §6 latency estimator on 512-sample short frames ---------- */
const SHORT=(()=>{const N=512,win=new Float32Array(N);for(let n=0;n<N;n++)win[n]=f(0.54-0.46*Math.cos((n*6.283185307179586)/(N-1)));
  const E64=hz=>Math.log10(Math.max(hz,0)*0.0043680001981556416+1)*21.36553955078125,e0=E64(180),e1=E64(6500),edges=[];for(let i=0;i<14;i++)edges.push(e0+(e1-e0)*i/13);
  const wts=[];for(let b=0;b<12;b++){const lo=edges[b],c=edges[b+1],hi=edges[b+2],w=new Float64Array(257);let s=0;for(let k=0;k<=256;k++){const e=E64(k*FS/N);w[k]=e<=lo||e>=hi?0:e<=c?(e-lo)/(c-lo):(hi-e)/(hi-c);s+=w[k];}if(!(s>0))throw new Error('empty latency band');wts.push({w,s});}
  return{N,win,wts,fft:makeFFT(N)};})();
function Latency(){this.full();}
Latency.prototype={reset(){this.prevY=null;this.mean=[new Float64Array(12),new Float64Array(12)];this.hist=new Array(88).fill(null);this.acc=[];for(let l=0;l<=86;l++)this.acc.push([0,0,0,0]);this.pairs=0;this.lastN=null;},
  full(){this.reset();this.locked=false;this.delay=0;this.lastAccepted=null;this.conf=0;this.holdUntil=0;this.pendingCount=0;this.lastPending=null;this.suspect=false;},
  bandY(x){const S=SHORT,re=new Float64Array(S.N),im=new Float64Array(S.N),mag=new Float32Array(S.N/2+1);magSpectrum(S.fft,S.N,x,S.win,S.N,re,im,mag);
    const y=new Float64Array(12);for(let b=0;b<12;b++){const{w,s}=S.wts[b];let p=0;for(let k=0;k<=256;k++)if(w[k])p+=w[k]*mag[k]*mag[k];y[b]=Math.log1p((p/s)/1e-10);}return y;},
  /* one complete pair of short frames at short index n; returns an evaluation event or null */
  pair(n,mic,play){if(this.lastN!=null&&n!==this.lastN+1)this.reset();this.lastN=n;const mY=this.bandY(mic),pY=this.bandY(play);this.pairs++;
    if(!this.prevY){this.prevY=[mY,pY];return null;}const a=Math.exp(-256/(44100*0.250)),rho=Math.exp(-256/(44100*0.750)),v=[new Float64Array(12),new Float64Array(12)];
    [mY,pY].forEach((y,s)=>{for(let b=0;b<12;b++){const d=y[b]-this.prevY[s][b];v[s][b]=d-this.mean[s][b];this.mean[s][b]=a*this.mean[s][b]+(1-a)*d;}});this.prevY=[mY,pY];
    const dot=(x,y)=>{let s=0;for(let b=0;b<12;b++)s+=x[b]*y[b];return s;};this.hist[n%88]={n,v:v[1],norm:dot(v[1],v[1])};const mn=dot(v[0],v[0]);
    for(let l=0;l<=86;l++){const A=this.acc[l];for(let i=0;i<4;i++)A[i]*=rho;const row=n>=l?this.hist[(n-l)%88]:null;if(row&&row.n===n-l&&Math.min(mn,row.norm)>1e-8){A[0]+=dot(v[0],row.v);A[1]+=mn;A[2]+=row.norm;A[3]+=1;}}
    if(this.pairs>=120&&this.pairs%16===0)return this.evaluate(this.select(),n);return null;},
  select(){const r=[];for(let l=0;l<=86;l++){const[xy,xx,yy,s]=this.acc[l];r.push(s>=24&&xx>1e-10&&yy>1e-10?Math.max(-1,Math.min(1,xy/Math.sqrt(xx*yy))):null);}
    let best=-1;for(let l=0;l<=86;l++)if(r[l]!=null&&(best<0||r[l]>r[best]))best=l;if(best<0)return{valid:false,r};let r2=0;for(let l=0;l<=86;l++)if(r[l]!=null&&Math.abs(l-best)>2&&r[l]>r2)r2=r[l];
    const ok=r[best]>=0.55&&r[best]-r2>=0.10;return{valid:ok,lag:best,r:r[best],r2,samples:256*best,confidence:ok?Math.max(0,Math.min(1,r[best]))*Math.max(0,Math.min(1,(r[best]-r2)/0.25)):0};},
  evaluate(c,n){if(this.lastAccepted!=null&&n-this.lastAccepted>=172){this.locked=false;this.pendingCount=0;this.suspect=false;}
    if(!c.valid){this.pendingCount=0;return{kind:'none',c};}
    const lock=()=>{this.delay=c.samples;this.lastAccepted=n;this.conf=c.confidence;this.holdUntil=n+86;this.pendingCount=0;this.suspect=false;this.locked=true;};
    if(!this.locked){lock();return{kind:'lock',c};}
    if(Math.abs(c.samples-this.delay)<=512){this.delay+=0.15*(c.samples-this.delay);this.lastAccepted=n;this.conf=c.confidence;this.pendingCount=0;this.suspect=false;return{kind:'track',c};}
    this.suspect=true;if(n<this.holdUntil){this.pendingCount=0;return{kind:'hold',c};}
    if(!this.pendingCount||Math.abs(c.samples-this.lastPending)>256)this.pendingCount=0;this.lastPending=c.samples;this.pendingCount++;
    if(this.pendingCount===3){lock();return{kind:'relock',c};}return{kind:'pending',c};},
  valid(){return this.locked&&!this.suspect;}};

/* clipped neighbours j-1..j+1 of a lag-difference array: positive max, or positive mean over valid neighbours */
function winDiff(a,mean){const D=a.length,o=new Float32Array(D);for(let j=0;j<D;j++){let m=0,s=0,c=0;for(let q=Math.max(0,j-1);q<=Math.min(D-1,j+1);q++){const v=Math.max(0,a[q]);m=Math.max(m,v);s+=v;c++;}o[j]=mean?s/c:m;}return o;}
/* ---------- §1 framing + §7 features ---------- */
/* Direct spectral support for guitar voicings. Interpolate local peaks in the existing
   working spectrum. Skip peaks more than 38 cents from a pitch centre.
   Only the per-pitch maxima cross the worker boundary. */
function guitarPeaks(C,t,A4){
  const peaks=new Float32Array(t.D),end=Math.min(HALF,Math.ceil(A4*2**((t.m1+1-69)/12)*F/FS)+1);
  let max=0;
  for(let k=2;k<end;k++){
    const a=C[k-1],y=C[k],b=C[k+1];if(!(y>a&&y>=b))continue;
    const bin=k+.5*(b-a)/(2*y-a-b),pitch=69+12*Math.log2(bin*FS/(F*A4)),m=Math.round(pitch);
    if(Math.abs(pitch-m)>.38||m<38||m<t.m0||m>t.m1)continue;
    peaks[m-t.m0]=Math.max(peaks[m-t.m0],y);max=Math.max(max,y);
  }
  if(max>0)for(let j=0;j<t.D;j++)peaks[j]/=max;
  return peaks;
}
function Engine(opts={}){this.profile=opts.profile||'guitar';this.A4=opts.A4||440;this.t=tables(this.profile,this.A4);const L=BANDS.L,G=this.t.G,D=this.t.D;
  this.ring=new Float32Array(W);this.x=new Float32Array(W);this.re=new Float64Array(F);this.im=new Float64Array(F);this.M=new Float32Array(NBIN);this.C=new Float32Array(NBIN);
  this.work=new Float32Array(L);this.resp=new Float32Array(L);this.wh=new Float32Array(L);this.en=new Float32Array(NB);
  this.state=new Float32Array(G);this.P=new Float32Array(G);this.hist=[];for(let i=0;i<4;i++)this.hist.push({tag:null,note:[new Float32Array(D),new Float32Array(D)],erb:new Float32Array(NB),loud:0});
  this.tensor=new Float32Array(11*NB*2);this.gen=null;this.rev=null;this.epoch=0;this.pendingDisc=false;this.onFrame=opts.onFrame||null;this.crosstalk=new Crosstalk();this.diag={invalid:0,stale:0,frames:0};this.reset();}
Engine.prototype={
  reset(){this.w=0;this.fill=0;this.hop=0;this.nextExpected=null;this.alpha=0;this.state.fill(0);this.tensor.fill(0);this.seq=0;for(const h of this.hist)h.tag=null;this.epoch++;this.firstInEpoch=true;this.crosstalk.reset();},
  configure(profile,A4){if(profile===this.profile&&(A4||440)===this.A4)return;const t=tables(profile,A4||440);this.profile=profile;this.A4=A4||440;this.t=t;const G=t.G,D=t.D;
    this.state=new Float32Array(G);this.P=new Float32Array(G);for(const h of this.hist){h.note=[new Float32Array(D),new Float32Array(D)];}this.reset();},
  /* b: {samples, firstOutputFrame, generation, firstFrameTimeNs, timingQuality, anchorRevision, discontinuityBefore} */
  onBlock(b){const x=b.samples,n=x?x.length:0;
    if(!(Number.isSafeInteger(b.firstOutputFrame)&&b.firstOutputFrame>=0&&Number.isSafeInteger(b.generation)&&Number.isFinite(b.firstFrameTimeNs)&&Number.isSafeInteger(b.anchorRevision||0))){this.diag.invalid++;this.pendingDisc=true;return;}
    if(this.gen!=null&&b.generation<this.gen){this.diag.stale++;return;}
    if(this.gen===b.generation&&this.rev!=null&&(b.anchorRevision||0)<this.rev){this.diag.stale++;return;}
    if(!Number.isSafeInteger(b.firstOutputFrame+n)){this.diag.invalid++;this.pendingDisc=true;return;}
    for(let i=0;i<n;i++){const v=x[i];if(!(v===v&&Math.abs(v)<=8)){this.diag.invalid++;this.pendingDisc=true;return;}}
    if(n===0){if(b.discontinuityBefore)this.pendingDisc=true;return;}
    const disc=b.discontinuityBefore||this.pendingDisc;this.pendingDisc=false;
    if(b.generation!==this.gen||disc||(this.nextExpected!=null&&b.firstOutputFrame!==this.nextExpected)){this.gen=b.generation;this.reset();this.disc=true;}
    if(this.rev!=null&&(b.anchorRevision||0)>this.rev)this.crosstalk.reset();this.rev=b.anchorRevision||0;
    this.anchor={frame:b.firstOutputFrame,ns:b.firstFrameTimeNs,q:b.timingQuality|0,rev:this.rev,gen:this.gen};
    for(let i=0;i<n;i++){this.ring[this.w]=x[i];this.w=(this.w+1)%W;let ready;if(this.fill<W){this.fill++;ready=this.fill===W;}else{this.hop++;ready=this.hop===J;}
      if(ready){this.hop=0;const end=b.firstOutputFrame+i+1,s=end-W;for(let k=0;k<W;k++)this.x[k]=this.ring[(this.w+k)%W];this.frame(s);}}
    this.nextExpected=b.firstOutputFrame+n;},
  T(q2){/* q2: twice the sample ordinal (half-sample precision) */const a=this.anchor;return a.ns+roundAway(((q2-2*a.frame)*1e9)/(2*FS));},
  frame(s,playback){const t=this.t,G=t.G,D=t.D,M=magSpectrum(FFT8192,F,this.x,WINDOW,W,this.re,this.im,this.M);
    let C=this.C,playbackValid=false,applied=false;
    if(playback&&playback.P){playbackValid=true;applied=this.crosstalk.cancel(M,playback.P,!!playback.calibrating,playback.session,C);}else C.set(M);
    /* with no playback reference the working spectrum is a copy of the mic spectrum: analyse it once and copy the
       result for the raw pass (separate buffers, as the worker transfers them) */
    const same=!applied;
    const pass=[];for(const src of(same?[C]:[C,M])){const erb=new Float32Array(NB);whiten(src,this.work,this.resp,this.wh,erb,this.en);const raw=new Float32Array(G),boost=new Float32Array(G),note=new Float32Array(D);
      salience(t,this.wh,raw);for(let i=0;i<G;i++)boost[i]=f(raw[i]*t.gain[i]);for(let j=0;j<D;j++){let m=boost[7*j];for(let k=1;k<7;k++)if(boost[7*j+k]>m)m=boost[7*j+k];note[j]=m;}
      let loud=0;for(let b=0;b<NB;b++)loud+=erb[b];pass.push({raw,boost,note,erb,loud:f(loud)});}
    if(same){const p=pass[0];pass.push({raw:p.raw.slice(),boost:p.boost.slice(),note:p.note.slice(),erb:p.erb.slice(),loud:p.loud});}
    const r0=pass[0].raw;let pk=-1,pv=0;for(let i=0;i<G;i++)if(r0[i]>pv){pv=r0[i];pk=i;}
    /* adaptive noise floor */
    const mask=new Uint8Array(G);if(pk>=0)for(const h of[-36,-24,-19,-12,-7,0,7,12,19,24,36]){const c=pk+7*h;for(let i=Math.max(0,c-4);i<=Math.min(G-1,c+4);i++)mask[i]=1;}
    const d=f(J/FS),aT=f(Math.pow(2,f(d/f(-5)))),al=this.alpha,om=f(1-al);for(let i=0;i<G;i++)if(!mask[i])this.state[i]=f(f(al*this.state[i])+f(om*r0[i]));
    let acc=0;for(let i=0;i<G;i++){acc=f(acc+this.state[i]);this.P[i]=acc;}const floor=new Float32Array(G);
    for(let i=0;i<G;i++){const lo=Math.max(0,i-22),hi=Math.min(G-1,i+21);floor[i]=Math.max(0,f(f(this.P[hi]-this.P[lo])/(hi-lo)));}
    this.alpha=f(f(f(0.9)*this.alpha)+f(f(0.1)*aT));
    /* history */
    const seq=this.seq,ep=this.epoch,row=k=>{const h=this.hist[((seq-k)%4+4)%4];return seq-k>=0&&h.tag&&h.tag[0]===seq-k&&h.tag[1]===ep?h:null;},h1=row(1),h3=row(3);
    const diff=(prev)=>[0,1].map(p=>{const out=new Float32Array(D);if(prev)for(let j=0;j<D;j++)out[j]=f(pass[p].note[j]-prev.note[p][j]);return out;});
    const nd1=diff(h1),nd3=diff(h3),win=(dd,mean)=>dd.map(a=>winDiff(a,mean));
    let flux=0;if(h3){for(let b=0;b<NB;b++)flux+=Math.max(0,pass[0].erb[b]-h3.erb[b]);flux/=Math.max(1e-6,h3.loud);}
    let mdb=-1;if(h1){let best=0;for(let j=0;j<D;j++)if(nd1[0][j]>best){best=nd1[0][j];mdb=j;}}
    const slot=this.hist[seq%4];slot.tag=[seq,ep];slot.note[0].set(pass[0].note);slot.note[1].set(pass[1].note);slot.erb.set(pass[0].erb);slot.loud=pass[0].loud;
    /* onset tensor: shift rows toward the oldest end, append [erb0,erb1] */
    this.tensor.copyWithin(0,NB*2);for(let b=0;b<NB;b++){this.tensor[(10*NB+b)*2]=pass[0].erb[b];this.tensor[(10*NB+b)*2+1]=pass[1].erb[b];}
    /* midrange and RMS */
    let mp=0,ms=0,mc=0;for(let n=Math.max(39,t.m0);n<=Math.min(78,t.m1);n++)for(let k=0;k<7;k++){const v=r0[7*(n-t.m0)+k];mp=Math.max(mp,v);ms+=v*v;mc++;}
    const rms=A=>{let e=A[0]*A[0]+A[HALF]*A[HALF];for(let k=1;k<HALF;k++)e+=2*A[k]*A[k];return f(Math.sqrt((F/W)*e));};
    const a=this.anchor,fr={profile:this.profile,midiMin:t.m0,midiMax:t.m1,tuningA4:this.A4,G,D,
      rawSalience:[pass[0].raw,pass[1].raw],boostedSalience:[pass[0].boost,pass[1].boost],erb:[pass[0].erb,pass[1].erb],note:[pass[0].note,pass[1].note],noiseFloor:floor,
      spectrumDown:(()=>{const o=new Float32Array(2049);for(let j=0;j<=2048;j++)o[j]=M[2*j];return o;})(),loudness:[pass[0].loud,pass[1].loud],loudnessScale:Math.max(1e-6,pass[0].loud),normalizedLoudness:pass[0].loud/(pass[0].loud+0.1),
      fluxScaled:flux,noteDiff1:nd1,noteDiff3:nd3,maxWindowDiff1:win(nd1,false),meanWindowDiff1:win(nd1,true),maxWindowDiff3:win(nd3,false),meanWindowDiff3:win(nd3,true),maxDiffBin:mdb,maxSalienceBin:pk,
      midrangePeak:mp,midrangeMeanSquare:mc?ms/mc:0,rawMicRms:rms(M),residualMicRms:rms(C),playbackValid,cancellationApplied:applied,alignmentDelaySamples:null,alignmentConfidence:null,
      frameStart:s,timeStartNs:this.T(2*s),timeCenterNs:this.T(2*s+W-1),timeEndExclusiveNs:this.T(2*(s+W)),generation:a.gen,processingEpoch:ep,anchorRevision:a.rev,timingQuality:a.q,
      discontinuityBefore:this.firstInEpoch,deliveryGapBefore:false,historyValid1:!!h1,historyValid3:!!h3,frameSequence:seq,onsetTensor:this.tensor.slice(),validRowCount:Math.min(seq+1,11)};
    if(this.profile==='guitar')fr.peaks=guitarPeaks(C,t,this.A4);
    this.firstInEpoch=false;this.seq++;this.diag.frames++;if(this.onFrame)this.onFrame(fr);return fr;}};
const FFT8192=makeFFT(F);
return{Engine,winDiff,tables,gridIndex,BANDS,WINDOW,makeFFT,magSpectrum,whiten,salience,Crosstalk,Latency,Win,FS,W,J,F,PROFILES,ARRIVAL_ESTIMATE,HARDWARE,roundAway,E32,H32};}
if(typeof module!=='undefined'&&module.exports)module.exports=PCEngineModule;
