// Pitch and note recognition, from PlayChord_Pitch_Note_Recognition_and_Noise_Handling.md.
// "Mechanism n" refers to that document's numbered mechanisms. Same arithmetic rules as xt.h: binary32, unfused,
// binary64 where the document says so. Times are signed 64-bit 100 ns ticks.
#pragma once
#include "xt_front.h"

namespace xt {

const int64_t TICKS_PER_MS = 10000;
const int64_t TS_SENTINEL = INT64_MIN;  // reset / never-written slot

// Frame history (mechanisms 6, 7; Appendix C): one slot per processed frame
struct NoteRing {
    int32_t cap = 0, N = 0, K = 0, capN = 0, capK = 0, cur = 0; bool started = false;
    int64_t* ts;  // frame centre ("song position" axis)
    float *sals, *ns, *rs, *nd1, *nd3;  // [cap*capK], [cap*capN] x4
    float *maxSal, *meanSal, *micS, *micL, *maxDiff, *max3, *mean3, *rmsA, *rmsT; int32_t* stable;
    void init(Arena& a, int32_t cap, int32_t capN, int32_t capK);
    void reset(int32_t N, int32_t K);  // write index 0, every entry zero-filled
    int32_t prev(int32_t i, int32_t d = 1) const { int32_t r = (i - d) % cap; return r < 0 ? r + cap : r; }
    int32_t next(int32_t i) const { return (i + 1) % cap; }
    int32_t oldest() const { return next(cur); }
    bool admitted(int32_t i) const { return ts[i] != TS_SENTINEL; }
};

// Mechanism 12: stable-pitch duration
struct NoteState {
    bool hasN = false; int32_t Ncount = 0; float prevPitch = 0, lowest = 0; int32_t below = 0;
    bool noteOn = false, locked = false; int32_t minOn = 0, minLock = 0, maxBelow = 0;
    void configure(double hopSeconds);
    void reset() { hasN = false; Ncount = 0; prevPitch = lowest = 0.0f; below = 0; noteOn = locked = false; }
    bool jump(float f) const;
    int32_t update(const float* S, const float* F, int32_t K, const float* V, float follower);  // returns the counter or 0
};

// One charted single note (the chart and context inputs the event procedure reads)
struct NoteEvent {
    int32_t target = 0;       // MIDI = open[s] + fret
    int32_t s = 0;            // active string, 0 = high E .. 5 = low E (the coefficient table's order)
    int32_t open[6] = {64, 59, 55, 50, 45, 40};  // the event's OpenStringNotes, same order
    int32_t onsetType = 0;    // 0 normal, 1 hammer-on, 2 pull-off, 3 slide-to
    int64_t onset = 0;        // chart onset, frame-time axis
    int64_t tol = 150 * TICKS_PER_MS;  // configured tolerance
    int64_t dPrev = -1, dNext = -1, rPrev = -1, rNext = -1;  // ordinary / repeat inter-onset intervals, -1 = absent
    double speed = 1.0;       // windows are song time; frame times are the app clock (ADAPTER, see README)
    bool arpeggio = false;    // evaluatorCondition (affected arpeggio region OR chart overlap)
    bool first = true;        // first chart event: L = 1
    bool prevSingleSameMidi = false; int64_t prevGap = 0;  // repeated-note relaxation
    bool prevAccepted = false;  // A.SuccessfullyEvaluated (only read for unplucked events)
};

struct TonalOut { float level = 0; bool competition = false; float resid = 0, enhRaw = 0; bool hasNeighbor = false; float neighbor = 0, noteMic = 0, meanTarget = 0; int32_t frames = 0; };

struct NoteResult {
    bool accepted = false; int32_t reason = 1;  // 0 none, 1 unclassified, 2 tonality, 3 onset weakness, 4 level after crosstalk, 5 wrong notes, 12 below floor, 13 wrong octave
    float level = 0, punchU = 0, punchV = 0, thr1 = 0, thr2 = 0, enhRaw = 0, dynThr = 0, noteMic = 0, noiseRatio = 0, resid = 0;
    double noiseThr = 0; bool onsetOK = false, noiseOK = false, competition = false;
    int32_t candidate = 0; float confidence = 0; int64_t onsetTs = 0, attackTs = 0; int32_t o = 0, q = 0;
};

struct NoteRecognizer {
    Front* fr = nullptr; NoteRing ring; NoteState state;
    float hopSeconds = 0;
    float *medVal, *medW; int32_t* medIdx;
    float *noteGain;  // boost curve at integer-note frequencies
    void init(Arena& a, Front* f, float Fs);
    void onRange();  // after Front::setRange: clears the history (indices change meaning)
    void reset();    // song restart: history and stable-pitch state (the floor is the front end's)
    // after Front::process for the frame centred at t (ticks); rmsAfter / rmsTotal: residual and total mic level
    void push(int64_t t, float rmsAfter, float rmsTotal);
    // ---- the document's operations, on the current history
    float property(int32_t code, int32_t i, int32_t noteIdx) const;
    bool relativeOK(int32_t code, int32_t i, float raw, double thr) const;
    int32_t backward(int32_t start, int64_t low) const;
    int32_t maxSearch(int64_t low, int64_t high, int32_t anchor, int32_t code, int32_t noteIdx, bool hasThr, double thr, float* score) const;
    void tolerances(const NoteEvent& e, int64_t* before, int64_t* after) const;
    void punchThresholds(const NoteEvent& e, float* t1, float* t2) const;
    int32_t detectOnset(const NoteEvent& e, int32_t noteIdx, double thr2, float* raw) const;  // no wait context
    int32_t tonalStart(int32_t o, int32_t noteIdx) const;
    void punches(int32_t o, float raw, float* u, float* v) const;
    TonalOut tonal(int32_t start, int64_t window, int32_t j, bool cond, int32_t s) const;
    bool neighborRatio(int32_t start, int64_t window, int32_t j, float* out) const;
    float confidence(int32_t t, int32_t c, int32_t frame) const;
    void strongestCompetitor(const NoteEvent& e, float t1, float t2, int32_t* c, float* conf) const;
    float noteFloor(int32_t j) const;
    NoteResult evaluate(const NoteEvent& e) const;  // the ordinary (PerformingExercise) conventional single-note decision
};

float GetThreshold(int32_t targetMidi, bool hasTarget, float targetRatio, bool hasNeighbor, float neighborRatio);
int32_t FindGuitarStringToPlayNote(int32_t c);
bool WeightedMedian(const float* x, const float* w, int32_t n, int32_t* idx, float* out);
extern const float TONAL_P[2][30];

}  // namespace xt
