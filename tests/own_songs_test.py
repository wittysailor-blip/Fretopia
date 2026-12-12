"""Shipped recordings (the team's home recordings and the Choo Lo backing): levels, string limits,
audio loads, the part follows the recording's own clock, path steps open them.
Run: python3 build.py && python3 tests/own_songs_test.py"""
import asyncio, os, threading, http.server, socketserver, functools
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, 'tests', '.shots'); os.makedirs(SHOTS, exist_ok=True)
fails = []
def check(ok, what):
    print(('PASS ' if ok else 'FAIL ') + what)
    if not ok: fails.append(what)

def serve():
    class Q(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    s = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(Q, directory=ROOT))
    threading.Thread(target=s.serve_forever, daemon=True).start(); return s.server_address[1]

RECS = ['file:tumi', 'file:something', 'file:trip', 'file:greensleeves']

async def main():
    url = f'http://127.0.0.1:{serve()}/index.html'
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, permissions=['microphone'])
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(url); await pg.wait_for_timeout(900)
        await pg.evaluate("localStorage.removeItem('fretopia.parts1')")
        await pg.click('#begin'); await pg.wait_for_timeout(600)
        await pg.click('[data-inst=guitar]'); await pg.wait_for_timeout(600)

        # ---- data: one part per song, each at its own difficulty ----
        info = await pg.evaluate("""(()=>{const R=%s;return R.map(id=>{const A=arrsFor(id).filter(a=>id!=='file:greensleeves'||a.id==='greensleeves-verse-2');return{id,n:A.length,parts:A.map(a=>a.id+'|'+a.part+'|'+a.level),
          one:A.filter(a=>a.part==='One string').every(a=>a.ev.length&&a.ev.every(e=>e.s===5&&e.f>=0&&e.f<=7)),
          two:A.filter(a=>a.part==='Two strings').every(a=>a.ev.length&&a.ev.every(e=>(e.s===4||e.s===5)&&e.f>=0&&e.f<=5)),
          three:A.filter(a=>a.part==='Three strings').every(a=>a.ev.length&&a.ev.every(e=>e.s>=3&&e.f>=0&&e.f<=5)),
          shapes:A.filter(a=>a.mode==='chords').every(a=>a.ev.length&&a.ev.every(e=>CHORD_SHAPES[e.c]&&!['F','Eb','Bb','Bm'].includes(e.c))),
          inRec:A.every(a=>a.end<=recDur(recOf(id))+.01&&a.start>=0)};});})()""" % RECS)
        want = {'file:tumi': 'tumi-whole-1|One string', 'file:greensleeves': 'greensleeves-verse-2|Two strings', 'file:trip': 'trip-whole-3|Three strings', 'file:something': 'something-whole-c|Rhythm'}
        for r in info:
            if r['id'] == 'file:greensleeves': check(any(x.startswith(want[r['id']]) for x in r['parts']), f"greensleeves: the two-string part is there, {r['parts']}")
            else: check(r['n'] == 1 and r['parts'][0].startswith(want[r['id']]), f"{r['id']}: one part, {r['parts']}")
            check(r['one'] and r['two'] and r['three'], f"{r['id']}: notes stay on their strings and frets")
            check(r['shapes'], f"{r['id']}: chords have easy shapes")
            check(r['inRec'], f"{r['id']}: the passage sits inside the recording")

        # ---- the songs list and a recording screen ----
        await pg.click('[data-more=r]'); await pg.wait_for_timeout(200)
        await pg.fill('#oq', 'tumi'); await pg.wait_for_timeout(200)
        check(await pg.locator('[data-rec="file:tumi"]').count() == 1, 'Tumi Suwa Jetiya is in Real songs')
        await pg.click('[data-rec="file:tumi"]'); await pg.wait_for_timeout(450)
        check(await pg.locator('.arow').count() == 1, 'its screen lists its one part')
        note = await pg.evaluate("document.querySelector('.demobar').textContent")
        check('Our own cover' in note and 'Zubeen Garg' in note, f'it is labelled as our cover of the original ({note})')
        check(await pg.evaluate("!SEED_RECS.some(r=>/choolo-backing/.test(r.url||''))") and await pg.evaluate("!arrOf('clb-chorus-2')"), 'the Choo Lo backing track is gone')
        await pg.screenshot(path=f'{SHOTS}/own-01-recording.png')

        # ---- play the one-string part with the recording ----
        await pg.click('.arow[data-arr="tumi-whole-1"]'); await pg.wait_for_timeout(100)
        await pg.click('[data-play]'); await pg.wait_for_timeout(1500)
        st = await pg.evaluate("({file:Player.part.file,ready:Player.part.media&&Player.part.media.ready,err:Player.part.media&&Player.part.media.err,dur:Player.part.media.dur(),vid:!!document.querySelector('#plVid')})")
        check(st['file'] and st['ready'] and not st['err'], f'the recording loads ({st})')
        check(not st['vid'], 'no video box for an audio recording')
        if await pg.evaluate("Player.mode") == 'mic': await pg.evaluate("Parts.optClick(Player,'pmic')")
        await pg.click('#plPlay'); await pg.wait_for_timeout(5000)
        s1 = await pg.evaluate("({t:Player.t,at:Player.part.media.now(),play:Player.part.media.playing(),beat:Player.part.map.b(Player.part.media.now())})")
        await pg.wait_for_timeout(3000)
        s2 = await pg.evaluate("({t:Player.t,at:Player.part.media.now(),play:Player.part.media.playing(),beat:Player.part.map.b(Player.part.media.now())})")
        check(s1['play'] and s2['play'], 'the recording is playing')
        check(abs((s2['t'] - s1['t']) - (s2['beat'] - s1['beat'])) < .15, f"the chart follows the recording ({s1['t']:.2f}->{s2['t']:.2f})")
        await pg.screenshot(path=f'{SHOTS}/own-03-playing.png')
        await pg.evaluate("Player.close&&Player.close(true,true)"); await pg.wait_for_timeout(600)

        # ---- the other recordings load and their parts open ----
        for rid in ['file:something', 'file:trip', 'file:greensleeves']:
            ok = await pg.evaluate("""async (rid)=>{const m=fileMedia(recOf(rid).url);await m.load();const d=m.dur();m.destroy();return{err:m.err,d};}""", rid)
            check(not ok['err'] and ok['d'] > 40, f"{rid} audio loads ({ok['d']:.1f}s)")

        # ---- the path has the real songs in the string units ----
        nodes = await pg.evaluate("GPath.nodes().filter(n=>n.kind==='part').map(n=>n.unit+':'+n.arr)")
        check(nodes == ['one:tumi-whole-1', 'two:greensleeves-verse-2', 'three:trip-whole-3', 'chords:something-whole-c'], f'one song per unit, harder each time {nodes}')
        await pg.evaluate("GPath.tap('gpp-tumi-whole-1')"); await pg.wait_for_timeout(400)
        if await pg.locator('#gpGo').count(): await pg.click('#gpGo'); await pg.wait_for_timeout(1200)
        check(await pg.evaluate("!!(Player.part&&Player.part.a.id==='tumi-whole-1')"), 'the path step opens the part player')
        check(not errs, f'no page errors {errs}')
        await b.close()
    print('\nall passed' if not fails else f'\n{len(fails)} failed')

asyncio.run(main())
