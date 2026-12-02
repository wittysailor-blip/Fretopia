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
| `xt_api.cpp` | C entry points: the spectrum-level `xt_cancel` plus buffers, alignment, latency, handler and resets. |
| `xt_test.cpp` | 126 host checks, listed under Tests below. |
| `xt_dump.cpp`, `../tests/xt_wasm_test.js` | The same scripted session run on the host build and the WebAssembly build. All outputs (A, P, W, level, latency) are compared bit for bit: 40 of 40 steps are identical. |
| `../src/xt_wasm.js` | The WebAssembly module (42 KB, no imports, no libc), base64-encoded. `make wasm` rebuilds it. |

Build and test:

```
make -C crosstalk test
make -C crosstalk wasm xt_dump && node tests/xt_wasm_test.js
```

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
