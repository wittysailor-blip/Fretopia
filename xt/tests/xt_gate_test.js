// §11 worked checks for the XT noise gates (src/xtgate.js). Run: node tests/xt_gate_test.js
'use strict';
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../src/xtgate.js'), 'utf8');
const S = {};
const XG = new Function('S', src + ';return XG;')(S);
let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) pass++; else { fail++; console.log('FAIL', msg); } };
const f = Math.fround;
// single note, lower floor: MIDI 64, minimum 38 -> j 26, mean 0.35, three floor values 0.1
let r = XG.noteGate(f(.35), Math.max(f(.1), f(.1), f(.1)), 64 - 38);
check(Math.abs(r.threshold - 0.5599999904632568) < 1e-15, `mode-0 threshold ${r.threshold}`);
check(r.ok && r.ratio === f(3.5), `ratio 3.5 passes (${r.ratio})`);
// same note, higher floor 0.7: ratio 0.5 fails
r = XG.noteGate(f(.35), f(.7), 26);
check(!r.ok && r.ratio === f(.5), `ratio 0.5 fails (${r.ratio})`);
// silence: target and floor zero -> guarded ratio 0 fails
r = XG.noteGate(0, 0, 26);
check(!r.ok && r.ratio === 0, 'silence fails');
// equality fails the strict comparison
r = XG.noteGate(0, f(1), 40); check(!r.ok && r.threshold === 0 && r.ratio === 0, 'equality (ratio 0 = threshold 0) fails the strict comparison');
// mode 1 threshold
r = XG.noteGate(f(.35), f(.1), 26, 1); check(Math.abs(r.threshold - (f(1 - f(.35)) * 1.6 + f(.35) * 1.9)) < 1e-15, 'mode-1 threshold');
// time association: frames 1..4 inside the 80 ms window contribute, frame 5 supplies the floor
const frames = [{ t: 0, ns: .3 }, { t: .023, ns: .4 }, { t: .046, ns: .35 }, { t: .07, ns: .35 }, { t: .093, ns: 9 }];
const inWin = frames.filter(x => x.t <= .08).map(x => f(x.ns));
check(inWin.length === 4 && XG.meanTarget(inWin) === f(f(f(f(f(.3) + f(.4)) + f(.35)) + f(.35)) / 4), 'frames 1..4 contribute target salience');
// chord string, two frames: enhanced 4 and 2, floor bins 1,2,1 -> F 2, long mic level 2
const one = { active: true, ns: [4, 2], ml: [2, 2], F: Math.max(1, 2, 1) };
r = XG.chordGate([one, null, null, null, null, null], true);
check(r.chordNoise === 1.5 && r.chordMic === 1.5 && r.ok, `per-string noise 6/(2x2)=1.5 and mic (2+1)/2=1.5 (${r.chordNoise}, ${r.chordMic})`);
// average over pitched strings, not every string must pass
const weak = { active: true, ns: [1, 1], ml: [2, 2], F: 1 }, strong = { active: true, ns: [4, 4], ml: [2, 2], F: 2 };
r = XG.chordGate([weak, strong, strong, { active: false, ns: [] }, null, null], false);
check(r.pitched === 3 && Math.abs(r.chordNoise - f(f(f(f(1) + f(2)) + f(2)) / 3)) === 0 && r.ok, `pitched-string average (${r.chordNoise})`);
r = XG.chordGate([weak, weak, weak], false); check(!r.ok && r.chordNoise === 1, 'below 1.5 fails');
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
