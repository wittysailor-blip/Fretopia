# Phase 14 · Detecting quiet plucks among ringing strings

In the Lab's **Guitar transcription** view, a quieter string can now start a tentative track at a lower frame score when there is another independent pitch. A neural verifier checks overlapping notes using the recent change in their harmonics. The Phase 13 linear verifier continues to handle isolated pitches. The chord namer, tuner and lesson scoring are unchanged.

## Research and implementation

- [Böck and Widmer, Maximum Filter Vibrato Suppression for Onset Detection](https://www.cp.jku.at/research/papers/Boeck_Widmer_DAFx_2013.pdf) use a maximum filter to reduce false attacks due to moving spectral peaks. For each of six harmonics we compare the strongest of four attack frames at the candidate frequency with the maximum over five earlier frames, allowing a neighborhood of at least one FFT bin or about 1.5% of frequency in the earlier frames. Small pitch shifts can therefore count as a continuation.
- [Hawthorne et al., Onsets and Frames](https://arxiv.org/abs/1710.11153) condition note starts on onset evidence. We keep the onset check and add a second measure per harmonic comparing its last two attack frames to the first two. Both differences are divided by the sum of the compared magnitudes plus 10% of the attack's peak fundamental magnitude, with an epsilon floor.
- [Elowsson, Polyphonic Pitch Tracking with Deep Layered Learning](https://arxiv.org/abs/1804.02918) uses pitch contours and context to verify tentative notes. We train a small feed-forward classifier on proposals from the existing tracker. It takes 107 inputs, the [94 previous features](quiet_notes.md), 12 harmonic changes and the existing speech score. These are adaptations of the research ideas for streaming guitar audio.

The nine frames are copied from the existing FFT output through 8.6 kHz and cleared on flush. There is no new lookahead. Candidates still require a separate pitch outside the same harmonic series for relaxed tracking. A peak below 65% of the strongest amplitude can start at 0.07 and continue above 0.03. When a companion is present in at least three of four frames and mean relative amplitude is below 0.65, the support floor falls to 0.12 and the weak attack floor to 0.05. Overlapping notes need verification scores of 0.53, or 0.63 for weak or speech-like attacks. The six-track limit and ten-hit speech confirmation still apply. All processing stays on the device.

## Training and evaluation

Use the same [54 GuitarSet microphone performances](guitar_notes.md) by players 00–02 and [766 training speakers from Mini Speech Commands](overlap.md). The training script includes negative speech proposals before stability filtering, even if they would eventually have been discarded. We train on 9,987 proposals including 6,745 positive matches. The neural network has two hidden layers with 32 and 16 ReLU units. A separate ridge regression estimates onset timing, bounded by the existing 36 ms correction limit. Retraining reproduced the shipped weights byte for byte. The Phase 13 weights are frozen. In an early trial, using a neural verifier on isolated notes missed three of the nine IDMT bends.

Compare against `6611535` (Phase 13). The [GuitarSet recordings by Xi et al.](https://zenodo.org/records/3371780) are [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The tracker receives the microphone waveform without reference times. Scoring pairs each pitch with the closest unused event within 50 cents and 50 ms. Quiet recall uses the [Phase 13 definition](quiet_notes.md) of an overlapping string at least 6 dB below another active pitch. Isolated pickup power is a proxy for relative level and is used only for scoring. Precision counts matches among all emitted notes on accompaniment tracks.

### Development results

The five sets below contain 12 accompaniment performances each by players 04 and 05. All five informed model or threshold selection. In particular, the first run on the additional set gained ten quiet matches while precision fell by 0.25 percentage points. Raising the two overlapping verification thresholds by 0.01 retained eight extra quiet matches and restored precision.

| Set | Quiet matches, Phase 13 to 14 | Precision, Phase 13 to 14 | Overlap matches, Phase 13 to 14 |
| --- | ---: | ---: | ---: |
| Standard | 516 to 524 of 1,088 | 84.71% to 86.09% | 1,495 to 1,508 |
| Unseen song list | 476 to 491 of 945 | 85.89% to 87.31% | 1,405 to 1,432 |
| Reserve | No pickup scoring | 85.10% to 85.17% | 1,227 to 1,250 |
| Novel song list | 459 to 468 of 1,153 | 84.06% to 84.22% | 1,528 to 1,532 |
| Additional | 383 to 391 of 986 | 79.99% to 80.16% | 1,492 to 1,492 |

Across the standard and unseen lists, quiet recall rose from 48.79% to 49.93%, overall overlap recall from 58.17% to 58.98%, precision from 85.27% to 86.68% and onset F1 from 68.98% to 69.98%. The 24 solo recordings produced 1,522 matches in both versions. The new tracker emitted three fewer notes. Net gains can hide individual misses.

### Separate validation

After the final threshold change we tested another 12 recordings by player 03 on the unseen and novel song lists. Precision improved from 86.76% to 87.92%, but quiet matches fell from 245 to 243 of 847 (28.93% to 28.69%). Overlap matches fell from 1,445 to 1,430 of 2,670. These recordings were held out. The player was represented in development and other performers played the same songs in the benchmarks above.

With the model still fixed we checked the remaining six reserve songs by player 03. Precision rose from 86.85% to 87.32%, while quiet matches fell from 128 to 119 of 407. Across all 18 separate recordings, quiet recall fell from 29.74% to 28.87% and precision rose from 86.79% to 87.74%. There were 23 fewer overlapping matches. The improvement in quiet recall on the development sets did not carry over to this player.

Pooling development and validation gives 2,207 to 2,236 quiet matches of 5,426 across 66 recordings, and 84.49% to 85.19% precision across all 78 accompaniment recordings. These pooled numbers include the performances used for tuning. Further testing on new players is needed before assuming better quiet recall in general.

### Noise and speech

- On standard accompaniment mixed with seeded white noise at 15 dB SNR, Phase 14 increased quiet matches from 494 to 503 of 1,088 and precision from 86.85% to 87.26%. The noisy solo replay lost one matched onset and eight matched offsets.
- Both trackers produced zero notes in 120 seconds of white and filtered noise and 300 randomized one-second bursts. Both matched all nine IDMT bend annotations and produced one extra release event.
- On 750 reserved words, false events fell from 75 to 58 and affected clips from 61 to 54. On 234 development words, false events fell from 32 to 24. The 17 app prompts still triggered seven events. Speech and guitar were replayed separately.
- False events across 150 ESC-50 clips fell from 21 to 18. A pitched environmental sound can still pass the verifier.

## Reproduce

Follow the [Phase 13 audio and label setup](quiet_notes.md) and [Phase 11 speech setup](overlap.md). The additional set uses players 04 and 05 on the six accompaniment tracks in `trainTracks` outside `pitchTracks`. Validation uses player 03 on the unseen and novel lists, with a separate run on the reserve list. Include the debleeded pickup channels for those recordings when generating labels. The players 04 and 05 reserve replay needs only microphone and annotation files. No recordings are distributed.

```sh
python tools/quiet_labels.py "$HEX_DIR" "$JAMS_DIR" "$QUIET_DIR"
for split in standard unseen novel additional validation validation-reserve noise
do
  node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" "$split" --quiet "$QUIET_DIR"
done
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" reserve
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" standard --compare
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" unseen --compare
node tests/transcription_test.js "$ESC_FOLDS_4_5" --esc-regression --speech --commands "$WORDS" --reserve "$RESERVE"
node tests/transcription_test.js "$ESC_FOLD_3" --fold3
node tests/transcription_eval.js "$IDMT_WAV" "$IDMT_XML" bends
python tests/transcription_browser_test.py "$IDMT_WAV"

# Optional retraining
node tests/review_samples.js "$MIC_DIR" "$JAMS_DIR" "$WORDS" | python tools/train_review.py
python build.py
```

To reproduce Phase 13 measurements, use its versions of `src/transcription.js` and `src/notereview.js` in a separate checkout of this branch and omit the `harmonicRise` export from `tests/transcription_samples.js`. Call the exported evaluator with the same players, track lists and labels. The regression assertions target the updated tracker.
