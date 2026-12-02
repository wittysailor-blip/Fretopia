"""Song on the speaker → the mic asks for the system echo canceller; headphones → plain mic. Checks what the app asks
getUserMedia for in a YouTube part, the Speaker/Headphones chip switching a running mic, and that lessons stay plain.
Run: python3 tests/echo_mode_test.py"""
import asyncio, os, sys
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(__file__))
import mic_test as M

JS = """async()=>{const asked=[];const g=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia=c=>{asked.push(!!(c.audio&&c.audio.echoCancellation));return g(c);};
  S.inst='guitar';S.input='mic';delete S.out;saveS();const out={};
  const s=partSong(arrOf('kd-b'));Player.open(s,[s]);const P=Player;P.mode='mic';
  out.wantSpeaker=P.echoWanted();await Mic.setEcho(P.echoWanted())||await Mic.start();out.first=asked.slice();
  Parts.optClick(P,'out');await new Promise(r=>setTimeout(r,600));out.afterHeadphones=asked.slice();out.wantPhones=P.echoWanted();out.chip=document.querySelector('[data-c="out"]').textContent;
  Parts.optClick(P,'out');await new Promise(r=>setTimeout(r,600));out.afterSpeaker=asked.slice();
  P.close(true,true);out.echoAfterClose=Mic.echo;
  const l=HOME&&HOME.cat?HOME.cat.find(x=>x.kind==='chords'):null;if(l){Player.open(l,HOME.cat);Player.mode='mic';out.lessonWants=Player.echoWanted();Player.close(true,true);}
  return out;}"""


async def main():
    httpd, url = M.serve()
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'])
        c = await b.new_context(permissions=['microphone']); pg = await c.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(url); await pg.wait_for_timeout(900); await pg.evaluate("openHome('guitar')")
        r = await pg.evaluate(JS); await b.close()
    httpd.shutdown()
    checks = [('song on the speaker asks for the echo canceller', r['wantSpeaker'] and r['first'] == [True]),
              ('Headphones restarts the mic without it', not r['wantPhones'] and r['afterHeadphones'] == [True, False] and r['chip'] == 'Headphones'),
              ('Speaker turns it back on', r['afterSpeaker'] == [True, False, True]),
              ('closing the player resets the mode', r['echoAfterClose'] is False),
              ('lessons (the app’s own sound) stay plain', r.get('lessonWants') is False),
              ('no page errors', not errs)]
    for name, ok in checks: print(('PASS  ' if ok else 'FAIL  ') + name)
    if not all(ok for _, ok in checks): print(r, errs)
    sys.exit(0 if all(ok for _, ok in checks) else 1)


if __name__ == '__main__':
    asyncio.run(main())
