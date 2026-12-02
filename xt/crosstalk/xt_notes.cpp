// Pitch and note recognition: see xt_notes.h.
#include "xt_notes.h"

namespace xt {

static const float FLT_MAXV = 3.40282346638528859812e+38f;
static const float E = GATE_EPS;  // 3.743392066509216e-23f
static inline float maxf(float a, float b) { return b > a ? b : a; }
static inline float maxeps(float x) { return x > E ? x : E; }
static inline double clamp64(double x, double lo, double hi) { return x < lo ? lo : (x > hi ? hi : x); }
static inline double min64(double a, double b) { return b < a ? b : a; }
static inline int64_t mini64(int64_t a, int64_t b) { return b < a ? b : a; }

// Mechanism 8 coefficient table, Guitar single notes, parameter set 0: [condition][block*6 + string], string 0 = high E
const float TONAL_P[2][30] = {
    {14.49f, 10.14f, -17.12f, 19.72f, -15.96f, 2.534f,
     -338.0f, -349.0f, -101.6f, -427.0f, -105.5f, -252.2f,
     0, 0, 0, 0, 0, 0,
     0, 0, -156.0f, -119.3f, -252.3f, -255.2f,
     0, 0, 0, 0, 0, 0},
    {26.27f, 22.82f, 7.23f, 28.47f, 4.33f, 6.37f,
     -325.0f, -339.0f, -244.7f, -446.0f, -218.6f, -243.5f,
     0, 0, 0, 0, 0, 0,
     0, 0, -136.4f, -139.1f, -256.0f, -282.4f,
     0, 0, 0, 0, 0, 0}};

// ================================================================== frame history
void NoteRing::init(Arena& a, int32_t c, int32_t cn, int32_t ck) {
    cap = c; capN = cn; capK = ck;
    ts = a.arr<int64_t>(cap);
    sals = a.arr<float>((size_t)cap * capK);
    ns = a.arr<float>((size_t)cap * capN); rs = a.arr<float>((size_t)cap * capN);
    nd1 = a.arr<float>((size_t)cap * capN); nd3 = a.arr<float>((size_t)cap * capN);
    maxSal = a.arr<float>(cap); meanSal = a.arr<float>(cap); micS = a.arr<float>(cap); micL = a.arr<float>(cap);
    maxDiff = a.arr<float>(cap); max3 = a.arr<float>(cap); mean3 = a.arr<float>(cap); rmsA = a.arr<float>(cap); rmsT = a.arr<float>(cap);
    stable = a.arr<int32_t>(cap);
}
void NoteRing::reset(int32_t n, int32_t k) {
    N = n; K = k; cur = 0; started = false;
    for (int32_t i = 0; i < cap; i++) {
        ts[i] = TS_SENTINEL;
        maxSal[i] = meanSal[i] = micS[i] = micL[i] = maxDiff[i] = max3[i] = mean3[i] = rmsA[i] = rmsT[i] = 0.0f; stable[i] = 0;
    }
    for (size_t i = 0; i < (size_t)cap * capK; i++) sals[i] = 0.0f;
    for (size_t i = 0; i < (size_t)cap * capN; i++) ns[i] = rs[i] = nd1[i] = nd3[i] = 0.0f;
}

// ================================================================== mechanism 12
static int32_t roundToIntEven(double x) { return (int32_t)m_rint(x); }
void NoteState::configure(double hop) {
    minOn = roundToIntEven(0.25 / hop); minLock = roundToIntEven(0.05 / hop); maxBelow = roundToIntEven(4.0 / hop);
}
bool NoteState::jump(float f) const {
    float d = fabs32(f - prevPitch);
    return d / maxeps(f) > .03999999910593033f;
}
static int32_t roundedSemitones(float a, float b) {
    float ratio = a / b;
    float cents = (float)(m_log((double)ratio) * 1200.0 * (1.0 / m_log(2.0)));
    float st = fabs32(cents) / 100.0f;
    return roundToIntEven((double)st);
}
static int32_t firstMax(const float* S, int32_t a, int32_t z) {
    int32_t idx = a; float m = S[a];
    for (int32_t i = a + 1; i <= z; i++) if (S[i] > m) { m = S[i]; idx = i; }
    return idx;
}
int32_t NoteState::update(const float* S, const float* F, int32_t K, const float* V, float follower) {
    int32_t gi = firstMax(S, 0, K - 1);
    float gNoise = S[gi] / maxeps(V[gi]), gFol = S[gi] / maxeps(follower);
    float twiceLowest = lowest + lowest;
    if (gNoise > 2.0f && gFol > .4000000059604645f && S[gi] > twiceLowest) {
        bool j = jump(F[gi]);
        if (!j && hasN) Ncount = Ncount + 1; else Ncount = j ? 1 : 2;
        hasN = true; below = 0; prevPitch = F[gi]; lowest = S[gi];
        noteOn = Ncount >= minOn; locked = Ncount >= minLock;
        return Ncount;
    }
    int32_t c = gi;
    if (locked) {
        int32_t last = K - 1, l = 0;
        float lowLim = prevPitch / 1.3300000429153442f, highLim = prevPitch * 1.3300000429153442f;
        while (F[l] < lowLim && l < last) l++;
        int32_t r = l;
        while (r < last && F[r + 1] < highLim) r++;
        int32_t li = firstMax(S, l, r);
        c = li;
        if (li != gi && gNoise > 2.0f) {
            bool keep = roundedSemitones(F[li], F[gi]) == 12 || S[li] / maxeps(S[gi]) >= .800000011920929f;
            if (!keep) c = gi;
        }
        if (c != gi && jump(F[c])) c = gi;
    }
    float nr = S[c] / maxeps(V[c]), fol = S[c] / maxeps(follower);
    if (nr < 2.0f || fol < .4000000059604645f) below++; else below = 0;
    bool j = jump(F[c]);
    if (j || nr < 1.2999999523162842f || below > maxBelow || !hasN) {
        if (nr <= 2.0f || fol <= .4000000059604645f) hasN = false;
        else { hasN = true; Ncount = j ? 1 : 2; }
    } else Ncount = Ncount + 1;
    prevPitch = F[c];
    noteOn = hasN && Ncount >= minOn; locked = hasN && Ncount >= minLock;
    lowest = S[c] < lowest ? S[c] : lowest;  // Math.Min(c.salience, oldLowest)
    return hasN ? Ncount : 0;
}

// ================================================================== recogniser
void NoteRecognizer::init(Arena& a, Front* f, float Fs) {
    fr = f;
    hopSeconds = (float)f->spec->h / Fs;
    int32_t cap = (int32_t)m_ceil(4.6 / (double)hopSeconds) + 2;  // 2 x 300 ms tolerance + 4 s window
    ring.init(a, cap, 128, f->grid.capK);
    state.configure((double)hopSeconds);
    medVal = a.arr<float>(32); medW = a.arr<float>(32); medIdx = a.arr<int32_t>(32);
    noteGain = a.arr<float>(128);
    onRange();
}
void NoteRecognizer::onRange() {
    const PitchGrid& g = fr->grid;
    // mechanism 4: the same curve over the integer-note frequencies (prefix through the cutoff, 1 after it)
    const float b = 1.2400000095367432f, sl = 0.002400000113993883f, capg = 1.2799999713897705f, ref = 82.4000015258789f;
    bool inPrefix = true;
    for (int32_t j = 0; j < g.N; j++) {
        float f = g.noteHz[j];
        if (inPrefix && f > g.cutoff) inPrefix = false;
        if (inPrefix) { float y = b + sl * (ref - f); float m = y > 1.0f ? y : 1.0f; noteGain[j] = m < capg ? m : capg; }
        else noteGain[j] = 1.0f;
    }
    reset();
}
void NoteRecognizer::reset() { ring.reset(fr->grid.N, fr->grid.K); state.reset(); }

void NoteRecognizer::push(int64_t t, float rmsAfter, float rmsTotal) {
    NoteRing& R = ring;
    int32_t N = R.N, K = R.K;
    int32_t i = R.started ? R.next(R.cur) : 0;
    R.started = true; R.cur = i; R.ts[i] = t;
    float* S = R.sals + (size_t)i * R.capK;
    for (int32_t k = 0; k < K; k++) S[k] = fr->salW[k];  // preboost first-pass copy
    float* nsv = R.ns + (size_t)i * R.capN; float* rsv = R.rs + (size_t)i * R.capN;
    for (int32_t k = 0; k < N; k++) { nsv[k] = fr->notes[k]; rsv[k] = fr->rawNotes[k]; }
    // mechanism 7: fine differences on the preboost copy, D3 first (its max and mean), then D1 (its max)
    int32_t a = fr->left, b = fr->right;
    for (int32_t pass = 0; pass < 2; pass++) {
        int32_t d = pass == 0 ? 3 : 1;
        const float* P = R.sals + (size_t)R.prev(i, d) * R.capK;
        float best = -FLT_MAXV, sum = 0.0f;
        for (int32_t k = 0; k < K; k++) {
            int32_t lo = k - a > 0 ? k - a : 0, hi = k + b < K - 1 ? k + b : K - 1;
            float mc = 0.0f, mp = 0.0f;
            for (int32_t q = lo; q <= hi; q++) { mc = maxf(mc, S[q]); mp = maxf(mp, P[q]); }
            float D = maxf(0.0f, mc) - maxf(0.0f, mp);
            if (D > best) best = D;
            sum = sum + D;
        }
        float mx = best > 0.0f ? best : 0.0f;
        if (d == 3) { R.max3[i] = mx; R.mean3[i] = sum / (float)(K > 1 ? K : 1); }
        else R.maxDiff[i] = mx;
    }
    const float* n1 = R.ns + (size_t)R.prev(i, 1) * R.capN;
    const float* n3 = R.ns + (size_t)R.prev(i, 3) * R.capN;
    float* d1 = R.nd1 + (size_t)i * R.capN; float* d3 = R.nd3 + (size_t)i * R.capN;
    for (int32_t k = 0; k < N; k++) { d1[k] = nsv[k] - n1[k]; d3[k] = nsv[k] - n3[k]; }
    R.maxSal[i] = fr->lev.maxSal; R.meanSal[i] = fr->lev.meanSal; R.micS[i] = fr->lev.micShort; R.micL[i] = fr->lev.micLong;
    R.rmsA[i] = rmsAfter; R.rmsT[i] = rmsTotal;
    R.stable[i] = state.update(fr->bstW, fr->grid.freq, K, fr->floor.V, fr->lev.follower);
}

// ---- property dispatcher (codes 0, 1, 6, 7 are the ones the guitar single-note route reads)
float NoteRecognizer::property(int32_t code, int32_t i, int32_t j) const {
    const NoteRing& R = ring;
    switch (code) {
        case 0: return R.nd1[(size_t)i * R.capN + j];
        case 1: return R.nd3[(size_t)i * R.capN + j];
        case 6: return R.maxDiff[i];
        case 7: return R.max3[i];
    }
    return 0.0f;
}
bool NoteRecognizer::relativeOK(int32_t code, int32_t i, float raw, double thr) const {
    float den;
    if (code == 0) den = ring.maxDiff[i]; else if (code == 1) den = ring.max3[i]; else if (code == 3) den = ring.mean3[i]; else return true;
    float ratio = raw / maxeps(den);
    return (double)ratio >= thr;
}
int32_t NoteRecognizer::backward(int32_t start, int64_t low) const {
    int32_t res = start, i = start;
    while (i != ring.oldest() && ring.admitted(i) && ring.ts[i] >= low) { res = i; i = ring.prev(i); }
    return res;
}
int32_t NoteRecognizer::maxSearch(int64_t low, int64_t high, int32_t anchor, int32_t code, int32_t j, bool hasThr, double thr, float* score) const {
    int32_t win = backward(anchor, low);
    float best = property(code, win, j);  // seeded without relative filtering
    for (int32_t i = ring.next(win); i != ring.oldest() && ring.admitted(i) && ring.ts[i] <= high; i = ring.next(i)) {
        float s = property(code, i, j);
        if (s > best && (!hasThr || relativeOK(code, i, s, thr))) { best = s; win = i; }
    }
    if (score) *score = best;
    return win;
}

// ---- windows (song time) on the frame clock (ADAPTER: divided by the playback speed)
static int64_t onClock(int64_t w, double speed) { return speed == 1.0 ? w : (int64_t)((double)w / speed); }
static int64_t halfTicks(int64_t x) { return roundEven64((double)x / 2.0); }  // TimeSpan / 2.0
void NoteRecognizer::tolerances(const NoteEvent& e, int64_t* before, int64_t* after) const {
    auto side = [&](int64_t d, int64_t r) -> int64_t {
        if (r >= 0) return mini64(e.tol, halfTicks(r));
        if (d >= 0) return mini64(e.tol, halfTicks(d) + 50 * TICKS_PER_MS);
        return e.tol;
    };
    *before = side(e.dPrev, e.rPrev); *after = side(e.dNext, e.rNext);
}
void NoteRecognizer::punchThresholds(const NoteEvent& e, float* t1, float* t2) const {
    double L = e.arpeggio ? .5 : 1.0;
    if (e.first) L = 1.0;
    else if (e.prevSingleSameMidi) {  // Guitar, PerformingExercise, previous single note with the same MIDI
        double u = clamp64((double)e.s / 5.0, 0.0, 1.0);
        double lo = (.15 - .07) * u + .07, hi = (.35 - .19) * u + .19;
        double dt = (double)e.prevGap / 1e7;
        L = min64(L, clamp64((dt - lo) / (hi - lo), .25, 1.0));
        for (int32_t k = 0; k < 6; k++)
            if (k != e.s && e.open[k] != -1 && e.open[k] == e.target - 12) { L = min64(L, .5); break; }
    }
    double B = clamp64(.243 + .0118 * (double)(e.open[e.s] - 42), .243, .443);
    *t1 = (float)(B * L); *t2 = (float)(.5 * L);
}
int32_t NoteRecognizer::detectOnset(const NoteEvent& e, int32_t j, double thr2, float* raw) const {
    int64_t before, after; tolerances(e, &before, &after);
    int64_t low = e.onset - onClock(before, e.speed), high = e.onset + onClock(after, e.speed);
    return maxSearch(low, high, ring.cur, 1, j, true, thr2, raw);
}
int32_t NoteRecognizer::tonalStart(int32_t o, int32_t j) const {
    int64_t base = ring.ts[ring.prev(o, 2)];
    int64_t ms = TICKS_PER_MS;
    int64_t low = base == TS_SENTINEL ? TS_SENTINEL : base - ms;
    return maxSearch(low, ring.ts[o] + ms, o, 0, j, true, 0.0, nullptr);
}
void NoteRecognizer::punches(int32_t o, float raw, float* u, float* v) const {
    *u = raw / maxeps(ring.micS[o]);
    *v = raw / maxeps(ring.max3[o]);
}

// ---- mechanism 11
bool WeightedMedian(const float* x, const float* w, int32_t n, int32_t* idx, float* out) {
    if (n <= 0) return false;
    for (int32_t i = 0; i < n; i++) idx[i] = i;
    for (int32_t i = 1; i < n; i++) {  // ascending values (stable)
        int32_t v = idx[i], k = i - 1;
        while (k >= 0 && x[idx[k]] > x[v]) { idx[k + 1] = idx[k]; k--; }
        idx[k + 1] = v;
    }
    float T = 0.5f * SumElements(w, n);
    float cum = 0.0f; float r = x[idx[n - 1]];
    for (int32_t k = 0; k < n; k++) { cum = cum + w[idx[k]]; if (cum >= T) { r = x[idx[k]]; break; } }
    if (r != r) return false;  // a NaN return is rejected
    *out = r; return true;
}
bool NoteRecognizer::neighborRatio(int32_t start, int64_t window, int32_t j, float* out) const {
    const NoteRing& R = ring;
    int32_t L = R.N, r = L - j - 1;
    int32_t m = 11 - r > 5 ? 11 - r : 5;
    int32_t left = j < m ? j : m;
    int32_t right = r < 11 - left ? r : 11 - left;
    int32_t n = 0;
    for (int32_t c = j - left; c <= j + right; c++) {
        int32_t dd = c - j < 0 ? j - c : c - j;
        if (dd % 12 == 0 || dd % 12 == 7) continue;
        float se = 0.0f, sr = 0.0f;
        for (int32_t i = start;;) {
            if (!R.admitted(i) || R.ts[i] > R.ts[start] + window) break;
            se = se + R.ns[(size_t)i * R.capN + c]; sr = sr + R.rs[(size_t)i * R.capN + c];
            i = R.next(i); if (i == R.oldest()) break;
        }
        medVal[n] = se / maxeps(sr); medW[n] = sr; n++;
    }
    return WeightedMedian(medVal, medW, n, medIdx, out);
}
float GetThreshold(int32_t targetMidi, bool hasTarget, float targetRatio, bool hasNeighbor, float neighborRatio) {
    (void)targetMidi;
    float base = .27000001072883606f;  // StereoCrosstalkCancellation() false: the mono path
    if (hasTarget && hasNeighbor && targetRatio < base) return neighborRatio * 1.0499999523162842f;
    return base;
}

// ---- mechanism 8
TonalOut NoteRecognizer::tonal(int32_t start, int64_t window, int32_t j, bool cond, int32_t s) const {
    const NoteRing& R = ring; TonalOut o;
    float V = 0, U = 0, Z = 0, Rs = 0, M = 0, C = 0, B[5] = {0, 0, 0, 0, 0};
    int32_t count = 0;
    for (int32_t i = start;;) {
        if (!R.admitted(i) || R.ts[i] > R.ts[start] + window) break;
        const float* S = R.ns + (size_t)i * R.capN; const float* Rw = R.rs + (size_t)i * R.capN;
        float z = 1.0f / maxeps(R.maxSal[i]);
        V = V + z * S[j];
        U = U + z * R.meanSal[i];
        Z = Z + S[j];
        Rs = Rs + Rw[j];
        M = M + S[j] / maxeps(R.micL[i]);
        C = C + R.rmsA[i] / (R.rmsT[i] + E);
        for (int32_t d = -2; d <= 2; d++) { if (d == 0) continue; int32_t q = j + d; if (q >= 0 && q < R.N) B[d + 2] = B[d + 2] + z * S[q]; }
        count++;
        i = R.next(i); if (i == R.oldest()) break;
    }
    float n = (float)(count > 1 ? count : 1);
    float v = V / n, u = U / n;
    float b1 = maxf(B[1], B[3]) / n, b2 = maxf(B[0], B[4]) / n;
    float d1 = maxf(b1 - v, 0.0f);
    int32_t a = cond ? 1 : 0, k = s;
    float alpha = TONAL_P[a][k] * 3.5f + 199.5f;
    float beta = TONAL_P[a][k + 6], gamma = TONAL_P[a][k + 12], delta = TONAL_P[a][k + 18], eta = TONAL_P[a][k + 24];
    float lv = ((u * beta + v * alpha) + gamma) + d1 * delta;
    if (lv < 0.0f) lv = 0.0f; else if (lv > 100.0f) lv = 100.0f;
    o.level = lv; o.competition = (b2 - v) <= eta;
    o.resid = C / n; o.enhRaw = Z / maxeps(Rs); o.noteMic = M / n; o.meanTarget = Z / n; o.frames = count;
    o.hasNeighbor = neighborRatio(start, window, j, &o.neighbor);
    return o;
}

// ---- mechanism 9
float NoteRecognizer::noteFloor(int32_t j) const {
    const PitchGrid& g = fr->grid; int32_t c = g.center[j], K = g.K;
    int32_t a = c - 1 > 0 ? c - 1 : 0, z = c + 1 < K - 1 ? c + 1 : K - 1;
    float F = -FLT_MAXV;
    for (int32_t i = a; i <= z; i++) F = maxf(F, fr->floor.V[i]);
    return F;
}
float NoteRecognizer::confidence(int32_t t, int32_t c, int32_t frame) const {
    if (t == c) return 1.0f;
    int32_t m0 = fr->grid.m0, jt = t - m0, jc = c - m0;
    const float* S = ring.ns + (size_t)frame * ring.capN;
    float St = S[jt], Sc = S[jc];
    float Nc = noteFloor(jc);
    if (!(Sc / (Nc + E) > 2.0f)) return 0.0f;
    float Bt = noteGain[jt], Bc = noteGain[jc];
    float R = Bt < Bc ? Bc / Bt : m_sqrtf(Bt / Bc);
    float relative = Sc / (St + E);
    float excess = relative / R - 1.0f;
    float C = (excess * 0.6700000166893005f) / 0.20000004768371582f;
    return C > 0.0f ? C : 0.0f;
}
int32_t FindGuitarStringToPlayNote(int32_t c) {
    static const int32_t open[6] = {64, 59, 55, 50, 45, 40};
    int32_t best = -1, bd = 0;
    for (int32_t i = 0; i < 6; i++) { int32_t d = c - open[i]; if (d >= 0 && (best < 0 || d < bd)) { best = i; bd = d; } }
    return best < 0 ? 5 : best;
}
void NoteRecognizer::strongestCompetitor(const NoteEvent& e, float t1, float t2, int32_t* cOut, float* confOut) const {
    int64_t before, after; tolerances(e, &before, &after);
    int32_t seed = maxSearch(e.onset - onClock(before, e.speed), e.onset + onClock(after, e.speed), ring.cur, 7, 0, false, 0.0, nullptr);
    int32_t ret = seed, idx = seed;
    for (int32_t it = 0; it < 2; it++) { ret = idx; idx = ring.next(idx); if (idx == ring.oldest()) break; }
    const float* S = ring.ns + (size_t)ret * ring.capN;
    int32_t best = 0; float m = S[0];
    for (int32_t k = 1; k < ring.N; k++) if (S[k] > m) { m = S[k]; best = k; }
    int32_t c = fr->grid.m0 + best;
    float conf = confidence(e.target, c, ret);
    *cOut = c; *confOut = conf;
    if (c == e.target || conf <= .5f) return;
    // independent validation of c with E's thresholds and window
    int32_t jc = best; float raw;
    int32_t oc = detectOnset(e, jc, (double)t2, &raw);
    float u, v; punches(oc, raw, &u, &v);
    bool ok = u > t1 && v > t2;  // hold is false without a wait context
    if (ok) {
        int32_t qc = tonalStart(oc, jc);  // ADAPTER: the candidate's tonal start, selected like the target's
        TonalOut T = tonal(qc, onClock(80 * TICKS_PER_MS, e.speed), jc, e.arpeggio, FindGuitarStringToPlayNote(c));
        ok = T.level >= 70.0f && (T.competition || e.arpeggio) && (double)T.noteMic > 0.0 &&
             T.enhRaw > GetThreshold(c, false, 0, false, 0);
    }
    if (!ok) *confOut = 0.0f;
}

// ---- the ordinary conventional single-note decision (PerformingExercise, no wait context)
NoteResult NoteRecognizer::evaluate(const NoteEvent& e) const {
    NoteResult r;
    int32_t j = e.target - fr->grid.m0;
    if (j < 0 || j >= ring.N || !ring.started) { r.reason = 1; return r; }
    int64_t win = onClock(80 * TICKS_PER_MS, e.speed);
    float t1, t2; punchThresholds(e, &t1, &t2); r.thr1 = t1; r.thr2 = t2;
    float raw; int32_t o = detectOnset(e, j, (double)t2, &raw);
    int32_t q = tonalStart(o, j);
    float u, v; punches(o, raw, &u, &v); r.punchU = u; r.punchV = v; r.o = o; r.q = q;
    bool unplucked = e.onsetType != 0;
    bool O = unplucked || (u > t1 && v > t2);  // hold is false without a wait context
    TonalOut T = tonal(q, win, j, e.arpeggio, e.s);
    if (unplucked) {
        int64_t lim = ring.ts[q] + onClock(150 * TICKS_PER_MS, e.speed);
        int32_t i = q;
        while (T.level < 70.0f || !(T.competition || e.arpeggio)) {  // advance one frame, at most 150 ms past q
            i = ring.next(i);
            if (i == ring.oldest() || !ring.admitted(i) || ring.ts[i] > lim) break;
            T = tonal(i, win, j, e.arpeggio, e.s);
        }
    }
    r.level = T.level; r.competition = T.competition; r.resid = T.resid; r.enhRaw = T.enhRaw; r.noteMic = T.noteMic;
    strongestCompetitor(e, t1, t2, &r.candidate, &r.confidence);
    // local floor gate on the live floor (this decision frame's V)
    float F = maxeps(noteFloor(j));
    float R = T.meanTarget / F;
    float h = (float)(40 - j) / 40.0f; h = h < 0.0f ? 0.0f : (h > 1.0f ? 1.0f : h);
    double thr = (double)h * 1.6;  // EvaluationParameters.Mode == 0
    bool noiseOK = (double)R > thr;
    r.noiseRatio = R; r.noiseThr = thr; r.noiseOK = noiseOK;
    r.dynThr = GetThreshold(e.target, true, T.enhRaw, T.hasNeighbor, T.neighbor);
    bool micOK = (double)T.noteMic > 0.0;  // ThresholdLevelRelativeToMicLevel: 0 without a wait context
    bool K = unplucked && e.prevAccepted;
    bool octaveOK = true;  // ordinary mode
    bool tonalOK = T.level >= 70.0f, compOK = T.competition || e.arpeggio;
    r.onsetOK = O;
    r.accepted = O && micOK && ((noiseOK && T.enhRaw > r.dynThr) || K) && tonalOK && compOK && octaveOK;
    if (r.accepted) r.reason = 0;
    else if (!O) r.reason = 3;
    else if (T.enhRaw <= r.dynThr) r.reason = 4;
    else if (!noiseOK) r.reason = 12;
    else if (!tonalOK) r.reason = 2;
    else if (!compOK) r.reason = 5;
    else if (!octaveOK) r.reason = 13;
    else r.reason = 1;
    r.onsetTs = ring.ts[q]; r.attackTs = ring.ts[o];
    return r;
}

}  // namespace xt
