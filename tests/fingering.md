# Phase 6 guitar voicings in the Lab

A chord name can describe many different sets of pitches. Even with the octaves known, different strings can play the same note. The Lab shows the estimated notes and a suggested six-string position. **Next shape** cycles through up to two other positions with exactly those pitches. History keeps the first suggestion. Example and target diagrams come from the chord library and are labelled separately.

## Research behind the design

- [Gerhard and Zhang, Chord Recognition Using Instrument Voicing Constraints](https://archives.ismir.net/ismir2008/paper/000241.pdf) motivate checking octave-specific voicings against the physical instrument. The Lab keeps the chord name fixed and looks for a compatible voicing.
- [Barbancho et al., Automatic Transcription of Guitar Chords and Fingering From Audio](https://ieeexplore.ieee.org/abstract/document/6064873) use multipitch evidence and the difficulty of moving between fingerings. The Lab uses the evidence for one attack at a time. It has no prior for where the player's hand was on the preceding chord.
- [Wiggins and Kim, TabCNN](https://archives.ismir.net/ismir2019/paper/000033.pdf) estimate tablature directly from audio. Their treatment of string assignment motivates scoring exact positions separately from pitch recovery here.
- [Cwitkowitz et al., A Data-Driven Methodology for Considering Feasibility and Pairwise Likelihood in Deep Learning Based Guitar Tablature Transcription Systems](https://arxiv.org/abs/2204.08094) penalize incompatible note combinations during training. The Lab enforces a few physical constraints explicitly at inference.

## How the estimate works

Only a confident name after [temporal smoothing](temporal.md) is eligible. The search uses the [multipitch scores](pitch.md) from the window that produced that name. It has no access to the selected target or example diagram. No new model, audio buffer or network request is needed. The estimate cannot change the chord name, noise gate or play-along verdict.

1. Search standard E A D G B E tuning, frets 0 through 20, with at most one note per string. Require ascending pitches and all chord tones. Allow skipped strings. Count a barre as one finger across intervening higher frets. An open, lower or skipped string breaks the barre. Allow up to four finger groups and a four-fret span, excluding open strings.
2. Each chosen pitch needs a score of at least 0.40, with three or more scoring at least 0.50. Include every pitch scoring at least 0.65. If these requirements conflict, return no estimate.
3. Sum log odds for the selected pitches, capping scores at 0.999 and adding 0.25 per sounding string. Subtract 0.60 per internal skip, 0.10 per finger group, 0.04 per fret of highest position and 0.13 per fret of stretch. Keep the best shape and up to two other placements of the same ordered notes.

These are Fretopia heuristics. Pitch scores are uncalibrated. The constraints exclude some valid playing, including doubled unisons, crossed voices, omitted chord tones and wide stretches. A missing string can be silent or too quiet to detect. The diagram cannot establish actual finger identities, barre technique or the player's hand position. Capos and alternate tunings are unsupported.

## Reproduce

Use the microphone WAVs and JAMS annotations from [GuitarSet v1.1.0](https://zenodo.org/records/3371780) by Xi et al. ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). See [pitch data](pitch.md) and [strum data](strum.md) for file layout, the JIM2012 split and ESC-50 selection. External recordings stay outside the app.

```sh
node tests/fingering_test.js
node tests/fingering_test.js "$MIC_DIR" "$JAMS_DIR"
node tests/strum_test.js "$CHORDS_DIR" "$ENV_WAV_DIR"
node tests/temporal_test.js "$CHORDS_DIR"
node tests/hybrid_test.js --speech
python tests/chord_noise_test.py
```

## Results

GuitarSet uses six accompaniment tracks each for players 04 and 05, held out by player. Development players 00 through 03 played the same backing tracks. The [sample generator](pitch_samples.js) selects annotation-based windows at least 450 ms apart. Reference string numbers come from the per-string note annotations active 100 ms into the strum. The reference includes shapes the search cannot represent.

| GuitarSet measure | Result |
| --- | ---: |
| Windows with a chord name | 177 / 468 |
| Windows with an estimated shape | 128 / 468 (27.4%) |
| Exact set of pitches including octaves, given an estimate | 67 / 128 (52.3%) |
| Exact six-string placement on first suggestion | 58 / 128 (45.3%) |
| Exact placement among up to three suggestions | 67 / 128 (52.3%) |
| Micro F1 of sounding string/fret pairs on estimates | 72.1% (385 matches, 554 predicted, 514 reference) |

The first suggestion matched exactly in 58 of all 468 windows (12.4%). Use these shapes as playing suggestions. The exact match test includes the silent strings.

JIM2012 provides chord names without string labels. On 1,500 regression clips, 1,342 names were correct, 13 were wrong and 145 were withheld. Names and confidence decisions matched Phase 5. The Lab estimated 487 shapes on 750 quiet clips and 404 on 750 noisy clips. These counts measure coverage only.

No chord names or estimates appeared on 500 generated negatives, 100 additional randomized bursts, 100 ESC-50 excerpts, 60 noise windows following chord sequences or 362 overlapping speech windows. These are excerpt checks. They do not measure continuous false alarms per minute.
