# Phase 19 · Quiet notes on unseen songs

The Lab's **Guitar transcription** tool now checks what happens just after an overlapping pitch appears. A pluck can be almost inaudible during a strum but easier to distinguish as the strings settle. This adds up to four 15 ms hops of confirmation time for overlaps. Isolated notes keep their original decision path. The tuner and chord naming are unchanged.

## Research and implementation

- [Hawthorne et al., Onsets and Frames](https://arxiv.org/abs/1710.11153) combine onset and frame evidence for piano transcription. [Bittner et al., A Lightweight Instrument-Agnostic Model for Polyphonic Note Transcription and Multipitch Estimation](https://arxiv.org/abs/2203.09893) jointly estimate onsets, note activations and pitch. In Fretopia, a second check combines the existing attack score with a learned estimate that also sees the next four frames.
- [Cwitkowitz, Hirvonen and Klapuri, FretNet](https://arxiv.org/abs/2212.03023) address continuous guitar pitch contours. Our verifier uses the distance to the closest measured peak along with harmonic evidence. Only the existing tracker writes the actual bend contour.
- [Kong et al., High-resolution Piano Transcription](https://arxiv.org/abs/2010.01815) regress event timing at finer resolution than the frame hop. We train a separate regressor on matched overlapping proposals. The correction can backdate an onset by at most 36 ms and cannot cross a previous release of that pitch or the beginning of the recording.

These are adaptations for streaming guitar audio. Each following frame contributes 16 measurements. Six describe nearby peaks, pitch distance, relative amplitude and other sounding pitches. The remaining ten measure each of five harmonics against its attack level and local background. Missing frames advance the clock. A track that ends early is reviewed once using zero padding for any unobserved frames. Pending notes are hidden from the live list.

The 64 new measurements extend the [Phase 18](song_recall.md) input to 288. The earlier estimators continue to receive their original inputs. For weak overlaps, the new classifier contributes a quarter of the score. The Phase 18 verifier supplies the rest. The threshold is 0.60, reduced to 0.56 when the original attack score is below 0.30, the mean pitch score across the four following frames exceeds 0.90, or the new classifier exceeds 0.85. Dominant pitches, speech-like sounds and strong pitches with very weak onsets retain the Phase 18 acceptance rule. The new timing correction applies to all accepted overlaps.

## Data and model selection

We used [GuitarSet v1.1.0 by Xi et al.](https://zenodo.org/records/3371780) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [training setup](player_recall.md#reproduction) uses 90 microphone recordings by players 00–02 and 766 speech clips. Training produced 23,373 proposals and 12,973 matches. We retain player balancing and inverse square-root weighting by recording size. Matched weak overlaps have a multiplier of 1.5. The classifier has 64 and 24 hidden units, seed 192 and 40 passes. The timing network has 24 hidden units, seed 19 and 35 passes on 10,712 matched overlaps. Examples receive more weight as the observed onset lag deviates from 10 ms, up to a factor of four.

For Phase 19, model and threshold comparisons used 24 compositions played by 03–05. We compared classifier sizes, weights and training durations as well as linear and neural timing corrections. The six songs in `unseenTracks` were excluded from fitting. They appeared in earlier phases and we also used their aggregate results to identify regressions while developing this version. The first model on these songs found 697 quiet notes against 694 before, but reduced pooled precision from 89.19% to 88.75%. A follow-up limited the new decision rule to weak overlaps and raised pooled precision to 89.34% with 693 matches. We used the 24 development songs to compare revised timing weights and sustained pitch support. Changing the timing and pitch support brought quiet matches back to 694. An experiment lowering the threshold based on amplitude as well as classifier confidence recovered 699 but dropped precision to 89.10%. We dropped the amplitude exception. The final replay measures regression against Phase 18 on compositions outside training. It is no longer a blind test. The same three evaluation players performed all songs.

Baseline counts come from Phase 18 at `08a7223`. The detector receives only microphone audio. [Quiet references](quiet_notes.md) use pickup channels for scoring and require a 6 dB gap below a different pitch sounding 50 ms after onset. A reference can match one event within 50 ms and 50 cents. Precision covers every emitted note on the accompaniment tracks. We report pooled counts and also average song percentages after combining the three takes of each song.

## Results against Phase 18

| Accompaniment set | Quiet matches | Quiet recall | Polyphonic precision |
| --- | --- | --- | --- |
| Six songs outside training, pooled | 694 to 697 of 1,444 | 48.06% to 48.27% | 89.19% to 89.26% |
| Six songs, equal weight | | 48.62% to 48.82% | 89.39% to 89.53% |
| Player 03, all songs | 730 to 738 of 2,039 | 35.80% to 36.19% | 88.59% to 88.76% |
| Player 04, all songs | 692 to 709 of 2,201 | 31.44% to 32.21% | 85.31% to 85.70% |
| Player 05, all songs | 1,716 to 1,734 of 2,845 | 60.32% to 60.95% | 87.17% to 87.60% |
| All 90 performances, pooled | 3,138 to 3,181 of 7,085 | 44.29% to 44.90% | 87.00% to 87.33% |
| All 30 songs, equal weight | | 44.85% to 45.52% | 87.25% to 87.57% |

On the 18 takes outside training, 2,402 of 2,691 notes matched, up from 2,385 of 2,674. Both versions emitted 289 unmatched notes. The quiet gain is small and varies by composition.

| Song | Change in quiet matches | Precision before | Precision after |
| --- | --- | --- | --- |
| BN3-119-G | −1 | 90.98% | 90.98% |
| Funk3-98-A | 0 | 95.06% | 94.20% |
| Jazz3-137-Eb | +1 | 91.55% | 91.88% |
| Rock2-85-F | +3 | 82.08% | 82.58% |
| SS1-100-C# | −1 | 81.94% | 82.24% |
| BN2-166-Ab | +1 | 94.72% | 95.31% |

Across all 30 songs, quiet matches increased on 20, tied on seven and declined on three. Precision improved on 22. Overall matches rose from 11,594 of 13,327 to 11,663 of 13,355, with 41 fewer unmatched events. Overlap recall rose from 56.06% to 56.39% on 19,824 references. Mean absolute timing error among matches fell from 8.96 ms to 8.66 ms. The timing metric scores the reported timestamps. The extra wait before live display can still reach 60 ms.

Excluding both recordings with [reported GuitarSet timing issues](https://github.com/marl/GuitarSet/issues/5), as in [Phase 18](song_recall.md), gives 45.10% to 45.72% quiet recall and 87.84% to 88.17% precision. Neither recording is among the six songs outside training.

## Speech, noise and solo checks

- Both versions emitted zero notes in 420 seconds of white noise, filtered noise and randomized bursts at 44.1 and 48 kHz.
- On the 12 standard accompaniment takes mixed with white noise at 15 dB SNR, quiet matches rose from 529 to 535 of 1,088. Precision rose from 89.96% to 90.25% with 1,620 matches among 1,795 events.
- Speech alone triggered 76 false notes in 71 of 1,001 clips, down from 78 in 72. The 234 test words produced 18 notes, the 750 reserve words produced 51, and the 17 app prompts produced seven. This does not measure speech mixed with guitar.
- Both versions emitted 17 false notes in 10 of 150 ESC-50 environmental clips. Tonal backgrounds and speech remain sources of error.
- The same 1,521 onsets matched on 24 clean solos, with 1,688 notes emitted versus 1,689 before. All nine IDMT bends matched with one additional event. Browser checks used a simulated microphone playing an IDMT excerpt and a synthetic bend in separate runs.

## Reproduction

Use the [Phase 15 data preparation](player_recall.md#reproduction) for microphone WAVs, JAMS, quiet labels and speech. The [Phase 18 song counts](phase18_songs.json) store quiet references, quiet matches, emitted notes and matched onsets in order. To rebuild them, use the [single-song command](song_recall.md#reproduction) at `08a7223` for each song with players 03–05.

The `players` test checks gains for each player and average recall and precision across all 30 songs. It also requires both pooled and equal-weight improvements for the six songs outside training. The separate `unseen` command follows the earlier two-player protocol for 04 and 05 only.

```sh
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" players --quiet "$QUIET_DIR"
for split in standard unseen novel additional reserve noise
do
  node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" "$split" --quiet "$QUIET_DIR"
done
node tests/transcription_test.js "$ESC_FOLDS_4_5" --esc-regression --speech --commands "$WORDS" --reserve "$RESERVE"
node tests/transcription_test.js "$ESC_FOLD_3" --fold3
node tests/transcription_eval.js "$IDMT_WAV" "$IDMT_XML" bends
python tests/transcription_browser_test.py "$IDMT_WAV"
python tests/transcription_browser_test.py

# Optional retraining with scikit-learn 1.9.1
node tests/review_samples.js "$MIC_DIR" "$JAMS_DIR" "$WORDS" | python tools/train_review.py
python build.py
```

Retraining reproduced `src/sustainweights.js` byte for byte. Both models run locally in the browser. No recordings or pickup labels ship in the app.
