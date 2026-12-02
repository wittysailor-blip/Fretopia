// Crosstalk cancellation engine: see xt.h. Section numbers refer to CROSSTALK_CANCELLATION_ENGINE_BUILD_SPEC.md.
#include "xt.h"

namespace xt {

// ================================================================== §2.3 Dot / SumSquares
float Dot(const float* x, const float* y, int32_t n) {
    if (n < 4) {
        float r = x[0] * y[0];
        for (int32_t i = 1; i < n; i++) { float p = x[i] * y[i]; r = r + p; }
        return r;
    }
    int32_t v = 4 * (n / 4), u = 8 * (n / 8);
    float a[4], b[4];
    for (int k = 0; k < 4; k++) a[k] = x[k] * y[k];
    if (v > 4) {
        for (int k = 0; k < 4; k++) b[k] = x[4 + k] * y[4 + k];
        for (int32_t i = 8; i <= u - 8; i += 8)
            for (int k = 0; k < 4; k++) {
                float p = x[i + k] * y[i + k]; a[k] = a[k] + p;
                float q = x[i + 4 + k] * y[i + 4 + k]; b[k] = b[k] + q;
            }
        for (int k = 0; k < 4; k++) a[k] = a[k] + b[k];
        if (u < v)
            for (int k = 0; k < 4; k++) { float p = x[u + k] * y[u + k]; a[k] = a[k] + p; }
    }
    float s02 = a[2] + a[0], s13 = a[3] + a[1];
    float r = s02 + s13;
    for (int32_t i = v; i < n; i++) { float p = x[i] * y[i]; r = r + p; }
    return r;
}
float SumSquares(const float* x, int32_t n) { return n <= 0 ? 0.0f : Dot(x, x, n); }

// ================================================================== §2.4 SumElements (alignment-dependent order)
static float laneSum(const float* x, int32_t v) {  // §2.3 lane algorithm on values, v a multiple of 4, v >= 4
    int32_t u = 8 * (v / 8);
    float a[4], b[4];
    for (int k = 0; k < 4; k++) a[k] = x[k];
    if (v > 4) {
        for (int k = 0; k < 4; k++) b[k] = x[4 + k];
        for (int32_t i = 8; i <= u - 8; i += 8)
            for (int k = 0; k < 4; k++) { a[k] = a[k] + x[i + k]; b[k] = b[k] + x[i + 4 + k]; }
        for (int k = 0; k < 4; k++) a[k] = a[k] + b[k];
        if (u < v)
            for (int k = 0; k < 4; k++) a[k] = a[k] + x[u + k];
    }
    float s02 = a[2] + a[0], s13 = a[3] + a[1];
    return s02 + s13;
}
float SumElements(const float* x, int32_t n) {
    if (n <= 0) return 0.0f;
    uintptr_t addr = (uintptr_t)x;
    int32_t prefix;
    if ((addr & 3u) == 0) {
        int32_t t = (int32_t)(-(int32_t)(uint32_t)(addr >> 2)) & 3;
        prefix = n < t ? n : t;
    } else prefix = n;
    int32_t v = 4 * ((n - prefix) / 4), end = prefix + v;
    if (v == 0) {
        float r = x[0];
        for (int32_t i = 1; i < n; i++) r = r + x[i];
        return r;
    }
    float r = laneSum(x + prefix, v);
    for (int32_t i = 0; i < prefix; i++) r = r + x[i];
    for (int32_t i = end; i < n; i++) r = r + x[i];
    return r;
}

// ================================================================== arena
void* Arena::take(size_t bytes) {
    size_t at = (used + 15) & ~(size_t)15;
    if (at + bytes > cap) return nullptr;
    used = at + bytes;
    unsigned char* p = base + at;
    for (size_t i = 0; i < bytes; i++) p[i] = 0;
    return p;
}

// ================================================================== §5 FFT
int32_t pow2Nearest(int32_t r) {
    int32_t q = 1;
    for (;;) {
        int64_t a = (int64_t)2 * q - r, b = (int64_t)q - r;
        if (a < 0) a = -a;
        if (b < 0) b = -b;
        if (a < b) q *= 2; else break;
    }
    return q;
}

static inline void swapPair(float* a, int32_t x, int32_t y) {
    float t0 = a[x], t1 = a[x + 1];
    a[x] = a[y]; a[x + 1] = a[y + 1];
    a[y] = t0; a[y + 1] = t1;
}

// §5.2 pair permutation (binary bit reversal of pair indices)
void bitrv2(int32_t n, int32_t* ip, float* a) {
    int32_t l = n, m = 1;
    ip[0] = 0;
    while ((m << 3) < l) {
        l >>= 1;
        for (int32_t j = 0; j < m; j++) ip[m + j] = ip[j] + l;
        m <<= 1;
    }
    int32_t m2 = 2 * m;
    if ((m << 3) == l) {
        for (int32_t k = 0; k < m; k++) {
            for (int32_t j = 0; j < k; j++) {
                int32_t x = 2 * j + ip[k], y = 2 * k + ip[j];
                swapPair(a, x, y);
                swapPair(a, x + m2, y + 2 * m2);
                swapPair(a, x + 2 * m2, y + m2);
                swapPair(a, x + 3 * m2, y + 3 * m2);
            }
            int32_t d = 2 * k + m2 + ip[k];
            swapPair(a, d, d + m2);
        }
    } else {
        for (int32_t k = 1; k < m; k++)
            for (int32_t j = 0; j < k; j++) {
                int32_t x = 2 * j + ip[k], y = 2 * k + ip[j];
                swapPair(a, x, y);
                swapPair(a, x + m2, y + m2);
            }
    }
}

// §5.2 four-way middle stage for stride l (the initial stage is this with l = 2)
void cftmdl(int32_t n, int32_t l, float* a, const float* w) {
    int32_t m = l << 2;
    for (int32_t j = 0; j < l; j += 2) {  // block 0: direct
        int32_t j1 = j + l, j2 = j1 + l, j3 = j2 + l;
        float x0r = a[j] + a[j1], x0i = a[j + 1] + a[j1 + 1];
        float x1r = a[j] - a[j1], x1i = a[j + 1] - a[j1 + 1];
        float x2r = a[j2] + a[j3], x2i = a[j2 + 1] + a[j3 + 1];
        float x3r = a[j2] - a[j3], x3i = a[j2 + 1] - a[j3 + 1];
        a[j] = x0r + x2r; a[j + 1] = x0i + x2i;
        a[j2] = x0r - x2r; a[j2 + 1] = x0i - x2i;
        a[j1] = x1r - x3i; a[j1 + 1] = x1i + x3r;
        a[j3] = x1r + x3i; a[j3 + 1] = x1i - x3r;
    }
    float c = w[2];
    for (int32_t j = m; j < l + m; j += 2) {  // block 4l: special rotations
        int32_t j1 = j + l, j2 = j1 + l, j3 = j2 + l;
        float x0r = a[j] + a[j1], x0i = a[j + 1] + a[j1 + 1];
        float x1r = a[j] - a[j1], x1i = a[j + 1] - a[j1 + 1];
        float x2r = a[j2] + a[j3], x2i = a[j2 + 1] + a[j3 + 1];
        float x3r = a[j2] - a[j3], x3i = a[j2 + 1] - a[j3 + 1];
        a[j] = x0r + x2r; a[j + 1] = x0i + x2i;
        a[j2] = x2i - x0i; a[j2 + 1] = x0r - x2r;
        float u1r = x1r - x3i, u1i = x1i + x3r;
        float d1 = u1r - u1i, s1 = u1r + u1i;
        a[j1] = c * d1; a[j1 + 1] = c * s1;
        float u3r = x3i + x1r, z = x3r - x1i;
        float d3 = z - u3r, s3 = z + u3r;
        a[j3] = c * d3; a[j3 + 1] = c * s3;
    }
    int32_t k1 = 0, m2 = 2 * m;
    for (int32_t k = m2; k < n; k += m2) {
        k1 += 2;
        int32_t k2 = 2 * k1;
        float v1r = w[k1], v1i = w[k1 + 1];
        float v2r = w[k2], v2i = w[k2 + 1];
        float t = v1i + v1i;
        float tv2i = t * v2i, tv2r = t * v2r;
        float v3r = v2r - tv2i, v3i = tv2r - v2i;
        for (int32_t j = k; j < l + k; j += 2) {
            int32_t j1 = j + l, j2 = j1 + l, j3 = j2 + l;
            float x0r = a[j] + a[j1], x0i = a[j + 1] + a[j1 + 1];
            float x1r = a[j] - a[j1], x1i = a[j + 1] - a[j1 + 1];
            float x2r = a[j2] + a[j3], x2i = a[j2 + 1] + a[j3 + 1];
            float x3r = a[j2] - a[j3], x3i = a[j2 + 1] - a[j3 + 1];
            a[j] = x0r + x2r; a[j + 1] = x0i + x2i;
            float u2r = x0r - x2r, u2i = x0i - x2i;   // rotated by V1
            { float p1 = v1r * u2r, p2 = v1i * u2i, p3 = v1r * u2i, p4 = v1i * u2r; a[j2] = p1 - p2; a[j2 + 1] = p3 + p4; }
            float u1r = x1r - x3i, u1i = x1i + x3r;   // rotated by V2
            { float p1 = v2r * u1r, p2 = v2i * u1i, p3 = v2r * u1i, p4 = v2i * u1r; a[j1] = p1 - p2; a[j1 + 1] = p3 + p4; }
            float u3r = x1r + x3i, u3i = x1i - x3r;   // rotated by V3
            { float p1 = v3r * u3r, p2 = v3i * u3i, p3 = v3r * u3i, p4 = v3i * u3r; a[j3] = p1 - p2; a[j3 + 1] = p3 + p4; }
        }
        float w2r = w[k2 + 2], w2i = w[k2 + 3];
        float t2 = v1r + v1r;
        float tw2i = t2 * w2i, tw2r = t2 * w2r;
        float w3r = w2r - tw2i, w3i = tw2r - w2i;
        for (int32_t j = k + m; j < l + (k + m); j += 2) {
            int32_t j1 = j + l, j2 = j1 + l, j3 = j2 + l;
            float x0r = a[j] + a[j1], x0i = a[j + 1] + a[j1 + 1];
            float x1r = a[j] - a[j1], x1i = a[j + 1] - a[j1 + 1];
            float x2r = a[j2] + a[j3], x2i = a[j2 + 1] + a[j3 + 1];
            float x3r = a[j2] - a[j3], x3i = a[j2 + 1] - a[j3 + 1];
            a[j] = x0r + x2r; a[j + 1] = x0i + x2i;
            float u2r = x0r - x2r, u2i = x0i - x2i;
            { float nv1i = -v1i; float p1 = nv1i * u2r, p2 = v1r * u2i, p3 = v1r * u2r, p4 = v1i * u2i; a[j2] = p1 - p2; a[j2 + 1] = p3 - p4; }
            float u1r = x1r - x3i, u1i = x1i + x3r;
            { float p1 = w2r * u1r, p2 = w2i * u1i, p3 = w2r * u1i, p4 = w2i * u1r; a[j1] = p1 - p2; a[j1 + 1] = p3 + p4; }
            float u3r = x1r + x3i, u3i = x1i - x3r;
            { float p1 = w3r * u3r, p2 = w3i * u3i, p3 = w3r * u3i, p4 = w3i * u3r; a[j3] = p1 - p2; a[j3 + 1] = p3 + p4; }
        }
    }
}

// §5.2 complex driver
void cftfsub(int32_t n, float* a, const float* w) {
    int32_t l = 2;
    if (n > 8) {
        cftmdl(n, 2, a, w);
        l = 8;
        while ((l << 2) < n) { cftmdl(n, l, a, w); l <<= 2; }
    }
    if ((l << 2) == n) {
        for (int32_t j = 0; j < l; j += 2) {
            int32_t j1 = j + l, j2 = j1 + l, j3 = j2 + l;
            float x0r = a[j] + a[j1], x0i = a[j + 1] + a[j1 + 1];
            float x1r = a[j] - a[j1], x1i = a[j + 1] - a[j1 + 1];
            float x2r = a[j2] + a[j3], x2i = a[j2 + 1] + a[j3 + 1];
            float x3r = a[j2] - a[j3], x3i = a[j2 + 1] - a[j3 + 1];
            a[j] = x0r + x2r; a[j + 1] = x0i + x2i;
            a[j2] = x0r - x2r; a[j2 + 1] = x0i - x2i;
            a[j1] = x1r - x3i; a[j1 + 1] = x1i + x3r;
            a[j3] = x1r + x3i; a[j3 + 1] = x1i - x3r;
        }
    } else {
        for (int32_t j = 0; j < l; j += 2) {
            int32_t j1 = j + l;
            float x0r = a[j] - a[j1], x0i = a[j + 1] - a[j1 + 1];
            a[j] = a[j] + a[j1]; a[j + 1] = a[j + 1] + a[j1 + 1];
            a[j1] = x0r; a[j1 + 1] = x0i;
        }
    }
}

// §5.1 real postprocessing
void rftfsub(int32_t n, float* a, int32_t nc, const float* c) {
    int32_t h = n >> 1, stride = 2 * nc / h, k = 0;
    for (int32_t j = 2; j < h; j += 2) {
        int32_t q = n - j;
        k += stride;
        float u = 0.5f - c[nc - k], v = c[k];
        float x = a[j] - a[q], y = a[j + 1] + a[q + 1];
        float p1 = x * u, p2 = y * v, p3 = x * v, p4 = y * u;
        float r = p1 - p2, s = p3 + p4;
        a[j] = a[j] - r; a[j + 1] = a[j + 1] - s;
        a[q] = a[q] + r; a[q + 1] = a[q + 1] - s;
    }
}

void RealFFT::init(Arena& ar, int32_t len) {
    L = len; nw = 0; nc = 0;
    w = ar.arr<float>(len / 2 + 4);
    ip = ar.arr<int32_t>(len / 2 + 4);
}
void RealFFT::makewt(int32_t q) {
    if (q > 2) {
        int32_t m = q / 2;
        float delta = m_atanf(1.0f) / (float)m;
        w[0] = 1.0f; w[1] = 0.0f;
        float mm = (float)m * delta;
        w[m] = m_cosf(mm); w[m + 1] = w[m];
        for (int32_t j = 2; j < m; j += 2) {
            float theta = (float)j * delta;
            float x = m_cosf(theta), y = m_sinf(theta);
            w[j] = x; w[j + 1] = y; w[q - j] = y; w[q - j + 1] = x;
        }
        if (m > 2) bitrv2(q, ip, w);
    }
}
void RealFFT::makect(int32_t q, float* c) {
    if (q > 1) {
        int32_t m = q / 2;
        float delta = m_atanf(1.0f) / (float)m;
        float mm = (float)m * delta;
        c[0] = m_cosf(mm);
        c[m] = 0.5f * c[0];
        for (int32_t j = 1; j < m; j++) {
            float theta = (float)j * delta;
            c[j] = 0.5f * m_cosf(theta);
            c[q - j] = 0.5f * m_sinf(theta);
        }
    }
}
void RealFFT::positive(float* a) {
    int32_t Q = L / 4;
    if (4 * nw < L) { nw = Q; nc = 1; makewt(nw); }
    if (4 * nc < L) { nc = Q; makect(nc, w + nw); }
    if (L > 4) { bitrv2(L, ip, a); cftfsub(L, a, w); rftfsub(L, a, nc, w + nw); }
    else if (L == 4) cftfsub(L, a, w);
    float d = a[0];
    a[0] = a[1] + d;
    a[1] = d - a[1];
}

// ================================================================== §5.1 ERB mappings
float ErbOf(float hz) {
    float x = hz > 0.0f ? hz : 0.0f;
    float t = 0.0043680001981556416f * x;
    float u = 1.0f + t;
    float l = m_log10f(u);
    return 21.36553955078125f * l;
}
float HzOfErb(float e) {
    float x = e > 0.0f ? e : 0.0f;
    float t = 0.04680434241890907f * x;
    float p = m_powf(10.0f, t);
    float d = p - 1.0f;
    return d * 228.93771362304688f;
}

// ================================================================== §3.1 / §5 main spectrum
static int32_t geomFactor(float Fs, float f) {
    float p = Fs * f;
    return (int32_t)roundEven64((double)p);
}
void MainSpectrum::init(Arena& ar, float fs) {
    Fs = fs;
    n = pow2Nearest(geomFactor(Fs, .09287981688976288f));
    h = pow2Nearest(geomFactor(Fs, .02321995422244072f));
    L = 2 * n;
    float e0 = ErbOf(65.0f);
    float binsPerHz = (float)L / Fs;
    float top = (e0 + 27.5f) + 1.0f;
    float hzTop = HzOfErb(top);
    float prod = hzTop * binsPerHz;
    int32_t m = (int32_t)m_floor((double)prod) + 1;
    M = m < L / 2 ? m : L / 2;
    float fLow = HzOfErb(e0 - 1.0f);
    float pl = fLow * binsPerHz;
    int32_t l0 = (int32_t)m_floor((double)pl) + 1;
    lo0 = l0 < 0 ? 0 : (l0 > M - 1 ? M - 1 : l0);
    window = ar.arr<float>(n);
    scratch = ar.arr<float>(L);
    // managed window override (type 0, segment 0)
    const float alpha = 0.5400000214576721f;
    float beta = 1.0f - alpha;
    float denom = (float)(int32_t)(n - 1);
    for (int32_t t = 0; t < n; t++) {
        double theta = ((double)(float)t * 6.283185307179586) / (double)denom;
        float c = (float)m_cos(theta);
        float cb = c * beta;
        window[t] = alpha - cb;
    }
    fft.init(ar, L);
}
void MainSpectrum::magnitude(const float* frame, float* out) {
    float* s = scratch;
    for (int32_t i = 0; i < n; i++) s[i] = frame[i] * window[i];
    for (int32_t i = n; i < L; i++) s[i] = 0.0f;
    fft.positive(s);
    float scale = 1.0f / (float)L;
    for (int32_t i = 0; i < L; i++) s[i] = s[i] * scale;
    for (int32_t i = 3; i < L; i += 2) s[i] = -s[i];
    out[0] = fabs32(s[0]);
    for (int32_t k = 1; k < M; k++) {
        float re = s[2 * k], im = s[2 * k + 1];
        float rr = re * re, ii = im * im;
        out[k] = m_sqrtf(rr + ii);
    }
    for (int32_t i = 0; i < lo0 - 1; i++) out[i] = 0.0f;  // clears [0, lo0-1)
}

// ================================================================== §6.3 rank history
void RankHistory::init(Arena& ar, int32_t c) {
    cap = c;
    value = ar.arr<float>(c); power = ar.arr<float>(c); seq = ar.arr<uint32_t>(c); order = ar.arr<int32_t>(c);
    clear();
}
void RankHistory::clear() { count = 0; cursor = 0; next = 0; }
void RankHistory::insert(float v, float p) {
    int32_t slot = cursor;
    if (count == cap) {  // evict the oldest record (it sits at the cursor) by identity
        int32_t pos = 0;
        while (order[pos] != slot) pos++;
        for (int32_t i = pos; i < count - 1; i++) order[i] = order[i + 1];
        count--;
    }
    value[slot] = v; power[slot] = p; seq[slot] = next++;
    cursor = (cursor + 1) % cap;
    // ascending value order, after all existing equal values
    int32_t at = count;
    while (at > 0 && value[order[at - 1]] > v) { order[at] = order[at - 1]; at--; }
    order[at] = slot;
    count++;
}
float RankHistory::rankValue(float q, float T) const {
    int32_t c = 0;
    for (int32_t i = 0; i < count; i++) if (power[order[i]] > T) c++;
    if (c == 0) return 0.0f;
    float q1 = q < 0.0f ? 0.0f : (q > 1.0f ? 1.0f : q);
    float cm1 = (float)(c - 1);
    int32_t rank = roundAway(cm1 * q1);
    int32_t e = 0;
    for (int32_t i = 0; i < count; i++)
        if (power[order[i]] > T) { if (e == rank) return value[order[i]]; e++; }
    return 0.0f;
}

// ================================================================== §6 / §7 canceller
void Canceller::init(Arena& ar, float fs, int32_t len, int32_t m) {
    Fs = fs; L = len; M = m;
    float lastHz = ((float)(M - 1) * Fs) / (float)L;
    float q = (lastHz - 150.0f) / 150.0f;
    B = (int32_t)m_floor((double)q);
    edgeHz = ar.arr<float>(B + 1); centerHz = ar.arr<float>(B);
    low = ar.arr<int32_t>(B); high = ar.arr<int32_t>(B); centerBin = ar.arr<int32_t>(B);
    for (int32_t j = 0; j <= B; j++) { float jj = (float)j * 150.0f; edgeHz[j] = 150.0f + jj; }
    float binsPerHz = (float)L / Fs;
    for (int32_t j = 0; j < B; j++) {
        float s = edgeHz[j] + edgeHz[j + 1];
        centerHz[j] = s / 2.0f;
        low[j] = roundAway(binsPerHz * edgeHz[j]);
        high[j] = roundAway(binsPerHz * edgeHz[j + 1]);
        centerBin[j] = roundAway(binsPerHz * centerHz[j]);
    }
    U = ar.arr<float>(B); g = ar.arr<float>(B); noise = ar.arr<float>(B);
    micBandRms = ar.arr<float>(B); leakBandRms = ar.arr<float>(B);
    micEnergy = ar.arr<float>((size_t)B * 50); playEnergy = ar.arr<float>((size_t)B * 50);
    resp = ar.arr<RankHistory>(B); noiseHist = ar.arr<RankHistory>(B);
    for (int32_t j = 0; j < B; j++) { resp[j].init(ar, 100); noiseHist[j].init(ar, 50); }
    interp = ar.arr<float>(M); leak = ar.arr<float>(M); levelResidual = ar.arr<float>(M);
    sortScratch = ar.arr<float>(B); bandScratch = ar.arr<float>(M);
    z = 0; evenPhase = true;
}
void Canceller::resetResponseAdaptation() {
    for (int32_t j = 0; j < B; j++) {
        resp[j].clear(); noiseHist[j].clear();
        g[j] = 0.0f; noise[j] = 0.0f; U[j] = 0.0f;
    }
    for (int32_t i = 0; i < B * 50; i++) { micEnergy[i] = 0.0f; playEnergy[i] = 0.0f; }
    // z, evenPhase, interp/leak scratch, micBandRms and leakBandRms are retained (§10)
}
float Canceller::cancel(const float* A, const float* P, float* W) {
    if (cMain <= 0.0f) {
        for (int32_t b = 0; b < M; b++) W[b] = A[b];
        float ss = SumSquares(A, M);
        return m_sqrtf(ss / (float)M);
    }
    int32_t sel = evenPhase ? 0 : 1;
    // 1. selected microphone energy (and optional noise, dormant at bg = 0)
    for (int32_t j = sel; j < B; j += 2) {
        int32_t d = high[j] - low[j];
        float* row = micEnergy + (size_t)j * 50;
        row[z] = SumSquares(A + low[j], d) / (float)d;
        float se = SumElements(row, 50);
        micBandRms[j] = m_sqrtf(se / 50.0f);
        if (bg > 0.0f) {
            // optional background branch: local equations only; connected ordering unresolved (U04). Not enabled.
        }
    }
    // 2. all-band response
    for (int32_t j = 0; j < B; j++) {
        int32_t p = low[j];
        for (int32_t k = low[j] + 1; k < high[j]; k++) if (P[k] > P[p]) p = k;
        float peakPower = P[p] * P[p];
        float alpha = peakPower > U[j] ? .88f : .994f;
        float oneMinus = 1.0f - alpha;
        float t1 = oneMinus * peakPower, t2 = alpha * U[j];
        U[j] = t1 + t2;
        float T = .08f * U[j];
        if (peakPower > T) {
            float nb = noise[j] * bg;
            float removedNoise = nb * noise[j];
            float aa = A[p] * A[p];
            float numerator = m_sqrtf(fmax0(aa - removedNoise));
            float den = EPS_C() + P[p];
            float response = numerator / den;
            resp[j].insert(response, peakPower);
        }
        g[j] = 1.39f * resp[j].rankValue(.25f, T);
    }
    // 3. selected playback diagnostics with the current uncapped gains
    for (int32_t j = sel; j < B; j += 2) {
        int32_t d = high[j] - low[j];
        float* row = playEnergy + (size_t)j * 50;
        row[z] = SumSquares(P + low[j], d) / (float)d;
        float se = SumElements(row, 50);
        float r = m_sqrtf(se / 50.0f);
        leakBandRms[j] = r * g[j];
    }
    // 4. median cap (unweighted rank, upper central value for even B)
    for (int32_t j = 0; j < B; j++) sortScratch[j] = g[j];
    for (int32_t i = 1; i < B; i++) {
        float v = sortScratch[i]; int32_t k = i;
        while (k > 0 && sortScratch[k - 1] > v) { sortScratch[k] = sortScratch[k - 1]; k--; }
        sortScratch[k] = v;
    }
    float median = sortScratch[roundAway((float)(B - 1) * .5f)];
    float cap = 8.0f * median;
    for (int32_t j = 0; j < B; j++) g[j] = fmin2(g[j], cap);
    // 5. interpolation (constant endpoints) and leakage
    interpolate(g, centerBin, B, M, interp);
    for (int32_t b = 0; b < M; b++) leak[b] = P[b] * interp[b];
    // 6. energy position and parity
    if (evenPhase) z = (z + 1) % 50;
    evenPhase = !evenPhase;
    // 7. scalar level with cLevel, then the working spectrum with cMain
    return outputStage(A, leak, M, cMain, cLevel, W, levelResidual);
}
void interpolate(const float* g, const int32_t* centerBin, int32_t B, int32_t M, float* out) {
    for (int32_t b = 0; b < centerBin[0] && b < M; b++) out[b] = g[0];
    for (int32_t j = 0; j + 1 < B; j++) {
        int32_t left = centerBin[j], right = centerBin[j + 1];
        if (right <= left) continue;  // duplicate or reversed centres: no writes, no division
        float slope = (g[j + 1] - g[j]) / (float)(right - left);
        int32_t b0 = left > 0 ? left : 0, b1 = right < M ? right : M;
        for (int32_t b = b0; b < b1; b++) { float o = (float)(b - left) * slope; out[b] = o + g[j]; }
    }
    for (int32_t b = centerBin[B - 1] > 0 ? centerBin[B - 1] : 0; b < M; b++) out[b] = g[B - 1];
}
float outputStage(const float* A, const float* leak, int32_t M, float cMain, float cLevel, float* W, float* residual) {
    for (int32_t b = 0; b < M; b++) { float s = cLevel * leak[b]; residual[b] = fmax0(A[b] - s); }
    float ss = SumSquares(residual, M);
    float level = m_sqrtf(ss / (float)M);
    for (int32_t b = 0; b < M; b++) { float s = cMain * leak[b]; W[b] = fmax0(A[b] - s); }
    return level;
}
int32_t playSlot(int32_t v32, int32_t Rp) { return (int32_t)((uint64_t)(int64_t)v32 % (uint64_t)Rp); }

// ================================================================== §8 latency estimator
void Latency::init(Arena& ar, float fs, double maxDeviceRoundTrip) {
    Fs = fs;
    float rr = Fs * .004999999888241291f;
    N = pow2Nearest(roundAway(rr));
    H = N / 2;
    float fm = ((float)(H - 1) * Fs) / (float)N;
    Fmax = fm < 20000.0f ? fm : 20000.0f;
    expMin = .00580498855561018f;
    float maxLatency = (float)(maxDeviceRoundTrip + .005804988662131519);
    expMax = maxLatency;
    float qa = (maxLatency + .05000000074505806f) * Fs;
    Q = roundAway(qa / (float)H);
    float ra = (Fs * .10000000149011612f) / (float)H;
    Rm = (int32_t)m_ceil((double)ra) + K;
    Rp = Rm + Q;
    float hl = (float)H / (Fs * 2.0f);
    leak = m_powf(.5f, hl);
    settleNs = (int64_t)((double)(2.0f + 2.0f) * 1e9);
    maxChange = .04f; prevLag = 0.0f; lastBad = INT64_MIN;
    // window: binary64 cosine, then scaled by 2N in float
    window = ar.arr<float>(N);
    float twoN = (float)(2 * N);
    for (int32_t i = 0; i < N; i++) {
        double base = N == 1 ? 1.0 : .54 - .45999999999999996 * m_cos((6.283185307179586 * i) / (double)(N - 1));
        window[i] = (float)base * twoN;
    }
    // ERB band boundaries
    float emin = ErbOf(300.0f), emax = ErbOf(Fmax);
    float step = (emax - emin) / 10.0f;
    for (int32_t j = 0; j <= 10; j++) {
        float e = emin + (float)j * step;
        float hz = HzOfErb(e);
        float num = hz * (float)N;
        boundary[j] = roundAway(num / Fs);
    }
    J = boundary[10];
    frame = ar.arr<float>(N); mag = ar.arr<float>(J > 0 ? J : 1); diff = ar.arr<float>(J > 0 ? J : 1);
    fft.init(ar, N);
    LatencyStream* ss[2] = {&mic, &play};
    int32_t caps[2] = {Rm, Rp};
    for (int s = 0; s < 2; s++) {
        LatencyStream& st = *ss[s];
        st.R = caps[s]; st.fill = 0; st.latest = 0; st.directBand = 0;
        st.buf = ar.arr<float>(N); st.saved = ar.arr<float>(N); st.prev = ar.arr<float>(J);
        st.F = ar.arr<float>((size_t)st.R * 10); st.mu = ar.arr<float>((size_t)st.R * 10); st.V = ar.arr<float>(st.R);
        st.processed = ar.arr<uint8_t>(st.R);
    }
    for (int32_t i = 0; i < Rm; i++) mic.processed[i] = 1;
    for (int32_t i = 0; i < Rp; i++) play.processed[i] = 1;  // not specified; playback flags are never read
    D = ar.arr<float>((size_t)Rm * Rp); E = ar.arr<float>((size_t)Rm * Rp);
    num = ar.arr<float>(Q); den = ar.arr<float>(Q); corr = ar.arr<float>(Q);
    resetCorrelations();
}
void Latency::resetCorrelations() { for (int32_t i = 0; i < Q; i++) { num[i] = 0.0f; den[i] = EPS_L(); } }
void Latency::feature(LatencyStream& s, float* out10) {
    for (int32_t i = 0; i < N; i++) frame[i] = s.buf[i] * window[i];
    fft.positive(frame);
    float scale = 1.0f / (float)N;
    for (int32_t i = 0; i < N; i++) frame[i] = frame[i] * scale;
    for (int32_t i = 3; i < N; i += 2) frame[i] = -frame[i];
    if (J > 0) mag[0] = fabs32(frame[0]);
    for (int32_t k = 1; k < J; k++) { float re = frame[2 * k], im = frame[2 * k + 1]; float rr = re * re, ii = im * im; mag[k] = m_sqrtf(rr + ii); }
    for (int32_t k = 0; k < J; k++) {
        float weighted = mag[k] * (float)k;
        diff[k] = weighted - s.prev[k];
        s.prev[k] = weighted;
    }
    for (int32_t j = 0; j < 10; j++) {
        float ss = SumSquares(diff + boundary[j], boundary[j + 1] - boundary[j]);
        out10[j] = m_powf(ss, .25f);
    }
}
void Latency::addAudio(LatencyStream& s, bool isMic, const float* x, int32_t n) {
    int64_t keep = (int64_t)s.R * H;
    if (n > keep) { x += n - keep; n = (int32_t)keep; }
    int32_t src = 0;
    while (src < n) {
        int32_t k = N - s.fill; if (n - src < k) k = n - src;
        for (int32_t i = 0; i < k; i++) s.buf[s.fill + i] = x[src + i];
        s.fill += k; src += k;
        if (s.fill == N) {
            for (int32_t i = H; i < N; i++) s.saved[i - H] = s.buf[i];
            float f[10];
            feature(s, f);
            insertFeature(s, isMic, f);
            for (int32_t i = 0; i < N - H; i++) s.buf[i] = s.saved[i];
            s.fill = N - H;
        }
    }
}
void Latency::insertFeature(LatencyStream& s, bool isMic, const float* f10) {
    int32_t R = s.R, j = (s.latest + 1) % R;
    float* Fj = s.F + (size_t)j * 10;
    for (int b = 0; b < 10; b++) Fj[b] = f10[b];
    s.processed[j] = 0;
    s.latest = j;
    int32_t jk = ((j - K) % R + R) % R, j1 = ((j - 1) % R + R) % R;
    float* muj = s.mu + (size_t)j * 10;
    for (int b = 0; b < 10; b++) {
        float d = Fj[b] - s.F[(size_t)jk * 10 + b];
        float q = d / (float)K;
        muj[b] = q + s.mu[(size_t)j1 * 10 + b];
    }
    s.directBand = (s.directBand + 1) % 10;
    int32_t db = s.directBand;
    float sum = Fj[db];
    for (int32_t t = 1; t < K; t++) sum = sum + s.F[(size_t)(((j - t) % R + R) % R) * 10 + db];
    muj[db] = sum / (float)K;
    float V = 0.0f, dv[10];
    for (int32_t t = 0; t < K; t++) {
        const float* Ft = s.F + (size_t)(((j - t) % R + R) % R) * 10;
        for (int b = 0; b < 10; b++) dv[b] = Ft[b] - muj[b];
        float term = Dot(dv, dv, 10);
        V = t == 0 ? term : V + term;
    }
    s.V[j] = V;
    if (isMic) {
        for (int32_t p = 0; p < Rp; p++) {
            D[(size_t)j * Rp + p] = Dot(mic.F + (size_t)j * 10, play.F + (size_t)p * 10, 10);
            E[(size_t)j * Rp + p] = Dot(mic.mu + (size_t)j * 10, play.F + (size_t)p * 10, 10);
        }
    } else {
        for (int32_t m = 0; m < Rm; m++) {
            D[(size_t)m * Rp + j] = Dot(mic.F + (size_t)m * 10, play.F + (size_t)j * 10, 10);
            E[(size_t)m * Rp + j] = Dot(mic.mu + (size_t)m * 10, play.F + (size_t)j * 10, 10);
        }
    }
}
void Latency::processSlot(int32_t m, int32_t o) {
    int32_t age = ((Rm - m + mic.latest) % Rm + Rm) % Rm;
    float act = SumElements(play.mu + (size_t)play.latest * 10, 10);
    if (act >= EPS_L()) {
        for (int32_t lag = 0; lag < Q; lag++) { num[lag] = num[lag] * leak; den[lag] = den[lag] * leak; }
        float oneMinus = 1.0f - leak;
        for (int32_t lag = 0; lag < Q; lag++) {
            int32_t v32 = (int32_t)(Rp - age - lag + play.latest + o);
            int32_t p = playSlot(v32, Rp);
            if (o - age - lag <= 0) {
                float C = 0.0f;
                for (int32_t t = 0; t < K; t++) {
                    int32_t mm = ((m - t) % Rm + Rm) % Rm, pp = ((p - t) % Rp + Rp) % Rp;
                    float d = D[(size_t)mm * Rp + pp] - E[(size_t)m * Rp + pp];
                    C = C + d;
                }
                float add = oneMinus * C;
                num[lag] = num[lag] + add;
                float vv = mic.V[m] * play.V[p];
                float dvv = m_sqrtf(vv);
                float addd = oneMinus * dvv;
                den[lag] = den[lag] + addd;
                if (den[lag] < EPS_L()) den[lag] = EPS_L();
            }
        }
    }
    mic.processed[m] = 1;
}
int32_t Latency::offsetFrames(int64_t micTimeNs, int64_t playTimeNs) const {
    int64_t tm = micTimeNs - (int64_t)(((double)mic.fill / (double)Fs) * 1e9);
    int64_t tp = playTimeNs - (int64_t)(((double)play.fill / (double)Fs) * 1e9);
    int32_t d = (int32_t)(((double)(tm - tp) / 1e9) * (double)Fs);
    return roundAway((float)d / (float)H);
}
Latency::Result Latency::update(int64_t micTimeNs, int64_t playTimeNs) {
    int32_t o = offsetFrames(micTimeNs, playTimeNs);
    // outstanding microphone slots, oldest first (bounded chronological contract; full-ring overwrite is U05)
    int32_t cnt = 0, s = mic.latest;
    while (cnt < Rm && !mic.processed[s]) { cnt++; s = (s - 1 + Rm) % Rm; }
    for (int32_t i = cnt - 1; i >= 0; i--) processSlot(((mic.latest - i) % Rm + Rm) % Rm, o);
    // candidate
    int32_t best = 0;
    for (int32_t lag = 0; lag < Q; lag++) corr[lag] = num[lag] / den[lag];
    for (int32_t lag = 1; lag < Q; lag++) if (corr[lag] > corr[best]) best = lag;
    float rel = corr[best];
    float lag = (float)(best * H) / Fs;
    int32_t code = 0;
    float change = lag - prevLag;
    if (rel < .15000000596046448f) code = 1;
    else if (fabs32(change) > .03999999910593033f) code = 2;
    else if (lag < expMin) code = 4;
    else if (lag > expMax) code = 5;
    if (code) lastBad = micTimeNs;
    if (code == 0 && micTimeNs < lastBad + settleNs) code = 3;
    if (code && rel > 0.0f) rel = -rel;
    prevLag = lag;
    return Result{lag, rel, code};
}

// ================================================================== §3.2 / §4.1 aligner
void Aligner::init(Arena& ar, float fs, int32_t frameN, Latency* lat) {
    Fs = fs; n = frameN; latency = lat;
    R = n + (int32_t)roundEven64((double)Fs);
    left = ar.arr<float>(R); right = ar.arr<float>(R); mono = ar.arr<float>(R); aligned = ar.arr<float>(n);
    w = 0;
}
bool Aligner::write(const float* l, const float* r, int32_t s, int64_t tpNs, float* mix) {
    if (s <= 0 || s > R) return false;  // ordinary bounded write only (U02)
    for (int32_t i = 0; i < s; i++) { left[(w + i) % R] = l[i]; right[(w + i) % R] = r[i]; }
    for (int32_t i = 0; i < s; i++) mix[i] = l[i] + r[i];  // sum, not average; caller inputs untouched
    for (int32_t i = 0; i < s; i++) mono[(w + i) % R] = mix[i];
    w = (w + s) % R;
    latestTp = tpNs;
    if (latency) latency->addAudio(latency->play, false, mix, s);
    return true;
}
bool Aligner::align(int64_t tmNs, int64_t roundTripTicks) {
    int64_t diffTicks = (tmNs - latestTp) / 100;  // DSP ns -> 100 ns ticks
    int64_t correction = diffTicks - (roundTripTicks + 20000);
    double lowerSec = -(double)(R - n - 1) / (double)Fs;
    int64_t lower = (int64_t)(lowerSec * 1e7);  // the exact TimeSpan constructor at this bound is unresolved (U02)
    if (correction < lower) { correction = lower; pastUnderflow++; pastUnderflowTotal++; }
    if (correction > 0) { correction = 0; futureUnavailable++; futureUnavailableTotal++; }
    if (pastUnderflow > 1000) pastUnderflow = 0;
    if (futureUnavailable > 1000) futureUnavailable = 0;
    double seconds64 = (double)correction / 1e7;  // TimeSpan.TotalSeconds
    float s32 = (float)seconds64;
    float samples32 = s32 * Fs;
    int32_t delta = (int32_t)roundEven64((double)samples32);
    int32_t origin = (int32_t)((((int64_t)R + delta - n + w) % R + R) % R);
    for (int32_t i = 0; i < n; i++) aligned[i] = mono[(origin + i) % R];
    return true;
}
void Aligner::reset() {
    for (int32_t i = 0; i < R; i++) { left[i] = 0.0f; right[i] = 0.0f; mono[i] = 0.0f; }
    for (int32_t i = 0; i < n; i++) aligned[i] = 0.0f;
    w = 0;
    if (latency) latency->resetAudioBuffers();
}

// ================================================================== §9.2 managed estimate handler
void EstimateHandler::init(Arena& ar, int64_t Tticks) {
    T = Tticks;
    double Ts = (double)T / 1e7;
    cap = (int32_t)(2 * roundEven64(15.0 / Ts) + 1);
    delay = ar.arr<float>(cap); rel = ar.arr<float>(cap); scratch = ar.arr<double>(cap);
    reset();
}
void EstimateHandler::reset() { count = 0; index = -1; hasEstimate = false; estimateTicks = 0; aggregate = 0.0f; lastRecordedNs = INT64_MIN; }
static double medianOf(double* x, int32_t n) {
    for (int32_t i = 1; i < n; i++) { double v = x[i]; int32_t k = i; while (k > 0 && x[k - 1] > v) { x[k] = x[k - 1]; k--; } x[k] = v; }
    return (n & 1) ? x[n / 2] : (x[n / 2 - 1] + x[n / 2]) * .5;
}
void EstimateHandler::report(int64_t delayTicks, float r, float threshold, bool aud, int64_t nowNs) {
    audible = aud;  // published before the reliability rejection
    if (r != r || r < threshold) return;
    if (count < 3 || !hasEstimate) { hasEstimate = true; estimateTicks = delayTicks; aggregate = 0.0f; }
    if (lastRecordedNs != INT64_MIN && (nowNs - lastRecordedNs) / 100 < T) return;
    lastRecordedNs = nowNs;
    index = (index + 1) % cap;
    delay[index] = (float)((double)delayTicks / 1e7);
    rel[index] = r;
    if (count < cap) count++;
    if (count >= 3) {
        for (int32_t i = 0; i < count; i++) scratch[i] = (double)delay[i];
        double md = medianOf(scratch, count);
        for (int32_t i = 0; i < count; i++) scratch[i] = (double)rel[i];
        double mr = medianOf(scratch, count);
        estimateTicks = (int64_t)(md * 1e7);
        aggregate = (float)mr;
    }
}

// ================================================================== engine
bool Engine::configure(void* mem, size_t bytes, float fs, double maxDeviceRoundTrip) {
    arena.base = (unsigned char*)mem; arena.cap = bytes; arena.used = 0;
    Fs = fs;
    spec.init(arena, Fs);
    canc.init(arena, Fs, spec.L, spec.M);
    lat.init(arena, Fs, maxDeviceRoundTrip);  // generic .35 s; the spec names .87 s for Android
    align.init(arena, Fs, spec.n, &lat);
    est.init(arena, 10000000);
    A = arena.arr<float>(spec.M); P = arena.arr<float>(spec.M); W = arena.arr<float>(spec.M);
    frame = arena.arr<float>(spec.n); mixScratch = arena.arr<float>(align.R);
    return W != nullptr && mixScratch != nullptr;
}

}  // namespace xt
