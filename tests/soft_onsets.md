# Phase 17 · Quiet notes across playing styles

In the Lab's **Guitar transcription** view, the tracker can now evaluate a softer string earlier during a strum. It looks for changes at the expected harmonic frequencies even if a louder string pulls the measured pitch slightly off center. The same model runs locally for everyone. The tuner and chord naming are unchanged.

## Motivation and research

Phase 16 recovered 28.49% and 31.04% of quiet notes for players 04 and 03, compared with 58.45% for player 05. These are differences in how well the tracker handles the recordings. They say nothing about player skill. Many missed pitches had nearby spectral peaks but never reached the verifier. On a preliminary development replay, widening the candidate checks alone increased quiet matches but reduced precision.

- [Bittner et al., Deep Salience Representations for F0 Estimation in Polyphonic Music](https://brianmcfee.net/papers/ismir2017_salience.pdf) align harmonically related frequencies. [Cwitkowitz, Hirvonen and Klapuri, FretNet](https://arxiv.org/abs/2212.03023) use harmonic and subharmonic channels in guitar transcription. We sample the existing FFT at fixed multiples of the nearest equal-tempered pitch. This is a lightweight adaptation of harmonic alignment. It adds no new transform or lookahead.
- [Sagawa et al., Distributionally Robust Neural Networks](https://arxiv.org/abs/1911.08731) investigate performance on the worst-performing group and the role of regularization. We compared regularization strengths and tracked each player's recall and precision separately. Training uses fixed weights with equal total weight per guitarist. We did not implement group DRO.

## What changed

The tracker allows a quieter peak to start a tentative track at a frame score of 0.04 with an independent companion. It can establish overlap from two of the first four frames. A weak overlap needs mean pitch support of 0.08, concentration of 0.45 and tuning within 42 cents. Earlier review on the fourth hit requires an attack score of at least 0.15. The fifth hit can admit weaker attacks. The tracker also checks for re-plucks at a lower frame score during overlaps. Rejected candidates stay hidden.

For each proposal we sample 0.5, 1, 1.5, 2, 3, 4, 5 and 6 times the nominal frequency. We measure the two frames before onset, the first two attack frames and the next two. Each pair contributes local spectral contrast and a log-compressed magnitude relative to the strongest band over those six frames. This adds 48 inputs to the [Phase 16 features](quiet_attacks.md). The three earlier models still receive exactly their original inputs.

For overlapping notes the new verifier and the mean of the three earlier scores receive equal weight. A weak overlap needs a score of 0.50. Stronger peaks and uncertain attacks need 0.60. Speech-like proposals need 0.80 and ten stable hits. The isolated-note verifier and the bounded timing correction are unchanged.

## Training and scoring

The [GuitarSet recordings by Xi et al.](https://zenodo.org/records/3371780) are [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). As in [Phase 15](player_recall.md), the model trains on 90 recordings from guitarists 00–02 and 766 speech clips. We collected 20,951 proposals with 12,692 matches, including 7,889, 7,050 and 5,377 guitar proposals respectively and 635 speech negatives. A matched overlap below 65% of peak amplitude receives 1.3 times the normal weight before balancing each player. Speech negatives have weight 2.5. The verifier uses 194 inputs, hidden layers of 64 and 24 units, seed 172 and 60 passes.

For evaluation, the tracker receives microphone audio only. [Quiet reference labels](quiet_notes.md) use separate pickups to identify a string at least 6 dB below a different pitch sounding 50 ms after onset. These labels are used only in scoring. Each reference can match one event within 50 ms and 50 cents. Precision counts matches across all emitted notes on accompaniment recordings.

## Phase 16 to Phase 17

Each guitarist played the same 30 songs. The baseline is `ec05eaf`.

| Player | Quiet matches | Quiet recall | Polyphonic precision |
| --- | ---: | ---: | ---: |
| 03 | 633 to 667 of 2,039 | 31.04% to 32.71% | 86.94% to 88.02% |
| 04 | 627 to 667 of 2,201 | 28.49% to 30.30% | 84.52% to 85.02% |
| 05 | 1,663 to 1,702 of 2,845 | 58.45% to 59.82% | 86.00% to 86.78% |
| Pooled | 2,923 to 3,036 of 7,085 | 41.26% to 42.85% | 85.80% to 86.58% |

Across all 90 performances the tracker matched 11,465 of 13,242 emitted notes, up from 11,185 of 13,036. This gives 280 more correct matches and 74 fewer unmatched events. Recall for all overlapping notes rose from 54.03% to 55.42% and onset F1 rose from 65.87% to 67.11%.

Model and threshold comparisons used 66 recordings. The 12 standard and additional takes from player 03 were also inspected for missed peaks. The other 12 recordings, the reserve takes for 04 and 05, improved from 370 to 378 quiet matches of 874 and from 86.07% to 86.32% precision. Within that reserve set, player 04 dropped from 107 to 106 of 330 and from 85.42% to 84.73% precision. The gain for 04 over all 30 songs therefore includes some regressions. On the separate 12-track list called `novel`, quiet matches rose from 476 to 498 while precision fell from 85.10% to 84.75%. The scores are development estimates for these three players. These data cannot establish generalization to new players or rooms.

## Controls

- Both versions emitted zero notes in 120 seconds of white and filtered noise and 300 randomized one-second bursts at 44.1 and 48 kHz.
- With seeded white noise at 15 dB SNR on the standard accompaniment tracks, quiet matches rose from 511 to 515 of 1,088 and precision rose from 87.54% to 89.29%.
- Across 1,001 speech clips, 79 false notes appeared in 74 clips, down from 87 in 76 clips. The 234 development words, 750 reserve words and 17 app prompts triggered 20, 52 and seven notes respectively. Speech played separately from guitar.
- Across 150 ESC-50 clips, 17 false notes appeared in 10 clips, down from 18 in 12 clips. The first 100 clips improved from 11 to nine events, while fold 3 rose from seven to eight.
- The same 24 clean solos retained 1,524 matches with two additional emitted notes. All nine IDMT bends matched with one extra event.

## Reproduction

Follow the [Phase 15 data setup](player_recall.md#reproduction). Run at `ec05eaf` for the baseline. The player comparison requires a quiet recall gain and no precision loss for each player across 30 tracks. Use the same `--quiet` labels for both versions.

```sh
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" players --quiet "$QUIET_DIR"
for split in standard unseen novel additional validation validation-reserve noise reserve
do
  node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" "$split" --quiet "$QUIET_DIR"
done
node tests/transcription_test.js "$ESC_FOLDS_4_5" --esc-regression --speech --commands "$WORDS" --reserve "$RESERVE"
node tests/transcription_test.js "$ESC_FOLD_3" --fold3
node tests/transcription_eval.js "$IDMT_WAV" "$IDMT_XML" bends
python tests/transcription_browser_test.py "$IDMT_WAV"

# Optional retraining with scikit-learn 1.9.1
node tests/review_samples.js "$MIC_DIR" "$JAMS_DIR" "$WORDS" | python tools/train_review.py
python build.py
```

Retraining reproduced `src/bandweights.js` byte for byte. No recordings, player IDs or pickup labels ship with the app.
