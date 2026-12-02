// Runs one scripted session through the C entry points and prints every output as hex bits, so the host build and the
// WebAssembly build (tests/xt_wasm_test.js runs the same script) can be compared bit for bit.
#include <stdio.h>
#include <stdint.h>
#include <string.h>
extern "C" {
int xt_init(float, double); float* xt_buf(int); int xt_dim(int); void xt_mic_spectrum(); int xt_play_write(int, double);
int xt_align(double, double); float xt_cancel(); void xt_lat_add_mic(int); int xt_lat_update(double, double); float xt_lat_last(int);
void xt_front_process(int); float* xt_front_buf(int); int xt_front_dim(int); float xt_front_level(int);
float xt_raw_rms(); void xt_notes_push(double, float, float); double xt_notes_stat(int); double* xt_ev_in(); double* xt_ev_out(); int xt_ev_eval();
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
        xt_front_process(step & 1);
        int N = xt_front_dim(1), K = xt_front_dim(2);
        xt_notes_push((step + 1) * 232200.0, lev, xt_raw_rms());
        double* in = xt_ev_in();
        const double open[6] = {64, 59, 55, 50, 45, 40};
        in[0] = 45 + (step * 7) % 30; in[1] = step % 6; for (int i = 0; i < 6; i++) in[2 + i] = open[i];
        in[8] = step % 4 == 3 ? 1 : 0; in[9] = (step - 2) * 232200.0; in[10] = 1500000; in[11] = step % 3 ? 2000000 : -1; in[12] = 1000000;
        in[13] = step % 5 == 0 ? 1200000 : -1; in[14] = -1; in[15] = 1; in[16] = step % 7 == 0; in[17] = step == 0; in[18] = step % 2; in[19] = 1300000; in[20] = 1;
        int acc = xt_ev_eval(); double* o = xt_ev_out();
        printf("%d %d %08x %08x %08x %08x %08x %d %08x %.0f %.0f %.0f || ", acc, (int)o[1], bits((float)o[2]), bits((float)o[3]), bits((float)o[4]), bits((float)o[7]), bits((float)o[10]), (int)o[12], bits((float)o[13]), o[14], o[15], xt_notes_stat(2));
        printf("%d %08x %08x %08x %08x %d %08x %08x | %08x %08x %08x %08x %08x %08x\n", step, hashArr(xt_buf(1), M), hashArr(xt_buf(2), M), hashArr(xt_buf(3), M), bits(lev), code, bits(xt_lat_last(0)), bits(xt_lat_last(1)),
               hashArr(xt_front_buf(20), N), hashArr(xt_front_buf(21), N), hashArr(xt_front_buf(22), K), hashArr(xt_front_buf(23), N), bits(xt_front_level(1)), bits(xt_front_level(2)));
    }
    return 0;
}
