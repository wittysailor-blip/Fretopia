/* ================= What chord is this? =================
   Name a strum without assuming a particular fingering. A selected target is
   graded separately with the same voicing and frame checks as play-along. */
const CC_ASCII=['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'];
const CC_TARGETS=['G','C','Cadd9','D','Em','Am','E','A','Dm','F','Bm'];
const ccPretty=n=>String(n||'').replace('#','♯').replace(/^([A-G])b/,'$1♭');
function ccAscii(v){return CC_ASCII[v.root]+v.type;}
/* Learn the recent room spectrum from frames ending before the attack.
   Peaks are relative to the loudest bin. RMS puts them on a comparable
   scale between frames. Take a median so brief clicks don't set the floor. */
function ccBackground(before,n){
  const floor=new Float32Array(n);
  if(before.length<4)return floor;
  const col=new Float32Array(before.length);
  for(let i=0;i<n;i++){
    for(let j=0;j<before.length;j++){
      const v=before[j];
      col[j]=(v.peaks?.[i]||0)*(v.rms||0);
    }
    floor[i]=col.sort()[col.length>>1];
  }
  return floor;
}
/* Klapuri-style iterative estimation and cancellation on the existing
   semitone peak grid. Pick up to six fundamentals by harmonic salience.
   Remove only a share of each upper partial, since a second string may
   also sound there. The offsets below correspond to harmonics 2 to 8.
   Don't normalise a tiny remainder after background subtraction. */
const CC_PARTIALS=[12,19,24,28,31,34,36];
function ccCancel(peaks){
  if(Math.max(...peaks)<.20)return null;
  const left=peaks.slice(),clean=peaks.slice();
  for(let string=0;string<6;string++){
    let best=-1,score=0;
    for(let i=0;i<left.length;i++){
      if(left[i]<.08)continue;
      let s=left[i];
      for(let j=0;j<CC_PARTIALS.length;j++)s+=(left[i+CC_PARTIALS[j]]||0)/(j+2);
      if(s>score){score=s;best=i;}
    }
    if(best<0)break;
    /* A bright single string can supply the root, fifth and major third
       by itself. Require a peak outside its harmonic series. */
    if(string===0&&!peaks.some((x,i)=>x>=.04&&i!==best&&!CC_PARTIALS.includes(i-best)))return null;
    const level=left[best];
    left[best]=0;
    for(let j=0;j<CC_PARTIALS.length;j++){
      const k=best+CC_PARTIALS[j];
      if(!left[k])continue;
      left[k]-=Math.min(.8*left[k],level/(j+2));
      clean[k]=left[k];
    }
  }
  return clean;
}
function ccSpectrum(rd,before){
  const {m0,act}=rd[0];
  if(!act||!Number.isInteger(m0))return null;
  const n=act.length;
  const floor=ccBackground(before,n),mean=new Float32Array(n);
  for(const v of rd){
    if(v.mono||!v.act||v.m0!==m0)continue;
    const p=v.peaks||v.act;
    for(let i=0;i<n;i++){
      const excess=Math.max(0,p[i]-(v.rms?1.5*floor[i]/v.rms:0));
      mean[i]+=Math.sqrt(v.act[i])*excess/rd.length;
    }
  }
  const clean=ccCancel(mean);
  if(!clean)return null;
  const power=new Float32Array(12);
  let total=0;
  for(let i=0;i<n;i++){
    const q=clean[i]*clean[i];
    power[(i+m0)%12]+=q;total+=q;
  }
  if(!(total>0))return null;
  for(let i=0;i<12;i++)power[i]/=total;
  return power;
}
/* Stark & Plumbley: the residual is the fraction of energy outside a
   chord's pitch mask. Penalise four-tone masks for covering more bins. */
function ccResidual(power,pcs){
  let out=1;
  for(const pc of pcs)out-=power[pc];
  return Math.max(0,out);
}
/* Combine pitch, chord and time evidence from this attack only. A stable
   class needs a peak and salience at the same MIDI bin. Count octave
   doubles once per frame, but retain distinct notes for the voice check. */
function ccHybrid(rd,estimate){
  const notes=new Float32Array(12),stable=new Float32Array(12),played=[];
  for(let i=0;i<estimate.notes.length;i++){
    const midi=38+i,pc=midi%12,p=estimate.notes[i];
    notes[pc]=Math.max(notes[pc],p);
    if(p>=.50)played.push(midi);
  }
  for(const v of rd){
    if(v.mono)continue;
    let mask=0;
    for(let m=38;m<=84;m++){
      const i=m-v.m0;
      if(v.peaks[i]>=.08&&v.act[i]>=.12)mask|=1<<(m%12);
    }
    for(let pc=0;pc<12;pc++)if(mask&(1<<pc))stable[pc]++;
  }
  for(let pc=0;pc<12;pc++)stable[pc]/=rd.length;
  const bass=played.length?played[0]%12:null;
  return {notes,stable,bass,played,chroma:estimate.chroma};
}

/* Require separation from competing tones before using model evidence
   to resolve a weak string or a conflict about the third. */
function ccConsensus(h,pcs){
  if(!h)return false;
  const weakest=Math.min(...pcs.map(pc=>h.chroma[pc]));
  if(weakest<.5||h.chroma.some((p,i)=>!pcs.includes(i)&&p>weakest-.25))return false;
  return pcs.every(pc=>h.notes[pc]>=.40||h.stable[pc]>=.35);
}

/* To overrule the measured major/minor balance require the actual third
   to win in both the neural note estimates and sustained direct peaks. */
function ccThirdConfirmed(h,name){
  const chord=chordParse(name);
  if(!ccConsensus(h,chord.pcs))return false;
  const third=chord.pcs[1],other=(chord.root+(chord.type==='m'?4:3))%12;
  return h.notes[third]>=.50&&h.notes[third]>h.notes[other]&&
    h.stable[third]>=.35&&h.stable[third]>h.stable[other];
}

/* Guitar strings sometimes trigger the speech glide detector. A flagged
   attack must still pass normal naming and have at least four matching
   pitches across multiple classes, with very little unexplained energy. */
function ccPolyphonic(h,pcs){
  if(!h||h.played.length<4||h.played.length>6)return false;
  if(h.played.some(m=>!pcs.includes(m%12)))return false;
  return pcs.filter(pc=>h.chroma[pc]>=.85&&h.notes[pc]>=.5&&h.stable[pc]>=.35).length>=2;
}

function ccRank(c,power,learned,hybrid){
  const rank=[];
  for(const v of CHORD_VOCAB){
    const residual=ccResidual(power,v.pcs),sim=cosSim(c,v.tpl);
    const agreement=learned?(sim+cosSim(learned,v.tpl))/2:sim;
    let fused=agreement;
    if(hybrid){
      const notes=cosSim(hybrid.notes,v.tpl),stable=cosSim(hybrid.stable,v.tpl);
      const weight=ccConsensus(hybrid,v.pcs) ? .15 : .04;
      fused=(1-2*weight)*agreement+weight*(notes+stable);
      if(hybrid.bass===v.root)fused+=.012;
    }
    const score=fused-.10*residual-(v.pcs.length>3 ? .02 : 0);
    rank.push({name:ccAscii(v),sim,residual,score});
  }
  return rank.sort((a,b)=>b.score-a.score);
}
/* One strong class must come from the attack fit. A later string can
   supply the second if it carries at least 10% of the cleaned power. */
function ccStrongClasses(fit,minQuality=.55){
  const strong=new Set();
  if(!fit||fit.error||!Number.isFinite(fit.quality)||fit.quality<minQuality||fit.r?.length!==47)return strong;
  const strength=guitarStrengths(fit);
  for(let i=0;i<strength.length;i++){
    if(strength[i]>=.48&&fit.direct?.[i]>=.08)strong.add((38+i)%12);
  }
  return strong;
}
function ccSupported(rd,name,strong,power,learned,hybrid){
  const chord=chordParse(name);
  if(!chord.pcs.some(pc=>strong.has(pc)))return false;
  // A quiet string can fall below the relative power cutoffs. Accept that
  // case only with agreement on every tone and the same three-frame check.
  const consensus=ccConsensus(hybrid,chord.pcs);
  const complete=learned&&chord.pcs.every(pc=>power[pc]>0)&&
    (chord.pcs.every(pc=>learned[pc]>=.65)||consensus);
  if(!complete){
    if(chord.pcs.filter(pc=>strong.has(pc)||power[pc]>=.10).length<2)return false;
    if(chord.pcs.filter(pc=>power[pc]>=.003||(strong.has(pc)&&power[pc]>0)).length<3)return false;
  }
  let run=0;
  for(const v of rd){
    const peaks=v.peaks||v.act,classes=new Set();
    if(!v.mono&&peaks&&chordFit(v.c,chord).ok&&outsiderRatio(v.c,chord)<=OUTSIDER_MAX){
      for(let i=0;i<peaks.length;i++){
        const pc=(v.m0+i)%12;
        if(peaks[i]>=(v.peaks ? .08 : .12)&&v.c[pc]>0&&chord.pcs.includes(pc))classes.add(pc);
      }
    }
    if(classes.size<3)run=0;
    else if(++run>=3)return true;
  }
  return false;
}
/* Score a span of the attack without seeing the selected target.
   The name combines the average reading with learned chroma. Plain major and minor chords win unless a 7th, sus or dim chord fits
   clearly better: a ringing open string easily adds a 7th, and a player testing G wants to hear "G", not "Gmaj7". */
function ccName(rd,evidence,before,phase){
  const avg=new Float32Array(12),pe=new Float32Array(12);let n=0;
  for(const v of rd){for(let i=0;i<12;i++){avg[i]+=v.c[i];pe[i]+=v.pe?v.pe[i]:0;}n++;}
  const strong=ccStrongClasses(evidence);
  const power=n&&strong.size?ccSpectrum(rd,before):null;
  const estimate=power&&phase>=3?learnedPitch(rd,evidence):null;
  const learned=estimate?.chroma,hybrid=estimate&&phase>=4?ccHybrid(rd,estimate):null;
  const rank=power?ccRank(avg,power,learned,hybrid):[],tri=rank.find(x=>/^[A-G][b#]?m?$/.test(x.name));
  const pick=tri&&rank[0].score-tri.score<=(hybrid ? .09 : .08)?tri:rank[0];
  const matches=x=>{
    if(!x||!(x.residual<=.35&&x.sim>.62))return false;
    const ratio=outsiderRatio(avg,x.name);
    return ratio<=OUTSIDER_MAX||(ratio<=1.10&&ccConsensus(hybrid,chordParse(x.name).pcs)&&
      outsiderRatio(hybrid.stable,x.name)<.5);
  };
  let heard=matches(pick)?pick.name:null;
  /* the third decides major or minor; if it disagrees, the other one is the better guess when it fits nearly as well */
  if(heard&&pick===tri&&!thirdOK(pe,heard)&&!ccThirdConfirmed(hybrid,heard)){
    const alt=heard.endsWith('m')?heard.slice(0,-1):heard+'m',a=rank.find(x=>x.name===alt);
    heard=matches(a)&&pick.score-a.score<.06?alt:null;
  }
  if(heard&&!ccSupported(rd,heard,strong,power,learned,hybrid))heard=null;
  const top=rank.find(x=>x.name===heard),hp=heard&&chordParse(heard);
  /* sure: nothing with another root comes close (a richer chord on the same root, like Gmaj7 for G, doesn't count against it) */
  const second=rank.find(x=>x.name!==heard&&!(hp&&chordParse(x.name).root===hp.root));
  const sure=!!(heard&&top&&second&&top.score-second.score>.03);
  const polyphonic=sure&&top.residual<=.08&&ccPolyphonic(hybrid,hp.pcs);
  return {heard,sure,polyphonic,rank,avg,estimate};
}

/* Second pass for a quiet string. Use only a gated attack with a
   consistent triad across three consecutive non-mono frames. The result
   remains tentative and cannot clear a voice flag or supply a fingering. */
function ccRecover(rd,fit,before,whole){
  if(rd.length<8||rd.some((v,i)=>i&&ccTimeGap(rd,i))||fit?.error||!(fit?.quality>=.45)||
     strumScore(strumFeatures(rd,fit))<.90)return null;
  const strong=ccStrongClasses(fit,.45);
  if(!strong.size)return null;
  const estimate=whole.estimate||learnedPitch(rd,fit);
  if(!estimate)return null;
  const h=ccHybrid(rd,estimate);
  let rank=whole.rank;
  if(!rank.length){
    const power=ccSpectrum(rd,before);
    if(!power)return null;
    rank=ccRank(whole.avg,power,h.chroma,h);
  }
  const top=rank[0],chord=chordParse(top.name);
  if(!['','m'].includes(chord.type)||top.sim<.68||top.residual>.35||
     outsiderRatio(whole.avg,chord)>.95)return null;
  const {pcs,root}=chord;
  if(!pcs.some(pc=>strong.has(pc))||!pcs.includes(h.bass))return null;
  const weak=Math.min(...pcs.map(pc=>h.chroma[pc]));
  if(weak<.15||h.chroma.some((p,i)=>!pcs.includes(i)&&p>weak-.10))return null;
  if(pcs.filter(pc=>h.chroma[pc]>.55&&h.stable[pc]>.35).length<2)return null;
  // A weak fifth is less ambiguous than a weak third. A major third
  // can be the root's fifth harmonic, so require sustained salience.
  if(Math.round(h.stable[pcs[1]]*rd.length)<3)return null;
  if(fit.quality<.55&&pcs.some(pc=>h.stable[pc]<.30))return null;
  const other=(root+(chord.type==='m'?4:3))%12;
  let run=0;
  for(const v of rd){
    if(v.mono||!v.peaks||!(v.rms>0)){run=0;continue;}
    const direct=pc=>{
      let best=0;
      for(let i=0;i<v.peaks.length;i++){
        if((i+v.m0)%12===pc)best=Math.max(best,v.peaks[i]);
      }
      return best;
    };
    const levels=pcs.map(direct);
    if(Math.min(...levels)<.035||levels.filter(p=>p>=.08).length<2||
       levels[1]<=direct(other)||!chordFit(v.c,chord).ok)run=0;
    else if(++run===3)return {...whole,heard:top.name,rank,sure:false,polyphonic:false};
  }
  return null;
}

/* One decision per attack. Only reconsider an uncertain or unnamed strum.
   The decoded span must independently pass all the naming checks, using
   the original fit and room floor. Voice clearance and target grading
   always use the full attack. Earlier phases are benchmark controls. */
function ccJudge(rd,target,evidence,before=[],phase=9){
  const n=rd.length,whole=ccName(rd,evidence,before,phase);
  let decision=whole;
  if(phase>=5&&!whole.sure&&whole.rank.length&&n>6){
    const path=ccTemporal(rd,whole.rank),segment=ccSegment(rd,path);
    if(segment&&segment.end-segment.start<n){
      const part=ccName(rd.slice(segment.start,segment.end),evidence,before,phase);
      if(part.sure&&part.heard===segment.name)decision=part;
    }
  }
  if(phase>=9&&!decision.heard)decision=ccRecover(rd,evidence,before,whole)||decision;
  const {heard,sure,rank}=decision;
  const verdict=target?guitarDecision(evidence,guitarChordPlans(target)):null;
  let counts=target?false:null;if(verdict?.status==='PASS'){let run=0;const acc={};for(const v of rd){if(guitarFrameOK(v,verdict,acc)){if(++run>=2){counts=true;break;}}else run=0;}}
  const shown=heard?[rank.find(x=>x.name===heard),...rank.filter(x=>x.name!==heard)].slice(0,4):[];
  let fingering=null,tabEstimated=false;
  if(phase>=6&&heard&&sure){
    const probs=phase>=7?tabProbabilities(decision.estimate):null;
    tabEstimated=!!probs;
    fingering=ccFingering(heard,decision.estimate?.notes,probs);
  }
  return{heard,sure,fingering,tabEstimated,pitches:decision.estimate?.notes,polyphonic:whole.polyphonic,rank:shown,avg:whole.avg,n,counts,verdict,target,at:Date.now(),bass:rd.find(v=>v.bass!=null)?.bass};}
function wavOf(x,sr){const b=new ArrayBuffer(44+x.length*2),d=new DataView(b),w=(o,s)=>{for(let i=0;i<s.length;i++)d.setUint8(o+i,s.charCodeAt(i));};
  w(0,'RIFF');d.setUint32(4,36+x.length*2,true);w(8,'WAVE');w(12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,sr,true);d.setUint32(28,sr*2,true);d.setUint16(32,2,true);d.setUint16(34,16,true);
  w(36,'data');d.setUint32(40,x.length*2,true);for(let i=0;i<x.length;i++)d.setInt16(44+i*2,Math.max(-1,Math.min(1,x[i]))*32767,true);return new Blob([b],{type:'audio/wav'});}

/* Reject non-strums before naming or testing a target. A rejected
   attack must not set the level used to filter subsequent strums. */
function ccRecognize(rd,target,evidence,before,voice=false){
  const score=strumScore(strumFeatures(rd,evidence));
  if(score<STRUM_THRESHOLD)return null;
  if(voice&&(score<.98||evidence.quality<.80))return null;
  const result=ccJudge(rd,target,evidence,before);
  return voice&&!result.polyphonic?null:result;
}

function openChordCheck(){
  const st={log:[],seq:-1,pend:null,lastOn:null,timer:0,lastHeard:null,prevGate:Mic.gate};
  window.CC=st;
  const el=pushScreen(el=>{if(el.built)return;el.built=true;
    el.innerHTML=topBar()+`<div class="hscroll cc"><header class="h-head"><h1>What chord is this?</h1><p>Strum a chord and let it ring.</p></header>
      <div class="cc-card" aria-live="polite"><div class="cc-big" id="ccBig">–</div><div class="cc-sub" id="ccSub">Starting the microphone…</div>
        <div class="cc-dia" id="ccDia"></div><div class="cc-level" aria-hidden="true"><i id="ccLvl"></i></div></div>
      <p class="cc-recent" id="ccRecent"></p></div>`;
    wireBack(el);});
  const $e=id=>el.querySelector('#'+id);
  function show(name,sub,unsure){
    $e('ccBig').textContent=name;$e('ccBig').classList.toggle('unsure',!!unsure);$e('ccSub').textContent=sub;
    $e('ccDia').innerHTML=!unsure&&CHORD_SHAPES[st.lastHeard?.heard]?chordSVG(st.lastHeard.heard,120):'';
    $e('ccRecent').textContent=st.log.length>1?st.log.slice(1,6).map(r=>ccPretty(r.heard)).join('  ·  '):'';
  }
  /* a stray second attack while a named chord still rings (a late string, a fret buzz) must not replace its name */
  function unclear(sub,t){if(st.lastHeard&&t-st.lastHeard.t0<1.6)return;st.lastHeard=null;show('?',sub,true);}

  /* The strum: readings from just after the attack (the last chord's ringing strings are gone) to ~0.45 s later. */
  function finish(){const p=st.pend;st.pend=null;if(!p||p.rd.length<4)return;
    /* Talking (the speech check's verdict) takes the strict multi-string path. A pitch glide alone, which a
       ringing open chord in a noisy room can also show, only asks for a confident name. */
    const voice=p.on.vs==='voice',glide=!voice&&p.rd.filter(v=>Ear.inGlide(v.t)).length>p.rd.length/2;
    let pk=0;for(const v of p.rd)pk=Math.max(pk,v.max||0);
    const a=p.on.attack,stream=Ear.attacks;
    if(!a||a.epoch!==stream?.epoch||a.checked)return;
    a.checked=true;
    const quality=stream.quality(a.start);
    /* A strum close to a phone often clips its mic. Clipping adds harmonics but keeps the chord's notes, so the
       strum is still named instead of being turned away. */
    const loud=quality==='CLIPPED';
    if(a.overlap||quality!=='OK'&&!loud){if(!voice)unclear('Unclear input. Strum again.',p.t);return;}
    /* Fret noise between chords is much quieter and weaker than recent strums, and never names a chord with
       confidence. A soft strum after a loud one does, so a weak attack is dropped only when it isn't named. */
    const sp=p.str||0,weak=st.peak&&pk<st.peak*.6&&sp<st.strPk*.35;
    const r=ccRecognize(p.rd,null,p.fit||a.fit,p.before,voice);
    if((weak||glide)&&!r?.sure)return;
    /* null: not a strum at all (a knock, a cough, one string), so nothing changes on screen */
    if(!r)return;
    if(!r.heard){if(!voice)unclear(loud?'Too loud to tell. Move the phone back a little.':'Couldn’t tell. Strum again and let it ring.',p.t);return;}
    st.peak=Math.max(pk,(st.peak||0)*.9);st.strPk=Math.max(sp,(st.strPk||0)*.9);
    r.t0=p.t;r.loud=loud;st.lastHeard=r;st.log.unshift(r);if(st.log.length>12)st.log.pop();
    const rival=r.rank?.find(x=>x.name!==r.heard)?.name;
    show(ccPretty(r.heard),r.sure?(loud?'A little loud. Move the phone back for clearer readings.':'')
      :`Close call · could be ${ccPretty(rival)}`,false);}
  function tick(){if(!el.isConnected){stop();return;}
    /* this screen's own level gate, from the room's noise floor right now (a running minimum: Ear.nfloor),
       not the one the last play-along left behind, which can sit several times higher after a song */
    if(Ear.nfloor)Mic.gate=clamp(Ear.nfloor*3,.003,.02);
    const lvl=Ear.level||0;$e('ccLvl').style.width=clamp((20*Math.log10(lvl+1e-6)+60)/60,0,1)*100+'%';
    if(!st.log.length&&!st.pend&&!st.lastHeard&&$e('ccBig').textContent==='–')$e('ccSub').textContent='Listening. Strum a chord.';
    const fresh=[];if(Hear.ok){for(const v of Hear.frames)if(v.seq>st.seq&&v.chroma&&v.chroma.max>0){fresh.push(v.chroma);st.seq=v.seq;}}
    else if(Ear.chroma&&Ear.chroma!==st.prevC){st.prevC=Ear.chroma;fresh.push(Ear.chroma);}
    const on=Ear.onsets[Ear.onsets.length-1];
    /* A late string can produce another onset. Keep the first attack's
       background so the bass strings don't become the new noise floor. */
    if(on?.attack&&on!==st.lastOn){
      st.lastOn=on;
      const prev=st.pend?.on.attack;
      const sweep=prev&&prev.epoch===on.attack.epoch&&!prev.released&&!prev.overlap&&on.t-st.pend.t<.26;
      if(prev!==on.attack&&!sweep){
        finish();
        const before=Hear.frames.map(v=>v.chroma).filter(v=>v&&v.t>=on.t-.30&&v.t<on.t-.06);
        st.pend={t:on.t,rd:[],str:on.str,on,before};
      }
    }
    if(st.pend){for(const v of fresh){const dt=v.t-st.pend.t;if(dt>=.035&&dt<=.45&&(v.max||0)>0)st.pend.rd.push(v);}
      const p=st.pend,a=p.on.attack,stream=Ear.attacks;
      if(!stream||a.epoch!==stream.epoch){st.pend=null;return;}
      const age=(stream.total-a.start)/stream.rate;
      const q=stream.quality(a.start),needsFit=!a.overlap&&(q==='OK'||q==='CLIPPED');
      if(needsFit&&!p.fit)p.fit=stream.evidence(a);
      if(age>.50&&(!needsFit||p.fit||age>.75)&&!(p.on.vs==='pending'&&age<1.2))finish();}}
  function stop(){clearInterval(st.timer);Mic.gate=st.prevGate;Ear.endFilter();Ear.want.chroma=st.wasWant;Ear.want.voice=st.wasVoice;if(!$('#player'))Mic.stop();}
  el.cleanup=stop;
  (async()=>{st.wasWant=Ear.want.chroma;Ear.want.chroma=true;st.wasVoice=Ear.want.voice;Ear.want.voice='chords';const ok=await Mic.setEcho(false)||await Mic.start();
    if(!ok){$e('ccSub').textContent=micWhy();$e('ccBig').textContent='🎙';return;}
    Ear.configureFilter('checker');
    $e('ccSub').textContent='Listening. Strum a chord.';st.timer=setInterval(tick,40);})();}
