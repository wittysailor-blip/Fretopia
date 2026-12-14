package com.fretopia.app

import com.playchord.audioinput.OutputBlock
import com.playchord.audioinput.TimingQuality
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** LE doubles followed by mono float32. Times use Android's monotonic clock in milliseconds. */
internal object AudioPacket {
    fun encode(block: OutputBlock, timed: Boolean, sentNs: Long): ByteArray {
        val bytes = ByteArray((if (timed) 64 else 32) + block.count * 4)
        val buf = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
        buf.putDouble(block.generation.toDouble())
        buf.putDouble(block.firstOutputFrame.toDouble())
        buf.putDouble(block.count.toDouble())
        buf.putDouble(if (block.discontinuityBefore) 1.0 else 0.0)
        if (timed) {
            buf.putDouble(block.firstFrameTimeNs / 1e6)
            buf.putDouble(if (block.timingQuality == TimingQuality.HARDWARE) 1.0 else 0.0)
            buf.putDouble(block.anchorRevision.toDouble())
            buf.putDouble(sentNs / 1e6)
        }
        buf.asFloatBuffer().put(block.samples, 0, block.count)
        return bytes
    }
}
