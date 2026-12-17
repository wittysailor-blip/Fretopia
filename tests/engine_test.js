// Host fixtures for the PlayChord audio processing engine (02_AUDIO_PROCESSING_ENGINE.md §8).
// Run: node tests/engine_test.js
'use strict';
const PCE = require('../src/engine.js')();
const { Engine, tables, gridIndex, BANDS, WINDOW, makeFFT, magSpectrum, Crosstalk, Latency, Win, winDiff, roundAway, FS, W, F } = PCE;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; } else { fail++; console.log('FAIL', m); } };
const near = (a, b, atol, rtol = 0) => Math.abs(a - b) <= atol + rtol * Math.abs(b);
const rng = (seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; })(12345);
const sec = t => console.log('--', t);

sec('layout');
ok(BANDS.L === 1136 && BANDS.lowCount === 7, `L=${BANDS.L} lowCount=${BANDS.lowCount} (expected 1136 and 7)`);

sec('framing: blocks of 4095, 1, 2048');
{
  const starts = []; const e = new Engine({ onFrame: fr => starts.push(fr.frameStart) });
  const sig = new Float32Array(8192).map((_, i) => ((i * 7919) % 1000) / 1000 - 0.5);
  let pos = 0; const block = (n, extra = {}) => { e.onBlock({ samples: sig.slice(pos, pos + n), firstOutputFrame: pos, generation: 1, firstFrameTimeNs: Math.round(pos / FS * 1e9), timingQuality: 0, anchorRevision: 0, ...extra }); pos += n; };
  block(4095); ok(starts.length === 0, 'no frame before 4096 samples');
  block(1); ok(starts.join() === '0', 'first frame at 0');
  block(2048); ok(starts.join() === '0,1024,2048', 'frames at 0,1024,2048 once each: ' + starts.join());
  // the frame starting at 1024 sees sample 1024 at its first position: check through the ring copy
  const e2 = new Engine(); let got = null; e2.onFrame = fr => { if (fr.frameStart === 1024) got = e2.x[0]; };
  e2.onBlock({ samples: sig.slice(0, 5120), firstOutputFrame: 0, generation: 1, firstFrameTimeNs: 0, timingQuality: 0, anchorRevision: 0 });
  ok(got === sig[1024], 'repeated sample keeps its ordinal');
  // a gap restarts fill without a partial frame
  const s3 = []; const e3 = new Engine({ onFrame: fr => s3.push(fr.frameStart) });
  e3.onBlock({ samples: sig.slice(0, 3000), firstOutputFrame: 0, generation: 1, firstFrameTimeNs: 0, timingQuality: 0, anchorRevision: 0 });
  e3.onBlock({ samples: sig.slice(0, 3000), firstOutputFrame: 5000, generation: 1, firstFrameTimeNs: 0, timingQuality: 0, anchorRevision: 0 });
  ok(s3.length === 0, 'gap: no partial frame');
  e3.onBlock({ samples: sig.slice(0, 1096), firstOutputFrame: 8000, generation: 1, firstFrameTimeNs: 0, timingQuality: 0, anchorRevision: 0 });
  ok(s3.join() === '5000', 'gap: fill restarts at the new ordinal ' + s3.join());
  // stale generation is ignored; invalid sample discards the block and flags the next
  const e4 = new Engine(); e4.onBlock({ samples: sig.slice(0, 100), firstOutputFrame: 0, generation: 5, firstFrameTimeNs: 0, timingQuality: 0, anchorRevision: 0 });
  e4.onBlock({ samples: sig.slice(0, 100), firstOutputFrame: 100, generation: 4, firstFrameTimeNs: 0, timingQuality: 0, anchorRevision: 0 });
  ok(e4.diag.stale === 1 && e4.fill === 100, 'stale generation ignored');
  e4.onBlock({ samples: Float32Array.of(0, NaN), firstOutputFrame: 100, generation: 5, firstFrameTimeNs: 0, timingQuality: 0, anchorRevision: 0 });
  ok(e4.diag.invalid === 1 && e4.fill === 100 && e4.pendingDisc, 'invalid block discarded atomically, next flagged');
  // centre time on the half-sample coordinate
  const e5 = new Engine(); let fr5 = null; e5.onFrame = fr => fr5 = fr;
  e5.onBlock({ samples: new Float32Array(4096), firstOutputFrame: 0, generation: 1, firstFrameTimeNs: 1e9, timingQuality: 0, anchorRevision: 0 });
  ok(fr5.timeCenterNs === 1e9 + roundAway(4095 / 2 * 1e9 / FS) && fr5.timeEndExclusiveNs === 1e9 + roundAway(4096 * 1e9 / FS), 'centre and end times');
}

sec('unwindowed normalized FFT, N=8192');
{
  const fft = makeFFT(8192), re = new Float64Array(8192), im = new Float64Array(8192), out = new Float32Array(4097), rect = new Float32Array(8192).fill(1);
  const x = new Float32Array(8192); x[0] = 1; magSpectrum(fft, 8192, x, rect, 8192, re, im, out);
  ok(out.every(v => near(v, 1 / 8192, 2e-6, 2e-5)), 'impulse: 1/8192 at all 4097 bins');
  const k0 = 100, k1 = 333; for (let n = 0; n < 8192; n++) x[n] = Math.cos(2 * Math.PI * k0 * n / 8192);
  magSpectrum(fft, 8192, x, rect, 8192, re, im, out); ok(near(out[k0], 0.5, 2e-6, 2e-5), 'unit sine: 0.5 at its bin ' + out[k0]);
  for (let n = 0; n < 8192; n++) x[n] = Math.cos(2 * Math.PI * k0 * n / 8192) + 0.25 * Math.sin(2 * Math.PI * k1 * n / 8192);
  magSpectrum(fft, 8192, x, rect, 8192, re, im, out); ok(near(out[k1], 0.125, 2e-6, 2e-5) && near(out[k0], 0.5, 2e-6, 2e-5), 'second sinusoid 0.125');
  for (let n = 0; n < 8192; n++) x[n] = n % 2 ? -1 : 1;
  magSpectrum(fft, 8192, x, rect, 8192, re, im, out); ok(near(out[4096], 1, 2e-6, 2e-5) && out.slice(0, 4096).every(v => v < 1e-6), 'alternating ±1: Nyquist only');
}

sec('windowed impulse at n=0');
{
  const e = new Engine(); let fr = null; e.onFrame = x => fr = x;
  const x = new Float32Array(4096); x[0] = 1;
  e.onBlock({ samples: x, firstOutputFrame: 0, generation: 1, firstFrameTimeNs: 0, timingQuality: 0, anchorRevision: 0 });
  const w0 = WINDOW[0] / 8192; ok(e.M.every(v => near(v, w0, 2e-6, 2e-5)), 'every magnitude window[0]/8192');
  ok(near(fr.rawMicRms, WINDOW[0] / 64, 2e-6, 2e-5), 'raw RMS window[0]/64: ' + fr.rawMicRms);
  ok(e.M.every((v, i) => v === e.C[i]), 'M and C identical without playback');
  ok(e.work[0] === 0 && e.work[1] === 0 && e.work[2] === 0 && e.work.slice(0, BANDS.lowCount - 1).every(v => v === 0), 'salience copy: low bins and first three cleared');
  const Mbefore = e.M.slice(); PCE.whiten(e.M, e.work, e.resp, e.wh, new Float32Array(56), e.en); ok(Mbefore.every((v, i) => v === e.M[i]), 'raw M unchanged by whitening');
}

sec('grid');
{
  const t = tables('guitar', 440);
  ok(t.G === 378, 'Guitar 378 elements'); ok(Math.abs(Math.log2(t.freq[3] / 440) * 12 + 69 - 35) < 1e-5, 'index 3 is MIDI 35');
  ok(Math.abs(Math.log2(t.freq[374] / 440) * 12 + 69 - 88) < 1e-5, 'index 374 is MIDI 88'); ok(t.freq[241] === 440, 'A4 is index 241');
  ok(near(t.freq[0], 60.2259, 1e-3) && near(t.freq[377], 1351.5576, 1e-3), `endpoints ${t.freq[0]} ${t.freq[377]}`);
  const mid = t.edges[100]; ok(gridIndex(t, mid) === 100, 'midpoint selects lower');
  const up = mid * (1 + Number.EPSILON); ok(gridIndex(t, up) === 101, 'next value above selects upper');
  ok(gridIndex(t, 1) === 0 && gridIndex(t, 1e5) === 377, 'saturates at the ends');
  ok(t.durMs > 60 && t.beta === 52, 'beta 52 for a 92.9 ms window');
}

sec('harmonic bins');
{
  ok(roundAway(2.5) === 3 && roundAway(2.4999999) === 2, 'roundAway at 2.5');
  const t = { G: 1, start: Int32Array.of(0, 3), low: Int32Array.of(1, 4, 7), high: Int32Array.of(3, 5, 7), w: Float32Array.of(0.5, 2, 0.25), scale: 1 };
  const wh = Float32Array.of(9, 1, 3, 2, 5, 4, 100, 8), out = new Float32Array(1); PCE.salience(t, wh, out);
  ok(out[0] === Math.fround(Math.fround(Math.fround(0.5 * 3) + Math.fround(2 * 5)) + Math.fround(0.25 * 8)), 'max per interval times weight, summed: ' + out[0]);
}

sec('silence and noise');
{
  const e = new Engine(); const frs = []; e.onFrame = x => frs.push(x);
  e.onBlock({ samples: new Float32Array(4096 + 1024 * 5), firstOutputFrame: 0, generation: 1, firstFrameTimeNs: 0, timingQuality: 0, anchorRevision: 0 });
  const last = frs[frs.length - 1];
  ok(last.rawSalience[0].every(v => v === 0) && last.rawSalience[1].every(v => v === 0), 'salience zero'); ok(last.noteDiff1[0].every(v => v === 0) && last.fluxScaled === 0, 'differences and flux zero');
  ok(last.rawMicRms === 0 && last.residualMicRms === 0, 'RMS zero'); const e0 = last.erb[0][0]; ok(e0 > 0 && last.erb[0].every(v => v === e0), 'ERB = positive floor value ' + e0);
  ok(last.maxSalienceBin === -1 && last.maxDiffBin === -1, 'no peaks');
  const n = new Engine(); let fr = null; n.onFrame = x => fr = x; const x = new Float32Array(4096 * 2).map(() => (rng() - 0.5) * 0.2);
  n.onBlock({ samples: x, firstOutputFrame: 0, generation: 1, firstFrameTimeNs: 0, timingQuality: 0, anchorRevision: 0 });
  ok(fr.rawSalience[0].every(v => isFinite(v) && v >= 0) && fr.erb[0].every(v => v > 0) && fr.noiseFloor.every(v => isFinite(v) && v >= 0), 'seeded noise: finite, nonnegative');
}

sec('musical fixtures: 110 Hz');
{
  const peak = sig => { const e = new Engine(); let fr = null; e.onFrame = x => fr = x; e.onBlock({ samples: sig, firstOutputFrame: 0, generation: 1, firstFrameTimeNs: 0, timingQuality: 0, anchorRevision: 0 }); return [fr, e.t.freq[fr.maxSalienceBin]]; };
  const sine = new Float32Array(4096).map((_, n) => Math.sin(2 * Math.PI * 110 * n / FS));
  const rich = new Float32Array(4096).map((_, n) => { let v = 0; for (let h = 1; h <= 8; h++) v += Math.sin(2 * Math.PI * 110 * h * n / FS) / h; return v * 0.4; });
  const [f1, p1] = peak(sine), [f2, p2] = peak(rich);
  ok(Math.abs(p1 - 110) < 1, 'sine peak at 110 Hz: ' + p1); ok(Math.abs(p2 - 110) < 1, 'harmonic-rich peak at 110 Hz: ' + p2);
  const j = 45 - 35; ok(f2.note[0][j] === Math.max(...f2.note[0]), 'note A2 strongest in the note view');
  // a later transient after silence raises flux
  const e = new Engine(); const frs = []; e.onFrame = x => frs.push(x); const s = new Float32Array(4096 + 1024 * 8);
  for (let n = 4096 + 1024 * 4; n < s.length; n++) s[n] = 0.5 * Math.sin(2 * Math.PI * 220 * n / FS) * Math.exp(-(n - 4096 - 4096) / 8000);
  e.onBlock({ samples: s, firstOutputFrame: 0, generation: 1, firstFrameTimeNs: 0, timingQuality: 0, anchorRevision: 0 });
  ok(frs.some(fr => fr.fluxScaled > 0) && frs.some(fr => fr.maxWindowDiff1[0].some(v => v > 0)), 'transient: flux and window differences rise');
}

sec('transfer and windows');
{
  const w = new Win(3); w.push(2); w.push(2); w.push(1); ok(w.n === 3 && w.Q(0) === 1 && w.Q(1) === 2, 'duplicates kept'); w.push(5); ok(w.s.map(x => x[0]).join() === '1,2,5', 'oldest evicted: ' + w.s.map(x => x[0]).join());
  const ct = new Crosstalk(), P = new Float32Array(4097).fill(0.02), M = new Float32Array(4097).fill(0.01), C = new Float32Array(4097);
  for (let i = 0; i < 12; i++) ct.cancel(M, P, true, 1, C);
  ok(near(ct.g[10], 0.25, 1e-9), 'uniform 0.5 echo amplitude gives power ratio 0.25: ' + ct.g[10]);
  const ct2 = new Crosstalk(); for (let b = 0; b < ct2.B; b++) { ct2.g[b] = 0.25; ct2.ready[b] = 1; }
  const M2 = new Float32Array(4097).fill(1), P2 = new Float32Array(4097).fill(2), C2 = new Float32Array(4097); ct2.cancel(M2, P2, false, 1, C2);
  ok(near(C2[100], 0.5, 1e-6), 'M=1,P=2,H=0.5: capped, C=0.5: ' + C2[100]);
}

sec('latency: reference delayed by 12 short hops');
{
  const L = new Latency(); const N = 512, hop = 256, total = 260 * hop + N + 12 * hop; const src = new Float32Array(total + 12 * hop);
  let env = 0; for (let n = 0; n < src.length; n++) { if (n % 2205 === 0) env = rng() < 0.5 ? 1 : 0.05; src[n] = (rng() - 0.5) * env; }
  const play = src, mic = new Float32Array(src.length); for (let n = 12 * hop; n < src.length; n++) mic[n] = src[n - 12 * hop];
  let last = null; for (let i = 0; i < 260; i++) { const ev = L.pair(i, mic.subarray(i * hop, i * hop + N), play.subarray(i * hop, i * hop + N)); if (ev) last = ev; }
  ok(L.locked && L.delay === 3072, `locked at ${L.delay} samples (${(L.delay / FS * 1000).toFixed(6)} ms), last ${last && last.kind} r=${last && last.c.r}`);
  const L2 = new Latency(), sil = new Float32Array(N); for (let i = 0; i < 200; i++) L2.pair(i, sil, sil); ok(!L2.locked, 'silence does not lock');
}

sec('history and tensor');
{
  const d = Float32Array.of(1, 1, -2), mx = winDiff(d, false), mn = winDiff(d, true);
  ok(mx.join() === '1,1,1', 'clipped positive max'); ok(near(mn[0], 1, 1e-7) && near(mn[1], 2 / 3, 1e-7) && near(mn[2], 0.5, 1e-7), 'means 1, 2/3, 1/2');
  const e = new Engine(); const frs = []; e.onFrame = x => frs.push(x); const s = new Float32Array(4096 + 1024 * 3).map((_, n) => 0.3 * Math.sin(2 * Math.PI * (196 + n / 300) * n / FS));
  e.onBlock({ samples: s, firstOutputFrame: 0, generation: 1, firstFrameTimeNs: 0, timingQuality: 0, anchorRevision: 0 });
  ok(!frs[0].historyValid1 && !frs[0].historyValid3 && frs[0].noteDiff1[0].every(v => v === 0), 'first row has no prior fields');
  ok(frs[3].historyValid3 && frs[3].noteDiff3[0].every((v, j) => v === Math.fround(frs[3].note[0][j] - frs[0].note[0][j])) && frs[3].noteDiff1[0].every((v, j) => v === Math.fround(frs[3].note[0][j] - frs[2].note[0][j])), 't=3 subtracts t=2 and t=0');
  const t0 = frs[0].onsetTensor; ok(t0[1120] === frs[0].erb[0][0] && t0[1121] === frs[0].erb[1][0] && t0.slice(0, 1120).every(v => v === 0), 'first write in row 10');
  const t1 = frs[1].onsetTensor; ok(t1[1008] === frs[0].erb[0][0] && t1[1009] === frs[0].erb[1][0], 'next write shifts to 1008,1009');
  ok(frs[0].validRowCount === 1 && frs[3].validRowCount === 4 && frs[0].frameSequence === 0, 'row counts and sequence');
  e.onBlock({ samples: s.slice(0, 100), firstOutputFrame: 99999, generation: 1, firstFrameTimeNs: 0, timingQuality: 0, anchorRevision: 0 });
  ok(e.seq === 0 && e.fill === 100 && e.alpha === 0, 'reset returns state to startup');
}

sec('speed');
{
  const e = new Engine(); let n = 0; e.onFrame = () => n++; const s = new Float32Array(FS * 5).map(() => (rng() - 0.5) * 0.3); const t0 = process.hrtime.bigint();
  e.onBlock({ samples: s, firstOutputFrame: 0, generation: 1, firstFrameTimeNs: 0, timingQuality: 0, anchorRevision: 0 }); const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log(`   ${n} frames in ${ms.toFixed(0)} ms: ${(ms / n).toFixed(2)} ms per hop (budget 11.6 ms on the slowest phone, 23.2 ms real time)`);
  ok(ms / n < 11.6, 'per-hop time under budget on this host');
}
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
// Exercise the packed lesson worker on the same CI run as the DSP core.
require('./guitar_timing_test.js');
