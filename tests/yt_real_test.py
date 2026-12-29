"""YouTube play-along with REAL guitar strums (the same recordings as tests/real_play_test.py).

tests/yt_sync_test.py checks the video clock with strums built from single-note samples. This test puts real
strums of the jim2012Chords set (used only for testing) on the beat of a YouTube part, with the video replaced by
the same stand-in that reports its position four times a second. Cases:
  - player in time, song on headphones            -> scored
  - player in time, the song also on the speaker  -> still scored; the app hears the song in the mic
  - only the song on the speaker, nobody playing  -> must not score
  - wrong chords (Em for G, Am for C) with the song on the speaker -> must not score

Run: CHORDS_DIR=/path/to/Guitar_Only python3 tests/yt_real_test.py   (build first)
"""
import asyncio, os, sys, random
import numpy as np, scipy.io.wavfile as W
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(__file__))
import mic_test as M
import real_play_test as R
import yt_sync_test as Y

# the beginner Saints chorus, one downstroke per beat, with its chords mapped onto the recorded set
EASY = {'G7': 'G', 'C7': 'C', 'Fmaj7': 'F'}
ADD = """(()=>{const a=arrOf('saints-chorus-b');PS.arrs['yt-real']={...a,id:'yt-real',seed:false,
  ev:a.ev.map(e=>({...e,c:(%s)[e.c]||e.c}))};})()"""


async def run(p, url, wav, out):
    args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-audio-capture={wav}%noloop', '--autoplay-policy=no-user-gesture-required']
    b = await p.chromium.launch(args=args); c = await b.new_context(permissions=['microphone']); pg = await c.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(url); await pg.wait_for_timeout(900)
    await pg.evaluate(f"localStorage.setItem('fretopia.lat','0.000');S.inst='guitar';S.input='mic';S.out='{out}';saveS()")
    await pg.evaluate(ADD % str(EASY).replace("'", '"'))
    await pg.evaluate("playArr(arrOf('yt-real'))"); await pg.wait_for_timeout(500)
    await pg.evaluate(Y.FAKE)
    await pg.evaluate("(()=>{window._lags=[];const h=Player.hitMic;Player.hitMic=function(n,off){if(!n.judged)window._lags.push((this.t-n.start)/this.bps());return h.call(this,n,off);};})()")
    total = await pg.evaluate('(Player.total+4)*60/Player.bpm')
    await pg.click('#plPlay'); await pg.wait_for_timeout(int(total * 1000) + 1800)
    r = await pg.evaluate("""({lags:window._lags,bleed:!!Player.bleed,
      notes:Player.notes.filter(n=>!n.rest).map(n=>({c:n.chord,s:n.state,sc:n.score,why:n.reason||n.verdict?.reason||''}))})""")
    await b.close(); r['errs'] = errs; return r


async def main():
    if not os.path.isdir(R.DIR): print('Set CHORDS_DIR to the Guitar_Only folder of the guitar chord recordings'); sys.exit(2)
    M.SMP = M.wav_samples(); httpd, url = M.serve(); fails = 0
    async with async_playwright() as p:
        info = await Y.info(p, url)
        info['notes'] = [{**n, 'ch': EASY.get(n['ch'], n['ch'])} for n in info['notes']]
        beat = 60 / info['bpm']
        player, total = R.render(info, random.Random('yt-real'))
        wrong, _ = R.render(info, random.Random('yt-real-wrong'), swap={'G': 'Em', 'C': 'Am'})
        # the recording on the phone's speaker, as in yt_sync_test: the chords from the count-in, quieter and duller
        lead = {**info, 'notes': [{'m': None, 'ch': info['notes'][0]['ch'], 's': -4 + k, 'b': 1} for k in range(4)] + info['notes']}
        song, _ = M.render({**lead, 'notes': [{**n, 's': n['s'] + 4} for n in lead['notes']]}, room=True, level=.25)
        song = np.convolve(song, np.ones(6) / 6, 'same') * .3 * float(os.environ.get('SONGX', '1'))  # SONGX=4: laptop speakers a hand's width from its mic
        n = len(player); song = np.pad(song, (0, max(0, n - len(song))))[:n]; wrong = np.pad(wrong, (0, max(0, n - len(wrong))))[:n]
        song = np.roll(song, -int(4 * beat * M.SR))  # its lead-in starts with the count-in
        cases = [('player, headphones', player, 'phones', lambda x: x['pct'] >= 75),
                 ('player + song on speaker', player + song, 'speaker', lambda x: x['pct'] >= 70),
                 ('song on speaker only', song + np.random.randn(n) * .002, 'speaker', lambda x: x['pct'] <= 15),
                 ('wrong chords + song on speaker', wrong + song, 'speaker', lambda x: x['wrongpct'] <= 15)]
        if os.environ.get('ONLY'): cases = [c for c in cases if os.environ['ONLY'] in c[0]]
        for label, sig, out, ok in cases:
            f = os.path.join(M.CACHE, 'yt_real.wav'); W.write(f, M.SR, (np.clip(sig, -1, 1) * 32767).astype(np.int16))
            x = await run(p, url, f, out)
            notes = x['notes']
            x['pct'] = round(sum(v['sc'] or 0 for v in notes) / max(1, len(notes)) * 100)
            swapped = [v for v in notes if v['c'] in ('G', 'C')]
            x['wrongpct'] = round(sum(v['sc'] or 0 for v in swapped) / max(1, len(swapped)) * 100)
            lags = sorted(x['lags']); med = lags[len(lags) // 2] if lags else None
            good = ok(x) and not x['errs']; fails += not good
            print(f"{'PASS' if good else 'FAIL'}  {label:32} score {x['pct']:>3}%" + (f"  (swapped chords {x['wrongpct']}%)" if 'wrong' in label else '')
                  + (f"  rated {med*1000:.0f} ms after the line" if med is not None else '') + f"  song in mic: {x['bleed']}"
                  + (f"  errors {x['errs'][:2]}" if x['errs'] else '')
                  + ('  ' + ' '.join(f"{v['c']}:{(v['s'] or '-')[0]}" for v in notes) if not good or os.environ.get('DETAIL') else ''), flush=True)
    httpd.shutdown(); print(f"\n{len(cases) - fails} of {len(cases)} passed"); sys.exit(1 if fails else 0)


if __name__ == '__main__':
    asyncio.run(main())
