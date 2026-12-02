# Crosstalk cancellation engine (Fretopia XT)

This is a C++ implementation of `CROSSTALK_CANCELLATION_ENGINE_BUILD_SPEC.md`, covering its supported path only:

- mono playback;
- one common analysis rate (44.1 kHz);
- background compensation `bg = 0`.

It lives on the `crosstalk-xt` branch and is published as a separate app: **Fretopia XT**.

- **Web:** https://wittysailor-blip.github.io/Fretopia/xt/
- **Android:** app id `com.fretopia.xt`. It installs next to Fretopia.

## Files

| File | What it is |
|---|---|
| `xt.h`, `xt.cpp` | The engine. <br>• §2: reductions (Dot, SumElements by address). <br>• §5: main spectrum, i.e. the selected real FFT: tables, pair bit reversal, four-way and two-way stages, real postprocessing, 1/L scaling, M = 1136 bins, low-prefix clear. <br>• §6–§7: canceller (150 Hz bands, peak-power EMA, eligibility-filtered rank histories, median cap, interpolation, energy diagnostics and parity, separate 1.13/1.70 factors, bypass, response reset). <br>• §3.2/§4.1: aligner. <br>• §8: latency estimator (N = 256 features, means, variance, D/E caches, correlation recurrence with the unsigned slot index, candidate and rejection order). <br>• §9.2: managed estimate handler. |
| `xt_math.cpp` | `cosf`, `sinf`, `atanf`, `powf`, `log10f` and `cos`, written in plain binary64. The host build and the WebAssembly build therefore give the same bits. On 200,000 test points each these are correctly rounded; glibc's versions are not. They are stand-ins for the reference's CRT functions (U09); they don't copy them. |
| `xt_front.h`, `xt_front.cpp` | The noise-handling front end (see the section below). |
| `xt_notes.h`, `xt_notes.cpp` | Pitch and note recognition: frame history, onset search, tonal features, rival-note and neighbour checks, stable pitch, the single-note decision (see "Pitch and note recognition" below). |
| `front_test.cpp`, `notes_test.cpp` | Host checks for the front end and the note decision; with `xt_test.cpp`, 202 checks in all. |
| `xt_api.cpp` | C entry points: the spectrum-level `xt_cancel` plus buffers, alignment, latency, handler and resets. |
| `xt_test.cpp` | The crosstalk engine's host checks, listed under Tests below. |
| `xt_dump.cpp`, `../tests/xt_wasm_test.js` | The same scripted session run on the host build and the WebAssembly build. All outputs (A, P, W, level, latency) are compared bit for bit: 40 of 40 steps are identical. |
| `../src/xt_wasm.js` | The WebAssembly module (42 KB, no imports, no libc), base64-encoded. `make wasm` rebuilds it. |

Build and test:

```
make -C crosstalk test
make -C crosstalk wasm xt_dump && node tests/xt_wasm_test.js
```

## Noise handling and the recognition front end

These come from `PlayChord_Audio_Processing_and_Noise_Handling.md` and live in `xt_front.h` / `xt_front.cpp`.

**Implemented as specified:**
- §7 56-band ERB whitening:
  - triangular band power and the guarded band-power floor;
  - §8 cube-root compression of band amplitude;
  - knot interpolation of per-bin gains.
- Appendix B pitch grid:
  - range 38..84 for standard tuning, 329 fine bins; it grows with the chart's highest pitch;
  - forward-search note centres;
  - harmonic tuples (19 harmonics, period-spread bounds, ERB weights);
  - salience with bias 52 and divisor 3;
  - low-pitch boost up to 182.4 Hz;
  - per-note reduction (chords (1,1), single guitar notes (2,3)).
- §9 / §10 adaptive noise floor on the boosted working salience:
  - harmonic exclusion mask;
  - leak coefficient;
  - prefix-sum average with radius 21;
  - lifetime on range change.
- §12 level monitor (0.1667 exponent) and salience follower.
- §1 capture ring and feeder time; §2 sample-clock estimator (host only, see below).
- §11 gates are in `src/xtgate.js`: the ordinary single-note gate (mode-0 threshold) and the conventional chord gate (pitched-string average ≥ 1.5; microphone ratio ≥ 1.15 when enabled).

**Routing:**
- Working pass: the crosstalk W when cancelled, else A. It is the only pass that teaches the floor.
- Raw pass: A.
- The front end's enhanced note levels and noise floor replace the app engine's in the frames the recogniser reads.
- The gates run before a hit is scored (`Player.gatePass`, `src/min.js`) and in the chord screen's "would it count".

**App decisions (ADAPTER):**

| Area | Decision |
|---|---|
| Timestamps | The AudioContext clock, as before. The §2 estimator assumes a fixed 44,100 Hz native counter, which is not the browser's or the phone's clock. It is built and tested on the host but not used in the app. It also needs a fused multiply-add, which WebAssembly MVP lacks. |
| Floor peak | The supplied peak is the −1 sentinel (first maximum of the vector). |
| Evaluation mode | 0 (the worked example's). |
| Tonal start | The note's detected attack, else its first matching reading. |
| Chord evaluation window | 300 ms (the stated maximum tolerance). |
| Chord microphone-ratio check | Off unless `S.xtMic` is set. |

**Measured (this build):**
- Real strums (jim2012Chords, every 10th file, evaluation only):
  - app front end: 97.0% right chord accepted, 2.1% wrong chord accepted;
  - XT front end: the same.
  - First 60 per chord: XT 98.5% / 2.2%.
  - Am↔Em and C↔G confusions: 0 of 40 each, both front ends.
- Fan and hum noise alone: 1 of 90 windows accepted by the chord rule, 0 with the §11 gate.
- Synthetic room render, `tests/mic_test.py` case 8 (Am and C played over an Em/G song): wrong chords score about 30% with the XT front end, against 8–16% with the app front end (3 runs each).
  - This regression is real, but it shows only on the synthetic render (noise-convolved reverb tail).
  - Making the app's harmonic subtraction or floor margin stronger made the real strums worse (up to 3.9% or 7.7% wrong), so neither was changed.
  - Use the "App front end" chip to compare on a real guitar.
- Backing-only cancellation (`tests/xt_integration_test.py`): 7%, the same with either front end. An earlier 34% run came with a 125 ms round-trip estimate instead of 99 ms, so it is estimator variance, not the front end.
| Follower epsilon | The §11 epsilon. |
| Reduction neighbourhood | Chosen per song rather than per chart event. |
| Other acceptance conditions | Tonal level ≥ 70, competition, octave and the neural route are not specified in enough detail. The app's own chord and pitch rules still decide those parts. |

**Measured on the 2,000 real guitar strums (1-in-10 sample):**
- With the XT front end, right chords are accepted 97.0% and wrong chords 2.1%, the same as the app's own front end.
- With the chord noise gate added, the numbers are unchanged. Per-chord gate values: true chord 5th percentile 1.99, median 3.07.
- On fan-like noise plus 50/100/150 Hz hum, 1 of 90 chord questions passed the chord rule and none passed the gate.

## Pitch and note recognition

Source: `PlayChord_Pitch_Note_Recognition_and_Noise_Handling.md`, implemented in `xt_notes.*` on top of the front end. It runs in the recognition worker. The app gives it each guitar tab note and plays its verdict ("XT notes" chip; "App notes" switches back to the app's own rules).

**What is implemented, by mechanism:**

| Mechanism | In this build |
|---|---|
| 1–4, 6 Grid, harmonic salience, weighting, low-note boost, note reduction | The front end (above). The integer-note boost table is added for rival confidence. |
| 5 Pitch tolerance | (2,3) for guitar tab parts (all single notes), (1,1) for chords; the same radii drive the fine differences. |
| 7 Onset | 201-frame history (`ceil(4.6 s / hop) + 2`), reset sentinel and oldest-slot boundary. Fine D3 then D1 on the preboost copy; note one- and three-hop changes. Property dispatcher (codes 0, 1, 6, 7), relative-punch filter. Backward search, then first-seeded, strictly-greater maximum search. Constrained tolerances (repeat priority, TimeSpan halving with ties to even). Punch thresholds with the repeated-note and octave-below-open relaxations. Normalised punches. Tonal start by the property-0 search over `[o−2 frames − 1 ms, o + 1 ms]`. |
| 8 Tonal features | The seven fields, in binary32 accumulation order. Coefficient table, parameter set 0, both conditions. Clip and level ≥ 70. |
| 9 Rival note | Seed by property 7, two-step forward walk, first-equal loudest note, confidence with boost-ratio correction. Independent validation (onset, tonal, competition, mic ratio, enhanced/raw). |
| 10 Octave | Ordinary mode passes, as the document says. The wait-for-note outer-string test is not used (see below). |
| 11 Neighbour comparison | Window around the target excluding octaves and fifths, weighted median (lower value on equality, minimum on zero weights), `GetThreshold` on the mono path (base 0.27). |
| 12 Stable pitch | The nullable counter with onset, lock, ±1.33 search, octave/0.8 retention and jump rules, `RoundToInt` ties to even. Computed every frame; it is consumed only by wait-for-note continuation, which the app does not use. |
| Noise gate and decision | Live floor of the decision frame, `h = clamp((40−j)/40)`, mode-0 threshold `double(h)·1.6`, strict. Acceptance conjunction and the reason order 3 → 4 → 12 → 2 → 5 → 13 → 1. Unplucked branch (advance up to 150 ms) and the K rule are present, though tab parts are all plucked. |

**App decisions (ADAPTER):**

| Area | Decision |
|---|---|
| Route | PerformingExercise only. With "Wait for me" on, the app's own rules judge (the document's wait-for-note route needs duration and continuation scheduling it leaves partly open). |
| Clock | Frame times are the AudioContext clock at the frame centre (end − `trunc(0.5 × trunc(4096/44100 s))`). Chart onsets are mapped onto that clock plus the app's input latency, instead of subtracting the latency from frames. Song-time windows are divided by the playback speed. |
| Readiness | Not in the document. A note is decided on the first frame at which its onset window has closed and its 80 ms tonal window is complete. The floor is that frame's. |
| Chart inputs | Tab notes are single pitched strings. String index 0 = high E. Standard tuning. Configured tolerance 150 ms. Arpeggio permission = the chart-overlap rule (earlier note within 2 s still sounding past onset − 30 ms), per note rather than per batch. |
| Rival's tonal start | The document gives no start frame for the candidate's tonal check. It is selected the same way as the target's. |
| Residual/total level | The canceller's level and raw level when it ran, else the microphone level for both. It is a diagnostic only. |
| Unknown | Song-restart readiness, publication queue, device-change resets and wait-for-note duration are left as the document leaves them. |

**One discrepancy:** the worked check prints the j = 26 floor threshold as `.5599999904632568`, but `double(h)·1.6` is the next double up (`.55999999046325688`). The formula is implemented; the test accepts either, within one unit in the last place.

**Measured:**
- **Worked check (host):** level 80.81524658203125. Low floor: ratio 3.5, accepted. Elevated floor: ratio 0.5, rejected with reason 12. Silence: rejected with reason 3.
- **WebAssembly vs host:** 40 of 40 steps bit-identical, including each step's note decision.
- **Synthetic guitar in the app (`tests/mic_test.py`):**

| Case | XT notes | App notes |
|---|---|---|
| Clean (two songs) | 100%, 99% | 100%, 100% |
| Quiet room | 96% | 100% |
| Distant guitar | 99% | 100% |
| Strum during count-in | 97% | 100% |
| Wrong notes (two semitones off) | 0% | 3% |
| Silence | 0% | 0% |

- **Speed of the verdict:** about 245–258 ms after the note reaches the line, against 136–171 ms with the app's rules. The suite asks for 250 ms, so two cases miss it by a few milliseconds.
  - The floor is the document's: the attack search runs to 150 ms after the onset (the constrained tolerance), and frames are timed at their centre (46 ms).

## The app's play-along path, and where the engine sits

One play-along session runs like this:

1. **Microphone PCM and timestamps**
   - Web: the `fretopia-ear2` AudioWorklet (`src/listen.js`, `Ear.attach`) posts 256-sample blocks stamped with the AudioContext time of the last sample.
   - Android: the native engine posts blocks through `NativeBridge`; `src/native.js` stamps them on the same clock.
   - Both go to `Ear.push` → `Hear.push` (`src/hear.js`).
2. **Playback PCM (what the app plays)**
   - Everything the app sounds goes through `master` → compressor `comp` → `ctx.destination` (`src/base.html` `ac()`). This includes demo-song backing (`playDemoEv`), count-in clicks, "Hear it" and the backing loop.
   - The rate is the AudioContext rate; the layout is mono or stereo depending on the source.
   - Volume: `master.gain` 0.95 (set by `build.py`), plus the compressor.
   - XT taps `comp`, which is the final output node (`XT.startTap` in `src/xtapp.js`; the `fretopia-xt-tap` AudioWorklet). It posts 1,024-frame stereo blocks stamped like the microphone.
3. **Spectrum to recognition**
   - The recognition worker (`Hear.glue`) resamples the microphone to 44.1 kHz.
   - `Engine.onBlock` → `Engine.frame` (`src/engine.js`) computes the 4,096-sample frame's 8,192-point magnitude spectrum `M`.
   - It runs two salience passes: first on the working spectrum `C`, second on the raw spectrum `M`. Note levels and the noise floor come out of those passes.
   - Fretopia's `noteView` (`src/hear.js`) and the judging (`src/min.js`) read the result.
4. **Start, pause, seek, restart, route changes**
   - `Player.start`/`Player.reset` (`src/min.js`) and `Parts.seekTo`/`Parts.onReset` (`src/parts.js`) handle the transport.
   - `Mic.start`/`Mic.stop` handle the microphone.
   - Route changes arrive as `devicechange` events.

**Insertion point:** `Engine.frame`, before whitening and salience.

- The engine's main spectrum is on the same grid as the app's: 4,096-sample frame, 8,192 zero-padded, 1/L normalisation, the same magnitude scale and window shape. The app's whitening reads up to bin 1,135, which is exactly the spec's M = 1,136.
- In XT, `Engine.frame` calls the worker adapter (`src/xtwork.js`):
  - it computes the spec's exact A from the same 4,096 samples and writes it over `M[0..1136)`, which becomes the raw evidence for the second pass;
  - if a playback reference is available and cancelling is on, it aligns the playback frame, computes P with the same extractor, and runs `xt_cancel`;
  - it writes W into `C[0..1136)`, the working spectrum for the first pass.
- Bypass leaves `C = M`, so both passes get raw A.

## Recovered behaviour vs app decisions

**Recovered (implemented as specified):** §2–§8 equations, operation order and rounding as listed above, including:

- the 1.13 and 1.70 factors;
- strict eligibility and `roundAway` rank selection;
- energy denominator 50 and parity order;
- constant-endpoint interpolation;
- `epsC`/`epsL` bit patterns;
- the unsigned playback slot;
- rejection order and settling;
- the §9.2 handler medians;
- the §10 reset effects.

**App decisions (ADAPTER in the code):**

| Area | Decision |
|---|---|
| One analysis rate | The playback tap is resampled to 44.1 kHz with the app's existing linear resampler, the one already used for the microphone. The reference's rate converter is unresolved (U07). |
| Clock | Both streams are stamped with AudioContext render time. The round trip therefore includes output and input latency. |
| Round trip used for alignment (§9.1) | The estimate handler's published estimate when it has one; otherwise the app's own latency figure (`Ear.lat`, or `outputLatency + baseLatency + 20 ms`). |
| Native→managed glue (U06) | Every native tuple goes to the handler with threshold 0.15, cadence T = 1 s, and audible = accepted (code 0). |
| Device latency maximum | 0.35 s (generic) in browsers. 0.87 s (the spec's Android-named value) in the Android app. |
| When to cancel | Only with a reference: playback written since the last reset, the latest write within 1 s of the frame, and cancelling switched on. Otherwise the raw path runs. YouTube is never a reference: the video plays in YouTube's player and its audio isn't available to the app. |
| Discontinuities | Seek, restart and play call the recovered aligner reset (`ResetAudioBufferReadAndWritePointers`, which includes the latency fill reset), so old history is never paired with new frames. A route change also resets response adaptation, correlations and the estimate. A microphone gap resets the latency fills. |
| Writes | Caller inputs are copied before the mono mix. Oversized writes (> R) are refused (U02). |
| Threads | Everything runs on the recognition worker's single thread, the app's existing ownership rule. |

## Remaining blockers (from the spec, not resolved here)

| Blocker | What it is |
|---|---|
| U01 | Stereo spectrum combination: only the mono sum path is built. |
| U02 | Oversized writes, the exact lower-clamp TimeSpan construction, startup validity. |
| U03 | Private history node layout. |
| U04 | Positive background compensation. |
| U05 | Full-ring outstanding-slot overwrite. |
| U06 | The native→managed report glue. An adapter is used instead. |
| U07 | Device clock phase and rate conversion. |
| U08 | Global reset order. |
| U09 | Reference elementary functions. |
| U10 | Frame-field wiring. |
| U11 | Real-device acoustic validation. |
