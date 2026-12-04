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

RECS = ['file:tumi', 'file:something', 'file:trip', 'file:choolo']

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

        # ---- data: five levels per passage, notes inside their limits ----
        info = await pg.evaluate("""(()=>{const R=%s;return R.map(id=>{const A=arrsFor(id);return{id,
          n:A.length,levels:A.map(a=>a.section+'|'+a.level+'|'+a.part),
          one:A.filter(a=>a.part==='One string').every(a=>a.ev.length&&a.ev.every(e=>e.s===5&&e.f>=0&&e.f<=7)),
          two:A.filter(a=>a.part==='Two strings').every(a=>a.ev.length&&a.ev.every(e=>(e.s===4||e.s===5)&&e.f>=0&&e.f<=5)),
          shapes:A.filter(a=>a.mode==='chords').every(a=>a.ev.every(e=>CHORD_SHAPES[e.c])),
          easy:A.filter(a=>a.level==='Beginner').every(a=>a.ev.every(e=>!['F','Bm','F#m','Eb','Bb','C#m','B'].includes(e.c))),
          inRec:A.every(a=>a.end<=recDur(recOf(id))+.01&&a.start>=0),
          chain:A.filter(a=>a.next).every(a=>arrOf(a.next))};});})()""" % RECS)
        for r in info:
            exp = 10 if r['id'] == 'file:choolo' else 5
            check(r['n'] == exp, f"{r['id']}: {r['n']} parts")
            check(r['one'], f"{r['id']}: one-string parts stay on the e string, frets 0-7")
            check(r['two'], f"{r['id']}: two-string parts stay on B and e, frets 0-5")
            check(r['shapes'], f"{r['id']}: every chord has a shape")
            check(r['easy'], f"{r['id']}: beginner parts avoid barre chords")
            check(r['inRec'], f"{r['id']}: passages sit inside the recording")
            check(r['chain'], f"{r['id']}: each level links to the next")
        print('   ', info[0]['levels'])

        # ---- the songs list and a recording screen ----
        await pg.click('[data-more=r]'); await pg.wait_for_timeout(200)
        await pg.fill('#oq', 'tumi'); await pg.wait_for_timeout(200)
        check(await pg.locator('[data-rec="file:tumi"]').count() == 1, 'Tumi Suwa Jetiya is in Real songs')
        await pg.click('[data-rec="file:tumi"]'); await pg.wait_for_timeout(450)
        check(await pg.locator('.arow').count() == 5, 'its screen lists five levels')
        await pg.screenshot(path=f'{SHOTS}/own-01-recording.png')
        await pg.click('[data-f=level]'); await pg.wait_for_timeout(150)
        check(await pg.locator('#sheet [data-v=Starter]').count() == 1, 'Starter is a difficulty')
        await pg.click('#sheet [data-v=Starter]'); await pg.wait_for_timeout(200)
        check(await pg.locator('.arow').count() == 2, 'Starter: one string and two strings')
        await pg.click('[data-clear]'); await pg.wait_for_timeout(150)

        # ---- play the one-string part with the recording ----
        await pg.click('.arow[data-arr="tumi-whole-1"]'); await pg.wait_for_timeout(100)
        await pg.click('[data-play]'); await pg.wait_for_timeout(1500)
        st = await pg.evaluate("({file:Player.part.file,ready:Player.part.media&&Player.part.media.ready,err:Player.part.media&&Player.part.media.err,dur:Player.part.media.dur(),vid:!!document.querySelector('#plVid')})")
        check(st['file'] and st['ready'] and not st['err'], f'the recording loads ({st})')
        check(abs(st['dur'] - 50) < 1.5, f"audio length {st['dur']:.1f}s")
        check(not st['vid'], 'no video box for an audio recording')
        if await pg.evaluate("Player.mode") == 'mic': await pg.evaluate("Parts.optClick(Player,'pmic')")
        await pg.screenshot(path=f'{SHOTS}/own-02-player.png')
        await pg.click('#plPlay'); await pg.wait_for_timeout(5000)
        s1 = await pg.evaluate("({t:Player.t,at:Player.part.media.now(),play:Player.part.media.playing(),beat:Player.part.map.b(Player.part.media.now())})")
        await pg.wait_for_timeout(3000)
        s2 = await pg.evaluate("({t:Player.t,at:Player.part.media.now(),play:Player.part.media.playing(),beat:Player.part.map.b(Player.part.media.now())})")
        check(s1['play'] and s2['play'], 'the recording is playing')
        check(abs((s2['t'] - s1['t']) - (s2['beat'] - s1['beat'])) < .15, f"the chart follows the recording ({s1['t']:.2f}->{s2['t']:.2f} beats over {s2['at']-s1['at']:.2f}s)")
        check(abs(s1['t'] - s1['beat']) < .3, 'the beat is the recording position mapped through its anchors')
        await pg.screenshot(path=f'{SHOTS}/own-03-playing.png')
        # speed: slower playback, same pitch, chart still in step
        await pg.evaluate("Parts.optClick(Player,'speed')"); await pg.wait_for_timeout(2500)
        r = await pg.evaluate("({rate:Player.part.media.kind,t0:Player.t,m0:Player.part.media.now()})")
        await pg.wait_for_timeout(2000)
        r2 = await pg.evaluate("({t1:Player.t,m1:Player.part.media.now()})")
        check(0.6 < (r2['m1'] - r['m0']) / 2.0 < 0.9, f"75% speed slows the recording ({(r2['m1']-r['m0'])/2:.2f}x)")
        await pg.evaluate("Player.close&&Player.close(true,true)"); await pg.wait_for_timeout(600)

        # ---- the other recordings load and their parts open ----
        for rid, aid in [('file:something', 'something-whole-2'), ('file:trip', 'trip-whole-s'), ('file:choolo', 'clb-chorus-c')]:
            ok = await pg.evaluate("""async (rid)=>{const m=fileMedia(recOf(rid).url);await m.load();const d=m.dur();m.destroy();return{err:m.err,d};}""", rid)
            check(not ok['err'] and abs(ok['d'] - await pg.evaluate("rid=>recDur(recOf(rid))", rid)) < 1.5, f"{rid} audio loads ({ok['d']:.1f}s)")
        cap = await pg.evaluate("(()=>{const a=arrOf('clb-chorus-c');return{capo:a.capo,ev:a.ev.map(e=>e.c).join(' ')}})()")
        check(cap['capo'] == 2 and 'Bm7' in cap['ev'], f"Choo Lo chords: capo 2, easy shapes ({cap['ev'][:40]})")

        # ---- the path has the real songs in the string units ----
        nodes = await pg.evaluate("GPath.nodes().filter(n=>n.kind==='part').map(n=>n.unit+':'+n.arr)")
        check(nodes[:2] == ['one:tumi-whole-1', 'one:trip-whole-1'], f'one-string unit ends with real songs {nodes}')
        check('two:clb-chorus-2' in nodes and 'two:something-whole-2' in nodes, 'two-string unit has Choo Lo and Something')
        check(sum(n.startswith('chords:') for n in nodes) == 3, 'chords unit has three real songs')
        await pg.evaluate("GPath.tap('gpp-tumi-whole-1')"); await pg.wait_for_timeout(400)
        if await pg.locator('#gpGo').count(): await pg.click('#gpGo'); await pg.wait_for_timeout(1200)
        check(await pg.evaluate("!!(Player.part&&Player.part.a.id==='tumi-whole-1')"), 'the path step opens the part player')
        check(not errs, f'no page errors {errs}')
        await b.close()
    print('\nall passed' if not fails else f'\n{len(fails)} failed')

asyncio.run(main())
