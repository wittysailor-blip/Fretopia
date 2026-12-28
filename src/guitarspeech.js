/* Speech and guitar both have harmonic peaks. Measure how energy moves
   between bands, how well it fits one harmonic series and how the
   strongest pitch moves. Use only the existing short-time spectrum. */
function speechFrame(peaks,mag,step){
  if(!peaks.length)return null;
  const bands=Array(8).fill(0);
  let total=0,centroid=0;
  for(let k=1;k*step<4000&&k<mag.length;k++){
    const hz=k*step,w=mag[k]*mag[k];
    const b=hz<150?0:hz<250?1:hz<400?2:hz<600?3:hz<900?4:hz<1400?5:hz<2200?6:7;
    bands[b]+=w;
    total+=w;
    centroid+=hz*w;
  }
  if(!total)return null;
  let top=peaks[0],energy=0,tuning=0;
  for(const p of peaks){
    if(p.a>top.a)top=p;
    const w=p.a*p.a;
    energy+=w;
    tuning+=p.row[4]*w;
  }
  let harmonic=0;
  for(const p of peaks){
    const ratio=2**((p.midi-top.midi)/12);
    if(Math.abs(ratio-Math.round(ratio))<.035*ratio)harmonic+=p.a*p.a;
  }
  return [...bands.map(w=>Math.sqrt(w/total)),centroid/(total*2000),
    top.row[0],top.row[2],top.row[4],tuning/energy,harmonic/energy,
    top.a/Math.sqrt(energy),Math.min(peaks.length/16,1)];
}

/* Use a rolling history including the proposed attack. Missing spectra
   are silence. Aggregate adjacent changes without bridging gaps. */
function speechRow(window){
  const mean=Array(16).fill(0),change=Array(16).fill(0);
  let prev=null,count=0,pairs=0;
  for(const row of window){
    if(row){
      count++;
      for(let j=0;j<mean.length;j++){
        mean[j]+=row[j];
        if(prev)change[j]+=Math.abs(row[j]-prev[j]);
      }
      if(prev)pairs++;
    }
    prev=row;
  }
  if(count<4||!pairs)return null;
  return [...mean.map(v=>v/count),...change.map(v=>v/pairs),count/12];
}
