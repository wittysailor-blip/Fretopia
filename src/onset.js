/* A pitch can be present without a new pluck. Compare against the
   strongest nearby peak in each frame so vibrato contributes less flux.
   The final frame is 45 ms after the proposed onset. Recover the
   window RMS from row[2], the peak amplitude divided by RMS. */
function onsetRow(history,midi){
  const levels=[],scores=[];
  let peak=0,sum=0,tuning=0,count=0;
  const features=Array(29).fill(0);
  const prior=Array(5).fill(0),partial=Array(5).fill(0);
  const context=Array(6).fill(0);
  const background=[];
  const harmonics=Array.from({length:5},(_,i)=>midi+12*Math.log2(i+2));
  let low=Infinity,high=-Infinity;
  for(let i=0;i<9;i++){
    const frame=history[history.length-9+i]||[];
    let best=null,rms=0;
    for(const p of frame){
      if(Math.abs(p.midi-midi)<.65&&(!best||p.a>best.a))best=p;
      rms=Math.max(rms,p.a/p.row[2]);
    }
    background.push(rms);
    levels.push(best?.a||0);
    scores.push(best?.score||0);
    // Compare each overtone to the previous sound, even if its
    // fundamental was absent. Other strings may already be ringing.
    for(let j=0;j<5;j++){
      const target=harmonics[j];
      const band=i<5?prior:partial;
      for(const p of frame){
        if(Math.abs(p.midi-target)<.55)band[j]=Math.max(band[j],p.a);
      }
    }
    if(i<5||!best)continue;
    low=Math.min(low,best.midi);
    high=Math.max(high,best.midi);
    let power=0,centered=0,voiced=0,below=0,above=0;
    for(const p of frame){
      const w=p.a*p.a;
      power+=w;
      centered+=w*p.row[4];
      voiced+=w*p.score;
      if(p.midi<midi-.65)below+=w;
      if(p.midi>midi+.65)above+=w;
    }
    context[0]+=centered/power;
    context[1]+=voiced/power;
    context[2]+=below/power;
    context[3]+=above/power;
    context[4]+=Math.min(1,frame.length/20);
    context[5]+=best.a/Math.sqrt(power);
    peak=Math.max(peak,best.a);
    sum+=best.a;
    tuning+=Math.abs(best.midi-midi);
    count++;
    for(let j=0;j<features.length;j++)features[j]+=best.row[j];
  }
  if(count<3||!peak)return null;
  const level=levels.map(a=>a/(peak+a));
  const rise=partial.map((a,i)=>(a-prior[i])/(a+prior[i]+.1*peak));
  return [...features.map(x=>x/count),...level,...scores,tuning/count,sum/(4*peak),
    high-low,...context.map(x=>x/count),...rise,
    ...background.map(a=>a/(a+peak))];
}

function trackScores(peaks){
  for(const p of peaks){
    // High frets are scarce in GuitarSet. Limit the register penalty
    // only for a dominant peak with a clear second harmonic.
    if(p.midi>69&&p.row[1]>.75&&p.row[15]>.12)p.row[0]=29/44;
    p.score=pitchNet(p.row,TRACK_NET);
  }
}
