# Shared guitar analysis in play-along

Version 79 uses the Lab models during microphone practice in both timed and Wait modes. The worker and the inline fallback run the same code. The models run on the device. The controller receives the verdict, a chord estimate and an optional six-fret estimate. No recording is stored.

## Following a note through the player

1. `Ear.push` gives the same sanitized microphone samples to the continuous transcriber and the existing input filter. The note tracker belongs to one capture epoch. The player keeps at most 24 ended note summaries alongside the active voices. Start times are positions in the capture stream. The lesson clock still uses the original physical attack, including latency compensation.
2. The existing player chooses the nearest target before pitch scoring. Clipped, invalid and interrupted attempts retain their existing handling. Repeats need distinct attacks. Microphone preview, speaker playback, the tuner and non-guitar lessons skip the new analysis.
3. For single notes, two stable YIN readings can score immediately. If another string is still sounding, a fresh transcribed note and two direct spectral readings can confirm the requested octave. Simultaneous tabs still require every written pitch. The tracker can corroborate one faint missing pitch if the physical fit also found it.
4. For chords, the player first tries the [Lab strum gate](strum.md) and [hybrid scorer](hybrid.md) with seven usable frames, usually around a quarter second after the attack. The next pluck can close the window early. An unresolved attempt can be reconsidered with up to 450 ms of evidence at 500 ms. The player excludes windows that cross the next attack. [Viterbi smoothing](temporal.md) can find a stable part of a strum. A rejected strum cannot earn points. When steady room sound masks a passing physical voicing, the gate gets a second try with the pre-attack floor removed. This requires a confident name on the original audio and no voice flag.
5. A confident name agreeing with the sounding pitch classes can prompt a second check of a rejected chord. The player uses direct peaks plus evidence from neural pitches, [estimated fingering](fingering.md), [transcription](unseen_songs.md) or the physical fit. For a major or minor triad, a missing third must also beat its alternative by 20% in summed energy. An apparent extra harmonic can be discounted only above a confirmed lower note, with weak learned and overtone evidence and no fresh transcribed pluck. Exact chord plans skip this recovery. Explicit shapes retain their coverage, extra-note and octave rules. Two agreeing chord frames and the original timing checks are still required.
6. A confident conflicting name can appear in the retry hint. An estimated fingering does not identify the actual fingers used. The Lab target check still shows its separate physical voicing verdict.

## Fixed worker replays

[lesson_replay.js](lesson_replay.js) sends microphone blocks through the practice worker built into the page. It uses ten chords from the University of Liège jim2012Chords Guitar_Only recordings, sorted numerically within each chord, with quiet and noisy rooms represented. Each attempt includes up to 50 ms of lead-in and uses the first second of the excerpt, normalized to a peak of 0.45. The chart schedules targets 1.25 seconds apart with 300 ms tolerance. The wrong-target test replays identical audio against one different target per clip. Baseline is Phase 19 at `8651579`.

| Replay | Phase 19 hits | Version 79 hits | Correct names in version 79 |
| --- | --- | --- | --- |
| First 40 correct targets | 4 | 18 | 27 |
| Second 80 correct targets | 12 | 38 | 64 |
| 120 wrong targets | 0 | 0 | — |

The updated worker credited 56 of 120 correct targets (46.7%), up from 16 (13.3%). Naming the chord is easier than demonstrating the required voicing. These are development checks. The first replay informed recovery logic and an E major strum on the second replay initially passed as E minor, prompting the third-energy check. There were zero credits on the 80 speech and 80 noise trials in the larger replay. The smaller replay uses the first 40 of the same speech clips and seeded bursts with its own target order.

## Named chords in version 80

A song written as chord symbols supplies a suggested diagram. For a triad in this kind of chart, the player can verify the three tones across a strum even if the attack fit misses octave doubles. Explicit voicings, alternate shapes, grouped tabs and the Lab target checker keep their earlier grading. This distinction comes from the chart parser. A recognized chord name alone cannot score.

* A rise on a later string leaves the original onset in place for up to 350 ms, capped at half the time to the next target. A release reopens the detector. The player still requires an in-window attack, clean capture, a physical fit and an accepted strum. If the initial sweep fails the classifier, a longer attack with no voice flag can try the classifier again on the sustain.
* Two distinct frames less than 55 ms apart must support the requested tones. Their combined target chroma power must exceed the power in other classes on each frame. When the closest template is an extension of the same chord, a direct spectrum match in the guitar register can resolve the ambiguity instead. That check needs at least 0.85 cosine similarity and passes through the same chord and voicing tests. A confident independent match can support an octave-up fifth with repeated direct peaks. The third must be present at the indicated pitch.
* For major and minor recovery, the third must beat its alternative by 30% in direct peak strength and 20% in class energy. A peak more than twice as strong reduces the energy margin to 10%. A smaller margin admitted an E major strum against E minor during development.
* The original physical verdict remains available when this check cannot confirm the symbol. For a verified symbol the 75 pitch points cover distinct chord tones. The other 25 points still use the original timing error. In Wait mode only pitch coverage counts.

### Fixed replay with chord symbols

The same recordings and chart timing gave the following results. The version 79 column is the original shape-based player. Version 80 uses the named chord mode on the same ten chords. Hits count credited attempts. The score also includes timing.

| Replay | Version 79 hits | Version 80 hits | Version 80 score |
| --- | --- | --- | --- |
| 40 correct targets | 18 | 32 | 76.0% |
| 80 correct targets | 38 | 69 | 82.1% |
| 120 wrong targets | 0 | 0 | 0% |

Across the two sets, 101 of 120 correct targets scored (84.2% hit rate, up from 46.7%). Both sets gave zero credits for speech and seeded noise. They share some speech and noise samples. The ten-chord worker replay and the eight-strum browser test use different recordings, capture paths and scoring conditions. Both informed development.

## Browser results and limitations

Version 79 scored 33% on the quiet-room G, C and D browser replay in the previous report. Version 80 scored **98%** in isolation and **96%** in the full suite. All eight strums scored on each run. Median timing error was −7 ms and −30 ms, respectively. Feedback arrived a median of 506 ms and 493 ms after the line. A player can hear the strum before the score appears.

The full Chromium run of [real_play_test.py](real_play_test.py) passed eight of nine cases with its original thresholds. The simulated microphone played real recordings from jim2012Chords.

| Browser case | Score | Required |
| --- | ---: | ---: |
| G, C and D in a quiet room | 96% | ≥85% |
| G, C and D in a noisy room | 86% | ≥80% |
| Em and G in a noisy room | 83% | ≥80% |
| 120 ms late | 80% | ≥70% |
| 100 ms early | 76% | ≥70% |
| Uneven timing within ±80 ms | 71% | ≥75% |
| Am for Em and C for G | 0% | ≤15% |
| Em for G and Am for C | 0% | ≤20% |
| E for Em | 0% | ≤50% and at most one hit |

The uneven-timing case missed one C and left one G ungraded. Two unmodified isolated repeats scored 71% as well, with a different second missed strum on the last run. A diagnostic replay with logging credited the C and scored 84%. On that replay the opening G failed both strum checks. Uneven timing remains a known failure. Browser capture varies and the fixed replay cannot reproduce every timing condition.

Lab browser checks passed for noise, target matching, estimated tabs and transcription of an IDMT bend. The automated checks do not measure battery consumption or latency on a physical phone.

## Reproduction

Build with Python and run the standalone tests with Node. Install FFmpeg for the sample-based tests. For the audio replays, use the Guitar_Only directory from [the chord benchmark](real_chords_eval.js) and the [speech test split](overlap.md). An optional third argument to `lesson_replay.js` accepts an earlier built page for comparison. The browser tests use the [microphone test setup](mic_test.py).

```sh
python build.py
node tests/live_guitar_test.js
node tests/guitar_timing_test.js
node tests/guitar_integrity_test.js
node tests/guitar_voicing_test.js
node tests/guitar_filter_test.js
node tests/capture_timing_test.js
node tests/soft_tab_test.js
node tests/chord_verdict_test.js
CHORD_TEST_RATE=48000 node tests/chord_verdict_test.js
node tests/lesson_replay.js "$CHORDS_DIR" "$WORDS"
SECOND_SET=1 node tests/lesson_replay.js "$CHORDS_DIR" "$WORDS"
SYMBOLS=1 node tests/lesson_replay.js "$CHORDS_DIR" "$WORDS"
SYMBOLS=1 SECOND_SET=1 node tests/lesson_replay.js "$CHORDS_DIR" "$WORDS"
python tests/chord_noise_test.py
python tests/transcription_browser_test.py "$IDMT_WAV"
python tests/real_play_test.py
ONLY="real G C D, quiet room" python tests/real_play_test.py
```
