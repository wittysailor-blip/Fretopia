package com.playchord.audioinput

import org.junit.Assert.*
import org.junit.Test

class CaptureClockTest {
    private class Source(rate: Int) : PcmSource {
        override val format = StreamFormat(rate, 1, PcmEncoding.PCM_16BIT)
        override val framesPerRead = rate / 100
        override val minBufferBytes = 0
        override val recorderBufferBytes = 0
        override fun start() {}
        override fun read(destination: ShortArray, offset: Int, length: Int) = 0
        override fun release() {}
        override fun requestStop() {}
        var polls = 0
        var frame = 0L
        var ns = 0L
        var fail = false
        override fun timestamp(out: LongArray): Boolean {
            polls++
            if (fail) throw IllegalStateException("recorder stopping")
            out[0] = frame
            out[1] = ns
            return true
        }
    }

    private val base = 9_100_000_000_000_000L
    private val block = OutputBlock(FloatArray(480), 0, 480, 1, 0, TimingQuality.ARRIVAL_ESTIMATE, 0, false)

    @Test fun tracksCaptureDespiteDelayedReadsAtBothRates() {
        for (rate in listOf(44_100, 48_000)) {
            val clock = CaptureClock(rate)
            val source = Source(rate)
            block.count = rate / 100
            for (i in 0..100) {
                block.firstOutputFrame = i.toLong() * block.count
                source.frame = block.firstOutputFrame + block.count
                source.ns = base + (i + 1L) * 10_004_000L // 400 ppm
                clock.stamp(block, source.ns + 20_000_000L + (i % 3) * 2_000_000L, false, source)
                if (i == 0) {
                    assertEquals(TimingQuality.ARRIVAL_ESTIMATE, block.timingQuality)
                    assertEquals(1L, block.anchorRevision)
                } else if (i >= 15) {
                    assertEquals(TimingQuality.HARDWARE, block.timingQuality)
                    assertEquals(base + i * 10_004_000L, block.firstFrameTimeNs)
                    assertEquals(2L, block.anchorRevision)
                }
            }
            assertTrue(source.polls in 16..21)
        }
    }

    @Test fun repeatedOrUnavailableTimestampsExpireAndRelock() {
        val clock = CaptureClock(48_000)
        val s = Source(48_000)
        fun feed(i: Int, gap: Boolean = false) {
            block.firstOutputFrame = 2400L * i
            if (i !in 3..13) {
                s.frame = block.firstOutputFrame
                s.ns = base + i * 50_000_000L
            }
            s.fail = i in 5..13
            clock.stamp(block, base + i * 50_000_000L + 25_000_000L, gap, s)
        }
        for (i in 0..4) feed(i)
        assertEquals(TimingQuality.HARDWARE, block.timingQuality)
        for (i in 5..13) feed(i)
        assertEquals(TimingQuality.ARRIVAL_ESTIMATE, block.timingQuality)
        assertEquals(3L, block.anchorRevision)
        for (i in 14..16) feed(i)
        assertEquals(TimingQuality.HARDWARE, block.timingQuality)
        feed(17, true)
        assertTrue(block.discontinuityBefore)
        assertEquals(5L, block.anchorRevision)
        assertEquals(TimingQuality.ARRIVAL_ESTIMATE, block.timingQuality)
        assertEquals(base + 865_000_000L, block.firstFrameTimeNs)
    }

    @Test fun rejectsWrongOriginBadRateAndClockJumps() {
        for (mode in 0..3) {
            val clock = CaptureClock(48_000)
            val s = Source(48_000)
            for (i in 0..3) {
                block.firstOutputFrame = 2400L * i
                s.frame = block.firstOutputFrame + if (mode == 0) 48_000L else 0L
                s.ns = base + i * 50_000_000L + when (mode) {
                    1 -> 200_000L * i
                    2 -> if (i == 3) 10_000_000L else 0L
                    else -> 0L
                }
                if (mode == 3 && i == 3) s.frame -= 2400L
                clock.stamp(block, base + i * 50_000_000L + 25_000_000L, false, s)
            }
            assertEquals("mode $mode", TimingQuality.ARRIVAL_ESTIMATE, block.timingQuality)
        }
    }
}
