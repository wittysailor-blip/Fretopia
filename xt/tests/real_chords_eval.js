// Real-recording chord check: 2,000 strums of 10 chords on 4 real guitars (quiet and noisy rooms).
// For each recording the app's question is "is the chord I asked for being played?". We ask it for the true chord
// (should be yes: acceptance rate) and for each of the other 9 (should be no: false acceptance rate), using the
// same engine frames and the same decision rule as play-along (2 agreeing frames within 0.35 s of the attack).
// Usage: node tests/real_chords_eval.js <dataset dir with Guitar_Only/> [variant...]

const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const PCE = require(path.join(ROOT, 'src/engine.js'))();
const L = fs.readFileSync(path.join(ROOT, 'src/listen.js'), 'utf8');
eval(L.slice(L.indexOf('/* chord vocabulary */'), L.indexOf('const Ear=')).replace(/const /g, 'var ').replace(/function chordFit/, 'global.chordFit=function'));
const HEAR = fs.readFileSync(path.join(ROOT, 'src/hear.js'), 'utf8');
eval(HEAR.slice(HEAR.indexOf('function noteView('), HEAR.indexOf('const PROFILE_OF=')));   // the app's own reading layer
const LIB = fs.readFileSync(path.join(ROOT, 'src/lib.js'), 'utf8');
eval(LIB.slice(LIB.indexOf('const CHORD_SHAPES'), LIB.indexOf('const CHORD_SONGS')).replace('const CHORD_SHAPES', 'var CHORD_SHAPES'));
Object.assign(CHORD_SHAPES, { Bm: [-1, 2, 4, 4, 3, 2] });
// XT front end (C++ via WebAssembly, as in the app's worker) and the §11 chord gate
const XTW = fs.readFileSync(path.join(ROOT, 'src/xtwork.js'), 'utf8'), XTB = fs.readFileSync(path.join(ROOT, 'src/xt_wasm.js'), 'utf8');
const XT_MAKE = new Function(XTW + ';return XTWorkerModule();')(), XT_B64 = XTB.match(/XT_WASM_B64="([^"]+)"/)[1];
const XG = new Function('S', fs.readFileSync(path.join(ROOT, 'src/xtgate.js'), 'utf8') + ';return XG;')({});
const OPENS = [40, 45, 50, 55, 59, 64];
const NAMES = { a: 'A', am: 'Am', bm: 'Bm', c: 'C', d: 'D', dm: 'Dm', e: 'E', em: 'Em', f: 'F', g: 'G' };

function readWav(f) {
  const b = fs.readFileSync(f); let o = 12, fmt = null;
  while (o < b.length) { const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4); if (id === 'fmt ') fmt = { ch: b.readUInt16LE(o + 10), sr: b.readUInt32LE(o + 12), bits: b.readUInt16LE(o + 22) }; if (id === 'data') { const N = n / (fmt.bits / 8) / fmt.ch, x = new Float32Array(N); for (let i = 0; i < N; i++) { let s = 0; for (let c = 0; c < fmt.ch; c++) s += fmt.bits === 16 ? b.readInt16LE(o + 8 + 2 * (i * fmt.ch + c)) / 32768 : 0; x[i] = s / fmt.ch; } return { x, sr: fmt.sr }; } o += 8 + n + (n & 1); }
  throw new Error('no data');
}
/* the app's reading layer (hear.js onView), with switches for variants */
function view(fr, V) {
  const D = fr.D, m0 = fr.midiMin, fl = new Float32Array(D); for (let j = 0; j < D; j++) { let m = 0; for (let k = 0; k < 7; k++) m = Math.max(m, fr.noiseFloor[7 * j + k]); fl[j] = m; }
  const src = fr.note[0], lev = new Float32Array(D);
  for (let j = 0; j < D; j++) { if (m0 + j < 38) continue; const x = src[j] - V.thr * fl[j]; lev[j] = x > 0 ? x : 0; }
  if (V.ghost) { { const b = lev.slice(); for (let j = 0; j < D - 12; j++) if (b[j + 12] > 0 && b[j] < .9 * b[j + 12]) lev[j] = 0; }
    { const b = lev.slice(); for (let j = 0; j < D; j++) { let g = 0; if (j >= 12) g = Math.max(g, V.g2 * b[j - 12]); if (j >= 19) g = Math.max(g, V.g3 * b[j - 19]); if (j >= 24) g = Math.max(g, V.g4 * b[j - 24]); lev[j] = Math.max(0, lev[j] - g); } } }
  let mx = 0; for (let j = 0; j < D; j++) { if (m0 + j > 76) lev[j] *= .5; if (lev[j] > mx) mx = lev[j]; }
  const c = new Float32Array(12), act = new Float32Array(D);
  if (mx > 0) for (let j = 0; j < D; j++) { const a = lev[j] / mx; act[j] = a; if (a < V.cut) continue; c[(m0 + j) % 12] += V.pow === 1 ? a : Math.sqrt(a); }
  return { t: fr.timeCenterNs / 1e9, rms: fr.rawMicRms, c, act, m0, max: mx, flux: fr.fluxScaled };
}
/* Stark & Plumbley style: energy left after masking the chord's expected notes (lower is better), from their ICMC 2009 paper */
function residual(c, pcs) { let tot = 0, out = 0; for (let i = 0; i < 12; i++) { tot += c[i] * c[i]; if (!pcs.includes(i)) out += c[i] * c[i]; } return tot ? out / tot : 1; }
function appView(fr) { const D = fr.D, fl = new Float32Array(D); for (let j = 0; j < D; j++) { let m = 0; for (let k = 0; k < 7; k++) m = Math.max(m, fr.noiseFloor[7 * j + k]); fl[j] = m; }
  const R = noteView(fr.note[0], fl, fr.midiMin, true); return { t: fr.timeCenterNs / 1e9, rms: fr.rawMicRms, c: R.c, pe: R.pe, act: R.act, m0: fr.midiMin, max: R.max,
    xg: fr.xtGate ? { ns: fr.note[0], f3: fr.xtGate.f3, ml: fr.xtGate.ml, m0: fr.xtGate.m0 } : null }; }
function gateOK(frs, ch) { const last = frs[frs.length - 1].xg; if (!last) return true; const P = chordParse(ch); const sh = CHORD_SHAPES[ch]; if (!sh) return true;
  return XG.chordGate(sh.map((f, i) => { if (f < 0) return { active: false, ns: [] }; const j = OPENS[i] + f - last.m0; return { active: true, ns: frs.map(v => v.xg.ns[j]), ml: frs.map(v => v.xg.ml), F: last.f3[j] }; }), false).ok; }
const TEST = {
  app: (v, ch) => chordFit(v.c, ch).ok && thirdOK(v.pe, ch) && outsiderRatio(v.c, ch) <= OUTSIDER_MAX,
  fit: (v, ch) => chordFit(v.c, ch).ok,
  resid: (v, ch) => { const P = chordParse(ch); const r = residual(v.c, P.pcs); let best = 1; for (const x of CHORD_VOCAB) { const q = residual(v.c, x.pcs) * (x.pcs.length > 3 ? 1.1 : 1); if (q < best) best = q; } return r < .35 && r <= best + .05; },
};
function frames(x, sr, V) { const out = []; let xt = null; if (V === 'xt') { const A = XT_MAKE(XT_B64, .35); A.setReduction(1, 1); xt = (y, tm, M, C) => A.frame(y, tm, M, C); }
  const E = new PCE.Engine({ xt, onFrame: fr => out.push(V === 'app' || V === 'xt' ? appView(fr) : view(fr, V)) }); E.onBlock({ samples: x, firstOutputFrame: 0, generation: 1, firstFrameTimeNs: 0, timingQuality: 0, anchorRevision: 0 }); return out; }
/* SOFT=gain (e.g. .1 = 20 dB softer) and NOISE=rms of added mic-like noise (white plus 50 Hz hum), seeded */
function soften(w) { const g = +process.env.SOFT || 1, nz = +process.env.NOISE || 0; if (g === 1 && !nz) return w; let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
  const y = new Float32Array(w.x.length); for (let i = 0; i < y.length; i++) { let n = 0; if (nz) { let u = 0; for (let k = 0; k < 6; k++) u += rnd(); n = (u - 3) * nz * 1.41 + nz * .5 * Math.sin(2 * Math.PI * 50 * i / w.sr); } y[i] = w.x[i] * g + n; } return { x: y, sr: w.sr }; }
function run(dir, V, testName, limit) {
  const test = TEST[testName.replace('+gate', '')]; const per = {}; let acc = 0, accN = 0, fa = 0, faN = 0;
  for (const k of Object.keys(NAMES)) {
    const files = fs.readdirSync(path.join(dir, k)).filter(f => f.endsWith('.wav')).sort((a, b) => parseInt(a.replace(/\D/g, '')) - parseInt(b.replace(/\D/g, ''))).filter((_, i) => i % (+process.env.STEP || 1) === (+process.env.OFF || 0)).slice(0, limit);
    let ok = 0;
    for (const f of files) {
      const { x, sr } = soften(readWav(path.join(dir, k, f))); const fr = frames(x, sr, V);
      let peak = 0; for (const v of fr) peak = Math.max(peak, v.rms); const start = fr.find(v => v.rms > peak * .3); if (!start) continue;
      const win = fr.filter(v => v.t >= start.t && v.t <= start.t + .35 && v.max > 0);
      const gate = testName.endsWith('+gate');
      const decide = ch => { let run2 = 0; for (let i = 0; i < win.length; i++) { const v = win[i]; if (test(v, ch)) { if (++run2 >= 2 && (!gate || gateOK(win.slice(0, i + 1), ch))) return true; } else run2 = Math.max(0, run2 - 1); } return false; };
      if (decide(NAMES[k])) { ok++; acc++; } accN++;
      for (const o of Object.values(NAMES)) if (o !== NAMES[k]) { faN++; if (decide(o)) fa++; }
    }
    per[NAMES[k]] = Math.round(ok / files.length * 100);
  }
  return { accept: (acc / accN * 100).toFixed(1), falseAccept: (fa / faN * 100).toFixed(1), per };
}
if (require.main === module) {
  const dir = process.argv[2], lim = +process.env.LIMIT || 200;
  const base = { thr: 1.6, ghost: true, g2: .6, g3: .8, g4: .5, cut: .12, pow: .5 };
  const variants = { app: ['app', 'app'], xt: ['xt', 'app'], 'xt+gate': ['xt', 'app+gate'], v22: [base, 'fit'], noghost: [{ ...base, ghost: false }, 'fit'], resid: [base, 'resid'], residNoGhost: [{ ...base, ghost: false }, 'resid'] };
  for (const name of (process.argv.slice(3).length ? process.argv.slice(3) : Object.keys(variants))) {
    const [V, t] = variants[name]; const r = run(dir, V, t, lim);
    console.log(`${name.padEnd(14)} right chord accepted ${r.accept}%   wrong chord accepted ${r.falseAccept}%   per chord ${JSON.stringify(r.per)}`);
  }
}
module.exports = { readWav, view, appView, residual, frames, run, TEST, NAMES, chordParse, chordTemplate, cosSim, CHORD_VOCAB, chordFit: global.chordFit, CHORD_SHAPES };
