// Recognition front end and noise handling: see xt_front.h.
#include "xt_front.h"

namespace xt {

static const float FLT_MAXV = 3.40282346638528859812e+38f;
static inline int32_t clampi(int32_t v, int32_t lo, int32_t hi) { return v < lo ? lo : (v > hi ? hi : v); }
static inline float maxf(float a, float b) { return b > a ? b : a; }  // Math.Max-style on finite inputs

// ================================================================== §7 / §8 ERB whitening
void ErbWhitener::init(Arena& ar, float fs, int32_t frameN, int32_t len, int32_t m) {
    Fs = fs; n = frameN; L = len; M = m;
    g = ar.arr<float>(M);
    float e0 = ErbOf(65.0f);
    float scale = (float)L / Fs;
    for (int32_t j = 0; j < 56; j++) {
        float e = e0 + (float)j * 0.5f;
        fLo[j] = HzOfErb(e - 1.0f); fC[j] = HzOfErb(e); fHi[j] = HzOfErb(e + 1.0f);
        float xl = fLo[j] * scale, xh = fHi[j] * scale, xc = fC[j] * scale;
        lo[j] = clampi((int32_t)m_floor((double)xl) + 1, 0, M - 1);
        hi[j] = clampi((int32_t)m_floor((double)xh), 0, M - 1);
        center[j] = clampi(roundAway(xc), 0, M - 1);
        split[j] = clampi((int32_t)xc + 1, 0, M - 1);
    }
}
void ErbWhitener::prepare(const float* A, float* W) {
    float binHz = Fs / (float)L;
    float sumP = 0.0f;
    for (int32_t j = 0; j < 56; j++) {
        float p = 0.0f;
        float invLo = 1.0f / (fC[j] - fLo[j]), invHi = 1.0f / (fHi[j] - fC[j]);
        for (int32_t b = lo[j]; b <= hi[j]; b++) {
            float fBin = (float)b * binHz;
            float tri;
            if (b < split[j]) { float d = fC[j] - fBin; float t = d * invLo; tri = fmax0(1.0f - t); }
            else { float d = fBin - fC[j]; float t = d * invHi; tri = fmax0(1.0f - t); }
            float aa = A[b] * A[b];
            float term = aa * tri;
            p = p + term;
        }
        P[j] = p;
        sumP = sumP + p;
    }
    float fp = (sumP * 0.00009999999747378752f) / 56.0f;
    float floorP = fp > 1.0842021724855044e-19f ? fp : 1.0842021724855044e-19f;
    float k = 1.4142135381698608f / m_sqrtf((float)(n - 1));
    for (int32_t j = 0; j < 56; j++) {
        float pg = P[j] > floorP ? P[j] : floorP;
        float amp = m_sqrtf(pg) * k;
        float compressed = m_powf(amp, 0.3333333432674408f);
        gainB[j] = compressed / amp;
    }
    // gains: zero below lo[0]; knots (lo[0],0), (center[j],gain[j]) ..., (M,0)
    for (int32_t b = 0; b < lo[0] && b < M; b++) g[b] = 0.0f;
    int32_t pl = lo[0]; float pg = 0.0f;
    for (int32_t knot = 0; knot <= 56; knot++) {
        int32_t r = knot < 56 ? center[knot] : M;
        float gr = knot < 56 ? gainB[knot] : 0.0f;
        if (r > pl) {
            float slope = (gr - pg) / (float)(r - pl);
            int32_t b0 = pl > 0 ? pl : 0, b1 = r < M ? r : M;
            for (int32_t b = b0; b < b1; b++) { float o = (float)(b - pl) * slope; g[b] = o + pg; }
        }
        // a duplicate or empty interval is skipped; the next interval starts from this knot either way
        pl = r; pg = gr;
    }
    for (int32_t b = 0; b < M; b++) W[b] = A[b] * g[b];
}

// ================================================================== Appendix B pitch grid
float HzOfMidi(float m) {
    float e = (m - 69.0f) * 0.0833333358168602f;
    float p = (float)m_pow(2.0, (double)e);
    return 440.0f * p;
}
void PitchGrid::init(Arena& ar, float fs, int32_t frameN, int32_t len, int32_t m, int32_t maxMidi) {
    Fs = fs; n = frameN; L = len; M = m;
    capK = 7 * (maxMidi + 1);
    freq = ar.arr<float>(capK); noteHz = ar.arr<float>(maxMidi + 1); center = ar.arr<int32_t>(maxMidi + 1);
    tStart = ar.arr<int32_t>(capK + 1); tLo = ar.arr<int32_t>((size_t)capK * 19); tHi = ar.arr<int32_t>((size_t)capK * 19); tW = ar.arr<float>((size_t)capK * 19);
    float durationMs = (float)(int32_t)(n * 1000) / Fs;
    if (durationMs > 60.0f) { bias = 52.0f; divisor = 3.0f; } else { bias = 29.0f; divisor = 1.5f; }
    norm = 1.0f / divisor;
    const float b = 1.2400000095367432f, s = 0.002400000113993883f, ref = 82.4000015258789f, epsBand = 1.0842021724855044e-19f;
    float q = (b - 1.0f) / (s > epsBand ? s : epsBand);
    cutoff = ref + q;
}
void PitchGrid::configure(int32_t minOpen, int32_t maxOpen, int32_t highestChart, bool chordEvaluator) {
    int32_t lo = 39, hi = 78;
    if (minOpen - 2 < lo) lo = minOpen - 2;
    if (maxOpen + 20 > hi) hi = maxOpen + 20;
    if (highestChart + 1 > hi) hi = highestChart + 1;
    if (chordEvaluator) { if (38 < lo) lo = 38; if (84 > hi) hi = 84; }
    if (7 * (hi - lo + 1) > capK) hi = lo + capK / 7 - 1;
    m0 = lo; N = hi - lo + 1; K = 7 * N;
    for (int32_t k = 0; k < K; k++) {
        float mf = (float)m0 + (float)k / 7.0f;
        freq[k] = HzOfMidi(mf);
    }
    for (int32_t j = 0; j < N; j++) noteHz[j] = HzOfMidi((float)(m0 + j));
    // centre lookup: forward distance search from fine index 0, starting distance FLT_MAX (forced first advance)
    for (int32_t j = 0; j < N; j++) {
        int32_t idx = 0; float dist = FLT_MAXV;
        while (idx + 1 < K) {
            float d = fabs32(noteHz[j] - freq[idx + 1]);
            if (d < dist) { dist = d; idx++; } else break;
        }
        center[j] = idx;
    }
    // harmonic tuples
    int32_t at = 0;
    for (int32_t k = 0; k < K; k++) {
        tStart[k] = at;
        float f = freq[k];
        if (!(f > 0.0f)) continue;
        float p = Fs / f, D = 0.0f;
        if (k > 0 && freq[k - 1] > 0.0f) { float pn = Fs / freq[k - 1]; float d = fabs32(p - pn); if (d > D) D = d; }
        if (k + 1 < K && freq[k + 1] > 0.0f) { float pn = Fs / freq[k + 1]; float d = fabs32(p - pn); if (d > D) D = d; }
        float hd = 0.5f * D;
        float pl = p - hd; float pLo = pl > 1.0f ? pl : 1.0f;
        float pHi = p + hd;
        for (int32_t h = 1; h <= 19; h++) {
            float hL = (float)(int32_t)(h * L);
            float upperF = hL / pLo;
            if (upperF >= (float)(M - 1)) break;
            int32_t upper = clampi(roundAway(upperF), 0, M - 1);
            int32_t lower = clampi(roundAway(hL / pHi), 0, M - 1);
            if (lower > upper) break;
            float fb = f + bias;
            float numerator = fb * 0.10000000149011612f;
            float hf = (float)h * f;
            float erbTerm = (hf * 4.369999885559082f) / 1000.0f;
            float denominator = (erbTerm + 1.399999976158142f) * 24.700000762939453f;
            tLo[at] = lower; tHi[at] = upper; tW[at] = numerator / denominator;
            at++;
        }
    }
    tStart[K] = at;
}
void PitchGrid::salience(const float* W, float* out) const {
    for (int32_t k = 0; k < K; k++) {
        float s = 0.0f;
        for (int32_t t = tStart[k]; t < tStart[k + 1]; t++) {
            float mx = W[tLo[t]];
            for (int32_t b = tLo[t] + 1; b <= tHi[t]; b++) if (W[b] > mx) mx = W[b];
            float term = tW[t] * mx;
            s = s + term;
        }
        out[k] = s * norm;
    }
}
void PitchGrid::boost(float* s) const {
    const float b = 1.2400000095367432f, sl = 0.002400000113993883f, cap = 1.2799999713897705f, ref = 82.4000015258789f;
    for (int32_t k = 0; k < K; k++) {
        if (freq[k] > cutoff) break;
        float d = ref - freq[k];
        float x = sl * d;
        float y = b + x;
        float m = y > 1.0f ? y : 1.0f;
        float factor = m < cap ? m : cap;
        s[k] = s[k] * factor;
    }
}
void PitchGrid::reduce(const float* bst, float* notes, int32_t left, int32_t right) const {
    for (int32_t j = 0; j < N; j++) {
        float m = -FLT_MAXV;
        int32_t a = center[j] - left, z = center[j] + right;
        if (a < 0) a = 0;
        if (z > K - 1) z = K - 1;
        for (int32_t i = a; i <= z; i++) if (!(bst[i] < m)) m = bst[i];  // equality takes the later operand
        notes[j] = m;
    }
}

// ================================================================== §9 / §10 noise floor
void NoiseFloor::init(Arena& ar, int32_t capK, float dt) {
    cap = capK; K = 0;
    U = ar.arr<float>(capK); C = ar.arr<float>(capK); V = ar.arr<float>(capK); eligible = ar.arr<uint8_t>(capK);
    float x = dt / 5.0f;
    aTarget = (float)m_pow(0.5, (double)x);
    a = 0.0f;
}
void NoiseFloor::resize(int32_t k) {
    if (k == K) return;  // same length keeps its state (even if the range moved)
    K = k;
    for (int32_t i = 0; i < cap; i++) { U[i] = 0.0f; C[i] = 0.0f; V[i] = 0.0f; }
    a = 0.0f;
}
void NoiseFloor::update(const float* S, int32_t p) {
    if (K <= 0) return;
    if (p < 0) { p = 0; for (int32_t i = 1; i < K; i++) if (S[i] > S[p]) p = i; }
    for (int32_t i = 0; i < K; i++) eligible[i] = 1;
    static const int32_t off[11] = {-36, -24, -19, -12, -7, 0, 7, 12, 19, 24, 36};
    for (int o = 0; o < 11; o++) {
        int32_t c = p + 7 * off[o], first = c - 7 > 0 ? c - 7 : 0, last = c + 7 < K - 1 ? c + 7 : K - 1;
        for (int32_t i = first; i <= last; i++) eligible[i] = 0;
    }
    float om = 1.0f - a;
    for (int32_t i = 0; i < K; i++)
        if (eligible[i]) { float t1 = a * U[i], t2 = om * S[i]; U[i] = t1 + t2; }
    C[0] = U[0];
    for (int32_t i = 1; i < K; i++) C[i] = C[i - 1] + U[i];
    float rr = (7.0f * 0.5f) * 6.0f;
    int32_t radius = roundAway(rr);
    for (int32_t i = 0; i < K; i++) {
        int32_t lo = i - radius - 1 > 0 ? i - radius - 1 : 0, hi = i + radius < K - 1 ? i + radius : K - 1;
        float d = C[hi] - C[lo];
        V[i] = d / (float)(hi - lo);
    }
    float t1 = aTarget * 0.10000000149011612f, t2 = a * 0.8999999761581421f;
    a = t1 + t2;
}

// ================================================================== §12 level monitor
void LevelMonitor::hop(const float* x, int32_t H) {
    received = received + dt;
    float ms = received < 0.2f ? received : 0.2f, ml = received < 5.0f ? received : 5.0f;
    float lS = m_powf(0.5f, dt / ms), lL = m_powf(0.5f, dt / ml);
    float power = SumSquares(x, H) / (float)H;
    { float a = (1.0f - lS) * power, b = lS * shortMean; shortMean = a + b; }
    { float a = (1.0f - lL) * power, b = lL * longMean; longMean = a + b; }
    micShort = (float)m_pow((double)shortMean, 0.1667);
    micLong = (float)m_pow((double)longMean, 0.1667);
}
void LevelMonitor::salienceStats(const float* s, int32_t start, int32_t len) {
    float mx = s[start];
    for (int32_t i = start + 1; i < start + len; i++) if (s[i] > mx) mx = s[i];
    maxSal = mx > GATE_EPS ? mx : GATE_EPS;
    meanSal = SumElements(s + start, len) / (float)len;
    float lf = m_powf(0.5f, dt / 5.0f);
    float decayed = lf * follower;
    follower = maxf(decayed, maxSal);
}

// ================================================================== front end
void Front::init(Arena& ar, MainSpectrum* sp, float Fs) {
    spec = sp;
    erb.init(ar, Fs, sp->n, sp->L, sp->M);
    grid.init(ar, Fs, sp->n, sp->L, sp->M, 127);
    float dt = (float)sp->h / Fs;
    floor.init(ar, grid.capK, dt);
    lev.reset(); lev.dt = dt;
    Wprep = ar.arr<float>(sp->M);
    salW = ar.arr<float>(grid.capK); salR = ar.arr<float>(grid.capK); bstW = ar.arr<float>(grid.capK); bstR = ar.arr<float>(grid.capK);
    notes = ar.arr<float>(128); rawNotes = ar.arr<float>(128); floorNote3 = ar.arr<float>(128);
    setRange(40, 64, 0);  // standard tuning
}
void Front::setRange(int32_t minOpen, int32_t maxOpen, int32_t highestChart) {
    grid.configure(minOpen, maxOpen, highestChart, true);
    floor.resize(grid.K);
}
void Front::process(const float* working, const float* raw, const float* frame) {
    int32_t n = spec->n, H = spec->h, K = grid.K, M = spec->M;
    lev.hop(frame + (n - H), H);
    // working pass
    erb.prepare(working, Wprep);
    grid.salience(Wprep, salW);  // preboost copy kept in salW
    int32_t st = 7 * (39 - grid.m0);
    if (st >= 0 && st + 280 <= K) lev.salienceStats(salW, st, 280);
    for (int32_t k = 0; k < K; k++) bstW[k] = salW[k];
    grid.boost(bstW);
    floor.update(bstW, -1);
    grid.reduce(bstW, notes, left, right);
    // raw pass (leaves the floor alone)
    erb.prepare(raw, Wprep);
    grid.salience(Wprep, salR);
    for (int32_t k = 0; k < K; k++) bstR[k] = salR[k];
    grid.boost(bstR);
    grid.reduce(bstR, rawNotes, left, right);
    // §11 local floor per note: the three-bin maximum around its centre
    for (int32_t j = 0; j < grid.N; j++) {
        float F = -FLT_MAXV;
        int32_t a = grid.center[j] - 1 > 0 ? grid.center[j] - 1 : 0, z = grid.center[j] + 1 < K - 1 ? grid.center[j] + 1 : K - 1;
        for (int32_t i = a; i <= z; i++) F = maxf(F, floor.V[i]);
        floorNote3[j] = F;
    }
    (void)M;
}

// ================================================================== §1 capture ring
void CaptureRing::init(Arena& ar, int32_t cap) { C = cap; U = w = r = 0; data = ar.arr<float>(cap); latestWrite = 0; }
int32_t CaptureRing::write(const float* src, int32_t m, int64_t ts) {
    latestWrite = ts;  // published before the capacity check
    int32_t accept = m < C - U ? m : C - U, remaining = accept, at = 0;
    while (remaining > 0) {
        int32_t k = remaining; if (C - w < k) k = C - w; if (C - U < k) k = C - U;
        for (int32_t i = 0; i < k; i++) data[w + i] = src[at + i];
        U += k; at += k; remaining -= k;
        w = (C + w + k) % C;
    }
    return accept;
}
int32_t CaptureRing::readable(int32_t request) const {
    if (request < 0) return -1;
    int32_t k = request; if (C - r < k) k = C - r; if (U < k) k = U;
    return k;
}
void CaptureRing::commit(int32_t k) {
    if (k < 0 || k > U) return;
    U -= k; r = (r + k) % C;
}
int64_t feederChunkEndTicks(int64_t writeTicks, int64_t remainingAtStart, int64_t k, double Fs) {
    double sec = (double)(remainingAtStart - k) * (1.0 / Fs);
    return writeTicks - (int64_t)(sec * 1e7);
}
int64_t nativeNs(int64_t C, int64_t F) { return (C / F) * 1000000000LL + ((C % F) * 1000000000LL) / F; }

#ifndef __wasm__
double clockLerp(double a, int64_t bi, double t) {
    double b = (double)bi;
    bool same = (a > 0 && b > 0) || (a < 0 && b < 0);
    if (same) {
        if (t == 1.0) return b;
        double z = __builtin_fma(t, b - a, a);
        return a < b ? (z < b ? z : b) : (z > b ? z : b);
    }
    return (1.0 - t) * a + b * t;
}
int64_t SampleClock::estimate(int64_t N, int64_t T) {
    if (busy) return T;
    busy = true;
    Kobs += 1;
    if (Kobs == 1 || T - Tprev > 1000000000LL || N < Nprev) {
        Kobs = 1; E = Nprev = N; O = 0; Tprev = T; busy = false; return T;
    }
    double a = ((double)(T - Tprev) / 1000000000.0) * 44100.0;
    int64_t b = N - E;
    int64_t Enew = a < (double)b ? (int64_t)(double)N : (int64_t)((double)E + clockLerp(a, b, 0.02));
    double Onew = clockLerp(O, Enew - N, 1.0 / (double)(Kobs < 50 ? Kobs : 50));
    int64_t result = T + (int64_t)((((double)(uint64_t)N - ((double)Enew - Onew)) / 44100.0) * 1000000000.0);
    E = Enew; O = Onew; Tprev = T; Nprev = N; busy = false;
    return result;
}
#endif

}  // namespace xt
