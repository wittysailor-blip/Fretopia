# Phase 16 · Hearing a new attack under ringing strings

The Lab's **Guitar transcription** tool now checks whether a faint pitch has its own attack. A new pluck may add energy at just a few harmonics while another, louder string continues to ring. The tracker compares each harmonic with its own recent level and checks what else started nearby. The chord naming tool and tuner are unchanged.

## Research and implementation

- [Stowell and Plumbley, Adaptive Whitening Preprocessing Applied to Onset Detectors](https://www.music-ir.org/mirex/abstracts/2007/OD_stowell.pdf) describe adapting to spectral balance and dynamics in real time. We use a decaying reference for each of six harmonics of a candidate pitch.
- [Duxbury, Sandler and Davis, A Hybrid Approach to Musical Note Onset Detection](https://www.dafx.de/papers/DAFX02_Duxbury_Sandler_Davis_note_onset_detection.pdf) study soft and hard onsets using changes in spectral bands. We measure the start and subsequent rise of each harmonic separately.
- [Elowsson, Polyphonic Pitch Tracking with Deep Layered Learning](https://arxiv.org/abs/1804.02918) classifies tentative notes in context. We use one streaming pass over proposals. This avoids waiting for the end of a note or revisiting earlier decisions.

These are adaptations for Fretopia. The tracker retains 16 previous spectra (240 ms) and four attack frames. For each harmonic it takes the largest amplitude within one FFT bin of the target. The reference is the maximum of the current amplitude and 0.94 times the previous reference, computed over the 16 preceding frames. Three differences capture change from that reference to the last two attack frames, change from the four preceding frames to the first two attack frames, and change between the two halves of the attack. They share a scale given by the largest of the reference, the two attack means and a small floor. This adds 18 inputs without adding lookahead.

Nine more inputs describe other proposals on the detection clock. We track the most recent and strongest time-weighted proposal within 300 ms in each of four groups (same pitch, adjacent semitone, octave relatives and other pitches). We also count proposals from the last group within 75 ms, capped at five. Recording proposals before verification keeps the history independent of the classifier's verdict. Flushing the stream clears the history.

A weak peak with an independent companion in at least three of four frames can reach review earlier and with more initial pitch variation. It still needs stable spectral support. For overlapping pitches the tracker averages the frozen Phase 14 and 15 scores with a new 146-input network. The acceptance threshold is 0.46 for weak peaks and 0.55 otherwise, rising to 0.60 for uncertain attacks and 0.70 for speech scores above 0.90. Speech-like candidates still need ten stable hits. Isolated notes use the existing 94 inputs and verifier.

## Evaluation

We used the [Phase 15 split](player_recall.md) of [GuitarSet by Xi et al.](https://zenodo.org/records/3371780) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). The new model was fitted on 90 recordings from players 00–02 and 766 speech clips. Of 18,527 proposals, 12,211 matched a reference. The three players supplied 6,967, 6,339 and 4,696 proposals with equal total weight per player. Each of the 525 speech negatives received weight 2. The network uses two hidden layers of 48 and 24 units, seed 160 and 50 training passes.

Each evaluation player performed the same 30 accompaniment songs. Only microphone audio reaches the tracker. [Quiet labels](quiet_notes.md) use pickup channels for scoring. A note must be at least 6 dB below a different simultaneous pitch and still overlap it 50 ms after onset. Matches are one-to-one within 50 ms and 50 cents. Precision covers all emitted notes on these recordings. The baseline is Phase 15 at `24ebba8`.

| Player | Quiet matches, Phase 15 to 16 | Quiet recall | Precision |
| --- | ---: | ---: | ---: |
| 03 | 621 to 633 of 2,039 | 30.46% to 31.04% | 86.58% to 86.94% |
| 04 | 616 to 627 of 2,201 | 27.99% to 28.49% | 83.95% to 84.52% |
| 05 | 1,638 to 1,663 of 2,845 | 57.57% to 58.45% | 85.85% to 86.00% |
| Pooled | 2,875 to 2,923 of 7,085 | 40.58% to 41.26% | 85.45% to 85.80% |

Matches rose from 11,103 of 12,994 emitted notes to 11,185 of 13,036. That is 82 more correct matches and 40 fewer unmatched events. Recall across all 19,824 overlapping references rose from 53.61% to 54.03%. Onset F1 rose from 65.46% to 65.87%.

Model selection used 66 of these recordings. The other 24 were player 03's standard and additional tracks and players 04 and 05's reserve tracks. On these 24, quiet matches rose from 593 to 611 of 1,659 and precision rose from 85.21% to 85.47%. These are additional takes from the same evaluation players. The weakest player's recall is still below 30%. A wider range of guitars, rooms and performers would be needed to estimate generalization.

## Controls and tradeoffs

- Random noise produced zero notes in both versions over 120 seconds of white and filtered noise plus 300 one-second randomized bursts at 44.1 and 48 kHz.
- Across 1,001 speech clips the tracker produced 87 false notes in 76 clips, down from 89 in 78 clips. The 234 development words triggered 24 notes, the 750 reserved words triggered 56, and 17 app prompts triggered seven. These tests play speech separately from guitar.
- The 150 ESC-50 environmental clips triggered 18 false notes, down from 19. Both versions fired on 12 clips.
- With seeded white noise at 15 dB SNR, the standard accompaniment set gained three quiet matches (508 to 511 of 1,088) and precision rose from 87.31% to 87.54%. Total matches slipped from 1,575 to 1,574. On the clean standard subset, matches fell from 1,629 to 1,622 even as quiet matches rose from 535 to 536.
- The 24 clean solos retained 1,524 matches with one fewer emitted event. All nine IDMT bends matched with one extra event.

## Reproduction

Use the recordings, directory layout and [commands from Phase 15](player_recall.md#reproduction). Run the same evaluation at commit `24ebba8` to recompute the baseline. The `players` test requires more quiet matches and at least the previous precision for each player. Speech and environmental tests also check Phase 15 event limits.

```sh
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" players --quiet "$QUIET_DIR"
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" noise --quiet "$QUIET_DIR"
node tests/transcription_test.js "$ESC_FOLDS_4_5" --esc-regression --speech --commands "$WORDS" --reserve "$RESERVE"
node tests/transcription_test.js "$ESC_FOLD_3" --fold3

# Optional retraining with scikit-learn 1.9.1
node tests/review_samples.js "$MIC_DIR" "$JAMS_DIR" "$WORDS" | python tools/train_review.py
python build.py
```

Retraining reproduced `src/attackweights.js` byte for byte. No recordings or pickup labels ship with the app.
