"""Fretopia XT: the crosstalk canceller in the app's normal play-along flow.

The phone speaker → microphone path is built inside the page's own AudioContext, so the real flow runs end to end:
the app plays a demo song's backing through its normal output; that output reaches the "microphone" 80 ms later
at 0.6× (a speaker leaking into the mic); a guitar part (sampled strings) can be added on the mic only. The app's
getUserMedia is pointed at that mixed stream; everything after it is the shipped code: the mic worklet, the output
tap, the recognition worker with the WebAssembly engine, and Player scoring.

Checks:
  - routing: when cancellation is applied, the first salience pass gets W and the second gets raw A; when it's off
    both get A (sums reported by the engine for every frame)
  - backing alone: with cancellation off the song's own chords are credited; with it on, much less
  - guitar + backing, cancellation on: still scored; guitar alone: scored
  - a seek during playback resets the playback history (no stale history paired with new frames)
Run: python3 tests/xt_integration_test.py
"""
import asyncio, os, sys
import numpy as np, scipy.io.wavfile as W
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(__file__))
import mic_test as M

ARR = 'saints-chorus-b'
SETUP = """async(o)=>{ac();if(ctx.state!=='running')await ctx.resume();
  const dest=ctx.createMediaStreamDestination(),d=ctx.createDelay(1),g=ctx.createGain();d.delayTime.value=o.delay;g.gain.value=o.leak;
  ctx.__out.connect(d).connect(g).connect(dest);window.__gbus=ctx.createGain();__gbus.gain.value=o.gtr;__gbus.connect(dest);
  navigator.mediaDevices.getUserMedia=async()=>dest.stream;
  if(o.wav){const buf=await (await fetch(o.wav)).arrayBuffer();window.__gtr=await ctx.decodeAudioData(buf);}
  localStorage.setItem('fretopia.lat','0.000');S.inst='guitar';S.input='mic';S.xt=o.xt;saveS();
  window.__frames=[];const ov=Hear.onView.bind(Hear);Hear.onView=v=>{if(v&&v.xt)__frames.push({a:v.xt.applied,ref:v.xt.ref,w:v.xt.sumW,A:v.xt.sumA,f0:v.fed?v.fed[0]:null,f1:v.fed?v.fed[1]:null,code:v.xt.code,rt:v.xt.rtMs,from:v.xt.rtFrom,t:performance.now()});ov(v);};
  const a=arrOf(o.arr);playArr(a);await new Promise(r=>setTimeout(r,400));
  const P=Player;P.mode='mic';P.wait=false;P.opts();
  const ok=await Mic.start();return ok;}"""
RUN = """async(o)=>{const P=Player;document.querySelector('#plPlay').click();
  /* start the guitar part on beat 0 of the song, on the AudioContext clock */
  if(window.__gtr)await new Promise(res=>{const f=()=>{if(P.running&&P.t>-3.5){const s=ctx.createBufferSource();s.buffer=__gtr;s.connect(__gbus);s.start(ctx.currentTime+(0-P.t)/P.bps()-o.lead);res();}else requestAnimationFrame(f);};f();});
  if(o.seekAt){await new Promise(r=>setTimeout(r,o.seekAt*1000));window.__seekT=performance.now();Parts.seekTo(P,P.t);}
  await new Promise(r=>setTimeout(r,o.ms));
  const notes=P.notes.filter(n=>!n.rest);return{score:Math.round(notes.reduce((s,n)=>s+(n.score||0),0)/notes.length*100),states:notes.map(n=>(n.state||'-')[0]).join(''),
    frames:__frames,seekT:window.__seekT||null,est:Hear.xtLast};}"""


async def main():
    M.SMP = M.wav_samples(); httpd, url = M.serve(); fails = 0
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(); await pg.goto(url); await pg.wait_for_timeout(800)
        info = await pg.evaluate(f"""(()=>{{S.inst='guitar';const a=arrOf('{ARR}'),s=partSong(a),n=Parts.notes(s.part);
          return {{bpm:a.bpm,notes:n.notes.filter(x=>!x.rest).map(x=>({{m:null,ch:x.snd||x.chord,s:x.start,b:x.beats}})),shapes:CHORD_SHAPES}}}})()""")
        await b.close()
        beat = 60 / info['bpm']; lead = .5
        # the guitar part: sampled strums on every chart chord, starting `lead` s before beat 0
        sig, _ = M.render({**info, 'bpm': info['bpm']}, room=False)
        start = int((4 * beat + .08) * M.SR) - int(lead * M.SR)  # mic_test.render puts beat 0 at 4 beats + 80 ms
        sig = sig[start:]
        W.write(os.path.join(M.ROOT, 'tests', '.cache_xt_guitar.wav'), M.SR, (np.clip(sig * .8, -1, 1) * 32767).astype(np.int16))
        total = 4 * beat + max(n['s'] + n['b'] for n in info['notes']) * beat + 1.5
        only = os.environ.get('ONLY')
        cases = [('backing only, cancel off', dict(xt=False, gtr=0), lambda r: r['score'] >= 30),
                 ('backing only, cancel on', dict(xt=True, gtr=0), lambda r: r['score'] <= 15),
                 ('guitar + backing, cancel on', dict(xt=True, gtr=1), lambda r: r['score'] >= 70),
                 ('guitar + backing, cancel off', dict(xt=False, gtr=1), lambda r: True),
                 ('guitar + backing, cancel on, seek at 9 s', dict(xt=True, gtr=1, seekAt=9), lambda r: True)]
        results = {}
        if only: cases = [c for c in cases if only in c[0]]
        for label, o, ok in cases:
            br = await p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
            pg = await br.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(url); await pg.wait_for_timeout(800)
            if os.environ.get('PAGE_JS'): await pg.evaluate(os.environ['PAGE_JS'])
            started = await pg.evaluate(SETUP, {'delay': .08, 'leak': .6, 'gtr': o['gtr'], 'xt': o['xt'], 'arr': ARR, 'wav': 'tests/.cache_xt_guitar.wav' if o['gtr'] else None})
            r = await pg.evaluate(RUN, {'lead': lead, 'ms': int(total * 1000) + 800, 'seekAt': o.get('seekAt')})
            await br.close()
            fr = r['frames']; act = [f for f in fr if f['a']]; off = [f for f in fr if not f['a']]
            # routing: applied frames feed W then A; others feed A twice
            route_ok = all(abs(f['f0'] - f['w']) <= 1e-3 * max(1, f['w']) and abs(f['f1'] - f['A']) <= 1e-3 * max(1, f['A']) for f in act) and \
                       all(abs(f['f0'] - f['f1']) <= 1e-6 * max(1, f['f1']) for f in off)
            removed = 1 - sum(f['w'] for f in act) / max(1e-9, sum(f['A'] for f in act)) if act else 0
            locked = [f for f in fr if f['from'] == 'estimate']
            rt = locked[-1]['rt'] if locked else None
            good = ok(r) and started and route_ok and not errs and (o['xt'] == bool(act))
            extra = ''
            if o.get('seekAt'):
                after = [f for f in fr if f['t'] >= r['seekT']]
                first_ref = next((i for i, f in enumerate(after) if f['ref']), None)
                seek_ok = bool(after) and not after[0]['ref'] and first_ref is not None
                good = good and seek_ok
                extra = f"  after the seek: {first_ref} frames without reference, then cancelling again" if seek_ok else '  SEEK RESET NOT SEEN'
            fails += not good; results[label] = r['score']
            print(f"{'PASS' if good else 'FAIL'}  {label:42} score {r['score']:>3}%  frames {len(fr)} (cancelled {len(act)})"
                  + (f"  spectrum removed {removed*100:.0f}%" if act else '') + (f"  round trip {rt:.0f} ms (estimated)" if rt else '  round trip: app figure')
                  + f"  routing {'ok' if route_ok else 'WRONG'}" + extra + (f"  errors {errs}" if errs else '') + ('' if started else '  MIC DID NOT START'), flush=True)
            if os.environ.get('DETAIL'): print('   ', r['states'])
    httpd.shutdown()
    print(f"\n{len(cases) - fails} of {len(cases)} passed"); sys.exit(1 if fails else 0)


if __name__ == '__main__':
    asyncio.run(main())
