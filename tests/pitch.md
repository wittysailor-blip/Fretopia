# Phase 3 Lab chord naming

The Lab runs two small neural networks on the device after the [strum gate](strum.md) and initial acoustic checks. They use the same 35-450 ms window as the rest of the checker. The browser loads 1,234 parameters with the page, with no extra microphone buffer, network call or inference library. No audio files are bundled with the weights.

## Research and implementation

- [Bittner et al., A Lightweight Instrument-Agnostic Model for Polyphonic Note Transcription and Multipitch Estimation](https://arxiv.org/abs/2203.09893) use harmonic stacking and predict multiple simultaneous pitches. Here a shared 28-input network scores each MIDI note from 38 through 84. It sees the existing guitar fit, early and sustained spectral peaks, activity, register, neighboring semitones, and potential fundamentals and partials at fixed semitone offsets.
- [Korzeniowski and Widmer, The Deep Chroma Extractor](https://archives.ismir.net/ismir2016/paper/000178.pdf) train pitch-class membership from chord labels. We combine this supervision with octave-folded note annotations. A 29-input network shares weights across all 12 pitch classes. It uses the two strongest note scores in each class, their total across octaves, the measured chroma, salience, peaks and fit, plus relative intervals to the other classes.
- [Cwitkowitz, Hirvonen and Klapuri, FretNet](https://arxiv.org/abs/2212.03023) predict continuous pitch contours for individual strings. The Lab only needs discrete pitches per strum. String assignment, bends and continuous transcription are outside this model's scope.

These are original small networks trained for Fretopia. Both use 16 and 8 hidden ReLU units followed by one sigmoid, optimized with binary cross-entropy. Their scores are uncalibrated. The trainer rounds weights to six decimals and runs the exported first stage through the browser feature code before fitting the second stage.

Naming averages the measured and learned cosine similarities, then applies the existing residual and complexity penalties. The raw similarity cutoff still applies. A candidate can pass the relative power checks for a soft string if **every** tone has positive cleaned power and a learned score of at least 0.65. It still needs a strong attack class and three simultaneous tones in three consecutive readings. Missing inputs or fewer than six views use the previous scorer. The target verdict and play-along logic are unchanged.

## Reproduce

Use the microphone WAVs and annotations from [GuitarSet v1.1.0](https://zenodo.org/records/3371780) by Qingyang Xi, Rachel Bittner, Johan Pauwels, Xuzhou Ye and Juan Bello, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Extract `audio_mono-mic.zip` and `annotation.zip` into the directories below. See [the strum benchmark](strum.md) for JIM2012 and the optional ESC-50 subset. Training used Node 26.13.1, NumPy 2.5.5 and scikit-learn 1.9.1.

```sh
node tests/pitch_samples.js "$MIC_DIR" "$JAMS_DIR" "$CHORDS_DIR" > pitch.jsonl
python tools/train_pitch.py < pitch.jsonl
python build.py
node tests/pitch_test.js
node tests/pitch_test.js "$MIC_DIR" "$JAMS_DIR"
node tests/strum_test.js "$CHORDS_DIR" "$ENV_WAV_DIR"
python tests/chord_noise_test.py
CHORDS_DIR="$CHORDS_DIR" python tests/chord_check_test.py
```

The first two commands retrain and replace `src/pitchweights.js`. Skip both to evaluate the checked-in model. Keep the intermediate JSON lines file outside version control.

GuitarSet uses six accompaniment tracks per player, listed in `pitch_samples.js`. Start windows at annotated note onsets at least 450 ms apart. Require two newly attacked pitches still sounding 100 ms in. Round all active notes at that instant to MIDI, deduplicate, and fold by octave for chroma. Players 00-03 supply 953 usable training windows. The chroma model also uses the 500 JIM2012 development takes. Those takes have chord labels only and never supply MIDI targets.

## Evaluation

Players 04 and 05 supply 468 windows from 12 separate performances of the same six backing tracks. Scores below use a 0.5 cutoff and micro-averaging across windows before strum gating or chord matching. Missing estimates count as misses.

| GuitarSet task | Precision | Recall | F1 |
| --- | ---: | ---: | ---: |
| Exact MIDI notes | 87.60% | 88.33% | 87.96% |
| Pitch classes | 95.39% | 91.06% | 93.17% |

The same gate and attacks were used for both JIM2012 runs. The Phase 2 columns disable learned scoring and the soft-string exception. The 1,500 test takes cover ten major and minor chords. These are held-out takes, with guitars and chord types shared across splits.

| Recordings | Phase 2 correct / wrong / unnamed | Phase 3 correct / wrong / unnamed |
| --- | ---: | ---: |
| Quiet room | 631 / 9 / 110 | 675 / 4 / 71 |
| Noisy room | 608 / 8 / 134 | 649 / 9 / 92 |
| Total | 1,239 / 17 / 244 | 1,324 / 13 / 163 |

The noisy room gained 41 correct names and one wrong name. No names were emitted on 500 seeded negatives across ten families or 100 ESC-50 excerpts. One environmental excerpt passed the strum gate. These tests use known attack positions and cannot measure continuous false alarms per minute. The separate Chromium fake microphone tests exercise live onset handling, model invocation and target scoring. Unseen devices, different playing styles and extended chords need broader evaluation.
