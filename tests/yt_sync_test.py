"""YouTube play-along: sync and instant feedback with the video's own clock.

A real YouTube video can't load in the test browser, so the part's media is replaced by a stand-in with
YouTube's behaviour: its position is reported only every 250 ms and the app has to smooth it. Recorded guitar
chords are fed to Chrome's fake microphone on the beat of the part. Cases:
  - player strumming in time                  → scored like a lesson, rated within 250 ms of the line
  - player strumming, the song also on the speaker → still scored; the app warns the song reaches the mic
  - only the song on the speaker, nobody playing   → must not score
  - open strings strummed while the song plays the chords → must not score (the song's chord is not the player's)

Run: python3 tests/yt_sync_test.py   (needs what tests/mic_test.py needs; build first)
"""
import asyncio, os, sys
import numpy as np, scipy.io.wavfile as W
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(__file__))
import mic_test as M

ARR = 'saints-chorus-b'
FAKE = """(()=>{const P=Player,p=P.part,m=ytMedia(document.createElement('div'),'test');let pos=0,wall=0,playing=false,rep=0;
  const truth=()=>playing?pos+(performance.now()/1000-wall)*m.rate:pos;
  setInterval(()=>{rep=truth();},250);  // YouTube reports its position about four times a second
  m.ready=true;m.p={getCurrentTime:()=>rep,getPlayerState:()=>playing?1:2,getPlaybackRate:()=>1,playVideo(){if(!playing){wall=performance.now()/1000;playing=true;}},
    pauseVideo(){pos=truth();playing=false;},seekTo(t){pos=t;wall=performance.now()/1000;rep=t;},setPlaybackRate(){},mute(){},unMute(){},getDuration:()=>60,getVideoData:()=>({}),destroy(){}};
  p.yt=true;p.song=true;p.media=m;window.__truth=()=>p.map.b(truth());})()"""


async def info(p, url):
    b = await p.chromium.launch(); pg = await b.new_page(); await pg.goto(url); await pg.wait_for_timeout(800)
    r = await pg.evaluate(f"""(()=>{{S.inst='guitar';const a=arrOf('{ARR}'),s=partSong(a),n=Parts.notes(s.part);
      return {{bpm:a.bpm,notes:n.notes.filter(x=>!x.rest).map(x=>({{m:null,ch:x.snd||x.chord,s:x.start,b:x.beats}})),shapes:CHORD_SHAPES}}}})()""")
    await b.close(); return r


async def run(p, url, wav, label):
    args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-audio-capture={wav}%noloop', '--autoplay-policy=no-user-gesture-required']
    b = await p.chromium.launch(args=args); c = await b.new_context(permissions=['microphone']); pg = await c.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(url); await pg.wait_for_timeout(900)
    await pg.evaluate("localStorage.setItem('fretopia.lat','0.000');S.inst='guitar';S.input='mic';" + (f"S.out='{os.environ['OUT']}';" if os.environ.get('OUT') else '') + "saveS()")
    await pg.evaluate(f"playArr(arrOf('{ARR}'))"); await pg.wait_for_timeout(500)
    mode = await pg.evaluate('Player.mode')
    await pg.evaluate(FAKE)
    await pg.evaluate("(()=>{window._lags=[];window._drift=[];const h=Player.hitMic;Player.hitMic=function(n,off){if(!n.judged)window._lags.push((this.t-n.start)/this.bps());return h.call(this,n,off);};"
                      "setInterval(()=>{if(Player.running&&Player.t>0)window._drift.push(Player.t-window.__truth());},50);})()")
    total = await pg.evaluate('(Player.total+4)*60/Player.bpm')
    await pg.click('#plPlay'); await pg.wait_for_timeout(int(total * 1000) + 1800)
    r = await pg.evaluate("""({mode:Player.mode,bleed:!!Player.bleed,gate:Mic.gate,lags:window._lags,drift:window._drift,
      pct:(()=>{const n=Player.notes.filter(n=>!n.rest&&n.judged&&n.state!=='demo');return n.length?Math.round(n.reduce((a,x)=>a+x.score,0)/Player.notes.filter(n=>!n.rest).length*100):0;})(),
      states:Player.notes.filter(n=>!n.rest).map(n=>n.state)})""")
    await b.close(); r['startMode'] = mode; r['errs'] = errs; return r


async def main():
    M.SMP = M.wav_samples(); httpd, url = M.serve(); fails = 0
    async with async_playwright() as p:
        r = await info(p, url); beat = 60 / r['bpm']
        player, total = M.render(r, room=True, level=.25)
        # the recording on the phone's speaker: the same chords, from the start of the lead-in, quieter and duller
        lead = {'bpm': r['bpm'], 'notes': [{'m': None, 'ch': r['notes'][0]['ch'], 's': -4 + k, 'b': 1} for k in range(4)] + r['notes'], 'shapes': r['shapes']}
        song, _ = M.render({**lead, 'notes': [{**n, 's': n['s'] + 4} for n in lead['notes']]}, room=True, level=.25)
        song = np.convolve(song, np.ones(6) / 6, 'same')[:len(player)] * .3
        song = np.pad(song, (0, max(0, len(player) - len(song))))
        song = np.roll(song, -int(4 * beat * M.SR))  # its lead-in starts with the count-in
        # the player strums all six open strings on every chord while the song plays the real chords
        opens, _ = M.render({**r, 'shapes': {**r['shapes'], 'OPEN': [0, 0, 0, 0, 0, 0]}}, wrongchord={n['ch']: 'OPEN' for n in r['notes']}, room=True, level=.25)
        opens = np.pad(opens, (0, max(0, len(player) - len(opens))))[:len(player)]
        cases = [('player in time', player, lambda x: x['pct'] >= 85 and x['med'] is not None and x['med'] <= .25),
                 ('player + song on speaker', player + song, lambda x: x['pct'] >= 75 and x['bleed']),
                 ('song on speaker only', song + np.random.randn(len(song)) * .002, lambda x: x['pct'] <= 20),
                 ('open strums + song on speaker', opens + song, lambda x: x['pct'] <= 20)]
        for label, sig, ok in cases:
            f = os.path.join(M.CACHE, 'yt_case.wav'); W.write(f, M.SR, (np.clip(sig, -1, 1) * 32767).astype(np.int16))
            x = await run(p, url, f, label)
            lags = sorted(x['lags']); x['med'] = lags[len(lags) // 2] if lags else None
            d = sorted(abs(v) / (r['bpm'] / 60) for v in x['drift'][20:]); drift = d[int(len(d) * .95)] if d else None
            good = ok(x) and not x['errs'] and x['startMode'] == 'mic' and (drift is None or drift < .06)
            fails += not good
            print(f"{'PASS' if good else 'FAIL'}  {label:26} accuracy {x['pct']:>3}%  "
                  + (f"rated {x['med']*1000:.0f} ms after the line  " if x['med'] is not None else '')
                  + (f"clock error {drift*1000:.0f} ms (95th pct)  " if drift is not None else '') + (f"song in mic: {x['bleed']} (gate {x['gate']:.3f})" if 'song' in label else '')
                  + (f"  errors {x['errs']}" if x['errs'] else '') + ('' if x['startMode'] == 'mic' else f"  started with mic {x['startMode']}")
                  + ('  ' + ' '.join((s or '-')[0] for s in x['states']) if not good or os.environ.get('DETAIL') else ''), flush=True)
    httpd.shutdown(); print(f"\n{len(cases) - fails} of {len(cases)} passed"); sys.exit(1 if fails else 0)


if __name__ == '__main__':
    asyncio.run(main())
