# Phase 15 · Quiet notes across guitarists

In **Guitar transcription**, the Lab checks a proposed note in the context of other strings. The overlap verifier sees 12 additional values, one for each semitone interval relative to the candidate, regardless of key. The microphone remains the only runtime input. The tracker has no player profile or target chord. The tuner and chord naming are unchanged.

## What informed the change

- [Chord-aware automatic music transcription](https://www.cambridge.org/core/journals/apsipa-transactions-on-signal-and-information-processing/article/chordaware-automatic-music-transcription-based-on-hierarchical-bayesian-integration-of-acoustic-and-language-models/3DBA1E441E9EACB1DE3EF730D92B84C3) studies how harmonic context can inform individual pitch estimates. Our streaming approximation uses relative intervals as evidence. It never rejects a note just because it falls outside a chord template.
- [Sagawa et al. on group shifts](https://arxiv.org/abs/1911.08731) motivate checking the worst-performing group alongside averages. We use fixed inverse-count weighting so each training guitarist contributes the same total weight, and check recall and precision separately for each evaluation player. This is a simpler training rule than their distributionally robust optimization.
- [Leveraging Electric Guitar Tones and Effects to Improve Robustness in Guitar Tablature Transcription Modeling](https://www.dafx.de/paper-archive/2024/papers/DAFx24_paper_99.pdf) investigates timbre variation in training. We tested changes in tonal balance on real guitar waveforms while keeping the same pitch and timing labels.

For each of the four attack frames we ignore peaks within 0.65 semitones of the candidate and compute the nearest relative semitone of every other measured peak. The peak score falls linearly to zero at half a semitone from the bin center. Taking the maximum within a pitch class reduces double counting of octave copies. The verifier sees the mean of those maxima over the four frames. Tests cover transposition, negative intervals, duplicate octaves, silence and detuning. This uses the same spectral history and adds no lookahead.

## Training and evaluation

The [GuitarSet v1.1.0 recordings by Xi et al.](https://zenodo.org/records/3371780) are [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We used player IDs 00, 01 and 02 for fitting. Each contributed six solo and 24 accompaniment performances. The extra 12 songs per training guitarist come from the lists historically called reserve and novel. Those two lists now share compositions with training. All six songs in the unseen list remain outside model fitting. The [speech split](overlap.md) uses 766 other training speakers. The threshold comparisons used existing benchmark recordings, including the previous phase's validation tracks. Each test guitarist is excluded from fitting, but the results are development estimates.

The chosen verifier uses real recordings only. The bright and warm filter variants did not give consistent gains across players. We keep [Phase 14](quiet_recall.md) frozen and average its overlap score with a second network using 119 inputs. [Deep ensembles](https://arxiv.org/abs/1612.01474) motivate combining predictions. Here the models have different features and training sets. The original network also supplies the timing correction, so a change in published starts comes from which events survive and the existing boundary checks. Isolated notes retain their earlier verifier.

The training script gathers 17,266 proposals with 11,998 positive matches. It assigns equal total weight to each player's guitar proposals (6,482, 5,992 and 4,341 respectively) and a weight of 1.75 to each of 451 speech negatives to keep their share near the earlier training mix. The feature extractor never passes player ID to the network. The classifier uses 32 and 16 hidden units, ReLU, a sigmoid score and 40 training passes. The overlap thresholds are 0.51 normally and 0.56 for uncertain attacks or speech-like spectra.

## Measurements

Each player performed the same 30 accompaniment songs. The tracker receives only the complete microphone recording. [Phase 13 scoring](quiet_notes.md) identifies quiet references with separate pickup channels. A string must still be sounding 50 ms after onset and be at least 6 dB below a simultaneously sounding different pitch, measured over 30–70 ms. Pickup power is a proxy for relative level. The same one-to-one assignment within 50 ms and 50 cents determines both precision on all emitted notes and recall within the quiet subset. Phase 14 baselines use commit `21e61ea`.

| Player | Quiet matches, Phase 14 to 15 | Quiet recall | Precision |
| --- | ---: | ---: | ---: |
| 03 | 592 to 621 of 2,039 | 29.03% to 30.46% | 86.22% to 86.58% |
| 04 | 592 to 616 of 2,201 | 26.90% to 27.99% | 83.49% to 83.95% |
| 05 | 1,632 to 1,638 of 2,845 | 57.36% to 57.57% | 85.44% to 85.85% |
| Pooled | 2,816 to 2,875 of 7,085 | 39.75% to 40.58% | 85.03% to 85.45% |

Across 90 performances the tracker matched 11,103 of 12,994 emitted notes, up from 10,970 of 12,901. That is 133 more matches and 40 fewer unmatched events. Recall for all overlaps rose from 52.94% to 53.61%. Onset F1 rose from 64.86% to 65.46%. The lowest quiet recall is still below 30%. Three guitarists from a single dataset cannot establish performance in new rooms or on other instruments.

For comparison with the previous report, the same 18 recordings on which Phase 14 regressed for player 03 now have 387 quiet matches of 1,254, up from 362. They were used during development this time. The model selection replay used 66 of the 90 recordings for quiet scoring. The remaining 24, the 12 standard and additional performances for 03 and the 12 reserve performances for 04 and 05, supplied a further 593 quiet matches of 1,659, up from 580. These are additional takes by known evaluation players. The totals are net gains and include some newly missed notes.

## Controls

- Both versions produced zero notes over 120 seconds of white and filtered noise and 300 randomized one-second bursts. On the standard accompaniment tracks mixed with 15 dB SNR white noise, quiet matches increased from 503 to 508 of 1,088 and precision rose from 87.26% to 87.31%.
- On 750 reserved speech clips, 57 false notes appeared in 53 clips, down from 58 notes in 54 clips. Development speech rose from 24 to 25 events. App prompts stayed at seven. Together these 1,001 clips triggered 89 events in each version. Speech was tested separately from guitar.
- ESC-50 environmental clips triggered 19 false notes versus 18 before. Both versions triggered on 12 of 150 clips. Pitch-like environmental sounds remain a limitation.
- All nine IDMT bends matched with one additional event. The 24 clean solo performances gained two onset matches, from 1,522 to 1,524, while emitting four more notes.

## Reproduction

Use the [Phase 14 setup](quiet_recall.md) and the [speech split preparation](overlap.md). For evaluation extract all 30 accompaniment microphone WAVs, JAMS and debleeded pickup WAVs for each of players 03–05. For training, use players 00–02 on the six solo `pitchTracks` and the 24 accompaniment tracks in `trainTracks`, `reserve` and `novel`. No recordings ship with the change. Retraining uses scikit-learn 1.9.1 with weighted partial fitting and reproduced the shipped weights byte for byte.

```sh
python tools/quiet_labels.py "$HEX_DIR" "$JAMS_DIR" "$QUIET_DIR"
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" players --quiet "$QUIET_DIR"
for split in standard unseen novel additional validation validation-reserve noise
do
  node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" "$split" --quiet "$QUIET_DIR"
done
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" reserve
node tests/transcription_test.js "$ESC_FOLDS_4_5" --esc-regression --speech --commands "$WORDS" --reserve "$RESERVE"
node tests/transcription_test.js "$ESC_FOLD_3" --fold3
node tests/transcription_eval.js "$IDMT_WAV" "$IDMT_XML" bends
python tests/transcription_browser_test.py "$IDMT_WAV"

# Optional retraining
node tests/review_samples.js "$MIC_DIR" "$JAMS_DIR" "$WORDS" | python tools/train_review.py
python build.py
```

The `players` mode checks all 30 songs per player against frozen Phase 14 counts. To recompute the baseline, load `src/notereview.js` from `21e61ea` in a separate checkout of this branch and omit the new `intervalContext` export in `tests/transcription_samples.js`. The comparison prints all three sets of counts before the improvement assertions.
