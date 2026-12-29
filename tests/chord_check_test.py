"""'What chord is this?' screen: real strums through the fake mic; the screen must name each one.
Uses the guitar chord recordings (jim2012Chords) like real_play_test.py. Run: CHORDS_DIR=... python3 tests/chord_check_test.py
Conditions, each 10 strums: at least 9 named right and none named wrong (CASE=<name> runs one). One noisy-room Em
recording is sometimes heard as talking through the phone filter; the speech guard is kept on purpose.
  normal       the recordings as they are, alternating quiet and noisy rooms
  phone        a phone's built-in mic: little below 200 Hz or above 7 kHz
  quiet        a tenth of the level: a phone a metre or two away
  clipping     four times the level: a strum close to a phone, clipping its mic
  stale-gate   a play-along with the song on the speaker left a high level gate behind
  laptop-room  a laptop's mic a metre away in an ordinary room: as much echo as direct sound, no low end
  no-fit       the per-string fit never arrives (a browser where its worker fails): chroma alone must still name chords
"""
import asyncio, os, sys, random
import numpy as np, scipy.io.wavfile as W
from scipy.signal import butter, sosfilt
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(__file__))
import mic_test as M
import real_play_test as R

ORDER = ['G', 'C', 'D', 'Em', 'Am', 'E', 'A', 'Dm', 'F', 'Bm']
CASES = {'normal': {}, 'phone': {'phone': 200}, 'quiet': {'level': .1}, 'clipping': {'level': 4},
         'stale-gate': {'level': .3, 'gate': .05},
         'laptop-room': {'room': .6, 'wet': 1.0, 'phone': 200, 'level': .25},
         'no-fit': {'nofit': 1}}
GAP = 2.2


def audio(c):
    rng = random.Random('chord-check')
    out = np.zeros(int((len(ORDER) * GAP + 3) * M.SR))
    for i, ch in enumerate(ORDER):
        x, att = R.strum(ch, rng, 'quiet' if i % 2 == 0 else 'noisy'); s = int((1.5 + i * GAP) * M.SR) - att
        x = x[:int(GAP * M.SR)]; out[s:s + len(x)] += x
    if c.get('room'):  # a room's echo: decaying noise with this RT60 (seconds), mixed at the direct sound's level
        rng = np.random.default_rng(7); n = int(c['room'] * M.SR); t = np.arange(n) / M.SR
        ir = rng.standard_normal(n) * 10 ** (-3 * t / c['room']); ir[0] = 0
        wet = np.convolve(out, ir)[:len(out)]; out = out + wet / (np.sqrt(np.mean(wet ** 2)) + 1e-12) * np.sqrt(np.mean(out ** 2)) * c.get('wet', 1)
    if c.get('phone'): out = sosfilt(butter(4, [c['phone'] / (M.SR / 2), 7000 / (M.SR / 2)], 'band', output='sos'), out)
    out *= c.get('level', 1)
    out += np.random.default_rng(1).standard_normal(len(out)) * c.get('noise', .002)
    return np.clip(out, -1, 1)


def lcs(a, b):
    d = [[0] * (len(b) + 1) for _ in range(len(a) + 1)]
    for i in range(len(a)):
        for j in range(len(b)): d[i + 1][j + 1] = d[i][j] + 1 if a[i] == b[j] else max(d[i][j + 1], d[i + 1][j])
    return d[-1][-1]


async def run(p, url, name, c):
    f = os.path.join(M.CACHE, 'chord_check.wav'); W.write(f, M.SR, (audio(c) * 32767).astype(np.int16))
    args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-audio-capture={f}%noloop', '--autoplay-policy=no-user-gesture-required']
    b = await p.chromium.launch(args=args); ctx = await b.new_context(permissions=['microphone'], viewport={'width': 390, 'height': 844}, device_scale_factor=2)
    pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(url); await pg.wait_for_timeout(900)
    await pg.evaluate(f"""() => {{
        {f"Mic.gate={c['gate']};" if c.get('gate') else ''}
        {"window.__nofit=true;" if c.get('nofit') else ''}
        // the worker never answers a fit request (what a browser whose worker fit fails looks like)
        if (window.__nofit) {{ const start = Hear.start.bind(Hear); Hear.start = function(...a) {{ start(...a); const w = this.worker; if (w) {{ const post = w.postMessage.bind(w); w.postMessage = (m, tr) => m && m.t === 'voicing' ? undefined : post(m, tr); }} }}; }}
        const recognize = ccRecognize;
        // Also replay Em through the stricter path: whether the live glide detector flags it varies with timing.
        ccRecognize = (rd, target, fit, before, voice) => {{
            const result = recognize(rd, target, fit, before, voice);
            (window.recs = window.recs || []).push([rd.length, !!fit, !!voice, result?.heard || null, result?.sure || false, (result?.rank || []).slice(0, 3).map(x => x.name + ':' + (x.sim || 0).toFixed(2)).join(' ')]);
            if (result?.heard === 'Em') window.flaggedEm = recognize(rd, target, fit, before, true)?.heard === 'Em';
            return result;
        }};
        openHome('guitar'); openChordCheck();
    }}""")
    await pg.wait_for_timeout(int((len(ORDER) * GAP + 2.5) * 1000))
    heard = [x.replace('♯', '#') for x in await pg.evaluate("CC.log.slice().reverse().map(r=>r.heard)")]
    ui = await pg.evaluate("({chips:!!document.querySelector('.cc .cc-chip'),big:document.querySelector('#ccBig')?.textContent,gate:Mic.gate})")
    flagged = await pg.evaluate('window.flaggedEm')
    if os.environ.get('DETAIL'): print(await pg.evaluate('JSON.stringify(window.recs)'), await pg.evaluate('document.querySelector("#ccSub").textContent'))
    if name == 'normal': await pg.screenshot(path=os.path.join(M.CACHE, 'chord_check.png'))
    await b.close()
    right = lcs(ORDER, heard); wrong = len(heard) - right
    ok = right >= len(ORDER) - 1 and wrong == 0 and not errs and not ui['chips'] and (name != 'normal' or flagged)
    print(f"{'PASS' if ok else 'FAIL'}  {name:11} {right} of {len(ORDER)} named, {wrong} wrong   heard: {' '.join(heard)}"
          + (f"   Em with voice flag: {flagged}" if name == 'normal' else '') + (f"   errors {errs[:2]}" if errs else ''), flush=True)
    return ok


async def main():
    if not os.path.isdir(R.DIR): print('Set CHORDS_DIR'); sys.exit(2)
    M.SMP = M.wav_samples(); httpd, url = M.serve()
    custom = {k: float(os.environ[e]) for k, e in [('level', 'LEVEL'), ('phone', 'PHONE'), ('gate', 'GATE'), ('noise', 'NOISE'), ('room', 'ROOM'), ('wet', 'WET')] if os.environ.get(e)}
    cases = {'custom': custom} if custom else {k: v for k, v in CASES.items() if not os.environ.get('CASE') or k == os.environ['CASE']}
    async with async_playwright() as p:
        results = [await run(p, url, k, v) for k, v in cases.items()]
    httpd.shutdown(); print(f"\n{sum(results)} of {len(results)} conditions passed"); sys.exit(0 if all(results) else 1)


if __name__ == '__main__':
    asyncio.run(main())
