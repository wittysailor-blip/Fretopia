// AAudio capture into a lock-free ring, drained from Kotlin (AAudioPcmSource) every 10 ms.
//
// The stream is opened low-latency, shared, PCM16, with an input preset (UNPROCESSED or VOICE_RECOGNITION: no noise
// suppression or gain control) and 1 or 2 channels. AAudio's data callback runs on a real-time thread: it only copies
// frames into the ring, never blocks and never allocates. The ring holds 131,072 frames (2.7 s at 48 kHz). If nobody
// drains it, the callback drops the newest frames. Each slot records its source position so the reader can
// skip a backlog and report exact gaps without exchanging a loss counter with the writer.
#include <jni.h>
#include <time.h>
#include <aaudio/AAudio.h>
#include <android/log.h>
#include <atomic>
#include <cstdint>
#include <cstring>
#include <vector>

#define TAG "PlayChordAAudio"

namespace {

struct Capture {
    AAudioStream* stream = nullptr;
    int32_t channels = 1;
    int32_t rate = 0;
    int32_t session = 0;
    uint64_t cap = 131072; // frames
    std::vector<int16_t> ring;
    std::atomic<uint64_t> written{0};
    std::atomic<uint64_t> read{0};
    std::vector<uint64_t> positions;
    std::atomic<uint64_t> received{0};
    uint64_t expected = 0; // reader only
    std::atomic<int32_t> error{0};
    uint64_t lastLost = 0; // reader thread only
};

aaudio_data_callback_result_t onData(AAudioStream*, void* user, void* audio, int32_t frames) {
    auto* c = static_cast<Capture*>(user);
    const uint64_t w = c->written.load(std::memory_order_relaxed);
    const uint64_t r = c->read.load(std::memory_order_acquire);
    const uint64_t received = c->received.load(std::memory_order_relaxed);
    const uint64_t space = c->cap - (w - r);
    uint64_t n = static_cast<uint64_t>(frames);
    if (n > space) n = 0; // reserve the whole callback or drop it
    const auto* in = static_cast<const int16_t*>(audio);
    const int32_t ch = c->channels;
    for (uint64_t i = 0; i < n; i++) {
        c->positions[(w + i) % c->cap] = received + i;
        const uint64_t slot = ((w + i) % c->cap) * ch;
        for (int32_t k = 0; k < ch; k++) c->ring[slot + k] = in[i * ch + k];
    }
    c->received.store(received + static_cast<uint64_t>(frames), std::memory_order_release);
    c->written.store(w + n, std::memory_order_release);
    return AAUDIO_CALLBACK_RESULT_CONTINUE;
}

void onError(AAudioStream*, void* user, aaudio_result_t error) {
    // Called on a separate thread when the stream is disconnected (a headset plugged in, the device changing). The
    // reader reports it; the engine ends the session and the app opens a new one.
    static_cast<Capture*>(user)->error.store(error == 0 ? -1 : error, std::memory_order_release);
}

} // namespace

extern "C" {

// Opens a stream. Returns a handle (a Capture*) or 0. info receives {rate, channels, session id, burst frames}.
JNIEXPORT jlong JNICALL
Java_com_playchord_audioinput_AAudioNative_open(JNIEnv* env, jclass, jint preset, jint rate, jint channels, jintArray info) {
    AAudioStreamBuilder* b = nullptr;
    if (AAudio_createStreamBuilder(&b) != AAUDIO_OK || b == nullptr) return 0;
    auto* c = new Capture();
    c->channels = channels;
    AAudioStreamBuilder_setDirection(b, AAUDIO_DIRECTION_INPUT);
    AAudioStreamBuilder_setSharingMode(b, AAUDIO_SHARING_MODE_SHARED);
    AAudioStreamBuilder_setPerformanceMode(b, AAUDIO_PERFORMANCE_MODE_LOW_LATENCY);
    AAudioStreamBuilder_setFormat(b, AAUDIO_FORMAT_PCM_I16);
    AAudioStreamBuilder_setChannelCount(b, channels);
    AAudioStreamBuilder_setSampleRate(b, rate);
    AAudioStreamBuilder_setInputPreset(b, preset);
    AAudioStreamBuilder_setSessionId(b, AAUDIO_SESSION_ID_ALLOCATE);
    AAudioStreamBuilder_setDataCallback(b, onData, c);
    AAudioStreamBuilder_setErrorCallback(b, onError, c);
    AAudioStream* s = nullptr;
    const aaudio_result_t r = AAudioStreamBuilder_openStream(b, &s);
    AAudioStreamBuilder_delete(b);
    if (r != AAUDIO_OK || s == nullptr) {
        __android_log_print(ANDROID_LOG_INFO, TAG, "open preset %d %d Hz x%d: %s", preset, rate, channels, AAudio_convertResultToText(r));
        delete c;
        return 0;
    }
    c->stream = s;
    c->rate = AAudioStream_getSampleRate(s);
    c->channels = AAudioStream_getChannelCount(s);
    c->session = AAudioStream_getSessionId(s);
    if (AAudioStream_getFormat(s) != AAUDIO_FORMAT_PCM_I16 || c->channels < 1 || c->channels > 2) {
        AAudioStream_close(s);
        delete c;
        return 0;
    }
    c->positions.resize(c->cap);
    c->ring.assign(static_cast<size_t>(c->cap) * c->channels, 0);
    jint out[4] = {c->rate, c->channels, c->session, AAudioStream_getFramesPerBurst(s)};
    env->SetIntArrayRegion(info, 0, 4, out);
    return reinterpret_cast<jlong>(c);
}

JNIEXPORT jint JNICALL
Java_com_playchord_audioinput_AAudioNative_start(JNIEnv*, jclass, jlong h) {
    auto* c = reinterpret_cast<Capture*>(h);
    return c ? AAudioStream_requestStart(c->stream) : -1;
}

// Polled by the Kotlin reader. The audio callback never queries the clock or enters JNI.
JNIEXPORT jboolean JNICALL
Java_com_playchord_audioinput_AAudioNative_timestamp(JNIEnv* env, jclass, jlong h, jlongArray out) {
    auto* c = reinterpret_cast<Capture*>(h);
    int64_t frame, ns;
    if (!c || !out || env->GetArrayLength(out) < 2 ||
        AAudioStream_getTimestamp(c->stream, CLOCK_MONOTONIC, &frame, &ns) != AAUDIO_OK) return JNI_FALSE;
    const jlong pair[] = {frame, ns};
    env->SetLongArrayRegion(out, 0, 2, pair);
    return JNI_TRUE;
}

// Copies up to maxFrames interleaved frames into dest. Returns frames copied (0 if none yet) or a negative AAudio error.
// Frames lost just before the returned ones are then available from lostBefore().
JNIEXPORT jint JNICALL
Java_com_playchord_audioinput_AAudioNative_read(JNIEnv* env, jclass, jlong h, jshortArray dest, jint maxFrames) {
    auto* c = reinterpret_cast<Capture*>(h);
    if (!c) return -1;
    const int32_t err = c->error.load(std::memory_order_acquire);
    if (err != 0) return err < 0 ? err : -err;
    uint64_t r = c->read.load(std::memory_order_relaxed);
    const uint64_t w = c->written.load(std::memory_order_acquire);
    if (r == w || maxFrames <= 0) return 0;
    // After a long reader stall retain only the newest 50 ms. Never splice across a callback loss.
    if (w - r > static_cast<uint64_t>(c->rate / 5)) {
        // A full ring may contain only old samples. Wait for fresh data in that case.
        if (c->received.load(std::memory_order_acquire) - c->positions[(w - 1) % c->cap] >
            static_cast<uint64_t>(c->rate / 20)) {
            c->read.store(w, std::memory_order_release);
            return 0;
        }
        r = w - c->rate / 20;
    }
    const uint64_t first = c->positions[r % c->cap];
    uint64_t n = 1;
    while (n < w - r && n < static_cast<uint64_t>(maxFrames) &&
           c->positions[(r + n) % c->cap] == first + n) ++n;
    c->lastLost += first - c->expected;
    c->expected = first + n;
    jshort* d = env->GetShortArrayElements(dest, nullptr);
    const int32_t ch = c->channels;
    for (uint64_t i = 0; i < n; i++) {
        const uint64_t slot = ((r + i) % c->cap) * ch;
        for (int32_t k = 0; k < ch; k++) d[i * ch + k] = c->ring[slot + k];
    }
    env->ReleaseShortArrayElements(dest, d, 0);
    c->read.store(r + n, std::memory_order_release);
    return static_cast<jint>(n);
}

// Loss before the most recent read, taken once.
JNIEXPORT jlong JNICALL
Java_com_playchord_audioinput_AAudioNative_takeLost(JNIEnv*, jclass, jlong h) {
    auto* c = reinterpret_cast<Capture*>(h);
    if (!c) return 0;
    const uint64_t n = c->lastLost;
    c->lastLost = 0;
    return static_cast<jlong>(n);
}

JNIEXPORT void JNICALL
Java_com_playchord_audioinput_AAudioNative_stop(JNIEnv*, jclass, jlong h) {
    auto* c = reinterpret_cast<Capture*>(h);
    if (c) AAudioStream_requestStop(c->stream);
}

JNIEXPORT void JNICALL
Java_com_playchord_audioinput_AAudioNative_close(JNIEnv*, jclass, jlong h) {
    auto* c = reinterpret_cast<Capture*>(h);
    if (!c) return;
    AAudioStream_close(c->stream);
    delete c;
}

} // extern "C"
