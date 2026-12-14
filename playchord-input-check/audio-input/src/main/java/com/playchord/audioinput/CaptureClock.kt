package com.playchord.audioinput

import kotlin.math.abs
import kotlin.math.roundToLong

/** One per recording. All state, including the timestamp buffer, belongs to the reader thread. */
internal class CaptureClock(private val rate: Int) {
    private val nominal = 1e9 / rate
    private val pair = LongArray(2)
    private val frames = LongArray(8)
    private val times = LongArray(8)
    private var size = 0
    private var nextPoll = 0L
    private var origin = 0L
    private var epoch = 0L
    private var revision = 0L
    private var hardware = false
    private var slope = nominal
    private var offset = 0.0

    fun stamp(block: OutputBlock, now: Long, gap: Boolean, source: PcmSource?) {
        val first = block.firstOutputFrame
        val end = first + block.count
        if (gap || revision == 0L) {
            size = 0
            nextPoll = now
        }
        if (size > 0 && now - times[size - 1] > 500_000_000L) size = 0
        if (source != null && now >= nextPoll) {
            nextPoll = now + 50_000_000L
            val ok = try { source.timestamp(pair) } catch (_: RuntimeException) { false }
            if (ok) observe(pair[0], pair[1], now, end)
        }
        val locked = size >= 3
        if (gap || revision == 0L || hardware != locked) {
            revision++
            origin = end
            epoch = now
        }
        hardware = locked
        block.firstFrameTimeNs = if (locked) {
            times[0] + (offset + (first - frames[0]) * slope).roundToLong()
        } else {
            epoch + ((first - origin) * nominal).roundToLong()
        }
        block.anchorRevision = revision
        block.timingQuality = if (locked) TimingQuality.HARDWARE else TimingQuality.ARRIVAL_ESTIMATE
        block.discontinuityBefore = gap
    }

    private fun observe(frame: Long, ns: Long, now: Long, end: Long) {
        if (frame < 0 || ns <= 0 || ns > now + 5_000_000L || now - ns > 250_000_000L) return
        if (abs(frame - end) > rate / 2) return
        if (size > 0) {
            val df = frame - frames[size - 1]
            val dt = ns - times[size - 1]
            if (df == 0L && dt == 0L) return // a repeat must not renew a lock
            if (df <= 0 || dt <= 0) {
                size = 0
                return
            }
            if (abs(dt - df * nominal) > 5_000_000) size = 0
        }
        val age = (now - ns) - (end - frame) * nominal
        if (age < -5_000_000 || age > 300_000_000) return
        if (size == frames.size) {
            frames.copyInto(frames, 0, 1)
            times.copyInto(times, 0, 1)
            size--
        }
        frames[size] = frame
        times[size++] = ns
        if (size < 3) return

        // Fit in coordinates relative to the oldest pair, avoiding precision loss at long uptimes.
        var sx = 0.0
        var sy = 0.0
        var sxx = 0.0
        var sxy = 0.0
        for (i in 1 until size) {
            val x = (frames[i] - frames[0]).toDouble()
            val y = (times[i] - times[0]).toDouble()
            sx += x
            sy += y
            sxx += x * x
            sxy += x * y
        }
        val fit = (sxy - sx * sy / size) / (sxx - sx * sx / size)
        if (!fit.isFinite() || abs(fit / nominal - 1) > 0.001) {
            size = 0
            return
        }
        slope = fit
        offset = (sy - slope * sx) / size
        for (i in 0 until size) {
            if (abs((times[i] - times[0]) - offset - slope * (frames[i] - frames[0])) > 5_000_000) {
                size = 0
                break
            }
        }
    }
}
