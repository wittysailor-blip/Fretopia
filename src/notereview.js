/* Evidence for a new note rather than a partial or the continuation of
   an earlier attack. All measurements come from the existing onset window. */
function reviewRow(tr,history,onset){
  const frames=history.slice(-4);
  let octave=0,lower=0,upper=0,nearby=0,coincident=0,voiced=0;
  for(const frame of frames){
    let parent=0,higher=0,n=0;
    for(const p of frame){
      const distance=tr.anchor-p.midi;
      if(Math.abs(distance)<.65)continue;
      if(p.score>.5)n++;
      if(Math.abs(distance-12)<.5)octave+=p.score;
      if(Math.abs(distance)<2.5)nearby+=p.score;
      const ratio=2**(Math.abs(distance)/12);
      if(Math.abs(ratio-Math.round(ratio))>.025*ratio)continue;
      if(distance>0)parent=Math.max(parent,p.score);
      else higher=Math.max(higher,p.score);
    }
    lower+=parent;
    upper+=higher;
    voiced+=Math.min(5,n);
    if(n>0)coincident++;
  }
  return [...onset,tr.attack,+tr.overlap,tr.support/4,tr.concentration/4,
    Math.abs(tr.anchor-Math.round(tr.anchor)),Math.abs(tr.pitch-tr.anchor),
    octave/4,lower/4,upper/4,nearby/4,coincident/4,voiced/20];
}

/* The first estimate is a decision score. The second measures how
   late the first tracked frame is, in seconds. Limit backdating to the
   observed half-window of the FFT. */
function reviewNote(row){
  const score=pitchNet(row,[[REVIEW.quality]]);
  if(!(score>=.40))return null;
  const lead=pitchLogit(row,[[REVIEW.timing]]);
  return Math.max(0,Math.min(.036,lead));
}
