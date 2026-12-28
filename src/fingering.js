/* A mono recording cannot distinguish every unison fingering. Search
   standard tuning from low E to high e without using the selected target
   or the example diagram. See tests/fingering.md. */
function ccFingering(name,notes,probs=null){
  const chord=chordParse(name);
  if(!chord||notes?.length!==47||!notes.every(p=>Number.isFinite(p)&&p>=0&&p<=1))return null;
  const strong=[];
  for(let i=0;i<notes.length;i++)if(notes[i]>=.65)strong.push(i+38);
  if(strong.length>6||strong.some(m=>!chord.pcs.includes(m%12)))return null;
  const options=STANDARD_GUITAR.map(base=>{
    const row=[];
    for(let fret=0;fret<=20;fret++){
      const m=base+fret;
      if(notes[m-38]>=.40&&chord.pcs.includes(m%12))row.push(fret);
    }
    return row;
  });
  const shape=Array(6).fill(-1),candidates=[];
  const required=chord.pcs.reduce((mask,p)=>mask|(1<<p),0);
  function visit(s,last,low,high,mask){
    if(s===6){
      if(mask!==required)return;
      const midis=guitarShape(shape).notes;
      if(strong.some(m=>!midis.includes(m))||midis.filter(m=>notes[m-38]>=.50).length<3)return;
      const score=ccShapeScore(shape,midis,notes);
      if(Number.isFinite(score))candidates.push({shape:shape.slice(),midis,score});
      return;
    }
    shape[s]=-1;
    visit(s+1,last,low,high,mask);
    for(const fret of options[s]){
      const m=STANDARD_GUITAR[s]+fret;
      if(m<=last)continue;
      const min=fret?Math.min(low,fret):low,max=Math.max(high,fret);
      if(max-min>3)continue;
      shape[s]=fret;
      visit(s+1,m,min,max,mask|(1<<(m%12)));
    }
  }
  visit(0,0,21,0,0);
  if(!candidates.length)return null;
  candidates.sort((a,b)=>b.score-a.score);
  // Preserve Phase 6's pitches and shortlist. Only reorder equivalent
  // string assignments. Silence contributes at index zero on each string.
  const {midis}=candidates[0];
  const choices=candidates.filter(x=>x.midis.join()===midis.join()).slice(0,3);
  if(probs&&choices.length>1){
    for(const choice of choices){
      for(const [s,f] of choice.shape.entries()){
        choice.score+=.06*Math.log(Math.max(1e-6,probs[s][f+1]));
      }
    }
    choices.sort((a,b)=>b.score-a.score);
  }
  const positions=choices.map(x=>x.shape);
  return {shape:positions[0],midis,positions};
}

/* Reward matching pitches in the observed octave. Prefer compact shapes
   with fewer skipped strings. A finger can hold a barre across higher
   frets, but an open, lower or skipped string breaks it. */
function ccShapeScore(shape,midis,notes){
  let fingers=0,low=21,high=0,first=-1,last=-1;
  for(let s=0;s<6;s++){
    const fret=shape[s];
    if(fret<0)continue;
    if(first<0)first=s;
    last=s;
    if(!fret)continue;
    low=Math.min(low,fret);
    high=Math.max(high,fret);
    let j=s-1;
    while(j>=0&&shape[j]>fret)j--;
    if(shape[j]!==fret)fingers++;
  }
  if(fingers>4)return -Infinity;
  let score=0;
  for(const m of midis){
    const p=Math.min(.999,notes[m-38]);
    score+=Math.log(p/(1-p))+.25;
  }
  const skips=last-first+1-midis.length;
  return score-.6*skips-.1*fingers-.04*high-.13*(high?high-low:0);
}
