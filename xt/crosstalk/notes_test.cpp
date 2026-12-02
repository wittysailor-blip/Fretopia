// Host tests for pitch and note recognition (PlayChord_Pitch_Note_Recognition_and_Noise_Handling.md worked check and more).
#include "xt_notes.h"
#include <math.h>
#include <stdio.h>
#include <string.h>
#include <vector>

using namespace xt;
xt::Front& xt_front();
xt::NoteRecognizer& xt_notes();
extern "C" { int xt_init(float, double); int xt_front_range(int, int, int); }

#define CHECK(cond, ...) do { if (cond) P++; else { F++; printf("FAIL %s:%d  ", __FILE__, __LINE__); printf(__VA_ARGS__); printf("\n"); } } while (0)
static bool eqf(float a, float b) { return memcmp(&a, &b, 4) == 0; }
static const int64_t MS = TICKS_PER_MS;

// The worked check: six processed frames 100 ms apart (so the 80 ms tonal window holds one frame), pluck at F1
static void fixture(NoteRecognizer& nr, Front& fr, float target, float floorLevel, bool pluck) {
    nr.reset();
    NoteRing& R = nr.ring; int32_t j = 26;
    for (int i = 0; i < 6; i++) {
        R.ts[i] = (int64_t)i * 100 * MS;
        R.maxSal[i] = 1.0f; R.meanSal[i] = .02f; R.micL[i] = .25f; R.micS[i] = 1.0f; R.rmsA[i] = .5f; R.rmsT[i] = 1.0f;
    }
    float* ns1 = R.ns + 1 * R.capN; float* rs1 = R.rs + 1 * R.capN; float* ns2 = R.ns + 2 * R.capN;
    ns1[j] = rs1[j] = target; ns2[j] = target;
    if (pluck) { R.nd3[1 * R.capN + j] = 1.0f; R.max3[1] = 1.0f; R.nd1[1 * R.capN + j] = 1.0f; R.maxDiff[1] = 1.0f; }
    R.cur = 5; R.started = true;
    for (int k = 0; k < fr.grid.K; k++) fr.floor.V[k] = 0.0f;
    int c = fr.grid.center[j];
    for (int k = c - 1; k <= c + 1; k++) fr.floor.V[k] = floorLevel;
}
static NoteEvent highE() {
    NoteEvent e; e.target = 64; e.s = 0; e.onset = 100 * MS; e.first = true; return e;
}

void notesTests(int& P, int& F) {
    xt_init(44100.0f, .35);
    xt_front_range(40, 64, 0);
    Front& fr = xt_front();
    NoteRecognizer& nr = xt_notes();
    CHECK(nr.ring.cap == 201, "frame history: ceil(4.6 s / hop) + 2 = 201 slots (got %d)", nr.ring.cap);
    CHECK(nr.state.minOn == 11 && nr.state.minLock == 2 && nr.state.maxBelow == 172, "stable-pitch counts 250 ms / 50 ms / 4 s in hops (%d %d %d)", nr.state.minOn, nr.state.minLock, nr.state.maxBelow);

    // ---------------------------------------------------------------- worked check
    {
        fixture(nr, fr, .35f, .10f, true);
        NoteEvent e = highE();
        TonalOut T = nr.tonal(1, 80 * MS, 26, false, 0);
        CHECK(T.frames == 1, "one included tonal frame");
        CHECK(eqf(T.level, 80.81524658203125f), "tonal level 80.81524658203125 (got %.17g)", T.level);
        CHECK(eqf(TONAL_P[0][0] * 3.5f + 199.5f, 250.214996337890625f), "transformed coefficient 250.214996337890625");
        CHECK(T.competition && T.enhRaw == 1.0f && eqf(T.noteMic, 1.4f), "competition passes, enhanced/raw 1, note/long-mic 1.4 (%.9g)", T.noteMic);
        float t1, t2; nr.punchThresholds(e, &t1, &t2);
        CHECK(eqf(t1, .443f) && eqf(t2, .5f), "first-event punch thresholds 0.443 and 0.5 (%.9g %.9g)", t1, t2);
        NoteResult r = nr.evaluate(e);
        CHECK(r.o == 1 && r.q == 1, "attack and tonal start both F1 (o=%d q=%d)", r.o, r.q);
        // the document prints .5599999904632568; double(h)*1.6 is the next double up (.55999999046325688): formula kept
        CHECK(r.noiseThr == (double).3499999940395355f * 1.6 && fabs(r.noiseThr - .5599999904632568) < 2e-16, "j=26 floor threshold double(h)*1.6 (got %.17g)", r.noiseThr);
        CHECK(eqf(r.noiseRatio, 3.5f) && r.noiseOK, "low floor: ratio 3.5 passes (%.9g)", r.noiseRatio);
        CHECK(r.accepted && r.reason == 0, "low floor: whole decision passes (reason %d)", r.reason);
        CHECK(r.onsetTs == 100 * MS, "accepted timing is the tonal start's");
        CHECK(r.candidate == 64 && r.confidence == 1.0f, "loudest note is the target, confidence 1");

        fixture(nr, fr, .35f, .70f, true);
        r = nr.evaluate(e);
        CHECK(eqf(r.noiseRatio, .5f) && !r.noiseOK && !r.accepted && r.reason == 12, "elevated floor: ratio 0.5 fails, reason 12 (reason %d)", r.reason);

        fixture(nr, fr, 0.0f, 0.0f, false);
        r = nr.evaluate(e);
        CHECK(!r.accepted && r.reason == 3, "silence: onset weakness, reason 3 (reason %d)", r.reason);
    }
    // ---------------------------------------------------------------- rival note (mechanism 9)
    {
        fixture(nr, fr, .35f, .10f, true);
        NoteRing& R = nr.ring; int32_t jr = 26 + 2;  // F#4 louder at the inspected frame (seed F1 + 1)
        R.ns[2 * R.capN + jr] = 1.0f;
        int c = fr.grid.center[jr]; fr.floor.V[c - 1] = fr.floor.V[c] = fr.floor.V[c + 1] = .1f;
        float conf = nr.confidence(64, 66, 2);
        // relative = 1/.35, both above the boost cutoff (gain 1): excess = 1.857..., C = excess*.67/.2
        float rel = 1.0f / (.35f + GATE_EPS), ex = rel / 1.0f - 1.0f, want = (ex * 0.6700000166893005f) / 0.20000004768371582f;
        CHECK(eqf(conf, want), "rival confidence %.9g (want %.9g)", conf, want);
        NoteResult r = nr.evaluate(highE());
        CHECK(r.candidate == 66 && r.confidence == 0.0f, "rival without its own attack fails validation: confidence 0 (c=%d %.9g)", r.candidate, r.confidence);
        CHECK(r.accepted, "the target is still judged on its own evidence");
        CHECK(nr.confidence(64, 66, 0) == 0.0f, "rival not 2x above its floor: confidence 0");
        CHECK(nr.noteGain[0] > 1.0f && nr.noteGain[46] == 1.0f, "integer-note boost: low notes > 1, above the cutoff 1");
    }
    // ---------------------------------------------------------------- helpers
    CHECK(FindGuitarStringToPlayNote(64) == 0 && FindGuitarStringToPlayNote(63) == 1 && FindGuitarStringToPlayNote(55) == 2 &&
          FindGuitarStringToPlayNote(52) == 3 && FindGuitarStringToPlayNote(45) == 4 && FindGuitarStringToPlayNote(44) == 5 && FindGuitarStringToPlayNote(30) == 5,
          "representative string from [64,59,55,50,45,40]");
    CHECK(eqf(GetThreshold(60, true, .5f, true, .4f), .27000001072883606f), "mono base threshold .27");
    CHECK(eqf(GetThreshold(60, true, .2f, true, .4f), .4f * 1.0499999523162842f), "target below base: neighbour x 1.05");
    CHECK(eqf(GetThreshold(60, true, .2f, false, 0), .27000001072883606f), "no neighbour ratio: base");
    {
        int32_t idx[8]; float out = -1;
        float x1[3] = {3, 1, 2}, w1[3] = {1, 1, 1};
        CHECK(WeightedMedian(x1, w1, 3, idx, &out) && out == 2.0f, "weighted median of 1,2,3 is 2");
        float x2[2] = {2, 1}, w2[2] = {1, 1};
        CHECK(WeightedMedian(x2, w2, 2, idx, &out) && out == 1.0f, "equality keeps the lower value, no averaging");
        float x3[3] = {5, 4, 6}, w3[3] = {0, 0, 0};
        CHECK(WeightedMedian(x3, w3, 3, idx, &out) && out == 4.0f, "all-zero weights: minimum");
        float x4[3] = {1, 2, 3}, w4[3] = {1, 1, 10};
        CHECK(WeightedMedian(x4, w4, 3, idx, &out) && out == 3.0f, "heavy weight wins");
        CHECK(!WeightedMedian(x4, w4, 0, idx, &out), "empty: absent");
    }
    {   // constrained tolerances
        NoteEvent e = highE(); int64_t b, a;
        e.dPrev = 200 * MS; e.dNext = 100 * MS; nr.tolerances(e, &b, &a);
        CHECK(b == 150 * MS && a == 100 * MS, "ordinary intervals: min(150, d/2+50) (%lld %lld)", (long long)b, (long long)a);
        e.rPrev = 120 * MS; nr.tolerances(e, &b, &a);
        CHECK(b == 60 * MS, "repeat interval takes priority: r/2");
        e.rPrev = 3; e.rNext = 5; nr.tolerances(e, &b, &a);
        CHECK(b == 2 && a == 2, "TimeSpan / 2 rounds ticks to even (%lld %lld)", (long long)b, (long long)a);
    }
    {   // punch thresholds
        NoteEvent e = highE(); float t1, t2;
        e.s = 5; e.target = 40; nr.punchThresholds(e, &t1, &t2);
        CHECK(eqf(t1, .243f), "low E base clamps to .243");
        e.s = 0; e.target = 64; e.first = false; e.prevSingleSameMidi = true; e.prevGap = 130 * MS;
        nr.punchThresholds(e, &t1, &t2);
        CHECK(eqf(t1, (float)(.443 * .5)) && eqf(t2, (float)(.5 * .5)), "repeat on high E 130 ms apart: L = 0.5 (%.9g)", t1);
        e.prevGap = 500 * MS; nr.punchThresholds(e, &t1, &t2);
        CHECK(eqf(t1, .443f), "repeat far apart: L = 1");
        e.target = 52; e.s = 3; nr.punchThresholds(e, &t1, &t2);
        CHECK(eqf(t2, .25f), "an open string an octave below the repeated note: L <= 0.5");
        e.first = false; e.prevSingleSameMidi = false; e.arpeggio = true; nr.punchThresholds(e, &t1, &t2);
        CHECK(eqf(t2, .25f), "arpeggio permission starts L at 0.5");
    }
    // ---------------------------------------------------------------- push: fine and note differences
    {
        nr.reset();
        int K = fr.grid.K;
        for (int k = 0; k < K; k++) { fr.salW[k] = 0; fr.bstW[k] = 0; }
        for (int j = 0; j < fr.grid.N; j++) fr.notes[j] = fr.rawNotes[j] = 0;
        fr.left = 2; fr.right = 3;
        nr.push(0, 0, 1);
        fr.salW[100] = 1.0f; fr.notes[10] = .5f;
        nr.push(1 * MS, 0, 1);
        NoteRing& R = nr.ring;
        CHECK(R.cur == 1 && R.maxDiff[1] == 1.0f && R.max3[1] == 1.0f, "a new fine peak: D1 and D3 maxima 1");
        float sum = 0; for (int i = 0; i < 6; i++) sum = sum + 1.0f;
        CHECK(eqf(R.mean3[1], sum / (float)K), "D3 mean: six bins see it with radii (2,3), over K");
        CHECK(R.nd1[1 * R.capN + 10] == .5f && R.nd3[1 * R.capN + 10] == .5f, "note one- and three-hop changes");
        nr.push(2 * MS, 0, 1);
        CHECK(R.maxDiff[2] == 0.0f && R.max3[2] == 1.0f, "held peak: D1 0, D3 still 1 (three hops back is silence)");
    }
    // ---------------------------------------------------------------- stable pitch (mechanism 12)
    {
        NoteState s; s.configure((double)nr.hopSeconds); s.reset();
        std::vector<float> S(329, 0), Fq(329), V(329, .01f);
        for (int k = 0; k < 329; k++) Fq[k] = HzOfMidi(38.0f + (float)k / 7.0f);
        S[182] = 1.0f;  // MIDI 64
        int c1 = s.update(S.data(), Fq.data(), 329, V.data(), .5f);
        int c2 = s.update(S.data(), Fq.data(), 329, V.data(), .5f);
        int c3 = s.update(S.data(), Fq.data(), 329, V.data(), .5f);
        CHECK(c1 == 1 && c2 == 2 && c3 == 3 && s.locked, "steady peak counts 1, 2, 3 and locks (%d %d %d)", c1, c2, c3);
        S[182] = 0; S[100] = 3.0f;  // a new, louder pitch
        int c4 = s.update(S.data(), Fq.data(), 329, V.data(), .5f);
        CHECK(c4 == 1, "new loud pitch restarts at 1 (%d)", c4);
        S[100] = 0;
        int c5 = s.update(S.data(), Fq.data(), 329, V.data(), .5f);
        CHECK(c5 == 0 && !s.hasN, "silence clears the counter (%d)", c5);
    }
}
