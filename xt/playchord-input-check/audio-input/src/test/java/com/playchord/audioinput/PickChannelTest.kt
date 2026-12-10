package com.playchord.audioinput

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.sin

class PickChannelTest {
    /** Interleaved stereo: half a second of quiet hiss, then a 196 Hz tone, channel 1 at [gain1] x channel 0. */
    private fun feed(p: PickChannel, gain1: Double, seconds: Double = 3.0): ShortArray {
        val rate = 48_000
        val n = (seconds * rate).toInt()
        val block = 1_920
        val out = ShortArray(n)
        var seed = 7L
        var i = 0
        while (i < n) {
            val f = minOf(block, n - i)
            val st = ShortArray(2 * f)
            for (k in 0 until f) {
                val t = (i + k).toDouble() / rate
                seed = seed * 6364136223846793005L + 1442695040888963407L
                val hiss = ((seed ushr 40).toInt() % 21) - 10
                val tone = if (t < 0.5) 0.0 else 3000.0 * sin(2 * PI * 196.0 * t)
                st[2 * k] = (tone + hiss).toInt().toShort()
                st[2 * k + 1] = (tone * gain1 + hiss).toInt().toShort()
            }
            p.pick(st, f, out, i)
            i += f
        }
        return out
    }

    @Test
    fun staysOnThePrimaryMicWhenBothHearAlike() {
        val p = PickChannel(48_000)
        feed(p, 1.0)
        assertTrue(p.decided)
        assertEquals(0, p.channel)
    }

    @Test
    fun movesOnceToAClearlyLouderMic() {
        val p = PickChannel(48_000)
        val out = feed(p, 2.0) // 6 dB louder
        assertTrue(p.decided)
        assertEquals(1, p.channel)
        // after the move the output is channel 1's samples: about twice channel 0's amplitude near the end
        var peak = 0
        for (k in out.size - 2_000 until out.size) peak = maxOf(peak, kotlin.math.abs(out[k].toInt()))
        assertTrue("peak $peak", peak > 5_000)
    }

    @Test
    fun undecidedWhileOnlyQuiet() {
        val p = PickChannel(48_000)
        val st = ShortArray(2 * 4_800) { ((it % 7) - 3).toShort() }
        val out = ShortArray(4_800)
        repeat(20) { p.pick(st, 4_800, out, 0) }
        assertEquals(false, p.decided)
        assertEquals(0, p.channel)
    }
}
