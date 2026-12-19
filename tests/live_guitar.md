# Shared guitar analysis in play-along

Version 79 uses the Lab models during microphone practice in both timed and Wait modes. The worker and the inline fallback run the same code. The models run on the device. The controller receives the verdict, a chord estimate and an optional six-fret estimate. No recording is stored.

## Following a note through the player

1. `Ear.push` gives the same sanitized microphone samples to the continuous transcriber and the existing input filter. The note tracker belongs to one capture epoch. The player keeps at most 24 ended note summaries alongside the active voices. Start times are positions in the capture stream. The lesson clock still uses the original physical attack, including latency compensation.
2. The existing player chooses the nearest target before pitch scoring. Clipped, invalid and interrupted attempts retain their existing handling. Repeats need distinct attacks. Microphone preview, speaker playback, the tuner and non-guitar lessons skip the new analysis.
3. For single notes, two stable YIN readings can score immediately. If another string is still sounding, a fresh transcribed note and two direct spectral readings can confirm the requested octave. Simultaneous tabs still require every written pitch. The tracker can corroborate one faint missing pitch if the physical fit also found it.
4. For chords, the player first tries the [Lab strum gate](strum.md) and [hybrid scorer](hybrid.md) with seven usable frames, usually around a quarter second after the attack. The next pluck can close the window early. An unresolved attempt can be reconsidered with up to 450 ms of evidence at 500 ms. The player excludes windows that cross the next attack. [Viterbi smoothing](temporal.md) can find a stable part of a strum. A rejected strum cannot earn points. When steady room sound masks a passing physical voicing, the gate gets a second try with the pre-attack floor removed. This requires a confident name on the original audio and no voice flag.
5. A confident name agreeing with the sounding pitch classes can prompt a second check of a rejected chord. The player uses direct peaks plus evidence from neural pitches, [estimated fingering](fingering.md), [transcription](unseen_songs.md) or the physical fit. For a major or minor triad, a missing third must also beat its alternative by 20% in summed energy. An apparent extra harmonic can be discounted only above a confirmed lower note, with weak learned and overtone evidence and no fresh transcribed pluck. Exact chord plans skip this recovery. All plans retain their coverage, extra-note and octave rules. Two agreeing chord frames and the original timing checks are still required.
6. A confident conflicting name can appear in the retry hint. An estimated fingering does not identify the actual fingers used. The Lab target check still shows its separate physical voicing verdict.

## Fixed worker replays

[lesson_replay.js](lesson_replay.js) sends microphone blocks through the practice worker built into the page. It uses ten chords from the University of Liège jim2012Chords Guitar_Only recordings, sorted numerically within each chord, with quiet and noisy rooms represented. Each attempt includes up to 50 ms of lead-in and uses the first second of the excerpt, normalized to a peak of 0.45. The chart schedules targets 1.25 seconds apart with 300 ms tolerance. The wrong-target test replays identical audio against one different target per clip. Baseline is Phase 19 at `8651579`.

| Replay | Phase 19 hits | Version 79 hits | Correct names in version 79 |
| --- | --- | --- | --- |
| First 40 correct targets | 4 | 18 | 27 |
| Second 80 correct targets | 12 | 38 | 64 |
| 120 wrong targets | 0 | 0 | — |

The updated worker credited 56 of 120 correct targets (46.7%), up from 16 (13.3%). Naming the chord is easier than demonstrating the required voicing. These are development checks. The first replay informed recovery logic and an E major strum on the second replay initially passed as E minor, prompting the third-energy check. There were zero credits on the 80 speech and 80 noise trials in the larger replay. The smaller replay uses the first 40 of the same speech clips and seeded bursts with its own target order.

## Browser results and limitations

The simulated microphone test for wrong Am and C strums against Em and G passed with zero hits in eight attempts. The quiet-room G, C and D play-through still **fails** its 85% minimum. The last isolated run credited four of eight strums and scored 33%, with a median measured timing offset of +169 ms and feedback 453 ms after the line. Another run scored 19%. A Phase 19 replay in the same environment also failed and scored 0%. Browser timing varies, and the fixed worker replay is a separate test. Real guitars can use different voicings from the chart. Timing, missing pitches and extra pitches can all cost points. The test thresholds are unchanged.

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
python tests/chord_noise_test.py
python tests/transcription_browser_test.py "$IDMT_WAV"
ONLY="wrong chords Am for Em" python tests/real_play_test.py
ONLY="real G C D, quiet room" python tests/real_play_test.py
```
