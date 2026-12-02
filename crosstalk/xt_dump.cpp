// Runs one scripted session through the C entry points and prints every output as hex bits, so the host build and the
// WebAssembly build (tests/xt_wasm_test.js runs the same script) can be compared bit for bit.
#include <stdio.h>
#include <stdint.h>
#include <string.h>
extern "C" {
int xt_init(float, double); float* xt_buf(int); int xt_dim(int); void xt_mic_spectrum(); int xt_play_write(int, double);
int xt_align(double, double); float xt_cancel(); void xt_lat_add_mic(int); int xt_lat_update(double, double); float xt_lat_last(int);
}
static uint32_t st = 12345;
static float rnd() { st = st * 1664525u + 1013904223u; return (float)((st >> 8) & 0xffff) / 65536.0f - .5f; }
static unsigned bits(float f) { unsigned u; memcpy(&u, &f, 4); return u; }
static unsigned hashArr(const float* x, int n) { unsigned h = 2166136261u; for (int i = 0; i < n; i++) { h ^= bits(x[i]); h *= 16777619u; } return h; }
int main() {
    xt_init(44100.0f, .35);
    int M = xt_dim(3), n = xt_dim(0);
    for (int step = 0; step < 40; step++) {
        float *L = xt_buf(4), *R = xt_buf(5), *mic = xt_buf(6);
        for (int i = 0; i < 1024; i++) { L[i] = rnd(); R[i] = rnd() * .5f; }
        xt_play_write(1024, (step + 1) * 23219954.0);
        for (int i = 0; i < 1024; i++) mic[i] = rnd() * .3f + L[i] * .2f;
        xt_lat_add_mic(1024);
        int code = xt_lat_update((step + 1) * 23219954.0, (step + 1) * 23219954.0);
        float* fr = xt_buf(0);
        for (int i = 0; i < n; i++) fr[i] = rnd() * .4f;
        xt_mic_spectrum();
        xt_align((step + 1) * 23219954.0, 600000);
        float lev = xt_cancel();
        printf("%d %08x %08x %08x %08x %d %08x %08x\n", step, hashArr(xt_buf(1), M), hashArr(xt_buf(2), M), hashArr(xt_buf(3), M), bits(lev), code, bits(xt_lat_last(0)), bits(xt_lat_last(1)));
    }
    return 0;
}
