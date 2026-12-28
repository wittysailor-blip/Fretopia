# Phase 10 single notes and polyphony

Open **Guitar transcription** in the guitar Lab. The tracker follows up to six pitches on the device. This release changes the decision to start a note. Chord naming, the tuner and the separate Note detector used to inspect lesson scoring are unchanged.

## What the model listens for

- [Benetos and Dixon](https://openaccess.city.ac.uk/id/eprint/2102/) combine tuning, spectral change and pitch salience for polyphonic transcription. [Alvarado and Stowell](https://arxiv.org/abs/1705.07104) study harmonic structure and the problem of overlapping partials. Here each candidate gets a signed change in peak level around harmonics two to six. The comparison includes peaks from other ringing strings, even when the candidate fundamental was missing before the attack.
- [FretNet](https://arxiv.org/abs/2212.03023) estimates continuous pitch contours for guitar. This tracker keeps the measured pitch through bends. It adds the pitch range over the attack, the distribution of power above and below the candidate, tuning deviation, pitch confidence, peak density, relative strength and the recent sound level. It makes no new string assignment.
- [Hendrycks, Mazeika and Dietterich](https://arxiv.org/abs/1812.04606) study outlier exposure. We apply the idea of training with unrelated examples by labeling candidates in separate environmental recordings as non-attacks. The loss is conventional binary classification.

These are adaptations for a streaming browser implementation. The [Phase 9](recognition.md) frame network stays frozen. The onset model takes the original 49 inputs plus 21 new ones. It has two ReLU layers with 32 and 16 units and a sigmoid output, totaling 2,817 parameters. A nine-frame history covers five frames before the proposed start and four from the start. The decision still needs five consecutive hits, about 96 ms including the analysis window. No extra audio buffer or network request is required.

Candidates can now start with weaker frame confidence, and a smaller amplitude rise can restart a ringing pitch. For most notes the new onset score must reach 0.35. For a sustained dominant pitch with average pitch confidence at least 0.90 and peak-to-RMS ratio above 0.62, the floor is 0.08 to accommodate slow bends. The score is a model output, not a calibrated probability. The operating points were chosen with player 03, the bend fixtures and regression checks.

## Training and attribution

1. Use the microphone WAVs and JAMS from [GuitarSet v1.1.0 by Xi et al.](https://zenodo.org/records/3371780) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). For each of players 00, 01 and 02 use the six solo [pitchTracks](pitch_samples.js) and the twelve accompaniment [trainTracks](tab_samples.js), 54 performances in all.
2. Use the 160 ESC-10 clips with `esc10=True` and `fold` 1 or 2 in [Piczak's ESC metadata](https://github.com/karolpiczak/ESC-50/blob/33c8ce9eb2cf0b1c2f8bcf322eb349b6be34dbb6/meta/esc50.csv). Put only those WAVs in the training directory. The extractor checks the sorted names. The ESC-10 subset is distributed under CC BY. See the [individual creators, source recordings and licenses](https://github.com/karolpiczak/ESC-50/blob/33c8ce9eb2cf0b1c2f8bcf322eb349b6be34dbb6/LICENSE) and [dataset citation](https://github.com/karolpiczak/ESC-50#citing). We extract features and fit weights. No audio is distributed with this change.
3. Consider peaks with a frame score of at least 0.10. A guitar note starting within 35 ms and 55 cents is positive. Keep one in three remaining guitar candidates and all environmental candidates. Training used 142,829 examples including 25,800 positives. A second training run reproduced the weights byte for byte using Node 26.13.1, NumPy 2.5.5 and scikit-learn 1.9.1.

## Results against Phase 9

We replayed the same full performances with both trackers, using commit `80fcedf` as the baseline. The tracker receives no reference times. Players 04 and 05 are excluded from training. Each split includes 12 solo and 12 accompaniment recordings. Standard tracks share compositions with training. The additional [unseenTracks](tab_samples.js) have different compositions. The standard set and environmental regression set were checked during development. We evaluated the additional tracks and fold 3 after fixing the settings. Both guitar sets use the same two test players.

A match requires the nearest unused event within 50 ms and half a semitone. The stricter score also requires an end within 50 ms or 20% of duration, whichever is greater. F1 is twice the matches divided by emitted plus reference notes. The last two columns show Phase 9 followed by Phase 10, out of 100.

| Part | Reference notes | Phase 10 emitted | Phase 10 matches | Pitch and onset F1 | Including offset F1 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Standard solo | 945 | 843 | 752 | 82.9 to 84.1 | 64.2 to 65.4 |
| Additional solo | 949 | 875 | 755 | 82.5 to 82.8 | 65.8 to 66.0 |
| Standard accompaniment | 2,799 | 1,841 | 1,456 | 58.5 to 62.8 | 33.8 to 37.6 |
| Additional accompaniment | 2,511 | 1,648 | 1,338 | 59.0 to 64.3 | 31.7 to 34.7 |
| Standard solo with 15 dB SNR | 945 | 832 | 747 | 82.7 to 84.1 | 64.3 to 65.3 |
| Standard accompaniment with 15 dB SNR | 2,799 | 1,789 | 1,445 | 59.0 to 63.0 | 33.8 to 37.4 |

The last two rows add seeded white noise scaled to the whole recording's RMS. They reuse the standard performances. Across the 48 original recordings, pooled onset F1 rose from 82.7 to 83.4 for solo and 58.7 to 63.5 for accompaniment. For a stricter polyphonic subset, count only accompaniment notes still sounding with a different pitch 50 ms after onset. The tracker matched 2,623 of 4,985 such notes, up from 2,386. That is recall of 52.6% versus 47.9%. Many simultaneous notes are still missed.

| Non-guitar audio | Clips with events, before and after | Note events, before and after |
| --- | ---: | ---: |
| 100 complete ESC-50 clips, folds 4 and 5 | 37 to 14 | 120 to 30 |
| 50 complete ESC-50 clips, fold 3 | 20 to 10 | 72 to 20 |
| 17 bundled speech prompts | 17 to 16 | 70 to 63 |

Both versions emitted zero notes in 120 seconds of white and filtered noise and 300 randomized one-second bursts. Speech remains a common source of false notes. In the three [IDMT bend recordings](transcription.md) both versions matched all nine annotated bends. Phase 10 emitted two extra events on releases, up from one. Bend depth is unannotated.

## Reproduction

Use the [Phase 8 file setup](transcription.md) plus the training and additional tracks above. For environmental evaluation select the first file in metadata order per class per fold, as in [the strum benchmark](strum.md). Keep fold 3 in a separate directory. Speech evaluation uses ffmpeg.

```sh
node tests/transcription_test.js "$ESC_FOLDS_4_5" --esc-regression --speech
node tests/transcription_test.js "$ESC_FOLD_3" --fold3
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR"
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" unseen
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" noise
node tests/transcription_eval.js "$IDMT_WAV" "$IDMT_XML" bends
python tests/transcription_browser_test.py "$IDMT_WAV"

# Optional retraining
node tests/onset_samples.js "$MIC_DIR" "$JAMS_DIR" "$ESC10_TRAIN" | python tools/train_onset.py
python build.py
```

The regression checks compare against stored Phase 9 counts. To regenerate the baseline, use a separate checkout with the Phase 9 versions of `src/onset.js`, `src/onsetweights.js` and `src/transcription.js`. Call the exported `evaluate` function in [transcription_eval.js](transcription_eval.js) for players 04 and 05 with the desired track list and optional noise flag. The new feature and improvement assertions apply only to the new tracker.
