# Phase 9 guitar recognition in the Lab

For these historical training commands and model weights use commit `80fcedf`. See [Phase 10](guitar_notes.md) for current instructions.

Chord check and Guitar transcription run locally. The changes leave the play-along verifier, target grading, tuner and legacy single-note path unchanged.

## Recovering quiet chord tones

[Korzeniowski and Widmer](https://arxiv.org/abs/1612.05065) learn chroma from chord labels. [Mauch and Dixon](https://www.eecs.qmul.ac.uk/~simond/pub/2010/Mauch-Dixon-TASLP-2010.pdf) combine bass and treble observations with musical context. Here the existing learned chroma, estimated bass and measured peaks must agree within a single attack. There is no key or song prior.

The original strum gate runs first. Only an attack still unnamed after temporal decoding can receive a tentative major or minor label. Recovery requires at least eight frames without a capture gap, a strum score of at least 0.90, a guitar fit of at least 0.45 and a strong fitted pitch in the chord. The bass must belong to the triad and all three learned classes must outrank every other class by at least 0.10. Two classes must have strong, stable support. When the fit falls below the usual 0.55 cutoff all three must be stable in at least 30% of the frames.

A major third can resemble an overtone of the root. The third needs at least three frames with both peak and salience support. Three consecutive non-mono frames must contain all three chord tones, with a stronger peak for the chosen third than the alternative. A recovered label cannot override a voice flag, supply an estimated fingering or award target credit. The independent target verifier still makes its own decision.

## Separating an attack from a ringing note

[Hawthorne et al.](https://arxiv.org/abs/1710.11153) separate onset and sustained activity in piano transcription. [Böck and Widmer](https://www.cp.jku.at/research/papers/Boeck_Widmer_DAFx_2013.pdf) use a local maximum filter to suppress vibrato in onset detection. We adapted these ideas to an online guitar peak tracker. The model and thresholds are specific to this project.

- The frozen Phase 8 network scores each spectral peak. For a possible pluck, take the strongest peak within 65 cents in each of five preceding frames and four frames starting at the candidate. At least three of those four must have a peak.
- The 49 inputs are 29 averaged spectral features, nine relative levels, nine pitch scores, mean absolute deviation from the candidate pitch and a level consistency measure. A 20 and 10 unit ReLU network with a sigmoid output adds 1,221 parameters. It runs on the fourth hit. Confirmation still takes five consecutive hits, about 96 ms including the centered FFT window.
- Training centers the neighborhood on each proposed peak. Streaming uses the median of the first three pitches to reduce jitter. A strong onset can tolerate more detuning, subject to mean pitch support, spectral concentration and a drift limit. After confirmation a lower threshold follows fading notes. A sharp level rise can restart the same pitch.
- Train on 36 complete [GuitarSet](https://zenodo.org/records/3371780) microphone recordings from players 00 to 02. Consider peaks scoring at least 0.15. A reference note starting within 35 ms and 55 cents marks a positive. Keep every third negative. The resulting 55,642 examples include 15,052 positives. Player 03 was used for development. Players 04 and 05 were excluded from fitting.

## Measured changes from Phase 8

Compare against commit `4835876`. The main suites were replayed during refinement, including after a more permissive trial increased environmental triggers. These are regression measurements. Results on a new microphone or in a different room can vary.

### Chords

[Strum benchmark](strum.md) with known attack locations. Correct names divided by all takes count abstentions as misses.

| JIM2012 guitar takes | Phase 8 correct | Phase 9 correct | Wrong in either version | Phase 9 withheld |
| --- | ---: | ---: | ---: | ---: |
| Quiet, 750 | 681 | 685 | 4 | 61 |
| Noisy, 750 | 661 | 671 | 9 | 70 |
| Total, 1,500 | 1,342 (89.5%) | 1,356 (90.4%) | 13 | 131 |

Of 1,369 names emitted, 1,356 were correct (99.1%). On the separate [GuitarSet chord check](hybrid.md), 278 of 468 windows had pitch sets in the vocabulary. Exact matches rose from 130 to 133 with 11 wrong in both runs. The remaining 134 eligible windows had no name. Phases 5 through 8 use the same chord naming rules.

No chord names appeared in 500 seeded negatives, 100 ESC-50 excerpts, 100 further noise bursts or 362 spoken prompt windows. One environmental excerpt passed the strum classifier and was left unnamed. Excerpt counts cannot predict false alarms per hour in the live Lab.

### Continuous notes

The [Phase 8 protocol](transcription.md) matches each reference to the closest unused event within 50 ms and half a semitone. Offset scoring also requires an end within 50 ms or 20% of duration, whichever is greater. F1 is twice the number of matches divided by reference plus emitted events. The tracker receives full audio without reference times.

| Standard tracks, 12 recordings each | References | Emitted | Onset matches | Onset F1 | Matches including end | Onset and offset F1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Solo, Phase 8 | 945 | 850 | 733 | 81.7% | 541 | 60.3% |
| Solo, Phase 9 | 945 | 834 | 737 | 82.9% | 571 | 64.2% |
| Accompaniment, Phase 8 | 2,799 | 1,882 | 1,248 | 53.3% | 634 | 27.1% |
| Accompaniment, Phase 9 | 2,799 | 1,783 | 1,340 | 58.5% | 775 | 33.8% |

After fixing the thresholds, we compared both trackers on 24 additional recordings from the same two players performing different tracks. These tracks were excluded from training and development of the onset model. To reproduce the baseline with the same evaluation code, run the unseen command in a separate checkout of this PR with only `src/transcription.js` restored from `4835876`.

| Additional tracks, 12 recordings each | References | Emitted | Onset matches | Onset F1 | Matches including end | Onset and offset F1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Solo, Phase 8 | 949 | 868 | 740 | 81.5% | 553 | 60.9% |
| Solo, Phase 9 | 949 | 860 | 746 | 82.5% | 595 | 65.8% |
| Accompaniment, Phase 8 | 2,511 | 1,840 | 1,196 | 55.0% | 593 | 27.3% |
| Accompaniment, Phase 9 | 2,511 | 1,584 | 1,208 | 59.0% | 649 | 31.7% |

Both versions emitted zero notes over 120 seconds of white and filtered noise and 300 one-second randomized bursts. On 100 full ESC-50 recordings (500 seconds), clips with notes fell from 38 to 37, note events from 148 to 120 and pitch excursions from 51 to 41. Other pitched sources can still trigger notes. The three IDMT guitar bend files yielded all nine annotated events and one additional event. The annotations do not specify bend depth.

## Reproduction

Use the [strum files and ESC-50 selection](strum.md) and [GuitarSet and IDMT instructions](transcription.md). The optional second set uses the six `unseenTracks` in [tab_samples.js](tab_samples.js), with both solo and accompaniment takes for players 04 and 05. Audio stays outside the repository.

```sh
node tests/strum_test.js "$CHORDS_DIR" "$ESC_DIR"
node tests/hybrid_test.js --speech --guitarset "$MIC_DIR" "$JAMS_DIR"
node tests/temporal_test.js "$CHORDS_DIR"
node tests/fingering_test.js "$MIC_DIR" "$JAMS_DIR" --unseen
node tests/transcription_test.js "$ESC_DIR" --esc-regression
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR"
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" unseen
node tests/transcription_eval.js "$IDMT_WAV" "$IDMT_XML" bends

# Optional retraining using the Phase 8 Python environment
node tests/onset_samples.js "$MIC_DIR" "$JAMS_DIR" | python tools/train_onset.py
python build.py
```

The speech test needs ffmpeg. The bundled weights were reproduced byte for byte in a second training run. No new runtime dependency or model fetch is needed.
