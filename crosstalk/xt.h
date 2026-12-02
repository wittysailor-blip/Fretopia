// Crosstalk cancellation engine, built from CROSSTALK_CANCELLATION_ENGINE_BUILD_SPEC.md (section numbers below refer to it).
// Supported path only: mono playback, one common analysis rate, background compensation bg = 0.
// Arithmetic: every float operation is IEEE binary32 and kept unfused (compile with -ffp-contract=off, no fast-math).
// Elementary functions (cosf, sinf, atanf, powf, log10f, double cos) come from the platform: on the host the C library,
// in WebAssembly the JavaScript Math object rounded to binary32 (§2.1: bit identity with the reference is not claimed).
#pragma once
#include <stdint.h>
#include <stddef.h>

namespace xt {

// ------------------------------------------------------------------ math hooks
float m_cosf(float), m_sinf(float), m_atanf(float), m_powf(float, float), m_log10f(float);
double m_cos(double);
double m_pow(double, double);  // binary64 pow (pow_binary64 in the noise-handling spec)
double m_log(double);          // binary64 natural log (cents distance, mechanism 12)
inline float m_sqrtf(float x) { return __builtin_sqrtf(x); }
inline double m_floor(double x) { return __builtin_floor(x); }
inline double m_ceil(double x) { return __builtin_ceil(x); }
inline double m_rint(double x) { return __builtin_rint(x); }  // nearest, ties to even (default rounding mode)
inline float fabs32(float x) { return __builtin_fabsf(x); }

// §2.1 roundAway: native roundf (half away from zero), then truncation to int32. Exact via binary64 (float + 0.5 is exact there).
inline int32_t roundAway(float x) { double d = x; return (int32_t)(d >= 0 ? m_floor(d + 0.5) : m_ceil(d - 0.5)); }
inline int64_t roundEven64(double x) { return (int64_t)m_rint(x); }
inline float fmax0(float x) { return x > 0.0f ? x : 0.0f; }
inline float fmin2(float a, float b) { return b < a ? b : a; }

// §2.2 constants
inline float bitsToFloat(uint32_t u) { float f; __builtin_memcpy(&f, &u, 4); return f; }
inline float EPS_C() { return bitsToFloat(0x20000000u); }  // 2^-63
inline float EPS_L() { return bitsToFloat(0x20000000u); }

// §2.3 / §2.4 reductions
float Dot(const float* x, const float* y, int32_t n);
float SumSquares(const float* x, int32_t n);
float SumElements(const float* x, int32_t n);  // order depends on the actual address of x (§2.4)

// ------------------------------------------------------------------ memory: one fixed arena, allocated at configuration
struct Arena {
    unsigned char* base = nullptr; size_t cap = 0, used = 0;
    void* take(size_t bytes);  // 16-byte aligned, zero-filled
    template <class T> T* arr(size_t n) { return (T*)take(n * sizeof(T)); }
};

// ------------------------------------------------------------------ §5 real FFT (selected positive route) + magnitude
struct RealFFT {
    int32_t L = 0, nw = 0, nc = 0;
    float* w = nullptr;   // complex table (nw floats) then real table (nc floats)
    int32_t* ip = nullptr;
    void init(Arena& a, int32_t L);
    void makewt(int32_t q);
    void makect(int32_t q, float* c);
    void positive(float* a);  // packed real transform, sign +1, in place (length L)
};
void bitrv2(int32_t n, int32_t* ip, float* a);
void cftfsub(int32_t n, float* a, const float* w);
void cftmdl(int32_t n, int32_t l, float* a, const float* w);
void rftfsub(int32_t n, float* a, int32_t nc, const float* c);

// §5.1 ERB mappings (float)
float ErbOf(float hz);
float HzOfErb(float e);

struct MainSpectrum {
    float Fs = 0; int32_t n = 0, h = 0, L = 0, M = 0, lo0 = 0;
    float* window = nullptr; float* scratch = nullptr;
    RealFFT fft;
    void init(Arena& a, float Fs);
    void magnitude(const float* frame, float* out);  // §5.3 MainMagnitude: frame[n] -> out[M]
};
int32_t pow2Nearest(int32_t r);  // §3.1 / §8.1: q=1; double while |2q-r| < |q-r|

// ------------------------------------------------------------------ §6.3 eligibility-filtered rank history
struct RankHistory {
    int32_t cap = 0, count = 0, cursor = 0;
    float* value = nullptr; float* power = nullptr; uint32_t* seq = nullptr;
    int32_t* order = nullptr;  // slot indices sorted by (value, insertion sequence)
    uint32_t next = 0;
    void init(Arena& a, int32_t cap);
    void clear();
    void insert(float v, float p);
    float rankValue(float q, float T) const;
};

// ------------------------------------------------------------------ §7 shared pieces (also tested on their own)
// §7.1 shared interpolation, boundary flag 1 (constant endpoint gains; left endpoint included, right excluded)
void interpolate(const float* g, const int32_t* centerBin, int32_t B, int32_t M, float* out);
// §7.2 output stage: W with cMain, the level residual with cLevel; returns the level (RMS of the residual)
float outputStage(const float* A, const float* leak, int32_t M, float cMain, float cLevel, float* W, float* residual);
// §8.5 playback slot: signed int32 -> signed int64 -> uint64, then unsigned remainder
int32_t playSlot(int32_t v32, int32_t Rp);

// ------------------------------------------------------------------ §6 / §7 canceller
struct Canceller {
    int32_t M = 0, L = 0, B = 0; float Fs = 0;
    float cMain = 1.13f, cLevel = 1.7f, bg = 0.0f;
    float *edgeHz, *centerHz; int32_t *low, *high, *centerBin;
    float *U, *g, *noise, *micBandRms, *leakBandRms;
    float *micEnergy, *playEnergy;  // [B][50]
    RankHistory *resp, *noiseHist;
    int32_t z = 0; bool evenPhase = true;
    float *interp, *leak, *levelResidual, *sortScratch, *bandScratch;
    void init(Arena& a, float Fs, int32_t L, int32_t M);
    // §7.2: A and P are never written. Returns the scalar level; W gets the working spectrum.
    float cancel(const float* A, const float* P, float* W);
    void resetResponseAdaptation();  // §10 ResetRoundTripResponseAdaptation
};

// ------------------------------------------------------------------ §8 latency estimator
struct LatencyStream {
    int32_t R = 0, fill = 0, latest = 0, directBand = 0;
    float *buf, *saved, *prev, *F, *mu, *V; uint8_t* processed;
};
struct Latency {
    float Fs = 0; int32_t N = 0, H = 0, Q = 0, K = 5, Rm = 0, Rp = 0, J = 0;
    int32_t boundary[11];
    float Fmax = 0, expMin = 0, expMax = 0, leak = 0, maxChange = .04f, prevLag = 0;
    int64_t lastBad = INT64_MIN, settleNs = 0;
    float* window; float* frame; float* mag; float* diff;
    RealFFT fft;
    LatencyStream mic, play;
    float *D, *E, *num, *den, *corr;  // D,E: [Rm][Rp]
    void init(Arena& a, float Fs, double maxDeviceRoundTrip);
    void feature(LatencyStream& s, float* out10);
    void addAudio(LatencyStream& s, bool isMic, const float* x, int32_t n);
    void insertFeature(LatencyStream& s, bool isMic, const float* f10);
    struct Result { float lagSeconds, reliability; int32_t code; };
    Result update(int64_t micTimeNs, int64_t playTimeNs);
    int32_t offsetFrames(int64_t micTimeNs, int64_t playTimeNs) const;  // §8.4 o
    void processSlot(int32_t m, int32_t o);
    void resetAudioBuffers() { mic.fill = 0; play.fill = 0; }
    void resetCorrelations();
    void setExpectedRange(float lo, float hi) { expMin = lo; expMax = hi; }
};

// ------------------------------------------------------------------ §3.2 / §4.1 playback histories and alignment
struct Aligner {
    float Fs = 0; int32_t n = 0, R = 0, w = 0;
    float *left, *right, *mono, *aligned;
    int64_t latestTp = 0; int32_t pastUnderflow = 0, futureUnavailable = 0;
    int64_t pastUnderflowTotal = 0, futureUnavailableTotal = 0;
    Latency* latency = nullptr;
    void init(Arena& a, float Fs, int32_t n, Latency* lat);
    // ordinary bounded write: s <= R. left/right are copied before the mono mix (caller inputs untouched)
    bool write(const float* l, const float* r, int32_t s, int64_t tpNs, float* mixScratch);
    // §4.1: copies the aligned mono frame; roundTripTicks in 100 ns TimeSpan ticks
    bool align(int64_t tmNs, int64_t roundTripTicks);
    void reset();  // §10 ResetAudioBufferReadAndWritePointers
};

// ------------------------------------------------------------------ §9.2 managed estimate handler (injected interval T)
struct EstimateHandler {
    int64_t T = 10000000;  // ticks
    int32_t cap = 0, count = 0, index = -1;
    float *delay, *rel; double *scratch;
    bool hasEstimate = false; int64_t estimateTicks = 0; float aggregate = 0; bool audible = false;
    int64_t lastRecordedNs = INT64_MIN;
    void init(Arena& a, int64_t Tticks);
    void report(int64_t delayTicks, float r, float threshold, bool aud, int64_t nowNs);
    void reset();
};

// ------------------------------------------------------------------ the whole engine (§11 boundary)
struct Engine {
    Arena arena;
    float Fs = 0;
    MainSpectrum spec;
    Canceller canc;
    Latency lat;
    Aligner align;
    EstimateHandler est;
    float *A, *P, *W, *frame, *mixScratch;
    float level = 0, rawRms = 0;
    bool applied = false;
    Latency::Result lastLat{0, 0, 1};
    bool configure(void* mem, size_t bytes, float Fs, double maxDeviceRoundTrip = .35);
};

}  // namespace xt
