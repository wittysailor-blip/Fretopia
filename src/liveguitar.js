/* Shared by the lesson worker and the inline player. A tracker belongs
   to one capture epoch. Its timestamps use sample positions, so neither
   packet size nor latency compensation can move the original attack. */
class LiveGuitar {
  constructor(rate,first){
    this.rate=rate;
    this.ended=[];
    this.tracker=guitarTranscriber(rate,n=>{
      this.ended.push({start:n.start,end:n.end,midi:n.midi});
      if(this.ended.length>24)this.ended.shift();
    },first/rate);
  }
  push(samples){this.tracker.push(samples);}
  notes(){return this.ended.concat(this.tracker.notes);}
  fresh(a,n){
    const dt=n.start-a.start/this.rate;
    return dt>=-.035&&dt<.10&&n.end-n.start>=.06&&
      a.t+dt+.06<a.until&&!Ear.inGlide(a.t+dt+.045);
  }
  // Only supplement YIN if another, earlier string is still sounding.
  // Two direct peak readings guard against octave copies and releases.
  overlap(a,midi,views){
    const notes=this.notes();
    const note=notes.find(n=>n.midi===midi&&this.fresh(a,n));
    if(!note||!notes.some(n=>n.start<note.start-.10&&n.end>=note.start+.03&&
       (n.midi-midi)%12!==0))return false;
    let count=0;
    for(const {chroma:v} of views){
      if(!v||v.t<a.t+.035||v.t>=a.t+.18||v.t+.047>=a.until)continue;
      if(v.peaks?.[midi-v.m0]>=.12&&Ear.voiceAt(v.t)==='clear')count++;
      else count=0;
      if(count>=2)return true;
    }
    return false;
  }
  // The gate and chord name never award credit. Supplement the
  // attack fit with sustained pitches, then regrade the same plans.
  recover(a,base,plans,result,rd){
    if(base.status!=='RETRY')return base;
    const fresh=this.notes().filter(n=>this.fresh(a,n)).map(n=>n.midi);
    const confirmed=[],partials=[];
    if(result){
      if(!result.sure||!result.pitches||plans.some(p=>p.mode==='EXACT'))return base;
      const {pcs,root,type}=chordParse(result.heard);
      const target=new Set(base.notes.map(m=>m%12));
      if(pcs.length!==target.size||!pcs.every(pc=>target.has(pc)))return base;
      // A weak inferred third can flip major and minor. If the
      // original fit lacked that class, require a clear energy margin
      // over the opposite third across the attack.
      if((type===''||type==='m')&&!base.matched.some(m=>m%12===pcs[1])){
        const energy=pc=>rd.reduce((sum,v)=>sum+v.pe[pc],0);
        if(energy(pcs[1])<=1.20*energy((root+(type==='m'?4:3))%12))return base;
      }
      for(const m of base.notes){
        const count=rd.filter(v=>!v.mono&&v.peaks[m-v.m0]>=.08).length;
        if(count<3)continue;
        const measured=fresh.includes(m)||result.pitches[m-38]>=.50||result.fingering?.midis.includes(m);
        if(measured||count>=.75*rd.length&&a.fit.direct[m-38]>=.12)confirmed.push(m);
      }
      // A higher harmonic can look like an extra string. Never
      // discount a bass note, a fresh pluck or an independent overtone.
      for(const m of base.extra){
        const k=m-38;
        if(result.pitches[k]>=.15||fresh.includes(m)||a.fit.partial[k]>=.50||
           !confirmed.some(low=>[12,19,24].includes(m-low)))return base;
        partials.push(m);
      }
    }else{
      // Exact tabs have no chord prior. Only recover one quiet string
      // with both a fresh transcription and a partial physical fit.
      if(base.reason!=='MISSING'||base.missing.length!==1)return base;
      const [m]=base.missing,k=m-38;
      if(fresh.includes(m)&&a.fit.direct[k]>=.10&&a.fit.r[k]>=.12)confirmed.push(m);
    }
    if(!confirmed.length)return base;
    const revised=guitarDecision(a.fit,plans,{confirmed,partials});
    if(revised.status!=='PASS'||revised.notes.join()!==base.notes.join())return base;
    return {...revised,confirmed,partials};
  }
  // An ordinary chord symbol specifies tones, not octave doublings.
  // Require the written tones at actual string pitches on two nearby
  // frames. A brief dropout may separate them during a pick sweep.
  symbol(base,result,rd){
    const target=new Set(base.notes.map(m=>m%12));
    const chord=CHORD_VOCAB.find(c=>c.pcs.length===target.size&&c.pcs.every(pc=>target.has(pc)));
    if(!chord||rd.length<6)return null;
    if(result.sure&&!chordParse(result.heard).pcs.every(pc=>target.has(pc)))return null;
    if(chord.type===''||chord.type==='m'){
      // Both the third's total energy and its direct peak at the
      // charted octave must beat the competing major/minor third.
      const third=chord.pcs[1],step=chord.type==='m'?1:-1;
      const strings=base.notes.filter(m=>m%12===third);
      const energy=pc=>rd.reduce((s,v)=>s+v.pe[pc],0);
      const peak=d=>rd.reduce((s,v)=>s+Math.max(...strings.map(m=>v.peaks[m+d-v.m0]||0)),0);
      const direct=peak(0),rival=peak(step);
      const margin=direct>2*rival?1.1:1.2;
      if(energy(third)<=margin*energy((third+step+12)%12)||direct<=1.3*rival)return null;
    }
    // For an independently identified triad, a higher fifth can
    // replace an absent fifth. Never substitute the defining third.
    const notes=base.notes.slice();
    const fifth=(chord.root+7)%12;
    if(result.sure&&target.has(fifth)){
      const i=notes.findIndex(m=>m%12===fifth),m=notes[i];
      if(m+12<=76&&!notes.includes(m+12)&&rd.every(v=>v.peaks[m-v.m0]<.08)&&
         rd.filter(v=>v.peaks[m+12-v.m0]>=.15).length>=3)notes[i]+=12;
    }
    const candidate={...base,notes,status:'PASS',reason:null,symbol:true};
    const acc={};
    let previous=null;
    for(const v of rd){
      if(!guitarFrameOK(v,candidate,acc))continue;
      if(previous&&v.t>previous.t&&v.t-previous.t<.055){
        const matched=notes.filter(m=>[previous,v].some(f=>f.peaks[m-f.m0]>=.08));
        if(new Set(matched.map(m=>m%12)).size===target.size){
          return {...candidate,matched,missing:notes.filter(m=>!matched.includes(m)),
            heard:[...new Set([...base.heard,...matched])]};
        }
      }
      previous=v;
    }
    return null;
  }
  review(a,base,plans,kind,views,age){
    if(base.status==='UNSCORABLE')return base;
    const open=a.until===Infinity;
    if(kind==='tab'){
      if(base.reason==='MISSING'&&open&&age<.24)return null;
      return this.recover(a,base,plans,null);
    }
    // Keep frames whose entire window precedes the next pluck. Give
    // the temporal decoder seven views when the attack lasts that long.
    if(open&&a.awaitSustain&&age<.50)return null;
    const before=[],rd=[];
    for(const {chroma:v} of views){
      if(!v||!(v.max>0))continue;
      const dt=v.t-a.t;
      if(dt>=-.30&&dt<-.06)before.push(v);
      if(dt>=.035&&dt<.45&&v.t+.047<a.until)rd.push(v);
    }
    if(open&&age<.50&&rd.length<7)return null;
    const voice=rd.filter(v=>Ear.inGlide(v.t)||Ear.voiceAt(v.t)==='voice').length>rd.length/2;
    let result=ccRecognize(rd,null,a.fit,before,voice);
    // Persistent hum can dominate every raw peak. Retry the gate on
    // room-subtracted peaks, but require a confident independent name
    // on the original frames and an already passing physical shape.
    if(!result&&!voice&&base.status==='PASS'&&before.length>=4&&rd.length>=6){
      const floor=ccBackground(before,rd[0].act.length);
      const clean=rd.map(v=>{
        const peaks=v.peaks.map((x,k)=>Math.max(0,x-1.5*floor[k]/v.rms));
        const max=Math.max(.001,...peaks);
        return {...v,peaks:peaks.map(x=>x/max)};
      });
      if(strumScore(strumFeatures(clean,a.fit))>=STRUM_THRESHOLD){
        const check=ccJudge(rd,null,a.fit,before);
        if(check.sure&&chordParse(check.heard).pcs.every(pc=>base.notes.some(m=>m%12===pc)))result=check;
      }
    }
    const symbol=plans.length===1&&plans[0].mode==='SYMBOL';
    if(symbol&&!voice&&!result&&rd.length>=11){
      // Exclude the initial string sweep and gate the sustained
      // section on its own. Never use this to clear a voice flag.
      result=ccRecognize(rd.slice(4),null,a.fit,before);
    }
    const verdict=result&&(symbol?this.symbol(base,result,rd)||base:this.recover(a,base,plans,result,rd));
    if(verdict?.status!=='PASS'&&open&&age<.50){
      a.awaitSustain=true;
      return null;
    }
    if(!result)return {status:'UNSCORABLE',reason:'UNCLEAR'};
    const {heard,sure,fingering}=result;
    return {...verdict,recognition:{heard,sure,shape:fingering?.shape}};
  }
}
