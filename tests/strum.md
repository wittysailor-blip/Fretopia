# Phase 2 Lab strum classifier

The Lab checks whether an attack sounds like a guitar strum before naming it or testing a selected target. A rejection leaves the displayed chord, history and recent peak level alone. The player still grades notes with its existing verifier.

The browser runs one logistic regression in `src/strum.js` per candidate using existing frames. It requires no new microphone buffer, external model download or inference library. The score is a decision statistic, not a calibrated probability or an estimate of chord correctness.

## Research and design

- [Foulon, Roy and Pachet, Automatic Classification of Guitar Playing Modes](https://www.flow-machines.com/wp-content/uploads/2014/07/automaticclassification.pdf) aggregate short-frame evidence to classify guitar passages. Here we aggregate within one attack. The eight inputs are the guitar fit, peak concentration, peak and note agreement, octave overlap, frame-to-frame spectral movement, log energy fraction outside the strongest harmonic series, mean relative loudness and final relative loudness.
- [Murgul, Schimper and Heizmann, Joint Transcription of Acoustic Guitar Strumming Directions and Chords](https://arxiv.org/html/2508.07973v1) model strum events and chord labels separately and use synthetic audio alongside microphone recordings. We keep the existing chord scorer and train a small binary gate with recorded positives and generated negatives. No future audio beyond the existing Lab window is needed.
- [Reddy et al., MusicNet](https://www.isca-archive.org/interspeech_2022/reddy22_interspeech.pdf) evaluate music detection with explicit false-positive rates. We report strum acceptance separately from the final name, since an accepted non-strum may still be rejected by the pitch verifier.

## Reproduce

Set `CHORDS_DIR` to [JIM2012 Guitar_Only](https://github.com/maoz-grossman/Chord-recognition/tree/f8ef10edafe6394254ece3725aa459a16383ff41/jim2012Chords). Training and evaluation use Node to extract the same features as the browser. Only training needs Python, NumPy and scikit-learn.

```sh
python tools/train_strum.py "$CHORDS_DIR"
node tests/strum_test.js
node tests/strum_test.js "$CHORDS_DIR" "$ENV_WAV_DIR"
```

The training command prints the two constants for `src/strum.js`. Rebuild with `python build.py` after updating them. The checked-in fit used Node 26.13.1, NumPy 2.5.5 and scikit-learn 1.9.1.

Training takes the first 25 clips per chord and room, 500 recordings in total. Each of ten negative families contributes seeds 101–150. Inputs with missing features fail closed and are skipped during fitting. Five stratified folds provide out-of-fold scores. The first percentile of positive scores sets the threshold to favour recall. The final fit uses all valid development examples. The scaler is folded into the coefficients.

Evaluation uses the other 1,500 recordings and seeds 1001–1050. The optional environmental directory contains 44.1 kHz 16-bit PCM WAV files. For the PR evaluation we used the first file in [ESC-50 metadata order](https://github.com/karolpiczak/ESC-50/blob/33c8ce9eb2cf0b1c2f8bcf322eb349b6be34dbb6/meta/esc50.csv) for each class in folds 4 and 5, 100 files total. Environmental clips never enter training. No external audio is bundled.

The benchmark takes one excerpt per file starting at the first crossing of 25% of peak amplitude, with up to 300 ms of preceding context. It isolates classifier and naming decisions from live onset and voice detection. `passed` counts classifier accepts, `before` and `after` count names without and with the gate, and `correct` and `wrong` describe final names. These are per-excerpt results. Continuous false alarms per minute, device latency and unfamiliar guitar techniques require separate testing.
