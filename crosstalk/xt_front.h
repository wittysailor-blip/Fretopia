// Recognition front end and noise handling, from PlayChord_Audio_Processing_and_Noise_Handling.md.
// Section numbers (§) and appendix letters refer to that document. Same arithmetic rules as xt.h: binary32, unfused.
#pragma once
#include "xt.h"

namespace xt {

const float GATE_EPS = 3.743392066509216e-23f;  // §11 eps

// §7 / §8: 56 ERB bands, cube-root band compression, interpolated per-bin gains
struct ErbWhitener {
    float Fs = 0; int32_t n = 0, L = 0, M = 0;
    int32_t lo[56], hi[56], center[56], split[56];
    float fLo[56], fC[56], fHi[56];
    float P[56], gainB[56];
    float* g = nullptr;  // [M] interpolated gains of the last call
    void init(Arena& a, float Fs, int32_t n, int32_t L, int32_t M);
    void prepare(const float* A, float* Wout);  // Wout[b] = A[b] * g[b]
};

// Appendix B pitch grid, harmonic salience, boost, reduction
struct PitchGrid {
    float Fs = 0; int32_t L = 0, M = 0, n = 0;
    int32_t m0 = 0, N = 0, K = 0, capK = 0;
    float *freq, *noteHz; int32_t* center;
    int32_t *tStart, *tLo, *tHi; float* tW;  // harmonic tuples per fine bin (<= 19 each)
    float bias = 52.0f, divisor = 3.0f, norm = 0;
    float cutoff = 0;
    void init(Arena& a, float Fs, int32_t n, int32_t L, int32_t M, int32_t maxMidi);
    // §B range: default 39..78, union [minOpen-2, maxOpen+20], top raised to highestChart+1, union 38..84 with a chord evaluator
    void configure(int32_t minOpen, int32_t maxOpen, int32_t highestChart, bool chordEvaluator);
    void salience(const float* Wprep, float* out) const;  // fine salience [K] (normalised)
    void boost(float* s) const;                           // in place, prefix through the cutoff
    void reduce(const float* boosted, float* notes, int32_t left, int32_t right) const;  // [N]
};
float HzOfMidi(float m);

// §9 / §10 adaptive noise floor on the boosted working fine salience
struct NoiseFloor {
    int32_t K = 0, cap = 0; float a = 0, aTarget = 0;
    float *U, *C, *V; uint8_t* eligible;
    void init(Arena& a, int32_t capK, float dt);
    void resize(int32_t K);  // a changed length starts from zero state (§9 lifetime)
    void update(const float* S, int32_t suppliedPeak);  // suppliedPeak -1: first maximum of S
};

// §12 microphone level monitor and salience follower
struct LevelMonitor {
    float dt = 0, received = 0, shortMean = 0, longMean = 0, micShort = 0, micLong = 0;
    float follower = 0, maxSal = 0, meanSal = 0;
    void reset() { received = shortMean = longMean = micShort = micLong = follower = maxSal = meanSal = 0.0f; }
    void hop(const float* lastH, int32_t H);
    void salienceStats(const float* preboost, int32_t start, int32_t len);  // also updates the follower
};

// The whole front end for one frame
struct Front {
    MainSpectrum* spec = nullptr;
    ErbWhitener erb; PitchGrid grid; NoiseFloor floor; LevelMonitor lev;
    float *Wprep, *salW, *salR, *bstW, *bstR, *notes, *rawNotes, *floorNote3;
    int32_t left = 1, right = 1;  // reduction neighbourhood (App. B: chords (1,1), single guitar notes (2,3))
    void init(Arena& a, MainSpectrum* spec, float Fs);
    void setRange(int32_t minOpen, int32_t maxOpen, int32_t highestChart);
    // working = the selected working spectrum (crosstalk-reduced or raw A), raw = A, frame = the n raw samples
    void process(const float* working, const float* raw, const float* frame);
};

// §1 capture ring (latest-write timestamp published before the capacity check)
struct CaptureRing {
    int32_t C = 0, U = 0, w = 0, r = 0; float* data = nullptr; int64_t latestWrite = 0;
    void init(Arena& a, int32_t cap);
    int32_t write(const float* src, int32_t m, int64_t ts);
    int32_t readable(int32_t request) const;  // contiguous span length; -1 for a negative request
    void commit(int32_t k);
};
int64_t feederChunkEndTicks(int64_t writeTicks, int64_t remainingAtStart, int64_t k, double Fs);
int64_t nativeNs(int64_t C, int64_t F);

}  // namespace xt

#ifndef __wasm__
namespace xt {
// §2 sample-clock timestamp estimator (fixed 44,100 Hz). Host only: it needs a fused multiply-add; the app's own
// timestamps come from the AudioContext clock instead (see README).
struct SampleClock {
    bool busy = false; int64_t Tprev = 0, E = 0, Nprev = 0; double O = 0; uint64_t Kobs = 0;
    void init(int64_t now) { Tprev = now; E = Nprev = 0; O = 0; Kobs = 0; }
    int64_t estimate(int64_t N, int64_t T);
};
double clockLerp(double a, int64_t b, double t);
}  // namespace xt
#endif
