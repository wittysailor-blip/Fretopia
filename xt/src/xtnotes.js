/* ================= Fretopia XT: pitch and note recognition (main thread) =================
   PlayChord_Pitch_Note_Recognition_and_Noise_Handling.md, the conventional single-note decision. The recognition
   worker keeps the 201-frame history and runs the C++ decision (crosstalk/xt_notes.cpp); this side describes each tab
   note the way the document's chart does and applies the verdict. ADAPTER marks app decisions, not recovered behaviour. */
const XN={
  on(){return S.xtNotes!==false;},
  set(on){S.xtNotes=!!on;saveS();},
  /* ADAPTER: the ordinary (PerformingExercise) route only, so not with Wait for me (the document's wait-for-note route
     needs its duration and continuation machinery); guitar tab with the XT front end in the worker */
  active(P){return this.on()&&typeof XT!=='undefined'&&XT.frontOn()&&S.inst==='guitar'&&P.kind==='tab'&&P.mode==='mic'&&!P.wait&&!!Hear.worker&&Hear.ok;},
  STD:[64,59,55,50,45,40],  // OpenStringNotes, high E first (the coefficient table's string order)
  TOL:1500000,              // configured tolerance 150 ms, in 100 ns ticks
  reset(){Hear.xnRes=[];Hear.post({t:'xtnreset'});},
  /* chart times: song seconds (beats at the written tempo) to ticks by truncation, like SecondsToTimeSpan */
  ticks(sec){return Math.trunc(sec*1e7);},
  inputs(P,n){
    const notes=P.notes.filter(x=>!x.rest),i=notes.indexOf(n),spb=60/P.bpm,on=x=>this.ticks(x.start*spb),dur=x=>this.ticks(x.beats*spb),t=on(n),MS=10000;
    let dPrev=-1,dNext=-1,rPrev=-1,rNext=-1,arp=false;
    /* ordinary inter-onset intervals: outward in chart order, gaps under 1 ms skipped */
    for(let k=i-1;k>=0;k--){const g=t-on(notes[k]);if(g<MS)continue;dPrev=g;break;}
    for(let k=i+1;k<notes.length;k++){const g=on(notes[k])-t;if(g<MS)continue;dNext=g;break;}
    /* repeat intervals: the first event with the same fret array strictly within tolerance + 100 ms */
    const lim=this.TOL+100*MS,same=x=>x.s===n.s&&x.f===n.f;
    for(let k=i-1;k>=0;k--){const g=t-on(notes[k]);if(g>=lim)break;if(g<MS)continue;if(same(notes[k])){rPrev=g;break;}}
    for(let k=i+1;k<notes.length;k++){const g=on(notes[k])-t;if(g>=lim)break;if(g<MS)continue;if(same(notes[k])){rNext=g;break;}}
    /* arpeggio permission (PerformingExercise): an earlier note within 2 s still sounding past onset - 30 ms */
    for(let k=i-1;k>=0;k--){const p=notes[k];if(!(on(p)>t-2e7))break;if(on(p)+dur(p)>t-30*MS){arp=true;break;}}
    const prev=i>0?notes[i-1]:null,s=5-n.s;
    /* the onset on the frame clock: the chart beat mapped to the AudioContext clock now, plus the input latency the
       app's own judging subtracts from frame times (ADAPTER: the document subtracts it from the frame instead) */
    const onsetSec=P.lastAudio+(n.start-P.t)/P.bps()+(Ear.lat||0);n.xnOnset=onsetSec;
    return[n.midi,s,...this.STD,0,Math.round(onsetSec*1e7),this.TOL,dPrev,dNext,rPrev,rNext,P.speed,arp?1:0,i===0?1:0,
      prev&&prev.midi===n.midi?1:0,prev?t-on(prev):0,prev&&prev.state==='hit'?1:0];},
  /* ADAPTER: a note is described to the worker shortly before it is due, so the beat-to-clock mapping is fresh */
  send(P,bps){for(let id=0;id<P.notes.length;id++){const n=P.notes[id];if(n.rest||n.judged||n.xnSent||n.midi==null||n.s==null)continue;
      if((n.start-P.t)/bps>.6)continue;n.xnSent=true;Hear.post({t:'xtev',gen:Hear.gen,id,v:this.inputs(P,n)});}},
  REASON:{0:'accepted',1:'unclassified',2:'tonality',3:'onset too weak',4:'level after crosstalk',5:'other notes present',12:'below noise floor',13:'wrong octave'},
  apply(P){const R=Hear.xnRes;if(!R||!R.length)return;Hear.xnRes=[];
    for(const r of R){const n=P.notes[r.id];if(!n||n.rest)continue;n.xn=r;if(n.judged)continue;
      if(r.acc){const off=Math.max(-.3,Math.min(.3,r.onset-n.xnOnset));P.hitMic(n,off);}
      else P.missXT(n,r);}}};
