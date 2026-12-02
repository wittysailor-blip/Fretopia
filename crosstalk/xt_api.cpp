// C entry points (used by the WebAssembly build in the app and by the host tests).
// Buffers live inside the engine; JavaScript writes inputs into them and reads outputs back.
#include "xt.h"
#include "xt_front.h"
#include "xt_notes.h"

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
static NoteRecognizer NR;  // pitch and note recognition (PlayChord_Pitch_Note_Recognition_and_Noise_Handling.md)
static double EVB[32], EVO[32];

extern "C" {

XT_EXPORT(xt_init) int xt_init(float Fs, double maxDeviceRoundTrip) {
    configured = G.configure(HEAP, sizeof(HEAP), Fs, maxDeviceRoundTrip > 0 ? maxDeviceRoundTrip : .35);
    if (configured) { FR.init(G.arena, &G.spec, Fs); NR.init(G.arena, &FR, Fs); }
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
XT_EXPORT(xt_front_range) int xt_front_range(int minOpen, int maxOpen, int highestChart) { FR.setRange(minOpen, maxOpen, highestChart); NR.onRange(); return FR.grid.m0; }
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

// ---------------------------------------------------------------- note recognition (pitch / note spec)
// after xt_front_process: store the frame centred at tTicks (100 ns ticks on the frame clock)
XT_EXPORT(xt_notes_push) void xt_notes_push(double tTicks, float rmsAfter, float rmsTotal) { NR.push((int64_t)tTicks, rmsAfter, rmsTotal); }
XT_EXPORT(xt_notes_reset) void xt_notes_reset() { NR.reset(); }
// 0 latest frame time (ticks, -1 none), 1 ring capacity, 2 stable-pitch frames of the latest frame, 3 current slot
XT_EXPORT(xt_notes_stat) double xt_notes_stat(int k) {
    switch (k) {
        case 0: return NR.ring.started ? (double)NR.ring.ts[NR.ring.cur] : -1.0;
        case 1: return NR.ring.cap; case 2: return NR.ring.started ? NR.ring.stable[NR.ring.cur] : 0; case 3: return NR.ring.cur;
    }
    return -1;
}
// event input [32] / result [32] (doubles). Input: 0 target MIDI, 1 string (0 high E..5 low E), 2..7 open strings
// (same order, -1 none), 8 onset type, 9 onset (ticks, frame clock), 10 tolerance (ticks), 11 previous interval,
// 12 next interval, 13 previous repeat interval, 14 next repeat interval (ticks, -1 absent), 15 playback speed,
// 16 arpeggio permission, 17 first event, 18 previous event is a single note of the same MIDI, 19 gap to it (ticks),
// 20 previous event accepted
XT_EXPORT(xt_ev_in) double* xt_ev_in() { return EVB; }
static NoteEvent readEvent() {
    NoteEvent e;
    e.target = (int32_t)EVB[0]; e.s = (int32_t)EVB[1];
    for (int i = 0; i < 6; i++) e.open[i] = (int32_t)EVB[2 + i];
    e.onsetType = (int32_t)EVB[8]; e.onset = (int64_t)EVB[9]; e.tol = (int64_t)EVB[10];
    e.dPrev = (int64_t)EVB[11]; e.dNext = (int64_t)EVB[12]; e.rPrev = (int64_t)EVB[13]; e.rNext = (int64_t)EVB[14];
    e.speed = EVB[15] > 0 ? EVB[15] : 1.0; e.arpeggio = EVB[16] != 0; e.first = EVB[17] != 0;
    e.prevSingleSameMidi = EVB[18] != 0; e.prevGap = (int64_t)EVB[19]; e.prevAccepted = EVB[20] != 0;
    return e;
}
// ADAPTER (event readiness is not in the document): an event is decided on the first frame at which both searches are
// complete, i.e. its onset window has closed and the frames of the 80 ms tonal window after the selected tonal start
// are in. xt_ev_horizon gives the earliest such time (the window close); xt_ev_try decides only when ready.
XT_EXPORT(xt_ev_horizon) double xt_ev_horizon() {
    NoteEvent e = readEvent(); int64_t b, a; NR.tolerances(e, &b, &a);
    return (double)e.onset + (e.speed == 1.0 ? (double)a : (double)(int64_t)((double)a / e.speed));
}
static int writeResult(const NoteResult& r) {
    double o[20] = {r.accepted ? 1.0 : 0.0, (double)r.reason, r.level, r.punchU, r.punchV, r.thr1, r.thr2, r.enhRaw, r.dynThr, r.noteMic,
                    r.noiseRatio, r.noiseThr, (double)r.candidate, r.confidence, (double)r.onsetTs, (double)r.attackTs,
                    r.competition ? 1.0 : 0.0, r.onsetOK ? 1.0 : 0.0, r.noiseOK ? 1.0 : 0.0, r.resid};
    for (int i = 0; i < 20; i++) EVO[i] = o[i];
    return r.accepted ? 1 : 0;
}
// returns -1 not ready yet, else 0 / 1 (rejected / accepted) with the result in xt_ev_out
XT_EXPORT(xt_ev_try) int xt_ev_try() {
    if (!NR.ring.started) return -1;
    NoteEvent e = readEvent();
    int64_t latest = NR.ring.ts[NR.ring.cur], b, a; NR.tolerances(e, &b, &a);
    int64_t close = e.onset + (e.speed == 1.0 ? a : (int64_t)((double)a / e.speed));
    if (latest < close) return -1;
    int32_t j = e.target - FR.grid.m0;
    if (j >= 0 && j < NR.ring.N) {
        float t1, t2, raw; NR.punchThresholds(e, &t1, &t2);
        int32_t q = NR.tonalStart(NR.detectOnset(e, j, (double)t2, &raw), j);
        int64_t win = e.speed == 1.0 ? 800000 : (int64_t)(800000.0 / e.speed);
        if (latest < NR.ring.ts[q] + win) return -1;
    }
    return writeResult(NR.evaluate(e));
}
XT_EXPORT(xt_ev_out) double* xt_ev_out() { return EVO; }
// Result: 0 accepted, 1 reason, 2 tonal level, 3 mic-relative punch, 4 onset-relative punch, 5 threshold 1,
// 6 threshold 2, 7 enhanced/raw, 8 dynamic threshold, 9 note/long-mic, 10 floor ratio, 11 floor threshold,
// 12 loudest-note MIDI, 13 its confidence, 14 tonal-start time, 15 attack time (ticks), 16 competition, 17 onset ok,
// 18 floor ok, 19 residual/total
XT_EXPORT(xt_ev_eval) int xt_ev_eval() { return writeResult(NR.evaluate(readEvent())); }

}  // extern "C"

#ifndef __wasm__
xt::Front& xt_front() { return FR; }
xt::NoteRecognizer& xt_notes() { return NR; }
#endif

// host tests reach the engine object directly
#ifndef __wasm__
xt::Engine& xt_engine() { return G; }
#endif
