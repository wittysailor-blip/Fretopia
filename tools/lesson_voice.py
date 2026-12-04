"""Make the spoken lines for lesson 1 (sounds/voice/<id>.mp3) from the L1_SAY block in src/path.js.

Voice: Kokoro-82M (Apache-2.0 weights), voice af_heart, via kokoro-onnx.
  pip install kokoro-onnx soundfile
  model files: github.com/thewh1teagle/kokoro-onnx/releases (kokoro-v1.0.onnx, voices-v1.0.bin)
Run: python3 tools/lesson_voice.py <model_dir> [id ...]   (no ids = all lines)
Change a line in src/path.js, run this for that id, then build.py.
"""
import json, os, re, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VOICE, SPEED = 'af_heart', 0.95

def lines():
    s = open(os.path.join(ROOT, 'src', 'path.js'), encoding='utf-8').read()
    m = re.search(r'const L1_SAY=(\{.*?\});', s, re.S)
    return json.loads(m.group(1))

def main():
    import soundfile as sf
    from kokoro_onnx import Kokoro
    md = sys.argv[1]; want = sys.argv[2:]
    k = Kokoro(os.path.join(md, 'kokoro-v1.0.onnx'), os.path.join(md, 'voices-v1.0.bin'))
    out = os.path.join(ROOT, 'sounds', 'voice'); os.makedirs(out, exist_ok=True)
    for i, t in lines().items():
        if want and i not in want: continue
        a, sr = k.create(t, voice=VOICE, speed=SPEED, lang='en-us')
        with tempfile.NamedTemporaryFile(suffix='.wav') as w:
            sf.write(w.name, a, sr)
            # trim edge silence, even out loudness, small mono mp3
            subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', w.name, '-af',
                            'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,loudnorm=I=-16:TP=-1.5:LRA=7,apad=pad_dur=0.15',
                            '-ac', '1', '-ar', '24000', '-c:a', 'libmp3lame', '-b:a', '48k', os.path.join(out, i + '.mp3')], check=True)
        print(i, round(len(a) / sr, 1), 's')

if __name__ == '__main__':
    main()
