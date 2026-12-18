/* Streaming guitar spectrum. Use the same sample clock for arbitrary
   capture blocks and for offline recordings. See tests/transcription.md. */
function guitarSpectrum(sr,frame){
  const size=2*Math.round(.036*sr),half=size/2,hop=Math.round(.015*sr);
  const n=2**Math.ceil(Math.log2(size)),step=sr/n,fft=makeFFT(n),window=hann(size);
  const ring=new Float32Array(size),re=new Float32Array(n),im=new Float32Array(n);
  const mag=new Float32Array(n/2);
  let pos=0,next=half;
  function analyse(){
    const t=(pos-half)/sr;
    let energy=0;
    for(let i=0;i<size;i++){
      const v=ring[(pos+i)%size]*window[i];
      re[i]=v;
      energy+=v*v;
    }
    const rms=Math.sqrt(energy/(.375*size));
    if(!(rms>.001))return frame(t,[]);
    re.fill(0,size);
    im.fill(0);
    fft(re,im);
    const scale=4/size;
    let peak=0;
    for(let k=0;k<mag.length;k++){
      mag[k]=scale*Math.sqrt(re[k]*re[k]+im[k]*im[k]);
      if(k*step>74&&mag[k]>peak)peak=mag[k];
    }
    if(peak<.35*rms)return frame(t,[]);
    const at=hz=>mag[Math.round(hz/step)]||0;
    const peaks=[];
    for(let k=2;k*step<1420;k++){
      const a=mag[k];
      if(a<peak*.055||a<mag[k-1]||a<=mag[k+1])continue;
      const l=Math.log(Math.max(1e-9,mag[k-1])/a),r=Math.log(Math.max(1e-9,mag[k+1])/a);
      const hz=(k+.5*(l-r)/(l+r))*step;
      if(hz<78)continue;
      const midi=69+12*Math.log2(hz/440);
      const row=[(midi-40)/44,a/peak,a/rms,peak/rms,Math.abs(midi-Math.round(midi))];
      for(const ratio of [.25,1/3,.5,2/3,1.5,2,3,4,5,6]){
        const v=at(hz*ratio);
        row.push(v/peak,v/(a+v));
      }
      for(const d of [-45,-25,25,45])row.push(at(hz+d)/peak);
      peaks.push({midi,a,row});
    }
    frame(t,peaks);
  }
  return samples=>{
    for(const x of samples){
      ring[pos%size]=Number.isFinite(x)?x:0;
      if(++pos===next){analyse();next+=hop;}
    }
  };
}

/* Track the measured peaks, not their rounded note names. Confirm a new
   attack across several frames and backdate it to the first observation.
   Brief dropouts do not extend the reported offset. */
function guitarTranscriber(sr,onEnd,offset=0){
  const active=[],history=[];
  let samples=0,base=offset;
  const median=(a,b,c)=>a+b+c-Math.min(a,b,c)-Math.max(a,b,c);
  function finish(tr){
    active.splice(active.indexOf(tr),1);
    if(tr.note)onEnd(tr.note);
  }
  function update(tr,p,t){
    tr.last=t;
    tr.pitch=p.midi;
    tr.previousLevel=tr.level;
    tr.level=p.a;
    tr.hits++;
    const y=tr.pitch;
    if(tr.hits<=5){
      tr.support+=p.score;
      tr.concentration+=p.row[3];
    }
    if(tr.hits===3)tr.anchor=median(tr.first,tr.prev,y);
    if(tr.hits===4){
      const row=onsetRow(history,tr.anchor);
      tr.attack=row?pitchNet(row,ONSET_NET):0;
    }
    if(tr.hits===5){
      const m=tr.anchor;
      // A clear attack can admit a less centered initial pitch. Require
      // consistent spectral support even for the most confident starts.
      const clear=tr.attack>=.85;
      const stable=tr.support/5>=.42&&tr.concentration/5>=(clear ? .45 : .50);
      // A dominant pitch can outlast its attack on a slow bend. Keep a
      // lower onset floor only with sustained, high frame confidence.
      const dominant=tr.support/5>=.90&&tr.concentration/5>.62;
      if(!(tr.attack>=(dominant ? .08 : .35)&&stable)||Math.abs(m-Math.round(m))>(clear ? .42 : .30)||Math.abs(m-y)>.40){
        finish(tr);
        return;
      }
      tr.note={start:tr.start,end:t,midi:Math.round(m),bend:0,points:[[tr.start,m]]};
      tr.stride=1;
    }
    if(tr.note){
      const note=tr.note;
      const smooth=median(tr.prev2,tr.prev,y);
      note.end=t;
      const cents=Math.round((smooth-note.points[0][1])*100);
      if(Math.abs(cents)>Math.abs(note.bend))note.bend=cents;
      if(tr.hits%tr.stride===0){
        if(note.points.length>=1024){
          note.points=note.points.filter((_,i)=>i%2===0);
          tr.stride*=2;
        }
        note.points.push([t,smooth]);
      }
    }
    tr.prev2=tr.prev;tr.prev=y;
  }
  function frame(time,peaks){
    const t=base+time;
    trackScores(peaks);
    history.push(peaks);
    if(history.length>9)history.shift();
    const candidates=peaks.filter(p=>p.score>.23).sort((a,b)=>b.score-a.score);
    for(const tr of active.slice()){
      let best=null,distance=.62;
      for(const p of candidates){
        const d=Math.abs(tr.pitch-p.midi);
        if(!p.used&&d<distance){best=p;distance=d;}
      }
      if(!best){
        if(t-tr.last>.035||!tr.note)finish(tr);
        continue;
      }
      if(tr.note&&t-tr.start>.10&&(best.a>tr.level*1.2||best.a>tr.previousLevel*1.55)&&best.score>.65){
        finish(tr);
        continue;
      }
      best.used=true;
      update(tr,best,t);
    }
    for(const p of candidates){
      if(p.used||p.score<.32||p.row[3]<.45||active.length>=6)continue;
      const tr={start:t,hits:0,first:p.midi,support:0,concentration:0};
      active.push(tr);
      update(tr,p,t);
    }
  }
  let feed=guitarSpectrum(sr,frame);
  function flush(){
    feed(new Float32Array(Math.round(.036*sr)));
    for(const tr of active.slice())finish(tr);
    history.length=0;
    base=offset+samples/sr;
    feed=guitarSpectrum(sr,frame);
  }
  return {
    get time(){return offset+samples/sr;},
    get notes(){return active.filter(tr=>tr.note).map(tr=>tr.note);},
    push(data){feed(data);samples+=data.length;},
    flush
  };
}
