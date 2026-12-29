"""The guitar path: units in order, lessons pinned to their strings, standard tab order, lesson 1 cards, the tuner.
Run: python3 tests/path_test.py  (serves the repo on a local port; the tuner hears a generated low E through the fake mic)"""
import asyncio, os, sys, wave, threading, http.server, functools, tempfile
import numpy as np
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = F = 0
def check(ok, msg):
    global P, F
    if ok: P += 1; print('PASS', msg)
    else: F += 1; print('FAIL', msg)

def low_e_wav(path):
    sr = 48000
    def tone(f, d):
        t = np.arange(int(sr * d)) / sr
        return sum((0.6 / k) * np.sin(2 * np.pi * f * k * t) for k in range(1, 6)) * np.exp(-t * 0.25) * 0.3
    # the tuner talks first (about 6 s) and doesn't listen while it does, so the flat pluck lasts past that
    y = np.concatenate([tone(80.0, 4.5), tone(80.0, 4.5), tone(82.41, 5), tone(82.41, 5)])
    y = (y / np.max(np.abs(y)) * 0.5 * 32767).astype(np.int16)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(y.tobytes())

async def main():
    wav = os.path.join(tempfile.mkdtemp(), 'e2.wav'); low_e_wav(wav)
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{srv.server_port}/index.html'
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
                                          f'--use-file-for-fake-audio-capture={wav}', '--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(url); await pg.wait_for_timeout(500)
        await pg.evaluate("localStorage.clear();S.inst='guitar';S.onboarded=true;S.lowTop=true;saveS();")
        await pg.reload(); await pg.wait_for_timeout(600)
        await pg.evaluate("Flow.go('home')"); await pg.wait_for_timeout(500)

        units = await pg.evaluate("GPATH.map(u=>u.title)")
        check(units == ['Get started', 'One string', 'Two strings', 'Three strings', 'All six strings', 'First chords'], f'units in order {units}')
        first = await pg.evaluate("GPath.nodes().slice(0,3).map(n=>n.kind+':'+n.id)")
        check(first == ['guide:gp-hold', 'tune:gp-tune6', 'play:gp-open6'], f'lesson 1: hold, tune string 6, play it open {first}')
        rows = await pg.evaluate("""GPath.songs().filter(s=>s.strings).map(s=>{const n=parseSong(s).notes.filter(x=>!x.rest&&x.midi!=null);
            return [s.id,s.strings.join(''),[...new Set(n.map(x=>x.s))].every(x=>s.strings.includes(x)),Math.max(...n.map(x=>x.f))]})""")
        check(all(r[2] for r in rows), 'every pinned lesson stays on its strings')
        check(all(r[3] <= 7 for r in rows), 'pinned lessons use frets 0 to 7')
        check({r[1] for r in rows if r[0] in ('gp-hotcross', 'gp-mary', 'gp-ode1')} == {'5'}, 'one-string songs are on the e string')
        check({r[1] for r in rows if r[0] in ('gp-twinkle', 'gp-jingle', 'gp-saints')} == {'45'}, 'two-string songs are on B and e')
        locked = await pg.locator('.gp-node.lock').count()
        check(await pg.locator('.gp-node.cur').count() == 1 and locked > 20, f'one current step, later steps locked ({locked})')
        check(await pg.evaluate("document.querySelector('#oRes .next b').textContent") == 'Hold your guitar', 'Up next is Hold your guitar')

        # standard tab order even with the old 'low E on top' choice saved; no switch to flip it
        await pg.evaluate("Player.open(GPath.songs()[3],GPath.songs())"); await pg.wait_for_timeout(1200)
        opts = await pg.evaluate("document.querySelector('#plOpts').textContent")
        check('Low E' not in opts, f'no string-order switch in the player ({opts})')
        await pg.evaluate("Player.close(true)"); await pg.wait_for_timeout(400)
        src = await pg.evaluate("Player.drawTab.toString()")
        check('ly=s=>top+(5-s)*gap' in src and 'lowTop' not in src, 'tab rows: string 1 on top, string 6 at the bottom, always')

        # lesson 1: one step per screen, each with its clip and its spoken line; then the tuner, then the open 6th string
        await pg.evaluate("GPath.tap('gp-hold')"); await pg.wait_for_timeout(1500)
        check(await pg.evaluate("document.querySelector('.ps:last-of-type .lp-prog').getAttribute('aria-valuemax')") == '7', 'lesson 1 has 7 steps')
        check(await pg.evaluate("Voice.last") == 'hold1', 'the first step speaks its line')
        check(await pg.evaluate("document.querySelector('.ps:last-of-type .lp-cap').textContent") == '', 'no paragraph on screen unless captions are on')
        seen = []
        for _ in range(7):
            seen.append(await pg.evaluate("[document.querySelector('.ps:last-of-type .lp-prog').getAttribute('aria-valuenow'),!!document.querySelector('.ps:last-of-type .lp-stage video'),document.querySelector('.ps:last-of-type .lp-go').textContent]"))
            if seen[-1][2].startswith('Next:'): break
            await pg.click('.ps:last-of-type [data-nx]'); await pg.wait_for_timeout(500)
        check([x[0] for x in seen] == [str(k) for k in range(1, 8)] and all(x[1] for x in seen), f'every step has its clip, in order {[x[0] for x in seen]}')
        check(await pg.evaluate("Voice.last") == 'hold7', 'the last step speaks too')
        check(seen[-1][2] == 'Next: Tune your 6th string', 'the last step leads to tuning')
        await pg.click('.ps:last-of-type [data-nx]'); await pg.wait_for_timeout(900)
        check(await pg.evaluate("!!(S.gpDone&&S.gpDone['gp-hold'])"), 'finishing the steps completes them')
        check(await pg.evaluate("Voice.last") == 'tune_s6', 'the tuner says what to do')
        msgs = []
        for _ in range(100):
            await pg.wait_for_timeout(300)
            m = await pg.evaluate("(()=>{const r=document.querySelector('.ps:last-of-type .tn2');if(!r)return null;return r.querySelector('.tn2-msg').textContent+' | '+r.querySelector('.tn2-sub').textContent+' | '+r.querySelector('.tn2-note').textContent+' | '+r.querySelector('.tn2-num').textContent})()")
            if not msgs or msgs[-1] != m: msgs.append(m)
            if m and m.startswith('E string in tune'): break
        # v84: one display, the signed cents, and a sentence that says which string and which way
        check(any(m and m.startswith('Tighten | The E string is low.') and m.split('| ')[-1].replace('−', '-').split()[0].lstrip('-').isdigit()
                  and 45 <= int(m.split('| ')[-1].replace('−', '').split()[0]) <= 57 for m in msgs),
              f'tuner: a low E at 80 Hz reads as the E string, about 51 cents low, "Tighten" {[m for m in msgs if m and "Tighten" in m][:2]}')
        check(msgs[-1] and msgs[-1].startswith('E string in tune'), f'tuner: 82.41 Hz fills and finishes the E string {msgs[-2:]}')
        check(await pg.evaluate("!!document.querySelector('.ps:last-of-type .tn2-peg.ok[data-peg=\"0\"]')"), 'tuner: the low E peg gets its tick')
        vlog = await pg.evaluate('Voice.log')
        check('tune_low' in vlog and vlog[-1] == 'tune_ok', f'the tuner says tighten when flat and praises in tune {vlog[-4:]}')
        await pg.click('.ps:last-of-type [data-nx]'); await pg.wait_for_timeout(900)
        check(await pg.evaluate("document.querySelector('.ps:last-of-type h1').textContent") == 'Play the open 6th string', 'tuning leads to playing the open 6th string')
        check(not errs, f'no page errors {errs[:2]}')
        await b.close()
    srv.shutdown()
    print(f'{P} passed, {F} failed'); sys.exit(1 if F else 0)

asyncio.run(main())
