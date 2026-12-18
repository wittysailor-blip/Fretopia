# Phase 5 temporal chord recognition

A strum can start with ringing strings from the previous chord or end with only the loudest strings still audible. The Lab uses a Viterbi decoder to find a stable span inside an ambiguous attack. It still displays one result per strum. The decoder uses the existing 35-450 ms readings and keeps no history between attacks. It needs no extra microphone buffer, inference library or network access.

## Research and design

- [Cho and Bello, A Feature Smoothing Method for Chord Recognition Using Recurrence Plots](https://ismir2011.ismir.net/papers/OS8-4.pdf) compare feature filtering with Viterbi post-processing and their interactions. Here the decoder smooths the sequence of label scores. It does not search for recurring sections of a song.
- [Korzeniowski and Widmer, On the Futility of Learning Complex Frame-Level Language Models for Chord Recognition](https://arxiv.org/abs/1702.00178) examine how often adjacent frames keep the same chord. The Lab uses a simple cost for changing labels. Any chord may follow any other.
- [Korzeniowski and Widmer, Improved Chord Recognition by Combining Duration and Harmonic Language Models](https://arxiv.org/abs/1808.05335) separate duration from progression modeling. The Lab encodes duration with transition costs and a minimum span. A player testing unrelated fingerings gets a fresh decision on each attack.

The following weights and thresholds are local engineering choices. The networks and training data are unchanged.

## Decision path

1. Run the existing strum gate and [hybrid scorer](hybrid.md). Preserve confident decisions. Skip decoding if there are no ranked candidates or at most six readings.
2. Score all 108 chords and a no-chord state at each frame. The frame score combines 45% measured cosine similarity, 40% whole-attack hybrid score and 15% chord-tone peak coverage. Subtract 0.70, plus 0.045 for other than major/minor triads and 0.12 for only two supported tones. A tone requires a peak of at least 0.08 and positive chroma. Fewer than two tones, silence and monophonic frames force no chord. These are similarity scores, not calibrated probabilities.
3. Find the maximum-score path. Staying on the same label costs zero, changing chords costs 0.18 and entering or leaving no chord costs 0.09. The best previous chord is shared across destinations, so work is linear in frames times vocabulary size. Non-increasing timestamps or gaps over 40 ms break continuity.
4. Select the unique longest chord run if it covers at least six readings and one third of the attack. Ties, full-window runs and short runs keep the original decision. Recompute the hybrid score on the selected span using the original attack fit and background. Accept only a confident name matching the decoder and passing all existing acoustic checks, including three consecutive frames of chord-tone support.

Only the name and its alternatives can change. The full attack still controls the voice exception and play-along verdict. No previous name or selected target enters the decoder.

## Reproduce

Use the [JIM2012 and ESC-50 directories](strum.md) and [GuitarSet directories](pitch.md). Run the temporal test without arguments for the synthetic fixtures alone. The speech and verdict checks require ffmpeg. See the README for the Chromium dependencies.

```sh
python build.py
node tests/temporal_test.js "$CHORDS_DIR"
node tests/strum_test.js "$CHORDS_DIR" "$ENV_WAV_DIR"
node tests/hybrid_test.js --speech --guitarset "$MIC_DIR" "$JAMS_DIR"
node tests/pitch_test.js
node tests/engine_test.js
node tests/chord_verdict_test.js
CHORD_TEST_RATE=48000 node tests/chord_verdict_test.js
python tests/chord_noise_test.py
CHORDS_DIR="$CHORDS_DIR" python tests/chord_check_test.py
```

## Results

Phase 5 development used the existing 500 JIM2012 development takes. The remaining 1,500 takes are a regression benchmark reused across releases, with ten major and minor chords. Both phases use the same attacks and strum decisions.

| JIM2012 room | Phase 4 correct / wrong / unnamed | Phase 5 correct / wrong / unnamed |
| --- | ---: | ---: |
| Quiet | 675 / 4 / 71 | 681 / 4 / 65 |
| Noisy | 654 / 9 / 87 | 661 / 9 / 80 |
| Total | 1,329 / 13 / 158 | 1,342 / 13 / 145 |

Fourteen takes became correct and one previously correct take became wrong. The improvement was 13 net correct names, from 88.6% to 89.5%.

The sequence test reuses 300 of those takes in 60 constructed sequences with 600 ms between attacks, repeated chords, 120 ms overlapping tails and seeded noise. Phase 4 produced 226 correct, 2 wrong and 72 unnamed. Phase 5 produced 227 correct, 2 wrong and 71 unnamed.

For a separate decoder comparison, the test scores all 4,644 frames in accepted, rankable windows with and without transition costs. Both use identical whole-attack evidence. Internal label changes within attacks fell from 347 to 92, including transitions to and from no chord. Frames matching the clip label rose from 3,995 to 4,107. This measures internal smoothing, not changes on the screen. Overlapping tails make the clip label an approximate frame reference.

GuitarSet had 278 representable pitch-class sets among 468 windows from two players excluded from network training. Exact matches increased from 126 to 130, wrong sets from 10 to 11, and unnamed windows fell from 142 to 137. Continuous accompaniment remains challenging.

No names appeared on 500 generated negatives, 100 randomized bursts, 100 ESC-50 excerpts, 60 post-sequence noise attacks or 362 overlapping speech windows. One ESC-50 excerpt passed the initial strum gate. These offline tests use known attacks and cannot establish a continuous false-alarm rate. Chromium replay exercised live onset handling, named all ten chords and passed the noise, target and forced Em voice-flag checks.
