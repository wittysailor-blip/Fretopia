/* ================= Tuner =================
   Laid out like Yousician's tuner: the note above a tick meter with a narrow block, the headstock with a label on each
   peg, Auto at the top right. Auto works out which string is ringing; tapping a peg tunes that string only (and plays
   it). Either way a string that isn't the one being tuned is named, never "corrected" (playing B while tuning G says
   "That's the B string", not "Tune G up").
   Pitch and string come from Ear's tuner tracker (listen.js tunerAt): a band-passed 85 ms frame down to 45 Hz, a
   steady-pitch test that follows a peg being turned, and one string per pluck (decided from the first readings,
   kept until a real new pluck), so a ringing string never jumps to another letter. Zero reads from speech in testing.
   The meter: a fixed zone in the centre, as wide as in tune, fills green; a thin line moves for the pitch. v47: the
   line spans ±2.2 semitones (Standard) or ±1.4 (Precise), per the spec, with the spec's number label under it.
   The line never leaves the meter: past its end it stays there, orange, with an arrow the way the pitch went.
   In tune: within ±5 cents fills the block from the bottom; it keeps filling up to ±8 (so a reading that wobbles at the
   edge doesn't flicker), drains beyond that, and is full after 1 s of in-tune ringing. Full = tuned: a chime, a
   buzz, the letter pops, a ring pulses and the peg gets its tick. */
let TUNER_HOLD=8;   // the lesson pitch path's steady run that the Lab's sound-type screen calls a guitar note
const TN_IN=5,TN_KEEP=8,TN_FILL=1.0;
/* button centres on img/tuner/headstock.webp, projected from the scene. Rendered from fretopia_lesson1_cards.blend
   (the Lesson 1 cards' guitar, materials and lights) at the "How to turn the peg" card's camera angle, turned so the
   nut is on the right: treble side on top (G B e, e nearest the nut), bass below (D A E, low E nearest the nut) */
const TN_PEG={3:[22.7,14.12],4:[36.85,12.62],5:[51.35,11.08],2:[20.29,88.27],1:[35.82,87.63],0:[51.79,87.11]};
const tnHz=m=>440*Math.pow(2,(m-69)/12);
/* which way the button's face turns. Three-a-side headstock (Gibson's guide): bass side tightens turning away from
   the nut, treble side towards it; loosening is the reverse. Nut is on the right of the picture */
const tnTurnRight=(s,tighten)=>s>=3?tighten:!tighten;
/* the turn: a ring around the tuning button as seen from the front (the button's axis runs up the picture), its near
   half bold with an arrowhead, dashes running along it the way the button's face moves */
const TN_TURN='<svg viewBox="-40 -20 80 40"><path class="b" d="M-24.4,3.1 A26,9 0 0 1 24.4,3.1"/><path class="o" d="M-25.1,2.3 A26,9 0 0 0 24.1,3.4"/><polygon class="o" points="29.4,-1.2 27.4,7.2 20.9,-0.4"/><path class="f" d="M-25.1,2.3 A26,9 0 0 0 24.1,3.4"/><path class="d" pathLength="100" d="M-25.1,2.3 A26,9 0 0 0 24.1,3.4"/><polygon class="h" points="29.4,-1.2 27.4,7.2 20.9,-0.4"/></svg>';
/* the open string nearest a frequency, and how far off it is (cents) */
function tnNearest(f){const s=Ear.tunerNearest(f);return{s,cents:(69+12*Math.log2(f/440)-TUNE_MIDI[s])*100};}
/* a bright two-step chime, tuned to the string just finished */
function tnTunedSound(s){try{ac();const t=ctx.currentTime+.02,base=tnHz(TUNE_MIDI[s]+24);
  [[1,0,.10],[1.5,.07,.08],[2,.15,.07]].forEach(([r,d,a])=>{const o=ctx.createOscillator(),g=ctx.createGain();o.type='sine';o.frequency.setValueAtTime(base*r,t+d);
    g.gain.setValueAtTime(0,t+d);g.gain.linearRampToValueAtTime(a,t+d+.012);g.gain.exponentialRampToValueAtTime(.0001,t+d+.9);o.connect(g);g.connect(ctx.__out||ctx.destination);o.start(t+d);o.stop(t+d+1);});}catch(e){}}

/* v84: one display, the old default (Standard). The Standard/Precise switch changed only the meter's span and how the
   number was written, never what the tuner measured, so it is gone. The needle spans ±2.2 semitones over 80% of the
   meter's half-width and pins at the end past that. The number is the spec's coarse one (−20 cents → "−3":
   ceil(0.1c−1) below, floor(0.1c+1) above) with a check mark inside ±7 cents. The direction word follows the spec:
   Too low ≤−8, Low −7…−1, High 0…7, Too high ≥8. */
function tnAcc(){return 'std';}
function tnR(){return 2.2;}
function tnPos(c){const R=tnR();return 50+40*Math.max(-R,Math.min(R,c/100))/R;}
function tnLabel(cents){const c=Math.round(cents);if(c>=-7&&c<=7)return{ok:true,t:'✓'};
  return{ok:false,t:c<0?'−'+Math.abs(Math.ceil(.1*c-1)):'+'+Math.floor(.1*c+1)};}
function tnDir(cents){const c=Math.round(cents);return c<=-8?'Too low':c<0?'Low':c<=7?'High':'Too high';}
/* ticks: the meter's ends at ±R, a taller mark at each whole semitone, short ones every 50 cents (Standard) or 25 (Precise) */
function tnTicks(){const R=tnR(),step=tnAcc()==='pre'?25:50,out=[];for(let k=-Math.floor(R*100/step)*step;k<=R*100;k+=step)if(Math.abs(k)<=R*100-30||k===0)out.push(`<em class="${k===0?'mid':k%100===0?'semi':''}" style="left:${tnPos(k)}%"></em>`);
  out.push(`<em class="end" style="left:${tnPos(-R*100)}%"></em><em class="end" style="left:${tnPos(R*100)}%"></em>`);return out.join('');}
function openTuner(strings,o={}){
  const lesson=!!o.onDone,only=strings.length===1?strings[0]:null,tuned=new Set();
  let auto=only==null,pick=only,det=null,pluckN=null,c=null,prog=0,quietT=0,raf=0,ours=false,fin=false,lastT=0,offT=0,said=0,lockT=0,lockS=null,hadRead=false,want0=null,doneS=null,doneAtk=null,ending=false;
  const sayIn=strings.length>1?'tune_all':'tune_s'+(6-strings[0]),clip=only===0;
  const name=s=>GP_STR[s],num=s=>6-s,target=()=>auto?det:pick;
  let root=null;const q=k=>root&&root.querySelector(k);
  const el=pushScreen(el=>{root=el;
    el.innerHTML=`<div class="tn2${lesson?' lesson':''}">
      <div class="tn2-top"><button class="tn2-back" data-back aria-label="Back">${PIC.back}</button>
        ${o.title?`<p class="tn2-title">${esc(o.title)}</p>`:'<span style="flex:1"></span>'}
        <span class="tn2-tr">${lesson&&!fin?'<button class="tn2-skip" data-skip>Skip</button>':''}${lesson?sndBtn():''}</span></div>
      <div class="tn2-read" aria-live="polite">
        <b class="tn2-note"></b>
        <div class="tn2-meter" aria-hidden="true">${tnTicks()}<span class="tn2-zone"><i></i></span><span class="tn2-needle"></span></div>
        <span class="tn2-num" aria-hidden="true"></span>
        <p class="tn2-msg">${fin?(strings.every(k=>tuned.has(k))?(only!=null?`${name(only)} string in tune`:'All in tune'):'You can tune again any time'):only!=null?`Pluck the open ${name(strings[0])} string`:'Pluck a string'}</p><small class="tn2-sub"></small></div>
      <div class="tn2-head"><div class="tn2-hs"><img src="img/tuner/headstock.webp" alt="" draggable="false">
        <span class="tn2-turn" aria-hidden="true">${TN_TURN}</span>
        ${[3,4,5,2,1,0].map(s=>`<button class="tn2-peg ${s<3?'lo':'hi'}${lesson&&!strings.includes(s)?' dim':''}${tuned.has(s)?' ok':''}" data-peg="${s}" style="left:${TN_PEG[s][0]}%;top:${TN_PEG[s][1]}%" aria-label="${num(s)} string, ${name(s)}"><span>${name(s).toUpperCase()}</span><b aria-hidden="true">${TN_TICK}</b></button>`).join('')}
      </div></div>
      <div class="tn2-bot">${clip?'<button class="tn2-pill" data-how>How to turn the peg</button>':lesson?'<span></span>':'<span class="tn2-hz"></span>'}
        ${fin?`<button class="tn2-pill pri" data-nx>${esc(o.next?'Next: '+o.next:'Done')}</button>`:`<button class="tn2-pill" data-hear>Hear ${only!=null?name(only):'it'}</button>`}</div>
      ${clip?`<div class="tn2-how" hidden><div class="tn2-how-card">${figHTML({vid:L1V('08_tune_6th_string')})}<p>Turn the button, not the post. Tighten to raise the note, loosen to lower it.</p><button class="tn2-pill" data-howx>Got it</button></div></div>`:''}
    </div>`;
    wireBack(el,()=>{stop();popScreen();});
    if(q('[data-skip]'))q('[data-skip]').onclick=()=>{fin=true;stop();el.render();};
    if(q('[data-hear]'))q('[data-hear]').onclick=()=>{const s=target();if(s==null){toast('Tap a peg to hear that string');return;}ac();guitarNote(TUNE_MIDI[s],.42,0,2.2);};
    if(q('[data-nx]'))q('[data-nx]').onclick=()=>{popScreen();if(o.onDone)setTimeout(o.onDone,250);};
    if(q('[data-snd]'))q('[data-snd]').onclick=()=>{S.voiceOff=!S.voiceOff;saveS();if(Voice.off())Voice.stop();el.render();};
    q('.tn2-head').onclick=e=>{const b=e.target.closest('[data-peg]');if(!b||fin)return;const s=+b.dataset.peg;if(lesson&&!strings.includes(s))return;
      /* a tap plays the string and focuses the tuner on it; tapping the focused peg again listens for any string */
      if(only==null){if(!auto&&pick===s){auto=true;pick=null;reset();el.render();return;}auto=false;pick=s;reset();el.render();}ac();guitarNote(TUNE_MIDI[s],.42,0,2.2);};
    const how=q('.tn2-how'),showHow=v=>{if(!how)return;how.hidden=!v;const vd=how.querySelector('video');if(v)wireFig(how,{});else if(vd)vd.pause();};
    if(q('[data-how]'))q('[data-how]').onclick=()=>showHow(true);
    if(q('[data-howx]'))q('[data-howx]').onclick=()=>showHow(false);
    if(how&&!hadRead&&!fin&&!el.howShown){el.howShown=1;showHow(true);}
    el.hideHow=()=>showHow(false);
    el.cleanup=stop;paint(null);});
  function reset(){det=auto?null:pick;c=null;prog=0;offT=0;}
  function stop(){cancelAnimationFrame(raf);raf=0;Voice.stop();if(want0)Object.assign(Ear.want,want0);if(ours){Mic.stop();ours=false;}}
  function hint(id){const now=performance.now();if(Voice.off()||Voice.busy()||now-said<7000)return;said=now;Voice.play(id);}
  /* draw one frame: cents (or null = nothing to show), the string shown, a message and its sub-line */
  function paint(cents,s,msg,sub,state){const zn=q('.tn2-zone'),nd=q('.tn2-needle'),nt=q('.tn2-note');if(!zn)return;
    const on=cents!=null,ok=on&&state==='in',done=state==='done';
    const hz=q('.tn2-hz');
    if(hz){
      const reading=Ear.tuneF&&s===Ear.tuneStr&&(on||state==='wrong')?Ear.tuneF.toFixed(1)+' Hz':'';
      const text=reading||'v'+APP_V;
      if(hz.textContent!==text)hz.textContent=text;
    }
    zn.classList.toggle('on',on);zn.classList.toggle('in',ok||done);zn.firstChild.style.height=(done?100:prog*100)+'%';
    /* the line is pinned inside the meter: ±50 cents is its end. Further off, it stays at that end and turns into an arrow */
    const cap=on&&!ok&&!done&&Math.abs(cents)>tnR()*100;
    nd.classList.toggle('on',on);nd.classList.toggle('in',ok||done);nd.classList.toggle('cap',cap);nd.classList.toggle('lo',cap&&cents<0);
    if(on)nd.style.left=tnPos(cents)+'%';
    const nm=q('.tn2-num');if(nm){const L=on&&state!=='wrong'?(done?{ok:true,t:'✓'}:tnLabel(cents)):null;nm.textContent=L?L.t:'';nm.classList.toggle('on',!!L);nm.classList.toggle('ok',!!(L&&L.ok));}
    nt.textContent=s!=null?name(s).toUpperCase():'';nt.classList.toggle('in',ok||state==='done');nt.classList.toggle('wrong',state==='wrong');
    /* the turn arrow on the peg to turn, pointing the way its button turns (also while the last instruction is held) */
    const tn=q('.tn2-turn'),turn=(on&&state==='off'||state==='hold')&&s!=null,low=state==='hold'?guide.low:cents<0;tn.classList.toggle('on',turn);
    if(turn){tn.style.left=TN_PEG[s][0]+'%';tn.style.top=TN_PEG[s][1]+'%';tn.classList.toggle('l',!tnTurnRight(s,low));}
    if(msg!=null)q('.tn2-msg').textContent=msg;if(sub!=null)q('.tn2-sub').textContent=sub;
    const cur=state==='wrong'?target():s!=null?s:(!auto?pick:null);
    root.querySelectorAll('.tn2-peg').forEach(b=>{const k=+b.dataset.peg;b.classList.toggle('cur',k===cur);b.classList.toggle('heard',state==='wrong'&&k===s);b.classList.toggle('ok',tuned.has(k));});}
  function celebrate(s){guide=null;tuned.add(s);if(only==null&&!auto){auto=true;pick=null;}tnTunedSound(s);try{buzz([10,40,14]);}catch(e){}
    const nt=q('.tn2-note'),blk=q('.tn2-zone'),pg=q(`[data-peg="${s}"]`);[nt,blk,pg].forEach(x=>{if(!x)return;x.classList.remove('pop');void x.offsetWidth;x.classList.add('pop');});
    /* the praise interrupts a tighten/loosen hint still speaking */
    said=0;if(Voice.busy())Voice.stop();hint('tune_ok');lockS=s;lockT=.9;prog=0;doneS=s;doneAtk=pluckN;
    if(lesson&&strings.every(k=>tuned.has(k))){ending=true;lockT=1.1;}}
  /* v48: with the spectral engine the screen changes only when the tracker publishes a new state (Ear.tuneId, one per
     46 ms measurement), as the spec's display does; animation frames in between only run the in-tune hold and the
     voice prompt. Its "nothing heard" state is the tracker's too: it already holds a string's last reading while the
     string rings and drops it when the string is gone, so the screen adds no hold of its own (the 0.6 s quietT hold
     stays for the YIN engine, which has none). dt then counts time between measurements, for the hint timer. */
  let seenId=-1,specT=0,guide=null;
  /* the last Tighten/Loosen. When the string fades or the tracker drops a reading, the instruction stays (the line
     hides) for a few seconds with "pluck again", instead of falling back to "Pluck a string" with no hint */
  function off(cs,s){const a=Math.abs(cs);guide={w:cs<0?'Tighten':'Loosen',s,low:cs<0,t:performance.now()};
    paint(cs,s,guide.w,`${tnDir(cs)} · turn the ${name(s)} peg ${a>100?'':'a little'}`.trim(),'off');}
  function idle(s,fallback){if(guide&&performance.now()-guide.t<4000&&(auto||guide.s===pick)){paint(null,guide.s,guide.w,'Pluck again','hold');return;}
    guide=null;paint(null,auto?null:s,fallback,'','idle');}
  function loop(t){raf=requestAnimationFrame(loop);if(fin)return;let dt=lastT?Math.min(.1,(t-lastT)/1000):0;lastT=t;
    if(lockT>0&&!ending&&Ear.tuneStr!==lockS)lockT=0;
    if(lockT>0){lockT-=dt;paint(0,lockS,'In tune',lesson?'':'Pluck the next string','done');if(lockT<=0&&ending){fin=true;stop();el.render();paint(0,lockS,null,'','done');}return;}
    if(Voice.loud()&&Voice.last===sayIn){paint(null,target(),'Listen first, then pluck.','');seenId=-1;return;}
    const spec=Ear.tunerEngine==='spec';
    if(spec){if(Ear.tuneId===seenId&&seenId>=0)return;seenId=Ear.tuneId==null?-1:Ear.tuneId;dt=specT?Math.min(.25,t/1000-specT):0;specT=t/1000;}
    const f=Ear.tuneStr!=null?Ear.tuneF:null;
    if(!f&&spec){prog=Ear.tuneProg||0;const s=target();c=null;idle(s,s!=null&&!auto?`Pluck the open ${name(s)} string`:'Pluck a string');return;}
    if(!f){quietT+=dt;if(Ear.tunerEngine==='spec')prog=Ear.tuneProg||0;else if(quietT>.6)prog=Math.max(0,prog-dt*.5);const s=target();
      const hold=quietT<.6&&c!=null;paint(hold?c:null,hold?s:(auto?null:s),hold?null:(s!=null&&!auto?`Pluck the open ${name(s)} string`:'Pluck a string'),hold?null:'',hold?(prog>0?'in':'off'):'idle');return;}
    quietT=0;hadRead=true;if(el.hideHow)el.hideHow();
    /* the string: Ear decides it from the first readings of a pluck and keeps it for the whole ring */
    if(Ear.tunePluckN!==pluckN||Ear.tuneStr!==det){pluckN=Ear.tunePluckN;if(Ear.tuneStr!==det){c=null;prog=0;}det=Ear.tuneStr;}
    const tgt=target();
    /* A string picked by hand that is far out of tune reads as its neighbour. Within 3.5 semitones of the picked
       string (neighbours are 4 or 5 apart) it is the picked string, out of tune: say which way to go. Further,
       it really is another string. */
    if(tgt!=null&&det!==tgt){prog=Math.max(0,prog-dt);
      const f0=Ear.tuneF;let far=null;
      if(!auto&&f0){let cs=1200*Math.log2(f0/tnHz(TUNE_MIDI[tgt]));while(cs>600)cs-=1200;while(cs<-600)cs+=1200;if(Math.abs(cs)<=350)far=cs;}
      if(far!=null){c=far;off(far,tgt);return;}
      c=null;paint(null,det,`That's the ${name(det)} string`,`Pluck the ${name(tgt)} string (${['6th','5th','4th','3rd','2nd','1st'][tgt]})`,'wrong');return;}
    const cents=Ear.tuneCents;
    /* v43: the tracker (TunerSpec) owns the in-tune decision: its counter advances once per measurement (46 ms) while
       the smoothed cents sit inside the string's tolerance (12 low E, 10 D, 7 the rest) and success is 16 in a row
       (0.74 s). The screen only shows it. The green zone is drawn as wide as the tolerance. */
    if(Ear.tunerEngine==='spec'&&Ear.tuneTol!=null){const tol=Ear.tuneTol,a=Math.abs(cents);c=cents;prog=Ear.tuneProg||0;
      const zn=q('.tn2-zone'),zw=(tnPos(tol)-50)*2;if(zn&&zn.dataset.tol!==String(tol)){zn.dataset.tol=String(tol);zn.style.width=zw+'%';}
      if(det===doneS&&pluckN===doneAtk&&a<tol+3){paint(c,det,'In tune',auto&&!lesson?'Pluck the next string':'','done');return;}
      if(Ear.tuneOk){celebrate(det);return;}
      if(a<tol){offT=0;guide=null;paint(c,det,'Let it ring','','in');return;}
      offT=a>12?offT+dt:0;if(offT>1.6&&lesson){offT=0;hint(c<0?'tune_low':'tune_high');}
      off(c,det);return;}
    c=c==null?cents:c+(cents-c)*(1-Math.exp(-dt/.09));
    const a=Math.abs(c),inZone=a<=TN_IN||(prog>0&&a<=TN_KEEP);
    /* the string just tuned, still ringing from the same pluck: it stays tuned (no second chime) while it holds */
    if(det===doneS&&pluckN===doneAtk&&a<=TN_KEEP){paint(c,det,'In tune',auto&&!lesson?'Pluck the next string':'','done');return;}
    if(inZone){prog=Math.min(1,prog+dt/TN_FILL);offT=0;guide=null;paint(c,det,'Let it ring','','in');if(prog>=1)celebrate(det);return;}
    prog=Math.max(0,prog-dt*.8);offT=a>12?offT+dt:0;if(offT>1.6&&lesson){offT=0;hint(c<0?'tune_low':'tune_high');}
    off(c,det);}
  if(lesson&&!Voice.off()){said=performance.now();Voice.play(sayIn);}
  (async()=>{if(!Mic.active){const ok=await Mic.start();if(!ok){const m=q('.tn2-msg');if(m)m.textContent=micWhy();const sb=q('.tn2-sub');if(sb)sb.textContent='You can tune with any tuner, then skip.';return;}ours=true;}
    want0={...Ear.want,lean:!!Ear.want.lean};Ear.want.tuner=true;Ear.want.pitch=false;Ear.want.lean=true;Ear.tune=null;Ear.tuneF=null;raf=requestAnimationFrame(loop);})();
  return el;}
const TN_TICK='<svg viewBox="0 0 16 16"><path d="M3.5 8.4l3 3 6-6.6" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
