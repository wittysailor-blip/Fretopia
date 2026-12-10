// A harsh phone-capture model for tuner tests (deterministic): a plucked-string model with a pluck point (every
// 1/beta-th partial missing), two slightly detuned polarisations (beating swells) and the guitar body's low resonances,
// then a phone: 8th-order low cut, low-tilted room noise, mains hum, and STFT Wiener noise suppression (floor -18 dB,
// noise from the 0.3 s lead-in; nsOn:false leaves it out, as a raw source does), which drops weak partials frame by frame. Used by tests/tuner_phone_test.js.
function rng(seed){let s=seed;return ()=>(s=(s*16807)%2147483647)/2147483647;}
function body(f,g){if(!g)return 1;const pk=(c,q)=>1/Math.sqrt(1+Math.pow(q*(f/c-c/f),2));return 1+(Math.pow(10,g/20)-1)*Math.max(pk(100,3),pk(200,2.5));}
function rms(x){let m=0;for(const v of x)m+=v*v;return Math.sqrt(m/x.length);}
function string(f0,{SR=44100,dur=3.5,B=1.2e-4,pk=-26,seed=1,beta=1/6,bodyDb=0}={}){const rnd=rng(seed),n=Math.floor(dur*SR),x=new Float32Array(n);
  for(let k=1;k<=24;k++){const fk=k*f0*Math.sqrt(1+B*k*k);if(fk>9000)break;const a=Math.abs(Math.sin(k*Math.PI*beta))/Math.pow(k,1.1)*body(fk,bodyDb);
    const tau=2.6/(1+.22*k),det=.25+rnd()*1.1,ph1=rnd()*6.28,ph2=rnd()*6.28,mix=.35+rnd()*.3;
    for(let i=0;i<n;i++){const t=i/SR,e=Math.exp(-t/tau)*Math.min(1,t/.004);x[i]+=a*e*((1-mix)*Math.sin(2*Math.PI*fk*t+ph1)+mix*Math.sin(2*Math.PI*(fk+det)*t+ph2));}}
  const k=Math.pow(10,pk/20)/rms(x.subarray(0,Math.floor(.2*SR)));const pad=Math.floor(.4*SR),o=new Float32Array(pad+n+Math.floor(.3*SR));for(let i=0;i<n;i++)o[pad+i]=x[i]*k;return o;}
function biq(x,fc,q,SR){const w=2*Math.PI*fc/SR,cs=Math.cos(w),al=Math.sin(w)/(2*q),a0=1+al,a1=-2*cs,a2=1-al,b0=(1+cs)/2,b1=-(1+cs),b2=b0;
  const y=new Float32Array(x.length);let x1=0,x2=0,y1=0,y2=0;for(let i=0;i<x.length;i++){const v=(b0*x[i]+b1*x1+b2*x2-a1*y1-a2*y2)/a0;x2=x1;x1=x[i];y2=y1;y1=v;y[i]=v;}return y;}
const hp8=(x,fc,SR)=>{for(const q of [.51,.60,.90,2.56])x=biq(x,fc,q,SR);return x;};
function fft(re,im){const n=re.length;for(let i=1,j=0;i<n;i++){let b=n>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
  for(let len=2;len<=n;len<<=1){const a=-2*Math.PI/len,wr=Math.cos(a),wi=Math.sin(a);for(let i=0;i<n;i+=len){let cr=1,ci=0;for(let k=0;k<len/2;k++){const ur=re[i+k],ui=im[i+k],vr=re[i+k+len/2]*cr-im[i+k+len/2]*ci,vi=re[i+k+len/2]*ci+im[i+k+len/2]*cr;
    re[i+k]=ur+vr;im[i+k]=ui+vi;re[i+k+len/2]=ur-vr;im[i+k+len/2]=ui-vi;const t=cr*wr-ci*wi;ci=cr*wi+ci*wr;cr=t;}}}}
function ns(x,SR,{floorDb=-18,over=2,lead=.3}={}){const N=512,H=256,win=new Float64Array(N);for(let i=0;i<N;i++)win[i]=Math.sqrt(.5-.5*Math.cos(2*Math.PI*i/N));
  const nb=N/2+1,noise=new Float64Array(nb);let nn=0;const y=new Float32Array(x.length),re=new Float64Array(N),im=new Float64Array(N),fl=Math.pow(10,floorDb/20);
  for(let s=0;s+N<=x.length;s+=H){for(let i=0;i<N;i++){re[i]=x[s+i]*win[i];im[i]=0;}fft(re,im);
    if(s+N<=lead*SR){for(let k=0;k<nb;k++)noise[k]+=re[k]*re[k]+im[k]*im[k];nn++;}
    for(let k=0;k<nb;k++){const p=re[k]*re[k]+im[k]*im[k],nk=nn?noise[k]/nn:0,g=Math.max(fl,1-over*nk/Math.max(p,1e-30));re[k]*=g;im[k]*=g;if(k>0&&k<N/2){re[N-k]*=g;im[N-k]*=g;}}
    for(let i=0;i<N;i++)im[i]=-im[i];fft(re,im);for(let i=0;i<N;i++)y[s+i]+=re[i]/N*win[i];}
  return y;}
function phone(x,{SR=44100,fc=220,nz=-58,hum=-56,noiseSeed=7,nsOn=true}={}){const rnd=rng(noiseSeed);let y=hp8(Float32Array.from(x),fc,SR);const n=y.length,g=Math.pow(10,nz/20)*Math.sqrt(3);let b=0;
  for(let i=0;i<n;i++){const w=(rnd()*2-1)*g;b=.97*b+.03*w*6;y[i]+=w*.5+b;}
  const h=Math.pow(10,hum/20)*Math.SQRT2;for(let i=0;i<n;i++){const t=i/SR;y[i]+=h*(Math.sin(2*Math.PI*50*t)+.5*Math.sin(2*Math.PI*100*t+1)+.3*Math.sin(2*Math.PI*150*t+2));}
  y=hp8(y,Math.min(fc,90),SR);return nsOn?ns(y,SR):y;}   // nsOn false: a raw source (UNPROCESSED / VOICE_RECOGNITION) with no noise suppression
/* the Android app's input: PCM16 from AudioRecord */
const pcm16=x=>Float32Array.from(x,v=>Math.max(-32768,Math.min(32767,Math.round(v*32768)))/32768);
module.exports={string,phone,pcm16};
