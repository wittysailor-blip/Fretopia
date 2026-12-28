# Phase 12 polyphonic precision

Open **Guitar transcription** in the guitar Lab. This change checks a proposed note and refines its timestamp using the existing audio window. It leaves the tuner, lesson Note detector, chord naming, and practice scoring unchanged. Inference runs on the device without an extra microphone buffer or network request.

## Research and design

- [A Two-Stage Approach to Note-Level Transcription of a Specific Piano](https://www.mdpi.com/2076-3417/7/9/901) uses a separate verification stage to improve precision. Here a logistic regression scores guitar notes proposed by the [Phase 11 tracker](overlap.md). This is a discriminative check using the existing spectra.
- [Klapuri's multiple fundamental frequency estimator](https://archives.ismir.net/ismir2006/paper/000125.pdf) studies how harmonics contribute to several pitches. We look for competing explanations for a peak, especially a lower fundamental one octave away. The model can still retain a real octave pair.
- [Kong et al.](https://arxiv.org/abs/2010.01815) regress event timing to obtain finer timing resolution than a frame hop. Here a second linear model estimates how late the tracker found the attack. It only moves the published start earlier, by at most the 36 ms between the center and left edge of the analysis window.

The 82 inputs consist of the 70 existing onset features, attack score, overlap flag, mean frame support and concentration, tuning and drift, and six measures of other peaks. Those measures summarize the octave below, lower and higher harmonic relations, nearby pitches, the presence of another voiced peak and the number of such peaks. The decision score threshold is 0.40. It was selected using player 03 to improve precision while keeping more overlapping matches than Phase 11.

Rejected notes remain internal to the tracker so that the same ringing peak cannot repeatedly trigger a new proposal or change which other pitches are tracked. They never enter the live list or the callback used for export. Accepted notes retain the original tracking clock, release and bend estimates. Their first contour point moves with the reported onset. Correction stops at the beginning of the current take or the end of the previous note of that pitch. Pausing clears this history.

## Training

Use the 54 [GuitarSet v1.1.0](https://zenodo.org/records/3371780) microphone recordings by Xi et al. ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) listed in the [Phase 10 training setup](guitar_notes.md). The six solo tracks and twelve accompaniment tracks per player come from players 00 through 02. The earlier neural networks are frozen. We fit this stage on their proposals on the same training players. No audio is included in this change.

Replay the uncorrected tracker and collect only completed events that passed the speech check. Pair proposals with annotations within half a semitone, closest onset first, using each event and label at most once. Training accepts proposals up to 50 ms early or 85 ms late because a late proposal can move back by up to 36 ms. **Evaluation keeps the original symmetric 50 ms tolerance.** Of 7,869 proposals, 6,349 were paired. Fit the verifier on all examples and the ridge timing regression on the paired examples. Both models have 82 coefficients and one intercept. A second run reproduced the weights exactly using Node 26.13.1, NumPy 2.5.5 and scikit-learn 1.9.1.

## Measured against Phase 11

Use commit `d93928f` as the baseline. The standard and additional song sets from Phase 11 contain 24 accompaniment performances from players 04 and 05. The tracker receives complete audio without reference times. A match requires the nearest unused onset within 50 ms and half a semitone. Precision is the fraction of emitted notes matched. Overlap recall counts matched reference notes among the 4,985 that were still sounding with another distinct pitch 50 ms after onset. Accompaniment F1 uses all 5,310 references, including non-overlapping notes.

| Accompaniment metric | Phase 11 | Verification only | Verification and timing |
| --- | ---: | ---: | ---: |
| Emitted notes | 3,804 | 3,555 | 3,555 |
| Matched onsets | 2,958 | 2,912 | 3,020 |
| Unmatched events | 846 | 643 | 535 |
| Precision | 77.8% | 81.9% | 85.0% |
| Overlap matches | 2,788 | 2,743 | 2,844 |
| Overlap recall | 55.9% | 55.0% | 57.1% |
| Pitch and onset F1 | 64.9% | 65.7% | 68.1% |

The verifier emitted 249 fewer events. It lost 45 overlapping matches in isolation. Correcting the start times added 101 overlapping matches at the same output count. This gives a net gain of 56, with some previously correct notes still lost. Mean absolute start error on matched accompaniment notes decreased from 18.3 to 7.9 ms. This measures timestamp error, not microphone latency. Pooled solo onset F1 across 24 recordings rose from 83.3% to 84.8%.

### Additional checks

- After fixing the settings, we tested 12 more accompaniment performances on six different songs by the same two players. Precision rose from 78.9% to 84.6%, with 1,198 of 2,397 overlapping references matched, up from 1,184. These songs are excluded from model fitting. More instruments, rooms and players would give a better estimate of generalization.
- With seeded white noise at 15 dB SNR on the standard tracks, accompaniment precision rose from 77.9% to 85.3%, and overlap matches rose from 1,437 to 1,463 of 2,629.
- Both versions produced zero notes on 120 seconds of white and filtered noise plus 300 one-second randomized bursts. Both matched all nine annotated IDMT bends and emitted one additional release event.

| Audio without guitar | Phase 11 events | Phase 12 events |
| --- | ---: | ---: |
| 750 reserved speakers | 81 | 76 |
| 234 development speakers | 39 | 37 |
| 17 in-app spoken prompts | 7 | 6 |
| 150 complete ESC-50 clips | 32 | 25 |

Other pitched sounds still produce notes. Speech was replayed separately from guitar. These checks do not measure simultaneous speech and guitar separation.

## Reproduce

Use the [Phase 11 setup](overlap.md) plus the six reserve tracks listed in [transcription_eval.js](transcription_eval.js). For those six, only the `comp` WAVs and JAMS for players 04 and 05 are needed. The comparison mode replays the same audio with verification disabled, verification alone, and both estimates enabled. Prompt decoding requires ffmpeg.

```sh
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" standard
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" unseen
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" noise
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" standard --compare
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" unseen --compare
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" reserve
node tests/transcription_eval.js "$IDMT_WAV" "$IDMT_XML" bends
node tests/transcription_test.js "$ESC_FOLDS_4_5" --esc-regression --speech --commands "$WORDS" --reserve "$RESERVE"
node tests/transcription_test.js "$ESC_FOLD_3" --fold3
python tests/transcription_browser_test.py "$IDMT_WAV"

# Optional retraining
node tests/review_samples.js "$MIC_DIR" "$JAMS_DIR" | python tools/train_review.py
python build.py
```
