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
  const st={target:null,log:[],live:null,seq:-1,pend:null,lastOn:null,status:'start',ring:null,rw:0,sr:48000,timer:0,lastHeard:null};
  window.CC=st;
  const el=pushScreen(el=>{if(el.built)return;el.built=true;
    el.innerHTML=topBar()+`<div class="hscroll cc"><header class="h-head"><h1>What chord is this?</h1><p>Strum once and let it ring. Play-along also checks the timing of each strum.</p></header>
      <div class="cc-card" aria-live="polite"><div class="cc-big" id="ccBig">–</div><div class="cc-sub" id="ccSub">Starting the microphone…</div><div class="cc-dia" id="ccDia"></div></div>
<p class="cc-hint" id="ccHint"></p>
      <h3 class="sh">Test a chord<span class="shn">does the voicing match?</span></h3>
      <div class="cc-chips" id="ccChips">${['Any',...CC_TARGETS].map(c=>`<button class="cc-chip${c==='Any'?' on':''}" data-t="${c}">${ccPretty(c)}</button>`).join('')}</div>
      <section id="ccTab" hidden><h3 class="sh">Estimated tab<span class="shn">oldest to newest</span></h3>
        <pre tabindex="0" aria-label="Estimated guitar tablature, high e to low E"></pre>
        <p class="fine">One column per strum. A dash skips a string. A question mark means the shape is unclear.</p>
      </section>
      <h3 class="sh">Last strums</h3><div class="list" id="ccLog"><p class="empty">Nothing yet. Strum a chord.</p></div>
      <div class="cc-save"><button class="import" id="ccSave">Save the last 4 seconds</button><p class="fine">A recording of a strum that was heard wrong helps fix the listener. Nothing is sent anywhere unless you share it.</p></div></div>`;
    wireBack(el);
    el.querySelector('#ccChips').onclick=e=>{const b=e.target.closest('[data-t]');if(!b||b.classList.contains('on'))return;st.target=b.dataset.t==='Any'?null:b.dataset.t;el.querySelectorAll('.cc-chip').forEach(x=>x.classList.toggle('on',x===b));
      st.lastHeard=null;
      el.querySelector('#ccBig').textContent='–';
      el.querySelector('#ccBig').classList.remove('unsure');
      el.querySelector('#ccSub').textContent=st.target?'Strum to test '+ccPretty(st.target):'Strum a chord';
      el.querySelector('#ccSub').className='cc-sub';
      paintShape(st.target,null,'Target shape');};
    el.querySelector('#ccSave').onclick=save;});
  const $e=id=>el.querySelector('#'+id);
  const fretText=shape=>shape.map(f=>f<0?'×':f).join(' ');
  function paintShape(name,fingering,label){
    const box=$e('ccDia');
    if(!fingering){
      box.innerHTML=name&&CHORD_SHAPES[name]?chordSVG(name,110)+'<small>'+label+'</small>':'';
      return;
    }
    const {positions,midis}=fingering;
    const notes=midis.map(m=>ccPretty(CC_ASCII[m%12])+(Math.floor(m/12)-1)).join(' ');
    box.innerHTML=`<div class="cc-voicing"><div class="cc-board"></div>
      <div class="cc-details"><b>Estimated voicing</b><div class="cc-notes">${notes}</div>
      <small>Standard tuning · low to high</small><div class="cc-frets"></div>
      ${positions.length>1?'<button type="button" class="cc-position"></button>':'<small>Possible fingering</small>'}</div></div>`;
    const button=box.querySelector('.cc-position');
    function show(i){
      const shape=positions[i];
      box.querySelector('.cc-board').innerHTML=chordSVG(name,128,shape);
      box.querySelector('.cc-frets').textContent=fretText(shape);
      if(button){
        button.textContent=`Next shape · ${i+1}/${positions.length}`;
        button.onclick=()=>show((i+1)%positions.length);
      }
    }
    show(0);
  }
  function paintBig(){const r=st.lastHeard;if(!r){return;}
    const name=r.heard||(r.counts?r.target:null);$e('ccBig').textContent=name?ccPretty(name):'?';$e('ccBig').classList.toggle('unsure',!name);
    let sub=r.heard?(r.sure?'Heard clearly':`Close call · could be ${ccPretty(r.rank.find(x=>x.name!==name)?.name)}`):'';
    if(r.target)sub=(r.verdict?.status==='RETRY'?guitarHint(r.verdict):r.counts?`Matches ${ccPretty(r.target)}`:`Doesn’t match ${ccPretty(r.target)}`)+(sub?' · '+sub:'');
    $e('ccSub').textContent=sub;$e('ccSub').className='cc-sub'+(r.target?(r.counts?' yes':' no'):'');
    paintShape(name||st.target,r.fingering,'Example shape');}
  function paintLog(){
    const tab=$e('ccTab'),staff=tab.querySelector('pre');
    tab.hidden=!st.log.some(r=>r.fingering);
    staff.innerHTML=tab.hidden?'':tabText(st.log).split('\n').map(line=>
      '<span>'+esc(line.slice(0,2))+'</span>'+esc(line.slice(2))).join('\n');
    staff.scrollLeft=staff.scrollWidth;
    $e('ccLog').innerHTML=st.log.length?st.log.map(r=>`<div class="row cc-l"><span class="t"><b>${ccPretty(r.heard||r.target)}</b>${r.fingering?`<span class="cc-tab" aria-label="Estimated frets">${fretText(r.fingering.shape)}</span>`:''}<small>${r.target?(r.counts?'Counts as '+ccPretty(r.target):'Not '+ccPretty(r.target)):r.sure?'Clear':'Close call'} · ${r.n} readings</small></span><span class="r cc-tick ${r.target?(r.counts?'yes':'no'):''}">${r.target?(r.counts?'✓':'–'):''}</span></div>`).join(''):'<p class="empty">Nothing yet. Strum a chord.</p>';}

  /* the strum: readings from just after the attack (the last chord's ringing strings are gone) to ~0.45 s later */
  /* finger and fret noise between chords also trips an attack: one both quieter and much weaker than recent strums is skipped */
  /* A voice or glide flag requires the stricter multi-string check in ccRecognize. */
  function finish(){const p=st.pend;st.pend=null;if(!p||p.rd.length<4)return;
    const voice=p.on.vs==='voice'||p.rd.filter(v=>Ear.inGlide(v.t)).length>p.rd.length/2;
    let pk=0;for(const v of p.rd)pk=Math.max(pk,v.max||0);
    const a=p.on.attack,stream=Ear.attacks;
    if(!a||a.epoch!==stream?.epoch||a.checked)return;
    a.checked=true;
    const quality=stream.quality(a.start);
    if(a.overlap||quality!=='OK'){
      if(voice)return;
      st.lastHeard=null;$e('ccBig').textContent='—';$e('ccDia').innerHTML='';
      $e('ccSub').className='cc-sub';
      $e('ccSub').textContent=quality==='CLIPPED'?'Mic overloaded. Play softer or move back.':'Unclear input. Strum again.';
      return;
    }
    const sp=p.str||0;if(st.peak&&pk<st.peak*.6&&sp<st.strPk*.35)return;
    const r=ccRecognize(p.rd,p.target,p.fit||a.fit,p.before,voice);
    if(!r||(!r.heard&&!r.counts))return;
    if(r.verdict?.status==='UNSCORABLE'){
      st.lastHeard=null;$e('ccBig').textContent='-';$e('ccDia').innerHTML='';
      $e('ccSub').className='cc-sub';$e('ccSub').textContent='Unclear notes. Strum again.';
      return;
    }
    st.peak=Math.max(pk,(st.peak||0)*.9);st.strPk=Math.max(sp,(st.strPk||0)*.9);
    r.t0=p.t;st.lastHeard=r;st.log.unshift(r);if(st.log.length>12)st.log.pop();paintBig();paintLog();}
  function tick(){if(!el.isConnected){stop();return;}
    const lvl=Ear.level||0,g=(Mic.gate||.012);if(Mic.active)$e('ccHint').textContent=lvl<g*.8?'Listening…':'';
    /* new readings from the engine (or the older reader if the engine isn't running) */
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
        st.pend={t:on.t,rd:[],str:on.str,on,target:st.target,before};
      }
    }
    if(st.pend){for(const v of fresh){const dt=v.t-st.pend.t;if(dt>=.035&&dt<=.45&&(v.max||0)>0)st.pend.rd.push(v);}
      const p=st.pend,a=p.on.attack,stream=Ear.attacks;
      if(!stream||a.epoch!==stream.epoch){st.pend=null;return;}
      const age=(stream.total-a.start)/stream.rate;
      const needsFit=!a.overlap&&stream.quality(a.start)==='OK';
      if(needsFit&&!p.fit)p.fit=stream.evidence(a);
      if(age>.50&&(!needsFit||p.fit||age>.75)&&!(p.on.vs==='pending'&&age<1.2))finish();}}
  function stop(){clearInterval(st.timer);Ear.endFilter();Ear.tap=null;Ear.want.chroma=st.wasWant;Ear.want.voice=st.wasVoice;if(!$('#player'))Mic.stop();}
  el.cleanup=stop;
  async function save(){if(!st.ring){toast('Nothing recorded yet');return;}const sr=st.sr,n=Math.min(st.rw,st.ring.length),x=new Float32Array(n);for(let i=0;i<n;i++)x[i]=st.ring[(st.rw-n+i+st.ring.length)%st.ring.length];
    const r=st.lastHeard,name=`fretopia-strum-${(st.target||'any').replace('#','s')}-heard-${(r&&r.heard||'unsure').replace('#','s')}-${new Date().toISOString().slice(11,19).replace(/:/g,'')}.wav`,blob=wavOf(x,sr),file=new File([blob],name,{type:'audio/wav'});
    if(NATIVE){NATIVE.sendFile(blob,name,'share');return;}
    if(navigator.canShare&&navigator.canShare({files:[file]})){navigator.share({files:[file],title:'Fretopia strum'}).catch(()=>{});return;}
    const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);toast('Saved to your downloads');}

  (async()=>{st.wasWant=Ear.want.chroma;Ear.want.chroma=true;st.wasVoice=Ear.want.voice;Ear.want.voice='chords';const ok=await Mic.setEcho(false)||await Mic.start();
    if(!ok){$e('ccSub').textContent=micWhy();$e('ccBig').textContent='🎙';return;}
    Ear.configureFilter('checker');
    st.sr=Ear.sr||48000;st.ring=new Float32Array(Math.round(st.sr*4));st.rw=0;
    Ear.tap=d=>{const R=st.ring,N=R.length;for(let k=0;k<d.length;k++)R[(st.rw+k)%N]=d[k];st.rw+=d.length;};
    $e('ccSub').textContent='Listening. Strum a chord and let it ring.';st.timer=setInterval(tick,40);})();}
