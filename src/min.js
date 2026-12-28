/* ================= minimal look ================= */
try{Object.defineProperty(CanvasRenderingContext2D.prototype,'shadowBlur',{set(){},get(){return 0},configurable:true});}catch(e){}
const Sky={off:0,init(){},draw(){}};
const DEVAF="'Kohinoor Devanagari','Noto Sans Devanagari','Devanagari Sangam MN',Inter,sans-serif",INKC='#111113',ACC='#E8572A',GOOD='#1F9D55',GOOD2='#5FBF85',ALMOST='#D9962B',MISSC='#9A9AA0',FONT='Inter,system-ui,-apple-system,sans-serif';

/* ================= strings: small, realistic motion that flows ================= */
/* Real strings barely move: a hard strum is a couple of pixels, seen as a soft blur.
   Each pluck starts at the finger and spreads along the string; a strum rolls from one string
   to the next (a few tens of ms apart), and a little energy leaks to the neighbouring strings. */
const AMPK=.48;
VString.prototype.excite=function(amp,s,vel,delay){s=clamp(s,.04,.96);this.modes=[];this.ph=[];
  for(let n=1;n<=4;n++){this.modes.push(2*amp*Math.sin(n*Math.PI*s)/(n*n*Math.PI*Math.PI*s*(1-s)));this.ph.push(Math.random()*6.283);}
  this.t0=now()+delay;this.s0=s;this.amp=Math.abs(amp);this.tn=(.22+this.gauge*.36)*(.75+.45*vel);this.tEnd=this.tn*Math.log(Math.max(1.2,this.amp/.06));this.fvj=(4.2+(1-this.gauge)*4.6)*(.95+Math.random()*.1);};
VString.prototype.mask=function(s,dt){const k=clamp((dt/.18-Math.abs(s-this.s0))/.22,0,1);return k*k*(3-2*k);};
VString.prototype.envAt=function(n,dt){const f=dt>this.tEnd-.2?Math.max(0,(this.tEnd-dt)/.2):1;return Math.exp(-dt/this.tn*(1+1.5*(n-1)))*f;};
VString.prototype.disp=function(s,t){let d=0;const dt=t-this.t0,M=this.modes;
  if(M.length&&dt>0&&dt<this.tEnd){const m=this.mask(s,dt);if(m>0){let v=0;for(let n=1;n<=M.length;n++)v+=M[n-1]*this.envAt(n,dt)*Math.sin(n*Math.PI*s)*Math.cos(6.2832*this.fvj*n*dt+this.ph[n-1]);d=v*m;}}
  if(this.held){const p=this.bendP;d+=this.bend*(s<p?s/p:(1-s)/(1-p));}return d;};
VString.prototype.spread=function(s,t){const dt=t-this.t0,M=this.modes;if(!M.length||dt<=0||dt>this.tEnd)return 0;const m=this.mask(s,dt);if(!m)return 0;let e=0;for(let n=1;n<=M.length;n++)e+=Math.abs(M[n-1]*this.envAt(n,dt)*Math.sin(n*Math.PI*s));return e*m;};
VString.prototype.energy=function(t){const dt=t-this.t0,v=this.modes.length&&dt>0&&dt<this.tEnd?Math.min(1,this.amp/2)*this.envAt(1,dt):0;return Math.max(this.held?Math.min(1,Math.abs(this.bend)/6):0,v);};
VString.prototype.pluck=function(amp,s,vel,delay=0){amp*=(.85+Math.random()*.3)*AMPK;this.excite(amp,s,vel,delay);playString(this,vel,clamp(s,.04,.96),delay);
  const o=this.owner,tn=now();if(o&&o.strings)o.strings.forEach(x=>{const d=Math.abs(x.idx-this.idx);if(x!==this&&d<=2&&!x.held&&tn-x.t0>.6&&x.energy(tn)<.05)x.excite(amp*(d===1?.14:.06),.5,.25,delay+.08*d);});
  if(o&&o.onPluck)o.onPluck(this,vel);if(vel>.55)buzz(4);};
VString.prototype.draw=function(g,t){const N=80,e=this.energy(t),X=(s,d)=>this.a.x+this.u.x*this.len*s+this.n.x*d,Y=(s,d)=>this.a.y+this.u.y*this.len*s+this.n.y*d;
  if(e>.003){g.beginPath();for(let i=0;i<=N;i++){const s=i/N,v=this.spread(s,t);i?g.lineTo(X(s,v),Y(s,v)):g.moveTo(X(s,v),Y(s,v));}
    for(let i=N;i>=0;i--){const s=i/N;g.lineTo(X(s,-this.spread(s,t)),Y(s,-this.spread(s,t)));}g.closePath();g.fillStyle=`rgba(17,17,19,${.06+.08*e})`;g.fill();}
  g.beginPath();for(let i=0;i<=N;i++){const s=i/N,v=this.disp(s,t);i?g.lineTo(X(s,v),Y(s,v)):g.moveTo(X(s,v),Y(s,v));}
  g.lineCap='round';g.lineWidth=this.w;g.strokeStyle=this.wound?'#46423D':'#85878C';g.stroke();
  if(this.wound&&this.w>1.3){g.setLineDash([.7,1.5]);g.strokeStyle='rgba(255,255,255,.32)';g.lineWidth=this.w*.78;g.stroke();g.setLineDash([]);}};
/* a strum rolls across the strings: successive strings sound at least a few tens of ms apart (slower stroke, wider roll) */
function strum(strings,p0,p1,dt,push,velOverride){const speed=Math.hypot(p1.x-p0.x,p1.y-p0.y)/Math.max(1,dt),hits=[];
  for(const st of strings){const L1=st.local(p1),L0=st.local(p0),v=velOverride??vel(speed);
    if(L1.s<-.01||L1.s>1.01){if(st.held){st.held=false;st.pluck(strikeAmp(st,.25)*Math.sign(st.bend),st.bendP,.25);}st.side=0;continue;}
    const sd=Math.sign(L1.d)||st.side||1;if(!st.side){st.side=Math.sign(L0.d)||sd;if(st.side===sd)continue;}
    if(!st.held){if(sd!==st.side){if(Math.abs(L1.d)<push&&speed<.4){st.held=true;st.bend=L1.d;st.bendP=clamp(L1.s,.06,.94);st.touch();}
        else{const f=L0.d!==L1.d?clamp(L0.d/(L0.d-L1.d),0,1):0;hits.push({st,amp:strikeAmp(st,v)*sd,s:lerp(L0.s,L1.s,f),v,at:f*dt/1000});st.side=sd;}}}
    else{st.bend=clamp(L1.d,-push,push);st.bendP=clamp(L1.s,.06,.94);if(sd===st.side){st.held=false;st.bend=0;}
      else if(Math.abs(L1.d)>=push){st.held=false;st.bend=0;const sv=Math.max(.2,v);hits.push({st,amp:strikeAmp(st,sv)*.8*sd,s:L1.s,v:sv,at:0});st.side=sd;}}}
  if(!hits.length)return;hits.sort((a,b)=>a.at-b.at);const o=strings[0].owner||strings,base=now(),gap=clamp(.046-speed*.012,.018,.046);let prev=o._lastOn??-9;
  for(const h of hits){let ta=base+h.at;if(ta-prev<gap&&ta-prev>-.3)ta=prev+gap;prev=ta;h.st.pluck(h.amp,h.s,h.v,Math.max(0,ta-base));}o._lastOn=prev;}

/* instrument tweaks for the ink look */
I.bansuri.draw=function(g,t,glow){g.globalAlpha=.42+.58*glow;g.drawImage(this.base,0,0,this.W,this.H);g.globalAlpha=1;const playing=Object.values(this.voice),gap=this.holes[0].y-this.holes[1].y;
  this.holes.forEach(h=>{if(playing.some(v=>Math.abs(v.y-h.y)<gap*.5))h.lit=t;const f=Math.max(0,1-(t-h.lit)/.45);if(f>0){g.globalAlpha=f;g.fillStyle=ACC;g.beginPath();g.ellipse(this.cx,h.y,this.hw*.46,this.hw*.4,0,0,6.283);g.fill();g.globalAlpha=1;}});};

/* ================= landing ================= */
const Landing={strings:[],parts:[],push:3,plucks:0,ptr:null,W:0,H:0,
  layout(){const c=$('#lc'),W=c.clientWidth,H=c.clientHeight;if(!W)return;this.W=W;this.H=H;
    const gap=this.gap=clamp(W*.046,15,19),br=$('#brand'),bh=br.offsetHeight||44,top=Math.round(H*.43-(bh+40+5*gap)/2);
    br.style.top=top+'px';const y0=this.top=top+bh+40;this.bot=y0+5*gap;$('#hint').style.top=(this.bot+28)+'px';
    this.strings=GTR.map((n,i)=>{const gauge=1-i/5,s=new VString({sample:n,kind:'guitar',freq:[98,123.47,146.83,196,246.94,392][i],gauge,w:.7+gauge*1.5,pan:(i-2.5)*.08,owner:this,idx:i,wound:i<4});s.setLine(-2,y0+i*gap,W+2,y0+i*gap);return s;});},
  onPluck(){this.plucks++;if(this.plucks===1&&soundOn())$('#hint').style.opacity=0;},
  checkSound(){setTimeout(()=>{const h=$('#hint');if(soundOn()){if(this.plucks)h.style.opacity=0;return;}h.textContent='Tap for sound';h.classList.add('ask');h.style.opacity=1;},150);},
  draw(t){const f=fitCanvas($('#lc'));if(!f)return;const{g,W,H}=f;if(!this.strings.length||this.W!==W||this.H!==H)this.layout();g.clearRect(0,0,W,H);this.strings.forEach(st=>st.draw(g,t));}};
(function wireLanding(){const c=$('#lc');const pt=e=>{const r=c.getBoundingClientRect(),k=r.width/c.clientWidth;return{x:(e.clientX-r.left)/k,y:(e.clientY-r.top)/k,t:performance.now()};};
  c.addEventListener('pointerdown',e=>{const p=pt(e);Landing.ptr=p;Landing.strings.forEach(st=>{st.side=Math.sign(st.local(p).d)||1;});tapString(Landing.strings,p,6);try{c.setPointerCapture(e.pointerId);}catch(_){}});
  c.addEventListener('pointermove',e=>{if(e.pointerType!=='mouse'&&!e.buttons){Landing.ptr=null;return;}const evs=e.getCoalescedEvents?e.getCoalescedEvents():[];for(const ev of (evs.length?evs:[e])){const p=pt(ev),p0=Landing.ptr||p;strum(Landing.strings,p0,p,p.t-(p0.t||p.t),Landing.push);Landing.ptr=p;}});
  ['pointerup','pointercancel'].forEach(ev=>c.addEventListener(ev,e=>{Landing.checkSound();if(e.pointerType!=='mouse'){releaseAll(Landing.strings);Landing.ptr=null;}}));
  c.addEventListener('pointerleave',()=>{releaseAll(Landing.strings);Landing.ptr=null;});})();

/* ================= icons ================= */
const IC={play:'<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>',pause:'<svg viewBox="0 0 24 24"><path d="M7 5h3.4v14H7zM13.6 5H17v14h-3.4z" fill="currentColor"/></svg>',
  list:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.5" cy="6.5" r=".9" fill="currentColor"/><circle cx="4.5" cy="12" r=".9" fill="currentColor"/><circle cx="4.5" cy="17.5" r=".9" fill="currentColor"/></svg>',
  x:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  ear:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
  restart:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5"/><path d="M4.5 4.5v4.5H9"/></svg>'};
const starStr2=n=>[0,1,2].map(i=>`<span class="${i<n?'':'off'}">★</span>`).join('');
const LVL=['','Easy','Medium','Hard'];

/* ================= instrument home ================= */
const sk=s=>(S.inst||'guitar')+':'+s.id,starsOf=s=>S.stars[sk(s)]||0;
const COLL_NAME={all:'All',drill:'Technique',classical:'Classical',folk:'Folk',kids:'Rhymes',festive:'Festive',indian:'Indian',raag:'Raag',mine:'My songs',taal:'Taals',chords:'Chords'};
const HV={q:'',lc:'all',sc:'all',sq:'',tab:null};let HOME={cat:[],list:[]};
const ICS='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>';
/* what's under each tab: lessons build skills, songs are things to play */
const LEARN_C={guitar:['all','drill','chords','raag'],melodic:['all','drill','raag'],tabla:['all','drill','taal']},SONG_C=['all','indian','classical','folk','kids','festive','mine'];
function songRow(s){const st=starsOf(s);return `<button class="row" data-song="${s.id}"><span class="t"><b>${s.title}</b><small>${s.sub} · ${fmtDur(songSecs(s))}</small></span>${st?`<span class="r st">${starStr2(st)}</span>`:`<span class="r">${LVL[s.lvl]||''}</span>`}</button>`;}
function micCheckRow(){return NATIVE?'<button class="import" data-miccheck>Check your microphone</button>':'';}
async function importMidi(f){if(!f)return;try{const r=parseMidi(await f.arrayBuffer());const title=f.name.replace(/\.(mid|midi)$/i,'').replace(/[_-]+/g,' ').trim()||'My song';
    const mine=userSongs();mine.push({id:'u'+Date.now().toString(36),title,by:'Imported',coll:'mine',lvl:2,bpm:clamp(r.bpm,40,200),notes:r.notes});localStorage.setItem('fretopia.mysongs',JSON.stringify(mine));
    buildLibrary();HV.sc='mine';HV.sq='';renderHome();toast('Added “'+title+'”. Find it in Songs.');}catch(e){toast('Not a MIDI file');}}
$('#hscroll').addEventListener('click',e=>{const b=e.target.closest('[data-song]');if(!b)return;const pool=b.classList.contains('next')?HOME.cat:HOME.list,s=pool.find(x=>x.id===b.dataset.song);if(s)Player.open(s,pool);});
function parseSong(song){if(song.part)return Parts.notes(song.part);let t=0;const out=[];
  if(song.kind==='bols'){let seq=[],dur=1;if(song.bols)seq=song.bols.split(/\s+/);else{const T=TAALS[song.taal];for(let r=0;r<song.cycles*(song.dugun?2:1);r++)seq.push(...T.bols);dur=song.dugun?.5:1;}
    seq.forEach(b=>{out.push({bol:b,rest:b==='_',start:t,beats:dur,lanes:bolLanes(b)});t+=dur;});return{notes:out,total:t};}
  if(song.kind==='chords'){for(const tok of song.chords.trim().split(/\s+/)){let[nm,du]=tok.split(':');const beats=du?parseFloat(du):1,shape=CHORD_SHAPES[nm]||[];out.push({chord:nm,grading:'SYMBOL',shape,midis:shape.map((f,i)=>f<0?null:OPEN[i]+f).filter(x=>x!=null),start:t,beats});t+=beats;}return{notes:out,total:t};}
  if(song.kind==='sargam'||song.lib){const p=libParse(song.notes);if(song.kind==='tab')p.notes.forEach(n=>{if(n.rest)return;const m=song.base+n.semi;Object.assign(n,{midi:m},song.strings?tabOn(m,song.strings):tabPos(m));});return p;}
  for(const tok of song.notes.trim().split(/\s+/)){let[nm,du]=tok.split(':');const beats=du?parseFloat(du):1;if(nm==='_'){out.push({rest:true,start:t,beats});t+=beats;continue;}const midi=nameMidi(nm);out.push({midi,...(song.strings?tabOn(midi,song.strings):tabPos(midi)),start:t,beats});t+=beats;}
  return{notes:out,total:t};}
function bolLanes(b){b=b.toLowerCase();if(b==='_')return[];if(['na','ta','tin','ti','te','tun','tu','ra','tirakita','tete'].includes(b))return['d'];if(['ge','ghe','ke','ka','kat','ga'].includes(b))return['b'];return['b','d'];}

const FLAT_MAX={tab:.08,chords:.08,sargam:.15},MUTED_MAX=.08;
/* ================= orientation for play-along =================
   frame: laptop phone frame (the frame itself turns sideways); land: the screen is already landscape;
   rot: a phone held upright (the player is drawn rotated so turning the phone shows it upright); port: anything else */
const Orient={
  /* which way the phone is turned, from the tilt sensor: the drawn player rotates to match, so the low E string
     is never upside down (only needed where the page itself can't turn: iPhone, some browsers) */
  ccw:false,listen(){if(this.l)return;this.l=true;const ios=/iPhone|iPad|iPod/.test(navigator.userAgent);let pend=null,since=0;
    const on=e=>{const g=e.accelerationIncludingGravity;if(!g||g.x==null)return;const x=(ios?-1:1)*g.x;if(Math.abs(x)<6)return;const want=x<0;
      if(want===this.ccw){pend=null;return;}const t=performance.now();if(pend!==want){pend=want;since=t;return;}if(t-since>350){this.ccw=want;pend=null;this.apply();}};
    try{if(window.DeviceMotionEvent&&typeof DeviceMotionEvent.requestPermission==='function')DeviceMotionEvent.requestPermission().then(r=>{if(r==='granted')addEventListener('devicemotion',on);}).catch(()=>{});else addEventListener('devicemotion',on);}catch(e){}},
  apply(){const el=$('#player');if(!el||!el.classList.contains('rot'))return;const a=el.animate([{opacity:1},{opacity:0}],{duration:120});a.onfinish=()=>{el.classList.toggle('ccw',this.ccw);el.animate([{opacity:0},{opacity:1}],{duration:200});};},
  mode(){if(document.documentElement.classList.contains('framed'))return'frame';const W=SCREEN.clientWidth,H=SCREEN.clientHeight;if(W>H)return'land';
    return matchMedia('(pointer:coarse)').matches?'rot':'port';},
  size(){SCREEN.style.setProperty('--pw',SCREEN.clientWidth+'px');SCREEN.style.setProperty('--ph',SCREEN.clientHeight+'px');},
  k(){return SCREEN.clientWidth/SCREEN.clientHeight;},
  turnDevice(on,D=0,E='ease'){const dev=$('.device'),s=parseFloat(getComputedStyle(dev).getPropertyValue('--s'))||1,root=document.documentElement;
    const from=dev.style.transform||`scale(${s})`;let to=`scale(${s})`;
    if(on){dev.style.transform='';const r=dev.getBoundingClientRect(),dx=innerWidth/2-(r.left+r.width/2),dy=innerHeight/2-(r.top+r.height/2),sl=Math.min(1,(innerWidth-40)/868,(innerHeight-40)/414);to=`translate(${dx}px,${dy}px) scale(${sl}) rotate(-90deg)`;}
    root.classList.toggle('devland',on);if(D)dev.animate([{transform:from},{transform:to}],{duration:D,easing:E});dev.style.transform=on?to:'';},
  release(){if(this.native){this.native=false;NATIVE&&NATIVE.send({t:'orient',land:false});}if(document.documentElement.classList.contains('devland'))this.turnDevice(false,0);if(this.locked){this.locked=false;try{screen.orientation.unlock();}catch(e){}try{if(document.fullscreenElement)document.exitFullscreen();}catch(e){}}}};
addEventListener('resize',()=>{if($('#player')&&Player.om&&!Player.entering)Player.reorient();});

/* ================= play-along ================= */
const Player={
  /* a tab note counts once its pitch has held this many reads (~21 ms each): speech never holds, a plucked string does */
  noteHold:5,open(song,list,o){if(Orient.mode()==='rot')Orient.listen();const cont=!!$('#player');if(cont)this.close(true,true);ac();this.part=song.part||null;this.challenge=(o&&o.challenge)||null;this.song=song;this.list=list||HOME.list;this.key=S.inst||'guitar';this.kind=song.kind;const p=parseSong(song);this.notes=p.notes;this.total=p.total;this.bpm=song.bpm;this.speed=1;
    if(this.kind==='sargam'){const s=this.notes.filter(n=>!n.rest).map(n=>n.semi);this.min=Math.min(...s)-1;this.max=Math.max(...s)+1;}
    const micOK=!!NATIVE||!!(window.isSecureContext&&navigator.mediaDevices?.getUserMedia);
    this.mode=S.input||(micOK?'mic':'tap');this.wait=this.kind!=='bols';this.guide=false;if(this.part&&!this.challenge){this.mode=(S.input||'mic')==='mic'&&micOK&&!song.part.preview?'mic':'off';this.wait=false;}if(this.challenge)this.wait=false;Ear.want.chroma=this.kind==='chords';
    const el=document.createElement('section');el.className='player';el.id='player';
    el.innerHTML=`<div class="pl-top"><button class="ib" id="plX" aria-label="Close">${IC.x}</button><div class="pl-title"><b>${song.title}</b><small>${I[this.key].name}</small></div><span></span></div>
      <div class="pl-prog"><i id="plProg"></i></div>
      <div class="pl-meta"><span>Accuracy <b id="plAcc">–</b></span><span>${this.kind==='bols'?'Bols':this.kind==='chords'?'Chords':'Notes'} <b id="plCount">0/${this.notes.filter(n=>!n.rest).length}</b></span></div>
      <div class="pl-stage"><canvas id="plCv"></canvas><div class="pl-msg" id="plMsg" hidden></div></div>
      <div class="pl-ctrl"><button class="round" id="plListen" aria-label="Hear it first">${IC.ear}</button><button class="round big" id="plPlay" aria-label="Play">${IC.play}</button><button class="round" id="plRestart" aria-label="Restart">${IC.restart}</button>${Parts.recBtn()}</div>
      <div class="opts" id="plOpts"></div><div class="pad-area" id="plPad"></div>`;
    SCREEN.appendChild(el);if(this.part)Parts.decorate(this,el);if(this.challenge)Parts.chDecorate(this,el);this.wire();this.opts();this.pad();this.reset();;this.enter(cont)},
  close(silent,instant){this.inputToken=(this.inputToken||0)+1;this.pause();if(this.part)Parts.onClose(this);else Clip.stop();this.flushTime();this.elapsed=0;Mic.stop();Mic.echo=false;Ear.want.pitch=true;Ear.want.voice=null;Ear.want.backing=false;closeSheet();const el=$('#player');if(!el)return;el.id='';
    const done=()=>{el.remove();if(!instant){$('.pl-back')?.remove();Orient.release();}if(!silent)renderHome();};
    if(instant){done();return;}this.leave(el,done);},
  /* ---------- landscape: rotate in, rotate out ---------- */
  enter(cont){const el=$('#player'),m=Orient.mode();
    /* the Android app turns the screen itself, so it is real landscape either way round */
    if(NATIVE&&(m==='rot'||m==='port')&&!cont){this.entering=true;el.style.opacity='0';NATIVE.send({t:'orient',land:true});Orient.native=true;let n=0;
      const wait=()=>{if(Orient.mode()==='land'||n++>60){this.entering=false;el.style.opacity='';this.enter2(el,Orient.mode(),false);}else setTimeout(wait,25);};wait();return;}
    /* Android: go full screen and lock to landscape for real; iPhone can't, so the player is drawn rotated */
    if(m==='rot'&&!cont&&document.fullscreenEnabled&&screen.orientation&&screen.orientation.lock&&!/iPhone|iPad|iPod/.test(navigator.userAgent)){
      this.entering=true;el.style.opacity='0';let fs;try{fs=document.documentElement.requestFullscreen({navigationUI:'hide'});}catch(e){fs=Promise.reject(e);}
      const fallback=()=>{this.entering=false;el.style.opacity='';try{if(document.fullscreenElement)document.exitFullscreen();}catch(e){}this.enter2(el,Orient.mode(),false);};
      fs.then(()=>screen.orientation.lock('landscape')).then(()=>{Orient.locked=true;let n=0;const wait=()=>{if(Orient.mode()==='land'||n++>40){this.entering=false;el.style.opacity='';this.enter2(el,Orient.mode(),false);}else setTimeout(wait,25);};wait();}).catch(fallback);return;}
    this.enter2(el,m,cont);},
  enter2(el,m,cont){this.om=m;Orient.size();
    if(!$('.pl-back')){const b=document.createElement('div');b.className='pl-back';SCREEN.insertBefore(b,el);b.animate([{opacity:0},{opacity:1}],{duration:260,easing:'ease-out'});}
    if(m==='port'){if(cont)el.style.animation='none';return;}el.classList.add('land');if(m==='rot'||m==='frame'){el.classList.add('rot');el.classList.toggle('ccw',m==='rot'&&Orient.ccw);}
    if(cont){el.animate([{opacity:0},{opacity:1}],{duration:260,easing:'ease-out'});return;}
    if(m==='land'){el.animate([{opacity:0,transform:'translateY(16px) scale(.985)'},{opacity:1,transform:'none'}],{duration:420,easing:'cubic-bezier(.2,.8,.2,1)'});return;}
    const k=Orient.k(),E='cubic-bezier(.3,.9,.18,1)',D=880;
    el.animate([{transform:`translate(-50%,-50%) rotate(0deg) scale(${k*.94})`,opacity:0,borderRadius:'28px',boxShadow:'0 30px 80px rgba(17,17,19,.22)'},{transform:`translate(-50%,-50%) rotate(0deg) scale(${k})`,opacity:1,borderRadius:'22px',boxShadow:'0 30px 80px rgba(17,17,19,.22)',offset:.16},{transform:`translate(-50%,-50%) rotate(${Orient.ccw?-90:90}deg) scale(1)`,opacity:1,borderRadius:'0px',boxShadow:'0 0 0 rgba(17,17,19,0)'}],{duration:D,easing:E});
    if(m==='frame')Orient.turnDevice(true,D,E);
    else{const t=document.createElement('div');t.className='turn';t.innerHTML='<div><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>Turn your phone</div>';
      setTimeout(()=>{if(!el.isConnected||Orient.mode()!=='rot')return;el.appendChild(t);t.animate([{opacity:0,transform:'scale(.96)'},{opacity:1,transform:'none'}],{duration:280,easing:'ease-out'});
        setTimeout(()=>{const a=t.animate([{opacity:1},{opacity:0}],{duration:360,easing:'ease-in'});a.onfinish=()=>t.remove();},1900);},D-120);}},
  leave(el,done){const m=this.om,back=$('.pl-back');if(back){const a=back.animate([{opacity:1},{opacity:0}],{duration:420,delay:m==='rot'||m==='frame'?380:120,easing:'ease-in',fill:'forwards'});}
    if(m==='rot'||m==='frame'){const k=Orient.k(),E='cubic-bezier(.5,0,.25,1)',D=700;
      const a=el.animate([{transform:`translate(-50%,-50%) rotate(${Orient.ccw?-90:90}deg) scale(1)`,opacity:1,borderRadius:'0px'},{transform:`translate(-50%,-50%) rotate(0deg) scale(${k})`,opacity:1,borderRadius:'22px',offset:.82},{transform:`translate(-50%,-50%) rotate(0deg) scale(${k*.94})`,opacity:0,borderRadius:'28px'}],{duration:D,easing:E,fill:'forwards'});
      if(m==='frame')Orient.turnDevice(false,D,E);a.onfinish=done;return;}
    const a=el.animate([{opacity:1,transform:'none'},{opacity:0,transform:'translateY(12px)'}],{duration:240,easing:'ease-in',fill:'forwards'});a.onfinish=done;},
  /* the phone turned (or the window changed) while playing */
  reorient(){const el=$('#player');if(!el)return;const m=Orient.mode();Orient.size();if(m===this.om){if(m==='frame')Orient.turnDevice(true,0);return;}
    const prev=this.om;this.om=m;el.querySelector('.turn')?.remove();const swap=()=>{el.classList.toggle('land',m!=='port');el.classList.toggle('rot',m==='rot'||m==='frame');if(m==='frame')Orient.turnDevice(true,0);else if(prev==='frame')Orient.turnDevice(false,0);};
    const a=el.animate([{opacity:1},{opacity:0}],{duration:120,easing:'ease-in'});a.onfinish=()=>{swap();el.animate([{opacity:0},{opacity:1}],{duration:220,easing:'ease-out'});};},
  wire(){$('#plX').onclick=()=>this.close();$('#plPlay').onclick=()=>{if(this.running&&this.listen){this.pause();this.reset();}this.start(false);};
    $('#plListen').onclick=()=>{const was=this.running&&this.listen;this.pause();this.reset();if(!was)this.start(true);};
    $('#plRestart').onclick=()=>{const was=this.running&&!this.listen;this.pause();this.reset();if(was)this.start(false);};
    $('#plRec').onclick=()=>Clip.on?Clip.stop():Clip.start();
    $('#plOpts').onclick=e=>{if(e.target.closest('[data-c="gear"]'))this.settings();};
    $('.pl-stage').addEventListener('pointerdown',e=>{if((this.kind==='tab'||this.kind==='chords')&&this.mode==='tap'){e.preventDefault();this.tap({any:true});}});},
  optDo(c){if(this.part&&!this.challenge&&Parts.optClick(this,c))return;
      if(c==='input')c=this.mode==='mic'?'tap':'mic';
      if(c==='mic'){this.mode='mic';S.input='mic';saveS();this.refreshInput();}
      if(c==='tap'){this.inputToken=(this.inputToken||0)+1;this.mode='tap';this.clearAttempts();this.armClock();S.input='tap';saveS();Mic.stop();}if(c==='wait'){this.wait=!this.wait;this.clearAttempts();this.armClock();}if(c==='guide'){this.guide=!this.guide;if(this.running||Mic.active)this.refreshInput();}
      if(c==='out'){S.out=S.out==='phones'?'speaker':'phones';saveS();if(this.running||Mic.active)this.refreshInput();}if(c==='speed')this.setSpeed(this.speed===1?.75:this.speed===.75?.5:1);this.opts();this.pad();this.hud();},
  backingOn(){
    const p=this.part;
    return !!(p&&p.song!==false&&(p.yt||p.r?.src==='demo'));
  },
  echoWanted(){return (this.backingOn()||!!this.guide)&&S.out!=='phones';},
  configureInput(){
    const song=this.backingOn(),speaker=this.echoWanted();
    Ear.want.backing=speaker;
    if(this.key!=='guitar'||this.listen||this.mode!=='mic'){Ear.endFilter();return;}
    if(!speaker){
      if(this.t<0||Ear.filter?.reference||!Ear.filter?.ready)Ear.configureFilter('room');
      return;
    }
    const source=song&&this.part.yt?this.part.media?.reference?.():ctx.guitarMix;
    Ear.configureFilter('speaker',source);
  },
  muteBleed(reason){
    if(this.backingOn()){this.part.song=false;this.part.media?.vol(false);}
    this.guide=false;
    this.opts();this.msg(reason+' Backing muted. Use headphones to play along.');
  },
  async prepareInput(){
    const token=this.inputToken=(this.inputToken||0)+1;
    let ok=await Mic.setEcho(this.echoWanted())||await Mic.start();
    if(token!==this.inputToken)return null;
    if(this.key==='guitar'&&this.echoWanted()&&(ok?Mic.echoReal!==true:Mic.err==='unsupported')){
      this.muteBleed('Echo control unavailable.');
      ok=await Mic.setEcho(false)||await Mic.start();
    }
    if(token!==this.inputToken)return null;
    if(ok){this.configureInput();if(this.running)this.armClock();}
    return ok;
  },
  async refreshInput(){
    if(this.mode!=='mic'||(this.running&&this.listen))return;
    this.captureGap(null);
    const ok=await this.prepareInput();
    if(ok===null)return;
    if(!ok){this.mode=this.part&&!this.challenge?'off':'tap';this.msg(micWhy());}
    this.opts();this.pad();this.hud();
  },
  /* one quiet settings button instead of a row of switches: the defaults (mic on, full speed, wait for me, no guide
     sound, speaker playback unscored) are what most people want, so they're never asked. The button shows only
     what has been changed from them */
  opts(){const R=this.optRows(),off=R.filter(r=>r.changed).map(r=>r.short||r.l);
    $('#plOpts').innerHTML=`<button class="opt opt-gear" data-c="gear" aria-label="Settings"><svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M3 6h8M15 6h2M3 14h2M9 14h8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="13" cy="6" r="2" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="7" cy="14" r="2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>${off.length?`<span>${off.join(' · ')}</span>`:''}</button>`;},
  optRows(){if(this.part&&!this.challenge)return Parts.optRows(this);const R=[],sp=Math.round(this.speed*100)+'%';
    R.push({c:'speed',l:'Speed',v:sp,changed:this.speed!==1,short:sp});
    if(this.kind!=='bols')R.push({c:'wait',l:'Wait for me',d:'The song pauses until you play the note',v:this.wait?'On':'Off',changed:!this.wait,short:'No wait'});
    if(this.kind==='tab'||this.kind==='chords')R.push({c:'input',l:'Listen with the mic',d:'Off: tap the screen instead',v:this.mode==='mic'?'On':'Off',changed:this.mode!=='mic',short:'Tap'});
    if(this.kind!=='bols')R.push({c:'guide',l:'Play the notes with me',v:this.guide?'On':'Off',changed:this.guide,short:'Guide'});
    if(this.key==='guitar'&&this.mode==='mic')R.push({c:'out',l:'Using headphones',v:S.out==='phones'?'On':'Off',changed:false});
    return R;},
  settings(){const R=this.optRows();sheet(`<span class="grab"></span><p class="eyebrow">Play-along</p><h2>Settings</h2><div class="pick">${R.map(r=>`<button class="row" data-c="${r.c}"><span class="t"><b>${r.l}</b>${r.d?`<small>${r.d}</small>`:''}</span><span class="r">${r.v}</span></button>`).join('')}</div>`);
    $('#sheet').onclick=e=>{const b=e.target.closest('[data-c]');if(b){this.optDo(b.dataset.c);setTimeout(()=>{if($('#sheet'))this.settings();},b.dataset.c==='input'||b.dataset.c==='pmic'?400:0);}else if(e.target.id==='sheet')closeSheet();};},
  /* the pad, plus the song's chords to tap and learn (chord songs) */
  pad(){const preview=this.previewReason();if(preview){
      const tip=preview==='CLOCK'?'Waiting for mic audio':'Guide on · Turn it off for a score';
      const el=$('#plPad');if(el)el.innerHTML='<div class="listen-note"><b>'+tip+'</b></div>';
      return;
    }
    this.pad0();if(this.kind==='chords'){const P=$('#plPad');if(P)P.insertAdjacentHTML('afterbegin',chordStrip(this.notes.filter(n=>n.chord).map(n=>n.chord),'Chords',true));}},
  pad0(){const P=$('#plPad');if(this.mode==='off'){P.innerHTML=`<div class="listen-note"><b>${this.part&&this.part.novideo?'Play along at the tempo':'Play along with the '+(this.part&&this.part.yt?'recording':'song')}</b><span>Turn on the mic in settings to get a score</span></div>`;return;}if(this.kind==='bols'&&this.mode!=='mic'){P.innerHTML=`<div class="drums"><button class="drum" data-l="b">Bayan<small>Left · F</small></button><button class="drum" data-l="d">Dayan<small>Right · J</small></button></div>`;
      P.querySelectorAll('.drum').forEach(d=>d.addEventListener('pointerdown',e=>{e.preventDefault();this.tap({lane:d.dataset.l});d.classList.add('hit');setTimeout(()=>d.classList.remove('hit'),110);}));return;}
    if(this.mode==='mic'){
      const input=this.key==='guitar'?'<b id="plHeard">Mic ready</b><div class="meter" aria-hidden="true"><i id="plLevel"></i></div>':'';
      P.innerHTML=`<div class="listen-note"><span>${this.kind==='bols'?'Play each bol as it reaches the line':this.kind==='chords'?'Strum each chord as it reaches the line':'Play each note on your '+(this.key==='vocals'?'voice':I[this.key].name.toLowerCase())+' as it reaches the line'}</span>${input}</div>`;return;}
    if(this.kind==='tab'||this.kind==='chords'){P.innerHTML=`<button class="tapbig" id="plTap">${this.kind==='chords'?'Tap to strum as each chord reaches the line':'Tap as each note reaches the line'}</button>`;$('#plTap').addEventListener('pointerdown',e=>{e.preventDefault();this.tap({any:true});e.currentTarget.classList.add('hit');setTimeout(()=>$('#plTap')?.classList.remove('hit'),100);});return;}
    const semis=[...new Set(this.notes.filter(n=>!n.rest).map(n=>n.semi))].sort((a,b)=>a-b);
    P.innerHTML=`<div class="swaras">${semis.map((s,i)=>{const pc=((s%12)+12)%12,oct=Math.floor(s/12);return `<button data-s="${s}"><span style="${KOMAL[pc]?'text-decoration:underline':''}">${DEVA[pc]}${oct>0?'̇':''}</span><small>${oct<0?'low':oct>0?'high':i+1}</small></button>`;}).join('')}</div>`;
    P.querySelectorAll('[data-s]').forEach(b=>b.addEventListener('pointerdown',e=>{e.preventDefault();this.tap({semi:+b.dataset.s,btn:b});}));},
  msg(m){const el=$('#plMsg');if(!el)return;el.textContent=m;el.hidden=false;chime();clearTimeout(this.mt);this.mt=setTimeout(()=>el.hidden=true,3500);},
  reset(){this.flushTime();this.beginPass(true);Ear.tabPitchMinRms=null;this.bleed=false;this.vq=[];this.runPv=null;this.runStart=null;this.clicks=[];this.calib=[];this.pulse=0;this.t=-4;this.ended=false;this.trail=[];this.pops=[];this.nextTick=-4;this.nextIdx=0;this.matchAcc=0;this.floor=[];this.elapsed=0;this.streak=0;this.best=0;this.heard=null;this.lastWaitCh=null;this._songCh=null;this.envLo=null;this.lastCh=null;this.lastP=null;
    this.notes.forEach(n=>Object.assign(n,{verdict:null,points:null,signedErrorNs:null,attackId:null,attackEpoch:null,reason:null,captureGap:false,cand:null,firstT:null,hits2:0,frames:0,good:0,judged:false,state:null,unlocked:false,byMic:false,hits:{},score:0,onsetOff:null,off:null,offs:null,cw:0,cs:0,cents:null,other:0,early:0,M3:0,m3:0,uniq:null,strSum:null,heardN:0,waitSince:null,waitHits:0,waitAcc:null,waitQueue:null,waitAttack:null,lvAtk:false}));this.hud();this.btn();if(this.part)Parts.onReset(this);},
  async start(listen=false){ac();Ear.want.pitch=this.kind!=='bols';Ear.want.voice=this.kind==='chords'?'chords':'notes';Ear.want.backing=this.echoWanted();if(this.running){this.pause();return;}if(this.ended)this.reset();this.listen=listen;
    if(!listen&&this.mode==='mic'){const ok=await this.prepareInput();if(ok===null)return;if(!ok){this.mode=this.part&&!this.challenge?'off':'tap';this.opts();this.pad();this.msg(micWhy());}else this.pad();}
    if(this.listen)Ear.endFilter();
    this.clearAttempts();this.running=true;this.lastAudio=ctx.currentTime;this.armClock();Hear.take();this.btn();if(this.part)Parts.onStart(this);},
  pause(){
    if(this.running&&this.clock)this.t=this.beatAt(ctx.currentTime);
    if(this.running&&this.guitarMic()&&!this.wait){
      const pending=typeof Practice!=='undefined'&&Practice.worker?Practice.pending:(this.guitarPending||[]).map(x=>x.n.eventId);
      for(const i of pending)if(!this.notes[i].judged)this.notes[i].reason='CANCELLED';
    }
    this.running=false;this.clearAttempts();this.clock=null;this.btn();if(this.part)Parts.onPause(this);
  },
  btn(){const b=$('#plPlay');if(!b)return;b.innerHTML=this.running&&!this.listen?IC.pause:IC.play;$('#plListen').classList.toggle('on',!!(this.running&&this.listen));
    if(!this.running||this.listen)this.micFeedback(null);},
  micFeedback(det){
    const label=$('#plHeard');if(!label)return;
    const meter=$('#plLevel');
    const level=det?Math.min(1,Math.sqrt(det.rms/.08)):0;
    meter.style.transform='scaleX('+level.toFixed(2)+')';
    let text=this.listen?'Demo':!this.running?'Mic ready':!det?'Waiting for mic audio':'Listening';
    if(this.running&&!this.listen&&det){
      const last=this.pops[this.pops.length-1];
      const hit=last?.n.state==='hit'&&now()-last.t<.7?last.n:null;
      if(hit){
        const name=hit.chord||(hit.cues||[hit]).map(c=>midiName(c.midi)).join(' + ');
        text='Matched '+name;
      }else if(this.kind==='tab'&&det.held>=3&&det.heldF){
        text='Heard '+midiName(69+12*Math.log2(det.heldF/440));
      }else if(last&&now()-last.t<.7)text=last.txt;
      if(!this.wait&&Mic.native&&!Ear.hardwareTiming)text+=' · Pitch only';
    }
    if(label.textContent!==text)label.textContent=text;
  },
  bps(){return this.bpm*this.speed/60;},
  armClock(){
    this.clock=this.running&&this.guitarMic()&&!this.wait?
      new GuitarClock(this.lastAudio,this.t,this.bpm,this.speed):null;
  },
  setSpeed(speed){
    if(this.clock&&this.running)this.clock.change(ctx.currentTime,speed);
    this.speed=speed;
  },
  songNs(t){
    if(this.clock)return GuitarClock.at(this.clock.segments,t);
    return evenRound(this.t*60e9/this.bpm)+evenRound((t-this.lastAudio)*1e9*this.speed);
  },
  /* guitar notes count once their pitch has held ~110 ms (5 steady reads): speech rarely holds that long on one pitch */
  pitchVal(det){if(!det||!det.freq)return null;if(this.kind==='tab'&&Ear.voiceOn()&&det.held<this.noteHold&&!(det.held>=2&&this.expects(69+12*Math.log2(det.freq/440))))return null;return this.kind==='tab'?69+12*Math.log2(det.freq/440):12*Math.log2(det.freq/SA[this.key]);},
  pitchError(v,n){const delta=this.kind==='tab'?v-n.midi:v-n.semi;
    return this.kind==='tab'&&(this.key==='guitar'||this.guitarMic())?delta:(((delta%12)+18)%12-6);},
  /* the note due about now: a pitch that holds two reads on it is let through early, so a soft or distant note isn't
     rated late. Speech would have to land on the very note the lesson expects and stay there, which it rarely does */
  expects(v){return this.notes.some(n=>!n.rest&&Math.abs(n.start-this.t)<=.75&&this.matches(v,n));},
  matches(v,n){return v!=null&&Math.abs(this.pitchError(v,n))<=.6;},
  current(){return this.notes.find(n=>!n.rest&&this.t>=n.start&&this.t<n.start+n.beats);},
  sound(n,v=.35){if(!n||n.rest)return;if(this.kind==='chords'){n.midis.forEach((m,i)=>guitarNote(m,v*.8,i*.024,n.beats/this.bps()));return;}if(this.kind==='tab'){for(const cue of n.cues||[n])if(Number.isFinite(cue.midi))guitarNote(cue.midi,v,0,cue.beats/this.bps());}else if(this.kind==='sargam')playSwara(this.key,n.semi,Math.min(1.4,n.beats/this.bps()*.9),v);else n.lanes.forEach(l=>l==='b'?ready()&&bayan(v*.7,86):tablaHit(n.bol.toLowerCase()==='tin'||n.bol.toLowerCase()==='dhin'?'tin':'na',v*.7));},
  chordLevel(rms,ch){
    if(rms>=Mic.gate*(this.bleed?.8:.3))return true;
    if(this.bleed||Ear.want.backing)return false;
    return Ear.vons.some(({o})=>o.quietChord&&o.vs!=='voice'&&ch.t-o.t>=.035&&ch.t-o.t<=.45);
  },
  guitarMic(){
    return this.mode==='mic'&&!this.listen&&(this.kind==='tab'||this.kind==='chords')&&
      (this.key==='guitar'||(!this.key&&Hear.profile==='guitar'));
  },
  /* Only the app's own guide sound is left unscored on the speaker: it plays the target itself. A backing song
     (YouTube or a demo) is scored with the mic gate raised above the song's measured level, as in a room with
     an accompaniment (Gorlow, Ramona & Pachet 2016: practice on a tablet speaker is the normal case). */
  speakerPreview(){return this.guitarMic()&&!!this.guide&&S.out!=='phones';},
  previewReason(){
    if(!this.guitarMic())return null;
    if(this.speakerPreview())return 'PLAYBACK';
    if(this.wait)return null;
    if(this.guide)return 'OUTPUT';
    // Android's frame counter can keep the chart aligned without a hardware
    // timestamp. Only use it while the bridge is delivering valid samples.
    if(Mic.native&&!Ear.hardwareTiming&&(typeof NATIVE==='undefined'||!NATIVE?.attached||
       NATIVE.interrupted||NATIVE.lastEnd==null))return 'CLOCK';
    return null;
  },
  // Keep the score ledger separate from the microphone stream. A reconnect
  // expires pending audio only. A replay opens a new ledger for this pass.
  beginPass(newRun=false){
    if(newRun||!this.runId){this.runId=(this.runId||0)+1;this.passId=0;}
    if(newRun&&(this.kind==='chords'||this.kind==='tab')){
      this.notes=guitarEvents(this.notes,this.kind,this.bpm);
      this.hasPoly=this.notes.some(n=>n.plans?.[0]?.notes.length>1);
    }
    this.clock=null;
    this.passId++;
    this.noGrade=null;this.credits=new Map();
    this.notes.forEach((n,i)=>{n.eventId=i;});
    this.clearAttempts();
  },
  clearAttempts(){
    if(typeof Practice!=='undefined')Practice.stop();
    Ear.resetAttacks();
    this.guitarPending=[];
    this.deadlines=null;
    this.guitarViews=[];
    this.waitTarget=null;
    this.lastPreview=undefined;
  },
  tolerance(n){
    const level=this.part?.a?.level||this.song?.lvl;
    return Number.isFinite(n.toleranceMs)&&n.toleranceMs>=0?n.toleranceMs/1000:
      level==='Advanced'||level===3?.15:level==='Intermediate'||level===2?.2:.3;
  },
  // A proposal owns its target even when its pitch decision is delayed.
  // Pick the nearest cell before checking eligibility so a completed note
  // cannot donate a late second reading to the next target.
  owner(a,waiting){
    // The proposal time is the start of a short analysis block. Include
    // the block straddling the instant that WAIT opened the target.
    if(this.wait)return waiting&&a.t+256/44100>waiting.waitSince?waiting:null;
    const song=this.songNs(a.t);
    let best=null,dist=Infinity;
    for(const n of this.notes){
      if(n.rest)continue;
      const d=Math.abs(song-evenRound(n.start*60e9/this.bpm));
      if(d<dist){best=n;dist=d;}
    }
    if(!best||best.judged||dist>evenRound(this.tolerance(best)*1e9))return null;
    a.errorNs=song-evenRound(best.start*60e9/this.bpm);
    a.off=a.errorNs/1e9;
    return best;
  },
  // Use distinct analysis reads, never animation frames, as evidence.
  // Restrict each attempt to the audio after its own attack.
  guitarEvidence(a,n){
    const end=Math.min(a.t+.45,a.until);
    let hits=0;
    if(this.kind==='tab'&&n.plans?.[0]?.notes.length===1){
      // A confirmed string change owns this pluck. A later reading of
      // the previous string's tail cannot score it a second time.
      if(a.changeHz&&!this.matches(69+12*Math.log2(a.changeHz/440),n))return false;
      let prior=null;
      for(const p of Ear.pitchHistory){
        if(!p||p.t<a.t+.018||p.t>=end||p.t+.021>=a.until)continue;
        const m=p.f?69+12*Math.log2(p.f/440):null;
        if(!this.matches(m,n)||p.clar<.85||Ear.inGlide(p.t)){prior=null;continue;}
        if(prior&&p.t>prior.t&&p.t-prior.t<.06&&Math.abs(m-prior.m)<=.20){
          n.cs=100*((prior.m+m)/2-n.midi);n.cw=1;
          return true;
        }
        prior={t:p.t,m};
      }
      return Ear.attacks.live?.overlap(a,n.midi,this.guitarViews)??false;
    }
    if(this.kind==='tab')return !Ear.inGlide(a.t+.08);
    const acc={};
    let last=-Infinity;
    for(const v of this.guitarViews){
      const ch=v.chroma;
      if(!ch||ch.t<a.t+.035||ch.t>=end||ch.t+.047>=a.until)continue;
      if(Ear.voiceAt(ch.t)!=='clear'||!this.chordLevel(v.rms,ch)||
          !guitarFrameOK(ch,n.verdict,acc)){
        if(!n.verdict.symbol)hits=0;
        continue;
      }
      if(n.verdict.symbol&&ch.t-last>=.055)hits=0;
      last=ch.t;
      if(++hits>=2){
        this.chordHeard=n.verdict.recognition?.heard??chordFit(ch.c,n.target||n.snd||n.chord).best;
        this.noteMissing(ch,n);return true;
      }
    }
    return false;
  },
  noCredit(n,reason){
    const text={CLIPPED:'Mic overloaded. Play softer or move back.',INVALID:'Invalid mic audio',
      TARGET:'Check the tab, tuning and capo.',SOLVER:'Unclear notes. Play again.',
      UNCLEAR:'Unclear notes. Play again.',AMBIGUOUS:'More than one shape fits. Play again.',
      OVERLAP:'Notes too close. Try a slower speed.',CANCELLED:'Paused during this note',GAP:'Mic gap',CLOCK:'Mic timing unavailable. Try Wait for me.',
      OUTPUT:'Playback timing unavailable. Use a silent lesson for timed scoring.',PLAYBACK:'Speaker playback is unscored.'}[reason];
    n.reason=reason;this.noGrade=text;
    if(this.wait&&reason!=='PLAYBACK'&&reason!=='TARGET'){
      this.pops.push({txt:text,t:now(),n});return;
    }
    n.captureGap=true;this.skipGap(n,text);
  },
  guitarTick(waiting){
    const stream=Ear.attacks;
    if(!stream)return;
    if(this.kind==='chords'||stream.live){
      const frames=Hear.take();
      this.guitarViews.push(...frames);
      if(this.guitarViews.length>64)this.guitarViews.splice(0,this.guitarViews.length-64);
    }
    if(waiting&&this.waitTarget!==waiting){
      waiting.waitSince=this.lastAudio+(waiting.start-this.t)/this.bps();this.waitTarget=waiting;
    }
    const pending=this.guitarPending;
    for(const a of stream.list){
      if(a.claimed)continue;
      // Audio can reach the worker before the UI opens a WAIT target.
      // Keep attacks in the bounded list until owner can check waitSince.
      if(this.wait&&!waiting)continue;
      a.claimed=true;
      const n=this.owner(a,waiting);
      if(!n||!n.plans?.length||n.captureGap||n.judged||this.credits.has(n.eventId))continue;
      if(pending.length>=8){this.noCredit(n,'GAP');continue;}
      if(n.plans[0].mode==='SYMBOL'){
        const next=this.notes[n.eventId+1];
        const spacing=next?(next.start-n.start)/this.bps():Infinity;
        a.sweep=Math.min(.35,spacing/2);
      }
      pending.push({a,n,pass:this.credits});
    }
    const blocked=new Set();
    this.guitarPending=pending.filter(({a,n,pass})=>{
      if(pass!==this.credits||pass.has(n.eventId)||a.epoch!==stream.epoch||n.judged||n.captureGap||(this.wait&&waiting!==n))return false;
      if(blocked.has(n))return true;
      const hold=()=>{blocked.add(n);return true;};
      const age=(stream.total-a.start)/stream.rate;
      const q=a.overlap?'OVERLAP':a.quality||stream.quality(a.start);
      if(q==='PENDING')return hold();
      a.quality=q;
      if(q!=='OK'){
        // An unscorable noise transient must not use up a later clean
        // attack still inside the same timing window.
        if(this.wait)this.noCredit(n,q);
        else n.reason=q;
        return false;
      }
      if(this.kind==='chords'||n.plans?.[0]?.notes.length>1){
        const evidence=stream.evidence(a);
        if(!evidence&&age<.75)return hold();
        if(!a.verdict){
          if(a.baseVerdict==null)a.baseVerdict=guitarDecision(evidence,n.plans);
          const base=a.baseVerdict;
          a.verdict=stream.live?stream.live.review(a,base,n.plans,this.kind,this.guitarViews,age):base;
          if(!a.verdict)return hold();
        }
        const verdict=a.verdict;
// A sub-floor fluctuation during silence is not a played attempt.
        if(verdict.reason==='UNCLEAR'&&a.rms<.0006)return false;
        n.verdict=verdict;
        if(verdict.status==='UNSCORABLE'){
          if(this.wait)this.noCredit(n,verdict.reason);
          else n.reason=verdict.reason;
          return false;
        }
        n.reason=null;
        if(verdict.status==='RETRY'){
          if(this.wait)this.pops.push({txt:guitarHint(verdict),t:now(),n});
          else this.missMic(n);
          return false;
        }
      }
      if(this.guitarEvidence(a,n)){
        // Arrival timestamps can associate a pluck with a cue but are too
        // imprecise to judge early/late. Grade pitch coverage alone.
        const pitchOnly=this.wait||Mic.native&&!Ear.hardwareTiming;
        n.onsetOff=pitchOnly?null:a.off;n.byMic=pitchOnly;n.reason=null;
        n.attackId=a.id;n.attackEpoch=a.epoch;
        n.signedErrorNs=pitchOnly?null:a.errorNs;
        n.points=guitarPoints(n.verdict,n.signedErrorNs,evenRound(this.tolerance(n)*1e9),pitchOnly);
        pass.set(n.eventId,{runId:this.runId,passId:this.passId,eventId:n.eventId,
          epoch:a.epoch,attackId:a.id,onset:a.t,offset:n.onsetOff,signedErrorNs:n.signedErrorNs,points:n.points});
        this.hitMic(n,n.onsetOff);
        return false;
      }
      if(age<.55&&a.until===Infinity)return hold();
      if(!this.wait){n.reason=null;this.missMic(n);}
      else this.pops.push({txt:this.kind==='chords'?'Strum again':'Try again',t:now(),n});
      return false;
    });
  },
  expireGuitar(end){
    if(this.wait)return;
    // end is the microphone watermark. Allow the two-block rise, filter
    // delay and onset lookback before closing a healthy empty window.
    const through=this.songNs(end-.12);
    if(!this.deadlines){
      this.deadlines=this.notes.filter(n=>!n.rest&&!n.judged).map(n=>({
        n,end:evenRound(n.start*60e9/this.bpm)+evenRound(this.tolerance(n)*1e9)
      })).sort((a,b)=>b.end-a.end);
    }
    while(this.deadlines.length&&this.deadlines[this.deadlines.length-1].end<through){
      const {n}=this.deadlines[this.deadlines.length-1];
      if(!n.judged&&this.guitarPending.some(p=>p.n===n))break;
      this.deadlines.pop();
      if(!n.judged)this.missMic(n);
    }
  },
  /* per string: how strongly its own note sounds while the chord rings (only strings whose note name is unique in the shape) */
  noteMissing(ch,n){const sh=CHORD_SHAPES[n.chord];if(!sh||!ch||!ch.act)return;const OPEN=[40,45,50,55,59,64],ms=n.stringMidis||sh.map((f,i)=>f<0?null:OPEN[i]+f+(n.capo||0));
    if(!n.uniq){n.uniq=ms.map((m,i)=>m!=null&&ms.filter(x=>x===m).length===1);n.strSum=[0,0,0,0,0,0];n.heardN=0;}
    n.heardN++;ms.forEach((m,i)=>{if(!n.uniq[i])return;const k=m-ch.m0;n.strSum[i]+=k>=0&&k<ch.act.length?ch.act[k]:0;});},
  /* the string most often silent in a chord, e.g. {chord:'C',string:'G'} */
  mutedString(tot){const cnt={};for(const n of tot){if(!n.heardN||n.heardN<4||!n.uniq)continue;n.uniq.forEach((u,i)=>{if(!u)return;const avg=n.strSum[i]/n.heardN;if(avg<MUTED_MAX){const k=n.chord+'|'+i;cnt[k]=(cnt[k]||0)+1;}});}
    let best=null,bc=0;for(const k in cnt)if(cnt[k]>bc){bc=cnt[k];best=k;}if(!best||bc<2)return null;const[ch,si]=best.split('|'),NAMES=['low E','A','D','G','B','high E'];
    return{chord:ch,string:NAMES[+si],num:6-si,count:bc};},
  excludeGap(from,to){
    if(!this.running||this.listen||this.wait||this.mode!=='mic'||from==null)return;
    const bps=this.bps(),a=this.beatAt(from),b=this.beatAt(to+.09);
    for(const n of this.notes){
      if(n.rest||n.judged)continue;
      const late=this.guitarMic()?this.tolerance(n)*this.bpm/60:this.lateWin(n)*bps;
      if(n.start-(this.guitarMic()?late:0)<=b&&n.start+late>=a){n.captureGap=true;n.reason='GAP';}
    }
  },
  captureGap(from){
    if(!this.running||this.mode!=='mic'||this.listen)return;
    if(!this.wait)for(const {n} of this.guitarPending||[]){
      if(!n.judged){n.captureGap=true;n.reason='GAP';}
    }
    if(typeof Practice!=='undefined')from=Practice.gapStart(from);
    this.excludeGap(from,ctx.currentTime);this.clearAttempts();
    this.vq=[];this.runPv=this.runStart=this.lastWaitCh=this.lastP=this.lastCh=this.envLo=this.heard=null;
    this.matchAcc=0;this.calib=[];this.clicks=[];
    for(const n of this.notes)if(!n.rest&&!n.judged)Object.assign(n,{
      cand:null,firstT:null,hits2:0,frames:0,good:0,hits:{},onsetOff:null,cw:0,cs:0,other:0,early:0,
      M3:0,m3:0,uniq:null,strSum:null,heardN:0,waitSince:null,waitHits:0,waitAcc:null,
      waitQueue:null,waitAttack:null,lvAtk:false
    });
  },
  beatAt(T){return this.clock?this.songNs(T)*this.bpm/60e9:this.t+(T-this.lastAudio)*this.bps();},
  frame(t){if(!this.running)return;const now_=ctx.currentTime,delta=Math.max(0,now_-this.lastAudio);
    const dt=Math.min(.1,delta),bps=this.bps(),mic=this.mode==='mic'&&!this.listen;
    const det=mic?Mic.read():null,pv=this.kind==='chords'?null:this.pitchVal(det);if(det&&this.t<0&&det.rms!=null&&!this.clicks.some(c=>now_-c>-.02&&now_-c<.18))this.floor.push(det.rms);this.heard=pv;
    const guitar=this.guitarMic(),preview=guitar&&this.previewReason();
    const remote=guitar&&typeof Practice!=='undefined'&&Practice.worker;
    if(preview&&remote)Practice.stop();
    if(guitar&&this.lastPreview!==preview){
      this.lastPreview=preview;
      if(typeof document!=='undefined')this.pad();
    }
    if(guitar&&!preview)this.micFeedback(det);
    if(remote&&!preview&&Practice.warming){this.lastAudio=now_;return;}
    let adv=true;this.waitFor=null;
    if(guitar&&!preview){
      for(const n of this.notes)if(!n.rest&&!n.judged&&n.plans?.length===0&&this.t>=n.start)this.noCredit(n,'TARGET');
      const target=this.wait&&this.t>=0?this.notes.find(n=>!n.rest&&!n.unlocked&&this.t>=n.start):null;
      if(this.wait&&target!==this.waitTarget){
        if(target){
          // WAIT stops at the visible line. A pluck made there is stamped
          // in audible time, behind the render head by the output latency.
          const lag=Ear.hardwareTiming?this.outLag():Math.min(this.outLag(),Ear.lat);
          target.waitSince=this.lastAudio+(target.start-this.t)/bps-lag;
        }
        this.waitTarget=target;
      }
      if(!remote){
        this.guitarTick(target);
        if(Ear.attacks)this.expireGuitar(Ear.attacks.end-Ear.lat);
      }
    }
    if(!preview&&this.wait&&!this.listen&&this.kind!=='bols'&&this.mode!=='off'&&this.t>=0){const pend=this.notes.find(n=>!n.rest&&!n.unlocked&&this.t>=n.start);
      if(pend){if(this.mode==='mic'&&!guitar){
          if(this.matches(pv,pend)){this.matchAcc+=dt;if(this.matchAcc>.08){pend.unlocked=true;pend.byMic=true;this.matchAcc=0;if(!pend.judged)this.hitMic(pend,0);}}else this.matchAcc=Math.max(0,this.matchAcc-dt*.4);
        }if(!pend.unlocked){adv=false;this.t=pend.start;this.waitFor=pend;}}}
    const prev=this.t;this.lastAudio=now_;if(this.part&&this.part.yt){this.t=Parts.ytBeat(this);
      /* the video reports its position about four times a second and Parts.ytBeat smooths it. Keep the
         attack clock within 15 ms of it: a phase step, never a restart, so pending attacks keep their times */
      if(this.clock&&Math.abs(GuitarClock.at(this.clock.segments,now_)*this.bpm/60e9-this.t)*60/this.bpm>.015)this.clock.rebase(now_,this.t,this.bpm);}
    else if(adv&&this.clock)this.t=this.beatAt(now_);else if(adv)this.t+=(mic&&(Mic.native||guitar)&&!this.wait?delta:dt)*bps;if(this.part)Parts.tick(this,prev);if(this.t>=0&&!this.listen)this.elapsed+=dt;
    while(this.nextTick<0&&this.t>=this.nextTick){click(now_,this.nextTick===-4);this.clicks.push(now_);this.nextTick++;}
    if(prev<0&&this.t>=0){this.bleed=false;
      if(this.backingOn()&&this.echoWanted()&&this.mode==='mic'){
        /* the recording plays through the speaker during the lead-in: set the gate above it, and keep the
           count-in calibration away from the recording's own beats */
        const F=[...this.floor].sort((a,b)=>a-b),med=F.length?F[F.length>>1]:0;Mic.gate=clamp(med*2.5,.006,.06);this.bleed=med>.006;
        if(this.bleed&&this.key==='guitar'&&!preview)this.msg('The song is reaching the mic, so play a little louder than it. Headphones work best.');
        }
      else{if(this.floor.length>=5){const levels=[...this.floor].sort((a,b)=>a-b);
        Mic.gate=clamp(levels[Math.floor(levels.length*.1)]*3,.004,.02);
        if(this.key==='guitar'&&this.kind==='tab'&&mic&&!this.echoWanted()){
          // Quiet tab notes can be periodic below the attack gate. Use the count-in background
          // and limit the extra sensitivity to 12 dB below the normal minimum pitch level.
          const floorQuantile=Ear.filter?.filtered ? .1 : .5;
          Ear.tabPitchMinRms=Math.max(.0006,levels[Math.floor(levels.length*floorQuantile)]*1.8);
        }}else Mic.gate=.008;this.calibrate();}}
    while(this.nextIdx<this.notes.length&&this.t>=this.notes[this.nextIdx].start){const n=this.notes[this.nextIdx];if(this.listen||this.guide)this.sound(n,this.listen?.4:.22);this.nextIdx++;}
    /* onsets: latency calibration during the count-in, timing per note afterwards, strokes for tabla */
    if(det&&det.onsets)for(const o of det.onsets){if(this.beatAt(o.t)<-.4){if(o.quietChord)continue;const c=this.clicks.find(c=>o.raw-c>.008&&o.raw-c<.4);if(c!=null)this.calib.push(o.raw-c);continue;}
      if(this.kind!=='bols'&&o.flat!=null&&o.flat>(FLAT_MAX[this.kind]||.15))continue;this.pulse=now();
      if(this.kind==='bols'){const sh=o.lo/(o.lo+o.hi+1e-12),lanes=sh>.55?['b']:sh<.2?['d']:['b','d'];lanes.forEach(l=>this.tap({lane:l,t:o.t,silent:true}));continue;}
      if(guitar)continue;
      const bt=adv?this.beatAt(o.t):this.t;let best=null,bd=this.kind==='chords'?.4:.3;for(const n of this.notes){if(n.rest||n.judged)continue;const d=Math.abs(bt-n.start)/bps;if(d<bd){bd=d;best=n;}}
      if(best&&(best.onsetOff==null||bd<Math.abs(best.onsetOff)))best.onsetOff=adv?(bt-best.start)/bps:0;}
    const cur=this.current();
    if(mic&&!guitar&&this.kind!=='bols'&&adv)this.listenTick(det,pv,dt,bps);
    this.notes.forEach(n=>{if(n.rest||n.judged)return;
      if(guitar){
        if(preview){if(this.t>=n.start)this.noCredit(n,preview);return;}
        if(n.captureGap&&this.wait){n.captureGap=false;n.reason=null;}
        if(n.captureGap&&!this.wait&&this.t>=n.start)this.noCredit(n,n.reason||'GAP');
        return;
      }
      if(this.listen||this.mode==='off'){if(this.t>=n.start+n.beats){n.judged=true;n.state='demo';}return;}
      if(this.mode==='mic'&&this.kind!=='bols'){if(this.waitFor!==n&&(this.t-n.start)/bps>this.lateWin(n)+.12&&!(this.vq&&this.vq.some(it=>(it.b-n.start)/bps<=this.lateWin(n))))this.missMic(n);}
      else if((this.t-n.start)/bps>.26&&!(this.waitFor===n)){if(mic&&n.captureGap){this.skipGap(n);return;}n.judged=true;n.state='miss';n.score=0;this.combo(false);this.pops.push({txt:'Miss',t:now(),n});}});
    if(mic){this.trail.push({t:this.t,v:pv});if(this.trail.length>300)this.trail.shift();}
    {const f=clamp(this.t/this.total,0,1),pb=$('#plProg');if(pb.parentNode.classList.contains('seek'))pb.style.width=f*100+'%';else pb.style.transform=`translateX(${(f-1)*100}%)`;}
    if(this.challenge){Parts.chHud(this);if(Parts.chTick(this))return;}
    if(guitar&&!preview&&!this.wait&&this.t>=this.total+.6){
      for(const n of this.notes){
        if(n.rest||n.judged)continue;
        // Only a lost stream can force a timeout. Never convert a missing
        // tail into a miss just because the last cue was short.
        if((this.t-n.start)*60/this.bpm<=this.tolerance(n)+1.5*this.speed)return;
        this.noCredit(n,'GAP');
      }
    }
    if(this.t>=this.total+.6){if(!this.listen&&this.part&&Parts.loop(this))return;if(!this.listen&&this.challenge&&Parts.chLoop(this))return;this.finish();}},
  /* ---------- listening, Guitar Hero style ----------
     A note is open from 0.16 s before it reaches the line to a short time after. The moment the microphone
     confirms the right chord (two engine frames, about 46 ms) or the right note inside that window, the note
     is scored and the rating appears on the line. Timing comes from the detected attack when there is one.
     If the window closes without it, the note is a miss right away rather than when the note ends.   */
  /* loose: the chart's timing against the recording is only a first guess (nobody has checked it in Sync), so any strum
     while that chord is due counts, and the rating says you got the chord rather than judging timing we can't trust */
  loose(){const P=this.part;return!!(P&&P.yt&&P.a&&typeof isChecked==='function'&&!isChecked(P.a)&&this.kind==='chords');},
  /* how far from the line a note still counts, in seconds. A strummed chord rings, and players new to a song
     strum a little early or late, so chords get a wide window (up to 0.55 s late, 0.32 s early); single notes stay tighter */
  lateWin(n){const d=n.beats/this.bps();return this.loose()?Math.max(.45,d*.95):this.kind==='chords'?clamp(d*.9,.3,.55):Math.min(.3,Math.max(.14,d*.9));},
  earlyWin(){return this.loose()?-.6:this.kind==='chords'?-.32:-.2;},
  windowNote(b,bps){let best=null,bd=1e9;const early=this.earlyWin();for(const n of this.notes){if(n.rest||n.judged)continue;const d=(b-n.start)/bps;if(d<early||d>this.lateWin(n))continue;if(Math.abs(d)<bd){bd=Math.abs(d);best=n;}}return best;},
  /* within this song, the target is the closest of the song's own chords and clearly close to it */
  songFit(c,n){const want=n.snd||n.chord,P=chordParse(want);if(!P)return false;const sim=cosSim(c,chordTemplate(P));if(sim<.75)return false;
    if(!this._songCh)this._songCh=[...new Set(this.notes.filter(x=>x.chord).map(x=>x.snd||x.chord))].map(nm=>[nm,chordTemplate(chordParse(nm)||P)]);
    for(const[nm,t]of this._songCh)if(nm!==want&&cosSim(c,t)>sim)return false;let all=-1,best=null;for(const v of CHORD_VOCAB){const x=cosSim(c,v.tpl)-(v.pcs.length>3?.02:0);if(x>all){all=x;best=v.name;}}return sim>=all-.08&&this.shares(best,want)>=2;},
  /* notes two chords have in common (C and Am share two; Am and Em only one) */
  shares(a,b){const A=a&&chordParse(a),B=b&&chordParse(b);return A&&B?A.pcs.filter(p=>B.pcs.includes(p)).length:0;},
  ringsOver(c,n){const i=this.notes.indexOf(n);let p=null;for(let k=i-1;k>=0;k--)if(!this.notes[k].rest){p=this.notes[k];break;}
    const a=p&&(p.snd||p.chord),b=n.snd||n.chord;if(!a||!b||a===b)return false;const A=chordParse(a),B=chordParse(b);if(!A||!B)return false;
    /* sharing two notes, the ringing chord plus any one new note already spells this one */
    return this.shares(a,b)>=2||cosSim(c,chordTemplate(B))-cosSim(c,chordTemplate(A))<.1;},
  repeatOf(n){const i=this.notes.indexOf(n);let p=null;for(let k=i-1;k>=0;k--)if(!this.notes[k].rest){p=this.notes[k];break;}if(!p||p.start+p.beats<n.start-.01)return false;
    return this.kind==='chords'?p.chord===n.chord:this.kind==='tab'?p.midi===n.midi:p.semi===n.semi;},
  listenTick(det,pv,dt,bps){const items=[],tw=(Ear.pitch&&Ear.pitch.t)||0;
    if(this.kind==='chords'&&Hear.ok){for(const v of Hear.take()){if(!v.chroma||!v.max||!this.chordLevel(v.rms,v.chroma))continue;items.push({b:this.beatAt(v.chroma.t),tw:v.chroma.t,dt:1024/44100,ch:v.chroma,fresh:true,lv:v.rms});}}
    else if(det){const p=Ear.pitch,fresh=this.kind==='chords'?det.chroma!==this.lastCh:p!==this.lastP;this.lastP=p;this.lastCh=det.chroma;
      items.push({b:this.kind==='chords'?this.t:(p&&p.t!=null?this.beatAt(p.t):this.t),tw:p&&p.t!=null?p.t:tw,dt,ch:det.chroma,pv,rms:det.rms,fresh});}
    /* talking or singing near the mic is not playing: voice is dropped, and readings right after an attack wait (≤0.45 s)
       until the attack is known to be a pluck. The note is only judged once, so it never shows wrong and then right. */
    const q=this.vq||(this.vq=[]),T=now();for(const it of items){if(Ear.voiceAt(it.tw)==='voice')continue;it.at=T;q.push(it);}
    /* with the song itself coming through the speaker into the mic, the wait can't tell a voice from the recording: don't wait */
    while(q.length){const it=q[0],vs=Ear.voiceAt(it.tw);if(vs==='pending'&&!this.bleed&&T-it.at<1)break;q.shift();if(vs!=='voice')this.scoreItem(it,bps);}},
  scoreItem(it,bps){
    /* a second attack signal for chords: the level jumping back up (1.6× over its fall since the last jump). A chord
       left ringing only falls, while a new strum lifts it even when the onset picker misses it (it found 42 of 64
       repeated strums in the sync test). Like an onset, the jump belongs to the nearest unjudged chord */
    if(this.kind==='chords'&&it.lv!=null){if(this.envLo==null||it.lv<this.envLo)this.envLo=it.lv;else if(it.lv>this.envLo*1.6){this.envLo=it.lv;
      let best=null,bd=.4;for(const n of this.notes){if(n.rest||n.judged)continue;const d=Math.abs(it.b-n.start)/bps;if(d<bd){bd=d;best=n;}}if(best)best.lvAtk=true;}}
    /* when the heard pitch last changed: the start of the current run of one pitch */
    if(this.kind!=='chords'){const v=it.pv;if(v==null||this.runPv==null||Math.abs(v-this.runPv)>.6){this.runPv=v;this.runStart=v==null?null:it.b;}}
    {const n=this.windowNote(it.b,bps);if(!n)return;
      if(this.key==='guitar'&&Ear.want.backing&&n.onsetOff==null)return;
      /* before the line, only an attack of its own opens a note: the previous note ringing on must not score it */
      if(n.onsetOff==null&&(it.b-n.start)/bps<-.05)return;n.frames+=it.dt;let good,loud;
      if(this.kind==='chords'){if(!it.ch||(it.rms!=null&&it.rms<Mic.gate*.6)||(this.repeatOf(n)&&n.onsetOff==null&&!n.lvAtk&&!this.bleed))return;
        /* the first instants of a strum still carry the last chord on the open strings (G ringing + Am's E reads as Em):
           right after the attack a reading only counts if it is clearly nearer this chord than the one before, and the two don't share two notes */
        if(n.onsetOff!=null&&(it.b-n.start)/bps<n.onsetOff+.035&&this.ringsOver(it.ch.c,n))return;const fit=chordFit(it.ch.c,n.target||n.snd||n.chord);this.chordHeard=fit.best;good=chordFrameOK(it.ch,n,n,it.dt,it.rms!=null?it.rms*it.rms:null);
          if(good)this.noteMissing(it.ch,n);
          else if(it.fresh){n.hits2=0;n.firstT=null;}
          loud=true;}
      else{good=this.matches(it.pv,n);loud=it.pv!=null||(it.rms!=null&&it.rms>Mic.gate*1.5);
        /* a pitch that was already ringing before this note began (the last note carrying on) is not this note */
        if(good&&n.onsetOff==null&&this.runStart!=null&&(this.runStart-n.start)/bps<-.05)good=false;if(good){const c=this.pitchError(it.pv,n)*100;n.cw+=it.dt;n.cs+=c*it.dt;}}
      if(good){n.good+=it.dt;if(it.fresh)n.hits2=(n.hits2||0)+1;if(n.firstT==null)n.firstT=it.b;
        /* a repeated chord or note keeps ringing from the one before, so it needs its own attack to score early */
        if(this.repeatOf(n)&&n.onsetOff==null&&!n.lvAtk)return;
        /* two fresh readings agree, or (single notes) one reading right after a detected attack: score it now.
           Chords always need two: at the attack the last chord still rings into the new one (G ringing + Am's E reads as Em) */
        if(n.hits2>=2||(n.hits2>=1&&n.onsetOff!=null&&this.kind!=='chords'))this.hitMic(n,n.onsetOff!=null?n.onsetOff:clamp((n.firstT-n.start)/bps,this.kind==='chords'?-.32:-.16,this.kind==='chords'?.55:.3));}
      else if(loud)n.other+=it.dt;}},
  hitMic(n,off){if(n.judged)return;n.judged=true;n.unlocked=true;n.state='hit';const a=off==null?.08:Math.abs(off);n.off=off;n.cents=n.cw>.03?n.cs/n.cw:null;
    let txt;
    if(n.points!=null){
      n.score=n.points/100;
      txt=n.points===100?'Perfect':n.byMic?'Got it':a<.06?'Good':off<0?'A bit early':'A bit late';
    }else{
      const k=this.kind==='chords'?1.7:1;
      n.score=n.byMic?Math.max(.85,a<=.06?1:.85):a<=.06*k?1:a<=.12*k?.95:a<=.2*k?.85:.75;
      txt=a<=.06*k||n.byMic?'Perfect':a<=.12*k?'Good':off<0?'A bit early':'A bit late';
      if(off==null)txt='Good';
      if(this.loose()){n.score=1;txt='Got it';}
    }
    if(this.kind!=='chords'&&n.cents!=null&&Math.abs(n.cents)>22)txt=n.cents>0?'Sharp':'Flat';
    if(n.cues)for(const cue of n.cues)cue.state='hit';
    this.combo(true);this.pops.push({txt,t:now(),n});this.flash=now();buzz(6);},
  /* the window closed without a confirmed hit: be fair, not harsh */
  skipGap(n,txt='Mic gap'){n.judged=true;n.unlocked=true;n.state='demo';n.score=0;
    if(!['PLAYBACK','CLOCK','OUTPUT'].includes(n.reason))this.pops.push({txt,t:now(),n});
    if(typeof $==='function')this.hud();},
  missMic(n){if(n.judged)return;if(n.captureGap){this.skipGap(n);return;}
    if(this.guitarMic()){
      if(n.reason){this.noCredit(n,n.reason);return;}
      n.judged=true;n.state='miss';n.score=0;this.combo(false);
      this.pops.push({txt:guitarHint(n.verdict),t:now(),n});return;
    }
    /* a repeated chord needs a fresh strum attack, so a chord left ringing can't score twice. With the song on the
       speaker the attack gate rises with it and misses most repeat strums (sync test: 100% → 45%), so there the
       chord's own readings decide, as before v31 */
    if((this.kind!=='chords'||(this.bleed&&n.hits2>=2))&&this.repeatOf(n)&&n.good>=.09&&n.good>n.other){this.hitMic(n,n.onsetOff!=null?n.onsetOff:null);return;}
    n.judged=true;
    if(this.kind!=='chords'&&n.good>=.045&&!(this.bleed&&n.onsetOff==null)){n.state='almost';n.score=.6;this.combo(true);this.pops.push({txt:'Almost',t:now(),n});return;}
    n.state='miss';n.score=0;this.combo(false);this.pops.push({txt:n.other>.06?(this.kind==='chords'?'Not quite':'Not quite'):'Missed',t:now(),n});},
  calibrate(){if(Ear.hardwareTiming)return;const c=this.calib.slice().sort((a,b)=>a-b);if(c.length<3)return;const med=c[c.length>>1],near=c.filter(v=>Math.abs(v-med)<.03);if(near.length<3||med<.005||med>.35)return;
    Ear.lat=med;try{localStorage.setItem('fretopia.lat',med.toFixed(3));}catch(e){}},
  /* what to work on: timing tendency, pitch tendency, one tip */
  feedback(tot,stars){const offs=tot.filter(n=>n.state==='hit'&&n.off!=null).map(n=>n.off),cents=tot.filter(n=>n.state==='hit'&&n.cents!=null).map(n=>n.cents),avg=a=>a.reduce((x,y)=>x+y,0)/a.length,rows=[],tips=[];
    const wrong=tot.filter(n=>n.state==='miss'&&n.other>.2).length,chordy=this.kind==='chords';
    if(wrong>=Math.max(2,tot.length*.25))tips.push(chordy?'Several chords sounded different from the target. Check each shape before you strum.':'Many notes were a different pitch. Try 75% speed with Wait for me on.');
    if(chordy){const m=this.mutedString(tot);rows.push(['Chords',m?'Possible muted string':'String detail unavailable',m?`${m.string} string in ${m.chord}`:'Individual strings not verified']);if(m)tips.push(`Check the ${m.string} string in ${m.chord}; its note was quieter in several strums.`);}
    if(offs.length>=3){const on=offs.filter(o=>Math.abs(o)<=.06).length,ea=offs.filter(o=>o<-.06).length,la=offs.filter(o=>o>.06).length,m=avg(offs)*1000;
      rows.push(['Timing',Math.abs(m)<=60?'Steady':m<0?'Rushing':'Dragging',`On time ${on} · Early ${ea} · Late ${la}`]);
      if(Math.abs(m)>60)tips.push(m<0?`You were about ${Math.round(-m)} ms early on average. Wait for each note to reach the line.`:`You were about ${Math.round(m)} ms late on average. Start each note as it touches the line.`);}
    if(cents.length>=3&&!chordy){const c=avg(cents),r=Math.round(Math.abs(c));rows.push(['Pitch',r<=10?'In tune':c>0?`${r}¢ sharp`:`${r}¢ flat`,`Average over ${cents.length} notes`]);
      if(r>15)tips.push(this.key==='guitar'?'Your guitar sounds out of tune. Tune it, then try again.':`You were ${r}¢ ${c>0?'sharp':'flat'} on average. Match Sa before you start.`);}
    const tip=tips[0]||(stars<2?'Try 75% speed with Wait for me on.':'Ready for the next one?');
    return (rows.length?`<div class="fb">${rows.map(r=>`<div><small>${r[0]}</small><b>${r[1]}</b><span>${r[2]}</span></div>`).join('')}</div>`:'')+`<p class="tipline">${tip}</p>`;},
  combo(ok){this.streak=ok?this.streak+1:0;this.best=Math.max(this.best,this.streak);this.hud();},
  tap(inp){if(this.running&&this.guitarMic())return;const bps=this.bps();
    if(!this.running||this.listen){if(inp.silent)return;if(this.kind==='sargam'&&inp.semi!=null)playSwara(this.key,inp.semi,.4,.4);else if(this.kind==='bols')inp.lane==='b'?ready()&&bayan(.5,86):tablaHit('na',.5);else{const n=this.notes.find(x=>!x.rest&&x.start>=this.t)||this.notes.find(x=>!x.rest);this.sound(n,.35);}return;}
    const tn=this.beatAt(inp.t!=null?inp.t:ctx.currentTime);let best=null,bd=1e9;
    for(const n of this.notes){if(n.rest||n.judged)continue;if(this.kind==='bols'&&inp.lane&&!n.lanes.includes(inp.lane))continue;const d=Math.abs(tn-n.start)/bps;if((d<=.26||this.waitFor===n)&&d<bd){bd=d;best=n;}}
    if(this.kind==='sargam'){playSwara(this.key,inp.semi,.45,.42);if(!best)return;if(((best.semi-inp.semi)%12+12)%12!==0){inp.btn&&(inp.btn.classList.add('bad'),setTimeout(()=>inp.btn.classList.remove('bad'),200));return;}inp.btn&&(inp.btn.classList.add('hit'),setTimeout(()=>inp.btn.classList.remove('hit'),200));}
    else if(this.kind==='tab'||this.kind==='chords'){this.sound(best||this.notes.find(x=>!x.rest&&x.start>=tn)||this.notes.find(x=>!x.rest),.42);if(!best)return;}
    else{if(!inp.silent)inp.lane==='b'?ready()&&bayan(.55,86):tablaHit('na',.55);if(!best)return;best.hits[inp.lane||'any']=1;if(best.offs==null)best.offs=(tn-best.start)/bps;if(inp.lane&&!best.lanes.every(l=>best.hits[l]))return;}
    const wasWait=this.waitFor===best,off=wasWait?0:(best.offs!=null?best.offs:(tn-best.start)/bps),d=Math.abs(off);best.judged=true;best.unlocked=true;best.score=d<=.06?1:d<=.12?.8:.6;best.state='hit';if(!wasWait)best.off=off;
    this.combo(true);this.pops.push({txt:best.score===1?'Perfect':off<0?'Early':'Late',t:now(),n:best});buzz(6);},
  scores(){return this.notes.filter(n=>!n.rest&&n.judged&&n.state!=='demo').map(n=>n.score);},
  hud(){if(!$('#plAcc'))return;const s=this.scores();$('#plAcc').textContent=s.length?Math.round(s.reduce((a,b)=>a+b,0)/s.length*100)+'%':'–';
    if($('#plCount'))$('#plCount').textContent=`${this.notes.filter(n=>n.state==='hit'||n.state==='almost').length}/${this.notes.filter(n=>!n.rest&&!(n.captureGap&&n.state==='demo')).length}`;},
  finish(){this.running=false;this.clearAttempts();this.clock=null;this.ended=true;this.btn();if(this.listen){this.listen=false;this.reset();toast('Your turn');return;}if(this.part||this.challenge)return Parts.finish(this);
    const tot=this.notes.filter(n=>!n.rest&&!(n.captureGap&&n.state==='demo'));
    if(!tot.length){this.msg(this.noGrade||'Mic interrupted. Try again.');return;}
    const pct=Math.round(tot.reduce((a,n)=>a+n.score,0)/Math.max(1,tot.length)*100),stars=pct>=90?3:pct>=70?2:pct>=45?1:0,prev=starsOf(this.song);
    if(stars>prev){S.stars[sk(this.song)]=stars;saveS();}const all=this.list||[],ix=all.findIndex(x=>x.id===this.song.id),nx=ix>=0?all[ix+1]:null;const m=Math.floor(this.elapsed/60),s=Math.round(this.elapsed%60);
    const o=Game.record({completed:true,song:this.song,inst:this.key,kind:this.kind,pct,stars,elapsed:this.elapsed,speed:this.speed,mode:this.mode});this.recorded=true;
    sheet(`<span class="grab"></span><div class="res"><div class="res-l">
      <div style="display:flex;justify-content:space-between;align-items:flex-end"><div><p class="eyebrow">${['Keep practising','Good start','Bahut badhiya','Shabash'][stars]}</p><h2>${this.song.title}</h2></div><div class="bigstars">${starStr2(stars)}</div></div>
      <div class="sum"><div><small>Accuracy</small><b id="shPct">${pct}%</b></div><div><small>Best run</small><b>${this.best}</b></div><div><small>Time</small><b>${m}:${String(s).padStart(2,'0')}</b></div></div>
      <div class="nb">${tot.map((n,i)=>`<i style="height:${Math.max(8,n.score*100)}%;background:${n.score>=.75?INKC:n.score>=.4?'#B8B8B4':'#DCDCD8'};animation-delay:${Math.min(900,i*18)}ms"></i>`).join('')}</div>
      ${this.feedback(tot,stars)}</div><div class="res-r">${riyazPanel(o,this.song)}</div></div>
      <div class="btns three"><button class="btn ic" id="shSongs" aria-label="Back to songs">${IC.list}<span>Songs</span></button><button class="btn" id="shAgain">Again</button>${nx?`<button class="btn pri" id="shNext">Next: ${nx.title}</button>`:`<button class="btn pri" id="shDone">Done</button>`}</div>`);
    playResults(o,pct,stars);if(typeof GPath!=='undefined')GPath.results(this.song,prev,stars);
    $('#shSongs').onclick=()=>this.close();$('#shAgain').onclick=()=>{closeSheet();this.reset();this.start(false);};if(nx)$('#shNext').onclick=()=>{closeSheet();Player.open(nx,all);};else $('#shDone').onclick=()=>this.close();},
  /* time spent on an unfinished attempt still counts as riyaz */
  flushTime(){if(!this.recorded&&this.elapsed>15&&this.song)Game.record({completed:false,song:this.song,inst:this.key,kind:this.kind,elapsed:this.elapsed});this.recorded=false;},
  /* sound leaves the speaker this long after it is scheduled (or after YouTube reports its position);
     drawing the notes that much later makes a note reach the line exactly when you hear it */
  outLag(){return ctx?clamp(ctx.outputLatency||ctx.baseLatency||0,0,.4):0;},
  draw(t){
    const T0=this.t;
    // The waiting cue is already fixed to the line. Shifting it backwards
    // can put the count-in or the previous chord back over the target.
    const waiting=this.wait&&!this.listen&&this.mode!=='off'&&!this.previewReason();
    if(this.running&&T0>-4&&!waiting)this.t=T0-this.outLag()*this.bps();
    try{this.draw2(t);}finally{this.t=T0;}
  },
  draw2(t){const cv=$('#plCv');if(!cv)return;const f=fitCanvas(cv);if(!f)return;const{g,W,H}=f;this._H=H;g.clearRect(0,0,W,H);
    if(this.kind==='tab')this.drawTab(g,W,H,t);else if(this.kind==='chords')this.drawChords(g,W,H,t);else if(this.kind==='sargam')this.drawSargam(g,W,H,t);else this.drawBols(g,W,H,t);
    if(this.t<0&&this.running){g.fillStyle='rgba(250,250,249,.85)';g.fillRect(0,0,W,H);g.fillStyle=INKC;g.font=`600 72px ${FONT}`;g.textAlign='center';g.textBaseline='middle';g.fillText(String(Math.ceil(-this.t)),W/2,H/2);}
    if(!this.running&&!this.ended&&this.t<=-4){g.fillStyle='#A1A1A6';g.font=`500 12px ${FONT}`;g.textAlign='center';g.textBaseline='alphabetic';g.fillText(this.mode==='tap'?'Press play. Four clicks, then tap along.':'Press play. Four clicks, then play along.',W/2,H-10);}
    const tt=now();this.pops=this.pops.filter(p=>tt-p.t<.7);},
  geom(W){const H=this._H||W,wide=W>H*1.5,gut=wide?40:34,nowX=gut+(W-gut)*(wide?.15:.24),ppb=wide?clamp((W-gut)/9.5,56,150):clamp((W-gut)/5.2,46,120);return{gut,nowX,ppb,wide};},
  beatLines(g,W,H,gut,nowX,ppb){for(let b=Math.ceil(this.t-(nowX-gut)/ppb);b<=this.t+(W-nowX)/ppb;b++){const x=nowX+(b-this.t)*ppb;if(x<gut||b<0)continue;g.fillStyle=b%4===0?'rgba(17,17,19,.08)':'rgba(17,17,19,.035)';g.fillRect(x,8,1,H-16);}},
  nowLine(g,H,nowX){const k=1-(now()-(this.pulse||0))/.18;if(k>0){g.globalAlpha=k*.12;g.fillStyle=INKC;g.fillRect(nowX-7,4,14,H-8);g.globalAlpha=1;}g.fillStyle=INKC;g.fillRect(nowX-(k>0?1.5:.75),4,k>0?3:1.5,H-8);},
  /* the notes on screen, as an index range: a cursor walks forward with the song and starts over when time goes back
     (seek, loop, restart), so drawing touches only what's visible instead of every note in the song each frame */
  vis(t0,t1){const N=this.notes;if(this._vN!==N){this._vN=N;this._vOk=N.every((n,i)=>!i||n.start>=N[i-1].start);this._vi=0;this._vt=-1e9;}
    if(!this._vOk)return[0,N.length];if(t0<this._vt)this._vi=0;this._vt=t0;let i=this._vi;while(i<N.length&&N[i].start+N[i].beats<t0)i++;this._vi=i;let j=i;while(j<N.length&&N[j].start<=t1)j++;return[i,j];},
  visSpan(W,nowX,ppb,gut){return this.vis(this.t-(nowX-gut+40)/ppb,this.t+(W-nowX+40)/ppb);},
  ballPts(i,j,yOf){const N=this.notes,P=[];for(let k=Math.max(0,i-1);k<Math.min(N.length,j+1);k++){const n=N[k];if(!n.rest)P.push({s:n.start,y:yOf(n)});}return P;},
  noteColor(n,cur){return n.state==='hit'?[n.score>=.95?GOOD:GOOD2,'#fff']:n.state==='almost'?[ALMOST,'#fff']:n.state==='miss'?['rgba(17,17,19,.06)',MISSC]:n.state==='demo'?['rgba(17,17,19,.14)',INKC]:[INKC,'#fff'];},
  heardString(midi,cur){
    if(cur?.cues?.length>1||!Number.isFinite(midi))return null;
    if(cur?.s!=null&&this.matches(midi,cur))return cur.s;
    const tuning=cur?.tuningMidi||STANDARD_GUITAR,capo=cur?.capo??0;
    const open=tuning.findIndex(m=>Math.abs(midi-m-capo)<=.6);
    if(open>=0)return open;
    const note=Math.round(midi)-capo;
    let best=null;
    for(let i=0;i<tuning.length;i++){
      if(tuning[i]<=note&&(best==null||tuning[i]>tuning[best]))best=i;
    }
    return best;
  },
  drawTab(g,W,H,t){const{gut,nowX,ppb,wide}=this.geom(W),top=wide?34:26,bot=H-(wide?20:24),gap=(bot-top)/5,ly=s=>top+(5-s)*gap,ph=clamp(gap*.62,15,28),r=clamp(ph*.3,5,8);
    this.beatLines(g,W,H,gut,nowX,ppb);const cur=this.current();
    const pin=this.song&&this.song.strings;for(let s=0;s<6;s++){const y=ly(s),hot=cur&&(cur.cues||[cur]).some(c=>c.s===s),wound=s<=3,w=.7+(5-s)*.32,off=pin&&!pin.includes(s);g.globalAlpha=hot?1:off?.16:.6;g.strokeStyle=wound?'#857C70':'#9C9EA3';g.lineWidth=w;g.beginPath();g.moveTo(gut,y);g.lineTo(W,y);g.stroke();
      if(wound&&w>1.3){g.setLineDash([.7,1.6]);g.strokeStyle='rgba(255,255,255,.55)';g.lineWidth=w*.7;g.stroke();g.setLineDash([]);}g.globalAlpha=1;
      g.fillStyle=hot?INKC:off?'#DCDCD8':'#A1A1A6';g.font=`${hot?600:500} 11px ${FONT}`;g.textAlign='center';g.textBaseline='middle';g.fillText(SNAME[s],gut/2,y);}
    this.nowLine(g,H,nowX);g.save();g.beginPath();g.rect(gut+2,0,W,H);g.clip();
    const[vi,vj]=this.visSpan(W,nowX,ppb,gut);for(let q=vi;q<vj;q++){const n=this.notes[q];if(n.rest)continue;for(const cue of n.cues||[n]){const x0=nowX+(n.start-this.t)*ppb,len=Math.max(ph,cue.beats*ppb-6);if(x0-ph/2>W||x0-ph/2+len<gut-10)continue;const y=ly(cue.s),c=n===cur&&!n.judged,[fill,ink]=this.noteColor(n,c);
      rr(g,x0-ph/2,y-ph/2,len,ph,ph/2);g.fillStyle=fill;g.fill();if(n.state==='miss'){g.strokeStyle=MISSC;g.lineWidth=1;g.stroke();}
      g.fillStyle=ink;g.font=`600 ${Math.round(ph*.5)}px ${FONT}`;g.textAlign='center';g.textBaseline='middle';g.fillText(String(cue.f),x0,y+.5);}}g.restore();
    this.drawBall(g,W,nowX,ppb,this.ballPts(vi,vj,n=>ly(n.s)-ph/2-r),r,gap*1.9);
    this.drawPops(g,nowX,n=>ly(n.s)-ph/2-r*2-14);
    const heard=this.mode==='mic'&&this.running?this.heardString(this.heard,cur):null;
    if(heard!=null){g.strokeStyle=INKC;g.lineWidth=1.5;g.beginPath();g.arc(nowX,ly(heard),ph*.62,0,6.283);g.stroke();}
    if(this.waitFor&&this.running){g.fillStyle=INKC;g.font=`600 12px ${FONT}`;g.textAlign='left';g.textBaseline='top';g.fillText(this.waitFor.cues?.length>1?'Play together  '+this.waitFor.cues.map(c=>SNAME[c.s]+' '+c.f).join(' + '):`Play fret ${this.waitFor.f} on ${SNAME[this.waitFor.s]} · ${midiName(this.waitFor.midi)}`,nowX+12,4);}},
  /* the bouncing ball: rides a dotted path from note to note and lands on each one at the line */
  drawBall(g,W,nowX,ppb,pts,r,maxH){if(!pts.length)return;const X=s=>nowX+(s-this.t)*ppb,hop=(a,b)=>clamp((b.s-a.s)*ppb*.42,10,maxH);
    if(pts[0].s>-4){const f=pts[0],pre=[];for(let b=Math.min(-1,Math.ceil(f.s)-1);b>=-4;b--)pre.unshift({s:b,y:f.y});pts=[...pre,...pts];}
    g.fillStyle='rgba(17,17,19,.26)';for(let i=0;i<pts.length-1;i++){const a=pts[i],b=pts[i+1],xa=X(a.s),xb=X(b.s);if(xb<nowX||xa>W)continue;const h=hop(a,b);
      for(let x=Math.max(xa,nowX+r+4);x<Math.min(xb,W);x+=8){const u=(x-xa)/(xb-xa),y=a.y+(b.y-a.y)*u-4*h*u*(1-u);g.beginPath();g.arc(x,y,1.4,0,6.283);g.fill();}}
    let k=pts.findIndex(p=>p.s>this.t),y;if(k===-1)y=pts[pts.length-1].y;else if(k===0)y=pts[0].y;else{const a=pts[k-1],b=pts[k],u=clamp((this.t-a.s)/(b.s-a.s),0,1);y=a.y+(b.y-a.y)*u-4*hop(a,b)*u*(1-u);}
    const moving=this.running&&!this.waitFor&&this.t>-4,land=!moving?1:k>0?clamp(Math.min(this.t-pts[k-1].s,pts[k].s-this.t)*ppb/(r*3),0,1):1,sq=.82+.18*land;
    g.save();g.translate(nowX,y+r*(1-sq));g.scale(1/Math.sqrt(sq),sq);g.beginPath();g.arc(0,0,r,0,6.283);g.fillStyle=INKC;g.fill();g.restore();
    g.beginPath();g.arc(nowX-r*.3,y-r*.35,r*.28,0,6.283);g.fillStyle='rgba(255,255,255,.55)';g.fill();},
  drawSargam(g,W,H,t){const{gut,nowX,ppb}=this.geom(W),rows=this.max-this.min+1,top=10,rowH=(H-20)/rows,y=s=>top+(this.max-s+.5)*rowH;
    const used=new Set(this.notes.filter(n=>!n.rest).map(n=>((n.semi%12)+12)%12));
    for(let s=this.min;s<=this.max;s++){const pc=((s%12)+12)%12;if(pc===0){g.fillStyle='rgba(232,87,42,.06)';g.fillRect(gut,y(s)-rowH/2,W-gut,rowH);}else if(used.has(pc)){g.fillStyle='rgba(17,17,19,.025)';g.fillRect(gut,y(s)-rowH/2+1,W-gut,rowH-2);}
      if(used.has(pc)||pc===0){g.fillStyle=pc===0?ACC:'#8E8E93';g.font=`500 ${clamp(rowH*.42,10,15)}px ${DEVAF}`;g.textAlign='center';g.textBaseline='middle';g.fillText(DEVA[pc],gut/2,y(s));const oc=Math.floor(s/12);if(oc){g.beginPath();g.arc(gut/2,y(s)+(oc<0?rowH*.32:-rowH*.32),1.4,0,6.283);g.fill();}}}
    this.beatLines(g,W,H,gut,nowX,ppb);const cur=this.current(),h=Math.min(rowH*.66,28);
    const[vi,vj]=this.visSpan(W,nowX,ppb,gut);for(let q=vi;q<vj;q++){const n=this.notes[q];if(n.rest)continue;const x0=nowX+(n.start-this.t)*ppb,w=n.beats*ppb-6;if(x0>W||x0+w<gut)continue;const c=n===cur&&!n.judged,[fill,ink]=this.noteColor(n,c),bx=Math.max(gut,x0),bw=Math.max(4,w-(bx-x0));
      rr(g,bx,y(n.semi)-h/2,bw,h,Math.min(h/2,bw/2));g.fillStyle=fill;g.fill();
      if(c&&n.frames>0){g.save();rr(g,bx,y(n.semi)-h/2,bw,h,Math.min(h/2,bw/2));g.clip();g.fillStyle='rgba(31,157,85,.85)';g.fillRect(x0,y(n.semi)-h/2,(nowX-x0)*(n.good/n.frames),h);g.restore();}
      if(bw>18&&x0+10>gut){const pc=((n.semi%12)+12)%12;g.fillStyle=ink;g.font=`600 ${clamp(h*.5,10,14)}px ${DEVAF}`;g.textAlign='left';g.textBaseline='middle';g.fillText(DEVA[pc],Math.max(gut+6,x0+8),y(n.semi)+1);}}
    if(this.mode==='mic'){const ref=(cur||this.notes.find(n=>!n.rest&&n.start>this.t)||{semi:(this.min+this.max)/2}).semi,fold=v=>v+12*Math.round((ref-v)/12);
      g.strokeStyle='rgba(17,17,19,.6)';g.lineWidth=2;g.lineJoin='round';g.beginPath();let pen=false;for(const p of this.trail){const x=nowX-(this.t-p.t)*ppb;if(x<gut||p.v==null){pen=false;continue;}const yy=y(clamp(fold(p.v),this.min-.5,this.max+.5));pen?g.lineTo(x,yy):g.moveTo(x,yy);pen=true;}g.stroke();}
    this.nowLine(g,H,nowX);{const r=clamp(h*.3,4,7);this.drawBall(g,W,nowX,ppb,this.ballPts(vi,vj,n=>y(n.semi)-h/2-r),r,rowH*3);}this.drawPops(g,nowX,n=>y(n.semi)-h);
    if(this.waitFor&&this.running){const pc=((this.waitFor.semi%12)+12)%12;g.fillStyle=INKC;g.font=`600 12px ${FONT}`;g.textAlign='left';g.textBaseline='top';g.fillText('Waiting for '+DEVA[pc],nowX+10,2);}},
  drawBols(g,W,H,t){const gut=54,nowX=gut+(W-gut)*.22,ppb=clamp((W-gut)/5.4,46,120),yB=H*.36,yD=H*.68,ly=l=>l==='b'?yB:yD;
    g.fillStyle='rgba(17,17,19,.03)';g.fillRect(gut,yB-18,W-gut,36);g.fillRect(gut,yD-18,W-gut,36);g.fillStyle='#A1A1A6';g.font=`500 11px ${FONT}`;g.textAlign='left';g.textBaseline='middle';g.fillText('Bayan',12,yB);g.fillText('Dayan',12,yD);
    const T=this.song.taal?TAALS[this.song.taal]:null,starts=[];if(T){let a=0;T.vibhag.forEach((v,i)=>{starts.push([a,T.marks[i]]);a+=v;});}
    for(let b=Math.ceil(this.t-(nowX-gut)/ppb);b<=this.t+(W-nowX)/ppb;b++){const x=nowX+(b-this.t)*ppb;if(x<gut||b<0)continue;let mk=null;if(T){const m=((b%T.matras)+T.matras)%T.matras,s=starts.find(st=>st[0]===m);if(s)mk=s[1];}
      g.fillStyle=mk==='X'?'rgba(232,87,42,.45)':mk?'rgba(17,17,19,.12)':'rgba(17,17,19,.035)';g.fillRect(x,18,1,H-26);if(mk){g.fillStyle=mk==='X'?ACC:'#8E8E93';g.font=`600 11px ${FONT}`;g.textAlign='center';g.fillText(mk,x,9);}}
    const[vi,vj]=this.visSpan(W,nowX,ppb,gut);for(let q=vi;q<vj;q++){const n=this.notes[q];if(n.rest)continue;const x=nowX+(n.start-this.t)*ppb;if(x<gut-20||x>W+20)continue;const[fill]=this.noteColor(n,false);
      if(n.lanes.length===2){g.strokeStyle=fill;g.lineWidth=1.5;g.beginPath();g.moveTo(x,yB);g.lineTo(x,yD);g.stroke();}
      n.lanes.forEach(l=>{g.beginPath();g.arc(x,ly(l),12,0,6.283);g.fillStyle=fill;g.fill();});
      g.fillStyle=n.state==='miss'?MISSC:'#5F5F64';g.font=`500 12px ${FONT}`;g.textAlign='center';g.textBaseline='middle';g.fillText(n.bol,x,n.lanes.length===2?(yB+yD)/2:ly(n.lanes[0])+(n.lanes[0]==='b'?-26:26));}
    this.nowLine(g,H,nowX);this.drawPops(g,nowX,n=>ly(n.lanes[0]||'d')-28);},
  drawChords(g,W,H,t){const{gut,nowX,ppb,wide}=this.geom(W),cy=Math.round(H*(wide?.66:.3)),h=Math.min(wide?52:58,H*.22);this.beatLines(g,W,H,gut,nowX,ppb);const cur=this.current();
    g.fillStyle='rgba(17,17,19,.03)';g.fillRect(gut,cy-h/2-6,W-gut,h+12);
    const[vi,vj]=this.visSpan(W,nowX,ppb,gut);for(let q=vi;q<vj;q++){const n=this.notes[q];const x0=nowX+(n.start-this.t)*ppb,w=n.beats*ppb-6;if(x0>W||x0+w<gut)continue;const c=n===cur&&!n.judged,[fill,ink]=this.noteColor(n,c),bx=Math.max(gut,x0),bw=Math.max(6,w-(bx-x0));
      rr(g,bx,cy-h/2,bw,h,12);g.fillStyle=fill;g.fill();if(n.state==='miss'){g.strokeStyle=MISSC;g.lineWidth=1;g.stroke();}
      for(let b=1;b<n.beats;b++){const xb=x0+b*ppb;if(xb>bx+8&&xb<bx+bw-4){g.fillStyle=n.state||c?'rgba(255,255,255,.35)':'rgba(255,255,255,.25)';g.fillRect(xb-.5,cy+h/2-12,1,8);}}
      const lab=bw>24&&x0+12>gut-40&&(!n.same||x0<=gut);if(lab){g.fillStyle=ink;g.font=`600 17px ${FONT}`;g.textAlign='left';g.textBaseline='middle';g.fillText(n.chord,Math.max(gut+8,x0+12),cy-2);}
      if(n.strum&&bw>14){g.fillStyle=ink;g.globalAlpha=lab?.7:.85;g.font=`600 ${lab?12:15}px ${FONT}`;g.textAlign='left';g.textBaseline='middle';g.fillText(n.strum==='U'?'↑':'↓',Math.max(gut+6,x0+(lab?12:9)),lab?cy+15:cy);g.globalAlpha=1;}}
    {const k=1-(now()-(this.pulse||0))/.18;if(k>0){g.globalAlpha=k*.12;g.fillStyle=INKC;g.fillRect(nowX-8,cy-h/2-18,16,h+30);g.globalAlpha=1;}g.fillStyle=INKC;g.fillRect(nowX-(k>0?1.5:.75),cy-h/2-18,k>0?3:1.5,h+30);}
    {const r=7;this.drawBall(g,W,nowX,ppb,this.ballPts(vi,vj,()=>cy-h/2-r),r,Math.min(60,cy-h/2-20));}
    this.drawPops(g,nowX,()=>cy-h/2-34);
    const show=cur||this.notes.find(n=>n.start>=this.t)||this.notes[this.notes.length-1],nx=this.notes[this.notes.indexOf(show)+1];
    if(wide){const dh=clamp(cy-h/2-24,56,150),dw=dh*.62;drawDiagram(g,Math.max(gut+dw*.55,nowX-dw*.8),6,dw,dh,show.chord,true);if(nx&&nx.chord!==show.chord)drawDiagram(g,W-dw*.5-6,6+dh*.2,dw*.6,dh*.6,nx.chord,false);}
    const dh=wide?0:Math.min(140,H-cy-h/2-30),dw=dh*.7,top=cy+h/2+26;if(dh>60){drawDiagram(g,W/2-(nx&&nx.chord!==show.chord?dw*.7:0),top,dw,dh,show.chord,true);if(nx&&nx.chord!==show.chord)drawDiagram(g,W/2+dw*.75,top+dh*.25,dw*.55,dh*.55,nx.chord,false);}
    if(this.waitFor&&this.running){g.fillStyle=INKC;g.font=`600 12px ${FONT}`;g.textAlign='left';g.textBaseline='top';g.fillText('Strum '+this.waitFor.chord,nowX+10,4);}},
  drawPops(g,nowX,yOf){
    const p=this.pops[this.pops.length-1];if(!p)return;
    const age=now()-p.t,a=1-age/.7;if(a<=0)return;
    const hit=p.n.state==='hit'||p.n.state==='almost';
    /* the hit lands on the line: a quick ring where the note met it */
    if(hit&&age<.28){const u=age/.28;g.globalAlpha=(1-u)*.9;g.strokeStyle=p.txt==='Perfect'?GOOD:p.txt==='Almost'?ALMOST:GOOD2;g.lineWidth=3*(1-u)+1;g.beginPath();g.arc(nowX,yOf(p.n)+22,10+u*26,0,6.283);g.stroke();}
    g.globalAlpha=a;g.fillStyle=hit?(/Sharp|Flat|Almost/.test(p.txt)?ALMOST:GOOD):INKC;
    g.font=`700 ${age<.12?18:15}px ${FONT}`;g.textAlign='center';g.textBaseline='middle';
    const width=g.canvas.clientWidth,half=Math.min(width/2,g.measureText(p.txt).width/2+6);
// Leave room for the ball on high e and the chord diagram on small phones.
    const y=Math.max(12,yOf(p.n)-(1-a)*12);
    const x=this.kind==='chords'&&width>this._H*1.5?width/2:y<=12?nowX*.5:nowX;
    g.fillText(p.txt,clamp(x,half,width-half),y,width-12);g.globalAlpha=1;
  }};
function rr(g,x,y,w,h,r){g.beginPath();g.moveTo(x+r,y);g.arcTo(x+w,y,x+w,y+h,r);g.arcTo(x+w,y+h,x,y+h,r);g.arcTo(x,y+h,x,y,r);g.arcTo(x,y,x+w,y,r);g.closePath();}
function click(t,accent){if(!ready())return;const o=ctx.createOscillator();o.frequency.value=accent?1500:1050;const g=ctx.createGain();g.gain.setValueAtTime(.06,t);g.gain.exponentialRampToValueAtTime(.0005,t+.05);o.connect(g).connect(master);o.start(t);o.stop(t+.06);}
function sheet(html){closeSheet();const w=document.createElement('div');w.className='sheet-wrap';w.id='sheet';w.innerHTML=`<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;($('#player')||SCREEN).appendChild(w);}
function closeSheet(){$('#sheet')?.remove();}
addEventListener('keydown',e=>{if(!$('#player')||e.metaKey||e.ctrlKey)return;const k=e.key.toLowerCase();
  if(e.key===' '){e.preventDefault();if(!e.repeat)$('#plPlay').click();return;}if(e.key==='Escape'){Player.close();return;}if(e.repeat)return;
  if(Player.kind==='bols'&&Player.mode==='tap'){if(k==='f')Player.tap({lane:'b'});if(k==='j')Player.tap({lane:'d'});return;}
  if(Player.mode!=='tap')return;if((Player.kind==='tab'||Player.kind==='chords')&&(k==='j'||k==='enter'))Player.tap({any:true});
  if(Player.kind==='sargam'&&/^[1-9]$/.test(k)){const b=$$('#plPad [data-s]')[+k-1];if(b)Player.tap({semi:+b.dataset.s,btn:b});}});

/* ================= sound that always plays ================= */
/* iPhone: the page asks for the "playback" audio session so sound plays even with the silent switch on;
   a silent <audio> element does the same on older iOS. Notes played before the browser lets audio start
   are queued, not dropped (see ready()). */
let keepAlive=null;
function silentWav(){const n=800,b=new Uint8Array(44+n),v=new DataView(b.buffer),w=(o,s)=>{for(let i=0;i<s.length;i++)b[o+i]=s.charCodeAt(i);};
  w(0,'RIFF');v.setUint32(4,36+n,true);w(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,8000,true);v.setUint16(32,1,true);v.setUint16(34,8,true);w(36,'data');v.setUint32(40,n,true);b.fill(128,44);
  return URL.createObjectURL(new Blob([b],{type:'audio/wav'}));}
function unmute(){if(!ctx)ac();if(ctx.state!=='running'){try{ctx.resume();}catch(e){}}
  if(!keepAlive&&!navigator.audioSession&&/iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent)&&'ontouchend' in document){try{keepAlive=new Audio(silentWav());keepAlive.setAttribute('playsinline','');keepAlive.loop=true;keepAlive.play().catch(()=>{keepAlive=null;});}catch(e){keepAlive=null;}}}
['touchstart','touchend','pointerdown','click','pointerup','keydown'].forEach(ev=>addEventListener(ev,unmute,{capture:true,passive:true}));
const soundOn=()=>!!ctx&&ctx.state==='running';
/* iPhone only starts audio after a tap, not a swipe. Notes played while audio is still off are queued;
   when it starts, any queued for more than half a second are dropped so you never get a late burst. */
const PENDING=[];[window.AudioBufferSourceNode,window.OscillatorNode].forEach(C=>{if(!C)return;const st=C.prototype.start;C.prototype.start=function(...a){if(this.context&&this.context.state!=='running')PENDING.push([this,performance.now()]);return st.apply(this,a);};});
function onAudioState(){if(!soundOn())return;const t=performance.now();while(PENDING.length){const[n,at]=PENDING.shift();if(t-at>450){try{n.stop();}catch(e){}}}
  const h=$('#hint');if(h&&h.classList.contains('ask')){h.style.opacity=0;setTimeout(()=>{h.classList.remove('ask');h.textContent='Run a finger across the strings';},800);}}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&ctx){try{ctx.resume();}catch(e){}if(keepAlive)keepAlive.play().catch(()=>{});}});
/* a short, cute two-note chime for alerts */
function chime(){try{ac();const t=ctx.currentTime+.02;[[1318.5,0,.11],[1975.5,.09,.09]].forEach(([f,d,a])=>{const o=ctx.createOscillator(),g=ctx.createGain();o.type='sine';o.frequency.setValueAtTime(f,t+d);o.frequency.exponentialRampToValueAtTime(f*1.015,t+d+.15);
  g.gain.setValueAtTime(0,t+d);g.gain.linearRampToValueAtTime(a,t+d+.008);g.gain.exponentialRampToValueAtTime(.0005,t+d+.26);o.connect(g).connect(master);o.start(t+d);o.stop(t+d+.3);});}catch(e){}}

/* ================= microphone ================= */
const IN_APP=/FBAN|FBAV|Instagram|Line\/|WhatsApp|Snapchat|LinkedInApp|GSA\/|; wv\)/i.test(navigator.userAgent);
/* switch the echo canceller on or off; a running mic restarts in the new mode */
Mic.setEcho=async function(on){on=!!on;this.echo=on;if(this.active&&this.echoOn!==on){this.stop();return this.start();}return this.active;};
Mic.start=async function(){if(this.active)return true;this.err=null;
  if(!window.isSecureContext){this.err='insecure';return false;}
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){this.err=IN_APP?'inapp':'unsupported';return false;}
  try{if(navigator.audioSession)navigator.audioSession.type='play-and-record';}catch(e){}
  /* echo: with the song on the phone speaker, the system's echo canceller (it has the song's audio, the app doesn't) takes it
     back out of the mic. Noise suppression and gain control stay off: they flatten a sustained chord. */
  try{ac();const echo=!!this.echo;this.stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:echo,noiseSuppression:false,autoGainControl:false}});
    const st=this.stream.getAudioTracks()[0]&&this.stream.getAudioTracks()[0].getSettings?this.stream.getAudioTracks()[0].getSettings():{};this.echoOn=echo;this.echoReal=typeof st.echoCancellation==='boolean'?st.echoCancellation:null;}
  catch(e){const n=e&&e.name;this.err=n==='NotAllowedError'||n==='SecurityError'?(IN_APP?'inapp':'denied'):n==='NotFoundError'||n==='OverconstrainedError'?'nomic':n==='NotReadableError'||n==='AbortError'?'busy':(IN_APP?'inapp':'other');this.stop();return false;}
  try{if(ctx.state!=='running')await ctx.resume().catch(()=>{});
    if(localStorage.getItem('fretopia.lat')==null)Ear.lat=clamp((ctx.outputLatency||0)+(ctx.baseLatency||0)+.02,.02,.25);
    await Ear.attach(this.stream);this.hist=[];this.active=true;return true;}
  catch(e){this.err='other';this.stop();return false;}};
Mic.stop=function(){Ear.detach();try{this.stream&&this.stream.getTracks().forEach(t=>t.stop());}catch(e){}this.stream=null;this.src=null;this.active=false;this.hist=[];this.level=0;
  try{if(navigator.audioSession)navigator.audioSession.type='playback';}catch(e){}};
Mic.read=function(){if((typeof NATIVE!=='undefined'&&NATIVE&&!NATIVE.fresh())||!Ear.active)return null;this.level=Ear.level;const p=Ear.pitch;let f=p&&p.f;
  if(f){this.hist.push(f);if(this.hist.length>3)this.hist.shift();f=[...this.hist].sort((a,b)=>a-b)[this.hist.length>>1];}else this.hist=[];
  const H=Ear.held;return{freq:f||null,rms:Ear.rms||0,onsets:Ear.takeOnsets(),chroma:Ear.chroma,held:H?H.n:0,heldF:H?H.f:null};};
function micWhy(){if(NATIVE&&Mic.err==='denied-permanent')return 'Mic blocked. Allow it in Settings, or open Check your microphone.';return{denied:'Mic blocked. Allow it in settings.',inapp:'Open in Safari or Chrome to use the mic.',insecure:'The mic needs https.',unsupported:'Mic not supported here.',nomic:'No mic found.',busy:'Mic in use by another app.',other:'Mic didn’t start. Try again.'}[Mic.err||'other'];}

/* ================= picker: swipe anywhere, sound only when you play ================= */
I.harmonium.how='Press the keys';
const PLAY_AXIS={guitar:'y',sitar:'y',bansuri:'y',tabla:'tap',harmonium:'tap',vocals:'x'};
Car.go=function(i,fromVel=0){i=clamp(i,0,ORDER.length-1);if(i!==this.i){this.i=i;buzz(4);this.cards.forEach((c,j)=>c.el.classList.toggle('active',j===i));$$('#dots i').forEach((d,j)=>d.classList.toggle('on',j===i));setChoose(I[ORDER[i]].name);}this.target=i*this.step;this.vel=fromVel;this.settledAt=0;};
Car.update=function(dt){if(!this.drag){const k=210,c=2*Math.sqrt(k)*.86,x=this.pos-this.target,a=-k*x-c*this.vel;this.vel+=a*dt;this.pos+=this.vel*dt;if(Math.abs(x)<.4&&Math.abs(this.vel)<6){this.pos=this.target;this.vel=0;}}this.apply();};
Car.wire=function(){const P=$('#picker'),G={},sc=()=>parseFloat(getComputedStyle($('.device')).getPropertyValue('--s'))||1;
  const feed=(c,e)=>{const evs=e.getCoalescedEvents?e.getCoalescedEvents():[];for(const ev of (evs.length?evs:[e])){const p=this.local(c,ev),p0=c.ptrs[e.pointerId];if(!p0)return;c.inst.move(p0,p,p.t-p0.t,e.pointerId);c.ptrs[e.pointerId]=p;}};
  const startSwipe=(g,e)=>{g.mode='swipe';g.x0=e.clientX;g.pos0=this.pos;g.samples=[[performance.now(),e.clientX/sc()]];this.drag=g;this.cards.forEach(c=>c.el.style.cursor='grabbing');};
  P.addEventListener('pointerdown',e=>{if(e.target.closest('button')||e.button>0)return;const cardEl=e.target.closest('.card'),ci=cardEl?+cardEl.dataset.i:-1,c=this.cards[ci];
    const g={id:e.pointerId,x0:e.clientX,y0:e.clientY,ci,mode:'pending',pos0:this.pos,samples:[[performance.now(),e.clientX/sc()]]};
    if(c&&ci===this.i&&e.target.tagName==='CANVAS'&&!this.drag&&Math.abs(this.pos-this.target)<3){e.preventDefault();const p=this.local(c,e);c.ptrs[e.pointerId]=p;c.inst.down(p,e.pointerId);g.mode='play';g.card=c;}
    G[e.pointerId]=g;try{P.setPointerCapture(e.pointerId);}catch(_){}});
  P.addEventListener('pointermove',e=>{const g=G[e.pointerId];if(!g)return;const s=sc(),dx=(e.clientX-g.x0)/s,dy=(e.clientY-g.y0)/s;
    if(g.mode==='play'){const ax=PLAY_AXIS[ORDER[g.ci]],lim=ax==='x'?90:16;
      if(!g.locked&&Math.abs(dy)>26&&Math.abs(dy)>Math.abs(dx))g.locked=true;
      if(!g.locked&&Math.abs(dx)>lim&&Math.abs(dx)>Math.abs(dy)*1.4){const c=g.card;c.inst.up(e.pointerId);delete c.ptrs[e.pointerId];if(c.inst.strings)releaseAll(c.inst.strings);startSwipe(g,e);return;}
      feed(g.card,e);return;}
    if(g.mode==='pending'){if(Math.abs(dx)<7&&Math.abs(dy)<7)return;if(Math.abs(dx)>=Math.abs(dy)){startSwipe(g,e);}else{g.mode='none';return;}}
    if(g.mode!=='swipe')return;const ddx=(e.clientX-g.x0)/s;let p=g.pos0-ddx;const max=(ORDER.length-1)*this.step;if(p<0)p*=.32;if(p>max)p=max+(p-max)*.32;this.pos=p;g.samples.push([performance.now(),e.clientX/s]);if(g.samples.length>6)g.samples.shift();});
  const end=e=>{const g=G[e.pointerId];if(!g)return;delete G[e.pointerId];
    if(g.mode==='play'){g.card.inst.up(e.pointerId);delete g.card.ptrs[e.pointerId];return;}
    if(g.mode==='pending'){if(g.ci>=0&&g.ci!==this.i)this.go(g.ci);return;}
    if(g.mode!=='swipe')return;this.drag=null;this.cards.forEach(c=>c.el.style.cursor='');const sm=g.samples,a=sm[0],b=sm[sm.length-1],v=b[0]>a[0]?-(b[1]-a[1])/(b[0]-a[0])*1000:0;
    let idx=Math.round((this.pos+v*.16)/this.step);if(idx===this.i&&Math.abs(v)>320)idx+=Math.sign(v);this.go(clamp(idx,this.i-1,this.i+1),v);};
  P.addEventListener('pointerup',end);P.addEventListener('pointercancel',end);
  P.addEventListener('wheel',e=>{if(Math.abs(e.deltaX)<Math.abs(e.deltaY)||Math.abs(e.deltaX)<2)return;e.preventDefault();this.pos=clamp(this.pos+e.deltaX,-40,(ORDER.length-1)*this.step+40);this.target=this.pos;clearTimeout(this.wt);this.wt=setTimeout(()=>this.go(Math.round(this.pos/this.step)),110);},{passive:false});};

/* ================= no zooming ================= */
['gesturestart','gesturechange','dblclick'].forEach(ev=>document.addEventListener(ev,e=>e.preventDefault(),{passive:false}));
let lastTouchEnd=0;document.addEventListener('touchend',e=>{const t=e.timeStamp;if(t-lastTouchEnd<350&&!e.target.closest('input,textarea,select'))e.preventDefault();lastTouchEnd=t;},{passive:false});

/* ================= scenes ================= */
let pickerOpen=false;
function showScene(id){['landing','goal','picker','home'].forEach(s=>{const el=$('#'+s);el.hidden=s!==id;el.classList.remove('enter','leave');});const el=$('#'+id);void el.offsetWidth;el.classList.add('enter');pickerOpen=false;}
function openHome(key){S.inst=key;saveS();showScene('home');renderHome();$('#hscroll').scrollTop=0;}
if(S.goal&&S.onboarded)$('#begin .lbl').textContent='Continue';
$('#begin').onclick=()=>Flow.begin();$('#hback').onclick=()=>Flow.go('picker');
let toastT;function toast(m){chime();$('.toast')?.remove();const t=document.createElement('div');t.className='toast';t.textContent=m;($('#player')||SCREEN).appendChild(t);clearTimeout(toastT);toastT=setTimeout(()=>t.remove(),2600);}

/* ================= loop + layout ================= */
function loop(){const t=now();runGhosts(t);
  if(!$('#landing').hidden)Landing.draw(t);
  if($('#player')){Player.frame(t);Player.draw(t);}loop.p=t;
  requestAnimationFrame(loop);}
/* ================= always the latest version on the same link =================
   Once at start and when the app comes back to the front, at most once a minute. APP_V comes from version.json at build time. */
const APP_V='__APP_V__';let lastCheck=0;
function checkUpdate(){const h=location.hostname;if(!/^https?:$/.test(location.protocol)||/claude|localhost|127\.0\.0\.1/.test(h))return;
  const t=Date.now();if(t-lastCheck<60000)return;lastCheck=t;
  fetch('version.json?t='+t,{cache:'no-store'}).then(r=>r.ok?r.json():null).then(j=>{if(!j||!j.v||j.v===APP_V||$('#player'))return;const k='fretopia.updated.'+j.v;
    try{if(sessionStorage.getItem(k))return;sessionStorage.setItem(k,'1');}catch(e){}location.reload();}).catch(()=>{});}
checkUpdate();document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkUpdate();});
function layout(){const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone,framed=!standalone&&innerWidth>=640&&innerHeight>=560;
  document.documentElement.classList.toggle('framed',framed);$('.device').style.setProperty('--s',framed?Math.min(1,(innerHeight-28)/868,(innerWidth-28)/414):1);
  Landing.layout();}
addEventListener('resize',layout);
const clockF=()=>{$('#sbTime').textContent=new Date().toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit',hour12:true}).replace(/\s?[ap]m/i,'');};clockF();setInterval(clockF,15000);
loadSamples();try{ctx.addEventListener('statechange',onAudioState);}catch(e){}layout();
(document.fonts?document.fonts.ready:Promise.resolve()).then(()=>{Landing.layout();if(!$('#picker').hidden)Flow.drawThumbs();});
try{if(!window.FretopiaNative&&'serviceWorker' in navigator&&(['localhost','127.0.0.1'].includes(location.hostname)||(location.protocol==='https:'&&window.top===window&&!location.hostname.endsWith('claude.ai'))))navigator.serviceWorker.register('sw.js').catch(()=>{});}catch(e){}
requestAnimationFrame(loop);
