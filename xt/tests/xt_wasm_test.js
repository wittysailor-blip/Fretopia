// The crosstalk engine's WebAssembly build against its host build: the same scripted session (crosstalk/xt_dump.cpp)
// must give the same output bits. Run: make -C crosstalk wasm xt_dump && node tests/xt_wasm_test.js
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'src/xt_wasm.js'), 'utf8');
const b64 = src.match(/XT_WASM_B64="([^"]+)"/)[1];
const f = Math.fround;
const env = { cosf: x => f(Math.cos(x)), sinf: x => f(Math.sin(x)), atanf: x => f(Math.atan(x)), powf: (a, b) => f(Math.pow(a, b)), log10f: x => f(Math.log10(x)), cos: Math.cos };
const inst = new WebAssembly.Instance(new WebAssembly.Module(Buffer.from(b64, 'base64')), { env });
const X = inst.exports, mem = () => X.memory.buffer;
const buf = (k, n) => new Float32Array(mem(), X.xt_buf(k), n);
let st = 12345 >>> 0;
const rnd = () => { st = (Math.imul(st, 1664525) + 1013904223) >>> 0; return f(f(((st >>> 8) & 0xffff) / 65536) - .5); };
const bits = x => { const a = new Float32Array([x]); return new Uint32Array(a.buffer)[0]; };
const hex = u => (u >>> 0).toString(16).padStart(8, '0');
const hashArr = a => { let h = 2166136261 >>> 0; for (let i = 0; i < a.length; i++) { h = (h ^ bits(a[i])) >>> 0; h = Math.imul(h, 16777619) >>> 0; } return h; };
X.xt_init(44100, .35);
const M = X.xt_dim(3), n = X.xt_dim(0), lines = [];
for (let step = 0; step < 40; step++) {
  const L = buf(4, 1024), R = buf(5, 1024), mic = buf(6, 1024);
  for (let i = 0; i < 1024; i++) { L[i] = rnd(); R[i] = f(rnd() * .5); }
  X.xt_play_write(1024, (step + 1) * 23219954.0);
  for (let i = 0; i < 1024; i++) { const a = f(rnd() * f(.3)); mic[i] = f(a + f(L[i] * f(.2))); }
  X.xt_lat_add_mic(1024);
  const code = X.xt_lat_update((step + 1) * 23219954.0, (step + 1) * 23219954.0);
  const fr = buf(0, n);
  for (let i = 0; i < n; i++) fr[i] = f(rnd() * f(.4));
  X.xt_mic_spectrum();
  X.xt_align((step + 1) * 23219954.0, 600000);
  const lev = X.xt_cancel();
  X.xt_front_process(step & 1);
  const N = X.xt_front_dim(1), K = X.xt_front_dim(2), fb = (k, n) => new Float32Array(X.memory.buffer, X.xt_front_buf(k), n);
  X.xt_notes_push((step + 1) * 232200.0, lev, X.xt_raw_rms());
  const ev = new Float64Array(X.memory.buffer, X.xt_ev_in(), 32), open = [64, 59, 55, 50, 45, 40];
  ev[0] = 45 + (step * 7) % 30; ev[1] = step % 6; for (let i = 0; i < 6; i++) ev[2 + i] = open[i];
  ev[8] = step % 4 === 3 ? 1 : 0; ev[9] = (step - 2) * 232200.0; ev[10] = 1500000; ev[11] = step % 3 ? 2000000 : -1; ev[12] = 1000000;
  ev[13] = step % 5 === 0 ? 1200000 : -1; ev[14] = -1; ev[15] = 1; ev[16] = step % 7 === 0 ? 1 : 0; ev[17] = step === 0 ? 1 : 0; ev[18] = step % 2; ev[19] = 1300000; ev[20] = 1;
  const acc = X.xt_ev_eval(), o = new Float64Array(X.memory.buffer, X.xt_ev_out(), 32);
  const nl = `${acc} ${o[1] | 0} ${hex(bits(o[2]))} ${hex(bits(o[3]))} ${hex(bits(o[4]))} ${hex(bits(o[7]))} ${hex(bits(o[10]))} ${o[12] | 0} ${hex(bits(o[13]))} ${o[14].toFixed(0)} ${o[15].toFixed(0)} ${X.xt_notes_stat(2).toFixed(0)} || `;
  lines.push(nl + `${step} ${hex(hashArr(buf(1, M)))} ${hex(hashArr(buf(2, M)))} ${hex(hashArr(buf(3, M)))} ${hex(bits(lev))} ${code} ${hex(bits(X.xt_lat_last(0)))} ${hex(bits(X.xt_lat_last(1)))} | ${hex(hashArr(fb(20, N)))} ${hex(hashArr(fb(21, N)))} ${hex(hashArr(fb(22, K)))} ${hex(hashArr(fb(23, N)))} ${hex(bits(X.xt_front_level(1)))} ${hex(bits(X.xt_front_level(2)))}`);
}
const host = execFileSync(path.join(ROOT, 'crosstalk/xt_dump')).toString().trim().split('\n');
let same = 0, diffs = [];
for (let i = 0; i < lines.length; i++) { if (lines[i] === host[i]) same++; else diffs.push(`wasm ${lines[i]}\nhost ${host[i]}`); }
console.log(`WebAssembly vs host: ${same} of ${lines.length} steps bit-identical (A, P, W, level, latency, note levels, raw note levels, noise floor, local floors, mic level, follower, note decision: accept, reason, level, punches, enhanced/raw, floor ratio, rival, timing, stable pitch)`);
if (diffs.length) console.log(diffs.slice(0, 4).join('\n'));
process.exit(diffs.length ? 1 : 0);
