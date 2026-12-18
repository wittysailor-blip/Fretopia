# Phase 11 overlapping notes and speech

Open **Guitar transcription** in the guitar Lab. The current tracker uses the same FFT, pitch and onset models as [Phase 10](guitar_notes.md). It changes how an overlapping note earns confirmation and adds a small local speech classifier. No audio leaves the device. The chord namer, tuner, lesson scoring and separate Note detector are unchanged.

## Research and design

- [Klapuri, Multiple Fundamental Frequency Estimation by Summing Harmonic Amplitudes](https://archives.ismir.net/ismir2006/paper/000125.pdf) examines how harmonics contribute to several pitch estimates. Our simpler test looks for energy outside integer frequency ratios to a candidate. A supporting peak must score above 0.55, be more than 1.5 semitones away and have a higher-to-lower frequency ratio more than 4% of that ratio away from an integer. This rules out simple octave copies. It cannot distinguish every harmonic collision.
- [Bittner et al., A Lightweight Instrument-Agnostic Model for Polyphonic Note Transcription and Multipitch Estimation](https://arxiv.org/abs/2203.09893) use pitch, note and onset evidence. Here the tracker still requires onset evidence for each new pitch. When a separate pitch is present in at least three of the four initial frames, an onset scoring 0.60 or above can enter on the fourth hit. Other candidates wait for five. For overlapping notes the minimum average pitch score drops from 0.42 to 0.30, and the usual onset floor drops from 0.35 to 0.30. A sharp rise can restart a ringing pitch with weaker frame evidence when another pitch was present at the attack or is present now.
- [Scheirer and Slaney, Construction and Evaluation of a Robust Multifeature Speech/Music Discriminator](https://www.slaney.org/malcolm/Interval/Schreirer1997%28SpeechMusicICASSP%29.pdf) combine several acoustic cues including spectral change. Our model uses eight normalized band levels below 4 kHz, spectral centroid, strongest pitch, peak-to-RMS ratio, tuning, harmonic concentration and peak density. It combines 16 feature means and 16 mean absolute changes with the occupied fraction of a 12-frame history. Missing frames break adjacency.

The new model uses 33 inputs, ReLU layers of 20 and 10 units and one sigmoid output, 901 parameters. A score above 0.90 holds a candidate for ten consecutive hits within 45 cents of its initial estimate. A dropout or excessive drift while waiting discards it. The live display, recording export and end callback exclude unconfirmed notes. Accepted notes keep their original onset time. The ten-hit decision takes about 171 ms including the centered FFT window, compared with 81 or 96 ms normally. This can suppress a short guitar note or fast bend. A sustained voice can still pass.

## Training and attribution

The new classifier uses the 54 microphone performances from players 00 to 02 described in [Phase 10](guitar_notes.md), plus words from 766 other speakers. The guitar model development player was 03. No speech from the app prompts or evaluation speakers entered training.

Use [Warden's Speech Commands](https://arxiv.org/abs/1804.03209) from the [TensorFlow Mini Speech Commands tutorial](https://www.tensorflow.org/tutorials/audio/simple_audio). The [dataset card](https://huggingface.co/datasets/google/speech_commands) lists [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The preparation script sorts the 8,000 WAV paths by SHA-256 of their archive names, then takes the first utterance per speaker ID. The first 1,000 distinct IDs supply 766 training speakers and 234 development speakers whose hexadecimal ID is divisible by four. The remaining 750 speakers supply a separate evaluation after fixing the model and thresholds. Clips are resampled to 44.1 kHz for feature extraction. No recordings ship with this change.

For training, take each eligible speech frame and every fourth eligible guitar frame. A window needs at least four usable frames and one adjacent pair. There were 55,663 examples including 28,292 speech examples. Repeated training reproduced the weights byte for byte with Node 26.13.1, NumPy 2.5.5 and scikit-learn 1.9.1.

## Results against Phase 10

The baseline is commit `6fe75ee`. The [Phase 10 scoring protocol](guitar_notes.md) matches each reference to the nearest unused onset within 50 ms and half a semitone. The offset test also requires an end within 50 ms or 20% of duration, whichever is greater. We pooled 24 solo and 24 accompaniment performances from GuitarSet players 04 and 05. The standard and additional sets were used as regression checks. These measurements do not establish performance on every microphone or player.

| GuitarSet metric | Phase 10 | Phase 11 |
| --- | ---: | ---: |
| Overlapping accompaniment onsets matched | 2,623 / 4,985 | 2,788 / 4,985 |
| Overlap recall | 52.6% | 55.9% |
| Accompaniment onset matches / events emitted | 2,794 / 3,489 | 2,958 / 3,804 |
| Accompaniment onset precision | 80.1% | 77.8% |
| Accompaniment pitch and onset F1 | 63.5% | 64.9% |
| Accompaniment F1 including end time | 36.2% | 37.4% |
| Solo pitch and onset F1 | 83.4% | 83.3% |

Overlap means another distinct pitch is annotated 50 ms after a reference note starts, while that note is still sounding. The overlap count rose by 95 on standard tracks and 70 on the additional tracks. The more sensitive rule also produced 151 more unmatched accompaniment events. On the standard tracks mixed with seeded white noise at 15 dB SNR, overlap matches rose from 1,349 to 1,437 and accompaniment onset F1 rose from 63.0% to 64.3%. Solo onset F1 fell from 84.1% to 83.6% in that mix.

| Input without guitar | Clips with notes, before and after | False note events, before and after |
| --- | ---: | ---: |
| 750 reserved speakers | 253 to 64 | 319 to 81 |
| 234 development speakers | 83 to 29 | 104 to 39 |
| 17 bundled prompts | 16 to 5 | 63 to 7 |
| 100 ESC-50 clips, folds 4 and 5 | 14 to 9 | 30 to 19 |
| 50 ESC-50 clips, fold 3 | 10 to 6 | 20 to 13 |

Both versions produced zero notes on 120 seconds of white and filtered noise and 300 one-second random bursts. All nine IDMT bends matched, with one extra event on release versus two before. Bend depth is unannotated. A hard speech rejection rule missed real bends in development, which motivated the extra confirmation time. Speech and guitar were tested separately. The speech test does not measure source separation when someone talks over a performance.

## Reproduction

Follow the [Phase 10 file setup](guitar_notes.md) for the guitar, IDMT and ESC-50 directories. Use [mini_speech_commands.zip](https://storage.googleapis.com/download.tensorflow.org/data/mini_speech_commands.zip) with two empty output directories. The test loader verifies the selected filenames. Prompt decoding requires ffmpeg.

```sh
python tools/prepare_speech.py mini_speech_commands.zip "$WORDS" "$RESERVE"
node tests/transcription_test.js "$ESC_FOLDS_4_5" --esc-regression --speech --commands "$WORDS" --reserve "$RESERVE"
node tests/transcription_test.js "$ESC_FOLD_3" --fold3
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR"
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" unseen
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR" noise
node tests/transcription_eval.js "$IDMT_WAV" "$IDMT_XML" bends
python tests/transcription_browser_test.py "$IDMT_WAV"

# Optional retraining
node tests/speech_samples.js "$MIC_DIR" "$JAMS_DIR" "$WORDS" | python tools/train_speech.py
python build.py
```

The tests compare with stored Phase 10 counts. For the old command baseline, run the same `commands` iterator with the tracker from `6fe75ee`, feed each clip to a new tracker, flush and count completed notes.
