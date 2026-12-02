// Host tests for the noise-handling front end (PlayChord_Audio_Processing_and_Noise_Handling.md worked checks and more).
#include "xt_front.h"
#include <math.h>
#include <stdio.h>
#include <string.h>
#include <vector>

using namespace xt;
xt::Front& xt_front();
extern "C" { int xt_init(float, double); float* xt_buf(int); void xt_mic_spectrum(); void xt_front_process(int); int xt_front_range(int, int, int); }

#define CHECK(cond, ...) do { if (cond) P++; else { F++; printf("FAIL %s:%d  ", __FILE__, __LINE__); printf(__VA_ARGS__); printf("\n"); } } while (0)
static bool eqf(float a, float b) { return memcmp(&a, &b, 4) == 0; }

void frontTests(int& P, int& F) {
    xt_init(44100.0f, .35);
    Front& fr = xt_front();
    // ---------------------------------------------------------------- nominal geometry
    CHECK(fr.grid.m0 == 38 && fr.grid.N == 47 && fr.grid.K == 329, "nominal range MIDI 38..84, 329 fine bins (m0=%d N=%d K=%d)", fr.grid.m0, fr.grid.N, fr.grid.K);
    CHECK(fr.erb.lo[0] == 7 && fr.spec->lo0 == 7, "first ERB band starts at bin 7 (clears 0..5)");
    bool asc = true; for (int j = 1; j < 56; j++) asc &= fr.erb.center[j] >= fr.erb.center[j - 1] && fr.erb.center[j] <= 1135;
    CHECK(asc, "ERB centres ascending inside the 1,136 retained bins");
    CHECK(fr.grid.center[0] == 1 && fr.grid.center[1] == 7 && fr.grid.center[46] == 322, "note centres: forced first advance gives 1 for the lowest note, then 7j (got %d %d %d)", fr.grid.center[0], fr.grid.center[1], fr.grid.center[46]);
    CHECK(eqf(fr.grid.cutoff, 182.39999389648438f), "boost cutoff %.17g", fr.grid.cutoff);
    CHECK(fr.grid.divisor == 3.0f && fr.grid.bias == 52.0f, "92.9 ms frame: bias 52, divisor 3");
    {   // range from the chart: a pitch above 83 raises the top
        Front& f2 = fr;
        f2.setRange(40, 64, 88);
        CHECK(f2.grid.m0 == 38 && f2.grid.N == 52, "highest chart pitch 88 extends the range to 89 (N=%d)", f2.grid.N);
        CHECK(f2.floor.K == 7 * 52, "a changed length re-creates the floor state");
        f2.setRange(40, 64, 0);
        CHECK(f2.grid.N == 47 && f2.floor.K == 329, "back to 38..84");
    }
    // ---------------------------------------------------------------- §10 / §9 first noise update
    {
        NoiseFloor& nf = fr.floor;
        nf.resize(0); nf.resize(329);
        std::vector<float> S(329, 0.0f);
        S[200] = 1.0f; S[10] = .25f;
        float aBefore = nf.a;
        nf.update(S.data(), -1);
        CHECK(aBefore == 0.0f && eqf(nf.U[10], .25f), "first update: eligible bin takes its salience 0.25 (a=0)");
        CHECK(nf.U[200] == 0.0f && nf.U[193] == 0.0f && nf.U[207] == 0.0f && nf.eligible[192] == 1, "protected bins (peak +-7) stay zero");
        CHECK(nf.eligible[200 - 84] == 0 && nf.eligible[200 + 84] == 0 && nf.eligible[200 - 133] == 0, "harmonic offsets +-12, -19 semitones are protected");
        CHECK(eqf(nf.V[10], .25f / 31.0f), "published floor averages U[1..31] for bin 10 (%.9g)", nf.V[10]);
        CHECK(fabsf(nf.a - 0.09967862f) < 1e-7f, "next leak coefficient about 0.09967862 (%.9g)", nf.a);
        nf.resize(0); nf.resize(329);
    }
    // ---------------------------------------------------------------- §12 levels: first hop leaks are 0.5
    {
        LevelMonitor lm; lm.reset(); lm.dt = (float)1024 / 44100.0f;
        std::vector<float> x(1024, .5f);
        lm.hop(x.data(), 1024);
        CHECK(eqf(lm.shortMean, .125f) && eqf(lm.longMean, .125f), "first hop: both leaks 0.5 (short %.9g)", lm.shortMean);
        CHECK(eqf(lm.micShort, (float)pow(.125, .1667)) || fabsf(lm.micShort - (float)pow(.125, .1667)) < 1e-7f, "MicStdCubeRoot uses 0.1667");
    }
    // ---------------------------------------------------------------- §1 capture ring overflow
    {
        std::vector<unsigned char> mem(1 << 12); Arena ar; ar.base = mem.data(); ar.cap = mem.size();
        CaptureRing rg; rg.init(ar, 8);
        float six[6] = {1, 2, 3, 4, 5, 6}, five[5] = {7, 8, 9, 10, 11};
        rg.write(six, 6, 100);
        int acc = rg.write(five, 5, 200);
        CHECK(acc == 2 && rg.U == 8 && rg.latestWrite == 200 && rg.data[6] == 7 && rg.data[7] == 8, "overflow: accept 2, drop 3, timestamp published");
        int acc2 = rg.write(five, 5, 300);
        CHECK(acc2 == 0 && rg.latestWrite == 300, "a write into a full ring still advances the timestamp");
        CHECK(rg.readable(5) == 5 && rg.readable(-1) == -1, "read spans");
        rg.commit(5);
        CHECK(rg.U == 3 && rg.r == 5 && rg.readable(10) == 3, "commit subtracts and wraps the read index");
        CHECK(feederChunkEndTicks(10000000, 2048, 1024, 44100.0) == 10000000 - (int64_t)((1024.0 * (1.0 / 44100.0)) * 1e7), "feeder chunk end");
    }
    // ---------------------------------------------------------------- §2 clock
    {
        CHECK(nativeNs(123456789, 10000000) == 100LL * 123456789, "10 MHz counter -> 100 x count");
        CHECK(nativeNs(48000000, 24000000) == 2000000000LL && nativeNs(24000001, 24000000) == 1000000041LL, "24 MHz counter");
        SampleClock sc; sc.init(0);
        CHECK(sc.estimate(1024, 50000000) == 50000000, "first observation returns the native time");
        int64_t r2 = sc.estimate(2048, 50000000 + 23219954);
        CHECK(r2 > 50000000 && r2 < 50000000 + 2 * 23219954, "second observation is near the sample-clock time (%lld)", (long long)r2);
        CHECK(sc.estimate(100, 80000000) == 80000000 && sc.Kobs == 1, "a count going backwards resets");
        CHECK(sc.estimate(200, 80000000 + 1000000001LL) == 80000000 + 1000000001LL, "a gap over one second resets");
    }
    // ---------------------------------------------------------------- full frame: a G3 tone peaks on MIDI 55; raw pass leaves the floor alone
    {
        xt_init(44100.0f, .35);
        Front& f = xt_front();
        float* fr0 = xt_buf(0);
        for (int i = 0; i < 4096; i++) { double t = i / 44100.0; fr0[i] = (float)(.3 * sin(2 * M_PI * 196.0 * t) + .15 * sin(2 * M_PI * 392.0 * t) + .08 * sin(2 * M_PI * 588.0 * t)); }
        xt_mic_spectrum();
        float A0[1136]; memcpy(A0, xt_buf(1), sizeof A0);
        xt_front_process(0);
        int arg = 0; for (int j = 1; j < f.grid.N; j++) if (f.notes[j] > f.notes[arg]) arg = j;
        CHECK(f.grid.m0 + arg == 55, "G3 tone: strongest note MIDI %d", f.grid.m0 + arg);
        CHECK(memcmp(A0, xt_buf(1), sizeof A0) == 0, "front end does not modify A");
        bool same = true; for (int j = 0; j < f.grid.N; j++) same &= eqf(f.notes[j], f.rawNotes[j]);
        CHECK(same, "with no cancellation the working and raw passes agree");
        CHECK(f.lev.micShort > 0 && f.lev.follower > 0 && f.lev.follower == f.lev.maxSal, "levels and the salience follower update");
        // a frame whose working spectrum is silent (all cancelled) teaches the floor nothing, whatever the raw pass sees
        xt_init(44100.0f, .35);
        Front& g = xt_front();
        for (int i = 0; i < 4096; i++) fr0[i] = (float)(.3 * sin(2 * M_PI * 196.0 * i / 44100.0));
        xt_mic_spectrum();
        for (int b = 0; b < 1136; b++) xt_buf(3)[b] = 0.0f;  // W = 0
        xt_front_process(1);
        float vmax = 0; for (int k = 0; k < g.grid.K; k++) vmax = fmaxf(vmax, g.floor.V[k]);
        float rmax = 0; for (int j = 0; j < g.grid.N; j++) rmax = fmaxf(rmax, g.rawNotes[j]);
        CHECK(vmax == 0.0f && rmax > 0.0f, "the floor learns from the working pass only (floor max %.3g, raw note max %.3g)", vmax, rmax);
        xt_init(44100.0f, .35);
    }
}
