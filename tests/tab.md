# Phase 7 neural tablature for the Lab

**Estimated tab** shows the last 12 logged strums in standard tuning, oldest first. Read the high e string at the top. A number is a fret, 0 means open and a line without a number means no note was assigned to that string. A column of question marks means the Lab logged a strum without a reliable placement. The panel appears once the log contains an estimate. Switching the diagram to another position leaves the transcript alone.

## Research and scope

- [Wiggins and Kim, TabCNN (ISMIR 2019)](https://archives.ismir.net/ismir2019/paper/000033.pdf) predict a categorical fret or silence for each string. We use that output representation and evaluate string/fret pairs separately from correct pitches. Our input is the Lab's existing pitch and spectrum evidence for one strum.
- [Cwitkowitz, Hirvonen and Klapuri, FretNet](https://arxiv.org/abs/2212.03023) associate pitch contours with their originating string and fret. Fretopia uses discrete semitone pitches and keeps different strings distinct even when they can play the same pitch. Continuous bends, vibrato, solo transcription and note durations are outside this strum-based feature.
- [Cwitkowitz, Driedger and Duan, guitar transcription with inhibition](https://arxiv.org/abs/2204.08094) address the incompatibilities that can arise when predicting strings independently. We constrain decoding to the [Phase 6 shortlist](fingering.md) of playable shapes. The network is an original small classifier trained for Fretopia.

## Model and decoding

The frozen [multipitch network](pitch.md) provides note scores and acoustic features from the same attack or stable segment used for chord naming. For each string and fret, 28 inputs describe the candidate pitch, attack and sustain, harmonics, neighboring intervals, pitch activity above and below, and string and fret location. A shared 24-unit ReLU layer and scalar output give 721 trainable parameters. For each string a softmax compares frets 0 through 20 with a fixed silence logit of zero. The six output distributions are uncalibrated.

Training uses cross-entropy on the annotated string positions with Adam for 28 epochs. The reference is the per-string note active 100 ms into the strum. Training skips windows with missing features, multiple active notes on one string or frets outside the supported range. Test windows retain these cases.

The Lab adds 0.06 times the sum of six log probabilities, floored at 0.000001 before taking logs, to each shortlisted shape's score. The weight came from rotating the validation player across 00 through 03 while fitting the string model on the other three. Earlier pitch weights stayed fixed. The final model uses all four development players. In an initial evaluation, scoring all candidates changed a previously correct pitch set. The final decoder only reorders positions that produce the same pitches, preserving coverage, notes, alternatives, chord names and grading. The reported comparisons include that design check on the evaluation data.

Everything runs locally after a confident chord decision. The model receives neither the selected target nor a library shape. It cannot identify the player's actual fingers, a capo or alternate tuning. The six lines show one suggestion per logged strum, with no rhythmic spacing.

## Reproduce

Use the microphone WAVs and JAMS from [GuitarSet v1.1.0](https://zenodo.org/records/3371780) by Xi et al. ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Extract audio_mono-mic.zip and annotation.zip and point the commands at the directories containing the files. See [strum data](strum.md) for the JIM2012 and ESC-50 splits. No recordings are bundled. We used Node 26.13.1 and NumPy 2.5.5.

```sh
# Optional retraining from the 48 development recordings
node tests/tab_samples.js "$MIC_DIR" "$JAMS_DIR" | python tools/train_tab.py
python build.py

# Use the checked-in weights for evaluation
node tests/tab_test.js
node tests/fingering_test.js "$MIC_DIR" "$JAMS_DIR" --unseen
node tests/strum_test.js "$CHORDS_DIR" "$ENV_WAV_DIR"
node tests/hybrid_test.js --speech
node tests/temporal_test.js "$CHORDS_DIR"
python tests/chord_noise_test.py
```

## Recorded results

The model trained on 1,984 windows from 12 accompaniment tracks each for players 00 through 03. Testing used 24 microphone recordings from players 04 and 05. The original six tracks per player share backing tracks with development. The other six tracks per player were excluded from both pitch and tablature training. See [track lists](tab_samples.js) and [window selection](pitch_samples.js). Both comparisons use the same strums and count silent strings in exact matches.

| GuitarSet test | Windows | Lab estimates | Exact first shape, Phase 6 | Exact first shape, Phase 7 | String/fret micro F1, Phase 6 to 7 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original tracks | 468 | 128 | 58 | 63 | 72.1% to 78.8% |
| Additional tracks | 401 | 44 | 22 | 25 | 75.4% to 85.1% |
| Combined | 869 | 172 | 80 | 88 | 72.9% to 80.3% |

The Lab showed an estimate on 19.8% of windows. On these 172 estimates, 18 first suggestions changed. The exact first-choice rate rose from 46.5% to 51.2%. String/fret matches rose from 509 to 561 out of 719 predicted and 678 reference sounding notes. The reference was among the alternatives or first choice in 94 cases in both phases. Across all 869 windows the Lab gave an exact first suggestion 88 times (10.1%).

As a separate diagnostic, taking each string's most likely output independently across all 869 windows gave 73.5% string/fret micro F1 and 253 exact matches. This diagnostic bypasses chord acceptance and playability checks. It is never used to populate the UI.

On 1,500 JIM2012 clips, 1,342 names were correct, 13 wrong and 145 withheld. The Lab displayed 891 shapes and retained the previous pitches. These files lack string labels. There were zero names or shapes on 500 generated negatives, 100 random bursts, 100 ESC-50 excerpts, 60 post-sequence noise windows and 362 overlapping speech windows. These checks measure excerpts. Live onset timing and false alarms per minute require separate evaluation.
