/* ---------- Lab: each flow and each part of the listener on a screen of its own ----------
   Everything here runs live from the microphone, through the same Ear and Hear the lessons and play-along use,
   so what a screen shows is what the app hears. Settings changed here (gate, hold lengths) last until the app closes. */
const LAB_C={silence:'#D9D9D6',noise:'#A1A1A6',voice:'#E8572A',note:'#1F9D55',strum:'#2F6FDE'};
const LAB_N={silence:'Quiet',noise:'Room noise',voice:'Voice',note:'Guitar note',strum:'Attack'};
const labDb=v=>v>1e-6?20*Math.log10(v):-120,labDbS=v=>labDb(v).toFixed(0)+' dB';
const LAB_PC=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
function labNote(f){if(!f)return null;const m=69+12*Math.log2(f/440),r=Math.round(m);return{name:LAB_PC[(r%12+12)%12]+(Math.floor(r/12)-1),cents:Math.round((m-r)*100),midi:r};}
/* the pitch gate pitchAt uses: under it there's no pitch read at all */
function labPitchGate(){return Math.min((Mic.gate||.008)*.6,Math.max(.0012,(Ear.nfloor||1)*2.5));}

/* the screen owns the mic while it's open: starts it if it was off, puts Ear back the way it found it */
function labMic(el,want={}){const was={...Ear.want};let ours=false;Object.assign(Ear.want,{pitch:true},want);
  const say=t=>{const m=el.querySelector('[data-mic]');if(m){m.textContent=t;m.hidden=!t;}};
  if(Mic.active){if(want.voice&&Ear.active){/* the voice check is set at attach */}say('');}
  else{say('Starting the microphone…');Mic.start().then(ok=>{ours=ok;say(ok?'':micWhy());});}
  el.cleanup=()=>{Object.assign(Ear.want,was);el.tick=null;if(ours&&!$('#player'))Mic.stop();};}

/* a rolling plot: samples [{t,...}], series [{k,c,dash,w,dot}] mapped through y(v) into 0..1 */
function labPlot(cv,S,series,o){const f=fitCanvas(cv);if(!f)return;const{g,W,H}=f,span=o.span||8,now=S.length?S[S.length-1].t:0,x=t=>W-(now-t)/span*W,pad=8;
  g.clearRect(0,0,W,H);g.font='10px system-ui';g.textBaseline='middle';
  for(const[v,l]of o.grid||[]){const y=pad+(1-o.y(v))*(H-2*pad);g.strokeStyle='#ECECEA';g.lineWidth=1;g.beginPath();g.moveTo(0,y);g.lineTo(W,y);g.stroke();g.fillStyle='#A1A1A6';g.fillText(l,4,y-7);}
  for(const s of series){g.strokeStyle=g.fillStyle=s.c;g.lineWidth=s.w||1.5;g.setLineDash(s.dash||[]);
    if(s.dot){for(const p of S){const v=p[s.k];if(v==null)continue;const y=pad+(1-o.y(v))*(H-2*pad);g.globalAlpha=s.a?s.a(p):1;g.beginPath();g.arc(x(p.t),y,s.dot,0,7);g.fill();}g.globalAlpha=1;continue;}
    g.beginPath();let on=false;for(const p of S){const v=p[s.k];if(v==null){on=false;continue;}const X=x(p.t),Y=pad+(1-o.y(v))*(H-2*pad);on?g.lineTo(X,Y):g.moveTo(X,Y);on=true;}g.stroke();}
  g.setLineDash([]);if(o.marks)for(const m of o.marks){const X=x(m.t);if(X<0)continue;g.strokeStyle=m.c;g.lineWidth=2;g.beginPath();g.moveTo(X,pad);g.lineTo(X,H-pad);g.stroke();}}
const labDbY=(lo,hi)=>v=>Math.max(0,Math.min(1,(labDb(v)-lo)/(hi-lo)));
function labStats(el,id,items){const b=el.querySelector('#'+id);if(b)b.innerHTML=items.map(([k,v,c])=>`<span class="lab-st"><small>${k}</small><b${c?` style="color:${c}"`:''}>${v}</b></span>`).join('');}
function labShell(el,title,sub,body){el.innerHTML=topBar()+`<div class="hscroll lab"><header class="h-head"><h1>${title}</h1><p>${sub}</p></header><p class="lab-mic" data-mic hidden></p>${body}</div>`;wireBack(el);}
const labChips=(id,vals,cur,lab=v=>v)=>`<div class="cc-chips" id="${id}">${vals.map(v=>`<button class="cc-chip${v===cur?' on':''}" data-v="${v}">${lab(v)}</button>`).join('')}</div>`;
function labWireChips(el,id,fn){el.querySelector('#'+id).onclick=e=>{const b=e.target.closest('[data-v]');if(!b)return;el.querySelectorAll('#'+id+' .cc-chip').forEach(x=>x.classList.toggle('on',x===b));fn(+b.dataset.v);};}

/* ---------- the list ---------- */
function openLab(){pushScreen(el=>{const g=HOME.fam==='guitar',recs=g?allRecs():[];
  const row=(k,b,s,ic)=>`<button class="row" data-lab="${k}"><span class="t"><b>${b}</b><small>${s}</small></span><span class="r">${ic||SIC.chev}</span></button>`;
  el.innerHTML=topBar()+`<div class="hscroll lab">
    <div class="lab-hero"><div class="t"><p class="eyebrow">Fretopia Lab</p><h1>Try each part on its own</h1><p>Every listening screen runs live from your microphone, through exactly what the lessons use. Talk, play softly, stay quiet, and watch what it hears.</p></div><img src="img/art/guitar-photo.webp" alt="" decoding="async"></div>
    <h3 class="sh">Flows</h3><div class="list">
      ${g?row('path','Learning path','The guitar lessons in order, from holding the guitar onwards'):''}
      ${g?row('songs','Play along with songs',`${recs.length} songs: YouTube videos and Fretopia backing tracks`):''}
      ${g?row('tuner','Guitar tuner','All six strings, one after another'):''}
      ${g?row('cc','Chord recogniser','Strum a chord, such as Am, and see what it hears'):''}
      ${row('chal','Challenges','Timed runs and duels')}</div>
    <h3 class="sh">The listener, part by part</h3><div class="list">
      ${row('level','Mic level and noise floor','How loud the mic hears the room, and where each gate sits')}
      ${row('kind','What is it hearing?','Quiet, room noise, voice, a note or an attack, with the evidence')}
      ${row('tsens','Tuner sensitivity','Every raw pitch read against the ones the tuner accepts')}
      ${row('note','Note detector','Single notes, as tab lessons see them')}
      ${row('strum','Attack and strum detector','Each attack it finds, and whether it was a voice')}</div>
    <p class="fine lab-fine">Changes you make here (gate, how long a note must hold) last until you close the app.</p></div>`;
  wireBack(el);
  el.querySelector('.hscroll').onclick=e=>{const b=e.target.closest('[data-lab]');if(!b)return;const k=b.dataset.lab;
    if(k==='path')return labPath();if(k==='songs')return labSongs();if(k==='tuner')return openTuner([0,1,2,3,4,5],{});
    if(k==='cc')return openChordCheck();if(k==='chal')return openChallenges();
    ({level:labLevel,kind:labKind,tsens:labTuner,note:labNotes,strum:labStrum})[k]();};});}

function labPath(){pushScreen(el=>{el.innerHTML=topBar()+`<div class="hscroll"><header class="h-head"><h1>Learning path</h1><p>Tap any step. Later ones ask before jumping ahead.</p></header>${GPath.html()}</div>`;wireBack(el);
  el.querySelector('.hscroll').onclick=e=>{const b=e.target.closest('[data-gp]');if(b)GPath.tap(b.dataset.gp);};});}

function labSongs(){pushScreen(el=>{const R=allRecs(),files=R.filter(r=>r.src==='file'),vids=R.filter(r=>r.src!=='file');
  const row=r=>{const n=arrsFor(r.id).length;return `<button class="row rrow" data-rec="${esc(r.id)}">${thumb(r)}<span class="t"><b>${esc(r.song)}</b><small>${esc(r.kind||r.artist)}${recDur(r)?' · '+fmtT(recDur(r)):''}</small></span><span class="r">${n?n+' part'+(n>1?'s':''):'New'}</span></button>`;};
  el.innerHTML=topBar()+`<div class="hscroll"><header class="h-head"><h1>Play along with songs</h1><p>Backing tracks play from the app itself, so they work offline. Videos play from YouTube.</p></header>
    ${files.length?`<h3 class="sh">Backing tracks</h3><div class="list">${files.map(row).join('')}</div>`:''}
    ${vids.length?`<h3 class="sh">YouTube songs</h3><div class="list">${vids.map(row).join('')}</div>`:''}</div>`;
  wireBack(el);el.querySelector('.hscroll').onclick=e=>{const b=e.target.closest('[data-rec]');if(b)openRecording(b.dataset.rec);};});}

/* ---------- mic level, noise floor and gates ---------- */
function labLevel(){const S=[];let built=false;
  pushScreen(el=>{if(built)return;built=true;
    labShell(el,'Mic level and noise floor','The black line is what the mic hears. Under the orange line nothing counts as an attack; under the green dashes there’s no pitch read at all.',
      `<div class="lab-card"><canvas class="lab-cv" id="lv"></canvas><div class="lab-key"><span style="--c:#111113">Level</span><span style="--c:#A1A1A6">Room floor</span><span style="--c:#E8572A">Attack gate</span><span style="--c:#1F9D55">Pitch gate</span></div></div>
       <div class="lab-stats" id="lvs"></div>
       <h3 class="sh">Gate<span class="shn" id="gv"></span></h3>
       <div class="lab-card"><input type="range" id="gr" min="-60" max="-24" step="1" aria-label="Gate"><p class="fine">Lower lets softer playing through, and more of the room. Lessons set this themselves during the count-in; this changes it until the next count-in.</p>
       <button class="btn" id="gauto">Set from this room (2 s of quiet)</button></div>
       <h3 class="sh">Microphone</h3><div class="lab-card"><p class="fine" id="msets">–</p></div>`);
    const gr=el.querySelector('#gr'),gv=el.querySelector('#gv'),showG=()=>{gr.value=Math.round(labDb(Mic.gate));gv.textContent=labDbS(Mic.gate);};showG();
    gr.oninput=()=>{Mic.gate=Math.pow(10,gr.value/20);showG();};
    el.querySelector('#gauto').onclick=()=>{const t0=performance.now()/1000,b=el.querySelector('#gauto');b.disabled=true;b.textContent='Listening… stay quiet';
      setTimeout(()=>{const r=S.filter(p=>p.t>=t0).map(p=>p.rms).sort((a,b)=>a-b),p10=r[Math.floor(r.length*.1)]||.004;Mic.gate=Math.max(.004,Math.min(.02,p10*3));showG();b.disabled=false;b.textContent='Set from this room (2 s of quiet)';},2000);};
    labMic(el);
    let micT=0;
    /* what the phone's microphone actually opened (v46/v47): the source, rate, channel, the effects switched off, blocks
       the bridge dropped and the frame gaps the page saw; on the web, the browser's capture */
    const micLine=()=>{const N=(typeof NATIVE!=='undefined'&&NATIVE)?NATIVE:null,w=Ear.ts&&Ear.ts.worker?'tuner in a background worker':'tuner on the main thread';
      if(!N)return`Browser microphone · ${Ear.sr} Hz · processing off · ${w}`;
      const src={unprocessed:'raw (unprocessed)','voice-recognition':'voice recognition (no noise reduction)',default:'default'}[N.src]||N.src||'–';
      const ch=N.capCh===2?`stereo, using mic ${N.pickCh!=null?N.pickCh+1:1}${N.pickDecided?'':' (choosing…)'}`:'mono';
      return`Phone microphone · ${src} · ${N.rate} Hz · ${ch} · effects off: ${N.fxOff?N.fxOff.replace(/,/g,', '):'none attached'} · dropped blocks ${N.dropped||0}, gaps ${N.gaps||0} · ${w}`;};
    el.tick=()=>{if(!Mic.active)return;const t=performance.now()/1000;
      if(t-micT>2){micT=t;if(typeof NATIVE!=='undefined'&&NATIVE)NATIVE.send({t:'hello'});el.querySelector('#tmic').textContent=micLine();}
      const g=Mic.gate||.012;S.push({t,rms:Ear.rms||0,nf:Ear.nfloor||0,ag:g*1.2,pg:labPitchGate()});while(S.length&&S[0].t<t-8)S.shift();
      labPlot(el.querySelector('#lv'),S,[{k:'nf',c:'#A1A1A6',w:1.5},{k:'ag',c:'#E8572A',dash:[5,4]},{k:'pg',c:'#1F9D55',dash:[2,3]},{k:'rms',c:'#111113',w:1.6}],
        {span:8,y:labDbY(-80,-10),grid:[[1e-4,'-80'],[.001,'-60'],[.01,'-40'],[.1,'-20']]});
      const last2=S.filter(p=>p.t>t-2).map(p=>labDb(p.rms)),sw=last2.length?Math.max(...last2)-Math.min(...last2):0,r=Ear.rms||0;
      labStats(el,'lvs',[['Level',labDbS(r)],['Room floor',labDbS(Ear.nfloor)],['Swing, last 2 s',sw.toFixed(0)+' dB'],['Above floor',(labDb(r)-labDb(Ear.nfloor)).toFixed(0)+' dB'],['Over attack gate',r>=g*1.2?'Yes':'No',r>=g*1.2?LAB_C.note:''],['Pitch read',r>=labPitchGate()?'On':'Off']]);
      if(!el.ms&&Mic.stream){el.ms=1;try{const s=Mic.stream.getAudioTracks()[0].getSettings();el.querySelector('#msets').textContent=`Echo cancellation ${s.echoCancellation?'on':'off'} · noise suppression ${s.noiseSuppression?'on':'off'} · auto gain ${s.autoGainControl?'on':'off'} · ${s.sampleRate||ctx.sampleRate} Hz. Auto gain on would make the level swing by itself; Fretopia asks for it off.`;}catch(e){}}};});}

/* ---------- what is it hearing ---------- */
/* the same evidence the guards use: a steady pitch run (8 clear reads within ±20 cents) is a string, a glide or a
   swelling attack is a voice, an attack that passes the voice check is a pluck or strum, anything else loud is the room */
function labClass(){const g=Mic.gate||.012,r=Ear.rms||0,nf=Ear.nfloor||0,H=Ear.held,t=Ear.endT||0,on=Ear.onsets[Ear.onsets.length-1];
  const ph=Ear.pitchHistory.slice(-12),clear=ph.filter(p=>p&&p.f&&p.clar>=.85).length,B=Ear.bands[Ear.bands.length-1],flat=B?B[3]:1;
  const ev={r,nf,run:H?H.n:0,clear,glide:!!Ear.inGlide(t-.05),on:on&&t-on.raw<1.5?on:null,flat};
  if(r<Math.max(g*.5,nf*2))ev.k='silence';
  else if(ev.run>=TUNER_HOLD)ev.k='note';
  else if(ev.on&&ev.on.vs==='voice'&&t-ev.on.raw<.9)ev.k='voice';
  /* clearly pitched but the clear reads don't line up into a run: a voice, attack or not */
  else if(ev.glide||(clear>=4&&ev.run<4))ev.k='voice';
  else if(ev.on&&t-ev.on.raw<.35)ev.k='strum';
  else ev.k='noise';
  return ev;}
function labKind(){const S=[],tot={silence:0,noise:0,voice:0,note:0,strum:0};let built=false;
  pushScreen(el=>{if(built)return;built=true;
    labShell(el,'What is it hearing?','Talk, play a note, strum, stay quiet. The strip should show each in its own colour. Voice should never turn green.',
      `<div class="lab-card lab-big"><b id="kb">–</b><small id="ks"></small></div>
       <div class="lab-card"><canvas class="lab-cv lab-strip" id="kc"></canvas><div class="lab-key">${Object.keys(LAB_N).map(k=>`<span style="--c:${LAB_C[k]}">${LAB_N[k]}</span>`).join('')}</div></div>
       <h3 class="sh">Evidence</h3><div class="lab-stats" id="ke"></div>
       <h3 class="sh">This session<span class="shn"><button class="tbtn" id="kr">Reset</button></span></h3><div class="lab-stats" id="kt"></div>`);
    el.querySelector('#kr').onclick=()=>{for(const k in tot)tot[k]=0;S.length=0;};
    labMic(el,{voice:'chords'});
    let micT=0;
    /* what the phone's microphone actually opened (v46/v47): the source, rate, channel, the effects switched off, blocks
       the bridge dropped and the frame gaps the page saw; on the web, the browser's capture */
    const micLine=()=>{const N=(typeof NATIVE!=='undefined'&&NATIVE)?NATIVE:null,w=Ear.ts&&Ear.ts.worker?'tuner in a background worker':'tuner on the main thread';
      if(!N)return`Browser microphone · ${Ear.sr} Hz · processing off · ${w}`;
      const src={unprocessed:'raw (unprocessed)','voice-recognition':'voice recognition (no noise reduction)',default:'default'}[N.src]||N.src||'–';
      const ch=N.capCh===2?`stereo, using mic ${N.pickCh!=null?N.pickCh+1:1}${N.pickDecided?'':' (choosing…)'}`:'mono';
      return`Phone microphone · ${src} · ${N.rate} Hz · ${ch} · effects off: ${N.fxOff?N.fxOff.replace(/,/g,', '):'none attached'} · dropped blocks ${N.dropped||0}, gaps ${N.gaps||0} · ${w}`;};
    el.tick=()=>{if(!Mic.active)return;const t=performance.now()/1000;
      if(t-micT>2){micT=t;if(typeof NATIVE!=='undefined'&&NATIVE)NATIVE.send({t:'hello'});el.querySelector('#tmic').textContent=micLine();}
      const e=labClass(),dt=S.length?Math.min(.1,t-S[S.length-1].t):0;tot[e.k]+=dt;S.push({t,k:e.k});while(S.length&&S[0].t<t-10)S.shift();
      el.querySelector('#kb').textContent=LAB_N[e.k];el.querySelector('#kb').style.color=e.k==='silence'?'var(--ink-3)':LAB_C[e.k];
      el.querySelector('#ks').textContent={silence:'Under the gate and near the room’s floor',noise:'Loud enough, but no steady pitch and no clear attack',voice:e.on&&e.on.vs==='voice'?'The attack swelled again like a syllable':e.glide?'The pitch glided, as speech does':'Pitched, but it never held one pitch',note:`Held one pitch for ${e.run} reads (needs ${TUNER_HOLD})`,strum:e.on&&e.on.vs==='pending'?'An attack · still checking it isn’t a voice':'An attack that passed the voice check'}[e.k];
      const cv=el.querySelector('#kc'),f=fitCanvas(cv);if(f){const{g,W,H}=f;g.clearRect(0,0,W,H);for(let i=0;i<S.length;i++){const a=S[i],b=S[i+1],x0=W-(t-a.t)/10*W,x1=b?W-(t-b.t)/10*W:W;g.fillStyle=LAB_C[a.k];g.fillRect(x0,0,Math.max(1,x1-x0+.5),H);}}
      const st=e.on?(e.on.vs==='voice'?'Voice':e.on.vs==='pending'?'Checking':'Passed'):'–';
      labStats(el,'ke',[['Level',labDbS(e.r)],['Above floor',(labDb(e.r)-labDb(e.nf)).toFixed(0)+' dB'],['Steady-pitch run',`${e.run} / ${TUNER_HOLD}`,e.run>=TUNER_HOLD?LAB_C.note:''],['Clear reads, last 12',e.clear],['Glide',e.glide?'Yes':'No',e.glide?LAB_C.voice:''],['Last attack',e.on?`${(Ear.endT-e.on.raw).toFixed(1)} s ago · ${st}`:'–'],['Spectral flatness',e.flat.toFixed(2)]]);
      const sum=Object.values(tot).reduce((a,b)=>a+b,0)||1;labStats(el,'kt',Object.keys(LAB_N).map(k=>[LAB_N[k],Math.round(tot[k]/sum*100)+'%',LAB_C[k]]));};});}

const labSetting=(k,v)=>{S[k]=v;saveS();};
/* ---------- tuner sensitivity (the tuner's tracker: TunerSpec by default, v42's Ear.tunerAt to compare) ---------- */
function labTuner(){const S=[];let built=false,lastP=null;
  pushScreen(el=>{if(built)return;built=true;
    labShell(el,'Tuner sensitivity','Grey dots are every pitch the tuner reads; faint ones are unclear. Green is what it accepts: a steady, precisely measured pitch on a string it is confident about. Talk and you should see grey, never green.',
      `<div class="lab-card lab-big"><b id="tn">–</b><small id="tc"></small></div>
       <div class="lab-card"><canvas class="lab-cv" id="tv"></canvas><div class="lab-key"><span style="--c:#A1A1A6">Raw read</span><span style="--c:#1F9D55">Accepted</span></div></div>
       <div class="lab-stats" id="ts"></div>
       <h3 class="sh">Microphone</h3><div class="lab-card"><p class="fine" id="tmic">–</p></div>
       <h3 class="sh">Engine</h3>${labChips('te',['spec','yin'],Ear.tunerEngine,v=>v==='spec'?'Spectral (v43)':'YIN (v42)')}
       <p class="fine lab-fine">Spectral is the default: harmonic salience over 675 pitches, with the cents measured from each string's own partials. YIN is the v42 tracker, kept to compare. This also changes the real tuner until the app closes.</p>
       <h3 class="sh">Reference pitch<span class="shn">A4 in Hz</span></h3>${labChips('ta',[432,438,440,442,444],Ear.a4||440)}
       <p class="fine lab-fine">440 is standard. Change it to tune to an instrument (a harmonium, say) that sits a little off. Saved on this phone.</p>
       <button class="btn" id="topen">Open the tuner</button>
       <h3 class="sh">Record for diagnosis</h3><div class="lab-card"><p class="fine">Records 8 seconds of exactly what the mic hears and saves it as a WAV file. Pluck the string that misbehaves, let it ring, then send the file.</p><button class="btn" id="trec">Record 8 seconds</button></div>`);
    el.querySelector('#te').onclick=e=>{const b=e.target.closest('[data-v]');if(!b)return;el.querySelectorAll('#te .cc-chip').forEach(x=>x.classList.toggle('on',x===b));
      Ear.tunerEngine=b.dataset.v;Ear.tsDrop();Ear.tune=null;Ear.tuneF=null;Ear.tuneStr=null;Ear.tuneTol=null;};
    labWireChips(el,'ta',v=>{Ear.a4=v;labSetting('a4',v);if(Ear.ts)Ear.ts.setA4(v);});
    el.querySelector('#trec').onclick=()=>{const b=el.querySelector('#trec');if(!Mic.active||b.disabled)return;const ch=[],sr=Ear.sr,prev=Ear.tap;let n=0;b.disabled=true;
      Ear.tap=d=>{if(prev)prev(d);ch.push(new Float32Array(d));n+=d.length;};
      const tick=setInterval(()=>{b.textContent=`Recording… ${Math.max(0,8-Math.floor(n/sr))} s`;if(n>=8*sr){clearInterval(tick);Ear.tap=prev;labSaveWav(ch,sr);b.disabled=false;b.textContent='Record 8 seconds';}},200);};el.querySelector('#topen').onclick=()=>openTuner([0,1,2,3,4,5],{});
    labMic(el,{tuner:true});
    let micT=0;
    /* what the phone's microphone actually opened (v46/v47): the source, rate, channel, the effects switched off, blocks
       the bridge dropped and the frame gaps the page saw; on the web, the browser's capture */
    const micLine=()=>{const N=(typeof NATIVE!=='undefined'&&NATIVE)?NATIVE:null,w=Ear.ts&&Ear.ts.worker?'tuner in a background worker':'tuner on the main thread';
      if(!N)return`Browser microphone · ${Ear.sr} Hz · processing off · ${w}`;
      const src={unprocessed:'raw (unprocessed)','voice-recognition':'voice recognition (no noise reduction)',default:'default'}[N.src]||N.src||'–';
      const ch=N.capCh===2?`stereo, using mic ${N.pickCh!=null?N.pickCh+1:1}${N.pickDecided?'':' (choosing…)'}`:'mono';
      return`Phone microphone · ${src} · ${N.rate} Hz · ${ch} · effects off: ${N.fxOff?N.fxOff.replace(/,/g,', '):'none attached'} · dropped blocks ${N.dropped||0}, gaps ${N.gaps||0} · ${w}`;};
    el.tick=()=>{if(!Mic.active)return;const t=performance.now()/1000;
      if(t-micT>2){micT=t;if(typeof NATIVE!=='undefined'&&NATIVE)NATIVE.send({t:'hello'});el.querySelector('#tmic').textContent=micLine();}
      const p=Ear.tunerPitch,f=Ear.tuneF,R=Ear.tune;
      if(p&&p!==lastP){lastP=p;const n=p.f?labNote(p.f):null,acc=f?labNote(f):null;S.push({t,raw:n?n.cents:null,clar:p.clar||0,acc:acc?acc.cents:null});}
      while(S.length&&S[0].t<t-8)S.shift();
      labPlot(el.querySelector('#tv'),S,[{k:'raw',c:'#A1A1A6',dot:2.4,a:q=>q.clar>=.8?.9:.25},{k:'acc',c:'#1F9D55',dot:3.2}],{span:8,y:v=>(v+50)/100,grid:[[50,'+50¢'],[0,'0'],[-50,'−50¢']]});
      const n=f?labNote(f):null,N=f?tnNearest(f):null;el.querySelector('#tn').textContent=n?n.name:'–';el.querySelector('#tn').style.color=n?LAB_C.note:'var(--ink-3)';
      const st=Ear.ts&&Ear.ts.str,spec=Ear.tunerEngine==='spec';
      el.querySelector('#tc').textContent=n?`${(n.cents>0?'+':'')+n.cents} cents · ${f.toFixed(1)} Hz · ${Ear.tuneStr!=null?`string ${GP_STR[Ear.tuneStr]} (${Ear.tuneCents>0?'+':''}${Math.round(Ear.tuneCents)}¢, pluck ${Ear.tunePluckN}${spec&&st?`, sure ${st.score}/17, in tune ${Math.round(st.prog*16)}/16 within ±${st.tol}¢`:''})`:'deciding the string…'}`:spec&&st&&st.cand!=null?`Hearing ${GP_STR[st.cand]}, sure ${st.score}/17…`:R?`Holding ${R.n} of ${Ear.tuneHold}…`:'Pluck a string';
      const l3=S.filter(q=>q.t>t-3),gate=Math.max(.0006,Math.min(.008,(Ear.nfloor||0)*1.5));
      labStats(el,'ts',[['Raw reads / s',(l3.filter(q=>q.raw!=null).length/3).toFixed(0)],['Clear reads / s',(l3.filter(q=>q.raw!=null&&q.clar>=.8).length/3).toFixed(0)],['Accepted / s',(l3.filter(q=>q.acc!=null).length/3).toFixed(0),LAB_C.note],
        spec?['Over background',p&&p.q?p.q.toFixed(1)+'×':'–']:['Tuner gate',labDbS(gate)],['Level',labDbS(p?p.rms:Ear.rms)]]);};});}

/* 16-bit mono WAV of the recorded blocks, downloaded (shared on phones) */
function labSaveWav(ch,sr){let n=0;for(const c of ch)n+=c.length;const b=new ArrayBuffer(44+n*2),v=new DataView(b);const w=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i));};
  w(0,'RIFF');v.setUint32(4,36+n*2,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,n*2,true);
  let o=44;for(const c of ch)for(let i=0;i<c.length;i++){v.setInt16(o,Math.max(-1,Math.min(1,c[i]))*32767,true);o+=2;}
  const f=new File([b],`fretopia-mic-${new Date().toISOString().slice(0,19).replace(/[:T]/g,'-')}.wav`,{type:'audio/wav'});
  if(navigator.canShare&&navigator.canShare({files:[f]})){navigator.share({files:[f],title:'Fretopia mic recording'}).catch(()=>{});return;}
  const a=document.createElement('a');a.href=URL.createObjectURL(f);a.download=f.name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},1500);toast('Saved '+f.name);}

/* ---------- note detector ---------- */
function labNotes(){const log=[];let built=false,lastH=null,rej=0,lastP=null;
  pushScreen(el=>{if(built)return;built=true;
    labShell(el,'Note detector','Pluck single notes, softly too. A note shows once its pitch holds; tab lessons see only those, so speech doesn’t count as a note.',
      `<div class="lab-card lab-big"><b id="nn">–</b><small id="nc"></small></div>
       <div class="lab-stats" id="ns"></div>
       <h3 class="sh">Hold before a note counts<span class="shn">reads in a row</span></h3>${labChips('nh',[1,3,5,8],Player.noteHold)}
       <p class="fine lab-fine">Shorter is quicker but lets more speech through; 5 (~105 ms) is the default. This also changes tab lessons until the app closes.</p>
       <h3 class="sh">Notes heard</h3><div class="list" id="nl"><p class="empty">Nothing yet. Pluck a string.</p></div>`);
    labWireChips(el,'nh',v=>{Player.noteHold=v;});
    labMic(el);
    el.tick=()=>{if(!Mic.active)return;const H=Ear.held,p=Ear.pitch;
      if(p&&p!==lastP){lastP=p;if(p.f&&p.clar>=.85&&!(H&&H.n>=Player.noteHold))rej++;}
      if(H&&H.n>=Player.noteHold&&H!==lastH){lastH=H;const n=labNote(H.f);log.unshift({n,lv:Ear.rms,at:new Date()});if(log.length>14)log.pop();
        el.querySelector('#nl').innerHTML=log.map(x=>`<div class="row"><span class="t"><b>${x.n.name}</b><small>${(x.n.cents>0?'+':'')+x.n.cents} cents · ${labDbS(x.lv)}</small></span><span class="r">${x.at.toLocaleTimeString([], {minute:'2-digit',second:'2-digit'})}</span></div>`).join('');}
      const ok=H&&H.n>=Player.noteHold,n=ok?labNote(H.f):null;el.querySelector('#nn').textContent=n?n.name:'–';el.querySelector('#nn').style.color=n?LAB_C.note:'var(--ink-3)';
      el.querySelector('#nc').textContent=n?`held ${H.n} reads`:H?`steadying · ${H.n} of ${Player.noteHold}`:'';
      labStats(el,'ns',[['Notes',log.length],['Clear reads held back',rej,LAB_C.voice],['Level',labDbS(Ear.rms)],['Pitch gate',labDbS(labPitchGate())]]);};});}

/* ---------- attacks and strums ---------- */
function labStrum(){const S=[],seen=new Set(),log=[];let built=false;
  pushScreen(el=>{if(built)return;built=true;
    labShell(el,'Attack and strum detector','Each line is an attack: blue passed the voice check, orange was a voice, grey is still being checked. Strum, then say “one two three”.',
      `<div class="lab-card"><canvas class="lab-cv" id="sv"></canvas><div class="lab-key"><span style="--c:#111113">Level</span><span style="--c:#E8572A">Attack gate</span><span style="--c:#2F6FDE">Attack</span><span style="--c:#E8572A">Voice</span></div></div>
       <div class="lab-stats" id="ss"></div>
       <h3 class="sh">Last attacks</h3><div class="list" id="sl"><p class="empty">Nothing yet. Strum or pluck.</p></div>`);
    labMic(el,{voice:'chords'});
    let micT=0;
    /* what the phone's microphone actually opened (v46/v47): the source, rate, channel, the effects switched off, blocks
       the bridge dropped and the frame gaps the page saw; on the web, the browser's capture */
    const micLine=()=>{const N=(typeof NATIVE!=='undefined'&&NATIVE)?NATIVE:null,w=Ear.ts&&Ear.ts.worker?'tuner in a background worker':'tuner on the main thread';
      if(!N)return`Browser microphone · ${Ear.sr} Hz · processing off · ${w}`;
      const src={unprocessed:'raw (unprocessed)','voice-recognition':'voice recognition (no noise reduction)',default:'default'}[N.src]||N.src||'–';
      const ch=N.capCh===2?`stereo, using mic ${N.pickCh!=null?N.pickCh+1:1}${N.pickDecided?'':' (choosing…)'}`:'mono';
      return`Phone microphone · ${src} · ${N.rate} Hz · ${ch} · effects off: ${N.fxOff?N.fxOff.replace(/,/g,', '):'none attached'} · dropped blocks ${N.dropped||0}, gaps ${N.gaps||0} · ${w}`;};
    el.tick=()=>{if(!Mic.active)return;const t=performance.now()/1000;
      if(t-micT>2){micT=t;if(typeof NATIVE!=='undefined'&&NATIVE)NATIVE.send({t:'hello'});el.querySelector('#tmic').textContent=micLine();}
      const off=t-(Ear.endT||0);S.push({t,rms:Ear.rms||0,ag:(Mic.gate||.012)*1.2});while(S.length&&S[0].t<t-8)S.shift();
      for(const o of Ear.onsets)if(!seen.has(o)){seen.add(o);log.unshift(o);if(log.length>40)log.pop();}
      labPlot(el.querySelector('#sv'),S,[{k:'ag',c:'#E8572A',dash:[5,4]},{k:'rms',c:'#111113',w:1.6}],{span:8,y:labDbY(-80,-10),grid:[[.001,'-60'],[.01,'-40'],[.1,'-20']],
        marks:log.filter(o=>o.raw+off>t-8).map(o=>({t:o.raw+off,c:o.vs==='voice'?LAB_C.voice:o.vs==='pending'?'#C9C9C6':LAB_C.strum}))});
      const L=log.slice(0,10);const sig=L.map(o=>o.vs).join()+Math.floor(t);if(sig!==el.sig){el.sig=sig;
        el.querySelector('#sl').innerHTML=L.length?L.map(o=>`<div class="row"><span class="t"><b style="color:${o.vs==='voice'?LAB_C.voice:o.vs==='pending'?'var(--ink-3)':LAB_C.strum}">${o.vs==='voice'?'Voice · not counted':o.vs==='pending'?'Checking…':'Attack'}</b><small>strength ${o.str.toFixed(0)} · ${o.lo>o.hi?'bass-heavy':'bright'}</small></span><span class="r">${(Ear.endT-o.raw).toFixed(1)} s ago</span></div>`).join(''):'<p class="empty">Nothing yet. Strum or pluck.</p>';}
      labStats(el,'ss',[['Attacks',log.filter(o=>o.vs!=='voice').length,LAB_C.strum],['Voices',log.filter(o=>o.vs==='voice').length,LAB_C.voice],['Level',labDbS(Ear.rms)],['Attack gate',labDbS((Mic.gate||.012)*1.2)]]);};});}
