# Phase 8 continuous guitar transcription

Open **Guitar transcription** in the guitar Lab. Green lines are sounding notes, blue lines have ended, and orange lines indicate a pitch excursion of at least 50 cents. The chart shows six seconds. Start and end times come from the sample clock. Pause finishes current notes and excludes paused time. Clear restarts the clock. Leaving removes the microphone tap and discards the take.

**Save JSON** exports up to 200 ended events with start and end in seconds, the initial rounded MIDI pitch, the largest signed departure from the initial measured pitch in cents, and a series of time and fractional MIDI pitch pairs. Long contours are thinned to bound memory. No raw audio goes into the file. The tracker runs separately from the [strum tab](tab.md), chord gate and play-along scorer.

## Research and design

- [Hawthorne et al., Onsets and Frames](https://arxiv.org/abs/1710.11153) separate note starts from sustained activation. Here a new note needs stronger evidence than continuation. A sharp amplitude rise on a ringing pitch can start a new event.
- [Bittner et al., A Lightweight Instrument-Agnostic Model for Polyphonic Note Transcription and Multipitch Estimation](https://arxiv.org/abs/2203.09893) combine harmonic information, multipitch and note estimates. Fretopia trains a small classifier on candidate spectral peaks and their harmonic neighborhoods. It uses the existing FFT and dense layer code.
- [Cwitkowitz, Hirvonen and Klapuri, FretNet](https://arxiv.org/abs/2212.03023) track continuous pitch contours by string and fret. The Lab keeps a separate fractional pitch contour for each sounding note. It does not infer the physical string on this screen.
- [Su et al., TENT](https://doi.org/10.5334/tismir.23) study the relationship between note boundaries and guitar techniques. Here a continuous bend can cross semitones without triggering new notes. A pitch excursion is evidence of motion. It cannot establish whether the player bent, slid or used wide vibrato.

These ideas informed the implementation. The network and decoder were built for Fretopia.

## Signal path

A 72 ms Hann window advances about every 15 ms. Low-energy and diffuse frames are rejected before normalizing. Local peaks between 78 and roughly 1,420 Hz use three-bin interpolation in log magnitude. Each peak has 29 inputs including register, tuning distance, relative power, harmonic and subharmonic ratios and nearby energy. Two ReLU layers of 20 and 10 units and a sigmoid score whether the peak represents a sounding note. A strong high-register fundamental with a clear second harmonic receives the same register input as A4 because upper frets are sparse in training.

Up to six tracks follow the nearest unclaimed peak within 62 cents. A start needs five consecutive observations, sufficient spectral concentration and a score of at least 0.65 in that interval. The initial median must be within 38 cents of a semitone and the first five frames must stay near the initial pitch. The event is timestamped at its first reading. This adds about 96 ms of confirmation latency including half a window, before capture and display delays. A track ends after more than 50 ms of missing evidence, backdated to its last observation. A three-reading median smooths pitch movement. Capture gaps and pause flush open events.

Fast ornaments, soft strings under louder fundamentals, ambiguous harmonics, close unisons and noisy releases can be missed or split. The detector can follow pitched non-guitar audio. Use the separate chord recogniser for strum decisions.

## Reproduce

Use microphone WAVs and JAMS from [GuitarSet v1.1.0 by Xi et al.](https://zenodo.org/records/3371780) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Include both solo and accompaniment takes for the six [pitch benchmark tracks](pitch_samples.js). For the bend check, use the three files ending in _G_V_bending.wav and matching XML from dataset2 in [Fraunhofer IDMT-SMT-Guitar](https://zenodo.org/records/7544110). See [strum data](strum.md) for the ESC-50 selection. No evaluation audio ships with the app.

```sh
# Optional retraining with Node 26.13.1, NumPy 2.5.5 and scikit-learn 1.9.1
node tests/transcription_samples.js "$MIC_DIR" "$JAMS_DIR" | python tools/train_transcription.py
python build.py

node tests/transcription_test.js "$ENV_WAV_DIR"  # omit the argument for generated tests only
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR"
node tests/transcription_eval.js "$IDMT_AUDIO" "$IDMT_XML" bends
python tests/transcription_browser_test.py "$IDMT_AUDIO"  # omit the argument for a synthetic bend
```

Training uses every fourth frame of 36 recordings from players 00 to 02. A peak within 45 cents of a voiced contour sample within 3 ms is positive. Of 138,525 examples, 29,121 were positive. Player 03 was used for development. Players 04 and 05 were excluded from training. Their recordings share backing tracks with the training players. We checked the initial decoder on these recordings before tightening the attack check in response to environmental false positives. Treat the numbers as regression results.

## Results

The input was 24 full GuitarSet microphone recordings (715.6 seconds). No reference onset times were supplied to the detector. Each annotated note takes the closest unused onset within 50 ms and half a semitone. The stricter score also requires an offset within 50 ms or 20% of reference duration, whichever is greater. Both scores are micro F1 using all emitted and reference events.

| Part | Reference | Emitted | Onset matches | Onset F1 | Matches including offset | Onset and offset F1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Solo | 945 | 850 | 733 | 81.7% | 541 | 60.3% |
| Accompaniment | 2,799 | 1,882 | 1,248 | 53.3% | 634 | 27.1% |

On onset-matched solos, mean absolute timing errors were 13.4 ms at onset and 69.4 ms at offset. For accompaniment these were 20.8 and 156.5 ms. The pitch trace was within 50 cents for 9,074 of 9,348 comparable solo points and 18,495 of 18,797 accompaniment points. For the smaller subset where reference pitch moved over 50 cents from the annotated note, these counts dropped to 133/371 and 176/438. These conditional measurements exclude missed notes and unvoiced reference frames.

All nine IDMT bend events across three guitars had a matching initial pitch, start and end within 100 ms and a rise of at least 50 cents. There was one extra note on a release. The annotations label the technique without a reference bend depth. Synthetic rises and falls were within 12 cents of the programmed excursion at 44.1 and 48 kHz.

There were no emitted notes during 120 seconds of white and filtered noise including pulses, or 300 one-second randomized burst trials. Across 100 full ESC-50 clips (500 seconds), 38 produced notes, with 148 events and 51 excursions in total. The earlier three-frame start rule produced 636 events on these same clips. Generated noise rejection does not imply instrument isolation.
