"""'What chord is this?' screen: real strums through the fake mic; the screen must name each one.
Uses the guitar chord recordings (jim2012Chords) like real_play_test.py. Run: CHORDS_DIR=... python3 tests/chord_check_test.py"""
import asyncio, os, sys, random
import numpy as np, scipy.io.wavfile as W
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(__file__))
import mic_test as M
import real_play_test as R

ORDER = ['G', 'C', 'D', 'Em', 'Am', 'E', 'A', 'Dm', 'F', 'Bm']


async def main():
    if not os.path.isdir(R.DIR): print('Set CHORDS_DIR'); sys.exit(2)
    M.SMP = M.wav_samples(); httpd, url = M.serve(); rng = random.Random('chord-check'); gap = 2.2
    out = np.zeros(int((len(ORDER) * gap + 3) * M.SR))
    for i, ch in enumerate(ORDER):
        x, att = R.strum(ch, rng, 'quiet' if i % 2 == 0 else 'noisy'); s = int((1.5 + i * gap) * M.SR) - att
        x = x[:int(gap * M.SR)]; out[s:s + len(x)] += x
    out += np.random.default_rng(1).standard_normal(len(out)) * .002
    f = os.path.join(M.CACHE, 'chord_check.wav'); W.write(f, M.SR, (np.clip(out, -1, 1) * 32767).astype(np.int16))
    args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-audio-capture={f}%noloop', '--autoplay-policy=no-user-gesture-required']
    async with async_playwright() as p:
        b = await p.chromium.launch(args=args); c = await b.new_context(permissions=['microphone'], viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        pg = await c.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(url); await pg.wait_for_timeout(900)
        # Also replay Em through the stricter path. Whether the live glide
        # detector flags this attack varies with capture timing.
        await pg.evaluate("""() => {
            const recognize = ccRecognize;
            window.flaggedEm = false;
            ccRecognize = (rd, target, fit, before, voice) => {
                const result = recognize(rd, target, fit, before, voice);
                if (result?.heard === 'Em') {
                    const flagged = recognize(rd, target, fit, before, true);
                    window.flaggedEm = flagged?.heard === 'Em' && !flagged.counts;
                }
                return result;
            };
            openHome('guitar');
            openChordCheck();
            document.querySelector('[data-t="G"]').click();
        }""")
        await pg.wait_for_timeout(int((len(ORDER) * gap + 2.5) * 1000))
        log = await pg.evaluate("CC.log.slice().reverse().map(r=>r.heard||'Not sure')")
        counts = await pg.evaluate("CC.log.slice().reverse().map(r=>r.counts)")
        flagged_em = await pg.evaluate('window.flaggedEm')
        await pg.screenshot(path=os.path.join(M.CACHE, 'chord_check.png'))
        if os.environ.get('DETAIL'): print(await pg.evaluate("JSON.stringify(CC.log.slice().reverse().map(r=>[+r.t0.toFixed(2),r.n,r.heard,r.rank.map(x=>x.name+':'+x.sim.toFixed(2)).join(' ')]))"))
        await b.close()
    httpd.shutdown()
    heard = [x.replace('♯', '#') for x in log]
    right = sum(1 for a, h in zip(ORDER, heard) if a == h)
    print('played:', ' '.join(ORDER)); print('heard: ', ' '.join(heard)); print(f'{right} of {len(ORDER)} named right', errs or '')
    wrong_counted = [ORDER[i] for i, c in enumerate(counts) if c and i > 0]
    print('testing G: G', 'counts' if counts and counts[0] else 'does NOT count', '· other chords counted as G:', wrong_counted or 'none')
    print('Em with voice flag:', flagged_em)
    ok = flagged_em and right >= 8 and len(heard) == len(ORDER) and not errs and counts and counts[0] and len(wrong_counted) <= 1
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    asyncio.run(main())
