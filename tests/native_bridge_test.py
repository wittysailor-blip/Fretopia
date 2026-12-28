"""Checks the web side of the Android bridge in a browser, with a fake FretopiaNative that speaks the
same protocol as the app: JSON control messages and ArrayBuffer audio blocks
[float64 generation, firstOutputFrame, count, discontinuity] + float32 samples at 44,100 Hz."""
import asyncio, os, sys, threading, http.server, socketserver, functools, tempfile
from playwright.async_api import async_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
fails = []
def check(ok, what):
    print(('PASS ' if ok else 'FAIL ') + what)
    if not ok: fails.append(what)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
FAKE = r"""
(() => {
  const sent = []; window.__sent = sent; let listener = null; let timer = null, gen = 0, frame = 0, mode = 'b64';
  let timed = false;
  const deliver = d => setTimeout(() => listener && listener({ data: d }), 0);
  const block = (n, f0) => { const header = timed ? 64 : 32;
    const buf = new ArrayBuffer(header + n * 4), h = new Float64Array(buf, 0, header/8), x = new Float32Array(buf, header, n);
    if (timed) { const now = performance.now() + 9000; h.set([now - n/44.1 - 10, 1, 2, now], 4); }
    h[0] = gen; h[1] = frame; h[2] = n; h[3] = 0;
    if (window.__strum != null) {
      for (const [j,m] of [40,47,52,56,59,64].entries()) {
        const f = 440 * 2 ** ((m-69)/12);
        for (let i=0; i<n; i++) {
          const t=(frame+i-window.__strum)/44100-j*.012;
          if(t<0)continue;
          const a=2*Math.PI*t*f;
          x[i]+=.04*Math.min(1,t*350)*Math.exp(-3*t)*(Math.sin(a)+.26*Math.sin(2*a));
        }
      }
    } else for (let i = 0; i < n; i++) { const t = (frame + i) / 44100; x[i] = 0.3 * Math.sin(2 * Math.PI * f0 * t) + 0.12 * Math.sin(2 * Math.PI * 2 * f0 * t) + 0.05 * Math.sin(2 * Math.PI * 3 * f0 * t); }
    frame += n; return buf; };
  const b64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return 'A:' + btoa(s); };
  window.FretopiaNative = {
    postMessage(s) { sent.push(s); const m = JSON.parse(s);
      if (m.t === 'clock' && timed) deliver(JSON.stringify({t:'clock', id:m.id, ms:performance.now()+9000}));
      if (m.t === 'mic-start') { gen++; frame = 0; timed = !!window.__timed && m.timing === 2;
        deliver(JSON.stringify({ t: 'mic-state', state: 'STARTING', gen, timing:timed?2:1, rate:44100 }));
        let first = true;
        timer = setInterval(() => { const buf = block(1024, window.__f0 ?? 196); deliver(window.__binary ? buf : b64(buf));
          if (first) { first = false; deliver(JSON.stringify({ t: 'mic-state', state: 'RUNNING', gen, timing:timed?2:1, rate:44100 })); } }, 1024 / 44.1);
      }
      if (m.t === 'mic-stop') { clearInterval(timer); deliver(JSON.stringify({ t: 'mic-state', state: 'STOPPED', gen })); }
    },
    addEventListener(t, f) { if (t === 'message') listener = f; },
    __playChord() { window.__strum = frame; },
    __stale() { const g = gen, f = frame; gen = gen - 1; const b = block(1024, 1000); gen = g; frame = f; deliver(b); },
    __deny() { window.FretopiaNative.postMessage = s => { sent.push(s); const m = JSON.parse(s); if (m.t === 'mic-start') deliver(JSON.stringify({ t: 'mic-state', state: 'STOPPED', gen: 9, error: 'denied' })); }; },
  };
})();
"""
async def main():
    h = functools.partial(Q, directory=ROOT); s = socketserver.TCPServer(('127.0.0.1', 0), h); threading.Thread(target=s.serve_forever, daemon=True).start()
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844})
        await ctx.add_init_script(FAKE)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(f'http://127.0.0.1:{s.server_address[1]}/index.html'); await pg.wait_for_timeout(800)
        check(await pg.evaluate('!!NATIVE && document.documentElement.classList.contains("in-app")'), 'bridge detected')
        check(await pg.evaluate('window.__sent.some(x=>JSON.parse(x).t==="hello")'), 'app says hello to Android')
        ok = await pg.evaluate('Mic.start()')
        check(ok is True, 'Mic.start resolves through the native engine')
        await pg.wait_for_timeout(2500)
        st = await pg.evaluate('({sr:Ear.sr,w:Ear.w,act:Ear.active,nat:Mic.native,gaps:NATIVE.gaps,blocks:NATIVE.blocks,f:Ear.pitch&&Ear.pitch.f,lvl:Ear.level})')
        print('   ', st)
        check(st['sr'] == 44100 and st['nat'] is True, 'Ear runs at 44,100 Hz on native samples')
        check(st['w'] > 44100, f"samples reach Ear ({st['w']})")
        check(st['gaps'] == 0, 'no gaps in native frame numbers')
        check(st['f'] is not None and abs(st['f'] - 196) < 3, f"pitch detected from native audio ({st['f']})")
        r = await pg.evaluate('(()=>{const x=Mic.read();return x&&x.freq})()')
        check(r is not None and abs(r - 196) < 3, f'Mic.read returns the guitar pitch ({r})')
        eng = await pg.evaluate("(()=>{const v=Hear.last;if(!v)return null;let b=0;for(let j=1;j<v.lev.length;j++)if(v.lev[j]>v.lev[b])b=j;return {seq:v.seq,peak:v.m0+b,worker:!!Hear.worker}})()")
        check(eng is not None and eng['seq'] > 20 and eng['peak'] == 55, f'processing engine frames: G3 strongest ({eng})')
        before = await pg.evaluate('Ear.w')
        nb = await pg.evaluate('NATIVE.blocks')
        await pg.evaluate('FretopiaNative.__stale()'); await pg.wait_for_timeout(5)
        check(await pg.evaluate('NATIVE.gaps') == 0, 'a block from an older session is ignored')
        await pg.evaluate('window.__binary=true'); await pg.wait_for_timeout(500)
        check(await pg.evaluate('Ear.w') > before, 'ArrayBuffer blocks work too')
        await pg.evaluate('Mic.stop()'); await pg.wait_for_timeout(200)
        check(await pg.evaluate('!Mic.active && !Ear.active && window.__sent.some(x=>JSON.parse(x).t==="mic-stop")'), 'Mic.stop tells Android and detaches')
        # a lesson in the player listens through the bridge
        await pg.evaluate("window.__timed=true")
        await pg.set_viewport_size({'width': 844, 'height': 390})
        await pg.evaluate("""() => {
          Object.defineProperty(navigator,'mediaDevices',{value:undefined,configurable:true});
          S.goal='learn';S.onboarded=true;S.inst='guitar';delete S.input;HV.tab='learn';
          showScene('home');renderHome();Player.open(HOME.cat[0],HOME.cat);
        }""")
        check(await pg.evaluate("Player.mode==='mic'"), 'Android does not need browser microphone support')
        await pg.wait_for_timeout(300)
        await pg.evaluate("Player.start(false)"); await pg.wait_for_timeout(1500)
        check(await pg.evaluate('Player.mode==="mic" && Mic.active && Mic.native'), 'the player listens with the native mic')
        check(await pg.evaluate('NATIVE.timed && Ear.hardwareTiming && Ear.lat===0'), 'hardware timing replaces the combined latency correction')
        check(await pg.evaluate('!!Practice.worker && !Practice.failed && Practice.timing?.quality===1 && Practice.timing?.revision===2'), 'capture timing reaches the worker')
        await pg.screenshot(path=os.path.join(tempfile.gettempdir(), 'native-player.png'))
        # Use the native protocol, real Blob worker and display mapping.
        # A zero-Hz fixture is silence between the two separate plucks.
        await pg.evaluate("""async () => {
          Player.pause();window.__f0=0;Player.outLag=()=>.07;
          Object.assign(Player,{kind:'tab',bpm:120,total:5,wait:true,
            notes:[{s:2,f:0,midi:50,start:0,beats:1},{s:3,f:0,midi:55,start:1,beats:4}]});
          Player.reset();Player.t=-2;Player.nextTick=0;await Player.start(false);
        }""")
        for i, hz, label in [(0, 146.83238, 'D'), (1, 195.99772, 'G')]:
            await pg.wait_for_function(f'Player.waitFor?.eventId==={i} && Practice.watermark>Player.waitFor.waitSince+.025',timeout=5000)
            check(await pg.evaluate("""() => {
              const draw=Player.draw2;let beat;
              Player.draw2=function(){beat=this.t;};
              try{Player.draw();}finally{Player.draw2=draw;}
              return beat===Player.waitFor.start && $('#plHeard').offsetWidth>0;
            }"""), label+' cue and microphone status are visible at the line')
            await pg.evaluate(f'window.__f0={hz}')
            await pg.wait_for_function(f'Player.credits.has({i})',timeout=4000)
            check(await pg.evaluate(f'''!Practice.failed && !!Practice.worker &&
                Player.credits.size==={i+1} && Player.notes[{i}].score===1 &&
                Player.heardString(Player.heard,Player.notes[{i}])==={i+2}'''), label+' pluck reaches the correct string and earns one credit')
            await pg.evaluate('window.__f0=0')
            await pg.wait_for_function(f"document.querySelector('#plHeard').textContent==='Matched {label}3'",timeout=2000)
        await pg.evaluate('Player.pause()')
        check(await pg.evaluate('!Practice.worker && Player.credits.size===2'), 'pause cancels work and retains committed scores')
        await pg.evaluate('Player.close(true,true)')
        # A native capture can supply samples without a hardware timestamp.
        # Confirm a genuine strum reaches the worker and the landscape UI.
        await pg.wait_for_timeout(200)
        await pg.evaluate("""async () => {
          window.__timed=false;
          const song={title:'Chord check',kind:'chords',chords:'E:6',bpm:120};
          Player.open(song,[song]);Player.wait=false;Player.t=-2;Player.nextTick=0;
          await Player.start(false);
        }""")
        await pg.wait_for_function('Player.t>=.08',timeout=5000)
        await pg.evaluate('FretopiaNative.__playChord()')
        await pg.wait_for_function("document.querySelector('#plHeard')?.textContent.includes('Matched E')",timeout=3000)
        check(await pg.evaluate("""!!Practice.worker && !Practice.failed && Player.credits.size===1 &&
          Player.notes[0].score===1 && Player.notes[0].off===null && Player.notes[0].signedErrorNs===null &&
          $('#plHeard').textContent.includes('Pitch only')"""), 'untimed native strum gives pitch feedback without a timing grade')
        await pg.evaluate('Player.close(true,true)')
        await pg.set_viewport_size({'width': 390, 'height': 844})
        # back button walks the screens
        await pg.evaluate("showScene('home');renderHome()"); await pg.wait_for_timeout(300)
        check(await pg.evaluate("!!document.querySelector('[data-miccheck]')"), 'home offers Check your microphone')
        await pg.evaluate("document.querySelector('[data-miccheck]').click()")
        check(await pg.evaluate('window.__sent.some(x=>JSON.parse(x).t==="open-mic-check")'), 'tapping it asks Android to open the check')
        await pg.evaluate("Flow.go('picker')"); await pg.wait_for_timeout(500)
        check(await pg.evaluate("nativeBack()"), "back is handled on instruments"); await pg.wait_for_timeout(500)
        check(not await pg.evaluate("$('#home').hidden"), "back from instruments goes home")
        check(await pg.evaluate("nativeBack()") is False, "back on home leaves the app")
        # denial is explained
        await pg.evaluate('FretopiaNative.__deny()')
        ok = await pg.evaluate('Mic.start()')
        check(ok is False and await pg.evaluate('Mic.err') == 'denied', 'a denied permission comes back as "denied"')
        check(not errs, 'no page errors' + ('' if not errs else ': ' + ' | '.join(errs[:3])))
        await b.close()
    print('\n%d failed' % len(fails) if fails else '\nall passed'); sys.exit(1 if fails else 0)
asyncio.run(main())
