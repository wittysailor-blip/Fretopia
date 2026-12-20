/* Compare the first six partials with their local spectral background.
   Scale by the candidate amplitude so a loud bass string cannot set the
   reference level for every other string. */
function harmonicContrast(hz,a,at){
  const contrast=[];
  for(let h=1;h<=6;h++){
    const f=h*hz,side=Math.max(40,.018*f);
    const center=at(f)||0;
    const floor=((at(f-side)||0)+(at(f+side)||0))*.5;
    contrast.push((center-floor)/(center+floor+.1*a));
  }
  return contrast;
}

/* Compare each partial to its own recent history. A wider search in
   earlier frames tolerates small pitch changes on a ringing string. */
function harmonicRise(midi,spectra){
  const hz=440*2**((midi-69)/12),rise=[];
  let scale=0;
  for(let h=1;h<=6;h++){
    let prior=0,current=0,first=0,last=0;
    for(let i=0;i<spectra.length;i++){
      const frame=spectra[i];
      if(!frame)continue;
      const {bins,step}=frame,k=Math.round(h*hz/step);
      const age=spectra.length-1-i;
      const radius=age>=4?Math.max(1,Math.round(.015*k)):0;
      let a=0;
      for(let j=k-radius;j<=k+radius;j++)a=Math.max(a,bins[j]||0);
      if(age>=4)prior=Math.max(prior,a);
      else{
        current=Math.max(current,a);
        if(age>=2)first+=a;
        else last+=a;
      }
    }
    if(h===1)scale=Math.max(1e-9,.1*current);
    rise.push((current-prior)/(current+prior+scale),(last-first)/(last+first+scale));
  }
  return rise;
}

/* Relative intervals keep the same meaning across keys. The maximum
   per pitch class limits the influence of repeated octave partials.
   A shifted tuning reference moves the candidate and its neighbors
   together. These scores provide context, never a required chord. */
function intervalContext(midi,frames){
  const context=Array(12).fill(0);
  for(const peaks of frames){
    const strongest=Array(12).fill(0);
    for(const p of peaks){
      const delta=p.midi-midi;
      if(Math.abs(delta)<.65)continue;
      const nearest=Math.round(delta);
      const bin=(nearest%12+12)%12;
      const weight=p.score*(1-2*Math.abs(delta-nearest));
      strongest[bin]=Math.max(strongest[bin],weight);
    }
    for(let i=0;i<12;i++)context[i]+=strongest[i]/frames.length;
  }
  return context;
}

/* Use the preceding quarter second as a local reference for each
   partial. The decaying peak follows changes in playing level without
   letting one loud string set the scale for all six harmonics. */
function partialEnvelope(midi,spectra){
  const hz=440*2**((midi-69)/12),features=[];
  for(let h=1;h<=6;h++){
    let reference=0,recent=0,early=0,late=0;
    for(let i=0;i<spectra.length;i++){
      const age=spectra.length-1-i;
      const frame=spectra[i];
      let a=0;
      if(frame){
        const k=Math.round(h*hz/frame.step);
        for(let j=k-1;j<=k+1;j++)a=Math.max(a,frame.bins[j]||0);
      }
      if(age>=4){
        reference=Math.max(reference*.94,a);
        if(age<8)recent+=a*.25;
      }else if(age>=2)early+=a*.5;
      else late+=a*.5;
    }
    const scale=Math.max(reference,early,late,1e-6);
    features.push((late-reference)/scale,(early-recent)/scale,(late-early)/scale);
  }
  return features;
}

/* Measure spacing from earlier proposals before verification, so a
   rejected candidate cannot change the feature distribution at runtime.
   An adjacent pitch and an octave need not be a fresh string attack. */
function attackContext(recent,midi,t){
  const age=[0,0,0,0],strength=[0,0,0,0];
  let together=0;
  for(const last of recent){
    const dt=t-last.t;
    if(dt>.30)continue;
    const distance=Math.abs(midi-last.midi);
    const bin=distance===0?0:distance===1?1:distance%12===0?2:3;
    const weight=1-dt/.30;
    age[bin]=Math.max(age[bin],weight);
    strength[bin]=Math.max(strength[bin],weight*last.score);
    if(bin===3&&dt<.075)together++;
  }
  return [...age,...strength,Math.min(1,together/5)];
}

/* Follow the equal-tempered pitch and its partials even when the
   measured fundamental drifts toward a louder neighbor. Compare two
   frames at a time, including one pair before the attack. */
function harmonicBands(midi,spectra){
  const hz=440*2**((Math.round(midi)-69)/12),features=[];
  for(const ratio of [.5,1,1.5,2,3,4,5,6]){
    const f=hz*ratio,side=Math.max(30,f*.04);
    for(let age=5;age>0;age-=2){
      let center=0,background=0;
      for(let i=0;i<2;i++){
        const frame=spectra[spectra.length-1-age+i];
        if(!frame)continue;
        const {bins,step}=frame;
        const sample=x=>bins[Math.round(x/step)]||0;
        center+=sample(f);
        background+=.5*(sample(f-side)+sample(f+side));
      }
      features.push((center-background)/(center+background+1e-6));
      features.push(center);
    }
  }
  let peak=1e-6;
  for(let i=1;i<features.length;i+=2)peak=Math.max(peak,features[i]);
  for(let i=1;i<features.length;i+=2)features[i]=Math.log1p(99*features[i]/peak)/Math.log(100);
  return features;
}

/* Normalize each partial against its own moving background. Read
   the existing spectral history, including silent frames, so the
   reference decays even if a quiet string disappears for a moment. */
function normalizedAttack(midi,spectra){
  const hz=440*2**((Math.round(midi)-69)/12),out=[];
  for(let h=1;h<=6;h++){
    let mean=0,last=0,rise=0;
    for(let age=19;age>=0;age--){
      const frame=spectra[spectra.length-1-age];
      let level=0;
      if(frame){
        const {bins,step}=frame,k=Math.round(hz*h/step);
        level=Math.max(bins[k-1]||0,bins[k]||0,bins[k+1]||0);
      }
      mean+=.1*(level-mean);
      if(age>4)continue;
      const value=Math.sqrt(1+level/(mean+1e-5))-1;
      if(age<4){
        out.push(value);
        rise=Math.max(rise,value-last);
      }
      last=value;
    }
    out.push(rise);
  }
  return out;
}

/* Evidence for a new note rather than a partial or the continuation of
   an earlier attack. All measurements come from the existing onset window. */
function reviewRow(tr,history,onset,spectra){
  const frames=history.slice(-4);
  const means=Array(6).fill(0),minima=Array(6).fill(1);
  let octave=0,lower=0,upper=0,nearby=0,coincident=0,voiced=0;
  for(const frame of frames){
    let parent=0,higher=0,n=0,closest=null;
    for(const p of frame){
      const distance=tr.anchor-p.midi;
      if(Math.abs(distance)<.65){
        if(!closest||Math.abs(distance)<Math.abs(tr.anchor-closest.midi))closest=p;
        continue;
      }
      if(p.score>.5)n++;
      if(Math.abs(distance-12)<.5)octave+=p.score;
      if(Math.abs(distance)<2.5)nearby+=p.score;
      const ratio=2**(Math.abs(distance)/12);
      if(Math.abs(ratio-Math.round(ratio))>.025*ratio)continue;
      if(distance>0)parent=Math.max(parent,p.score);
      else higher=Math.max(higher,p.score);
    }
    for(let i=0;i<6;i++){
      const v=closest?.contrast[i]??0;
      means[i]+=v/4;
      minima[i]=Math.min(minima[i],v);
    }
    lower+=parent;
    upper+=higher;
    voiced+=Math.min(5,n);
    if(n>0)coincident++;
  }
  return [...onset,tr.attack,+tr.overlap,tr.support/4,tr.concentration/4,
    Math.abs(tr.anchor-Math.round(tr.anchor)),Math.abs(tr.pitch-tr.anchor),
    octave/4,lower/4,upper/4,nearby/4,coincident/4,voiced/20,...means,...minima,...harmonicRise(tr.anchor,spectra.slice(-9)),
    ...intervalContext(tr.anchor,frames),...partialEnvelope(tr.anchor,spectra),...harmonicBands(tr.anchor,spectra),
    ...normalizedAttack(tr.anchor,spectra)];
}

/* Measure what follows a tentative attack. Count elapsed frames,
   including dropouts. A nearby pitch can supply context without
   becoming a point on the candidate's bend contour. */
function sustainFrame(midi,peaks,frame,level){
  let best=null,distance=.65,other=0;
  for(const p of peaks){
    const d=Math.abs(p.midi-midi);
    if(d<distance){best=p;distance=d;}
    if(d>1.5)other=Math.max(other,p.score);
  }
  const a=best?.a||0;
  const row=[best?.score||0,best?.row[1]||0,a/(a+level+1e-8),
    distance,other,+hasCompanion(peaks,midi)];
  const hz=440*2**((midi-69)/12);
  for(let h=1;h<=5;h++){
    const f=h*hz;
    let center=0,side=0;
    if(frame){
      const {step,bins}=frame;
      const k=Math.round(f/step),width=Math.max(3,Math.round(.04*k));
      center=Math.max(bins[k-1]||0,bins[k]||0,bins[k+1]||0);
      side=.5*((bins[k-width]||0)+(bins[k+width]||0));
    }
    row.push(center/(center+level+1e-8),(center-side)/(center+side+1e-8));
  }
  return row;
}

/* The first estimate is a decision score. The second measures how
   late the first tracked frame is, in seconds. Limit backdating to the
   observed half-window of the FFT. The overlap flag follows the 70
   onset features and attack score. Keep the original 94 inputs and
   linear verifier for isolated notes, including slow bends. For
   overlaps, the frozen model takes the original 106 acoustic inputs
   and final speech score. The second model includes twelve intervals.
   The third includes attack history. The fourth adds harmonic bands.
   Preserve the final nine spacing inputs and speech score for both.
   The fifth adds normalized attacks. The last model checks the
   following four frames and a second network refines the onset. */
function reviewNote(row,note,cautious=false){
  const overlap=row[71];
  const model=overlap?OVERLAP_REVIEW:REVIEW;
  const inputs=overlap ? [...row.slice(0,106),row[row.length-1]] : row.slice(0,94);
  let score,threshold;
  if(overlap){
    const speech=row[row.length-1];
    const context=[...row.slice(0,118),speech];
    const attack=[...row.slice(0,136),...row.slice(-10)];
    const prior=(pitchNet(inputs,model.quality)+pitchNet(context,CONTEXT_NET)+
      pitchNet(attack,ATTACK_REVIEW_NET))/3;
    const bands=[...row.slice(0,184),...row.slice(-10)];
    const previous=.5*(prior+pitchNet(bands,BAND_NET));
    const normalized=[...row.slice(0,214),...row.slice(-10)];
    const onsetScore=.5*(previous+pitchNet(normalized,NORMALIZED_NET));
    const ringing=row[70]<.10&&row[72]>.60;
    if(row[1]<.65&&!ringing&&speech<=.75){
      // Score a weak attack mainly on the onset. The first feature
      // in each following frame measures support for that pitch.
      const sustain=pitchNet(row,SUSTAIN_REVIEW.quality);
      score=.75*onsetScore+.25*sustain;
      const support=(row[214]+row[230]+row[246]+row[262])/4;
      threshold=cautious||support>.90||sustain>.85 ? .56 : .60;
    }else{
      score=onsetScore;
      threshold=speech>.75 ? .90 : ringing ? .75 : .60;
    }
  }else{
    score=pitchNet(inputs,[[model.quality]]);
    threshold=cautious ? .60 : .50;
  }
  if(!(score>=threshold))return null;
  const lead=overlap ? pitchLogit(row,SUSTAIN_REVIEW.timing)/100
    : pitchLogit(inputs,[[model.timing]]);
  return Math.max(0,Math.min(.036,lead));
}
