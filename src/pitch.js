/* Per-attack multipitch and chord-tone estimation. The two networks share
   weights across MIDI bins and pitch classes respectively. No target, chord
   name or specific fingering enters either network. Each row includes nearby
   semitones, lower fundamentals and upper partials. See tests/pitch.md. */
function pitchRows(rd,fit){
  const lo=38,n=47;
  if(rd.length<6||!fit||fit.error||
     [fit.r,fit.direct,fit.late,fit.partial].some(a=>a?.length!==n))return null;
  const mean=new Float64Array(n),peak=new Float64Array(n),max=new Float64Array(n);
  const early=new Float64Array(n),active=new Float64Array(n);
  const chroma=new Float64Array(12);
  for(let j=0;j<rd.length;j++){
    const v=rd[j],offset=lo-v.m0;
    if(!Number.isInteger(offset)||offset<0||!(v.peaks?.length>=offset+n&&v.act?.length>=offset+n))return null;
    for(let i=0;i<n;i++){
      const a=v.act[offset+i],p=v.peaks[offset+i];
      mean[i]+=a/rd.length;
      peak[i]+=p/rd.length;
      max[i]=Math.max(max[i],p);
      if(j<5)early[i]+=p/5;
      if(p>.1)active[i]+=1/rd.length;
    }
    for(let i=0;i<12;i++)chroma[i]+=v.c[i]/rd.length;
  }
  const rows=Array.from({length:n},(_,i)=>{
    const row=[mean[i],peak[i],max[i],early[i],active[i],fit.r[i],fit.direct[i],
      fit.late[i],fit.partial[i],i/(n-1)];
    for(const h of [-24,-19,-12,-1,1,12,19,24,28]){
      row.push(peak[i+h]??0,mean[i+h]??0);
    }
    return row;
  });
  return {rows,chroma:Array.from(chroma)};
}

// Dense layers are stored output-major with one trailing bias per unit.
function pitchLogit(input,net){
  for(const layer of net){
    const x=input;
    input=layer.map(weights=>{
      let z=weights[x.length];
      for(let j=0;j<x.length;j++)z+=x[j]*weights[j];
      return layer.length===1?z:Math.max(0,z);
    });
  }
  return input[0];
}

function pitchNet(input,net){
  return 1/(1+Math.exp(-pitchLogit(input,net)));
}

function chromaRows({rows,chroma},notes){
  const bins=chroma.map(c=>[0,0,0,c,0,0,0]);
  for(let i=0;i<notes.length;i++){
    const b=bins[(38+i)%12],p=notes[i],row=rows[i];
    b[1]=Math.max(b[1],Math.min(p,b[0]));
    b[0]=Math.max(b[0],p);
    b[2]+=p;
    b[4]+=row[0];
    b[5]+=row[1];
    b[6]=Math.max(b[6],row[5]);
  }
  // Relative intervals let the network compare competing thirds and fifths
  // in any key. Preserve the top two note scores for octave doubles.
  return bins.map((b,pc)=>{
    const row=b.slice();
    for(let d=1;d<12;d++){
      const other=bins[(pc+d)%12];
      row.push(other[0],other[3]);
    }
    return row;
  });
}

function learnedPitch(rd,fit){
  const features=pitchRows(rd,fit);
  if(!features)return null;
  const notes=features.rows.map(x=>pitchNet(x,NOTE_NET));
  const chroma=chromaRows(features,notes).map(x=>pitchNet(x,CHROMA_NET));
  return notes.every(Number.isFinite)&&chroma.every(Number.isFinite)?{notes,chroma,rows:features.rows}:null;
}
