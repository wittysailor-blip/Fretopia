
/* ================= inside the Fretopia Android app =================
   The Android app injects `FretopiaNative` (a WebView message listener limited to the app's own origin).
   When it is there, the microphone comes from the native PlayChord audio-input engine (AudioRecord mono at the
   phone's own rate, 48,000 Hz where it opens else 44,100, from the rawest source the phone offers; ordered blocks
   numbered from 0 per session) instead of getUserMedia. The rate comes with the mic state; everything here uses it.
   Blocks arrive as ArrayBuffers: 4 float64 header values [generation, firstOutputFrame, count, discontinuity]
   Timing v2 appends 4 doubles [firstMonotonicMs, hardware, revision, queuedMonotonicMs] to that header,
   followed by `count` float32 samples. Older WebViews get the same bytes as base64 text prefixed "A:". */
const NATIVE = (() => {
  const b = window.FretopiaNative;
  if (!b || typeof b.postMessage !== 'function') return null;
  const RATE = 44100; // only until a session reports its rate
  const N = {
    bridge: b, gen: 0, next: -1, gaps: 0, blocks: 0, frames: 0, anchor: null, attached: false, api: null, rate: RATE, src: null, fxOff: '', dropped: 0, capCh: 1, pickCh: null, pickDecided: false,
    waiters: [], resumeWanted: false, out: null, outDest: null, files: {},
    send(o) { try { b.postMessage(JSON.stringify(o)); } catch (e) {} },
    settle(r) { const w = this.waiters; this.waiters = []; w.forEach(f => f(r)); },
    timed: false, offsetFloor: Infinity, serial: 0, probe: null, sync: null, revision: 0, stale: 0, interrupted: false,
    probeClock(now) {
      if (!this.timed || (this.probe && now - this.probe.start < 250)) return;
      if (this.sync && now - this.sync.at < 1000) return;
      this.probe = { id: ++this.serial, start: now };
      this.send({ t: 'clock', id: this.serial });
    },
    clockReply(m) {
      const p = this.probe;
      if (!p || p.id !== m.id || !Number.isFinite(m.ms)) return;
      this.probe = null;
      const now = performance.now(), rtt = now - p.start;
      if (rtt < 0 || rtt > 20) return;
      if (!this.sync || rtt <= this.sync.rtt || now - this.sync.at >= 3000)
        this.sync = { at: now, rtt, offset: p.start + rtt / 2 - m.ms };
    },
    audibleTime(ms, now) {
      let s;
      try { s = ctx.getOutputTimestamp && ctx.getOutputTimestamp(); } catch (e) {}
      if (s && s.contextTime > 0 && Math.abs(now - s.performanceTime) < 150) {
        const present = s.contextTime + (now - s.performanceTime) / 1000;
        if (present <= ctx.currentTime + .01 && present >= ctx.currentTime - .5)
          return s.contextTime + (ms - s.performanceTime) / 1000;
      }
      return ctx.currentTime + (ms - now) / 1000 - (ctx.baseLatency || 0) - (ctx.outputLatency || 0);
    },
    useHardware(on) {
      if (!!Ear.hardwareTiming === on) return;
      if (on) { this.legacyLat = Ear.lat; Ear.lat = 0; }
      else Ear.lat = this.legacyLat;
      Ear.hardwareTiming = on;
    },
    interrupt(lost) {
      if (this.interrupted) return;
      this.interrupted = true;
      this.anchor = null;
      if (lost) this.gaps++;
      this.gapStart = lost ? (this.lastEnd ?? ctx.currentTime) : null;
      Hear.stop();
      Mic.hist = [];
      Player.captureGap(this.gapStart);
    },
    fresh() {
      if (this.attached && !this.interrupted && performance.now() - this.lastDelivery > 200) this.interrupt(true);
      if (this.interrupted && this.gapStart != null) Player.excludeGap(this.gapStart, ctx.currentTime);
      return this.attached && !this.interrupted;
    },
    audio(buf) {
      const header = this.timed ? 64 : 32;
      if (!this.attached || buf.byteLength < header) return;
      const h = new Float64Array(buf, 0, header / 8), gen = h[0], first = h[1], count = h[2];
      if (gen !== this.gen || !Number.isSafeInteger(first) || first < 0 || !Number.isSafeInteger(count) ||
          count <= 0 || !Number.isSafeInteger(first + count) || header + count * 4 !== buf.byteLength ||
          (h[3] !== 0 && h[3] !== 1) || first < this.next) return;
      if (this.timed && (!Number.isFinite(h[4]) || !Number.isFinite(h[7]) || (h[5] !== 0 && h[5] !== 1) ||
          !Number.isSafeInteger(h[6]) || h[6] < 1 || h[6] < this.revision)) return;
      const now = performance.now(), endFrame = first + count;
      this.probeClock(now);
      const sync = this.timed && this.sync && now - this.sync.at < 5000 ? this.sync : null;
      if (this.timed) this.offsetFloor = Math.min(this.offsetFloor, now - h[7]);
      const queuedAge = this.timed ? now - h[7] - (sync ? sync.offset : this.offsetFloor) : 0;
      const hardware = !!sync && h[5] === 1;
      const endMs = hardware ? h[4] + count * 1000 / this.rate + sync.offset : 0;
      const lost = !!h[3] || first !== Math.max(0, this.next);
      const revision = this.timed ? h[6] : 0;
      this.next = endFrame;
      if (queuedAge > 200 || queuedAge < -15 || (hardware && (now - endMs > 200 || endMs > now + 15))) {
        this.stale++; this.interrupt(true); return;
      }
      if (lost || (this.blocks && (hardware !== !!Ear.hardwareTiming || revision !== this.revision)))
        this.interrupt(lost);
      this.useHardware(hardware);
      this.revision = revision;
      const disc = this.interrupted;
      if (disc) {
        if (this.gapStart != null) Player.excludeGap(this.gapStart, ctx.currentTime);
        Ear.attachNative(this.rate);
        this.interrupted = false;
      }
      Ear.captureRevision = revision;
      const x = new Float32Array(buf, header, count);
      let end;
      if (hardware) end = this.audibleTime(endMs, now);
      else {
        const cand = ctx.currentTime - endFrame / this.rate;
        this.anchor = this.anchor == null ? cand : Math.min(this.anchor + .00002, cand);
        end = this.anchor + endFrame / this.rate;
      }
      this.lastDelivery = now;
      this.lastEnd = end - Ear.lat;
      this.blocks++; this.frames += count;
      Ear.push(x, end, disc);
      if (this.out) { try { this.out.port.postMessage(x.slice()); } catch (e) {} }
    },
    control(m) {
      if (m.t === 'clock') { this.clockReply(m); return; }
      if (m.t === 'mic-state') {
        if (!Number.isSafeInteger(m.gen) || m.gen < this.gen) return;
        if (m.gen !== this.gen) {
          if (this.attached) this.interrupt(true);
          this.useHardware(false);
          this.gen = m.gen; this.next = -1; this.anchor = null; this.gaps = this.blocks = this.frames = 0;
          this.offsetFloor = Infinity; this.revision = 0; this.probe = this.sync = null; this.attached = this.interrupted = false;
          this.lastDelivery = performance.now(); this.lastEnd = null;
        }
        this.timed = m.timing === 2;
        if (this.timed && m.rate) this.probeClock(performance.now());
        if (m.state === 'STARTING' || m.state === 'OPENING' || m.state === 'READY') {
          if (m.rate) { this.src = m.src || null; this.fxOff = m.fxOff || ''; this.capCh = m.capCh || m.channels || 1; this.api = m.api || 'audiorecord'; this.pickCh = m.pickCh != null ? m.pickCh : null; this.pickDecided = !!m.pickDecided; if (m.dropped != null) this.dropped = m.dropped; if (m.rate !== this.rate && this.attached) this.attached = false; this.rate = m.rate; if (this.out) try { this.out.port.postMessage({ rate: m.rate }); } catch (e) {} }
          // attach once the session's format is known (READY and STARTING carry it; OPENING doesn't yet)
          if (!this.attached && m.state !== 'OPENING') { Ear.attachNative(this.rate); this.attached = true; }
        } else if (m.state === 'RUNNING') {
          Mic.echoReal = typeof m.echo === 'boolean' ? m.echo : null;
          if (!this.attached) { if (m.rate) this.rate = m.rate; Ear.attachNative(this.rate); this.attached = true; }
          if (m.dropped != null) this.dropped = m.dropped;
          this.settle({ ok: true });
        } else if (m.state === 'STOPPED' || m.state === 'FAILED') {
          if (this.attached) this.interrupt(true);
          this.attached = false;
          const err = m.error ? m.error : null;
          if (this.waiters.length) this.settle({ ok: false, err: err || 'other' });
          if ((Mic.active && Mic.native) || Ear.active) {
            if (document.hidden) this.resumeWanted = true;
            if (err) Mic.err = err;
            Mic.release();
          }
        }
      } else if (m.t === 'file-done') {
        toast(m.ok ? (m.action === 'save' ? 'Saved to Downloads' : 'Shared') : 'That didn’t work. Try again.');
      } else if (m.t === 'resume') {
        if (this.resumeWanted) { this.resumeWanted = false; Mic.start().then(ok => { if (ok && $('#player')) Player.msg('Listening'); }); }
      }
    },
    /* a MediaStream track made from the native samples (for clips), resampled to the context rate */
    track() {
      if (!this.outDest) {
        const code = `class S extends AudioWorkletProcessor{constructor(){super();this.N=65536;this.r=new Float32Array(this.N);this.w=0;this.p=-1;this.R=${this.rate};this.step=this.R/sampleRate;
          this.port.onmessage=e=>{const d=e.data;if(d.rate){this.R=d.rate;this.step=d.rate/sampleRate;this.p=-1;return;}for(let k=0;k<d.length;k++)this.r[(this.w+k)%this.N]=d[k];this.w+=d.length;if(this.p<0)this.p=Math.max(0,this.w-Math.round(this.R*.05));if(this.w-this.p>this.R*0.4)this.p=this.w-this.R*0.1;};}
          process(_,o){const out=o[0][0];for(let k=0;k<out.length;k++){if(this.p>=0&&this.p+1<this.w){const i=Math.floor(this.p),f=this.p-i;out[k]=this.r[i%this.N]*(1-f)+this.r[(i+1)%this.N]*f;this.p+=this.step;}else out[k]=0;}return true;}}
          registerProcessor('fretopia-native-src',S);`;
        this.outDest = ctx.createMediaStreamDestination();
        ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'application/javascript' }))).then(() => {
          this.out = new AudioWorkletNode(ctx, 'fretopia-native-src', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
          this.out.connect(this.outDest);
        }).catch(() => {});
      }
      return this.outDest.stream.getAudioTracks()[0];
    },
    /* hand a recorded clip to Android to share or save */
    async sendFile(blob, name, action) {
      const bytes = new Uint8Array(await blob.arrayBuffer()), id = Date.now().toString(36), CH = 384 * 1024;
      this.send({ t: 'file-begin', id, name, mime: blob.type || 'video/mp4', size: bytes.length });
      for (let o = 0; o < bytes.length; o += CH) {
        let s = ''; const part = bytes.subarray(o, Math.min(bytes.length, o + CH));
        for (let i = 0; i < part.length; i += 0x8000) s += String.fromCharCode.apply(null, part.subarray(i, i + 0x8000));
        this.send({ t: 'file-chunk', id, d: btoa(s) });
      }
      this.send({ t: 'file-end', id, action });
    },
  };
  const fromB64 = s => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };
  const onMsg = ev => {
    const d = ev.data;
    if (typeof d === 'string') {
      if (d.length > 2 && d[0] === 'A' && d[1] === ':') N.audio(fromB64(d.slice(2)));
      else { try { N.control(JSON.parse(d)); } catch (e) {} }
    } else if (d instanceof ArrayBuffer) N.audio(d);
  };
  try { b.addEventListener('message', onMsg); } catch (e) { b.onmessage = onMsg; }
  document.documentElement.classList.add('in-app');
  N.send({ t: 'hello', timing: 2 });
  return N;
})();

if (NATIVE) {
  Ear.attachNative = function (rate) {
    this.endFilter(); this.setup(); this.ring.fill(0); this.lastOnset = -1; this.level = this.rms = 0; this.sr = rate; this.w = 0; this.next = 4096; this.endW = 0; this.flux = []; this.fluxT = []; this.bands = []; this.onsets = []; this.vons = []; this.viv = []; this.vgl = [];
    this.held = null; this.nfloor = 0; this.tune = null; this.tuneF = null; this.tunerPitch = null; this.tuneRef = null; this.tFloor = 0; this.tLv = null; this.tuneStr = null; this.tuneCents = null; this.tVotes = []; this.tFar = null; this.tQuietT = null; this.tPrev = null; this.tPluckRaw = null; this.tLock = null; this.tHist = []; this.tPend = null; this.tCandT = null; this.tsReset(); this.pitch = null; this.pitchHistory = []; this.chroma = null; this.prevL.fill(0); this.hopN = 0; this.src = this.node = this.sink = null; this.active = true;
    Hear.start(rate, S.inst);
    if(Player.running&&Player.mode==='mic'&&!Player.listen)Player.configureInput();
  };
  Mic.start = async function () {
    if (this.active) return true;
    this.err = null; this.echoReal = null; ac();
    try { if (ctx.state !== 'running') await ctx.resume().catch(() => {}); } catch (e) {}
    if (localStorage.getItem('fretopia.lat') == null) Ear.lat = clamp((ctx.outputLatency || 0) + (ctx.baseLatency || 0) + .02, .02, .25);
    const r = await new Promise(res => { NATIVE.waiters.push(res); NATIVE.send({ t: 'mic-start', timing: 2, echo: !!this.echo }); setTimeout(() => res({ ok: false, err: 'other' }), 12000); });
    if (!r.ok) { this.err = r.err || 'other'; this.release(); return false; }
    this.hist = []; this.active = true; this.native = true; this.echoOn = !!this.echo; return true;
  };
  /* local teardown only (the engine has already stopped or is being told to) */
  Mic.release = function () {
    NATIVE.useHardware(false); Ear.captureRevision = 0;
    NATIVE.sync = NATIVE.probe = null;
    Ear.detach(); NATIVE.attached = false; this.active = false; this.native = false; this.hist = []; this.level = 0; this.stream = null;
    if (NATIVE.waiters.length) NATIVE.settle({ ok: false, err: this.err || 'other' });
  };
  Mic.stop = function () { NATIVE.resumeWanted = false; NATIVE.send({ t: 'mic-stop' }); this.release(); };
  // the app stops capture in the background; bring it back when it's visible again
  document.addEventListener('visibilitychange', () => { if (document.hidden && Mic.active) NATIVE.resumeWanted = true; });
}

/* the system back button inside the app: close what's on top, else step back through the screens */
function nativeBack() {
  if ($('#sheet')) { closeSheet(); return true; }
  if ($('#player')) { Player.close(); return true; }
  if (typeof PUI !== 'undefined' && PUI.stack.length) { popScreen(); return true; }
  const vis = ['home', 'picker'].find(id => !$('#' + id).hidden);
  if (vis === 'home' && HS.q) { HS.q = ''; renderHome(); return true; } // first Back clears the search box
  if (vis === 'picker') { Flow.go(S.onboarded && S.inst ? 'home' : 'landing'); return true; }
  return false;
}
function openMicCheck() { if (NATIVE) { if (Mic.active) Mic.stop(); NATIVE.send({ t: 'open-mic-check' }); } }

/* Keep the screen on while Fretopia is open and in front, in browsers and the home-screen app (Screen Wake Lock).
   The Android app keeps it on natively. The lock drops when the tab is hidden, so it is asked for again on return,
   and on any tap in case the browser wanted a tap first. */
const Awake = {
  lock: null,
  async on() {
    if (NATIVE || this.lock || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    try { this.lock = await navigator.wakeLock.request('screen'); this.lock.addEventListener('release', () => { this.lock = null; }); }
    catch (e) { this.lock = null; }
  },
};
document.addEventListener('visibilitychange', () => Awake.on());
['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, () => Awake.on(), { passive: true }));
Awake.on();
