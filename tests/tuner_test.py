"""The tuner (src/tuner.js on Ear's tuner tracker), through Chrome's fake microphone with the app's own recorded guitar
notes, each through a phone-style low cut (2nd-order high-pass at 120 Hz) and a little room noise:
  - each open string 30 cents flat is named as that string and says "Tighten"
  - a low E 5 semitones flat (a very slack string) is still the E string
  - in a lesson tuning G, plucking B says "That's the B string" and never "Tune ..."
  - talking near the phone gives no reading at all
  - a string in tune fills the block and finishes (the peg gets its tick)
  - a low E left to ring for 6 s (beating, through a steep phone low cut) stays the E string in every frame, re-plucked too
  - a soft pluck (-48 dBFS) is still recognised; a soft high e (-50 dBFS) is e, never D (v40)
  - a string far off (260 cents, past the Standard meter's ±2.2 semitones) keeps the pitch line inside the meter, pinned at its end as an arrow (v40, v47)
  - the number under the meter is the signed cents (v84: one display; the Standard/Precise switch is gone)
  - a soft, tuned low E (-50 dBFS) reaches In tune, never Tighten (v42)
  - a soft A plucked while the low E still rings is the A; a soft e under a ringing B is the e (v42)
Run: python3 tests/tuner_test.py
Run with ANDROID=1 to feed every case through a stand-in for the Android app's bridge instead (44,100 Hz PCM16,
BLK-frame binary blocks, default 1,764): ANDROID=1 python3 tests/tuner_test.py   (BLK=480 or 3528 for other phones)
"""
import asyncio, os, sys, numpy as np, scipy.io.wavfile as W
from scipy.signal import butter, lfilter, resample_poly
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mic_test as M

SR = 48000; P = F = 0
NAMES = ['E2', 'A2', 'D3', 'G3', 'B3', 'E4']; LETTER = ['E', 'A', 'D', 'G', 'B', 'E']


def check(ok, label):
    global P, F
    P += bool(ok); F += not ok; print(('PASS ' if ok else 'FAIL ') + label)


def note(n, cents, dur, peak=.3):
    x = W.read(os.path.join(M.CACHE, n + '.wav'))[1].astype(np.float32) / 32768
    idx = np.arange(0, len(x) - 1, 2 ** (cents / 1200)); y = np.interp(idx, np.arange(len(x)), x)[:int(dur * SR)]
    b, a = butter(2, 120 / (SR / 2), 'high'); y = lfilter(b, a, y)
    out = np.zeros(int(dur * SR)); out[:len(y)] = y
    return out / (np.abs(out).max() + 1e-9) * peak


def gap(d=.5): return np.zeros(int(d * SR))


def ringing(n, dur, rms=None, beat=.35, cut=200):
    """a long ring: the note's own decay, slow beating, then a 4th-order phone low cut; scaled to an RMS if given"""
    x = W.read(os.path.join(M.CACHE, n + '.wav'))[1].astype(np.float32) / 32768
    x = np.interp(np.arange(0, len(x) - 1, 1.0), np.arange(len(x)), x)[:int(dur * SR)]
    t = np.arange(len(x)) / SR; x = x * (1 + beat * np.sin(2 * np.pi * 1.3 * t + 1) * np.minimum(1, t / .4))
    b, a = butter(4, cut / (SR / 2), 'high'); x = lfilter(b, a, x)
    out = np.zeros(int(dur * SR)); out[:len(x)] = x
    if rms: out *= rms / (np.sqrt(np.mean(out[:9600] ** 2)) + 1e-12)
    else: out = out / (np.abs(out).max() + 1e-9) * .35
    return out


def write(parts, path):
    y = np.concatenate(parts); y += np.random.default_rng(3).standard_normal(len(y)) * .0012
    W.write(path, SR, (np.clip(y, -1, 1) * 32767).astype(np.int16))


STATE = """(()=>{const r=document.querySelector('.tn2');if(!r)return null;const nd=r.querySelector('.tn2-needle'),mt=r.querySelector('.tn2-meter').getBoundingClientRect(),nb=nd.getBoundingClientRect();
  return {cap:nd.classList.contains('cap'),lo:nd.classList.contains('lo'),inMeter:nb.left>=mt.left-3&&nb.right<=mt.right+3&&nb.left>=0&&nb.right<=innerWidth,m:r.querySelector('.tn2-msg').textContent,
  s:r.querySelector('.tn2-sub').textContent,n:r.querySelector('.tn2-note').textContent,num:(r.querySelector('.tn2-num')||{}).textContent||'',pos:(nb.left+nb.width/2-mt.left)/mt.width,ok:[...r.querySelectorAll('.tn2-peg.ok')].map(b=>+b.dataset.peg),at:Ear.sr&&Ear.w?Ear.w/Ear.sr:null}})()"""


# ANDROID=1: the audio comes through a stand-in for the Android app's bridge instead of the browser mic, in the app's
# exact format: AudioRecord PCM16 at ARATE Hz (sample/32768), blocks of BLK frames (default 1,764 = 40 ms, the usual
# minimum read), each an ArrayBuffer [float64 generation, firstOutputFrame, count, discontinuity] + float32 samples,
# delivered in real time. The page then runs NATIVE / Ear.attachNative exactly as inside the app.
ANDROID = bool(os.environ.get('ANDROID')); BLK = int(os.environ.get('BLK', '1764'))
# ARATE: the capture rate the stand-in reports (48000 = most phones since v46, 44100 = the fallback); DROP=n drops a
# burst of 70 blocks (2.8 s) from block n on, as the bridge does after its 64 in-flight blocks when the page stalls
ARATE = int(os.environ.get('ARATE', '48000')); DROP = int(os.environ.get('DROP', '0'))
FAKE_ANDROID = r"""
(() => { let listener = null, timer = null, gen = 0;
  const deliver = d => setTimeout(() => listener && listener({ data: d }), 0);
  window.FretopiaNative = {
    postMessage(s) { const m = JSON.parse(s);
      if (m.t === 'mic-start') { gen++; const R = __RATE__, st = s => JSON.stringify({ t: 'mic-state', state: s, gen, rate: R, channels: 1, src: 'unprocessed', fxOff: '' });
        deliver(JSON.stringify({ t: 'mic-state', state: 'OPENING', gen })); deliver(st('READY')); deliver(st('STARTING'));
        fetch('/__android.pcm').then(r => r.arrayBuffer()).then(ab => { const pcm = new Int16Array(ab), B = __BLK__; let frame = 0, first = true, nb = 0;
          const t0 = performance.now();
          const tick = () => { const due = Math.floor((performance.now() - t0) / 1000 * R);
            while (frame + B <= due) { const n = Math.min(B, Math.max(0, pcm.length - frame)); const buf = new ArrayBuffer(32 + B * 4), h = new Float64Array(buf, 0, 4), x = new Float32Array(buf, 32, B);
              h[0] = gen; h[1] = frame; h[2] = B; h[3] = 0; for (let i = 0; i < n; i++) x[i] = pcm[frame + i] / 32768;
              frame += B; nb++; if (!(__DROP__ && nb >= __DROP__ && nb < __DROP__ + 70)) deliver(buf); if (first) { first = false; deliver(st('RUNNING')); } } };
          timer = setInterval(tick, 5); }); }
      if (m.t === 'mic-stop') { clearInterval(timer); deliver(JSON.stringify({ t: 'mic-state', state: 'STOPPED', gen })); } },
    addEventListener(t, f) { if (t === 'message') listener = f; } };
})();
"""


def android_pcm(wav):
    import scipy.io.wavfile as W, scipy.signal as SG
    sr, x = W.read(wav); x = x.astype(np.float64) / 32768 if x.dtype == np.int16 else x.astype(np.float64)
    if x.ndim > 1: x = x[:, 0]
    if sr != ARATE: g = np.gcd(ARATE, sr); x = SG.resample_poly(x, ARATE // g, sr // g)
    return np.clip(np.round(x * 32768), -32768, 32767).astype('<i2').tobytes()


async def watch(p, url, wav, js, secs):
    if ANDROID:
        b = await p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required']); c = await b.new_context(viewport={'width': 844, 'height': 390})
        await c.add_init_script(FAKE_ANDROID.replace('__BLK__', str(BLK)).replace('__RATE__', str(ARATE)).replace('__DROP__', str(DROP))); body = android_pcm(wav)
        await c.route('**/__android.pcm', lambda r: r.fulfill(status=200, body=body, headers={'content-type': 'application/octet-stream'}))
        pg = await c.new_page(); errs = []
    else:
        args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-audio-capture={wav}%noloop', '--autoplay-policy=no-user-gesture-required']
        b = await p.chromium.launch(args=args); c = await b.new_context(permissions=['microphone'], viewport={'width': 844, 'height': 390}); pg = await c.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(url); await pg.wait_for_timeout(800)
    if ANDROID: assert await pg.evaluate('typeof NATIVE!=="undefined"&&!!NATIVE'), 'the page did not pick up the Android bridge'
    await pg.evaluate("S.voiceOff=true;" + js)
    log = []
    # Time each reading by the microphone audio received so far (seconds into the test file), not by the wall
    # clock: on a busy machine the page and the fake microphone drift apart by several tenths.
    # Readings after the end of the test file (when Chrome's fake microphone has run out) are not part of the case.
    rate, data = W.read(wav); dur = len(data) / rate
    for i in range(int(secs / .1)):
        await pg.wait_for_timeout(100); st = await pg.evaluate(STATE)
        at = st['at'] if st and st.get('at') is not None and not ANDROID else None
        if at is not None and at > dur: continue
        log.append((at if at is not None else i * .1, st))
    DIAG.append(await pg.evaluate("({worker:!!(Ear.ts&&Ear.ts.worker),lean:!!Ear.want.lean,hops:Ear.hopN,sr:Ear.sr,gaps:typeof NATIVE!=='undefined'&&NATIVE?NATIVE.gaps:0})"))
    await b.close(); return log, errs


DIAG = []  # per watch(): where the tuner engine ran and what else the page analysed


async def main():
    M.SMP = M.wav_samples(); httpd, url = M.serve(); d = os.path.join(M.CACHE, 'tuner'); os.makedirs(d, exist_ok=True)
    async with async_playwright() as p:
        # 1) each string 30 cents flat, one after another (2.4 s each, gaps between), in Auto
        parts = [gap(.6)]
        for n in NAMES: parts += [note(n, -30, 2.4), gap(.5)]
        write(parts, os.path.join(d, 'flat.wav'))
        log, errs = await watch(p, url, os.path.join(d, 'flat.wav'), "openTuner([0,1,2,3,4,5],{})", .6 + 6 * 2.9 + .5)
        g = DIAG[-1]
        check(g['worker'] and g['lean'] and g['hops'] < 5, f"the tuner engine runs in a worker, and nothing else analyses on the page's main thread meanwhile ({g})")
        if ANDROID: check(g['sr'] == ARATE, f"the page runs at the rate the bridge reports ({g['sr']} vs {ARATE})")
        for i, n in enumerate(NAMES):
            # inside each note only (the fake mic's start can shift by a couple of tenths)
            t0 = .6 + i * 2.9 + .6; seen = [s for t, s in log if t0 <= t <= t0 + 1.3 and s and s['m'] in ('Tighten', 'Loosen')]
            right = [s for s in seen if s['n'] == LETTER[i] and s['m'] == 'Tighten']
            check(seen and len(right) >= .9 * len(seen), f'{n} 30 cents flat reads as the {LETTER[i]} string, "Tighten" ({len(right)}/{len(seen)} frames; {seen[0]["s"] if seen else "no reading"})')
            if i == 0:  # the number is the signed cents, -30 cents -> "−30 cents" (±5); the needle 30/220 of 40% left of centre
                lab = [x['num'] for x in right]; pos = [x['pos'] for x in right]
                cents = [int(l.replace('−', '-').split()[0]) for l in lab if l.endswith('cents')]
                check(lab and sum(-35 <= c <= -25 for c in cents) >= .8 * len(lab) and all(.38 < p_ < .5 for p_ in pos), f'a string 30 cents flat shows about −30 cents and the needle about 5% left of centre ({sorted(set(lab))}, pos {min(pos) if pos else 0:.3f}–{max(pos) if pos else 0:.3f})')
        check(not errs, f'no page errors {errs[:1]}')
        # 2) a very slack low E: 5 semitones flat
        write([gap(.6), note('E2', -500, 3)], os.path.join(d, 'slack.wav'))
        log, errs = await watch(p, url, os.path.join(d, 'slack.wav'), "openTuner([0,1,2,3,4,5],{})", 3.4)
        seen = [s for t, s in log if s and s['m'] in ('Tighten', 'Loosen')]
        check(seen and all(s['n'] == 'E' and s['m'] == 'Tighten' for s in seen), f'a low E 500 cents flat still reads as E, "Tighten" ({seen[0]["s"] if seen else "no reading"})')
        # 3) a lesson tuning G: B is named, not corrected; then G in tune fills and finishes
        write([gap(.6), note('B3', 0, 2.6), gap(.6), note('G3', 2, 4.2), gap(1.5)], os.path.join(d, 'lesson.wav'))
        log, errs = await watch(p, url, os.path.join(d, 'lesson.wav'), "openTuner([3],{title:'Tune the G string',onDone(){}})", 9.2)
        during_b = [s for t, s in log if 1.2 <= t <= 3.0 and s]
        check(during_b and all(not s['m'] in ('Tighten', 'Loosen') for s in during_b) and any(s['m'] == "That's the B string" for s in during_b),
              f'tuning G, a plucked B says "That\'s the B string" and never Tighten/Loosen {sorted(set(s["m"] for s in during_b))}')
        check(log[-1][1] and log[-1][1]['m'] == 'G string in tune' and 3 in log[-1][1]['ok'], f'G in tune fills the block and finishes {log[-1][1]}')
        check(not errs, f'no page errors {errs[:1]}')
        # 4) a low E left to ring, then plucked again: never another letter
        write([gap(.5), ringing('E2', 4.2), ringing('E2', 4.2)], os.path.join(d, 'ring.wav'))
        log, errs = await watch(p, url, os.path.join(d, 'ring.wav'), "openTuner([0,1,2,3,4,5],{})", 8.6)
        shown = [s['n'] for t, s in log if s and s['n'] and (s['m'] in ('Tighten', 'Loosen') or s['m'] in ('Let it ring', 'In tune'))]
        check(len(shown) > 40 and set(shown) == {'E'}, f'a low E ringing out (and re-plucked) stays E in every frame ({len(shown)} frames: {sorted(set(shown))})')
        # 5) a soft pluck on each of three strings
        for n, letter in (('E2', 'E'), ('D3', 'D'), ('B3', 'B')):
            write([gap(.6), ringing(n, 2.5, rms=10 ** (-48 / 20), beat=0, cut=150)], os.path.join(d, 'soft.wav'))
            log, errs = await watch(p, url, os.path.join(d, 'soft.wav'), "openTuner([0,1,2,3,4,5],{})", 3.0)
            shown = [s['n'] for t, s in log if s and s['n'] and (s['m'] in ('Tighten', 'Loosen') or s['m'] in ('Let it ring', 'In tune'))]
            check(shown and set(shown) == {letter}, f'a soft {n} pluck (-48 dBFS) is recognised as {letter} ({len(shown)} frames: {sorted(set(shown))})')
        # 5b) a soft high e, the string that read as D at low volume before v40
        for cents in (0, -30):
            write([gap(.6), ringing('E4', 2.5, rms=10 ** (-50 / 20), beat=0, cut=150)] if cents == 0 else [gap(.6), note('E4', cents, 2.5, peak=.012)], os.path.join(d, 'softe.wav'))
            log, errs = await watch(p, url, os.path.join(d, 'softe.wav'), "openTuner([0,1,2,3,4,5],{})", 3.0)
            shown = [s['n'] for t, s in log if s and s['n'] and (s['m'] in ('Tighten', 'Loosen') or s['m'] in ('Let it ring', 'In tune'))]
            check(shown and set(shown) == {'E'}, f'a soft high e ({cents} cents, about -50 dBFS) is the e string, never D ({len(shown)} frames: {sorted(set(shown))})')
        # 5c) far out of tune: the line stays inside the meter, pinned at the low end as an arrow
        write([gap(.6), note('E2', -260, 3)], os.path.join(d, 'far.wav'))   # v47: past the Standard meter's 220-cent end
        log, errs = await watch(p, url, os.path.join(d, 'far.wav'), "openTuner([0,1,2,3,4,5],{})", 3.2)
        far = [s for t, s in log if s and s['m'] == 'Tighten']
        check(far and all(s['cap'] and s['lo'] and s['inMeter'] for s in far), f'a low E 260 cents flat pins the line at the meter\'s low end, on screen ({sum(s["cap"] and s["inMeter"] for s in far)}/{len(far)} frames)')
        # 5d) a soft low E that is in tune: In tune, not Tighten (the reading no longer leans on the upper partials)
        write([gap(.6), ringing('E2', 4.0, rms=10 ** (-50 / 20), beat=.2, cut=150)], os.path.join(d, 'softE.wav'))
        log, errs = await watch(p, url, os.path.join(d, 'softE.wav'), "openTuner([0,1,2,3,4,5],{})", 4.4)
        msgs = [s['m'] for t, s in log if s and s['n'] == 'E']
        check('In tune' in msgs and 'Tighten' not in msgs and 'Loosen' not in msgs, f'a soft low E in tune (-50 dBFS) reaches In tune, never Tighten ({sorted(set(msgs))})')
        # 5e) a second string under one that still rings, both soft
        for first, second, want in (('E2', 'A2', 'A'), ('B3', 'E4', 'E')):
            a1 = ringing(first, 4.0, rms=10 ** (-42 / 20), beat=0, cut=150); a2 = ringing(second, 3.0, rms=10 ** (-46 / 20), beat=0, cut=150)
            mix = np.zeros(int(4.6 * SR)); o1 = int(.6 * SR); o2 = int(1.6 * SR)
            mix[o1:o1 + len(a1)] += a1[:len(mix) - o1]; mix[o2:o2 + len(a2)] += a2[:len(mix) - o2]
            write([mix], os.path.join(d, 'two.wav'))
            log, errs = await watch(p, url, os.path.join(d, 'two.wav'), "openTuner([0,1,2,3,4,5],{})", 4.6)
            after = [s['n'] for t, s in log if s and t > 2.6 and s['n']]
            name = {'A2': 'A', 'E4': 'high e'}[second]
            check(after and after.count(want) >= .8 * len(after) and (second != 'E4' or after[-1] == 'E'), f'a soft {name} plucked while {first[0]} still rings shows {want} ({len(after)} frames: {sorted(set(after))})')
        # Start the next note while the previous success message is visible.
        mix = gap(4.6)
        for i, n in enumerate(('A2', 'D3', 'G3')):
            offset = round((.5 + i * 1.25) * SR)
            x = note(n, 0, 2.5)
            mix[offset:offset + len(x)] += x[:len(mix) - offset]
        write([mix], os.path.join(d, 'neighbours.wav'))
        log, errs = await watch(p, url, os.path.join(d, 'neighbours.wav'), "openTuner([0,1,2,3,4,5],{})", 4.5)
        check(not errs, f'adjacent string changes have no page errors ({errs})')
        for i, want in enumerate('ADG'):
            onset = .5 + i * 1.25
            shown = [s['n'] for t, s in log if s and onset + .45 <= t <= onset + .95 and s['n']]
            check(len(shown) >= 2 and set(shown) == {want}, f'next pluck shows {want} ({shown})')
        # 6) talking near the phone
        sp = [os.path.join('/tmp/speech', f) for f in sorted(os.listdir('/tmp/speech'))] if os.path.isdir('/tmp/speech') else []
        sp = [f for f in sp if f.endswith('.wav')][:2]
        if sp:
            parts = [gap(.5)]
            for f in sp:
                sr, x = W.read(f); x = x.astype(np.float32) / 32768; x = x.mean(1) if x.ndim > 1 else x
                x = resample_poly(x, SR, sr); parts += [x / (np.sqrt(np.mean(x ** 2)) + 1e-9) * .05]
            write(parts, os.path.join(d, 'speech.wav')); dur = sum(len(x) for x in parts) / SR
            log, errs = await watch(p, url, os.path.join(d, 'speech.wav'), "openTuner([0,1,2,3,4,5],{})", min(dur, 24))
            read = [s for t, s in log if s and (s['m'] in ('Tighten', 'Loosen') or s['m'] in ('Let it ring', 'In tune'))]
            check(not read, f'talking for {min(dur, 24):.0f} s gives no reading ({len(read)} frames with one)')
        else:
            print('SKIP talking: no speech recordings in /tmp/speech')
    httpd.shutdown()
    print(f'{P} passed, {F} failed'); sys.exit(1 if F else 0)

asyncio.run(main())
