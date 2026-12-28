package com.playchord.audioinput

import android.os.Build
import android.os.Process

/** JNI side of src/main/cpp/aaudio_capture.cpp. [available] is false where the library or AAudio input presets are missing. */
object AAudioNative {
    val available: Boolean by lazy {
        Build.VERSION.SDK_INT >= 28 && try { System.loadLibrary("playchord_aaudio"); true } catch (_: Throwable) { false }
    }

    @JvmStatic external fun open(preset: Int, rate: Int, channels: Int, info: IntArray): Long
    @JvmStatic external fun start(handle: Long): Int
    @JvmStatic external fun timestamp(handle: Long, out: LongArray): Boolean
    @JvmStatic external fun read(handle: Long, dest: ShortArray, maxFrames: Int): Int
    @JvmStatic external fun takeLost(handle: Long): Long
    @JvmStatic external fun stop(handle: Long)
    @JvmStatic external fun close(handle: Long)
}

/**
 * Capture through AAudio (low-latency, shared, PCM16) into a 131,072-frame ring that this source drains every 10 ms,
 * as the reference tuner spec does. [read] waits on that 10 ms cadence until frames are there, then returns up to
 * [framesPerRead] of them (10 ms' worth), one channel ([picker], or the only one). Frames the ring lost while nobody
 * drained it are reported by [lostFramesBefore], so the engine numbers what follows as after a gap.
 */
class AAudioPcmSource internal constructor(
    private val handle: Long,
    override val format: StreamFormat,
    private val channels: Int,
    val sessionId: Int,
    val burstFrames: Int,
    private val picker: PickChannel?,
    private val effects: List<android.media.audiofx.AudioEffect>,
) : PcmSource {
    override val framesPerRead: Int = maxOf(64, format.sampleRateHz / 100)
    override val minBufferBytes: Int = burstFrames * 2 * channels
    override val recorderBufferBytes: Int = RING_FRAMES * 2 * channels

    private val interleaved = ShortArray(framesPerRead * channels)
    @Volatile private var stopping = false
    private var pendingLost = 0L
    private var lostForLast = 0L

    override fun start() {
        val r = AAudioNative.start(handle)
        if (r != 0) throw CaptureException(CaptureError.StartFailed("AAudio requestStart: $r"))
    }

    override fun onCaptureThreadStart() {
        try { Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO) } catch (_: Exception) {}
    }

    override fun read(destination: ShortArray, offset: Int, length: Int): Int {
        val want = minOf(length, framesPerRead)
        while (!stopping) {
            val n = AAudioNative.read(handle, interleaved, want)
            pendingLost += AAudioNative.takeLost(handle)
            if (n < 0) return n
            if (n > 0) {
                if (channels == 1) System.arraycopy(interleaved, 0, destination, offset, n)
                else if (picker != null) picker.pick(interleaved, n, destination, offset)
                else for (i in 0 until n) destination[offset + i] = interleaved[i * channels]
                lostForLast = pendingLost
                pendingLost = 0
                return n
            }
            if (pendingLost > 0) continue // a gap was just taken: the frames after it may already be there
            try { Thread.sleep(DRAIN_MS) } catch (_: InterruptedException) { return 0 }
        }
        return 0
    }

    override fun timestamp(out: LongArray): Boolean = !stopping && AAudioNative.timestamp(handle, out)

    override fun lostFramesBefore(): Long = lostForLast.also { lostForLast = 0 }

    internal fun pickerOrNull(): PickChannel? = picker
    internal fun effectNames(): List<String> = effects.filter { !it.enabled }.map { it.javaClass.simpleName }

    override fun requestStop() {
        stopping = true
        AAudioNative.stop(handle)
    }

    override fun release() {
        effects.forEach { try { it.release() } catch (_: Exception) {} }
        AAudioNative.close(handle)
    }

    override fun describeReadError(code: Int): String = "aaudio-$code"

    companion object {
        const val RING_FRAMES = 131_072
        const val DRAIN_MS = 10L

        /** Opens a stream with [preset] at [rate], [channels] channels; null when AAudio won't. */
        internal fun open(preset: Int, rate: Int, channels: Int, pick: Boolean, effectsOff: (Int) -> List<android.media.audiofx.AudioEffect>): AAudioPcmSource? {
            if (!AAudioNative.available) return null
            val info = IntArray(4)
            val h = try { AAudioNative.open(preset, rate, channels, info) } catch (_: Throwable) { 0L }
            if (h == 0L) return null
            val gotRate = info[0]
            val gotCh = info[1]
            if (gotRate != rate || gotCh != channels) { AAudioNative.close(h); return null }
            val picker = if (gotCh == 2 && pick) PickChannel(gotRate) else null
            val fx = if (info[2] > 0) effectsOff(info[2]) else emptyList()
            return AAudioPcmSource(h, StreamFormat(gotRate, if (gotCh == 2 && picker != null) 1 else gotCh, PcmEncoding.PCM_16BIT), gotCh, info[2], info[3], picker, fx)
        }
    }
}
