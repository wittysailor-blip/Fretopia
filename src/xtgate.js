/* ================= Fretopia XT: §11 local noise gates (PlayChord_Audio_Processing_and_Noise_Handling.md) =================
   Binary32 arithmetic in the stated order (Math.fround on every primitive). The features come from the C++ front end
   in the recognition worker: enhanced NoteSals per note, the published floor's three-bin maximum per note, and
   MicStdCubeRootLong. App decisions (marked ADAPTER) fill parameters the document leaves to the caller. */
const XG={EPS:Math.fround(3.743392066509216e-23),
  /* ADAPTER: EvaluationParameters.Mode is not given for play-along; mode 0 is the documented worked case */
  MODE:0,
  /* ADAPTER: the chord evaluation window is not given; frames from the strum's onset up to 300 ms (the maximum tolerance) */
  CHORD_WINDOW:.3,
  /* ADAPTER: the chord microphone-ratio check applies only "when enabled"; off unless switched on in the XT settings */
  micCheck(){return S.xtMic===true;},
  on(){return S.xtGate!==false;},
  sum(values){const f=Math.fround;let s=0;for(const v of values)s=f(s+v);return s;},
  /* ordinary charted single note: meanTarget from the tonal-start frame through +80 ms, F from the current frame */
  noteGate(meanTarget,F3,j,mode=this.MODE){const f=Math.fround;
    const ratio=f(meanTarget/Math.max(F3,this.EPS));
    const h=Math.min(1,Math.max(0,f(f(40-j)/40)));
    const threshold=mode===0?h*1.6:f(1-h)*1.6+h*1.9;
    return{ok:ratio>threshold,ratio,threshold};},
  meanTarget(values){const f=Math.fround;return f(this.sum(values)/Math.max(values.length,1));},
  /* conventional six-string chord: strings = [{active, ns:[enhanced per frame], ml:[MicStdCubeRootLong per frame], F}] */
  chordGate(strings,micCheck=this.micCheck()){const f=Math.fround,E=this.EPS;let pitched=0;const noise=[],mic=[];
    for(const s of strings){if(!s||!s.active||!s.ns.length){noise.push(0);mic.push(0);continue;}pitched++;
      const Nf=s.ns.length,B=this.sum(s.ns),Q=this.sum(s.ns.map((v,i)=>f(v/Math.max(s.ml[i],E))));
      noise.push(f(B/Math.max(f(f(Nf)*s.F),E)));mic.push(f(Q/f(Nf)));}
    const den=f(Math.max(1,pitched)),chordNoise=f(this.sum(noise)/den),chordMic=f(this.sum(mic)/den);
    return{ok:chordNoise>=1.5&&(!micCheck||chordMic>=Math.fround(1.149999976158142)),chordNoise,chordMic,pitched};}};
