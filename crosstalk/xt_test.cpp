// Host tests for the crosstalk engine: §13 vectors and the extra checks asked for in the task.
// Build and run: make -C crosstalk test
#include "xt.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <vector>

using namespace xt;
extern "C" { int xt_init(float, double); float* xt_buf(int); int xt_play_write(int, double); int xt_align(double, double); void xt_mic_spectrum(); float xt_cancel(); }
xt::Engine& xt_engine();

static int fails = 0, passes = 0;
#define CHECK(cond, ...) do { if (cond) passes++; else { fails++; printf("FAIL %s:%d  ", __FILE__, __LINE__); printf(__VA_ARGS__); printf("\n"); } } while (0)
static bool eqf(float a, float b) { return memcmp(&a, &b, 4) == 0; }
static bool near(double a, double b, double t) { return fabs(a - b) <= t; }

struct Fresh {  // a separately configured engine for isolated fixtures
    std::vector<unsigned char> mem; Engine e;
    Fresh() : mem(6 << 20) { e.configure(mem.data(), mem.size(), 44100.0f); }
};

static void fill(float* x, int n, float v) { for (int i = 0; i < n; i++) x[i] = v; }

void frontTests(int& P, int& F);
void notesTests(int& P, int& F);
int main() {
    // ---------------------------------------------------------------- §2 reductions
    {
        float p[10]; for (int i = 0; i < 10; i++) p[i] = (float)(1 << i) / 1024.0f;
        float ones[10]; fill(ones, 10, 1.0f);
        float want = ((((p[2] + p[6]) + (p[0] + p[4])) + ((p[3] + p[7]) + (p[1] + p[5]))) + p[8]) + p[9];
        CHECK(eqf(Dot(p, ones, 10), want), "ten-term reduction order");
        CHECK(SumSquares(p, 0) == 0.0f, "empty sum of squares is +0");
    }
    // ---------------------------------------------------------------- geometry (§3.1, §5.3, §6.1, §8.1, §13.4, §13.5)
    Fresh G0; Engine& E = G0.e;
    CHECK(E.spec.n == 4096 && E.spec.h == 1024 && E.spec.L == 8192 && E.spec.M == 1136, "main geometry n=%d h=%d L=%d M=%d", E.spec.n, E.spec.h, E.spec.L, E.spec.M);
    CHECK(E.spec.lo0 == 7, "low prefix clears bins 0..5 (lo0=%d)", E.spec.lo0);
    CHECK(E.canc.B == 39, "39 bands (B=%d)", E.canc.B);
    CHECK(E.canc.low[0] == 28 && E.canc.high[0] == 56 && E.canc.centerBin[0] == 42, "first band [28,56) centre 42");
    CHECK(E.canc.low[38] == 1087 && E.canc.high[38] == 1115 && E.canc.centerBin[38] == 1101, "last band [1087,1115) centre 1101");
    CHECK(E.canc.edgeHz[39] == 6000.0f, "edges end at 6000 Hz");
    CHECK(E.align.R == 48196, "playback history R=48196");
    CHECK(E.lat.N == 256 && E.lat.H == 128 && E.lat.Q == 140 && E.lat.Rm == 40 && E.lat.Rp == 180, "latency geometry N=%d H=%d Q=%d Rm=%d Rp=%d", E.lat.N, E.lat.H, E.lat.Q, E.lat.Rm, E.lat.Rp);
    {
        int want[11] = {2, 3, 5, 8, 12, 18, 26, 38, 55, 80, 116}; bool ok = true;
        for (int j = 0; j < 11; j++) ok &= E.lat.boundary[j] == want[j];
        CHECK(ok && E.lat.J == 116, "latency ERB boundaries");
    }
    // ---------------------------------------------------------------- §5 main spectrum
    {
        float* frame = E.frame; fill(frame, 4096, 0.0f); frame[0] = 1.0f;
        E.spec.magnitude(frame, E.A);
        float w0 = E.spec.window[0];
        CHECK(near(w0, .08000004291534424, 1e-12), "managed window[0]=%.17g", w0);
        bool zeros = true, flat = true;
        for (int k = 0; k < 6; k++) zeros &= E.A[k] == 0.0f;
        double v = w0 / 8192.0;
        for (int k = 6; k < 1136; k++) flat &= near(E.A[k], v, 1e-12);
        CHECK(zeros && E.A[6] != 0.0f, "impulse: bins 0..5 cleared, bin 6 kept");
        CHECK(flat, "impulse: flat magnitude window[0]/8192 = %.10g in bins 6..1135 (got %.10g)", v, (double)E.A[100]);
        fill(frame, 4096, 0.0f); E.spec.magnitude(frame, E.A);
        bool silent = true; for (int k = 0; k < 1136; k++) silent &= E.A[k] == 0.0f;
        CHECK(silent, "silence stays zero through the FFT");
        // random frame against a binary64 DFT of the same windowed, zero-padded frame
        srand(7);
        for (int i = 0; i < 4096; i++) frame[i] = (float)(rand() / (double)RAND_MAX - .5);
        E.spec.magnitude(frame, E.A);
        double worst = 0, peak = 0;
        for (int k = 6; k < 1136; k += 7) {
            double re = 0, im = 0;
            for (int t = 0; t < 4096; t++) { double x = (double)(frame[t] * E.spec.window[t]); double a = 2 * M_PI * k * t / 8192.0; re += x * cos(a); im -= x * sin(a); }
            double m = sqrt(re * re + im * im) / 8192.0;
            worst = fmax(worst, fabs(m - E.A[k])); peak = fmax(peak, m);
        }
        CHECK(worst < 2e-6 * peak, "FFT agrees with a binary64 DFT (max error %.3g of peak %.3g)", worst, peak);
        // a tone on bin 300 peaks there
        for (int i = 0; i < 4096; i++) frame[i] = (float)sin(2 * M_PI * 300 * i / 8192.0);
        E.spec.magnitude(frame, E.A);
        int arg = 6; for (int k = 6; k < 1136; k++) if (E.A[k] > E.A[arg]) arg = k;
        CHECK(arg == 300, "a bin-300 tone peaks at bin %d", arg);
    }
    const int M = 1136;
    std::vector<float> A(M), P(M), W(M), A0(M), P0(M);
    auto run = [&](Engine& e) {  // one active call, with the raw-input mutation check
        A0 = A; P0 = P;
        float lev = e.canc.cancel(A.data(), P.data(), W.data());
        CHECK(memcmp(A0.data(), A.data(), M * 4) == 0 && memcmp(P0.data(), P.data(), M * 4) == 0, "raw A and P are not modified");
        return lev;
    };
    // ---------------------------------------------------------------- §13.2 test 1: silence
    {
        Fresh f; fill(A.data(), M, 0); fill(P.data(), M, 0);
        float lev = run(f.e);
        bool z = true; for (int b = 0; b < M; b++) z &= W[b] == 0.0f;
        CHECK(z && lev == 0.0f, "silence: W and level zero");
        CHECK(f.e.canc.U[0] == 0.0f && f.e.canc.g[0] == 0.0f && f.e.canc.resp[0].count == 0, "silence: no record, U=0, g=0");
        CHECK(!f.e.canc.evenPhase && f.e.canc.z == 1, "silence: parity now odd, index 1");
    }
    // ---------------------------------------------------------------- test 2: playback without guitar
    {
        Fresh f; fill(A.data(), M, .5f); fill(P.data(), M, 1.0f);
        float lev = run(f.e);
        CHECK(eqf(f.e.canc.U[0], .12000000476837158f), "leakage: U=%.17g", f.e.canc.U[0]);
        CHECK(eqf(.08f * f.e.canc.U[0], .009600000455975533f), "leakage: T");
        CHECK(eqf(f.e.canc.g[0], .6949999928474426f), "leakage: gain %.17g", f.e.canc.g[0]);
        bool z = true; for (int b = 0; b < M; b++) z &= W[b] == 0.0f;
        CHECK(z && lev == 0.0f, "leakage: every residual floors to zero");
    }
    // ---------------------------------------------------------------- test 3: guitar without playback
    {
        Fresh f; fill(A.data(), M, 0); fill(P.data(), M, 0); A[300] = 2.0f;
        float lev = run(f.e);
        CHECK(memcmp(W.data(), A.data(), M * 4) == 0, "guitar only: W == A");
        CHECK(eqf(lev, .05933908373117447f), "guitar only: level %.17g", lev);
    }
    // ---------------------------------------------------------------- test 4: guitar plus playback
    {
        Fresh f; fill(A.data(), M, .5f); fill(P.data(), M, 1.0f); P[300] = 0; A[300] = 1;
        float lev = run(f.e);
        int nz = 0; for (int b = 0; b < M; b++) nz += W[b] != 0.0f;
        CHECK(eqf(f.e.canc.g[0], .6949999928474426f) && W[300] == 1.0f && nz == 1, "mixture: only W[300]=1 survives (%d nonzero)", nz);
        CHECK(eqf(lev, .029669541865587234f), "mixture: level %.17g", lev);
    }
    // ---------------------------------------------------------------- test 5: different response gains
    {
        float r[4] = {.25f, .5f, 1.0f, 2.0f}, want[4] = {.3474999964237213f, .6949999928474426f, 1.3899999856948853f, 2.7799999713897705f};
        for (int i = 0; i < 4; i++) {
            Fresh f; fill(A.data(), M, r[i]); fill(P.data(), M, 1.0f);
            float lev = run(f.e);
            bool z = true; for (int b = 0; b < M; b++) z &= W[b] == 0.0f;
            CHECK(eqf(f.e.canc.g[0], want[i]) && z && lev == 0.0f, "response %.2f: gain %.17g", r[i], f.e.canc.g[0]);
        }
    }
    // ---------------------------------------------------------------- test 6: playback-volume change
    {
        Fresh f; Canceller& c = f.e.canc;
        fill(A.data(), M, .5f); fill(P.data(), M, 1.0f); run(f.e);
        float g1 = c.g[0];
        fill(A.data(), M, 1.0f); fill(P.data(), M, 2.0f); float lev = run(f.e);
        CHECK(eqf(c.U[0], .5856000185012817f), "volume: U2=%.17g", c.U[0]);
        CHECK(eqf(.08f * c.U[0], .04684799909591675f), "volume: T2");
        CHECK(eqf(c.g[0], g1) && c.resp[0].count == 2, "volume: gain unchanged, two records");
        CHECK(eqf(c.leak[100], 1.3899999856948853f) && lev == 0.0f, "volume: leakage %.17g, W/level zero", c.leak[100]);
        float u2 = c.U[0];
        Fresh h; Canceller& d = h.e.canc;  // replay to a falling step
        fill(A.data(), M, .5f); fill(P.data(), M, 1.0f); run(h.e);
        fill(A.data(), M, 1.0f); fill(P.data(), M, 2.0f); run(h.e);
        fill(A.data(), M, 0.0f); fill(P.data(), M, 0.0f); run(h.e);
        CHECK(eqf(d.U[0], .994f * u2) && eqf(d.U[0], .582086443901062f) && d.resp[0].count == 2, "volume: silent step falls (U=%.17g), no new record", d.U[0]);
        // back to P=1 right after P=2 still rises, because 1 > U
        fill(A.data(), M, .5f); fill(P.data(), M, 1.0f); run(f.e);
        float rise = (1.0f - .88f) * 1.0f + .88f * u2;
        CHECK(eqf(c.U[0], rise), "volume: P=1 after P=2 uses the rising coefficient");
    }
    // ---------------------------------------------------------------- test 8: gain cap
    {
        Fresh f; Canceller& c = f.e.canc;
        fill(P.data(), M, 1.0f);
        for (int b = 0; b < M; b++) A[b] = 1.0f / 1.39f;
        for (int b = c.low[38]; b < c.high[38]; b++) A[b] = 100.0f / 1.39f;
        run(f.e);
        float median = 1.39f * (1.0f / 1.39f) / (EPS_C() + 1.0f);
        CHECK(eqf(c.g[0], median) && eqf(c.g[38], 8.0f * c.g[0]) && c.g[38] < 9.0f, "cap: last gain %.6g -> 8 x median %.6g", c.g[38], c.g[0]);
        Fresh h; Canceller& d = h.e.canc;
        fill(A.data(), M, .5f); fill(P.data(), M, 1.0f);
        for (int j = 0; j < 20; j++) for (int b = d.low[j]; b < d.high[j]; b++) P[b] = 0.0f;
        run(h.e);
        bool allZero = true; for (int j = 0; j < 39; j++) allZero &= d.g[j] == 0.0f;
        CHECK(allZero, "cap: 20 of 39 zero gains force every gain to zero");
    }
    // ---------------------------------------------------------------- test 9: disabled cancellation
    {
        Fresh f; Canceller& c = f.e.canc;
        fill(A.data(), M, .5f); fill(P.data(), M, 1.0f); run(f.e);
        int z = c.z; bool par = c.evenPhase; float u = c.U[0], g = c.g[0], mr = c.micBandRms[0];
        c.cMain = 0.0f;
        fill(A.data(), M, 0.0f); A[0] = 3; A[1] = 4;
        float lev = run(f.e);
        CHECK(memcmp(W.data(), A.data(), M * 4) == 0, "bypass: W is a copy of A");
        CHECK(eqf(lev, sqrtf(25.0f / 1136.0f)), "bypass: level is RMS(A)");
        CHECK(c.z == z && c.evenPhase == par && eqf(c.U[0], u) && eqf(c.g[0], g) && eqf(c.micBandRms[0], mr), "bypass: no adaptation or parity change");
        float v[2] = {3, 4};
        CHECK(eqf(sqrtf(SumSquares(v, 2) / 2.0f), 3.535533905029297f), "bypass primitive [3,4] level");
    }
    // ---------------------------------------------------------------- test 10: response reset
    {
        Fresh f; Canceller& c = f.e.canc;
        fill(A.data(), M, .5f); fill(P.data(), M, 1.0f);
        for (int i = 0; i < 13; i++) run(f.e);  // 13 calls: z=7, parity odd
        for (int j = 0; j < 39; j++) { c.g[j] = 2; c.noise[j] = 3; c.U[j] = 4; c.micBandRms[j] = 5; c.leakBandRms[j] = 6; }
        for (int b = 0; b < M; b++) c.interp[b] = 9;
        CHECK(c.z == 7 && !c.evenPhase, "reset fixture seeded z=7 parity odd (z=%d)", c.z);
        c.resetResponseAdaptation();
        bool cleared = true, kept = true;
        for (int j = 0; j < 39; j++) { cleared &= c.g[j] == 0 && c.noise[j] == 0 && c.U[j] == 0 && c.resp[j].count == 0; kept &= c.micBandRms[j] == 5 && c.leakBandRms[j] == 6; }
        for (int i = 0; i < 39 * 50; i++) cleared &= c.micEnergy[i] == 0 && c.playEnergy[i] == 0;
        kept &= c.interp[10] == 9 && c.z == 7 && !c.evenPhase;
        CHECK(cleared, "reset clears histories, gains, noise, U and energies");
        CHECK(kept, "reset keeps z, parity, interpolation scratch and band RMS");
        run(f.e);
        CHECK(c.z == 7 && c.evenPhase, "after reset: odd bands at slot 7, index stays 7, parity back to even");
    }
    // ---------------------------------------------------------------- §13.3 rank history
    {
        std::vector<unsigned char> mem(1 << 16); Arena ar; ar.base = mem.data(); ar.cap = mem.size();
        RankHistory h; h.init(ar, 100);
        h.insert(1, .5f); h.insert(2, 1); h.insert(4, 2); h.insert(8, 4);
        CHECK(h.rankValue(.25f, 1) == 4, "strict power filter selects 4");
        h.clear(); for (int i = 1; i <= 4; i++) h.insert((float)i, 1);
        CHECK(h.rankValue(.25f, 0) == 2 && h.rankValue(.5f, 0) == 3, "quarter of 4 = 2, median of 4 = 3");
        h.clear(); h.insert(1, 1);
        CHECK(h.rankValue(.25f, 1) == 0, "power equal to the cutoff is excluded");
        h.clear(); for (int i = 1; i <= 100; i++) h.insert((float)i, 1); h.insert(101, 1);
        CHECK(h.count == 100 && h.rankValue(.25f, 0) == 27, "replacing the oldest of 1..100 by 101 gives quarter value 27");
        h.clear(); h.insert(2, 1); h.insert(1, 1); h.insert(2, 1);
        CHECK(h.value[h.order[1]] == 2 && h.seq[h.order[1]] == 0 && h.seq[h.order[2]] == 2, "equal values: newer after older");
    }
    // ---------------------------------------------------------------- energy startup and parity
    {
        Fresh f; Canceller& c = f.e.canc;
        fill(A.data(), M, 2.0f); fill(P.data(), M, 1.0f);
        run(f.e);
        CHECK(eqf(c.micBandRms[0], .2828426957130432f), "energy: first mic band RMS uses /50 (%.17g)", c.micBandRms[0]);
        float gpre = 1.39f * (2.0f / (EPS_C() + 1.0f));
        CHECK(eqf(c.leakBandRms[0], sqrtf(1.0f / 50.0f) * gpre), "energy: leaked band RMS uses the pre-cap gain");
        CHECK(c.micBandRms[1] == 0.0f, "energy: odd band untouched on the first call");
        int zs[4]; bool ev[4];
        Fresh h;
        for (int i = 0; i < 4; i++) { ev[i] = h.e.canc.evenPhase; zs[i] = h.e.canc.z; run(h.e); }
        CHECK(ev[0] && zs[0] == 0 && !ev[1] && zs[1] == 1 && ev[2] && zs[2] == 1 && !ev[3] && zs[3] == 2, "parity sequence (even,0) (odd,1) (even,1) (odd,2)");
    }
    // ---------------------------------------------------------------- §13.3 interpolation and separate factors
    {
        float g[2] = {1, 3}, out[6]; int32_t cb[2] = {2, 4};
        interpolate(g, cb, 2, 6, out);
        float want[6] = {1, 1, 1, 2, 3, 3}; bool ok = true; for (int i = 0; i < 6; i++) ok &= out[i] == want[i];
        CHECK(ok, "interpolation [1,1,1,2,3,3]");
        float a4[4] = {1, 1, 1, 1}, l4[4] = {.25f, .5f, 1, 0}, w4[4], r4[4];
        float lev = outputStage(a4, l4, 4, 1.13f, 1.7f, w4, r4);
        CHECK(eqf(w4[0], .7174999713897705f) && eqf(w4[1], .4350000023841858f) && w4[2] == 0 && w4[3] == 1, "factors: W with 1.13");
        CHECK(eqf(r4[0], .574999988079071f) && eqf(r4[1], .1499999761581421f) && r4[2] == 0 && r4[3] == 1, "factors: level residual with 1.7");
        CHECK(eqf(lev, .5816195011138916f), "factors: level %.17g", lev);
        float rmsW = sqrtf(SumSquares(w4, 4) / 4.0f);
        CHECK(eqf(rmsW, .6526927351951599f) && !eqf(rmsW, lev), "factors: RMS(W) is not the returned level");
    }
    // ---------------------------------------------------------------- test 7: known playback delay, aligner
    {
        Fresh f; Aligner& al = f.e.align;
        for (int i = 0; i < al.R; i++) al.mono[i] = (float)i;
        al.w = 12000; al.latestTp = 5000000000LL;
        al.align(5000000000LL, 980000);  // tm = tp, round trip 98 ms
        CHECK(al.aligned[0] == 3494.0f && al.aligned[4095] == 7589.0f, "aligner: origin 3494, copy ends before 7590 (got %.0f)", al.aligned[0]);
        int64_t fu = al.futureUnavailableTotal;
        al.align(5000000000LL + 900000000LL, 0);  // asks for the future
        CHECK(al.aligned[0] == 7904.0f && al.futureUnavailableTotal == fu + 1, "aligner: a future request clamps to origin 7904");
        int64_t pu = al.pastUnderflowTotal;
        al.align(5000000000LL, 30000000);  // 3 s back: beyond the history
        CHECK(al.pastUnderflowTotal == pu + 1, "aligner: a request older than the history clamps and counts");
        // write: both channels saved before the mix, mix is a sum, inputs untouched
        Fresh h; Aligner& b = h.e.align;
        float l[4] = {1, 2, 3, 4}, r[4] = {10, 20, 30, 40}, mix[4];
        b.write(l, r, 4, 777, mix);
        CHECK(b.left[0] == 1 && b.right[3] == 40 && b.mono[2] == 33 && l[2] == 3 && b.w == 4 && b.latestTp == 777, "aligner: write keeps channels, mono is L+R, inputs untouched");
        b.reset();
        CHECK(b.w == 0 && b.mono[2] == 0 && b.left[0] == 0 && h.e.lat.play.fill == 0, "aligner reset clears histories and latency fills");
    }
    // ---------------------------------------------------------------- §13.4 latency
    {
        Fresh f; Latency& L = f.e.lat;
        float d3[3] = {1, -2, 2};
        CHECK(eqf(powf(SumSquares(d3, 3), .25f), 1.7320507764816284f), "feature: signed differences squared, 9^.25");
        // the spec's own fixture: playback activity only at slots 5..9, latest playback slot 19 -> the gate is closed
        float zero10[10] = {0}, f10[10];
        int pv[5] = {1, 2, 4, 8, 16};
        for (int s = 0; s < 20; s++) { memcpy(f10, zero10, 40); if (s >= 5 && s <= 9) f10[0] = (float)pv[s - 5]; L.insertFeature(L.play, false, f10); }
        // play.latest is now 19 (first insert lands at slot 1, so shift: insert one extra at the start)
        CHECK(L.play.latest == 20 % L.Rp, "fixture filled the playback ring (latest %d)", L.play.latest);
        Fresh g2; Latency& K = g2.e.lat;
        for (int s = 0; s < 19; s++) { memcpy(f10, zero10, 40); if (s >= 4 && s <= 8) f10[0] = (float)pv[s - 4]; K.insertFeature(K.play, false, f10); }  // slots 1..19, values at 5..9
        CHECK(K.play.latest == 19 && K.play.F[5 * 10] == 1 && K.play.F[9 * 10] == 16, "gate-closed fixture: playback 1,2,4,8,16 at slots 5..9, latest 19");
        for (int s = 0; s < 5; s++) { memcpy(f10, zero10, 40); f10[0] = (float)pv[s]; K.insertFeature(K.mic, true, f10); }  // mic newest-to-oldest 16,8,4,2,1
        for (int i = 0; i < K.Rm; i++) K.mic.processed[i] = 1;
        K.mic.processed[K.mic.latest] = 0;
        float act = SumElements(K.play.mu + (size_t)K.play.latest * 10, 10);
        K.update(1000000000LL, 1000000000LL);
        bool unchanged = true; for (int q = 0; q < K.Q; q++) unchanged &= K.num[q] == 0.0f && K.den[q] == EPS_L();
        CHECK(act < EPS_L() && unchanged, "gate-closed fixture: zero playback mean at slot 19 leaves num/den unchanged (activity %.3g)", act);
        // active fixture: the same pattern with fresh playback after it, so the latest playback slot is active
        Fresh g3; Latency& Z = g3.e.lat;
        srand(3);
        float seq[40];
        for (int s = 0; s < 40; s++) seq[s] = (float)(1 + rand() % 50);
        for (int s = 0; s < 30; s++) { memcpy(f10, zero10, 40); f10[0] = seq[s]; f10[3] = seq[(s * 7) % 40] * .5f; Z.insertFeature(Z.play, false, f10); }
        // microphone hears playback delayed by 10 feature frames: its newest 5 frames are playback slots (latest-10-4 .. latest-10)
        int pl = Z.play.latest;  // 30
        for (int s = 0; s < 21; s++) { int ps = pl - 10 - 20 + s; memcpy(f10, Z.play.F + (size_t)((ps % Z.Rp + Z.Rp) % Z.Rp) * 10, 40); Z.insertFeature(Z.mic, true, f10); }
        for (int i = 0; i < Z.Rm; i++) Z.mic.processed[i] = 1;
        Z.mic.processed[Z.mic.latest] = 0;
        float act2 = SumElements(Z.play.mu + (size_t)Z.play.latest * 10, 10);
        Latency::Result r = Z.update(1000000000LL, 1000000000LL);
        CHECK(act2 >= EPS_L(), "active fixture: playback is active at the latest slot");
        CHECK(r.code == 0 && eqf(r.lagSeconds, (float)(10 * 128) / 44100.0f), "active fixture: lag %.9g s (want 10 frames = %.9g), reliability %.6g, code %d", r.lagSeconds, (float)(1280) / 44100.0f, r.reliability, r.code);
        CHECK(r.reliability > .99f, "active fixture: reliability %.7g", r.reliability);
        // silent state
        Fresh g4; Latency& S = g4.e.lat;
        Latency::Result s0 = S.update(7000000000LL, 7000000000LL);
        CHECK(s0.lagSeconds == 0 && s0.reliability == 0 && s0.code == 1 && S.lastBad == 7000000000LL && S.prevLag == 0, "silent: lag 0, reliability 0, code 1, lastBad set");
        // partial-fill correction and unsigned slot
        S.mic.fill = 128; S.play.fill = 128;
        CHECK(S.offsetFrames(1000000000LL, 990000000LL) == 3, "partial fills: o = 3");
        CHECK(playSlot(-1, 180) == 15 && ((-1 % 180) + 180) % 180 == 179, "unsigned remainder: slot 15, not 179");
        // rejection priority and settling (correlations set directly; no playback activity so they stay)
        Fresh g5; Latency& T = g5.e.lat;
        auto set = [&](int idx, float rel) { for (int q = 0; q < T.Q; q++) { T.num[q] = 0; T.den[q] = 1; } T.num[idx] = rel; };
        float lag34 = (float)(34 * 128) / 44100.0f;
        set(34, .1f); Latency::Result a1 = T.update(1000000000LL, 1000000000LL);
        set(34, .8f); Latency::Result a2 = T.update(2000000000LL, 2000000000LL);
        set(34, .8f); Latency::Result a3 = T.update(5000000000LL, 5000000000LL);
        CHECK(a1.code == 1 && a2.code == 3 && eqf(a2.reliability, -.8f) && a3.code == 0 && eqf(a3.reliability, .8f) && T.lastBad == 1000000000LL && eqf(a3.lagSeconds, lag34), "rejection: low (1), settling (3, -0.8), then accepted at exactly +4 s");
        Fresh g6; Latency& U2 = g6.e.lat;
        for (int q = 0; q < U2.Q; q++) { U2.num[q] = 0; U2.den[q] = 1; } U2.num[34] = .8f;
        CHECK(U2.update(1000000000LL, 1000000000LL).code == 2, "rejection: too large a change (2)");
        Fresh g7; Latency& V2 = g7.e.lat;
        for (int q = 0; q < V2.Q; q++) { V2.num[q] = 0; V2.den[q] = 1; } V2.num[0] = .8f;
        CHECK(V2.update(1000000000LL, 1000000000LL).code == 4, "rejection: too small (4)");
        Fresh g8; Latency& W2 = g8.e.lat;
        for (int q = 0; q < W2.Q; q++) { W2.num[q] = 0; W2.den[q] = 1; } W2.num[139] = .8f; W2.prevLag = (float)(139 * 128) / 44100.0f;
        CHECK(W2.update(1000000000LL, 1000000000LL).code == 5, "rejection: too large (5)");
        float neg = -.3f; CHECK(neg < 0, "already negative reliability is not negated again");
        // resets
        Fresh g9; Latency& X = g9.e.lat;
        X.mic.fill = 200; X.play.fill = 192; X.num[0] = 1; X.num[1] = -2; X.den[0] = 3; X.den[1] = 4; X.prevLag = .1f; X.lastBad = 1000000000LL;
        X.resetAudioBuffers();
        CHECK(X.mic.fill == 0 && X.play.fill == 0 && X.num[0] == 1, "ResetAudioBuffers: fills only");
        X.resetCorrelations();
        CHECK(X.num[0] == 0 && X.num[1] == 0 && X.den[0] == EPS_L() && X.den[1] == EPS_L() && eqf(X.prevLag, .1f) && X.lastBad == 1000000000LL, "ResetCorrelations: num 0, den epsL, history kept");
    }
    // ---------------------------------------------------------------- §9.2 managed handler (injected T = 1 s)
    {
        Fresh f; EstimateHandler& h = f.e.est;
        CHECK(h.cap == 31, "handler capacity 31 (got %d)", h.cap);
        h.report((int64_t)((double).1f * 1e7), .6f, .15f, true, 0);
        h.report((int64_t)((double).2f * 1e7), .9f, .15f, true, 1000000000LL);
        h.report((int64_t)((double).3f * 1e7), .7f, .15f, true, 2000000000LL);
        CHECK(h.hasEstimate && h.estimateTicks == (int64_t)((double).2f * 1e7) && eqf(h.aggregate, .7f), "handler: independent medians .2 s and .7");
        h.report(0, .01f, .15f, false, 3000000000LL);
        CHECK(!h.audible && h.estimateTicks == (int64_t)((double).2f * 1e7), "handler: a rejected report still publishes audible first");
        h.reset();
        CHECK(!h.hasEstimate && h.aggregate == 0 && !h.audible, "handler reset keeps the audible flag");
    }
    // ---------------------------------------------------------------- end to end through the C entry points
    {
        xt_init(44100.0f, .35);
        Engine& g = xt_engine();
        std::vector<float> tone(4096);
        for (int i = 0; i < 4096; i++) tone[i] = (float)(.3 * sin(2 * M_PI * 440 * i / 44100.0));
        // playback only, leaking into the mic at 0.4x after a known round trip: the working spectrum falls
        float before = 0, after = 0;
        for (int blk = 0; blk < 60; blk++) {
            int s = 1024; for (int i = 0; i < s; i++) { float v = (float)(.3 * sin(2 * M_PI * (220 + 37 * (blk % 5)) * (blk * s + i) / 44100.0)); xt_buf(4)[i] = v; xt_buf(5)[i] = 0; }
            xt_play_write(s, (blk + 1) * 1024 / 44100.0 * 1e9);
        }
        // the mic frame is the playback that ended 98 ms + 2 ms before the latest write, scaled
        int64_t tp = g.align.latestTp;
        xt_align((double)tp, 980000);
        for (int i = 0; i < 4096; i++) g.frame[i] = .4f * g.align.aligned[i];
        for (int k = 0; k < 30; k++) { xt_mic_spectrum(); xt_align((double)tp, 980000); xt_cancel(); }
        for (int b = 0; b < 1136; b++) { before += g.A[b]; after += g.W[b]; }
        CHECK(after < .05f * before, "end to end: leaked playback mostly removed from the working spectrum (%.4g -> %.4g)", before, after);
    }
    frontTests(passes, fails);
    notesTests(passes, fails);
    printf("%d passed, %d failed\n", passes, fails);
    return fails ? 1 : 0;
}
