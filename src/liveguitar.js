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
  contradicts(heard,notes){
    const p=chordParse(heard);if(!p)return false;
    const target=new Set(notes.map(m=>m%12)),t=CHORD_VOCAB.find(c=>c.pcs.length===target.size&&c.pcs.every(pc=>target.has(pc)));
    if(!t)return false;
    if(p.root!==t.root)return true;
    if(t.type!==''&&t.type!=='m')return false;
    const third=t.pcs[1],rival=(t.root+(t.type==='m'?4:3))%12;
    return p.pcs.includes(rival)&&!p.pcs.includes(third);
  }
  recover(a,base,plans,result,rd){
    const strict=this.recoverShape(a,base,plans,result,rd);
    if(strict.status!=='RETRY'||!result||!rd)return strict;
    return this.consensus(a,base,plans,result,rd)||strict;
  }
  // Two independent detectors agree: the chord recogniser (pitch-class level, as chord
  // estimation is evaluated: Harte 2010; Pauwels & Peeters, ICASSP 2013) names the
  // charted chord with confidence, and the attack fit hears most of the chord's tones.
  // Combining them (Kittler et al., IEEE TPAMI 1998) accepts a correct chord whose exact
  // octave layout the fit could not resolve (Humphrey & Bello, ICASSP 2014: voicing from
  // audio is ambiguous). A wrong string is still caught: a fresh pluck of a pitch class
  // outside the chord, or a recogniser that names another chord, keeps the retry.
  consensus(a,base,plans,result,rd){
    if(plans.some(p=>p.mode==='EXACT')||!['EXTRA','MISSING','SINGLE'].includes(base.reason))return null;
    const target=new Set(base.notes.map(m=>m%12));
    const named=result.sure&&chordParse(result.heard);
    let parsed=named;
    if(named&&(named.pcs.length!==target.size||!named.pcs.every(pc=>target.has(pc))))return null;
    if(!named){
      // Without a confident name, the chroma frame check (two consecutive frames that match
      // the chord, the play-along rule before v53) stands in for the recogniser, and only
      // for strings the fit could not resolve: never for an extra string.
      if(result.sure||base.reason!=='MISSING')return null;
      parsed=CHORD_VOCAB.find(c=>c.pcs.length===target.size&&c.pcs.every(pc=>target.has(pc)));
      if(!parsed)return null;
      const pass={...base,status:'PASS',symbol:false,matched:base.notes},acc={};
      let run=0,ok=false;
      for(const v of rd){if(guitarFrameOK(v,pass,acc)){if(++run>=2){ok=true;break;}}else run=0;}
      if(!ok)return null;
    }
    const {pcs,root,type}=parsed;
    const heardPcs=new Set(base.heard.filter(m=>base.notes.some(t=>(t-m)%12===0)).map(m=>m%12));
    if(!heardPcs.has(root)||heardPcs.size<Math.min(2,target.size))return null;
    if(type===''||type==='m'){
      const energy=pc=>rd.reduce((sum,v)=>sum+(v.pe?.[pc]||0),0);
      const third=pcs[1],rival=(root+(type==='m'?4:3))%12;
      if(energy(third)<=(heardPcs.has(third)?1.0:1.2)*energy(rival))return null;
    }
    const fresh=this.notes().filter(n=>this.fresh(a,n)).map(n=>n.midi);
    for(const m of base.extra){
      if(target.has(m%12))continue;
      if(fresh.includes(m)&&a.fit.direct[m-38]>=.20)return null;
      if((result.pitches?.[m-38]||0)>=.50)return null;
    }
    const matched=base.notes.filter(m=>heardPcs.has(m%12));
    return {...base,status:'PASS',reason:null,matched,missing:base.notes.filter(m=>!matched.includes(m)),consensus:true};
  }
  recoverShape(a,base,plans,result,rd){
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
    if(!chord||rd.length<4)return null;
    const named=result.sure&&chordParse(result.heard);
    if(result.sure&&(!named||named.pcs.length!==target.size||!named.pcs.every(pc=>target.has(pc))))return null;
    // Only an independently named chord with physical support for at
    // least two tones may use the shorter, four-frame decision.
    if(rd.length<6&&(!named||new Set(base.matched.map(m=>m%12)).size<2))return null;
    if(chord.type===''||chord.type==='m'){
      // Both the third's total energy and its direct peak at the
      // charted octave must beat the competing major/minor third.
      const third=chord.pcs[1],step=chord.type==='m'?1:-1;
      const strings=base.notes.filter(m=>m%12===third);
      const peak=(v,d)=>Math.max(...strings.map(m=>v.peaks[m+d-v.m0]||0));
      const total=d=>rd.reduce((s,v)=>s+peak(v,d),0);
      const direct=total(0),rival=total(step);
      const margin=direct>2*rival?1.1:1.2;
      if(direct<=1.3*rival)return null;
      const other=(third+step+12)%12;
      const balance=frames=>frames.reduce((s,v)=>s+v.pe[third]-margin*v.pe[other],0);
      if(balance(rd)<=0){
        // A slow sweep can expose bass harmonics before the third sounds.
        // Only reconsider a confident match. Start at the first stable
        // peak of EITHER third, keeping the full-strum direct-peak veto.
        if(!named||direct<=2*rival)return null;
        const begin=rd.findIndex((v,i)=>i+1<rd.length&&[0,step].some(d=>
          peak(v,d)>=.08&&peak(rd[i+1],d)>=.08));
        if(begin<=0||begin>rd.length/2||rd.length-begin<6||balance(rd.slice(begin))<=0)return null;
      }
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
    const candidate={...base,notes,status:'PASS',reason:null,symbol:true,named:!!named};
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
    // Sequential decision (Wald 1945; Ebihara et al., ICLR 2021): look again at every new view and
    // stop as soon as the evidence passes, instead of freezing until a fixed 0.5 s horizon.
    const before=[],rd=[];
    // The frames before a strum estimate the room's background. When the previous strum is
    // still inside that window, those frames are music, not noise: a repeated chord would be
    // subtracted from itself. Keep only frames older than the previous attack, as a noise
    // tracker keeps to non-speech minima (Martin, IEEE TSAP 2001).
    let prev=-Infinity;
    for(const x of Ear.attacks?.list||[])if(x!==a&&x.t<a.t-.03&&x.t>prev)prev=x.t;
    for(const {chroma:v} of views){
      if(!v||!(v.max>0))continue;
      const dt=v.t-a.t;
      if(dt>=-.30&&dt<-.06&&v.t<prev-.01||dt>=-.30&&dt<-.06&&prev<a.t-.36)before.push(v);
      if(dt>=.035&&dt<.45&&v.t+.047<a.until)rd.push(v);
    }
    const symbol=plans.length===1&&plans[0].mode==='SYMBOL';
    if(open&&age<.50&&rd.length<7){
      // Only rerun the recognizer when another analysis frame arrives.
      // A named chart can resolve apparent extras from ringing harmonics
      // if the complete triad also passes the direct-pitch checks.
      if(rd.length<4||a.earlyViews===rd.length)return null;
      // Early (four-frame) credit only for a shape that already passes on its own: an early name over an extra
      // string credited an E major on an Em chart (lesson_replay, chord-name charts)
      if(base.status!=='PASS')return null;
      a.earlyViews=rd.length;
      const early=ccRecognize(rd,null,a.fit,before,false);
      const p=early?.sure&&chordParse(early.heard),target=new Set(base.notes.map(m=>m%12));
      if(!p||p.pcs.length!==target.size||!p.pcs.every(pc=>target.has(pc)))return null;
      if(rd.some(v=>Ear.inGlide(v.t)||Ear.voiceAt(v.t)==='voice'))return null;
      const verdict=symbol?this.symbol(base,early,rd):base;
      if(!verdict)return null;
      return {...verdict,early:true,recognition:{heard:early.heard,sure:true,shape:early.fingering?.shape}};
    }
    if(open&&a.awaitSustain&&age<.50&&rd.length===a.lastViews)return null;
    a.lastViews=rd.length;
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
    if(symbol&&!voice&&!result&&rd.length>=11){
      // Exclude the initial string sweep and gate the sustained
      // section on its own. Never use this to clear a voice flag.
      result=ccRecognize(rd.slice(4),null,a.fit,before);
    }
    let verdict=result&&(symbol?this.symbol(base,result,rd)||base:this.recover(a,base,plans,result,rd));
    const key=[...new Set(base.notes.map(m=>m%12))].sort().join();
    // Chord continuity (temporal smoothing, as HMM/CRF chord decoders do: Mauch & Dixon 2010;
    // Korzeniowski & Widmer 2016): a repeat of a chord verified on the previous strum, with the
    // recogniser again naming it, may lack a string in a short strum. Never for an extra string.
    if(symbol&&verdict?.status==='RETRY'&&verdict.reason==='MISSING'&&result?.sure&&
       this.lastPass&&this.lastPass.key===key&&a.t-this.lastPass.t<1.5){
      const p=chordParse(result.heard),target=new Set(base.notes.map(m=>m%12));
      if(p&&p.pcs.length===target.size&&p.pcs.every(pc=>target.has(pc))&&verdict.matched.length>=2)
        verdict={...verdict,status:'PASS',reason:null,repeat:true};
    }
    // Veto (Kittler et al. 1998: a confident detector that disagrees outweighs a weak agreement): when the
    // recogniser is sure of a chord with another root, or the other major/minor third, it is not the charted
    // chord, whatever the attack fit passed. A same-root extension (Cadd9 for C) is no veto.
    if(verdict?.status==='PASS'&&result?.sure&&this.contradicts(result.heard,base.notes))
      verdict={...verdict,status:'RETRY',reason:'WRONG_CHORD'};
    if(verdict?.status==='PASS')this.lastPass={t:a.t,key};
    if(verdict?.status!=='PASS'&&open&&age<.50){
      a.awaitSustain=true;
      return null;
    }
    if(!result)return {status:'UNSCORABLE',reason:'UNCLEAR'};
    const {heard,sure,fingering}=result;
    return {...verdict,recognition:{heard,sure,shape:fingering?.shape}};
  }
}
