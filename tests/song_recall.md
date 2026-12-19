# Phase 18 · Quiet-note recall by guitarist and song

The Lab's **Guitar transcription** tool compares each harmonic with its recent background. It can follow a soft attack through a single missing pitch measurement when another string rings. Both the training and the evaluation now account for differences in note density across recordings. There is no player or song lookup at runtime. Chord naming and the tuner are unchanged.

## Research and implementation

- [Wang et al., Trainable Frontend for Robust and Far-Field Keyword Spotting](https://arxiv.org/abs/1607.05666) introduce per-channel energy normalization (PCEN) for loudness variation. [Lostanlen et al., Long-distance Detection of Bioacoustic Events with Per-channel Energy Normalization](https://arxiv.org/abs/1911.00417) connect this technique to spectral flux and background estimation. We adapt the idea to individual guitar harmonics using fixed parameters and bounded history.
- [Cogliati and Duan, Piano Music Transcription Modeling Note Temporal Evolution](https://labsites.rochester.edu/air/publications/cogliati2015piano1.pdf) study the evidence across a note's evolution. Our streaming approximation examines the four attack frames and their preceding context. It does not need a template for each instrument or a completed note.
- [GAPS](https://arxiv.org/abs/2408.08653) highlights the importance of testing on diverse guitar performances. We score both players and compositions separately on GuitarSet. GAPS audio was not used in this experiment.

For each of six partials of the nearest semitone, take the largest magnitude within one FFT bin. Over 20 frames, update the background as 90% previous mean plus 10% current magnitude. Missing frames contribute zero. For the last four frames record `sqrt(1 + magnitude / (mean + 1e-5)) - 1` and keep the largest positive frame-to-frame change, including the transition into the first attack frame. These 30 inputs use the spectra already buffered by [Phase 17](soft_onsets.md). They add no lookahead.

A weak candidate can start at a frame score of 0.03 alongside an independent pitch. A single missing frame after the first or second hit can be bridged if another independent pitch is present. Review still needs at least three real measurements in four frames. Only a low-amplitude overlap can survive a gap. The isolated-note path ignores very faint continuation peaks when reporting the end and bend contour. A regression test removes one or two peaks from a synthetic dyad to check when the onset clock restarts.

For overlaps, average the Phase 17 score with the new 224-input verifier. Weak peaks normally need 0.57, other peaks and uncertain attacks need 0.60. A strong sustained pitch with little attack evidence needs 0.75. Speech scores above 0.75 raise the threshold to 0.90. The existing ten-hit speech gate remains in place. The isolated-note verifier and timing model are unchanged.

## Training and measurement

We used [GuitarSet by Xi et al.](https://zenodo.org/records/3371780) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) with the [Phase 15 training split](player_recall.md). The 90 guitar recordings from players 00–02 supplied 8,749, 7,762 and 6,055 proposals respectively. The 766 training speech clips supplied 807 negatives. Of 23,373 proposals, 12,973 matched a reference. The new network uses hidden layers of 64 and 24 units, seed 180 and 60 training passes.

Within each guitarist, divide each example's weight by the square root of its recording's proposal count. This reduces the influence of dense takes while retaining more evidence from them. Keep the 1.3 multiplier for matched weak overlaps, normalize total weight per guitarist and give speech negatives weight 2.5. Recording and player IDs are excluded from the model inputs.

The baseline is `4ec2d62`. Each of players 03–05 performed the same 30 accompaniment songs. Only the microphone waveform reaches the transcriber. [Quiet labels](quiet_notes.md) use separate pickups to identify overlapping notes at least 6 dB below another pitch. Onsets match one-to-one within 50 ms and 50 cents. Precision counts matches among all notes emitted on the accompaniment tracks.

| Guitarist | Quiet matches | Quiet recall | Precision |
| --- | ---: | ---: | ---: |
| 03 | 667 to 730 of 2,039 | 32.71% to 35.80% | 88.02% to 88.59% |
| 04 | 667 to 692 of 2,201 | 30.30% to 31.44% | 85.02% to 85.31% |
| 05 | 1,702 to 1,716 of 2,845 | 59.82% to 60.32% | 86.78% to 87.17% |
| Pooled | 3,036 to 3,138 of 7,085 | 42.85% to 44.29% | 86.58% to 87.00% |

Overall, 11,594 of 13,327 emitted notes matched, up from 11,465 of 13,242. That gives 129 more matches and 44 fewer unmatched events. Recall across all overlaps rose from 55.42% to 56.06% and onset F1 rose from 67.11% to 67.69%.

## Song-level results

We pool the three recordings for each song and average the 30 percentages with equal weight. Quiet recall rose from 43.45% to 44.85% and precision rose from 86.93% to 87.25%. Quiet matches improved on 23 songs, tied on two and declined on five. Precision increased on 19. The largest quiet loss was seven notes on `SS3-84-Bb`.

Model selection used 24 compositions. On the other six songs (`unseenTracks`), mean quiet recall rose from 47.17% to 48.62%, with gains on five. Mean precision fell from 89.54% to 89.39%. Those songs were excluded from fitting and the model search, but earlier phases have used them and we examined the initial replay before adjusting speech and release handling. These are development results from three evaluation players.

The [GuitarSet project reports timing problems](https://github.com/marl/GuitarSet/issues/5) on `04_BN3-154-E_comp` and `04_Jazz1-200-B_comp`. The main comparison keeps the original annotations for both versions. Excluding both recordings leaves 88 takes. Quiet recall still rose from 43.64% to 45.10% and precision from 87.38% to 87.84%. This sensitivity check subtracts 11 and 12 matches respectively from the quiet counts, with 153 fewer quiet references in each version.

## Speech, noise and solo controls

- Neither version emitted a note in 420 seconds of noise, including white and filtered signals and 300 randomized one-second bursts at 44.1 and 48 kHz.
- On the 12 standard accompaniment recordings with seeded white noise at 15 dB SNR, quiet matches rose from 515 to 529 of 1,088 and precision rose from 89.29% to 89.96%. Overall matches fell from 1,617 to 1,612. The noisy solo set retained 573 correct note endings.
- Speech produced 78 false notes in 72 of 1,001 clips, down from 79 in 74 clips. Development words fell from 20 to 18 events. Reserved words rose from 52 to 53. App prompts stayed at seven. Speech was tested separately from guitar.
- The same 150 ESC-50 clips produced 17 false notes in 10 clips in both versions. An earlier model produced an extra event on fold 3. We tightened the thresholds for speech-like proposals and strong pitches with weak attacks before the final replay.
- On 24 clean solos, matches fell from 1,524 to 1,521 and emitted notes fell from 1,695 to 1,689. All nine IDMT bends matched with one extra event.

## Reproduction

Use the [recording and speech setup](player_recall.md#reproduction) from Phase 15. The `players` test reports all 30 songs and checks that recall improves and precision holds for each guitarist and for the equally weighted song averages. It also requires more songs to gain quiet notes than lose them. [Phase 17 song counts](phase17_songs.json) store quiet references, quiet matches, predicted notes and matched onsets, in that order.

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

# Optional retraining with scikit-learn 1.9.1
node tests/review_samples.js "$MIC_DIR" "$JAMS_DIR" "$WORDS" | python tools/train_review.py
python build.py
```

To reproduce one song's baseline, run this from the repository root at `4ec2d62`, replacing the song name as needed. For the timing sensitivity check, run it in both versions with player `04` alone and the two affected songs, then subtract the resulting counts from the full totals.

```sh
node -e "require('./tests/transcription_eval').evaluate(process.argv[1],process.argv[2],['03','04','05'],['SS1-68-E'],false,['comp'],undefined,process.argv[3])" "$MIC_DIR" "$JAMS_DIR" "$QUIET_DIR"
```

Retraining reproduced `src/normalizedweights.js` byte for byte. No recordings or pickup labels ship with the app.
