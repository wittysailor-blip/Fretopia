/* ================= Crosstalk cancellation inside the recognition worker (Fretopia XT test build) =================
   The C++ engine (crosstalk/xt.cpp, compiled to WebAssembly) sits between the microphone spectrum and the recogniser:
   raw microphone magnitudes A and the aligned playback magnitudes P go in; the working spectrum W feeds the first
   salience pass and A stays for the second (spec §11). Only playback the app itself renders (everything through its
   master output) can be cancelled; a YouTube video plays in YouTube's player, so there is no reference for it.
   App-specific decisions (not recovered behaviour) are marked ADAPTER. */
function XTWorkerModule(){return function create(b64,maxDev){
  const bin=atob(b64),bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
  const X=new WebAssembly.Instance(new WebAssembly.Module(bytes),{}).exports;
  X.xt_init(44100,maxDev);
  const MB=X.xt_dim(3),N=X.xt_dim(0),CH=8192;
  const buf=(k,len)=>new Float32Array(X.memory.buffer,X.xt_buf(k),len);
  /* ADAPTER: one analysis rate. The playback tap runs at the AudioContext rate; it is brought to 44.1 kHz with the same
     linear resampler the app already uses for the microphone (the reference's rate converter is unresolved, U07). */
  function Resampler(){this.frac=0;this.prev=0;}
  Resampler.prototype.run=function(x,sr){if(sr===44100)return{y:x,shift:0};const step=sr/44100,o=[];let p=this.frac;const shift=p/sr;
    while(p<x.length-1){const k=Math.floor(p),z=p-k,a=k<0?this.prev:x[k],b=x[k+1];o.push(a+(b-a)*z);p+=step;}this.frac=p-x.length;this.prev=x[x.length-1];return{y:Float32Array.from(o),shift};};
  const st={pend:[],front:true,on:true,written:0,lastTp:null,rl:new Resampler(),rr:new Resampler(),fallback:0,lat:{lag:0,rel:0,code:1},frames:0,applied:0};
  const api={
    /* known playback: both channels saved, then summed to mono by the engine (§3.2); tp is the block's end time (ns) */
    playback(l,r,t0,sr){const a=st.rl.run(l,sr),b=st.rr.run(r,sr),n=Math.min(a.y.length,b.y.length);if(!n)return;
      const start=t0+a.shift;let at=0;while(at<n){const k=Math.min(CH,n-at);buf(4,k).set(a.y.subarray(at,at+k));buf(5,k).set(b.y.subarray(at,at+k));
        at+=k;const tp=Math.round((start+at/44100)*1e9);if(X.xt_play_write(k,tp)){st.written+=k;st.lastTp=tp;}}},
    /* microphone samples (already at 44.1 kHz) into the latency estimator, then one update (§8.3-§8.6) */
    mic(x,t0){if(st.lastTp==null)return;let at=0;while(at<x.length){const k=Math.min(CH,x.length-at);buf(6,k).set(x.subarray(at,at+k));X.xt_lat_add_mic(k);at+=k;}
      const end=Math.round((t0+x.length/44100)*1e9),code=X.xt_lat_update(end,st.lastTp),lag=X.xt_lat_last(0),rel=X.xt_lat_last(1);st.lat={lag,rel,code};
      /* ADAPTER (U06): every native tuple goes to the managed handler with threshold 0.15 (the native reliability
         threshold), cadence T = 1 s and audible = accepted; rejected tuples carry negative reliability and are refused */
      X.xt_est_report(lag,rel,.15,code===0?1:0,end);},
    /* one analysis frame: x = the 4,096 microphone samples, tm = frame end (ns). Writes raw A over Mraw[0..1136) and the
       working spectrum into C; above bin 1136 the app's own spectrum is unchanged (its whitening stops at bin 1135). */
    frame(x,tm,Mraw,C){buf(0,N).set(x);X.xt_mic_spectrum();const A=buf(1,MB);for(let k=0;k<MB;k++)Mraw[k]=A[k];C.set(Mraw);
      const ref=st.written>=N&&st.lastTp!=null&&Math.abs(tm-st.lastTp)<1e9,est=X.xt_est_ticks(),useEst=est>=0,rt=useEst?est:st.fallback;
      let applied=false,level=null,sA=0,sW=0;
      if(st.on&&ref){X.xt_align(tm,rt);level=X.xt_cancel();const W=buf(3,MB);for(let k=0;k<MB;k++){C[k]=W[k];sA+=A[k];sW+=W[k];}applied=true;st.applied++;}
      else for(let k=0;k<MB;k++)sA+=A[k];
      st.frames++;
      /* the noise-handling front end (C++): whitening, harmonic salience, boost, noise floor, note levels, mic levels.
         Working pass = W when cancelled this frame, else A; raw pass = A */
      let front=null;
      if(st.front){X.xt_front_process(applied?1:0);const fb=(k,n)=>new Float32Array(X.memory.buffer,X.xt_front_buf(k),n).slice(),FN=X.xt_front_dim(1),FK=X.xt_front_dim(2);
        front={m0:X.xt_front_dim(0),N:FN,K:FK,notes:fb(20,FN),raw:fb(21,FN),V:fb(22,FK),f3:fb(23,FN),ms:X.xt_front_level(0),ml:X.xt_front_level(1),fol:X.xt_front_level(2)};}
      /* note recognition (C++, the pitch / note spec): the frame goes into the 201-frame history at its centre time
         (end minus half the 4,096-sample duration, in 100 ns ticks), then every queued note whose window has passed is
         decided on the first frame at which its onset window has closed and its tonal window is in (its floor is that frame's). ADAPTER: residual/total levels are the canceller's when it
         ran, else the microphone level for both (a diagnostic only) */
      let xn=null;
      if(front){const DUR2=464399,c=Math.round(tm/100)-DUR2;let rA,rT;if(applied){rA=level;rT=X.xt_raw_rms();}else{let q=0;for(let k=0;k<MB;k++)q+=A[k]*A[k];rA=rT=Math.sqrt(q/MB);}
        X.xt_notes_push(c,rA,rT);const latest=X.xt_notes_stat(0);
        if(st.pend.length){const keep=[];for(const p of st.pend){if(latest<p.h){keep.push(p);continue;}
            new Float64Array(X.memory.buffer,X.xt_ev_in(),32).set(p.v);if(X.xt_ev_try()<0){keep.push(p);continue;}const o=new Float64Array(X.memory.buffer,X.xt_ev_out(),32);
            (xn||(xn=[])).push({id:p.id,acc:o[0]===1,reason:o[1],level:o[2],u:o[3],v:o[4],t1:o[5],t2:o[6],er:o[7],dyn:o[8],nm:o[9],fr:o[10],ft:o[11],cand:o[12],conf:o[13],onset:o[14]/1e7,attack:o[15]/1e7,comp:o[16]===1,onsetOK:o[17]===1,floorOK:o[18]===1,at:latest/1e7});}
          st.pend=keep;}}
      return{front,xn,applied,ref,level,rawRms:applied?X.xt_raw_rms():null,sumA:sA,sumW:applied?sW:sA,rtMs:rt/1e4,rtFrom:useEst?'estimate':'app',
        lagMs:st.lat.lag*1000,rel:st.lat.rel,code:st.lat.code,past:X.xt_stat(2),future:X.xt_stat(3),on:st.on};},
    /* ADAPTER: playback discontinuity (seek, pause, restart): the recovered aligner reset, so stale playback history is
       never paired with new microphone frames (§10 ResetAudioBufferReadAndWritePointers, which also resets latency fills) */
    resetPlayback(){X.xt_reset_aligner();st.written=0;st.lastTp=null;st.rl=new Resampler();st.rr=new Resampler();},
    /* ADAPTER: audio route change: a new acoustic path, so the response histories, correlations and estimate restart too */
    route(){api.resetPlayback();X.xt_reset_response();X.xt_reset_correlations();X.xt_reset_estimate();},
    micGap(){X.xt_reset_lat_buffers();},
    setOn(on){st.on=!!on;},
    /* the front end: on by default in XT; the reduction neighbourhood (chords (1,1), single guitar notes (2,3)) and the
       pitch range (a chart pitch above 83 raises the top) */
    setFront(on){st.front=!!on;},
    /* a charted single note to decide (v = the 21 event inputs, see xt_api.cpp); queued until its window has passed */
    noteEvent(id,v){const b=new Float64Array(X.memory.buffer,X.xt_ev_in(),32);b.fill(0);b.set(v);st.pend=st.pend.filter(p=>p.id!==id);st.pend.push({id,v:Float64Array.from(v),h:X.xt_ev_horizon()});},
    /* song restart: the frame history and stable-pitch state start again (the floor is kept, as in the reference) */
    notesReset(){X.xt_notes_reset();st.pend=[];},
    setReduction(l,r){X.xt_front_reduction(l,r);},
    setRange(hi){X.xt_front_range(40,64,hi|0);st.pend=[];},
    /* ADAPTER: the non-adapting round trip (§9.1): the app's own latency figure, in 100 ns ticks */
    setFallback(sec){st.fallback=Math.round(Math.max(0,sec)*1e7);}};
  return api;};}
