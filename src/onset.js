/* A pitch can be present without a new pluck. Compare against the
   strongest nearby peak in each frame so vibrato contributes less flux.
   The final frame is 45 ms after the proposed onset. */
function onsetRow(history,midi){
  const levels=[],scores=[];
  let peak=0,sum=0,tuning=0,count=0;
  const features=Array(29).fill(0);
  for(let i=0;i<9;i++){
    const frame=history[history.length-9+i]||[];
    let best=null;
    for(const p of frame){
      if(Math.abs(p.midi-midi)<.65&&(!best||p.a>best.a))best=p;
    }
    levels.push(best?.a||0);
    scores.push(best?.score||0);
    if(i<5||!best)continue;
    peak=Math.max(peak,best.a);
    sum+=best.a;
    tuning+=Math.abs(best.midi-midi);
    count++;
    for(let j=0;j<features.length;j++)features[j]+=best.row[j];
  }
  if(count<3||!peak)return null;
  const level=levels.map(a=>a/(peak+a));
  return [...features.map(x=>x/count),...level,...scores,tuning/count,sum/(4*peak)];
}

function trackScores(peaks){
  for(const p of peaks){
    // High frets are scarce in GuitarSet. Limit the register penalty
    // only for a dominant peak with a clear second harmonic.
    if(p.midi>69&&p.row[1]>.75&&p.row[15]>.12)p.row[0]=29/44;
    p.score=pitchNet(p.row,TRACK_NET);
  }
}
