"""Tuner guidance: while a string rings out of tune, the screen must say which way to go, on (nearly) every frame.

Each case is a synthetic plucked string (decaying harmonics with a little inharmonicity, a phone mic's low cut and
room noise) whose pitch can change while it rings, the way it does while the player turns the peg. The screen is
sampled every 100 ms; frames while the string is still clearly ringing are judged:
  - the direction word must be shown (Tighten when flat, Loosen when sharp) unless the reading is in tune,
  - the opposite word must never be shown,
  - "Pluck a string" (no guidance at all) must not appear while it rings, from the first reading on,
  - and that first reading comes within 0.8 s of the pluck,
  - the turn arrow shows on the peg whenever Tighten or Loosen does, and there is no Auto chip or accuracy switch.
Run: python3 tests/tuner_guidance_test.py   (build first; uses Chromium's fake mic like tuner_test.py)
"""
import asyncio, os, sys
import numpy as np, scipy.io.wavfile as W
from scipy.signal import butter, lfilter
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(__file__))
import mic_test as M

SR = M.SR
OPEN = {0: 40, 1: 45, 2: 50, 3: 55, 4: 59, 5: 64}          # E2 A2 D3 G3 B3 E4
NAME = {0: 'E', 1: 'A', 2: 'D', 3: 'G', 4: 'B', 5: 'E'}


def pluck(s, cents, dur, level=.3, B=.00015):
    """an open string s whose offset from in tune follows cents(t) (a number or a function of time)"""
    t = np.arange(int(dur * SR)) / SR
    c = cents(t) if callable(cents) else np.full_like(t, cents)
    f0 = 440 * 2 ** ((OPEN[s] - 69 + c / 100) / 12)
    out = np.zeros_like(t)
    for k in range(1, 14):
        fk = f0 * k * np.sqrt(1 + B * k * k)
        if fk[0] > SR / 2 - 500: break
        ph = 2 * np.pi * np.cumsum(fk) / SR
        out += np.sin(ph + k) * (1 / k ** 1.1) * np.exp(-t * (.9 + .35 * k))
    att = np.minimum(1, t / .004)
    out *= att
    b, a = butter(4, 150 / (SR / 2), 'high'); out = lfilter(b, a, out)
    return out / (np.abs(out).max() + 1e-9) * level


REC = {0: 'E2', 1: 'A2', 2: 'D3', 3: 'G3', 4: 'B3', 5: 'E4'}


def real(s, cents, dur, level=.3, low=150):
    """a recorded guitar note for open string s, pitch-shifted by cents, through a mic whose low cut is at `low` Hz
    (a MacBook's built-in mic keeps little below ~200 Hz, so the low strings' fundamentals mostly vanish)"""
    x = W.read(os.path.join(M.CACHE, REC[s] + '.wav'))[1].astype(np.float64) / 32768
    r = 2 ** (cents / 1200); x = np.interp(np.arange(0, len(x) - 1, r), np.arange(len(x)), x)[:int(dur * SR)]
    x = np.pad(x, (0, max(0, int(dur * SR) - len(x))))
    b, a = butter(4, low / (SR / 2), 'high'); x = lfilter(b, a, x)
    return x / (np.abs(x).max() + 1e-9) * level


def case_audio(parts):
    y = np.concatenate([np.zeros(int(.8 * SR))] + parts + [np.zeros(int(.6 * SR))])
    y += np.random.default_rng(5).standard_normal(len(y)) * .0015
    return np.clip(y, -1, 1)


STATE = """(()=>{const r=document.querySelector('.tn2');if(!r)return null;
  return {m:r.querySelector('.tn2-msg').textContent,s:r.querySelector('.tn2-sub').textContent,n:r.querySelector('.tn2-note').textContent,
          acc:!!r.querySelector('.tn2-acc,.tn2-auto'),turn:!!r.querySelector('.tn2-turn.on'),at:Ear.sr&&Ear.w?Ear.w/Ear.sr:null}})()"""


async def watch(p, url, wav, js, secs):
    args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-audio-capture={wav}%noloop', '--autoplay-policy=no-user-gesture-required']
    b = await p.chromium.launch(args=args); c = await b.new_context(permissions=['microphone']); pg = await c.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(url); await pg.wait_for_timeout(700)
    await pg.evaluate("localStorage.setItem('fretopia.lat','0.000');S.inst='guitar';saveS()")
    await pg.evaluate(js)
    rate, data = W.read(wav); dur = len(data) / rate; log = []
    for _ in range(int(secs / .1)):
        await pg.wait_for_timeout(100); st = await pg.evaluate(STATE)
        if st and st['at'] is not None and st['at'] <= dur: log.append((st['at'], st))
    await b.close(); return log, errs


# label, open call, audio parts, string expected, expected word, judged window (seconds into the file)
CASES = [
    ('low E 60 cents flat (auto)', "openTuner([0,1,2,3,4,5],{})", [pluck(0, -60, 4.0)], 'E', 'Tighten', (1.2, 4.0)),
    ('D 45 cents sharp (auto)', "openTuner([0,1,2,3,4,5],{})", [pluck(2, 45, 4.0)], 'D', 'Loosen', (1.2, 4.0)),
    ('A turned up while ringing, -80 to -15 cents (auto)', "openTuner([0,1,2,3,4,5],{})",
     [pluck(1, lambda t: -80 + 65 * np.clip((t - .5) / 2.5, 0, 1), 4.0)], 'A', 'Tighten', (1.2, 3.6)),
    ('G turned down while ringing, +70 to +20 cents (auto)', "openTuner([0,1,2,3,4,5],{})",
     [pluck(3, lambda t: 70 - 50 * np.clip((t - .5) / 2.5, 0, 1), 4.0)], 'G', 'Loosen', (1.2, 3.6)),
    ('A picked by hand, 3 semitones flat', "openTuner([0,1,2,3,4,5],{});document.querySelector('[data-peg=\"1\"]').click()",
     [pluck(1, -300, 4.0)], 'A', 'Tighten', (1.2, 4.0)),
    ('B picked by hand, 2.5 semitones sharp', "openTuner([0,1,2,3,4,5],{});document.querySelector('[data-peg=\"4\"]').click()",
     [pluck(4, 250, 4.0)], 'B', 'Loosen', (1.2, 4.0)),
    ('recorded low E, 50 cents flat, laptop mic (no low end)', "openTuner([0,1,2,3,4,5],{})", [real(0, -50, 4.0, low=220)], 'E', 'Tighten', (1.2, 3.6)),
    ('recorded A, 35 cents sharp, laptop mic, soft', "openTuner([0,1,2,3,4,5],{})", [real(1, 35, 4.0, level=.04, low=220)], 'A', 'Loosen', (1.2, 3.4)),
    ('recorded D, 70 cents flat, quiet room far away', "openTuner([0,1,2,3,4,5],{})", [real(2, -70, 4.0, level=.02, low=180)], 'D', 'Tighten', (1.2, 3.4)),
    ('recorded low E picked by hand, 2 semitones flat, laptop mic', "openTuner([0,1,2,3,4,5],{});document.querySelector('[data-peg=\"0\"]').click()",
     [real(0, -200, 4.0, low=220)], 'E', 'Tighten', (1.2, 3.6)),
    ('recorded G plucked twice while being turned up', "openTuner([0,1,2,3,4,5],{})", [real(3, -60, 2.0, low=200), real(3, -30, 2.4, low=200)], 'G', 'Tighten', (1.2, 4.0)),
    ('high E lesson (one string), 40 cents flat', "openTuner([5],{title:'Tune'})", [pluck(5, -40, 4.0, level=.2)], 'E', 'Tighten', (1.2, 3.6)),
]


async def main():
    httpd, url = M.serve(); fails = 0; d = os.path.join(M.CACHE, 'tuner_guide'); os.makedirs(d, exist_ok=True)
    only = os.environ.get('ONLY')
    async with async_playwright() as p:
        for i, (label, js, parts, string, word, (t0, t1)) in enumerate(CASES):
            if only and only not in label: continue
            wav = os.path.join(d, f'c{i}.wav'); W.write(wav, SR, (case_audio(parts) * 32767).astype(np.int16))
            log, errs = await watch(p, url, wav, js, t1 + 1.6)
            # from the first reading on (it must come within 0.8 s of the pluck at 0.8 s): guidance never drops out
            first = next((t for t, s in log if s['n'] and t >= .8), None)
            late = first is None or first > 1.6
            judged = [s for t, s in log if max(t0, first or t0) <= t <= t1]
            other = 'Loosen' if word == 'Tighten' else 'Tighten'
            said = sum(1 for s in judged if s['m'] == word)
            wrong = sum(1 for s in judged if s['m'] == other)
            blank = sum(1 for s in judged if s['m'] in ('Pluck a string',) or s['m'].startswith('Pluck the open') or s['m'].startswith("That's the"))
            acc = any(s['acc'] for _, s in log)
            arrows = sum(1 for s in judged if s['m'] == word and s['turn'])
            share = said / max(1, len(judged))
            ok = len(judged) >= 8 and share >= .85 and wrong == 0 and blank == 0 and not errs and not acc and not late and arrows == said
            fails += not ok
            seen = []
            for s in judged:
                k = f"{s['n']}:{s['m']}"
                if not seen or seen[-1][0] != k: seen.append([k, 1])
                else: seen[-1][1] += 1
            print(f"{'PASS' if ok else 'FAIL'}  {label:50} '{word}' on {said}/{len(judged)} frames, opposite {wrong}, no guidance {blank}"
                  + ('  accuracy toggle or Auto chip still shown' if acc else '') + (f'  turn arrow on {arrows}/{said}' if arrows != said else '') + (f'  first reading {first and round(first - .8, 2)} s after the pluck' if late else '') + (f'  errors {errs[:2]}' if errs else '')
                  + ('' if ok and not os.environ.get('DETAIL') else '\n      ' + '  '.join(f'{k}×{n}' for k, n in seen)), flush=True)
    httpd.shutdown(); print(f"\n{len(CASES) - fails if not only else 'selected'} passed" if not fails else f"\n{fails} failed"); sys.exit(1 if fails else 0)


if __name__ == '__main__':
    asyncio.run(main())
