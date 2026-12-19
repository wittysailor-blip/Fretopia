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
    octave/4,lower/4,upper/4,nearby/4,coincident/4,voiced/20,...means,...minima,...harmonicRise(tr.anchor,spectra),
    ...intervalContext(tr.anchor,frames)];
}

/* The first estimate is a decision score. The second measures how
   late the first tracked frame is, in seconds. Limit backdating to the
   observed half-window of the FFT. The overlap flag follows the 70
   onset features and attack score. Keep the original 94 inputs and
   linear verifier for isolated notes, including slow bends. For
   overlaps, the frozen model takes the original 106 acoustic inputs
   and final speech score. Only the second model sees the intervals. */
function reviewNote(row,note,cautious=false){
  const overlap=row[71];
  const model=overlap?OVERLAP_REVIEW:REVIEW;
  const inputs=overlap ? [...row.slice(0,106),row.at(-1)] : row.slice(0,94);
  const threshold=overlap ? (cautious ? .56 : .51) : (cautious ? .60 : .50);
  const score=overlap
    ? .5*(pitchNet(inputs,model.quality)+pitchNet(row,CONTEXT_NET))
    : pitchNet(inputs,[[model.quality]]);
  if(!(score>=threshold))return null;
  const lead=pitchLogit(inputs,[[model.timing]]);
  return Math.max(0,Math.min(.036,lead));
}
