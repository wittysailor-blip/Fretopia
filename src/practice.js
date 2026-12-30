// This function runs in a dedicated guitar lesson worker. The controller
// supplies the production Player methods and audio factory, never DOM code.
function runGuitarLesson(){
  const p=Player,results=[],hop=new Float32Array(256);
  let filled=0,first=true,calibrated=false,clean=0,ready=false,warming=false;
  const floor=[];
  let epoch;
  function finish(n,state,reason){
    if(n.judged)return;
    n.judged=true;
    const {eventId,verdict,cs,cw,points,signedErrorNs}=n;
    results.push({eventId,state,reason,verdict,cs,cw,points,signedErrorNs,
      credit:p.credits.get(eventId),heard:p.chordHeard});
  }
  Object.assign(p,{
    credits:new Map(),guitarPending:[],guitarViews:[],clicks:[],key:'guitar',mode:'mic',
    pops:{push({txt,n}){results.push({eventId:n.eventId,hint:txt});}},
    hitMic(n){finish(n,'hit');},
    missMic(n){
      const reason=n.reason||(n.captureGap?'GAP':null);
      finish(n,reason?'demo':'miss',reason);
    },
    noCredit(n,reason){
      if(p.wait&&reason!=='TARGET')results.push({eventId:n.eventId,retry:reason});
      else finish(n,'demo',reason);
    },
    noteMissing(){}
  });
  function analyse(end){
    if(warming)p.t=-1;
    else if(!p.wait)p.t=p.beatAt(end-Ear.lat);
    if(!ready){
      if(hop.every(x=>Number.isFinite(x)&&Math.abs(x)<.999))clean+=hop.length;
      else clean=0;
      ready=clean>=Math.ceil(88*256*Ear.sr/44100);
    }
    Ear.push(hop,end,first);
    first=false;
    if(p.t<0){
      if(Ear.rms!=null&&!p.clicks.some(t=>end>=t-.02&&end<t+.18)&&floor.length<4096)floor.push(Ear.rms);
    }else if(!calibrated){
      calibrated=true;
      if(floor.length>=5&&p.backing){
        // The song plays on the speaker through the count-in: put the gate above its level and
        // treat quiet attacks as the song (the play-along rule on the main thread, v49).
        floor.sort((a,b)=>a-b);
        const med=floor[floor.length>>1];
        Mic.gate=Math.min(.06,Math.max(.006,2.5*med));p.bleed=med>.006;Ear.want.backing=true;
      }else if(floor.length>=5){
        floor.sort((a,b)=>a-b);
        const level=floor[Math.floor(floor.length*.1)];
        Mic.gate=Math.min(.02,Math.max(.004,3*level));
        if(p.kind==='tab')Ear.tabPitchMinRms=Math.max(.0006,1.8*(Ear.filter?.filtered?level:floor[Math.floor(floor.length*.5)]));
      }
    }
    if(!ready||warming){
      for(const a of Ear.attacks.list)a.claimed=true;
      Hear.take();
      return;
    }
    const target=p.waitTarget;
    p.guitarTick(target&&!target.judged?target:null);
    p.expireGuitar(end-Ear.lat);
  }
  self.onmessage=({data:m})=>{
    if(m.init){
      epoch=m.epoch;
      Object.assign(p,m.init);
      Ear.setup();
      Object.assign(Ear,{active:true,sr:m.sr,attackEpoch:epoch-2,
        want:{lesson:true,pitch:true,chroma:p.kind==='chords',voice:p.kind==='chords'?'chords':'notes',backing:!!p.backing}});
      Hear.ok=true;Hear.sr=m.sr;
      Hear.fallback({sr:m.sr,gen:Hear.gen,profile:'guitar'});
      Ear.configureFilter('room');
      Mic.gate=m.gate;Mic.native=m.native;
      return;
    }
    if(m.epoch!==epoch)return;
    warming=m.warming;
    if(m.clock)p.clock=m.clock;
    p.clicks=m.clicks;
    p.speed=m.speed;
    p.lastAudio=m.end;
    if(p.wait){
      p.t=m.beat;
      p.waitTarget=p.notes[m.target]||null;
      if(p.waitTarget)p.waitTarget.waitSince=m.since;
    }
    Ear.lat=m.lat;Ear.hardwareTiming=m.hardware;Ear.captureRevision=m.revision;
// Transport packets may split any hop. A fixed internal hop prevents
// extra samples in a large packet from changing an earlier decision.
    for(let i=0;i<m.pcm.length;){
      const count=Math.min(hop.length-filled,m.pcm.length-i);
      hop.set(m.pcm.subarray(i,i+count),filled);
      filled+=count;i+=count;
      if(filled!==hop.length)continue;
      filled=0;
      analyse(m.end-(m.pcm.length-i)/Ear.sr);
    }
    const view=Hear.last;
    const timing=view&&{quality:view.quality,revision:view.revision,seq:view.seq};
    const pending=p.guitarPending.map(({n})=>n.eventId);
    postMessage({epoch,runId:p.runId,passId:p.passId,seq:m.seq,end:m.end,pending,timing,ready,
      results:results.splice(0),rms:Ear.rms,level:Ear.level,pitch:Ear.pitch,held:Ear.held,
      onsets:Ear.takeOnsets()});
  };
}

const Practice={
  epoch:0,worker:null,failed:false,
  source(){
    const methods=['bps','songNs','beatAt','tolerance','owner','matches','pitchError',
      'chordLevel','guitarEvidence','guitarTick','expireGuitar'];
    return "'use strict';\nconst Mic={},now=()=>performance.now();\n"+
      createNoteTracker.toString()+'\n'+
      'const {Ear,Hear,GuitarClock,evenRound,guitarPoints,guitarFrameOK,guitarDecision,guitarHint,chordFit,'+
      'makeFFT,hann,STANDARD_GUITAR,guitarShape,guitarStrengths,CHORD_VOCAB,chordParse,cosSim,'+
      'OUTSIDER_MAX,outsiderRatio,thirdOK}=('+
      createPracticeAudio.toString()+')();\nconst {LiveGuitar}=('+createGuitarDSP.toString()+')();\n'+
      'const Player={'+methods.map(k=>Player[k].toString()).join(',\n')+
      '};\n('+runGuitarLesson.toString()+')();';
  },
  stop(){
    this.epoch++;
    if(this.worker){
      this.worker.terminate();
      Ear.pitch=Ear.held=null;Ear.rms=Ear.level=0;
      Ear.onsets.length=0;Mic.hist=[];
    }
    this.worker=null;this.timing=null;this.warming=false;
    this.pending=[];this.sent=0;this.acked=0;this.clockSent=null;
    this.lastEnd=this.watermark=null;
  },
  gapStart(from){
    if(!this.worker||Player.wait)return from;
    for(const id of this.pending){
      const n=Player.notes[id];
      if(n&&!n.judged){n.captureGap=true;n.reason='GAP';}
    }
    const last=this.watermark;
    return last==null?from:Math.min(from??Infinity,last-Ear.lat-.12);
  },
  start(p,end){
    this.stop();
    const {runId,passId,bpm,kind,wait,speed,hasPoly,t,notes}=p;
    this.warming=t>=-.25;
    if(this.warming){p.clock=null;p.waitTarget=null;}
    this.started=end;
    const backing=!!(p.echoWanted()&&p.backingOn());
    const init={runId,passId,bpm,kind,wait,speed,hasPoly,t,backing,notes:notes.map(n=>{
      const {eventId,rest,judged,start,plans,midi,chord,snd,target,captureGap,reason}=n;
      return {eventId,rest,judged,start,plans,midi,chord,snd,target,captureGap,reason,toleranceMs:p.tolerance(n)*1000};
    })};
    if(!this.url)this.url=URL.createObjectURL(new Blob([this.source()],{type:'text/javascript'}));
    const w=this.worker=new Worker(this.url);
    Hear.stop();
    this.watermark=end;this.rate=Ear.sr;
    w.onmessage=e=>{if(w===this.worker)this.receive(e.data);};
    w.onerror=()=>{if(w===this.worker)this.fail();};
    w.postMessage({epoch:this.epoch,init,sr:Ear.sr,gate:Mic.gate,native:!!Mic.native});
  },
  fail(){
// Preserve the ledger. A worker failure cannot be turned into a miss.
    this.failed=true;
    Player.captureGap(this.watermark);
    this.stop();
    if(!Player.clock)Player.armClock();
    Ear.configureFilter('room');
    Hear.start(Ear.sr,'guitar');
  },
  offer(p,d,end,disc){
    if(!p.running||!p.guitarMic()||p.previewReason()||this.failed||typeof Worker==='undefined')return false;
    if(!p.wait&&!p.clock&&!this.warming)p.armClock();
    const start=end-d.length/Ear.sr;
    if(this.worker&&(disc||this.rate!==Ear.sr||Math.abs(start-this.lastEnd)>.04||
       this.sent-this.acked>=64||end-this.watermark>.5)){
      p.captureGap(this.watermark);
    }
    try{
      if(!this.worker)this.start(p,start);
      const target=p.waitTarget,segment=(p.clock?p.clock.segments[p.clock.segments.length-1]:undefined);
      const clock=segment!==this.clockSent?p.clock:null;
      this.clockSent=segment;this.lastEnd=end;
      const pcm=d.slice();
      this.worker.postMessage({epoch:this.epoch,seq:++this.sent,clock,pcm,end,lat:Ear.lat,
        warming:this.warming,revision:Ear.captureRevision,hardware:Ear.hardwareTiming,clicks:p.clicks,speed:p.speed,
        beat:p.t,target:target?.eventId,since:target?.waitSince},[pcm.buffer]);
      return true;
    }catch(e){this.fail();return false;}
  },
  receive(m){
    const p=Player;
    if(!this.worker||!p.running||!p.guitarMic()||p.previewReason()||m.epoch!==this.epoch||
       m.runId!==p.runId||m.passId!==p.passId||m.seq<=this.acked)return;
    this.timing=m.timing;
    this.acked=m.seq;this.watermark=m.end;this.pending=m.pending;
    if(this.warming&&m.ready){
      this.warming=false;p.lastAudio=ctx.currentTime;p.armClock();
    }
    if(!m.ready&&m.end-this.started>1.5){
      /* the count-in never had half a second of audio that didn't clip the mic. With the song on the speaker that
         is the song itself (a laptop's speakers sit next to its mic), so say so and what fixes it */
      p.pause();p.msg(p.echoWanted()&&p.backingOn()?'The song is too loud for the mic. Turn the volume down or use headphones, then press play.':'Mic overloaded. Play softer or move back, then press play.');return;
    }
    Ear.rms=m.rms;Ear.level=m.level;Ear.pitch=m.pitch;Ear.held=m.held;
    Ear.onsets.push(...m.onsets);
    if(Ear.onsets.length>64)Ear.onsets.splice(0,Ear.onsets.length-64);
    for(const r of m.results){
      const n=p.notes[r.eventId];
      if(!n||n.judged||p.credits.has(r.eventId)||p.wait&&p.waitTarget!==n)continue;
      if(r.hint){p.pops.push({txt:r.hint,t:now(),n});continue;}
      if(r.retry){p.noCredit(n,r.retry);continue;}
      if(n.captureGap||r.state==='demo'){p.noCredit(n,n.reason||r.reason||'GAP');continue;}
      n.verdict=r.verdict;n.reason=null;
      if(r.state==='miss'){p.missMic(n);continue;}
      const c=r.credit;
      if(r.state!=='hit'||!c||c.epoch!==m.epoch||c.eventId!==n.eventId||c.passId!==p.passId||c.runId!==p.runId)continue;
      p.credits.set(n.eventId,c);
      Object.assign(n,{cs:r.cs,cw:r.cw,points:c.points,signedErrorNs:c.signedErrorNs,byMic:c.signedErrorNs==null,
        attackId:c.attackId,attackEpoch:c.epoch,onsetOff:c.offset});
      if(r.heard)p.chordHeard=r.heard;
      p.hitMic(n,c.offset);
    }
  }
};
