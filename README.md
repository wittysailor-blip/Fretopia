# Fretopia

A phone app for learning Indian music and guitar: pick an instrument, play along with songs, and get live feedback through your mic.

**Live:** https://fretopia.vercel.app. Open it on your phone and use *Add to Home Screen*. The mic works because the link is https.

## The flow

1. **Landing:** the fretopia wordmark over a guitar neck. Strum the strings; each one responds to how hard and where you strike it.
2. **Pick your instrument:** swipe through guitar, sitar, harmonium, tabla, bansuri and vocals (tanpura). Each card is playable.
3. **Instrument home:** what to play next, *Songs for you* and *Warm-ups*, with stars for each.
4. **Play-along** (Yousician-style):
   - Notes scroll toward a line, after a 4-beat count-in.
   - **Guitar:** a tab view with fret numbers on six strings.
   - **Sitar, harmonium, bansuri, vocals:** sargam rows.
   - **Tabla:** bayan and dayan lanes.
   - **Mic mode:** the player listens for the notes or chords on the chart.
   - **Tap mode:** for when there's no instrument nearby.
   - **Options:** *Wait for me* pauses until you hit the note. You can also slow it to 50% or 75%, turn on the melody guide, or tap *Hear it first*.
   - **After a song:** stars, accuracy, best streak and a note-by-note chart.

The main app (`index.html`) is the minimal design: Inter type, ink line art on off-white, strings that move a pixel or two and roll from one string to the next.

Earlier versions: `constellation.html` (glowing night-sky design) and `classic.html` (first light-theme app with lesson path, tanpura, tuner, taal loops).

## Song library

Every melody is stored once as a compact line of movable sargam (`S R G m P D N`, komal in lower case, `.` lower octave, `'` upper octave, `:2` beats). The app turns it into sargam for sitar, harmonium, bansuri and vocals, and into guitar tab in open position. Raag practice (aaroh-avaroh and alankars for 15 raags) is generated from each raag's scale. Rhymes, folk, festive, Western classical and Indian pieces are public-domain melodies.

Popular rock, pop and Bollywood songs are copyrighted. The app ships no recordings of them except three home covers played by the Fretopia team (`sounds/songs/cover-*.mp3`: Tumi Suwa Jetiya, Something, The Trip). Covers still use the songwriters' compositions, so they need licences before a public store release. Songs played from YouTube use YouTube's own player; the built-in charts for them hold chords only, never lyrics. Users can import their own MIDI files (melody is extracted, key detected, stored on the device).

## Listening

`src/listen.js` (capture, pitch and onset tracking) is written for Fretopia from published music-analysis methods.

**Provenance, pending legal review.** Some engine code was built from specification documents that describe another music app's behaviour, some of them recovered by reverse engineering: `src/engine.js` (`02_AUDIO_PROCESSING_ENGINE.md`), `src/tunerspec.js` and the resampler in `src/hear.js` (the six-string tuner reference specification), and on the `crosstalk-xt` branch `crosstalk/` plus `src/xtwork.js`, `src/xtgate.js` and `src/xtnotes.js` (the crosstalk build spec and the PlayChord noise-handling and pitch/note documents). The source comments name each document. Get legal advice before a public release on whether to keep, document or replace these parts.

- Capture: an AudioWorklet (ScriptProcessor fallback), with every 512-sample hop analysed and timestamped.
- Onsets: log-magnitude spectral flux with adaptive peak picking. A spectral-flatness gate ignores claps, taps and breath for pitched instruments.
- Pitch: YIN computed with FFT cross-correlation, refined to cents.
- Chords: semitone spectrum, local whitening, non-negative note activations against harmonic templates, chroma, and cosine match against a chord vocabulary.
- Muted strings: the activation of each string's own note in the chord shape.
- Tabla: low-band versus mid-band energy at each onset (bayan, dayan or both).
- Latency: measured from the count-in clicks.

### Guitar scoring in version 82

The guitar player shows microphone level and the last matched note or chord. In Wait for me, the target stays on the line until it is played. A pluck that arrives before the next screen refresh is checked against the time the target opened. A change between strings starts a new pitch window so that a jump or a brief wobble is less likely to be confused with speech.

On Android, a continuous sample stream without a hardware timestamp uses **Pitch only**. The player uses the sample count to associate attacks with nearby cues and checks pitch coverage without awarding timing points or displaying early/late judgements. If capture stops or samples are missing, the affected cues remain unscored.

Tabs on different strings at the same beat keep their individual fret cues and earn one score. Play all the written pitches together. The player checks distinct sounding pitches, so a unison cannot tell us which physical string you played. Single notes still use YIN first. A new pluck under a ringing string can also score when the continuous tracker and two direct peak readings agree.

In single-note exercises, when you pluck a neighbouring open string while the previous note rings, the player checks for a new pitch after subtracting a copy of the sound delayed by one period of the previous note. Two stable readings and a rise above the earlier residual are required. The tuner checks for a new fundamental and an independent overtone over two windows when the overall volume barely changes. These checks help with A to D and D to G. Muting unused strings still helps when several notes are ringing.

The player and target chord checker use the same pitch verifier. It fits 47 pitches from D2 to C6 over four overlapping frames per attack. The fit uses the first half second of available room sound to estimate noise. A second check uses spectral peaks to help distinguish a late string from a ringing harmonic. For an explicit chord shape the player needs at least two strong pitches, two thirds of its distinct pitches and every written pitch class. A strong extra pitch, even at another octave, can cause a retry. These checks can make mistakes on real guitars.

For a song that gives just a three-note chord name, the diagram suggests a shape. The player checks all three tones at the indicated pitches on two nearby readings. A quiet octave double need not cost points. For major and minor chords a second check compares the strength of the two possible thirds. The first attack still determines timing, even if the highest string arrives later in the strum.

The Lab and guitar play-along share a small [strum classifier](tests/strum.md) locally. It looks at how pitches and volume change during the strum. A rejected sound leaves the displayed chord and history alone. For accepted sounds, [two small neural networks](tests/pitch.md) estimate simultaneous notes and chord tones. The [hybrid chord scorer](tests/hybrid.md) combines these estimates with the measured chroma, the bass note and how long each pitch stays audible. When a strum is ambiguous, [temporal smoothing](tests/temporal.md) finds its most stable stretch and checks that stretch again. Each new attack starts fresh. A strum flagged as speech requires additional evidence from four to six matching notes. It still requires at least one strong pitch class at the attack and three chord tones sounding together in three consecutive readings. Octave doubles count once. Selecting a target checks its voicing. [Play-along](tests/live_guitar.md) also checks the timing, fresh attack and chart rules. It can use the estimated fingering and continuous transcription to confirm weak notes.

For a clear chord, the Lab can show an [estimated guitar voicing](tests/fingering.md) with the notes, octaves and frets from low E to high e in standard tuning. A cross means no note was assigned to that string. **Next shape** cycles through positions that play exactly the same notes. The microphone alone cannot tell which fingers you used. When the evidence is weak, a library diagram is labelled **Example shape**.

For continuous playing, open **Guitar transcription** in the guitar Lab. The [note tracker](tests/transcription.md) follows up to six overlapping pitches, displays start and end times and traces pitch movement in cents. Pause to finish ringing notes and save the last 200 ended notes and pitch curves as JSON. Audio stays on the device. The tracker works best on solo lines in a quiet room. Other pitched sounds can register as notes.

[Phase 19](tests/unseen_songs.md) checks the next 60 ms of audio to verify overlapping notes. On six GuitarSet songs excluded from training, quiet recall rose from 48.06% to 48.27% and polyphonic precision from 89.19% to 89.26%. These songs informed development checks. Across all 90 accompaniment takes the engine found 43 more quiet notes and produced 41 fewer unmatched notes.

[Phase 18](tests/song_recall.md) follows quiet attacks through a brief gap and checks each harmonic against its recent background. On 90 GuitarSet performances, quiet recall rose from 42.85% to 44.29% and precision rose from 86.58% to 87.00%. Quiet recall improved on 23 of 30 songs.

[Phase 17](tests/soft_onsets.md) checks changes at the expected frequencies of a quiet note and its harmonics. Across 90 GuitarSet performances, the lowest player recall for quiet notes rose from 28.49% to 30.30%. Precision improved for each of the three players.

[Phase 16](tests/quiet_attacks.md) measures how each harmonic changes relative to its recent level. The Lab uses that evidence and the timing of nearby attacks to recover quieter notes under ringing strings. On 90 GuitarSet performances, quiet-note recall rose from 40.58% to 41.26% and precision rose from 85.45% to 85.80%.

[Phase 15](tests/player_recall.md) checks quiet notes against the other pitches ringing at the same time. The training process balances contributions from three guitarists, and the tests compare three other players on the same 30 songs.

[Phase 14](tests/quiet_recall.md) compares the first six harmonics with their recent levels to pick up quieter plucks. A small neural network checks overlapping notes while the previous verifier handles isolated pitches.

[Phase 13](tests/quiet_notes.md) checks the harmonics of quieter strings while another pitch rings. Guitar transcription can recover more overlapping notes while keeping a stricter check on weak attacks and speech-like sounds.

[Phase 12](tests/precision.md) checks each proposed note against nearby pitches and overtones and estimates when the string was plucked. In the Lab's Guitar transcription view, the corrected time appears in both the live trace and the exported notes.

[Phase 11](tests/overlap.md) helps Guitar transcription pick out quieter notes when strings overlap. A separate on-device classifier checks for speech. When the audio sounds like speech, a note needs to hold a stable pitch for longer before it appears.

[Phase 10 measurements and training instructions](tests/guitar_notes.md) cover solo and overlapping notes in Guitar transcription. The tracker compares changes in overtones and background level and learns from separate environmental recordings. Speech and other pitched sounds can still produce false notes.

[Phase 9 measurements and training instructions](tests/recognition.md) cover two changes in the guitar Lab. Chord check can suggest a tentative major or minor chord when a string is quiet and the third is clear. Guitar transcription uses a separate model to decide whether a pitch is a new pluck.

[Neural tablature](tests/tab.md) ranks the possible string positions using a small model trained on GuitarSet microphone recordings. **Estimated tab** shows up to 12 logged strums, oldest first, with the high e string on top. A number is the fret, 0 is open and a column of question marks means there was no reliable shape for that strum. The tab stays on the device.

The Lab estimates the background at each pitch from 60–300 ms before the attack. It subtracts that estimate before normalising the result, then reduces the overtones of up to six candidate strings. This adapts [Klapuri's iterative cancellation](https://archives.ismir.net/ismir2006/paper/000125.pdf) to the existing semitone peaks. Following [Stark and Plumbley](https://adamstark.co.uk/pdf/papers/chord-recognition-ICMC-2009.pdf), the Lab penalises energy outside each chord and rejects names that leave over 35% unexplained. These thresholds are specific to Fretopia. Two fast strums less than 260 ms apart can be grouped if the strings keep ringing.

For authored chords, the default grading is `CHORD`. Set `grading` to `EXACT` to require every distinct pitch. Optional `alternatives` are additional six-slot fret arrays from low to high, with `-1` for mute and `null` for omit. The player applies the chart tuning and capo, merges identical pitch sets and leaves close ties ungraded. For example, a Cadd9 chart can allow `[[-1,3,2,0,3,3]]` alongside the usual open high E. Use `alternatives: []` to restrict a chart to its primary shape.

The player and chord checker group short energy rises and tonal flux peaks into attacks. A pluck or strum can earn one hit. Wait for me requires another attack after advancing. Timed practice grades the original attack against the nearest target, even when a quiet bass note takes longer to confirm. The default windows are ±300 ms for beginner, ±200 ms for intermediate and ±150 ms for advanced, measured in song time.

Clipping is checked on the microphone samples before filtering. A capture gap, invalid samples, overloaded input or ambiguous overlap can leave a target ungraded. Wait for me lets the player retry. An ordinary missed note still counts as a miss. Turn off the melody guide for timed scoring. Backing tracks can play during scoring. Headphones help keep the backing out of the microphone.

### Phase 3C guitar timing

A lesson worker processes microphone samples in order, including filtering, pitch, chord evidence and pending attacks. The WebView still delivers the Android samples. The player keeps committed scores and ignores replies from a previous pass or audio stream. On a gap or overflow, affected events are excluded. A restart without a count-in waits for 88 clean analysis blocks before grading resumes. The inline fallback uses the same player decision methods when workers are unavailable.

The silent count-in uses audio time. Speed changes apply from their timestamp onward. Each timed attack belongs to the nearest onset, with the earlier event winning a tie. Windows include the endpoints at 300, 200 and 150 ms for beginner, intermediate and advanced lessons. A nonnegative event tolerance in milliseconds can override the default. A passing timed attempt earns up to 75 points for pitch coverage and 25 for timing. Wait for me grades pitch coverage only. A final pending pluck can finish after the chart ends.

To build an isolated Android test app, run `./gradlew :fretopia:assembleDebug -PisolatedDebug=true` in `playchord-input-check` after building the web page. **Fretopia 3C** uses a separate app ID and the bundled page. Regular builds keep their normal update behavior.

Earlier fake-microphone results with recorded guitar notes are included below for context. They have not been remeasured on a handset for version 56.

| Test | Result |
|---|---|
| Correct notes | 98–100% |
| Notes a whole tone off | 14% |
| Wrong chords | 0% |
| 150 ms late | Scored about 70% and flagged as late |
| 40 cents flat | Measured as 37 cents flat |
| Muted G string in C | Reported as muted |
| Clean chords | No false muted-string reports |

## Code layout

The app is one HTML file with no dependencies, built from the files in `src/`:

| File | What's in it |
|---|---|
| `src/head.html` | CSS and page markup |
| `src/new.js` | Sound engine (samples, synths), mic setup, song format |
| `src/lib.js` | Song library, chord lessons, MIDI import |
| `src/practice.js` | Guitar lesson worker, audio queue and score delivery |
| `src/listen.js` | Listening engine: onsets, pitch, chords, tabla strokes, latency |
| `src/game.js` | Riyaz: XP, levels, streaks, daily goal, trophies, results animations |
| `src/min.js` | App logic: landing, instrument picker, home, player, landscape mode |
| `src/base.html`, `src/guitar.svg` | Page shell and guitar line art |

Other files:

- `index.html`: the built app. **Don't edit it by hand**; edit `src/` and rebuild.
- `build.py`: joins `src/` into `index.html`.
- `tests/mic_test.py`: plays recorded guitar into Chrome's fake mic and checks the scores.
- `sounds/guitar/`: acoustic guitar note samples.
- `fonts/`: Inter (main app); Petaluma Script and Petaluma (constellation version).
- `manifest.webmanifest`, `sw.js`, `icon-*.png`: installable and works offline.
- `version.json`: open apps check it and reload when it changes.
- `start.command`: double-click on a Mac to run locally at http://localhost:8000.

## Working on it

```
python3 build.py                 # rebuild index.html after editing src/
python3 -m http.server 8000      # then open http://localhost:8000
```

The mic needs https or localhost, so test on a laptop at localhost. Branch previews on Vercel only build for the repo owner (see below).

### Keyboard controls

The play-along screen can be tested without a touchscreen or instrument:

- **Space:** play or pause the song.
- **Escape:** close the player.
- **J** or **Enter:** tap a guitar note or chord in tap mode.
- **1–9:** play the corresponding sargam note in tap mode.
- **F** / **J:** play the bayan / dayan in tabla tap mode.

These shortcuts are available while the player is open and are useful for quick desktop checks. They do not replace microphone testing.

**Listening tests** (run after any change to `listen.js` or mic scoring in `min.js`):

```
node tests/engine_test.js         # core audio engine
node tests/guitar_voicing_test.js   # shapes, exact pitch sets and worker parity
node tests/guitar_timing_test.js     # packaged lesson worker, timing boundaries and interruptions
node tests/guitar_integrity_test.js  # attack ownership, clipping, quiet low E and retries
node tests/capture_timing_test.js    # capture clock and interruption handling
node tests/guitar_filter_test.js     # input filtering and playback routes
node tests/soft_tab_test.js       # soft single notes and octave controls; ffmpeg required
node tests/live_guitar_test.js    # named triads, missing tones and overlapping notes
node tests/chord_verdict_test.js   # chord scoring in timed, wait and checker modes; ffmpeg required
node tests/pitch_test.js           # multipitch, learned chroma and quiet string checks
node tests/transcription_test.js   # continuous notes, bends, repeated picks, overlap and random noise
node tests/transcription_eval.js "$MIC_DIR" "$JAMS_DIR"  # full GuitarSet performances
node tests/tab_test.js             # string scoring, constrained decoding and six-line tab
node tests/fingering_test.js "$MIC_DIR" "$JAMS_DIR" --unseen  # omit arguments for fixtures only
node tests/temporal_test.js "$CHORDS_DIR"  # smoothing, chord changes and overlapping recordings
node tests/hybrid_test.js --speech # hybrid decisions, noise bursts and spoken prompts (requires ffmpeg)
node tests/lab_eval.js             # Lab DSP checks and 280 seeded noise and harmonic trials
node tests/lab_eval.js "$CHORDS_DIR" test  # also evaluate 1,500 recorded guitar strums
node tests/strum_test.js "$CHORDS_DIR"  # compare strum detection and final names with 500 generated negatives
pip install playwright numpy scipy && python -m playwright install chromium   # once; ffmpeg needed too
python3 tests/chord_noise_test.py # Lab noise rejection and quiet strums through the fake mic
python3 tests/native_bridge_test.py # simulated Android capture, landscape feedback and pitch-only grading
python3 tests/mic_test.py quick   # 4 cases, about 2 minutes
python3 tests/mic_test.py         # all 10 cases
```

Each case renders the song from the guitar samples, with room echo, hiss, the count-in clicks, a distant guitar, strumming during the count-in, wrong notes or wrong chords, and checks the accuracy lands in the expected range.

For recorded chords, set `CHORDS_DIR` to the `Guitar_Only` directory from [JIM2012](https://orbi.uliege.be/handle/2268/115963). The Lab benchmark uses the first 25 takes per chord and room for `dev` and the remaining 75 for `test`. Use `all` for all 2,000 takes. It estimates each attack from the first sample above 25% of the recording's peak and evaluates naming independently of live onset and voice detection. Wrong names and unnamed strums are reported separately. Run `python3 tests/chord_check_test.py` to exercise the built page with ten recorded strums through Chromium's fake microphone.

**Releasing a change.** Bump `version.json` and `CACHE` in `sw.js` so phones pick it up; `build.py` embeds that version as `APP_V` in `index.html`. Then rebuild.

## Contributing

1. Make a branch: `git checkout -b my-change`.
2. Edit `src/`, run `python3 build.py`, test locally (and run the mic tests if you touched listening).
3. Push and open a pull request into `main`.
4. Once it's reviewed, merge with **Create a merge commit**. Every push to `main` goes live on https://fretopia.vercel.app.

The site runs on Vercel's free Hobby plan with a private repo. On that plan Vercel only deploys commits made by the repo owner, so a commit pushed straight to `main` by a collaborator is blocked. Merging a pull request with a merge commit from the owner's account makes the owner the author of the commit Vercel builds, which normally deploys. If Vercel still blocks it, the options are making the repo public (Hobby deploys anyone's commits on public repos) or moving to Vercel Pro.

## Credits

The app shows these on its **Credits & licences** screen (Home and Lab; `src/credits.js`). Keep the two in step.

- Guitar samples: University of Iowa Electronic Music Studios recordings, edited by Nicholas Brosowsky ([tonejs-instruments](https://github.com/nbrosowsky/tonejs-instruments)), CC BY 3.0
- Backing tracks (Saints, Greensleeves, Auld Lang Syne): traditional tunes arranged by Fretopia, rendered with FluidSynth and the FluidR3 GM soundfont (Frank Wen, MIT licence)
- Lesson voice: Kokoro-82M text-to-speech (Apache License 2.0), see `tools/lesson_voice.py`
- Cover recordings: Tumi Suwa Jetiya (Zubeen Garg), Something (George Harrison, The Beatles), The Trip (Still Corners), played by the Fretopia team; the songs belong to their writers and publishers
- Fonts: Inter © The Inter Project Authors, SIL Open Font License 1.1 (`fonts/OFL-Inter.txt`); Petaluma and Petaluma Script © Steinberg Media Technologies, SIL Open Font License 1.1 (`fonts/OFL-Petaluma.txt`, web pages only)
- Classic app instrument photos: Wikimedia Commons, CC BY-SA / GFDL (credits inside `classic.html`). Web only: `tools/app_files.py` (`WEB_ONLY`) keeps them, and Petaluma, out of the Android app
- Illustrations, guitar renders and lesson photos: Fretopia
- Android app: AndroidX and Kotlin standard library, Apache License 2.0
