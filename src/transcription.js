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
      peaks.push({midi,a,row,contrast:harmonicContrast(hz,a,at)});
    }
    frame(t,peaks,speechFrame(peaks,mag,step),mag.subarray(0,Math.ceil(8600/step)),step);
  }
  return samples=>{
    for(const x of samples){
      ring[pos%size]=Number.isFinite(x)?x:0;
      if(++pos===next){analyse();next+=hop;}
    }
  };
}

/* A quiet string gets a second chance only alongside a distinct pitch.
   The usual peak floor and the six-track limit still apply. The lower
   frame thresholds only propose a note for subsequent verification. */
function quietPeak(p,peaks){
  return p.row[1]<.65&&p.score>.02&&hasCompanion(peaks,p.midi);
}

/* A stronger peak may be an octave or another partial of the candidate.
   Count support only from pitches outside the same harmonic series. */
function hasCompanion(peaks,midi){
  return peaks.some(p=>{
    if(p.score<=.55)return false;
    const distance=Math.abs(p.midi-midi);
    if(distance<=1.5)return false;
    const ratio=2**(distance/12);
    return Math.abs(ratio-Math.round(ratio))>.04*ratio;
  });
}

/* Track measured peaks on the original clock. Only the published
   timestamp can move. Rejected tracks still claim their peaks so a
   rejected overtone cannot repeatedly restart on the same sound.
   Voice-like candidates stay hidden until ten consecutive stable hits.
   Brief dropouts do not extend the reported offset. */
function guitarTranscriber(sr,onEnd,offset=0,review=reviewNote,spectrum=guitarSpectrum){
  const active=[],recent=[],history=[],spectra=[],timbre=[],lastEnd=new Map();
  let samples=0,base=offset;
  const median=(a,b,c)=>a+b+c-Math.min(a,b,c)-Math.max(a,b,c);
  // Overlaps can wait up to four more frames. Short tracks and flush
  // use the evidence already available and pad the remaining slots.
  // The attack context and speech score stay on the proposal clock.
  function verify(tr){
    const tail=tr.tail;
    const row=[...tr.features,...tail,...Array(64-tail.length).fill(0),...tr.context];
    tr.tail=null;
    const lead=review(row,tr.note,tr.pending||tr.attack<.30);
    tr.rejected=!Number.isFinite(lead);
    if(!tr.rejected&&lead>0){
      const bound=lastEnd.get(tr.note.midi)??base;
      tr.note.start=Math.min(tr.start,Math.max(bound,tr.start-lead));
      tr.note.points[0][0]=tr.note.start;
    }
  }
  function finish(tr){
    if(tr.tail)verify(tr);
    active.splice(active.indexOf(tr),1);
    if(tr.note&&!tr.pending&&!tr.rejected){
      lastEnd.set(tr.note.midi,tr.note.end);
      onEnd(tr.note);
    }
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
    const age=tr.hits+(tr.gap ? 1 : 0);
    if(age===4){
      const row=onsetRow(history,tr.anchor);
      tr.attack=row?pitchNet(row,ONSET_NET):0;
      // Permit an earlier decision when a second, independent pitch
      // supports the attack. Octave copies alone cannot establish this.
      const companions=history.slice(-4).filter(frame=>hasCompanion(frame,tr.anchor)).length;
      tr.overlap=companions>=2||(companions===1&&row?.[1]<.65);
      if(row)tr.features=reviewRow(tr,history,row,spectra);
    }
    const masked=tr.overlap&&tr.features?.[1]<.65;
    const early=age===4&&tr.overlap&&tr.attack>=(masked ? .06 : .60);
    if(!tr.note&&(age===5||early)){
      const m=tr.anchor;
      // A clear attack can admit a less centered initial pitch. Require
      // consistent spectral support even for the most confident starts.
      const clear=tr.attack>=.85;
      const support=tr.support/tr.hits,concentration=tr.concentration/tr.hits;
      const stable=support>=(masked ? .06 : tr.overlap ? .30 : .42)&&
        concentration>=(masked||clear ? .45 : .50);
      // A dominant pitch can outlast its attack on a slow bend. Keep a
      // lower onset floor only with sustained, high frame confidence.
      const dominant=support>=.90&&concentration>.62;
      const floor=dominant ? .08 : masked ? .003 : tr.overlap ? .30 : .35;
      const tuning=masked ? .46 : clear ? .42 : .30;
      const drift=masked ? .50 : .40;
      if(!tr.features||(tr.gap&&!masked)||!(tr.attack>=floor&&stable)||Math.abs(m-Math.round(m))>tuning||Math.abs(m-y)>drift){
        finish(tr);
        return;
      }
      const texture=speechRow(timbre);
      const speech=texture?pitchNet(texture,SPEECH_NET):0;
      tr.pending=speech>.90;
      const midi=Math.round(m);
      while(recent.length&&t-recent[0].t>.30)recent.shift();
      tr.context=[...attackContext(recent,midi,t),speech];
      recent.push({midi,t,score:tr.attack});
      tr.note={start:tr.start,end:t,midi,bend:0,points:[[tr.start,m]]};
      tr.tail=[];
      tr.attackLevel=p.a;
      if(!tr.overlap)verify(tr);
      tr.stride=1;
    }
    if(tr.pending){
      if(Math.abs(y-tr.anchor)>.45){
        finish(tr);
        return;
      }
      if(tr.hits>=10)tr.pending=false;
    }
    // A faint peak can maintain continuity through a dropout, but
    // must not extend an isolated note or add a spurious bend point.
    if(tr.note&&(tr.overlap||p.score>.03)){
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
  /* Retain sixteen prior frames and four attack frames. Copy the part
     of the FFT covering the six partials before its buffer is reused. */
  function frame(time,peaks,feature,mag,step){
    const recycled=spectra.length===20?spectra.shift():null;
    if(mag){
      const bins=recycled?.bins??new Float32Array(mag.length);
      bins.set(mag);
      spectra.push({bins,step});
    }else spectra.push(null);
    timbre.push(feature);
    if(timbre.length>12)timbre.shift();
    const t=base+time;
    trackScores(peaks);
    history.push(peaks);
    if(history.length>9)history.shift();
    const candidates=peaks.filter(p=>p.score>.23||quietPeak(p,peaks)).sort((a,b)=>b.score-a.score);
    for(const tr of active.slice()){
      if(tr.tail){
        tr.tail.push(...sustainFrame(tr.note.midi,peaks,spectra[spectra.length-1],tr.attackLevel));
        if(tr.tail.length===64)verify(tr);
      }
      let best=null,distance=.62;
      for(const p of candidates){
        const d=Math.abs(tr.pitch-p.midi);
        if(!p.used&&d<distance){best=p;distance=d;}
      }
      if(!best){
        // Allow one missing frame inside a masked attack. The fourth
        // frame must supply the third measured peak for onset review.
        if(!tr.gap&&tr.hits<=2&&hasCompanion(peaks,tr.pitch)){
          tr.gap=true;
          continue;
        }
        if(t-tr.last>.035||!tr.note||tr.pending)finish(tr);
        continue;
      }
      // Another string can mask a re-pick. Keep the stricter threshold
      // when the pitch is alone.
      if(tr.note&&t-tr.start>.10&&(best.a>tr.level*1.2||best.a>tr.previousLevel*1.55)&&
         (best.score>.65||(best.score>.20&&(tr.overlap||hasCompanion(peaks,best.midi))))){
        finish(tr);
        continue;
      }
      best.used=true;
      update(tr,best,t);
    }
    for(const p of candidates){
      if(p.used||active.length>=6)continue;
      if((p.score<.32||p.row[3]<.45)&&!(p.score>=.03&&quietPeak(p,peaks)))continue;
      const tr={start:t,hits:0,first:p.midi,support:0,concentration:0};
      active.push(tr);
      update(tr,p,t);
    }
  }
  let feed=spectrum(sr,frame);
  function flush(){
    feed(new Float32Array(Math.round(.036*sr)));
    for(const tr of active.slice())finish(tr);
    history.length=0;
    recent.length=0;
    spectra.length=0;
    timbre.length=0;
    lastEnd.clear();
    base=offset+samples/sr;
    feed=spectrum(sr,frame);
  }
  return {
    get time(){return offset+samples/sr;},
    get notes(){return active.filter(tr=>tr.note&&!tr.tail&&!tr.pending&&!tr.rejected).map(tr=>tr.note);},
    push(data){feed(data);samples+=data.length;},
    flush
  };
}
