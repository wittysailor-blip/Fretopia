// Elementary functions for the crosstalk engine, written in plain binary64 arithmetic so the host build and the
// WebAssembly build (no libc) give the same bits. The float versions evaluate in binary64 and round once to binary32.
// §2.1: the reference's CRT functions are an unresolved dependency (U09); these are stand-ins, not bit copies of it.
#include "xt.h"

namespace xt {

static inline uint64_t dbits(double x) { uint64_t u; __builtin_memcpy(&u, &x, 8); return u; }
static inline double bitsd(uint64_t u) { double x; __builtin_memcpy(&x, &u, 8); return x; }

static const double LN2_HI = 6.93147180369123816490e-01, LN2_LO = 1.90821492927058770002e-10;

static double xlog(double x) {
    if (!(x > 0)) return x == 0 ? -__builtin_inf() : __builtin_nan("");
    if (x == __builtin_inf()) return x;
    int e = 0;
    if (x < 2.2250738585072014e-308) { x *= 18014398509481984.0; e = -54; }  // subnormal: scale by 2^54
    uint64_t u = dbits(x);
    e += (int)((u >> 52) & 0x7ff) - 1023;
    double m = bitsd((u & 0x000fffffffffffffULL) | 0x3ff0000000000000ULL);  // [1, 2)
    if (m > 1.4142135623730951) { m *= .5; e += 1; }
    double s = (m - 1.0) / (m + 1.0), s2 = s * s;
    double t = 1.0 / 25.0;
    t = t * s2 + 1.0 / 23.0; t = t * s2 + 1.0 / 21.0; t = t * s2 + 1.0 / 19.0; t = t * s2 + 1.0 / 17.0;
    t = t * s2 + 1.0 / 15.0; t = t * s2 + 1.0 / 13.0; t = t * s2 + 1.0 / 11.0; t = t * s2 + 1.0 / 9.0;
    t = t * s2 + 1.0 / 7.0; t = t * s2 + 1.0 / 5.0; t = t * s2 + 1.0 / 3.0; t = t * s2 + 1.0;
    double lm = 2.0 * s * t;
    return (double)e * LN2_HI + (lm + (double)e * LN2_LO);
}

static double xexp(double y) {
    if (y != y) return y;
    if (y > 709.78) return __builtin_inf();
    if (y < -745.2) return 0.0;
    double k = __builtin_rint(y / 6.93147180559945309417e-01);
    double r = (y - k * LN2_HI) - k * LN2_LO;
    double t = 1.0 / 6227020800.0;  // 1/13!
    static const double inv[13] = {1.0 / 479001600.0, 1.0 / 39916800.0, 1.0 / 3628800.0, 1.0 / 362880.0, 1.0 / 40320.0, 1.0 / 5040.0,
                                   1.0 / 720.0, 1.0 / 120.0, 1.0 / 24.0, 1.0 / 6.0, 1.0 / 2.0, 1.0, 1.0};
    for (int i = 0; i < 13; i++) t = t * r + inv[i];
    int n = (int)k;
    double scale = 1.0;
    if (n > 1000) { scale = bitsd((uint64_t)(1023 + 1000) << 52); n -= 1000; }
    if (n < -1000) { scale = bitsd((uint64_t)(1023 - 1000) << 52); n += 1000; }
    return t * scale * bitsd((uint64_t)(1023 + n) << 52);
}

// sin/cos on |r| <= pi/4 (Taylor series to r^25 and r^24)
static double ksin(double r) {
    double r2 = r * r;
    double q = 1.0 / 15511210043330985984000000.0;   // +1/25!
    q = q * r2 - 1.0 / 25852016738884976640000.0;    // -1/23!
    q = q * r2 + 1.0 / 51090942171709440000.0;       // +1/21!
    q = q * r2 - 1.0 / 121645100408832000.0;         // -1/19!
    q = q * r2 + 1.0 / 355687428096000.0;            // +1/17!
    q = q * r2 - 1.0 / 1307674368000.0;              // -1/15!
    q = q * r2 + 1.0 / 6227020800.0;                 // +1/13!
    q = q * r2 - 1.0 / 39916800.0;                   // -1/11!
    q = q * r2 + 1.0 / 362880.0;                     // +1/9!
    q = q * r2 - 1.0 / 5040.0;                       // -1/7!
    q = q * r2 + 1.0 / 120.0;                        // +1/5!
    q = q * r2 - 1.0 / 6.0;                          // -1/3!
    return r + r * (r2 * q);
}
static double kcos(double r) {
    double r2 = r * r;
    double q = 1.0 / 620448401733239439360000.0;   // 1/24!
    q = q * r2 - 1.0 / 1124000727777607680000.0;    // -1/22!
    q = q * r2 + 1.0 / 2432902008176640000.0;       // 1/20!
    q = q * r2 - 1.0 / 6402373705728000.0;          // -1/18!
    q = q * r2 + 1.0 / 20922789888000.0;            // 1/16!
    q = q * r2 - 1.0 / 87178291200.0;               // -1/14!
    q = q * r2 + 1.0 / 479001600.0;                 // 1/12!
    q = q * r2 - 1.0 / 3628800.0;                   // -1/10!
    q = q * r2 + 1.0 / 40320.0;                     // 1/8!
    q = q * r2 - 1.0 / 720.0;                       // -1/6!
    q = q * r2 + 1.0 / 24.0;                        // 1/4!
    double hz = .5 * r2, w = 1.0 - hz;
    return w + (((1.0 - w) - hz) + r2 * r2 * q);
}
// reduce x by multiples of pi/2 (Cody-Waite, three-part pi/2; plenty for the |x| < 1e4 used here)
static double reduce(double x, int* quadrant) {
    const double P1 = 1.57079632673412561417e+00, P2 = 6.07710050650619224932e-11, P3 = 2.02226624879595063154e-21;
    double k = __builtin_rint(x * 6.36619772367581382433e-01);
    *quadrant = (int)((int64_t)k & 3);
    return ((x - k * P1) - k * P2) - k * P3;
}
static double xcos(double x) {
    int q; double r = reduce(x, &q);
    switch (q) { case 0: return kcos(r); case 1: return -ksin(r); case 2: return -kcos(r); default: return ksin(r); }
}
static double xsin(double x) {
    int q; double r = reduce(x, &q);
    switch (q) { case 0: return ksin(r); case 1: return kcos(r); case 2: return -ksin(r); default: return -kcos(r); }
}
static double xatan(double x) {
    // atan by argument halving then series; only atan(1) is used by the engine, which is exact pi/4 here
    if (x == 1.0) return 7.85398163397448278999e-01;
    bool neg = x < 0; if (neg) x = -x;
    bool inv = x > 1; if (inv) x = 1.0 / x;
    double y = x;
    for (int i = 0; i < 3; i++) y = y / (1.0 + __builtin_sqrt(1.0 + y * y));  // atan x = 8 atan y
    double y2 = y * y, t = 0, sgn = 1;
    double terms[15];
    for (int k = 0; k < 15; k++) { terms[k] = sgn / (2 * k + 1); sgn = -sgn; }
    for (int k = 14; k >= 0; k--) t = t * y2 + terms[k];
    double r = 8.0 * y * t;
    if (inv) r = 1.57079632679489661923 - r;
    return neg ? -r : r;
}

float m_cosf(float x) { return (float)xcos((double)x); }
float m_sinf(float x) { return (float)xsin((double)x); }
float m_atanf(float x) { return (float)xatan((double)x); }
float m_powf(float a, float b) {
    if (b == 0.0f) return 1.0f;
    if (a == 0.0f) return b > 0 ? 0.0f : __builtin_inff();
    if (a < 0.0f) return __builtin_nanf("");
    return (float)xexp((double)b * xlog((double)a));
}
float m_log10f(float x) { return (float)(xlog((double)x) / 2.30258509299404568402); }
double m_cos(double x) { return xcos(x); }
double m_log(double x) { return xlog(x); }
double m_pow(double a, double b) {
    if (b == 0.0) return 1.0;
    if (a == 0.0) return b > 0 ? 0.0 : __builtin_inf();
    if (a < 0.0) return __builtin_nan("");
    return xexp(b * xlog(a));
}

}  // namespace xt
