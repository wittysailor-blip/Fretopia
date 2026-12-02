"""Play-along with REAL guitar recordings: real strums (4 guitars, quiet and noisy rooms) are placed on the beat of a
chord song at known times and fed to the app's microphone. Checks scoring, wrong-chord rejection and timing.

The recordings are the University of Liège guitar chord set (jim2012Chords: 10 chords x 200 strums), used here
only for testing. Point CHORDS_DIR at its Guitar_Only folder.
Run: CHORDS_DIR=/path/to/Guitar_Only python3 tests/real_play_test.py
"""
import asyncio, os, sys, random
import numpy as np, scipy.io.wavfile as W
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(__file__))
import mic_test as M

DIR = os.environ.get('CHORDS_DIR', '/home/claude/ds/sk/jim2012Chords/Guitar_Only')
KEY = {'A': 'a', 'Am': 'am', 'Bm': 'bm', 'C': 'c', 'D': 'd', 'Dm': 'dm', 'E': 'e', 'Em': 'em', 'F': 'f', 'G': 'g'}


def strum(name, rng, room):
    files = sorted(os.listdir(os.path.join(DIR, KEY[name])), key=lambda f: int(''.join(c for c in f if c.isdigit())))
    pool = files[:100] if room == 'quiet' else files[100:]
    sr, x = W.read(os.path.join(DIR, KEY[name], rng.choice(pool)))
    x = x.astype(np.float32) / 32768
    if x.ndim > 1: x = x.mean(1)
    x = np.interp(np.arange(0, len(x), sr / M.SR), np.arange(len(x)), x)  # to the test's 48 kHz
    a = np.abs(x); att = int(np.argmax(a > a.max() * .25))                 # where the strum's attack is
    return x / (a.max() + 1e-9) * .5, att


def render(info, rng, room='quiet', swap=None, shift=0.0, jitter=0.0):
    beat = 60 / info['bpm']; lead = 4 * beat + .08
    total = lead + max(n['s'] + n['b'] for n in info['notes']) * beat + 2.5
    out = np.zeros(int(total * M.SR)); truth = []
    for n in info['notes']:
        name = swap.get(n['ch'], n['ch']) if swap else n['ch']
        x, att = strum(name, rng, room)
        t = lead + n['s'] * beat + shift + rng.uniform(-jitter, jitter); i = int(t * M.SR) - att
        x = x[:int(n['b'] * beat * M.SR) + att]                               # the next chord stops this one
        out[max(0, i):i + len(x)] += x[max(0, -i):max(0, -i) + len(out[max(0, i):i + len(x)])]; truth.append(t - lead - n['s'] * beat)
    out += np.random.default_rng(1).standard_normal(len(out)) * .002
    return out, total


async def main():
    if not os.path.isdir(DIR): print('Set CHORDS_DIR to the Guitar_Only folder of the guitar chord recordings'); sys.exit(2)
    M.SMP = M.wav_samples(); httpd, url = M.serve(); fails = 0
    cases = [('c-gcd', 'real G C D, quiet room', {}, (85, 100)),
             ('c-gcd', 'real G C D, noisy room', {'room': 'noisy'}, (80, 100)),
             ('c-emg', 'real Em G, noisy room', {'room': 'noisy'}, (80, 100)),
             ('c-gcd', 'strummed 120 ms late', {'shift': .12}, (70, 100)),
             ('c-gcd', 'strummed 100 ms early', {'shift': -.10}, (70, 100)),
             ('c-gcd', 'uneven timing ±80 ms', {'jitter': .08}, (75, 100)),
             ('c-emg', 'wrong chords Am for Em, C for G', {'swap': {'Em': 'Am', 'G': 'C'}}, (0, 15)),
             ('c-gcd', 'wrong chords Em for G, Am for C', {'swap': {'G': 'Em', 'C': 'Am'}, 'only_not': 'D'}, (0, 20)),
             ('c-emg', 'minor/major swapped (E for Em)', {'swap': {'Em': 'E'}, 'only': 'Em', 'maxhits': 1}, (0, 50))]
    if os.environ.get('ONLY'): cases = [c for c in cases if os.environ['ONLY'] in c[1]]
    async with async_playwright() as p:
        for sid, label, o, (lo, hi) in cases:
            rng = random.Random(label)  # each case picks its own strums, so running one case alone hears the same audio
            info = await M.song_info(p, url, 'guitar', sid)
            sig, total = render(info, rng, o.get('room', 'quiet'), o.get('swap'), o.get('shift', 0), o.get('jitter', 0))
            f = os.path.join(M.CACHE, f'real_{sid}.wav'); W.write(f, M.SR, (np.clip(sig, -1, 1) * 32767).astype(np.int16))
            args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-audio-capture={f}%noloop', '--autoplay-policy=no-user-gesture-required']
            b = await p.chromium.launch(args=args); c = await b.new_context(permissions=['microphone']); pg = await c.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(url); await pg.wait_for_timeout(900)
            await pg.evaluate("localStorage.setItem('fretopia.lat','0.000')")
            await pg.evaluate(f"(()=>{{openHome('guitar');const s=HOME.cat.find(x=>x.id==='{sid}');Player.open(s,HOME.cat);Player.mode='mic';Player.wait=false;Player.guide=false;Player.opts();Player.pad();"
                              "window._lags=[];const h=Player.hitMic;Player.hitMic=function(n,off){if(!n.judged)window._lags.push((this.t-n.start)/this.bps());return h.call(this,n,off);};})()")
            await pg.click('#plPlay'); await pg.wait_for_timeout(int(total * 1000) + 1500)
            r = await pg.evaluate("({lags:window._lags,notes:Player.notes.filter(n=>!n.rest).map(n=>({c:n.chord,s:n.state,sc:n.score,off:n.off}))})")
            await b.close()
            notes = r['notes']
            if o.get('only'): notes = [n for n in notes if n['c'] == o['only']]
            if o.get('only_not'): notes = [n for n in notes if n['c'] != o['only_not']]
            pct = round(sum(n['sc'] or 0 for n in notes) / max(1, len(notes)) * 100)
            lags = sorted(r['lags']); med = lags[len(lags) // 2] if lags else None
            offs = [n['off'] for n in notes if n['off'] is not None]; moff = sorted(offs)[len(offs) // 2] if offs else None
            hits = sum(n['s'] == 'hit' for n in notes)
            ok = lo <= pct <= hi and not errs and hits <= o.get('maxhits', 99); fails += not ok
            print(f"{'PASS' if ok else 'FAIL'}  {label:34} score {pct:>3}%  (expected {lo}-{hi}{', at most %d hit' % o['maxhits'] if 'maxhits' in o else ''})"
                  + (f"  rated {med*1000:.0f} ms after the line" if med is not None and lo >= 50 else '')
                  + (f"  measured timing {moff*1000:+.0f} ms" if moff is not None and lo >= 50 else '')
                  + '  ' + ' '.join(f"{n['c']}:{(n['s'] or '-')[0]}" for n in notes) + (f'  errors {errs}' if errs else ''), flush=True)
    httpd.shutdown(); print(f"\n{len(cases) - fails} of {len(cases)} passed"); sys.exit(1 if fails else 0)


if __name__ == '__main__':
    asyncio.run(main())
