package com.fretopia.app

import com.playchord.audioinput.OutputBlock
import com.playchord.audioinput.TimingQuality
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.*
import org.junit.Test

class AudioPacketTest {
    @Test fun legacyAndTimedHeadersPreservePcmAndUnits() {
        for (timed in listOf(false, true)) {
            for (quality in TimingQuality.entries) {
                val pcm = floatArrayOf(-.5f, .25f, 1f)
                val block = OutputBlock(pcm, 321L, 2, 7L, 1_250_500_000L, quality, 3L, true)
                val data = AudioPacket.encode(block, timed, 1_270_000_000L)
                val b = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN)
                assertEquals(if (timed) 72 else 40, data.size)
                for (x in listOf(7.0, 321.0, 2.0, 1.0)) assertEquals(x, b.double, 0.0)
                if (timed) {
                    assertEquals(1250.5, b.double, 0.0)
                    assertEquals(if (quality == TimingQuality.HARDWARE) 1.0 else 0.0, b.double, 0.0)
                    assertEquals(3.0, b.double, 0.0)
                    assertEquals(1270.0, b.double, 0.0)
                }
                assertEquals(-.5f, b.float, 0f)
                assertEquals(.25f, b.float, 0f)
            }
        }
    }
}
