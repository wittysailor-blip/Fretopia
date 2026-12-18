# Phase 4 hybrid chord recognition

The Lab estimates one chord per attack. It combines the measured chroma, the [Phase 3 networks](pitch.md), bass and persistent spectral peaks. It reuses the current analysis window, weights and audio worker. There is no extra model download or audio upload. The selected target and previous chords never enter the naming score.

## Research and scope

- [Sigtia, Boulanger-Lewandowski and Dixon, Audio Chord Recognition with a Hybrid Recurrent Neural Network](https://webspace.eecs.qmul.ac.uk/s.e.dixon/pub/2015/SigtiaBoulanger-LewandowskiDixon-ISMIR2015-Chord.pdf) explicitly combine acoustic predictions with a symbolic sequence model. A player can try unrelated chords in the Lab, so this implementation combines evidence within a single strum and omits the recurrent language model and beam search.
- [McFee and Bello, Structured Training for Large-Vocabulary Chord Recognition](https://brianmcfee.net/papers/ismir2017_chord.pdf) separate roots and pitch-class content from symbolic chord labels. Here all 108 templates share the same tone evidence, with an explicit check for the competing major and minor thirds.
- [Mauch and Dixon, Simultaneous Estimation of Chords and Musical Context from Audio](https://www.eecs.qmul.ac.uk/~simond/pub/2010/Mauch-Dixon-TASLP-2010.pdf) model bass separately from chord identity. Here the lowest confident note gives its root a small bonus. Inversions remain eligible.
- [Oudre, Grenier and Fevotte, Template-Based Chord Recognition](https://www.laurentoudre.fr/publis/OGF-ISMIR-09.pdf) examine chord dictionaries and temporal filtering. The Lab measures persistence across the current attack and still requires three chord tones in three consecutive frames.

## Decision rules

Each pitch class gets its maximum neural note score across octaves and the fraction of frames with a peak of at least 0.08 and salience of at least 0.12 at the same MIDI pitch. Octave doubles vote once per frame. A candidate has consensus when every tone has learned chroma of at least 0.50, exceeds every outside tone by at least 0.25 and has either note support of 0.40 or persistence of 0.35.

The score is a weighted sum of four cosine similarities. With consensus the weights are 35% measured chroma, 35% learned chroma, 15% note scores and 15% persistence. Without consensus the weights are 46%, 46%, 4% and 4%. The bass bonus is 0.012. Existing residual and complexity penalties apply. A major or minor triad wins within 0.09 of the best score. Missing network inputs retain the acoustic fallback.

Consensus can support a quiet string with positive cleaned power or a brief outsider up to 1.10 times the average in-chord level if the outside persistence ratio is below 0.5. To override conflicting energy on a major or minor third, the third must also beat its alternative in both note score and persistence, reaching at least 0.50 and 0.35 respectively. The three-frame test, strong attack class, 0.62 raw similarity cutoff and 35% residual ceiling remain mandatory.

A glide can cause the speech filter to drop a real strum before naming. A flagged attack now requires a strum score of at least 0.98, fit quality of 0.80, a clear name, residual at most 8% and four to six confident notes all inside the chord. Two distinct classes must have learned chroma of at least 0.85, note score of 0.50 and persistence of 0.35. A target match alone cannot pass this check. The player and target verdict algorithms are unchanged.

These weights and thresholds are Fretopia heuristics. No neural weights were retrained.

## Reproduce

See [strum data](strum.md) for JIM2012 and ESC-50, and [pitch data](pitch.md) for GuitarSet. The test scripts use local files. Speech and verdict tests require ffmpeg. Chromium tests use the dependencies in the README.

```sh
python build.py
node tests/hybrid_test.js --speech --guitarset "$MIC_DIR" "$JAMS_DIR"
node tests/strum_test.js "$CHORDS_DIR" "$ENV_WAV_DIR"
node tests/pitch_test.js
node tests/engine_test.js
node tests/chord_verdict_test.js
CHORD_TEST_RATE=48000 node tests/chord_verdict_test.js
python tests/chord_noise_test.py
CHORDS_DIR="$CHORDS_DIR" python tests/chord_check_test.py
```

## Results and limits

Each JIM2012 row uses the same 750 attacks with both scorers. The 500 development takes were used for initial design. After the first benchmark showed two additional wrong names, we tightened the third and frame checks. The 1,500 takes below are a reused regression benchmark. They were excluded from network training, but the comparison is no longer blind.

| Room | Phase 3 correct / wrong / unnamed | Phase 4 correct / wrong / unnamed |
| --- | ---: | ---: |
| Quiet | 675 / 4 / 71 | 675 / 4 / 71 |
| Noisy | 649 / 9 / 92 | 654 / 9 / 87 |
| Total | 1,324 / 13 / 163 | 1,329 / 13 / 158 |

One previously wrong name became correct and one unnamed take received a wrong name. This benchmark covers ten major and minor chords.

On GuitarSet players 04 and 05, 278 of 468 accompaniment windows had a set of sounding notes that matched a supported chord after folding octaves. Phase 3 matched 125 pitch-class sets, missed 144 and returned 9 wrong sets. Phase 4 matched 126, missed 142 and returned 10 wrong sets. This compares the pitches sounding 100 ms after the annotated attack and allows equivalent spellings. The high abstention rate limits use on continuous accompaniment.

No names were emitted on 500 seeded negatives, 100 additional randomized bursts, 100 ESC-50 excerpts or 362 overlapping windows from 17 bundled speech prompts. One ESC-50 example passed the initial strum classifier. These are excerpt counts, not a continuous false-alarm rate. The speech windows are correlated and do not cover general singing or conversations.

The Chromium noise replay passed in Any and D modes. The ten-chord replay named all ten and recognized Em under a forced voice flag. One run missed target credit for G despite naming G correctly. The repeat passed. This timing-sensitive target issue was also observed in Phase 3.
