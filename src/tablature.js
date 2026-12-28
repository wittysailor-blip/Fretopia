/* A shared network scores each string/fret against a silent string.
   The same MIDI pitch can have several placements. Other sounding notes
   help tell which strings are available above and below it. See tests/tab.md. */
function tabRows({notes,rows}){
  const bins=notes.map((p,i)=>{
    let below=0,above=0;
    for(let j=0;j<i;j++)below+=notes[j];
    for(let j=i+1;j<notes.length;j++)above+=notes[j];
    const context=[];
    for(const d of [-12,-7,-5,-4,-3,3,4,5,7,12])context.push(notes[i+d]??0);
    return {features:[p,...rows[i].slice(0,10),...context],below:below/4,above:above/4};
  });
  return STANDARD_GUITAR.map((base,s)=>Array.from({length:21},(_,f)=>{
    const {features,below,above}=bins[base+f-38];
    return [...features,below,above,s/5,f/12,+(f===0),s/4-below,(5-s)/4-above];
  }));
}

// Each output row is P(silent), P(open), P(fret 1), ..., P(fret 20).
function tabProbabilities(estimate){
  if(!estimate?.rows||!estimate.notes)return null;
  const probs=tabRows(estimate).map(string=>{
    const logits=[0,...string.map(row=>pitchLogit(row,TAB_NET))];
    const peak=Math.max(...logits);
    const weights=logits.map(x=>Math.exp(x-peak));
    const total=weights.reduce((a,b)=>a+b,0);
    return weights.map(x=>x/total);
  });
  return probs.every(row=>row.every(Number.isFinite))?probs:null;
}

// The log is newest first. A target or stock diagram supplies no fret data.
function tabText(log){
  const lines=['  ','e|','B|','G|','D|','A|','E|'];
  for(const {heard,fingering} of log.slice().reverse()){
    const label=heard||'?',width=Math.max(5,label.length+2);
    lines[0]+=(' '+label).padEnd(width);
    for(let i=1;i<=6;i++){
      const fret=fingering?.shape[6-i];
      const text=fret==null?'?':fret<0?'':String(fret);
      lines[i]+=('-'+text).padEnd(width,'-');
    }
  }
  return lines.map((line,i)=>i?line+'|':line.trimEnd()).join('\n');
}
