/* Guitar microphone conditioning. Work on a private copy, before pitch, onset and chord analysis.
   The two half-frames overlap with a sine analysis/synthesis window. The output keeps the time of
   the original samples. A quiet profile can bypass the overlap buffer after calibration. */
class GuitarInput {
  constructor(rate,reference=null) {
    this.rate=rate;
    this.reference=reference;
    this.H=1024;
    const h=this.H,n=2*h;
    this.fft=makeFFT(n);
    this.x=new Float32Array(n);
    this.re=new Float32Array(n);
    this.im=new Float32Array(n);
    this.win=Float32Array.from({length:n},(_,i)=>Math.sin(Math.PI*(i+.5)/n));
    this.tail=new Float32Array(h);
    this.out=new Float32Array(h);
    this.power=new Float32Array(h+1);
    this.noise=new Float32Array(h+1);
    this.levels=new Float32Array(19);
    this.history=Array.from({length:19},()=>new Float32Array(h+1));
    this.order=new Float32Array(19);
    this.reset();
  }
  reset() {
    this.x.fill(0);this.tail.fill(0);this.noise.fill(0);
    this.fill=this.H;this.first=true;this.used=0;this.row=0;
    this.ready=false;this.filtered=false;this.clipped=0;this.bypass=false;this.disc=false;this.invalid=0;
  }
  observe(energy) {
    const h=this.H;
    this.levels[this.row]=energy;
    this.history[this.row].set(this.power);
    this.row=(this.row+1)%19;
    if(++this.used<19)return;
    const s=this.order;
    s.set(this.levels);s.sort();
    if(s[17]>15.85*Math.max(1e-12,s[1]))return;
    this.ready=true;
    this.filtered=s[9]>1e-8;
    if(!this.filtered)return;
    for(let k=0;k<=h;k++){
      for(let i=0;i<19;i++)s[i]=this.history[i][k];
      s.sort();this.noise[k]=s[9];
    }
  }
  frame(end,learn,receiver) {
    const h=this.H,n=2*h,x=this.x,r=this.re,j=this.im,w=this.win;
    let energy=0,clips=0;
    for(let i=0;i<n;i++){
      energy+=x[i]*x[i];
      if(Math.abs(x[i])>=.999)clips++;
      r[i]=x[i];
    }
    if(clips>=n*.01)this.clipped++;
    if(this.reference)this.reference.clean(r);
    for(let i=0;i<n;i++)r[i]*=w[i];
    const eligible=!this.ready&&!this.first&&!this.reference?learn(end,n/this.rate):false;
    if(eligible===null)this.ready=true;
    if(eligible||this.filtered){
      j.fill(0);
      this.fft(r,j,false);
      for(let k=0;k<=h;k++)this.power[k]=r[k]*r[k]+j[k]*j[k];
      if(eligible&&!clips&&!this.invalid)this.observe(energy/n);
      if(this.filtered){
        for(let k=0;k<=h;k++){
          const p=this.power[k],floor=this.noise[k];
          const gain=Math.sqrt(Math.max(0,1-2.5*floor/(p+1e-18)));
          r[k]*=gain;j[k]*=gain;
          if(k&&k<h){r[n-k]*=gain;j[n-k]*=gain;}
        }
      }
      this.fft(r,j,true);
    }
    if(this.invalid)this.invalid--;
    for(let k=0;k<h;k++){
      this.out[k]=this.tail[k]+w[k]*r[k];
      this.tail[k]=w[k+h]*r[k+h];
    }
    if(!this.first)receiver.feed(this.out,end-h/this.rate,this.disc);
    if(!this.first)this.disc=false;
    this.first=false;
  }
  push(d,t,disc,receiver,learn) {
    if(disc){this.reset();this.disc=true;}
    if(this.bypass){receiver.feed(d,t,false);return;}
    const h=this.H;
    for(let i=0;i<d.length;i++){
      if(!Number.isFinite(d[i])){this.invalid=2;this.x[this.fill++]=0;}
      else this.x[this.fill++]=d[i];
      if(this.fill!==2*h)continue;
      this.frame(t-(d.length-i-1)/this.rate,learn,receiver);
      if(this.ready&&!this.filtered){
        const end=t-(d.length-i-1)/this.rate;
        receiver.feed(this.x.subarray(h),end,false);
        if(i+1<d.length)receiver.feed(d.subarray(i+1),t,false);
        this.bypass=true;return;
      }
      this.x.copyWithin(0,h);this.fill=h;
    }
  }
  close(){if(this.reference)this.reference.close();}
}

/* Additional residual echo check for audio rendered by this page. This tap is passive and has
   no output connection. Correlate the differences of low-pass filtered signals at reduced
   resolution, then refine the lag at the input rate and project out a scaled copy only when
   both checks agree. Ambiguous peaks and independent playing leave the signal unchanged. */
class SpeakerReference {
  static open(node,rate) {
    if(!node)return null;
    let tap;
    try{
      tap=node.context.createAnalyser();tap.fftSize=32768;
      const ref=new SpeakerReference(rate,node.context.sampleRate,tap,node);
      node.connect(tap);return ref;
    }catch(e){return null;}
  }
  constructor(rate,renderRate,tap,node) {
    this.rate=rate;this.node=node;this.tap=tap;this.ratio=renderRate/rate;
    this.history=new Float32Array(tap.fftSize);
    this.limit=Math.min(Math.round(.25*rate),Math.floor((tap.fftSize-2)/this.ratio)-2048);
    this.ref=new Float32Array(2048+this.limit);
    this.step=Math.max(1,Math.ceil(this.ref.length/4095));
    this.fft=makeFFT(4096);
    this.a=new Float32Array(4096);this.b=new Float32Array(4096);
    this.c=new Float32Array(4096);this.d=new Float32Array(4096);
    this.sum=new Float64Array(4097);
    this.removed=0;this.lastLag=null;
  }
  close(){try{this.node.disconnect(this.tap);}catch(e){}}
  clean(x) {
    const ref=this.ref,h=this.history,n=x.length,step=this.step;
    if(this.limit<step)return false;
    try{this.tap.getFloatTimeDomainData(h);}catch(e){return false;}
    let peak=0;
    for(let i=0;i<ref.length;i++){
      const pos=h.length-1-(ref.length-1-i)*this.ratio,k=Math.floor(pos),f=pos-k;
      ref[i]=h[k]+f*((h[k+1]||0)-h[k]);
      peak=Math.max(peak,Math.abs(ref[i]));
    }
    if(peak<.0001)return false;
    const {a,b,c,d,sum}=this;
    a.fill(0);b.fill(0);c.fill(0);d.fill(0);
    const len=Math.floor(n/step)-3,m=Math.floor(ref.length/step)-3;
    let e=0;
    for(let i=0;i<m;i++){
      const k=i*step;
      let dr=0,dx=0;
      for(let j=k;j<k+2*step;j++){
        dr+=ref[j+2*step]-ref[j];
        if(i<len)dx+=x[j+2*step]-x[j];
      }
      a[i]=dr;sum[i+1]=sum[i]+dr*dr;
      if(i<len){c[i]=dx;e+=dx*dx;}
    }
    if(e<1e-9)return false;
    this.fft(a,b,false);this.fft(c,d,false);
    for(let i=0;i<4096;i++){
      const z=a[i]*c[i]+b[i]*d[i];b[i]=b[i]*c[i]-a[i]*d[i];a[i]=z;
    }
    this.fft(a,b,true);
    let best=0,start=0;
    for(let i=0;i*step<=this.limit;i++){
      const score=Math.abs(a[i])/Math.sqrt(e*(sum[i+len]-sum[i])+1e-18);
      if(score>best){start=i*step;best=score;}
    }
    if(best<.5)return false;
    let xx=0;
    for(let i=0;i<n;i++)xx+=x[i]*x[i];
    let fit=0,gain=0,at=0;
    for(let pos=Math.max(0,start-step);pos<=Math.min(this.limit,start+step);pos++){
      let xy=0,yy=0;
      for(let i=0;i<n;i++){const y=ref[pos+i];xy+=x[i]*y;yy+=y*y;}
      const r2=xy*xy/(xx*yy+1e-18);
      if(r2>fit){fit=r2;gain=xy/(yy+1e-18);at=pos;}
    }
    if(fit<.64||Math.abs(gain)>4)return false;
    let runner=0;
    for(let i=0;i*step<=this.limit;i++){
      if(Math.abs(i*step-at)<.003*this.rate)continue;
      runner=Math.max(runner,Math.abs(a[i])/Math.sqrt(e*(sum[i+len]-sum[i])+1e-18));
    }
    if(best-runner<.08)return false;
    this.lastLag=this.limit-at;this.removed++;
    for(let i=0;i<n;i++)x[i]-=gain*ref[at+i];
    return true;
  }
}
