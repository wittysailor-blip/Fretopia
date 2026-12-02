/* ================= Fretopia XT: crosstalk cancellation test build (main thread) =================
   Taps everything the app plays (its final output node), timestamps it on the AudioContext clock like the
   microphone, and hands it to the recognition worker as the known playback. YouTube can't be tapped: it plays in
   YouTube's own player, so the canceller has no reference for it and the normal raw path runs. */
const XT={build:true,tap:null,mod:false,sink:null,
  on(){return S.xt!==false;},
  set(on){S.xt=!!on;saveS();Hear.post({t:'xton',on:!!on});},
  /* ADAPTER: the app's round-trip figure (its latency calibration), used until the estimator publishes one (§9.1) */
  roundTrip(){return typeof Ear!=='undefined'&&Ear.lat?Ear.lat:(ctx?(ctx.outputLatency||0)+(ctx.baseLatency||0)+.02:.1);},
  async startTap(){if(this.tap||!ctx||!ctx.audioWorklet||!ctx.__out)return;
    try{if(!this.mod){const code=`class T extends AudioWorkletProcessor{constructor(){super();this.l=new Float32Array(1024);this.r=new Float32Array(1024);this.n=0;}
        process(i){const c=i[0]||[],L=c[0],R=c[1],len=L?L.length:128;for(let k=0;k<len;k++){this.l[this.n]=L?L[k]:0;this.r[this.n]=R?R[k]:0;this.n++;
          if(this.n===1024){this.port.postMessage({l:this.l,r:this.r,t:currentTime+(k+1)/sampleRate},[this.l.buffer,this.r.buffer]);this.l=new Float32Array(1024);this.r=new Float32Array(1024);this.n=0;}}return true;}}
        registerProcessor('fretopia-xt-tap',T);`;
        await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code],{type:'application/javascript'})));this.mod=true;}
      if(this.tap)return;
      /* channelCountMode max: a mono output arrives as one channel (right = 0), so the engine's L+R sum doesn't double it */
      const node=new AudioWorkletNode(ctx,'fretopia-xt-tap',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],channelCount:2,channelCountMode:'max',channelInterpretation:'speakers'});
      const sink=ctx.createGain();sink.gain.value=0;node.connect(sink).connect(ctx.destination);ctx.__out.connect(node);
      node.port.onmessage=e=>{const d=e.data;Hear.pushPlayback(d.l,d.r,d.t-1024/ctx.sampleRate,ctx.sampleRate);};
      this.tap=node;this.sink=sink;Hear.post({t:'lrt',s:this.roundTrip()});}catch(e){this.err=String(e);}},
  stopTap(){try{this.tap&&ctx.__out.disconnect(this.tap);this.tap&&this.tap.disconnect();this.sink&&this.sink.disconnect();}catch(e){}if(this.tap)this.tap.port.onmessage=null;this.tap=null;this.sink=null;},
  /* the noise-handling front end (C++): on by default; A/B switch for testing */
  frontOn(){return S.xtFront!==false;},
  setFront(on){S.xtFront=!!on;saveS();Hear.post({t:'xtfront',on:!!on});},
  red:[1,1],hi:0,
  /* App. B reduction neighbourhood and pitch range for what is being played (ADAPTER: chosen per song, not per event):
     chords (four or more strings) (1,1); single guitar notes (2,3); the range top follows the chart's highest pitch */
  configureFor(kind,notes){this.red=kind==='tab'?[2,3]:[1,1];let hi=0;if(kind==='tab'&&notes)for(const n of notes)if(n.midi!=null&&n.midi>hi)hi=n.midi;this.hi=hi;
    Hear.post({t:'xtred',l:this.red[0],r:this.red[1]});Hear.post({t:'xtrange',hi});},
  /* a seek, restart or pause: the playback history restarts (stale history must never meet new microphone frames) */
  playbackJump(){Hear.post({t:'pbreset'});},
  route(){Hear.post({t:'route'});},
  /* a status pill: what the canceller is doing right now */
  pill(){let el=$('#xtpill');if(!el){el=document.createElement('div');el.id='xtpill';el.className='xtpill';document.body.appendChild(el);}
    const x=Hear.xtLast,live=Hear.ok&&x;
    if(!live){el.textContent='XT';el.title='Crosstalk test build';el.className='xtpill';return;}
    const removed=x.applied&&x.sumA>0?Math.round((1-x.sumW/x.sumA)*100):0;
    el.className='xtpill'+(x.applied?' on':'');
    el.textContent=!x.on?'XT off':!x.ref?'XT · no app audio':`XT ${removed}% · ${Math.round(x.rtMs)} ms ${x.rtFrom==='estimate'?'est':'app'}`;}};
setInterval(()=>{try{XT.pill();if(Hear.ok)Hear.post({t:'lrt',s:XT.roundTrip()});}catch(e){}},500);
if(navigator.mediaDevices&&navigator.mediaDevices.addEventListener)navigator.mediaDevices.addEventListener('devicechange',()=>XT.route());
try{document.title='Fretopia XT';}catch(e){}

/* a backing loop played by the app (so the canceller has its audio): for the chord test screen */
const XTLoop={timer:0,i:0,seq:['G','C','D','Em'],bpm:84,
  start(){ac();this.stop();XT.playbackJump();const beat=60/this.bpm;let next=ctx.currentTime+.15;this.i=0;
    const tick=()=>{while(next<ctx.currentTime+.4){const ch=this.seq[Math.floor(this.i/4)%this.seq.length],t=next,sh=CHORD_SHAPES[ch];
        if(sh)sh.map((f,k)=>f<0?null:OPEN[k]+f).filter(x=>x!=null).forEach((m,k)=>guitarNote(m,this.i%4===0?.3:.18,(t-ctx.currentTime)+k*.012,beat*.95));
        this.cur=ch;this.i++;next+=beat;}};
    tick();this.timer=setInterval(tick,100);},
  stop(){clearInterval(this.timer);this.timer=0;this.cur=null;},
  get on(){return!!this.timer;}};
