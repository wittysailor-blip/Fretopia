/* ================= What chord is this? =================
   A plain test bench for the chord listener: strum once, see what Fretopia heard. It uses the same reading
   (engine → noteView chroma) and the same rule play-along uses (two agreeing readings, the third decides major
   or minor), without a song around it. Pick a chord to see whether play-along would count your strum as it. */
const CC_ASCII=['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'];
const CC_TARGETS=['G','C','D','Em','Am','E','A','Dm','F','Bm'];
const ccPretty=n=>String(n||'').replace('#','♯').replace(/^([A-G])b/,'$1♭');
function ccAscii(v){return CC_ASCII[v.root]+v.type;}
/* every vocabulary chord against one chroma reading, best first (4-note chords pay the same small toll as in chordFit) */
function ccRank(c){const r=[];for(const v of CHORD_VOCAB)r.push({name:ccAscii(v),sim:cosSim(c,v.tpl)-(v.pcs.length>3?.02:0)});return r.sort((a,b)=>b.sim-a.sim);}
/* one strum's readings → what was heard, how sure, and (with a target) whether play-along would have counted it.
   The name comes from the strum's average reading. Plain major and minor chords win unless a 7th, sus or dim chord fits
   clearly better: a ringing open string easily adds a 7th, and a player testing G wants to hear "G", not "Gmaj7". */
function ccJudge(rd,target){const avg=new Float32Array(12),pe=new Float32Array(12);let n=0;
  for(const v of rd){for(let i=0;i<12;i++){avg[i]+=v.c[i];pe[i]+=v.pe?v.pe[i]:0;}n++;}
  const rank=n?ccRank(avg):[],tri=rank.filter(x=>/^[A-G][b#]?m?$/.test(x.name));
  let pick=tri[0]||rank[0];if(rank[0]&&pick&&rank[0]!==pick&&rank[0].sim-pick.sim>.08)pick=rank[0];
  let heard=pick&&pick.sim>.62&&outsiderRatio(avg,pick.name)<=OUTSIDER_MAX?pick.name:null;
  /* the third decides major or minor; if it disagrees, the other one is the better guess when it fits nearly as well */
  if(heard&&/^[A-G][b#]?m?$/.test(heard)&&!thirdOK(pe,heard)){const alt=heard.endsWith('m')?heard.slice(0,-1):heard+'m',a=rank.find(x=>x.name===alt);heard=a&&pick.sim-a.sim<.06?alt:null;}
  const top=rank.find(x=>x.name===heard),hp=heard&&chordParse(heard);
  /* sure: nothing with another root comes close (a richer chord on the same root, like Gmaj7 for G, doesn't count against it) */
  const second=rank.find(x=>x.name!==heard&&!(hp&&chordParse(x.name).root===hp.root));
  const sure=!!(heard&&top&&second&&top.sim-second.sim>.03);
  let counts=null;if(target){let run=0;const acc={};counts=false;for(const v of rd){const t3=thirdAcc(acc,v.pe,target,1);if(chordFit(v.c,target).ok&&t3&&thirdOK(v.pe,target)&&outsiderRatio(v.c,target)<=OUTSIDER_MAX){if(++run>=2){counts=true;break;}}else run=Math.max(0,run-1);}}
  /* XT §11 conventional chord gate over the strum's frames, floor from the last one */
  let gate=null;if(target&&typeof XG!=='undefined'&&XG.on()&&rd.length&&rd[rd.length-1].xg){const P=chordParse(target),sh=P&&(CHORD_SHAPES[CC_ASCII[P.root]+P.type]||CHORD_SHAPES[target]),last=rd[rd.length-1].xg,fr=rd.filter(v=>v.xg&&v.xg.m0===last.m0);
    if(sh){gate=XG.chordGate(sh.map((f,i)=>{if(f<0)return{active:false,ns:[]};const j=OPEN[i]+f-last.m0;return{active:true,ns:fr.map(v=>v.xg.ns[j]),ml:fr.map(v=>v.xg.ml),F:last.f3[j]};}));if(counts&&!gate.ok)counts=false;}}
  const shown=heard?[top,...rank.filter(x=>x.name!==heard)].slice(0,4):rank.slice(0,4);
  return{heard,sure,rank:shown,avg,n,counts,gate,target,at:Date.now(),bass:rd.find(v=>v.bass!=null)?.bass};}
function wavOf(x,sr){const b=new ArrayBuffer(44+x.length*2),d=new DataView(b),w=(o,s)=>{for(let i=0;i<s.length;i++)d.setUint8(o+i,s.charCodeAt(i));};
  w(0,'RIFF');d.setUint32(4,36+x.length*2,true);w(8,'WAVE');w(12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,sr,true);d.setUint32(28,sr*2,true);d.setUint16(32,2,true);d.setUint16(34,16,true);
  w(36,'data');d.setUint32(40,x.length*2,true);for(let i=0;i<x.length;i++)d.setInt16(44+i*2,Math.max(-1,Math.min(1,x[i]))*32767,true);return new Blob([b],{type:'audio/wav'});}

function openChordCheck(){
  const st={target:null,log:[],live:null,seq:-1,pend:null,lastOn:null,status:'start',ring:null,rw:0,sr:48000,timer:0,lastHeard:null};
  window.CC=st;
  const el=pushScreen(el=>{if(el.built)return;el.built=true;
    el.innerHTML=topBar()+`<div class="hscroll cc"><header class="h-head"><h1>What chord is this?</h1><p>Strum once and let it ring. This is the same listening play-along uses.</p></header>
      <div class="cc-card" aria-live="polite"><div class="cc-big" id="ccBig">–</div><div class="cc-sub" id="ccSub">Starting the microphone…</div><div class="cc-dia" id="ccDia"></div></div>
      <div class="cc-meter"><i id="ccLvl"></i></div><p class="cc-hint" id="ccHint"></p>
      <h3 class="sh">Notes it hears<span class="shn">orange: lowest note</span></h3><div class="cc-pcs" id="ccPcs"></div>
      <h3 class="sh">Closest chords</h3><div class="cc-rank" id="ccRank"></div>
      <h3 class="sh">Test a chord<span class="shn">would play-along count it?</span></h3>
      <div class="cc-chips" id="ccChips">${['Any',...CC_TARGETS].map(c=>`<button class="cc-chip${c==='Any'?' on':''}" data-t="${c}">${ccPretty(c)}</button>`).join('')}</div>
      <h3 class="sh">Backing test<span class="shn">crosstalk cancellation</span></h3>
      <div class="cc-xt"><div class="cc-chips"><button class="cc-chip" id="ccLoop">Play backing on the speaker</button><button class="cc-chip${XT.on()?' on':''}" id="ccXt">${XT.on()?'Cancel on':'Cancel off'}</button><button class="cc-chip${MicGain.on()?' on':''}" id="ccBoost">${MicGain.on()?'Mic boost on':'Mic boost off'}</button><button class="cc-chip${XG.on()?' on':''}" id="ccGate">${XG.on()?'Noise gate on':'Noise gate off'}</button><button class="cc-chip${XT.frontOn()?' on':''}" id="ccFront">${XT.frontOn()?'XT front end':'App front end'}</button></div>
        <p class="fine" id="ccXtStat">The app plays a G, C, D, Em loop. Strum a different chord over it with cancelling on and off and compare what it hears.</p></div>
      <h3 class="sh">Last strums</h3><div class="list" id="ccLog"><p class="empty">Nothing yet. Strum a chord.</p></div>
      <div class="cc-save"><button class="import" id="ccSave">Save the last 4 seconds</button><p class="fine">A recording of a strum that was heard wrong helps fix the listener. Nothing is sent anywhere unless you share it.</p></div></div>`;
    wireBack(el);
    el.querySelector('#ccChips').onclick=e=>{const b=e.target.closest('[data-t]');if(!b)return;st.target=b.dataset.t==='Any'?null:b.dataset.t;el.querySelectorAll('.cc-chip').forEach(x=>x.classList.toggle('on',x===b));
      paintBig();if(st.target&&CHORD_SHAPES[st.target])el.querySelector('#ccDia').innerHTML=chordSVG(st.target,110);};
    el.querySelector('#ccSave').onclick=save;
    el.querySelector('#ccLoop').onclick=e=>{if(XTLoop.on){XTLoop.stop();e.target.textContent='Play backing on the speaker';e.target.classList.remove('on');}else{XTLoop.start();e.target.textContent='Stop backing';e.target.classList.add('on');}};
    el.querySelector('#ccXt').onclick=e=>{XT.set(!XT.on());e.target.textContent=XT.on()?'Cancel on':'Cancel off';e.target.classList.toggle('on',XT.on());};
    el.querySelector('#ccBoost').onclick=e=>{S.micBoost=!MicGain.on();saveS();MicGain.reset();e.target.textContent=MicGain.on()?'Mic boost on':'Mic boost off';e.target.classList.toggle('on',MicGain.on());};
    el.querySelector('#ccGate').onclick=e=>{S.xtGate=!XG.on();saveS();e.target.textContent=XG.on()?'Noise gate on':'Noise gate off';e.target.classList.toggle('on',XG.on());};
    el.querySelector('#ccFront').onclick=e=>{XT.setFront(!XT.frontOn());e.target.textContent=XT.frontOn()?'XT front end':'App front end';e.target.classList.toggle('on',XT.frontOn());};});
  const $e=id=>el.querySelector('#'+id);
  const pcsHTML=()=>PC_NAME.map((p,i)=>`<div class="cc-pc"><span><i style="height:0%" data-pc="${i}"></i></span><small>${p}</small></div>`).join('');
  $e('ccPcs').innerHTML=pcsHTML();

  function paintLive(v){const bars=el.querySelectorAll('[data-pc]');let mx=0;for(let i=0;i<12;i++)mx=Math.max(mx,v?v.c[i]:0);
    bars.forEach((b,i)=>{const h=v&&mx>0?v.c[i]/mx*100:0;b.style.height=h.toFixed(0)+'%';b.parentNode.parentNode.classList.toggle('bass',!!v&&v.bass!=null&&v.bass%12===i);});}
  function paintRank(r){$e('ccRank').innerHTML=r.rank.map((x,i)=>`<div class="cc-r${i===0?' best':''}"><b>${ccPretty(x.name)}</b><span><i style="width:${Math.max(0,Math.min(100,(x.sim-.4)/.6*100)).toFixed(0)}%"></i></span><small>${Math.round(Math.max(0,x.sim)*100)}%</small></div>`).join('');}
  function paintBig(){const r=st.lastHeard;if(!r){return;}
    const name=r.heard||null;$e('ccBig').textContent=name?ccPretty(name):'?';$e('ccBig').classList.toggle('unsure',!name);
    let sub=name?(r.sure?'Heard clearly':`Close call · could be ${ccPretty(r.rank.find(x=>x.name!==name)?.name)}`):`Not sure · closest is ${ccPretty(r.rank[0]&&r.rank[0].name)}`;
    if(r.target)sub=(r.counts?`Counts as ${ccPretty(r.target)} in play-along`:`Wouldn’t count as ${ccPretty(r.target)}`)+' · '+sub;
    $e('ccSub').textContent=sub;$e('ccSub').className='cc-sub'+(r.target?(r.counts?' yes':' no'):'');
    const d=name||st.target;$e('ccDia').innerHTML=d&&CHORD_SHAPES[d]?chordSVG(d,110):'';}
  function paintLog(){$e('ccLog').innerHTML=st.log.length?st.log.map(r=>`<div class="row cc-l"><span class="t"><b>${r.heard?ccPretty(r.heard):'Not sure'}</b><small>${r.target?(r.counts?'Counts as '+ccPretty(r.target):'Not '+ccPretty(r.target)):r.heard?(r.sure?'Clear':'Close call'):'Closest: '+ccPretty(r.rank[0]&&r.rank[0].name)} · ${r.n} readings${r.gate?` · noise gate ${r.gate.chordNoise.toFixed(2)} ${r.gate.ok?'✓':'✗ (needs 1.5)'}`:''}</small></span><span class="r cc-tick ${r.target?(r.counts?'yes':'no'):''}">${r.target?(r.counts?'✓':'–'):''}</span></div>`).join(''):'<p class="empty">Nothing yet. Strum a chord.</p>';}

  /* the strum: readings from just after the attack (the last chord's ringing strings are gone) to ~0.45 s later */
  /* finger and fret noise between chords also trips an attack: one both quieter and much weaker than recent strums is skipped */
  function finish(){const p=st.pend;st.pend=null;if(!p||p.rd.length<4)return;let pk=0;for(const v of p.rd)pk=Math.max(pk,v.max||0);
    const sp=p.str||0;if(st.peak&&pk<st.peak*.6&&sp<st.strPk*.35)return;st.peak=Math.max(pk,(st.peak||0)*.9);st.strPk=Math.max(sp,(st.strPk||0)*.9);const r=ccJudge(p.rd,st.target);r.t0=p.t;st.lastHeard=r;st.log.unshift(r);if(st.log.length>12)st.log.pop();paintBig();paintRank(r);paintLog();paintLive({c:r.avg,bass:r.bass});}
  function tick(){if(!el.isConnected){stop();return;}
    const lvl=Ear.level||0,g=(Mic.gate||.012);$e('ccLvl').style.width=Math.min(100,lvl/(g*12)*100).toFixed(0)+'%';
    if(Mic.active)$e('ccHint').textContent=lvl<g*.8?'Listening…':'';
    {const x=Hear.xtLast,o=$e('ccXtStat');if(o&&x){const rm=x.applied&&x.sumA>0?Math.round((1-x.sumW/x.sumA)*100):0;
      o.textContent=!x.on?'Cancelling is off: the recogniser gets the raw microphone spectrum.':!x.ref?'No app audio playing: nothing to cancel, raw spectrum used.':
        `Cancelling: ${rm}% of the spectrum removed · round trip ${Math.round(x.rtMs)} ms (${x.rtFrom==='estimate'?'estimated':'app figure'})${XTLoop.on&&XTLoop.cur?' · backing on '+ccPretty(XTLoop.cur):''} · estimator ${x.code===0?'locked '+Math.round(x.lagMs)+' ms':'code '+x.code}`;}}
    /* new readings from the engine (or the older reader if the engine isn't running) */
    const fresh=[];if(Hear.ok){for(const v of Hear.frames)if(v.seq>st.seq&&v.chroma&&v.chroma.max>0){fresh.push(v.chroma);st.seq=v.seq;}}
    else if(Ear.chroma&&Ear.chroma!==st.prevC){st.prevC=Ear.chroma;fresh.push(Ear.chroma);}
    if(fresh.length&&lvl>=g)paintLive(fresh[fresh.length-1]);
    const on=Ear.onsets[Ear.onsets.length-1];
    /* a strum sweeps six strings and can trip several attacks: one within 0.25 s of the last is the same strum */
    if(on&&on!==st.lastOn){st.lastOn=on;if(!st.pend||on.t-st.pend.t>.25){finish();st.pend={t:on.t,rd:[],str:on.str};}}
    if(st.pend){for(const v of fresh){const dt=v.t-st.pend.t;if(dt>=.035&&dt<=.45&&(v.max||0)>0)st.pend.rd.push(v);}
      const lastT=fresh.length?fresh[fresh.length-1].t:null;if(lastT!=null&&lastT-st.pend.t>.45)finish();}}
  function stop(){XTLoop.stop();clearInterval(st.timer);Ear.tap=null;Ear.want.chroma=st.wasWant;if(!$('#player'))Mic.stop();}
  el.cleanup=stop;
  async function save(){if(!st.ring){toast('Nothing recorded yet');return;}const sr=st.sr,n=Math.min(st.rw,st.ring.length),x=new Float32Array(n);for(let i=0;i<n;i++)x[i]=st.ring[(st.rw-n+i+st.ring.length)%st.ring.length];
    const r=st.lastHeard,name=`fretopia-strum-${(st.target||'any').replace('#','s')}-heard-${(r&&r.heard||'unsure').replace('#','s')}-${new Date().toISOString().slice(11,19).replace(/:/g,'')}.wav`,blob=wavOf(x,sr),file=new File([blob],name,{type:'audio/wav'});
    if(NATIVE){NATIVE.sendFile(blob,name,'share');return;}
    if(navigator.canShare&&navigator.canShare({files:[file]})){navigator.share({files:[file],title:'Fretopia strum'}).catch(()=>{});return;}
    const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);toast('Saved to your downloads');}

  XT.configureFor('chords');
  (async()=>{st.wasWant=Ear.want.chroma;Ear.want.chroma=true;const ok=await Mic.setEcho(false)||await Mic.start();
    if(!ok){$e('ccSub').textContent=micWhy();$e('ccBig').textContent='🎙';return;}
    st.sr=Ear.sr||48000;st.ring=new Float32Array(Math.round(st.sr*4));st.rw=0;
    Ear.tap=d=>{const R=st.ring,N=R.length;for(let k=0;k<d.length;k++)R[(st.rw+k)%N]=d[k];st.rw+=d.length;};
    $e('ccSub').textContent='Listening. Strum a chord and let it ring.';st.timer=setInterval(tick,40);})();}
