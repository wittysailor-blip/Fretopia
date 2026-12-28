# Phase 13 · Quieter overlapping guitar notes

The Lab's **Guitar transcription** view now checks weaker peaks when a separate pitch is sounding. It uses the existing rolling spectrum and runs locally. The tuner, chord naming and lesson scoring are unchanged.

## Design and research

- [Klapuri, Multiple Fundamental Frequency Estimation by Summing Harmonic Amplitudes](https://archives.ismir.net/ismir2006/paper/000125.pdf) uses spectral whitening and weighted harmonic evidence. In Fretopia a weak string can be buried when the loudest peak sets the scale. We compare each partial with its local background and use the candidate's own amplitude for normalization.
- [Bittner et al., Deep Salience Representations for F0 Estimation in Polyphonic Music](https://archives.ismir.net/ismir2017/paper/000085.pdf) align spectral information at harmonic frequencies. We take six such measurements per peak, from the fundamental through the sixth harmonic. Each contrast is (center - background) / (center + background + 0.1 × candidate amplitude). Background is the mean magnitude on either side at a distance of 40 Hz or 1.8% of the partial frequency, whichever is greater. Four-frame averages and minima add 12 features to the [Phase 12 verifier](precision.md).
- [Bittner et al., A Lightweight Instrument-Agnostic Model for Polyphonic Note Transcription and Multipitch Estimation](https://arxiv.org/abs/2203.09893) separate pitch, note and onset evidence. Here a weak peak can be tracked provisionally. It still needs a credible attack, stable tuning and a positive verification decision before publication. These are adaptations using the existing Fretopia models.

A peak below 65% of the strongest amplitude can start at a frame score of 0.14 and continue above 0.06 when a strong [independent pitch](overlap.md) is present. A single octave copy cannot provide that evidence. Relaxed confirmation requires a companion in at least three of four frames and mean relative amplitude below 0.65. We retain the six-track cap and speech stability check. The verifier requires a score of 0.60 for attacks below 0.30 or speech-like sound, and 0.50 otherwise. Scores are decision thresholds.

We refit logistic verification and ridge onset timing on 8,866 proposals from the same [54 training performances](guitar_notes.md) by players 00–02. Of these, 6,637 proposals matched under the [training tolerances](precision.md). Each fit uses 94 coefficients and one intercept. Repeating training reproduced the weights byte for byte. No pickup measurements are inputs to either model.

## Measuring quiet notes

We replayed full mono microphone recordings from [GuitarSet v1.1.0 by Xi et al.](https://zenodo.org/records/3371780) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). The baseline is commit `066d64a`. A match uses the nearest unused emitted onset within 50 ms and half a semitone. Precision counts matches among all emitted notes. Recall counts matches among the specified reference notes, using the same one-to-one assignment.

A reference note must still be sounding with a different pitch 50 ms after onset to count as overlapping. For the quiet subset, [quiet_labels.py](../tools/quiet_labels.py) uses the separate debleeded pickup channels. It compares mean square power 30–70 ms after the annotated onset across strings active at 50 ms. The target must have nonzero power at least 6 dB below the strongest other string with a different pitch. This measures relative pickup level. String balance and microphone placement can change perceived loudness. The 6 dB evaluation rule is independent of the runtime peak thresholds.

We used player 03 and the existing benchmarks to select settings. The standard and unseen song lists below are development results for this phase. We then fixed the settings and evaluated six additional songs, 12 performances by players 04 and 05. The new songs were excluded from fitting and threshold selection. Both evaluations use the same two players, so results across other guitars, players and rooms remain uncertain.

| Measure | Phase 12 | Phase 13 |
| --- | ---: | ---: |
| Standard + unseen, quiet recall | 939 / 2,033 (46.19%) | 992 / 2,033 (48.79%) |
| Overlap recall | 2,844 / 4,985 (57.05%) | 2,900 / 4,985 (58.17%) |
| Accompaniment precision | 3,020 / 3,555 (84.95%) | 3,075 / 3,606 (85.27%) |
| Accompaniment onset F1 | 68.13% | 68.98% |
| Solo onset F1 | 84.82% | 84.86% |
| New songs, quiet recall | 451 / 1,153 (39.12%) | 459 / 1,153 (39.81%) |
| New songs, overlap recall | 1,497 / 3,023 (49.52%) | 1,528 / 3,023 (50.55%) |
| New songs, precision | 1,547 / 1,853 (83.49%) | 1,577 / 1,876 (84.06%) |
| New songs, onset F1 | 61.86% | 62.77% |

The quiet gains are net counts. Most quiet notes still went undetected. On the separate 12 Phase 12 reserve performances, overlap matches rose from 1,198 to 1,227 and precision from 84.62% to 85.10%. With 15 dB SNR seeded white noise added to the standard accompaniment tracks, precision rose from 85.34% to 86.85% and quiet matches from 489 to 494. Overall overlap matches fell by one, from 1,463 to 1,462.

The broader candidate pool is intentionally permissive. Publishing all raw proposals on the standard and unseen tracks would match 2,935 overlaps but emit 1,261 unmatched events. Verification and timing give up 35 of those overlap matches in aggregate and reduce unmatched events to 531. The comparison test checks final precision, F1 and clean overlap recall against the released Phase 12 tracker. It also checks the effect of timing on verified notes. Disabling review no longer reproduces Phase 11.

## False positives and controls

| Input without guitar | Phase 12 events | Phase 13 events |
| --- | ---: | ---: |
| 750 reserved spoken words | 76 | 75 |
| 234 development words | 37 | 32 |
| 17 app prompts | 6 | 7 |
| 150 ESC-50 environmental clips | 25 | 21 |
| 120 seconds of white and filtered noise plus 300 one-second randomized bursts | 0 | 0 |

Phase 13 triggered on 61 of the 750 reserved words. Speech was replayed separately from guitar. Talking over a performance remains untested. Both versions matched all nine IDMT bend events with one extra release event.

## Reproduce

Use the [Phase 12 setup](precision.md) and [speech setup](overlap.md). For the new songs, use the six `novel` tracks in [transcription_eval.js](transcription_eval.js), players 04 and 05, accompaniment only. Extract corresponding `*_hex_cln.wav` files from GuitarSet's `audio_hex-pickup_debleeded.zip` for the standard, unseen and novel sets. The label script needs NumPy and SciPy. No recordings are bundled.

```sh
python tools/quiet_labels.py "$HEX_DIR" "$JAMS_DIR" "$QUIET_DIR"
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" standard --quiet "$QUIET_DIR"
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" unseen --quiet "$QUIET_DIR"
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" novel --quiet "$QUIET_DIR"
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" noise --quiet "$QUIET_DIR"
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" reserve
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" standard --compare
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" unseen --compare
node tests/transcription_test.js "$ESC_FOLDS_4_5" --esc-regression --speech --commands "$WORDS" --reserve "$RESERVE"
node tests/transcription_test.js "$ESC_FOLD_3" --fold3
node tests/transcription_eval.js "$IDMT_WAV" "$IDMT_XML" bends
python tests/transcription_browser_test.py "$IDMT_WAV"

# Optional retraining
node tests/review_samples.js "$MIC_DIR" "$JAMS_DIR" | python tools/train_review.py
python build.py
```

To regenerate baseline counts, load the Phase 12 versions of `transcription.js`, `notereview.js` and `reviewweights.js` in a separate checkout, omit the two new helper exports in `transcription_samples.js`, and call the exported `evaluate` function with the same track lists and quiet directory. The improvement assertions apply to Phase 13.
