// C entry points (used by the WebAssembly build in the app and by the host tests).
// Buffers live inside the engine; JavaScript writes inputs into them and reads outputs back.
#include "xt.h"
#include "xt_front.h"

#ifdef __wasm__
#define XT_EXPORT(name) __attribute__((export_name(#name)))
extern "C" {
void* memset(void* d, int c, unsigned long n) { unsigned char* p = (unsigned char*)d; while (n--) *p++ = (unsigned char)c; return d; }
void* memcpy(void* d, const void* s, unsigned long n) { unsigned char* p = (unsigned char*)d; const unsigned char* q = (const unsigned char*)s; while (n--) *p++ = *q++; return d; }
}
#else
#define XT_EXPORT(name)
#endif

using namespace xt;

alignas(16) static unsigned char HEAP[6 << 20];
static Engine G;
static float BUF_L[8192], BUF_R[8192], BUF_MIC[8192];
static bool configured = false;
static Front FR;  // noise-handling front end (PlayChord_Audio_Processing_and_Noise_Handling.md)

extern "C" {

XT_EXPORT(xt_init) int xt_init(float Fs, double maxDeviceRoundTrip) {
    configured = G.configure(HEAP, sizeof(HEAP), Fs, maxDeviceRoundTrip > 0 ? maxDeviceRoundTrip : .35);
    if (configured) FR.init(G.arena, &G.spec, Fs);
    return configured ? 1 : 0;
}
// geometry: 0 n, 1 h, 2 L, 3 M, 4 B, 5 R, 6 latency N, 7 H, 8 Q, 9 Rm, 10 Rp, 11 J, 12 lo0, 13 arena bytes used
XT_EXPORT(xt_dim) int xt_dim(int k) {
    switch (k) {
        case 0: return G.spec.n; case 1: return G.spec.h; case 2: return G.spec.L; case 3: return G.spec.M;
        case 4: return G.canc.B; case 5: return G.align.R; case 6: return G.lat.N; case 7: return G.lat.H;
        case 8: return G.lat.Q; case 9: return G.lat.Rm; case 10: return G.lat.Rp; case 11: return G.lat.J;
        case 12: return G.spec.lo0; case 13: return (int)G.arena.used;
    }
    return -1;
}
// buffers: 0 frame[n], 1 A[M], 2 P[M], 3 W[M], 4 left[8192], 5 right[8192], 6 mic block[8192], 7 aligned[n],
// 8 gains[B], 9 micBandRms[B], 10 leakBandRms[B], 11 noise[B], 12 edgesHz[B+1], 13 interp[M], 14 leak[M], 15 num[Q], 16 den[Q]
XT_EXPORT(xt_buf) float* xt_buf(int k) {
    switch (k) {
        case 0: return G.frame; case 1: return G.A; case 2: return G.P; case 3: return G.W;
        case 4: return BUF_L; case 5: return BUF_R; case 6: return BUF_MIC; case 7: return G.align.aligned;
        case 8: return G.canc.g; case 9: return G.canc.micBandRms; case 10: return G.canc.leakBandRms;
        case 11: return G.canc.noise; case 12: return G.canc.edgeHz; case 13: return G.canc.interp; case 14: return G.canc.leak;
        case 15: return G.lat.num; case 16: return G.lat.den;
    }
    return nullptr;
}
// §5: frame -> A (raw, preserved)
XT_EXPORT(xt_mic_spectrum) void xt_mic_spectrum() { G.spec.magnitude(G.frame, G.A); }
// §3.2: s samples from left/right buffers, block end time tp (ns)
XT_EXPORT(xt_play_write) int xt_play_write(int s, double tpNs) {
    return G.align.write(BUF_L, BUF_R, s, (int64_t)tpNs, G.mixScratch) ? 1 : 0;
}
// §4.1 + §5: aligned playback spectrum into P
XT_EXPORT(xt_align) int xt_align(double tmNs, double roundTripTicks) {
    bool ok = G.align.align((int64_t)tmNs, (int64_t)roundTripTicks);
    if (ok) G.spec.magnitude(G.align.aligned, G.P);
    return ok ? 1 : 0;
}
// §7.2: A, P -> W and the scalar level. Returns the level.
XT_EXPORT(xt_cancel) float xt_cancel() {
    G.level = G.canc.cancel(G.A, G.P, G.W);
    G.rawRms = m_sqrtf(SumSquares(G.A, G.spec.M) / (float)G.spec.M);
    return G.level;
}
XT_EXPORT(xt_raw_rms) float xt_raw_rms() { return G.rawRms; }
XT_EXPORT(xt_set_factors) void xt_set_factors(float cMain, float cLevel) { G.canc.cMain = cMain; G.canc.cLevel = cLevel; }
// §8 microphone samples into the latency estimator
XT_EXPORT(xt_lat_add_mic) void xt_lat_add_mic(int s) { G.lat.addAudio(G.lat.mic, true, BUF_MIC, s); }
// §8.4-8.6: returns the code; lag and reliability via xt_lat_last
XT_EXPORT(xt_lat_update) int xt_lat_update(double micNs, double playNs) {
    G.lastLat = G.lat.update((int64_t)micNs, (int64_t)playNs);
    return G.lastLat.code;
}
XT_EXPORT(xt_lat_last) float xt_lat_last(int k) { return k == 0 ? G.lastLat.lagSeconds : G.lastLat.reliability; }
// §9.2 managed handler
XT_EXPORT(xt_est_report) void xt_est_report(float delaySeconds, float r, float threshold, int audible, double nowNs) {
    G.est.report((int64_t)((double)delaySeconds * 1e7), r, threshold, audible != 0, (int64_t)nowNs);
}
XT_EXPORT(xt_est_ticks) double xt_est_ticks() { return G.est.hasEstimate ? (double)G.est.estimateTicks : -1.0; }
XT_EXPORT(xt_est_aggregate) float xt_est_aggregate() { return G.est.aggregate; }
// §10 resets
XT_EXPORT(xt_reset_response) void xt_reset_response() { G.canc.resetResponseAdaptation(); }
XT_EXPORT(xt_reset_aligner) void xt_reset_aligner() { G.align.reset(); }
XT_EXPORT(xt_reset_lat_buffers) void xt_reset_lat_buffers() { G.lat.resetAudioBuffers(); }
XT_EXPORT(xt_reset_correlations) void xt_reset_correlations() { G.lat.resetCorrelations(); }
XT_EXPORT(xt_reset_estimate) void xt_reset_estimate() { G.est.reset(); }
// diagnostics: 0 z, 1 evenPhase, 2 pastUnderflowTotal, 3 futureUnavailableTotal, 4 aligner write index
XT_EXPORT(xt_stat) double xt_stat(int k) {
    switch (k) {
        case 0: return G.canc.z; case 1: return G.canc.evenPhase ? 1 : 0;
        case 2: return (double)G.align.pastUnderflowTotal; case 3: return (double)G.align.futureUnavailableTotal;
        case 4: return G.align.w;
    }
    return -1;
}

// ---------------------------------------------------------------- front end (noise-handling spec)
// pitch range from the tuning and the chart's highest pitch; returns the minimum MIDI note
XT_EXPORT(xt_front_range) int xt_front_range(int minOpen, int maxOpen, int highestChart) { FR.setRange(minOpen, maxOpen, highestChart); return FR.grid.m0; }
// 0 m0, 1 N notes, 2 K fine bins, 3 centre index of note k-100 (k >= 100)
XT_EXPORT(xt_front_dim) int xt_front_dim(int k) {
    if (k >= 100) return FR.grid.center[k - 100];
    switch (k) { case 0: return FR.grid.m0; case 1: return FR.grid.N; case 2: return FR.grid.K; }
    return -1;
}
XT_EXPORT(xt_front_reduction) void xt_front_reduction(int left, int right) { FR.left = left; FR.right = right; }
// one frame: working = the canceller's W when it was applied this frame, else A; raw = A; samples = the frame
XT_EXPORT(xt_front_process) void xt_front_process(int useCancelled) { FR.process(useCancelled ? G.W : G.A, G.A, G.frame); }
// 20 NoteSals[N], 21 RawNoteSals[N], 22 floor V[K], 23 per-note 3-bin floor[N], 24 preboost working salience[K],
// 25 boosted working salience[K], 26 preboost raw salience[K], 27 boosted raw salience[K], 28 last ERB gains[M], 29 fine Hz[K]
XT_EXPORT(xt_front_buf) float* xt_front_buf(int k) {
    switch (k) {
        case 20: return FR.notes; case 21: return FR.rawNotes; case 22: return FR.floor.V; case 23: return FR.floorNote3;
        case 24: return FR.salW; case 25: return FR.bstW; case 26: return FR.salR; case 27: return FR.bstR; case 28: return FR.erb.g; case 29: return FR.grid.freq;
    }
    return nullptr;
}
// 0 MicStdCubeRootShort, 1 MicStdCubeRootLong, 2 MaxSalienceFollower, 3 MaxSal, 4 MeanSal, 5 floor leak a
XT_EXPORT(xt_front_level) float xt_front_level(int k) {
    switch (k) { case 0: return FR.lev.micShort; case 1: return FR.lev.micLong; case 2: return FR.lev.follower; case 3: return FR.lev.maxSal; case 4: return FR.lev.meanSal; case 5: return FR.floor.a; }
    return -1;
}

}  // extern "C"

#ifndef __wasm__
xt::Front& xt_front() { return FR; }
#endif

// host tests reach the engine object directly
#ifndef __wasm__
xt::Engine& xt_engine() { return G; }
#endif
