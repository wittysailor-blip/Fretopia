/* Viterbi smoothing inside one Lab attack. The final state is no chord.
   Scores and transition costs are in similarity units. A shared change
   cost lets all destinations reuse the same best previous chord. */
function ccTemporal(rd,rank,smooth=true){
  const none=CHORD_VOCAB.length,states=none+1;
  const scores=new Map(rank.map(r=>[r.name,r.score]));
  const prior=CHORD_VOCAB.map(v=>scores.get(ccAscii(v))??0);
  const back=[],path=new Array(rd.length);
  let prev=new Float64Array(states);
  for(let j=0;j<rd.length;j++){
    const v=rd[j],next=new Float64Array(states),from=new Uint16Array(states);
    back.push(from);
    let best=0;
    for(let i=1;i<none;i++)if(prev[i]>prev[best])best=i;
    const reset=!smooth||j===0||ccTimeGap(rd,j);
    let mask=0;
    if(!v.mono&&v.peaks&&v.rms>0){
      for(let k=0;k<v.peaks.length;k++){
        const pc=(v.m0+k)%12;
        if(v.peaks[k]>=.08&&v.c[pc]>0)mask|=1<<pc;
      }
    }
    for(let i=0;i<states;i++){
      let source=i,value=prev[i];
      if(reset){
        source=prev[best]>prev[none]?best:none;
        value=0;
      }else{
        const change=i===none ? .09 : .18;
        if(prev[best]-change>value){source=best;value=prev[best]-change;}
        if(prev[none]-.09>value){source=none;value=prev[none]-.09;}
      }
      from[i]=source;
      if(i===none){next[i]=value;continue;}
      const chord=CHORD_VOCAB[i];
      let count=0;
      for(const pc of chord.pcs)if(mask&(1<<pc))count++;
      const coverage=count/chord.pcs.length;
      const sim=cosSim(v.c,chord.tpl);
      const simple=chord.type===''||chord.type==='m';
      const emission=.45*sim+.40*prior[i]+.15*coverage-.70-(simple?0:.045);
      next[i]=count>=2&&Number.isFinite(emission)?value+emission-(count===2 ? .12 : 0):-Infinity;
    }
    prev=next;
  }
  let state=none;
  for(let i=0;i<none;i++)if(prev[i]>prev[state])state=i;
  for(let j=rd.length-1;j>=0;j--){
    path[j]=state===none?null:ccAscii(CHORD_VOCAB[state]);
    state=back[j][state];
  }
  return path;
}

function ccTimeGap(rd,j){
  const dt=rd[j].t-rd[j-1].t;
  return dt<=0||dt>.04;
}

/* Find a unique sustained run. Never pool across silence, capture gaps
   or chord boundaries. A tie gives no temporal preference. */
function ccSegment(rd,path){
  let start=0,longest=0,best=null;
  for(let i=0;i<path.length;i++){
    if(i===0||path[i]!==path[i-1]||ccTimeGap(rd,i))start=i;
    const length=i-start+1;
    if(!path[i]||length<6||length*3<rd.length||length<longest)continue;
    best=length===longest?null:{name:path[i],start,end:i+1};
    longest=length;
  }
  return best;
}
